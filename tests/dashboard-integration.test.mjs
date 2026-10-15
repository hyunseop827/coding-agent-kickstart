import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {startPortableServer} from '../server/serve-portable.mjs';
import {createWorkflowStore} from '../server/workflow-store.mjs';

// Real ephemeral HTTP + persistent SQLite. No deployed service, real account,
// provider CLI, or model is involved. Secrets below belong only to each fixture.
const admin='DASHBOARD_TEST_ONLY_OWNER_SECRET_LONGER_THAN_32_CHARACTERS';
const event=(type,details={})=>({id:randomUUID(),type,at:new Date().toISOString(),message:'Public fixture '+type,...details});

async function fixture(t){
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-dashboard-integration-'));
  const options={port:0,dbPath:path.join(root,'records.sqlite'),adminSecret:admin};
  let server=await startPortableServer(options);
  t.after(async()=>{
    await server.close();
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-dashboard-integration-'));
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  const send=(route,options={})=>fetch(server.origin+route,{...options,signal:AbortSignal.timeout(5000)});
  const json=async(response,status=200)=>{assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'no-store');return response.json();};
  const login=async()=>{
    const response=await send('/api/auth/login',{method:'POST',headers:{Origin:server.origin,'Content-Type':'application/json'},body:JSON.stringify({secret:admin})});
    assert.deepEqual(await json(response),{authenticated:true,mode:'portable'});
    const cookie=response.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);return cookie.split(';')[0];
  };
  const cookie=await login();
  const owner=(route,{method='GET',body,cookie:activeCookie=cookie,headers={}}={})=>send(route,{method,headers:{Cookie:activeCookie,Origin:server.origin,...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const project=async name=>(await json(await owner('/api/projects',{method:'POST',body:{name}}))).project;
  const token=async projectId=>json(await owner('/api/projects/'+projectId+'/tokens',{method:'POST',body:{name:'Isolated CLI'}}),201);
  const post=(projectId,secret,runId,events,workflowId='review-flow')=>send('/api/projects/'+projectId+'/events',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({projectId,runId,workflowId,events})});
  const notifications=async(projectId,query='')=>json(await owner('/api/projects/'+projectId+'/notifications'+query));
  const read=async(projectId,id)=>json(await owner('/api/projects/'+projectId+'/notifications/'+id+'/read',{method:'POST',body:{}}));
  const runs=async projectId=>(await json(await owner('/api/projects/'+projectId+'/runs'))).runs;
  return {root,send,json,login,owner,project,token,post,notifications,read,runs,get db(){return server.db;},get origin(){return server.origin;},async restart(){await server.close();server=await startPortableServer(options);}};
}

test('personal owner sees CLI progress, one completion notification, and persistent read state after restart and replay',async t=>{
  const f=await fixture(t),project=await f.project('My personal project'),issued=await f.token(project.id),runId='personal-review';
  const start=[event('run_started'),event('stage_started',{agentId:'A',stageId:'build',message:'Building the requested change'})];
  const started=await f.json(await f.post(project.id,issued.secret,runId,start));assert.equal(started.accepted,2);assert.equal(started.run.status,'running');
  const active=(await f.runs(project.id))[0];assert.equal(active.id,runId);assert.equal(active.status,'running');assert.ok(active.progress,'The dashboard needs a stored progress summary');
  assert.equal(active.progress.stageId,'build');assert.equal(active.progress.agentId,'A');assert.equal(active.progress.stageStatus,'running');assert.equal(active.progress.attemptCount,1);assert.equal(active.progress.completedAttemptCount,0);assert.equal(active.progress.question,null);assert.equal(active.progress.noticeStatus,null);assert.ok(Number.isFinite(Date.parse(active.progress.updatedAt)));
  assert.deepEqual(await f.notifications(project.id),{notifications:[],unreadCount:0});
  const review=[event('stage_completed',{agentId:'A',stageId:'build',status:'done'}),event('stage_started',{agentId:'B',stageId:'review'}),event('question',{agentId:'B',stageId:'review',message:'Confirm the acceptance detail?'}),event('run_paused',{status:'paused'})];
  const paused=await f.json(await f.post(project.id,issued.secret,runId,review));assert.equal(paused.run.status,'paused');assert.equal((await f.notifications(project.id)).unreadCount,0);
  assert.equal(paused.run.progress.stageId,'review');assert.equal(paused.run.progress.agentId,'B');assert.equal(paused.run.progress.stageStatus,'needs_input','A paused run retains the more specific question state for its stage');assert.equal(paused.run.progress.attemptCount,2);assert.equal(paused.run.progress.completedAttemptCount,1);assert.equal(paused.run.progress.question,'Confirm the acceptance detail?');
  const completion=event('run_completed',{status:'completed',message:'The requested change and independent review are complete.'});
  const finish=[event('answer',{agentId:'B',stageId:'review',message:'Confirmed acceptance detail.'}),event('stage_started',{agentId:'B',stageId:'review'}),event('stage_completed',{agentId:'B',stageId:'review',status:'done'}),completion];
  const completed=await f.json(await f.post(project.id,issued.secret,runId,finish));assert.equal(completed.run.status,'completed');
  assert.equal(completed.run.progress.stageId,'review');assert.equal(completed.run.progress.agentId,'B');assert.equal(completed.run.progress.stageStatus,'completed');assert.equal(completed.run.progress.attemptCount,3);assert.equal(completed.run.progress.completedAttemptCount,2);assert.equal(completed.run.progress.question,null);assert.equal(completed.run.progress.summary,completion.message);assert.equal(completed.run.progress.noticeStatus,null);
  const notificationList=await f.notifications(project.id);assert.equal(notificationList.notifications.length,1);assert.equal(notificationList.unreadCount,1);
  const notification=notificationList.notifications[0];
  assert.deepEqual(Object.keys(notification).sort(),['id','projectId','runId','workflowId','message','createdAt','readAt'].sort());
  assert.equal(notification.projectId,project.id);assert.equal(notification.runId,runId);assert.equal(notification.workflowId,'review-flow');assert.equal(notification.message,completion.message);assert.equal(notification.readAt,null);assert.ok(Number.isFinite(Date.parse(notification.createdAt)));
  assert.ok(!JSON.stringify(notificationList).includes(issued.secret));assert.ok(!JSON.stringify(notificationList).includes(admin));
  const reported=await f.json(await f.post(project.id,issued.secret,runId,[event('progress',{agentId:'B',status:'notice_delivered',message:'The primary CLI received the completion notice.'})]));assert.equal(reported.run.status,'completed');assert.equal(reported.run.progress.noticeStatus,'delivered');assert.equal(reported.run.progress.summary,completion.message);
  const eventPage=await f.json(await f.owner('/api/projects/'+project.id+'/runs/'+runId+'/events'));assert.equal(eventPage.run.status,'completed');assert.equal(eventPage.events.length,start.length+review.length+finish.length+1);assert.deepEqual(eventPage.run.progress,(await f.runs(project.id))[0].progress);
  const readReceipt=await f.read(project.id,notification.id);assert.equal(readReceipt.notification.id,notification.id);assert.equal(readReceipt.unreadCount,0);assert.ok(Number.isFinite(Date.parse(readReceipt.notification.readAt)));
  const marked=(await f.notifications(project.id)).notifications[0];assert.ok(Number.isFinite(Date.parse(marked.readAt)));assert.equal((await f.notifications(project.id)).unreadCount,0);
  await f.restart();
  assert.equal((await f.json(await f.owner('/api/auth/session'))).authenticated,true,'The owner session survives server restart in the fixture database');
  const reloaded=await f.notifications(project.id);assert.equal(reloaded.unreadCount,0);assert.deepEqual(reloaded.notifications,[marked]);assert.equal((await f.runs(project.id))[0].status,'completed');
  assert.deepEqual((await f.runs(project.id))[0].progress,eventPage.run.progress,'The progress summary is stored durably with the run');
  const replay=await f.json(await f.post(project.id,issued.secret,runId,[completion]));assert.equal(replay.accepted,0);assert.equal(replay.duplicates,1);
  assert.deepEqual(replay.run.progress,eventPage.run.progress,'A duplicate event must not increment counters or rewrite progress');
  await f.read(project.id,notification.id);
  assert.deepEqual(await f.notifications(project.id),reloaded,'Replay and repeated mark-read cannot recreate an unread notification');
});

test('concurrent completion retries and new completion UUIDs produce one notification per project run',async t=>{
  const f=await fixture(t),project=await f.project('Concurrent completion'),issued=await f.token(project.id),runId='completion-retry';
  await f.json(await f.post(project.id,issued.secret,runId,[event('run_started')]));
  const completed=event('run_completed',{message:'One durable completion'});
  const replies=await Promise.all([1,2].map(()=>f.post(project.id,issued.secret,runId,[completed]).then(response=>f.json(response))));
  assert.equal(replies.reduce((sum,reply)=>sum+reply.accepted,0),1);assert.equal(replies.reduce((sum,reply)=>sum+reply.duplicates,0),1);
  const first=await f.notifications(project.id);assert.equal(first.unreadCount,1);assert.equal(first.notifications.length,1);await f.read(project.id,first.notifications[0].id);
  const marked=await f.notifications(project.id);
  await f.json(await f.post(project.id,issued.secret,runId,[event('run_completed',{message:'A repeated completion with a different UUID'})]));
  await f.json(await f.post(project.id,issued.secret,runId,[event('progress',{agentId:'B',status:'notice_failed',message:'Primary notice delivery failed; completed work remains saved.'})]));
  assert.deepEqual(await f.notifications(project.id),marked);const run=(await f.runs(project.id))[0];assert.equal(run.status,'completed');assert.equal(run.progress.noticeStatus,'failed');
});

test('notifications remain project scoped and bounded while unread count covers the entire project',async t=>{
  const f=await fixture(t),first=await f.project('First project'),second=await f.project('Second project'),one=await f.token(first.id),two=await f.token(second.id);
  for(const [project,issued,runId] of [[first,one,'first-run'],[first,one,'second-run'],[second,two,'first-run']])await f.json(await f.post(project.id,issued.secret,runId,[event('run_started'),event('run_completed',{message:project.name+' '+runId})]));
  const page=await f.notifications(first.id,'?limit=1');assert.equal(page.notifications.length,1);assert.equal(page.unreadCount,2);assert.equal(page.notifications[0].projectId,first.id);
  const firstAll=await f.notifications(first.id,'?limit=50'),secondAll=await f.notifications(second.id);assert.equal(firstAll.notifications.length,2);assert.equal(secondAll.notifications.length,1);assert.equal(secondAll.unreadCount,1);
  assert.ok(!firstAll.notifications.some(item=>item.id===secondAll.notifications[0].id));
  const wrongProjectRead=await f.owner('/api/projects/'+second.id+'/notifications/'+firstAll.notifications[0].id+'/read',{method:'POST',body:{}});assert.equal(wrongProjectRead.status,404);assert.equal((await f.notifications(second.id)).unreadCount,1);
  for(const limit of ['0','51','-1','1.5','not-a-number'])assert.equal((await f.owner('/api/projects/'+first.id+'/notifications?limit='+limit)).status,400);
});

test('owner-only notifications reject strangers, spoofed identity, reporting tokens and cross-origin read mutations',async t=>{
  const f=await fixture(t),project=await f.project('Owner records'),issued=await f.token(project.id);
  await f.json(await f.post(project.id,issued.secret,'owner-run',[event('run_started'),event('run_completed')]));
  const notification=(await f.notifications(project.id)).notifications[0],listPath='/api/projects/'+project.id+'/notifications',readPath=listPath+'/'+notification.id+'/read';
  assert.equal((await f.send(listPath)).status,401);
  assert.equal((await f.send(listPath,{headers:{'oai-authenticated-user-id':'portable-owner'}})).status,401);
  const tokenHeaders={Authorization:'Bearer '+issued.secret,'Content-Type':'application/json',Origin:f.origin};
  assert.equal((await f.send(listPath,{headers:tokenHeaders})).status,401);
  assert.equal((await f.send(readPath,{method:'POST',headers:tokenHeaders,body:'{}'})).status,401);
  for(const headers of [{Origin:'https://other.example'},{Origin:f.origin,'Sec-Fetch-Site':'cross-site'}])assert.equal((await f.owner(readPath,{method:'POST',body:{},headers})).status,403);
  assert.equal((await f.notifications(project.id)).unreadCount,1);
  const foreign=(await createWorkflowStore(f.db).upsertProject('other-owner',{name:'Other owner private project'})).project;
  await createWorkflowStore(f.db).recordEvents('other-owner',{projectId:foreign.id,runId:'foreign-run',workflowId:'review-flow',events:[event('run_started'),event('run_completed',{message:'Foreign private completion'})]});
  const foreignList=await f.owner('/api/projects/'+foreign.id+'/notifications',{headers:{'oai-authenticated-user-id':'other-owner'}});assert.equal(foreignList.status,404);assert.ok(!(await foreignList.text()).includes('Foreign private completion'));
  const foreignNotice=(await createWorkflowStore(f.db).listNotifications('other-owner',foreign.id)).notifications[0];
  const foreignRead=await f.owner('/api/projects/'+foreign.id+'/notifications/'+foreignNotice.id+'/read',{method:'POST',body:{},headers:{'oai-authenticated-user-id':'other-owner'}});assert.equal(foreignRead.status,404);assert.equal((await createWorkflowStore(f.db).listNotifications('other-owner',foreign.id)).unreadCount,1);
  const crossProject=await f.post(foreign.id,issued.secret,'intruder-run',[event('run_started')]);assert.equal(crossProject.status,403);
  assert.equal((await f.notifications(project.id)).notifications.length,1);
});

test('paused and failed runs do not create completion notifications, while later completion creates one',async t=>{
  const f=await fixture(t),project=await f.project('Incomplete workflows'),issued=await f.token(project.id);
  for(const [runId,type] of [['paused-run','run_paused'],['failed-run','run_failed']])await f.json(await f.post(project.id,issued.secret,runId,[event('run_started'),event('stage_started',{agentId:'A',stageId:'build'}),event(type,{message:'The run needs attention'})]));
  assert.deepEqual(await f.notifications(project.id),{notifications:[],unreadCount:0});
  const statuses=Object.fromEntries((await f.runs(project.id)).map(run=>[run.id,run.status]));assert.deepEqual(statuses,{'paused-run':'paused','failed-run':'failed'});
  await f.json(await f.post(project.id,issued.secret,'paused-run',[event('answer',{message:'Owner supplied the missing detail'}),event('stage_started',{agentId:'A',stageId:'build'}),event('stage_completed',{agentId:'A',stageId:'build',status:'done'}),event('run_completed',{message:'Resumed work completed'})]));
  const notifications=await f.notifications(project.id);assert.equal(notifications.notifications.length,1);assert.equal(notifications.unreadCount,1);assert.equal(notifications.notifications[0].runId,'paused-run');
});
