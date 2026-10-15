import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createSqliteD1} from '../server/sqlite-d1.mjs';
import {createWorkflowStore,validateEventBatch,handleWorkflowApi} from '../server/workflow-store.mjs';

const legacy=await readFile(new URL('../server/portable-migrations/0001_portable.sql',import.meta.url),'utf8');
const migration=await readFile(new URL('../server/portable-migrations/0002_dashboard.sql',import.meta.url),'utf8');
const event=(type,fields={})=>({id:randomUUID(),type,at:'2026-10-14T01:00:00.000Z',message:type,...fields});
const batch=(projectId,events,runId='run-001')=>({projectId,runId,workflowId:'review',events});
async function fixture(t,{migrate=true}={}){
  const db=createSqliteD1();t.after(()=>db.close());db.exec(legacy);if(migrate)db.exec(migration);
  let tick=0;const store=createWorkflowStore(db,{uuid:randomUUID,now:()=>new Date(Date.UTC(2026,9,14,1,0,tick++)).toISOString()});
  const {project}=await store.upsertProject('owner',{name:'Dashboard fixture'});return {db,store,project};
}
test('accepted events project real attempts, questions, retries, results and notices without duplicate increments',async t=>{
  const {store,project}=await fixture(t),started=event('run_started'),attempt=event('stage_started',{stageId:'build',agentId:'B'});
  await store.recordEvents('owner',batch(project.id,[started,attempt,attempt]));
  let run=(await store.listRuns('owner',project.id)).runs[0];
  assert.deepEqual({...run.progress,updatedAt:null},{stageId:'build',agentId:'B',stageStatus:'running',attemptCount:1,completedAttemptCount:0,question:null,summary:null,noticeStatus:null,updatedAt:null});
  const pause=[event('stage_completed',{stageId:'build',agentId:'B',status:'needs_input',message:'Need context'}),event('question',{stageId:'build',agentId:'B',status:'needs_input',message:'Which target?'}),event('run_paused')];
  await store.recordEvents('owner',batch(project.id,pause));run=(await store.listRuns('owner',project.id)).runs[0];assert.equal(run.status,'paused');assert.equal(run.progress.stageStatus,'needs_input');assert.equal(run.progress.question,'Which target?');assert.equal(run.progress.completedAttemptCount,1);
  await store.recordEvents('owner',batch(project.id,[event('answer',{message:'Target one'}),event('run_started'),event('stage_started',{stageId:'build',agentId:'B'}),event('stage_completed',{status:'done',message:'Built'}),event('stage_started',{stageId:'review',agentId:'A'}),event('stage_completed',{stageId:'review',agentId:'A',status:'done',message:'Reviewed'}),event('run_completed',{message:'Done'})]));
  await store.recordEvents('owner',batch(project.id,[event('progress',{agentId:'B',status:'notice_delivered',message:'Primary received result'})]));
  run=(await store.listRuns('owner',project.id)).runs[0];assert.equal(run.status,'completed');assert.equal(run.progress.stageStatus,'completed');assert.equal(run.progress.agentId,'A');assert.equal(run.progress.stageId,'review');assert.equal(run.progress.attemptCount,3);assert.equal(run.progress.completedAttemptCount,3);assert.equal(run.progress.question,null);assert.equal(run.progress.summary,'Done');assert.equal(run.progress.noticeStatus,'delivered');
  const before=structuredClone(run);await store.recordEvents('owner',batch(project.id,[started,attempt,...pause]));assert.deepEqual((await store.listRuns('owner',project.id)).runs[0],before);
  await store.recordEvents('owner',batch(project.id,[event('stage_started',{stageId:'late-stage',agentId:'B'}),event('question',{message:'Late question'}),event('run_failed',{message:'Late failure'})]));run=(await store.listRuns('owner',project.id)).runs[0];assert.equal(run.status,'completed');assert.equal(run.progress.stageStatus,'completed');assert.equal(run.progress.question,null);assert.deepEqual({...run.progress,updatedAt:null},{...before.progress,updatedAt:null});
});
test('completion inbox is once per run, unread-first, scoped, bounded and idempotently acknowledged',async t=>{
  const {store,project}=await fixture(t),completed=event('run_completed',{message:'Original completion'});
  await store.recordEvents('owner',batch(project.id,[event('run_started'),completed]));
  const initial=(await store.listNotifications('owner',project.id)).notifications[0];assert.equal(initial.id,completed.id);assert.equal(initial.readAt,null);
  await store.recordEvents('owner',batch(project.id,[completed,event('run_completed',{message:'Different completion'})]));assert.deepEqual((await store.listNotifications('owner',project.id)).notifications,[initial]);
  await store.recordEvents('owner',batch(project.id,[event('run_started'),event('run_completed')],'run-newer'));
  const second=(await store.listNotifications('owner',project.id)).notifications[0];const read=await store.markNotificationRead('owner',project.id,second.id);
  assert.equal(read.unreadCount,1);assert.deepEqual(await store.markNotificationRead('owner',project.id,second.id),read);
  const one=await store.listNotifications('owner',project.id,1);assert.deepEqual(one.notifications,[initial]);assert.equal(one.unreadCount,1);
  for(const limit of [0,51,-1,1.2,Infinity])await assert.rejects(store.listNotifications('owner',project.id,limit),error=>error.status===400);
  await assert.rejects(store.listNotifications('other-owner',project.id),error=>error.status===404);
  const other=(await store.upsertProject('owner',{name:'Other'})).project;await assert.rejects(store.markNotificationRead('owner',other.id,initial.id),error=>error.status===404);
});
test('conflicting concurrent replay rolls back completion projection, notification and all earlier batch writes',async t=>{
  const {db,store,project}=await fixture(t);await store.recordEvents('owner',batch(project.id,[event('run_started'),event('stage_started')]));
  const collision=event('progress',{message:'Concurrent original'}),completion=event('run_completed'),attempted={...collision,message:'Conflicting payload'},originalBatch=db.batch;
  db.batch=async statements=>{
    db.batch=originalBatch;const payload=JSON.stringify(validateEventBatch(batch(project.id,[collision])).events[0]);
    await db.prepare('INSERT INTO workflow_events(project_id,run_id,event_id,type,payload,received_at) VALUES(?,?,?,?,?,?)').bind(project.id,'run-001',collision.id,collision.type,payload,'2026-10-14T01:00:30.000Z').run();
    return originalBatch(statements);
  };
  await assert.rejects(store.recordEvents('owner',batch(project.id,[event('stage_completed',{status:'done'}),completion,attempted])),error=>error.code==='EVENT_CONFLICT');
  const record=await store.getRun('owner',{projectId:project.id,runId:'run-001'});assert.equal(record.run.status,'running');assert.equal(record.run.progress.completedAttemptCount,0);assert.ok(!record.events.some(item=>item.id===completion.id));assert.deepEqual(await store.listNotifications('owner',project.id),{notifications:[],unreadCount:0});
});
test('one-time legacy migration backfills exact attempts and one durable completion without resetting read state',async t=>{
  const {db,store,project}=await fixture(t,{migrate:false});
  await db.prepare('INSERT INTO workflow_runs(project_id,run_id,workflow_id,status,created_at,updated_at,last_cursor) VALUES(?,?,?,?,?,?,?)').bind(project.id,'legacy-run','review','completed','2026-10-13T01:00:00Z','2026-10-13T01:01:00Z',5).run();
  const events=[event('run_started'),event('stage_started',{stageId:'review',agentId:'B'}),event('stage_completed',{status:'done',message:'Reviewed'}),event('run_completed',{message:'Legacy completed'}),event('run_completed',{message:'Duplicate logical completion'}),event('stage_started',{stageId:'late-stage',agentId:'A'}),event('stage_completed',{status:'done',message:'Late stage'}),event('question',{message:'Late question'}),event('run_failed',{message:'Late failure'}),event('progress',{agentId:'A',status:'notice_delivered',message:'Primary received completion'})];
  for(const item of validateEventBatch(batch(project.id,events,'legacy-run')).events)await db.prepare('INSERT INTO workflow_events(project_id,run_id,event_id,type,payload,received_at) VALUES(?,?,?,?,?,?)').bind(project.id,'legacy-run',item.id,item.type,JSON.stringify(item),'2026-10-13T01:01:00Z').run();
  db.exec(migration);const run=(await store.listRuns('owner',project.id)).runs[0];assert.equal(run.progress.attemptCount,1);assert.equal(run.progress.completedAttemptCount,1);assert.equal(run.progress.stageStatus,'completed');assert.equal(run.progress.agentId,'B');assert.equal(run.progress.stageId,'review');assert.equal(run.progress.summary,'Legacy completed');assert.equal(run.progress.question,null);assert.equal(run.progress.noticeStatus,'delivered');
  const inbox=await store.listNotifications('owner',project.id);assert.equal(inbox.notifications.length,1);assert.equal(inbox.notifications[0].id,events[3].id);assert.equal(inbox.notifications[0].message,'Legacy completed');
  const read=await store.markNotificationRead('owner',project.id,events[3].id);db.exec(migration);assert.equal((await store.listNotifications('owner',project.id)).notifications[0].readAt,read.notification.readAt);
});
test('Sites routes require trusted owner identity and exact same origin for read acknowledgement',async t=>{
  const {db,store,project}=await fixture(t);await store.recordEvents('owner',batch(project.id,[event('run_started'),event('run_completed')]));
  const item=(await store.listNotifications('owner',project.id)).notifications[0],segments=['projects',project.id,'notifications'];
  const make=(method,url,headers={},body)=>new Request('https://dashboard.chatgpt.site/api/'+url,{method,headers:{'oai-authenticated-user-id':'owner',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let response=await handleWorkflowApi(make('GET',segments.join('/')+'?limit=1'),db,segments);assert.equal(response.status,200);assert.equal((await response.json()).unreadCount,1);
  const read=[...segments,item.id,'read'];
  for(const origin of [null,'https://foreign.example']){response=await handleWorkflowApi(make('POST',read.join('/'),origin?{origin}:{},{}),db,read);assert.equal(response.status,403);}
  response=await handleWorkflowApi(make('POST',read.join('/'),{origin:'https://dashboard.chatgpt.site'},{}),db,read);assert.equal(response.status,200);assert.equal((await response.json()).unreadCount,0);
  response=await handleWorkflowApi(make('GET',segments.join('/'),{'oai-authenticated-user-id':''}),db,segments);assert.equal(response.status,403);
});

test('legacy paused backfill does not revive a question resolved before a later revision pause',async t=>{
  const {db,store,project}=await fixture(t,{migrate:false});
  const events=[event('run_started'),event('stage_started',{stageId:'build',agentId:'A'}),event('stage_completed',{status:'needs_input'}),event('question',{status:'needs_input',message:'Old question'}),event('answer',{message:'Resolved'}),event('run_started'),event('stage_started',{stageId:'build',agentId:'A'}),event('stage_completed',{status:'revise',message:'Revision needed'}),event('run_paused',{message:'Attempt limit reached'})];
  await db.prepare('INSERT INTO workflow_runs(project_id,run_id,workflow_id,status,created_at,updated_at,last_cursor) VALUES(?,?,?,?,?,?,?)').bind(project.id,'legacy-pause','review','paused','2026-10-13T01:00:00Z','2026-10-13T01:01:00Z',events.length).run();
  for(const item of validateEventBatch(batch(project.id,events,'legacy-pause')).events)await db.prepare('INSERT INTO workflow_events(project_id,run_id,event_id,type,payload,received_at) VALUES(?,?,?,?,?,?)').bind(project.id,'legacy-pause',item.id,item.type,JSON.stringify(item),'2026-10-13T01:01:00Z').run();
  db.exec(migration);const backfilled=(await store.listRuns('owner',project.id)).runs[0].progress;
  await store.recordEvents('owner',batch(project.id,events.map(item=>({...item,id:randomUUID()})),'live-pause'));const live=(await store.getRun('owner',{projectId:project.id,runId:'live-pause'})).run.progress;
  assert.deepEqual({...backfilled,updatedAt:null},{...live,updatedAt:null});assert.equal(backfilled.stageStatus,'revise');assert.equal(backfilled.question,null);assert.equal(backfilled.attemptCount,2);
});
test('dashboard reads use bounded indexed plans and both deployment migrations share the same SQL',async t=>{
  const {db,project}=await fixture(t);
  for(const [query,values,index] of [
    ['SELECT * FROM workflow_runs WHERE project_id=? ORDER BY updated_at DESC,run_id LIMIT 200',[project.id],'workflow_runs_project_updated_idx'],
    ['SELECT * FROM workflow_notifications WHERE project_id=? ORDER BY (read_at IS NOT NULL),created_at DESC,id LIMIT ?',[project.id,50],'workflow_notifications_project_created_idx'],
    ['SELECT COUNT(*) FROM workflow_notifications WHERE project_id=? AND read_at IS NULL',[project.id],'workflow_notifications_unread_idx']
  ]){const {results}=await db.prepare('EXPLAIN QUERY PLAN '+query).bind(...values).all();const plan=results.map(row=>row.detail).join('\n');assert.ok(plan.includes(index),plan);assert.doesNotMatch(plan,/USE TEMP B-TREE/);}
  assert.equal(await readFile(new URL('../server/drizzle/0001_dashboard.sql',import.meta.url),'utf8'),migration);
});
