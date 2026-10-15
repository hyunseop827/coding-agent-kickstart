import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createWorkflowStore, validateEventBatch, handleWorkflowApi, handleWorkflowMcp, MAX_BODY_BYTES} from '../server/workflow-store.mjs';

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:'); t.after(() => sqlite.close());
  sqlite.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE workflow_projects (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE workflow_runs (project_id TEXT NOT NULL REFERENCES workflow_projects(id), run_id TEXT NOT NULL, workflow_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_cursor INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(project_id, run_id));
    CREATE TABLE workflow_events (sequence INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES workflow_projects(id), run_id TEXT NOT NULL, event_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, received_at TEXT NOT NULL);
    CREATE UNIQUE INDEX workflow_events_project_event_idx ON workflow_events(project_id, event_id);
    CREATE INDEX workflow_events_run_sequence_idx ON workflow_events(project_id, run_id, sequence);`);
  sqlite.exec(readFileSync(new URL('../server/portable-migrations/0002_dashboard.sql', import.meta.url), 'utf8'));
  function prepare(sql, values = []) {
    return {bind: (...bound) => prepare(sql, bound),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({results: sqlite.prepare(sql).all(...values)}),
      run: async () => {const result = sqlite.prepare(sql).run(...values); return {success: true, meta: {changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid)}};}
    };
  }
  const db = {prepare, batch: async statements => {sqlite.exec('BEGIN'); try {const output=[];for(const statement of statements)output.push(await statement.run());sqlite.exec('COMMIT');return output;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
  const store = createWorkflowStore(db, {uuid: randomUUID, now: () => '2026-10-11T10:00:00.000Z'});
  return {db, store, sqlite};
}
const event = (type, details = {}) => ({id: randomUUID(), type, at: '2026-10-11T09:59:00.000Z', message: type, ...details});
const batch = (projectId, events, runId = 'run-001') => ({projectId, runId, workflowId: 'custom-flow', events});
const request = (method, path, owner, body, extraHeaders = {}) => new Request('https://example.chatgpt.site' + path, {method, headers: {...(owner ? {'oai-authenticated-user-id': owner} : {}), ...(body !== undefined ? {'Content-Type': 'application/json'} : {}), ...extraHeaders}, ...(body !== undefined ? {body: JSON.stringify(body)} : {})});
const rpc = (method, params = {}, owner) => request('POST', '/mcp', owner, {jsonrpc: '2.0', id: 1, method, params});

test('projects and run records require trusted identity and remain isolated by owner', async t => {
  const {store} = fixture(t);
  const alice = (await store.upsertProject('alice', {name: 'Alice project'})).project;
  const bob = (await store.upsertProject('bob', {name: 'Bob project'})).project;
  assert.deepEqual((await store.listProjects('alice')).projects.map(project => project.id), [alice.id]);
  assert.deepEqual((await store.listProjects('bob')).projects.map(project => project.id), [bob.id]);
  await assert.rejects(store.listProjects(null), error => error.status === 403);
  await assert.rejects(store.upsertProject('bob', {id: alice.id, name: 'Taken over'}), error => error.status === 404);
  await assert.rejects(store.listRuns('bob', alice.id), error => error.status === 404);
  await assert.rejects(store.recordEvents('bob', batch(alice.id, [event('run_started')])), error => error.status === 404);
  await assert.rejects(store.recordEvents(null, batch(alice.id, [event('run_started')])), error => error.status === 403);
  assert.equal((await store.upsertProject('alice', {id: alice.id, name: 'Renamed'})).project.name, 'Renamed');
});

test('events are stored in server sequence order and exact retries create no duplicates', async t => {
  const {store} = fixture(t); const {project} = await store.upsertProject('alice', {name: 'Project'});
  const first = event('run_started', {at: '2026-10-11T11:00:00Z'});
  const second = event('stage_started', {at: '2026-10-11T08:00:00Z', agentId: 'B', stageId: 'design'});
  const initial = await store.recordEvents('alice', batch(project.id, [first, second]));
  assert.equal(initial.accepted, 2); assert.equal(initial.duplicates, 0);
  const retry = await store.recordEvents('alice', batch(project.id, [first, second]));
  assert.equal(retry.accepted, 0); assert.equal(retry.duplicates, 2); assert.equal(retry.lastCursor, initial.lastCursor);
  const read = await store.getRun('alice', {projectId: project.id, runId: 'run-001'});
  assert.deepEqual(read.events.map(item => item.id), [first.id, second.id]);
  assert.ok(read.events[0].sequence < read.events[1].sequence); assert.equal(read.events[1].agentId, 'B');
  const after = await store.getRun('alice', {projectId: project.id, runId: 'run-001', after: read.events[0].sequence});
  assert.deepEqual(after.events.map(item => item.id), [second.id]);
  assert.equal((await store.listRuns('alice', project.id)).runs[0].status, 'running');
  await assert.rejects(store.getRun('bob', {projectId: project.id, runId: 'run-001'}), error => error.status === 404);
});

test('conflicting event IDs are rejected before any partial batch write or run creation', async t => {
  const {store} = fixture(t); const {project} = await store.upsertProject('alice', {name: 'Project'});
  const first = event('run_started');await store.recordEvents('alice', batch(project.id, [first]));
  await assert.rejects(store.recordEvents('alice', batch(project.id, [event('progress'), {...first, message: 'different'}])), error => error.status === 409);
  assert.equal((await store.getRun('alice', {projectId: project.id, runId: 'run-001'})).events.length, 1);
  await assert.rejects(store.recordEvents('alice', batch(project.id, [first], 'another-run')), error => error.status === 409);
  assert.equal((await store.listRuns('alice', project.id)).runs.length, 1);
  await assert.rejects(store.recordEvents('alice', {...batch(project.id, [event('progress')]), workflowId: 'other-flow'}), error => error.status === 409);
  const repeated = event('progress');
  const result = await store.recordEvents('alice', batch(project.id, [repeated, repeated]));
  assert.equal(result.accepted, 1); assert.equal(result.duplicates, 1);
});

test('a conflicting replay racing after the preflight read rolls back the whole new batch', async t => {
  const {store,db,sqlite}=fixture(t);const {project}=await store.upsertProject('alice',{name:'Project'});
  await store.recordEvents('alice',batch(project.id,[event('run_started')]));
  const collision=event('progress',{message:'first concurrent writer'});
  const attempted=event('progress',{id:collision.id,message:'conflicting later writer'});
  const before=event('progress',{message:'must be rolled back'});
  const originalBatch=db.batch;
  db.batch=async statements=>{
    const payload=JSON.stringify(validateEventBatch(batch(project.id,[collision])).events[0]);
    sqlite.prepare('INSERT INTO workflow_events(project_id,run_id,event_id,type,payload,received_at) VALUES(?,?,?,?,?,?)').run(project.id,'run-001',collision.id,collision.type,payload,'2026-10-11T10:00:00Z');
    db.batch=originalBatch;return originalBatch(statements);
  };
  await assert.rejects(store.recordEvents('alice',batch(project.id,[before,attempted])),error=>error.status===409);
  const read=await store.getRun('alice',{projectId:project.id,runId:'run-001'});
  assert.equal(read.events.length,2);
  assert.ok(!read.events.some(item=>item.id===before.id));
  assert.equal(read.events.find(item=>item.id===collision.id).message,'first concurrent writer');
});

test('lifecycle events preserve pauses, retries, failures, and terminal completion', async t => {
  const {store} = fixture(t); const {project} = await store.upsertProject('alice', {name: 'Project'});
  await assert.rejects(store.recordEvents('alice', batch(project.id, [event('stage_started')])), /first event/);
  const sequence = [['run_started','running'],['question','paused'],['answer','running'],['stage_started','running'],['run_failed','failed'],['stage_started','running'],['run_paused','paused'],['answer','running'],['stage_completed','running'],['run_completed','completed'],['progress','completed'],['stage_started','completed']];
  for (const [type, status] of sequence) {
    const result = await store.recordEvents('alice', batch(project.id, [event(type)]));
    assert.equal(result.run.status, status, type);
  }
});

test('pagination never loses events and server cursors stay scoped to the requested run', async t => {
  const {store} = fixture(t); const {project} = await store.upsertProject('alice', {name: 'Project'});
  await store.recordEvents('alice', batch(project.id, [event('run_started')]));
  await store.recordEvents('alice', batch(project.id, [event('run_started')], 'other-run'));
  for(let i=0;i<3;i++)await store.recordEvents('alice', batch(project.id, Array.from({length:75},()=>event('progress'))));
  const first = await store.getRun('alice', {projectId: project.id, runId: 'run-001'});
  assert.equal(first.events.length, 200); assert.equal(first.hasMore, true);
  const second = await store.getRun('alice', {projectId: project.id, runId: 'run-001', after: first.lastCursor});
  assert.equal(second.events.length, 26); assert.equal(second.hasMore, false);
  assert.equal(new Set([...first.events, ...second.events].map(item=>item.id)).size, 226);
  await assert.rejects(store.getRun('alice', {projectId: project.id, runId: 'run-001', after: -1}), /after/);
});

test('invalid and oversized event content is rejected without interpreting executable text', async t => {
  const {store} = fixture(t); const {project} = await store.upsertProject('alice', {name: 'Project'});
  const input = batch(project.id, [event('run_started', {message: '<script>alert(1)</script> $(not executable)', evidence: ['file.md:12']})]);
  await store.recordEvents('alice', input);
  assert.equal((await store.getRun('alice', {projectId: project.id, runId: 'run-001'})).events[0].message, input.events[0].message);
  const mutations=[
    v=>v.ownerId='bob',v=>v.projectId='../project',v=>v.runId='../run',v=>v.workflowId='../flow',v=>v.events=[],
    v=>v.events[0].id='not-a-uuid',v=>v.events[0].type='delete_project',v=>v.events[0].at='yesterday',v=>v.events[0].agentId='C',
    v=>v.events[0].stageId='../stage',v=>v.events[0].message='x'.repeat(4001),v=>v.events[0].evidence=['x'.repeat(1001)],
    v=>v.events[0].token='secret',v=>v.events[0].evidence='not-array',v=>v.events=Array.from({length:101},()=>event('progress'))
  ];
  for(const mutate of mutations){const modified=structuredClone(input);mutate(modified);assert.throws(()=>validateEventBatch(modified),mutate.toString());}
  const oversized=batch(project.id,Array.from({length:100},()=>event('progress',{message:'한'.repeat(4000)})));
  assert.throws(()=>validateEventBatch(oversized),error=>error.status===413);
});

test('web API enforces identity, scoped reads, strict cursors, bounded JSON, and same-origin writes', async t => {
  const {db,store}=fixture(t);
  let response=await handleWorkflowApi(request('POST','/api/projects','alice',{name:'Web project'}),db,['projects']);
  assert.equal(response.status,200);const {project}=await response.json();
  await store.recordEvents('alice',batch(project.id,[event('run_started')]));
  response=await handleWorkflowApi(request('GET','/api/projects',null),db,['projects']);assert.equal(response.status,403);
  response=await handleWorkflowApi(request('GET',`/api/projects/${project.id}/runs`,'bob'),db,['projects',project.id,'runs']);assert.equal(response.status,404);
  response=await handleWorkflowApi(request('GET',`/api/projects/${project.id}/runs/run-001/events?after=0`,'alice'),db,['projects',project.id,'runs','run-001','events']);assert.equal((await response.json()).events.length,1);
  response=await handleWorkflowApi(request('GET',`/api/projects/${project.id}/runs/run-001/events?after=no`,'alice'),db,['projects',project.id,'runs','run-001','events']);assert.equal(response.status,400);
  response=await handleWorkflowApi(request('POST','/api/projects','alice',{name:'Bad'},{origin:'https://different.example'}),db,['projects']);assert.equal(response.status,403);
  response=await handleWorkflowApi(request('POST','/api/projects','alice',{name:'x'.repeat(MAX_BODY_BYTES)}),db,['projects']);assert.equal(response.status,413);
});

test('MCP discovery has no private data, while every data tool needs Sites user identity', async t => {
  const {db,store}=fixture(t);const {project}=await store.upsertProject('alice',{name:'Private project name'});
  let response=await handleWorkflowMcp(rpc('initialize',{protocolVersion:'2025-03-26'}),null);
  assert.equal(response.status,200);assert.equal((await response.json()).result.protocolVersion,'2025-03-26');
  response=await handleWorkflowMcp(rpc('tools/list'),null);const discovery=await response.json();
  assert.deepEqual(discovery.result.tools.map(tool=>tool.name),['workflow_record_events','workflow_get_run']);
  assert.ok(!JSON.stringify(discovery).includes('Private project name'));
  const args=batch(project.id,[event('run_started')]);
  response=await handleWorkflowMcp(request('POST','/mcp',null,{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'workflow_record_events',arguments:args}},{'OAI-Sites-Authorization':'Bearer fixture-platform-boundary-only'}),db);
  assert.equal(response.status,403,'service access must not invent a user identity');
  response=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_record_events',arguments:args},'alice'),db);
  const written=await response.json();assert.equal(response.status,200);assert.equal(written.result.structuredContent.accepted,1);
  response=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_get_run',arguments:{projectId:project.id,runId:'run-001'}},'alice'),db);
  assert.equal((await response.json()).result.structuredContent.events.length,1);
  response=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_get_run',arguments:{projectId:project.id,runId:'run-001'}},'bob'),db);assert.equal(response.status,200);assert.equal((await response.json()).result.isError,true);
});

test('MCP missing and other-owner projects return identical tool errors without exposing records', async t => {
  const {db,store}=fixture(t);const {project}=await store.upsertProject('alice',{name:'Confidential project name'});
  await store.recordEvents('alice',batch(project.id,[event('run_started',{message:'Confidential progress evidence'})]));
  for(const name of ['workflow_get_run','workflow_record_events']) {
    const replies=[];
    for(const [owner,id] of [['alice',randomUUID()],['bob',project.id]]) {
      const args=name==='workflow_get_run'?{projectId:id,runId:'run-001'}:batch(id,[event('run_started')]);
      const response=await handleWorkflowMcp(rpc('tools/call',{name,arguments:args},owner),db);
      assert.equal(response.status,200);const body=await response.json();replies.push(body);
      assert.equal(body.result.isError,true);assert.equal(body.error,undefined);
      assert.deepEqual(body.result.structuredContent,{error:{code:'NOT_FOUND',message:'Project was not found.',status:404}});
      assert.deepEqual(JSON.parse(body.result.content[0].text),body.result.structuredContent);
      assert.ok(!JSON.stringify(body).includes('Confidential'));assert.ok(!JSON.stringify(body).includes(project.id));
    }
    assert.deepEqual(replies[0],replies[1]);
  }
  const missingRun=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_get_run',arguments:{projectId:project.id,runId:'missing-run'}},'alice'),db);
  assert.equal(missingRun.status,200);assert.deepEqual((await missingRun.json()).result.structuredContent,{error:{code:'NOT_FOUND',message:'Run was not found.',status:404}});
  const normal=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_get_run',arguments:{projectId:project.id,runId:'run-001'}},'alice'),db);
  assert.equal(normal.status,200);const data=(await normal.json()).result;assert.equal(data.isError,false);assert.equal(data.structuredContent.events.length,1);assert.equal(data.structuredContent.events[0].message,'Confidential progress evidence');
});

test('MCP conflicting content is a tool error and preserves the original run for subsequent reads', async t => {
  const {db,store}=fixture(t);const {project}=await store.upsertProject('alice',{name:'Project'});const original=event('run_started',{message:'Original content'});
  await store.recordEvents('alice',batch(project.id,[original]));
  const response=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_record_events',arguments:batch(project.id,[event('progress',{message:'Must not be partially written'}),{...original,message:'Replacement content'}])},'alice'),db);
  assert.equal(response.status,200);const body=await response.json();assert.equal(body.result.isError,true);assert.equal(body.result.structuredContent.error.code,'EVENT_CONFLICT');assert.equal(body.result.structuredContent.error.status,409);
  const read=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_get_run',arguments:{projectId:project.id,runId:'run-001'}},'alice'),db);
  assert.equal(read.status,200);const data=(await read.json()).result;assert.equal(data.isError,false);assert.equal(data.structuredContent.events.length,1);assert.equal(data.structuredContent.events[0].message,'Original content');
});

test('MCP input validation uses tool results while unknown tools remain JSON-RPC errors', async t => {
  const {db}=fixture(t);
  const invalid=await handleWorkflowMcp(rpc('tools/call',{name:'workflow_get_run',arguments:{projectId:'invalid',runId:'run-001'}},'alice'),db);
  assert.equal(invalid.status,200);const invalidBody=await invalid.json();assert.equal(invalidBody.result.isError,true);assert.deepEqual(invalidBody.result.structuredContent,{error:{code:'INVALID_REQUEST',message:'Invalid project ID.',status:400}});
  const unknown=await handleWorkflowMcp(rpc('tools/call',{name:'unknown_tool',arguments:{}},'alice'),db);
  assert.equal(unknown.status,200);assert.deepEqual(await unknown.json(),{jsonrpc:'2.0',id:1,error:{code:-32602,message:'Unknown workflow tool.'}});
});

test('MCP identity and origin denials retain HTTP 403 and internal details stay private', async t => {
  const {db}=fixture(t);const body={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'workflow_get_run',arguments:{projectId:randomUUID(),runId:'run-001'}}};
  for(const denied of [request('POST','/mcp',null,body),request('POST','/mcp','alice',body,{origin:'https://different.example'})]) {
    const response=await handleWorkflowMcp(denied,db);assert.equal(response.status,403);const result=await response.json();assert.equal(result.error.code,-32001);assert.equal(result.result,undefined);
  }
  const brokenDb={prepare(){throw new Error('private database path and credentials');},batch(){}};
  const response=await handleWorkflowMcp(request('POST','/mcp','alice',body),brokenDb);assert.equal(response.status,500);const result=await response.json();assert.equal(result.error.code,-32603);assert.ok(!JSON.stringify(result).includes('private database'));assert.equal(result.error.message,'The workflow service could not process this request.');
});
