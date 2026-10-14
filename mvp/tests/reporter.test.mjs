import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {getReporterSource} from '../public/reporter-template.mjs';
import {validateEventBatch,MAX_BODY_BYTES} from '../lib/workflow-store.mjs';

const projectId='11111111-1111-4111-8111-111111111111';
const origin='https://workflow.example';
const connectorId='asdk_app_sites_64daa61f2ae88191bd8a23a475201928';
function config() {return {schemaVersion:2,defaultWorkflowId:'reverse',reporting:{enabled:true,projectId,siteUrl:origin,server:'workflow-mcp'},workflows:[{id:'reverse',primaryAgent:'B',agents:[{id:'A',enabled:true,cli:'codex'},{id:'B',enabled:true,cli:'codex'}]}]};}
function event(type='progress',extra={}) {return {type,message:'공개 진행 요약',runId:'run-one',workflowId:'reverse',...extra};}
function mockRemote() {
  const calls=[],saved=new Map();let sequence=0;
  const call=async input=>{
    const args=validateEventBatch(input.arguments);calls.push(structuredClone(input));
    const acceptedEventIds=[],duplicateEventIds=[];
    for(const item of args.events) {
      if(saved.has(item.id)){assert.deepEqual(saved.get(item.id).event,item);duplicateEventIds.push(item.id);}
      else{saved.set(item.id,{event:item,sequence:++sequence});acceptedEventIds.push(item.id);}
    }
    return {isError:false,structuredContent:{run:{projectId:args.projectId,runId:args.runId,workflowId:args.workflowId},accepted:acceptedEventIds.length,duplicates:duplicateEventIds.length,acceptedEventIds,duplicateEventIds,lastCursor:sequence}};
  };
  return {calls,saved,call};
}
async function fixture(t) {
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-reporter-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=path.join(root,'reporter.mjs');await writeFile(file,getReporterSource());
  const implementation=await import(pathToFileURL(file).href);
  const outbox=path.join(root,'.workflow','reporting','outbox.json');
  return {root,module:implementation,outbox,async state(){return JSON.parse(await readFile(outbox,'utf8'));}};
}

test('reporting disabled performs no file or native operations',async t=>{
  const {root,module,outbox}=await fixture(t);let calls=0;
  for(const configuration of [{},{reporting:{enabled:false}}]) {
    const reporter=module.createRunReporter({root,config:configuration,callTool:async()=>{calls++;}});
    assert.equal((await reporter.report({type:'anything'})).enabled,false);
    assert.equal((await reporter.flush()).enabled,false);
    assert.equal((await reporter.preflight()).enabled,false);
  }
  assert.equal(calls,0);await assert.rejects(access(outbox),{code:'ENOENT'});
});

test('run_started is durable before transmission, uses primary Codex and validates complete ACK',async t=>{
  const {root,module,outbox,state}=await fixture(t),remote=mockRemote();
  const reporter=module.createRunReporter({root,config:config(),callTool:async input=>{
    const persisted=await state();assert.equal(persisted.pending[0].event.id,input.arguments.events[0].id);
    return remote.call(input);
  }});
  const local=await reporter.preflight();assert.equal(local.authenticationVerified,false);assert.equal(remote.calls.length,0);
  await assert.rejects(reporter.report(event('stage_started')),/first recorded event/);
  const result=await reporter.report(event('run_started',{agentId:'A'}));
  assert.equal(result.delivered,1);assert.equal(result.pending,0);
  assert.equal(remote.calls[0].agentId,'B');assert.equal(remote.calls[0].tool,'workflow_record_events');
  assert.equal(remote.calls[0].server,'workflow-mcp');assert.equal(remote.calls[0].expectedOrigin,origin);
  assert.equal(remote.calls[0].arguments.events[0].agentId,'A','task agent and authentication carrier are independent');
  assert.equal((await state()).pending.length,0);assert.ok(outbox.endsWith('outbox.json'));
});

test('lost server acknowledgement retries the same UUID after process restart without duplicate data',async t=>{
  const {root,module,state}=await fixture(t),remote=mockRemote();
  const first=module.createRunReporter({root,config:config(),callTool:async input=>{await remote.call(input);throw new Error('secret-transport-fixture');}});
  await assert.rejects(first.report(event('run_started')),error=>error.code==='REPORTING_TRANSPORT_FAILED'&&error.pending===1);
  const pending=await state();assert.equal(pending.pending.length,1);assert.ok(!JSON.stringify(pending).includes('secret-transport-fixture'));
  const original=structuredClone(pending.pending[0].event);
  const second=module.createRunReporter({root,config:config(),callTool:remote.call});
  assert.equal((await second.flush()).delivered,1);
  assert.equal(remote.saved.size,1);assert.deepEqual(remote.calls[1].arguments.events[0],original);
  assert.equal((await state()).pending.length,0);assert.equal((await state()).lastError,null);
  await second.report(event('run_completed'));assert.equal(remote.saved.size,2);
});

test('concurrent reporter instances serialize events and capture only explicitly public fields',async t=>{
  const {root,module,state}=await fixture(t),remote=mockRemote();
  const first=module.createRunReporter({root,config:config(),callTool:remote.call});
  const second=module.createRunReporter({root,config:config(),callTool:remote.call});
  const mutable=event('progress',{message:'original public message',reasoning:'PRIVATE_REASONING',raw:{token:'SECRET_TOKEN'},prompt:'PRIVATE_PROMPT',attempt:3,evidence:['public.txt:4']});
  const pending=[first.report(event('run_started')),second.report(mutable),first.report(event('handoff')),second.report(event('run_completed'))];
  mutable.message='changed later';mutable.evidence[0]='changed later';
  await Promise.all(pending);await first.flush();
  const events=[...remote.saved.values()].map(value=>value.event);
  assert.deepEqual(events.map(item=>item.type),['run_started','progress','handoff','run_completed']);
  assert.equal(events[1].message,'original public message');assert.deepEqual(events[1].evidence,['public.txt:4']);
  const combined=JSON.stringify([remote.calls,await state()]);
  for(const privateText of ['PRIVATE_REASONING','SECRET_TOKEN','PRIVATE_PROMPT','changed later'])assert.ok(!combined.includes(privateText));
  await assert.rejects(first.report(event('reasoning')),/Unsupported/);
  assert.equal(remote.saved.size,4);
});

test('incomplete, wrong-run, and error acknowledgements retain the complete batch for safe replay',async t=>{
  const {root,module,state}=await fixture(t),remote=mockRemote();let variant=0;
  const reporter=module.createRunReporter({root,config:config(),callTool:async input=>{
    const result=await remote.call(input);
    if(variant===0)result.structuredContent.acceptedEventIds=[];
    if(variant===1)result.structuredContent.run.runId='wrong-run';
    if(variant===2)return {isError:true,content:[{type:'text',text:'unsafe error text'}]};
    if(variant===3)return {content:[{type:'text',text:JSON.stringify(result.structuredContent)}]};
    return result;
  }});
  await assert.rejects(reporter.report(event('run_started')),error=>error.code==='REPORTING_BAD_ACK');
  const id=(await state()).pending[0].event.id;
  variant=1;await assert.rejects(reporter.flush(),error=>error.code==='REPORTING_BAD_ACK');
  variant=2;await assert.rejects(reporter.flush(),error=>error.code==='REPORTING_REMOTE_ERROR');
  assert.equal((await state()).pending[0].event.id,id);
  variant=3;await reporter.flush();assert.equal((await state()).pending.length,0);assert.equal(remote.saved.size,1);
});

test('offline backlog flush respects 100-event batch boundaries and run order',async t=>{
  const {root,module,state}=await fixture(t),remote=mockRemote();let online=false;
  const reporter=module.createRunReporter({root,config:config(),callTool:async input=>{if(!online)throw new Error('offline');return remote.call(input);}});
  await assert.rejects(reporter.report(event('run_started')));
  for(let i=0;i<104;i++)await assert.rejects(reporter.report(event('progress',{message:String(i)})));
  await assert.rejects(reporter.report(event('run_started',{runId:'run-two'})));
  await assert.rejects(reporter.report(event('progress',{runId:'run-two',message:'second run'})));
  await assert.rejects(reporter.report(event('run_completed')));
  assert.equal((await state()).pending.length,108);
  online=true;const result=await reporter.flush();assert.equal(result.delivered,108);
  assert.deepEqual(remote.calls.map(call=>[call.arguments.runId,call.arguments.events.length]),[['run-one',100],['run-one',5],['run-two',2],['run-one',1]]);
  assert.deepEqual([...remote.saved.values()].slice(1,105).map(item=>item.event.message),Array.from({length:104},(_,i)=>String(i)));
});

test('HTTPS drains 100 queued events in 40/40/20 and retries only unacknowledged UUIDs after a lost ACK',async t=>{
  for(const loseSecondAck of [false,true]){
    const {root,module,state}=await fixture(t),remote=mockRemote(),configuration=config();
    configuration.reporting={enabled:true,projectId,siteUrl:origin,transport:'https'};
    let online=false,transmissions=0;const pendingBefore=[],acknowledgements=[];
    const send=async input=>{
      if(!online)throw new Error('offline fixture');
      pendingBefore.push((await state()).pending.length);transmissions++;
      const reply=await remote.call(input);
      if(loseSecondAck&&transmissions===2)throw new Error('ack lost after remote commit');
      acknowledgements.push(reply.structuredContent);return reply;
    };
    const reporter=module.createRunReporter({root,config:configuration,callTool:send});
    await assert.rejects(reporter.report(event('run_started')));
    for(let index=1;index<100;index++)await assert.rejects(reporter.report(event('progress',{message:String(index)})));
    const original=(await state()).pending.map(item=>item.event.id);assert.equal(original.length,100);online=true;
    if(loseSecondAck){
      await assert.rejects(reporter.flush(),error=>error.code==='REPORTING_TRANSPORT_FAILED'&&error.pending===60);
      assert.deepEqual((await state()).pending.map(item=>item.event.id),original.slice(40));assert.equal(remote.saved.size,80);
      const restarted=module.createRunReporter({root,config:configuration,callTool:send});assert.equal((await restarted.flush()).delivered,60);
      assert.deepEqual(remote.calls.map(call=>call.arguments.events.length),[40,40,40,20]);
      assert.deepEqual(remote.calls[1].arguments.events,remote.calls[2].arguments.events);
      assert.equal(acknowledgements[1].duplicates,40);assert.deepEqual(pendingBefore,[100,60,60,20]);
    }else{
      assert.equal((await reporter.flush()).delivered,100);assert.deepEqual(remote.calls.map(call=>call.arguments.events.length),[40,40,20]);assert.deepEqual(pendingBefore,[100,60,20]);
    }
    assert.deepEqual([...remote.saved.keys()],original);assert.equal(remote.saved.size,100);assert.equal((await state()).pending.length,0);assert.equal((await state()).runs['run-one'].lastCursor,100);
    assert.deepEqual(acknowledgements.map(ack=>ack.accepted+ack.duplicates),[40,40,20]);
  }
});

test('Unicode summaries and evidence are visibly bounded and batches fit the HTTP JSON-RPC limit',async t=>{
  const {root,module,state}=await fixture(t),remote=mockRemote();let online=false;
  const reporter=module.createRunReporter({root,config:config(),callTool:async input=>{if(!online)throw new Error('offline');return remote.call(input);}});
  await assert.rejects(reporter.report(event('run_started')));
  const verbose={message:'한😀'.repeat(4000),evidence:Array.from({length:25},()=> '검증😀'.repeat(600))};
  for(let i=0;i<9;i++)await assert.rejects(reporter.report(event('stage_completed',verbose)));
  const queued=(await state()).pending[1].event;
  assert.ok(queued.message.length<=4000);assert.ok(queued.message.endsWith('[truncated]'));
  assert.equal(queued.evidence.length,20);assert.ok(queued.evidence.slice(0,19).every(item=>item.length<=1000));
  assert.match(queued.evidence[19],/omitted/);
  online=true;await reporter.flush();assert.ok(remote.calls.length>1);
  for(const call of remote.calls) {
    const body={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:call.tool,arguments:call.arguments}};
    assert.ok(Buffer.byteLength(JSON.stringify(body))<=MAX_BODY_BYTES);
    validateEventBatch(call.arguments);
  }
  assert.equal(remote.saved.size,10);
});

test('configuration, arbitrary roles, and carrier fallback do not invent credentials or providers',async t=>{
  const {root,module}=await fixture(t),remote=mockRemote();
  const fallback=config();fallback.workflows[0].agents[1].cli='claude';
  await module.createRunReporter({root,config:fallback,callTool:remote.call}).report(event('run_started'));
  assert.equal(remote.calls[0].agentId,'A');
  const claudeOnly=config();claudeOnly.workflows[0].agents.forEach(agent=>agent.cli='claude');
  const claudeReporter=module.createRunReporter({root,config:claudeOnly,callTool:remote.call});
  const readiness=await claudeReporter.preflight();assert.equal(readiness.cli,'claude');assert.equal(readiness.agentId,'B');
  await claudeReporter.report(event('run_started',{runId:'claude-run'}));
  assert.equal(remote.calls[1].agentId,'B');
  const noCarrier=config();noCarrier.workflows[0].agents.forEach(agent=>agent.enabled=false);
  await assert.rejects(module.createRunReporter({root,config:noCarrier,callTool:remote.call}).preflight(),error=>error.code==='REPORTING_UNSUPPORTED');
  for(const siteUrl of ['http://workflow.example','https://user:pass@workflow.example','https://workflow.example/mcp','https://workflow.example?token=bad','https://workflow.example/#fragment']) {
    const invalid=config();invalid.reporting.siteUrl=siteUrl;assert.throws(()=>module.createRunReporter({root,config:invalid}),/HTTPS web origin/);
  }
  for(const server of ['',123,'two servers','x\nAuthorization: bad']) {
    const invalid=config();invalid.reporting.server=server;assert.throws(()=>module.createRunReporter({root,config:invalid}),/MCP server/);
  }
  const invalid=config();invalid.reporting.projectId='../project';assert.throws(()=>module.createRunReporter({root,config:invalid}),/UUID/);
  assert.equal(remote.calls.length,2);
});

test('destination changes and corrupted outboxes fail closed without modifying preserved events',async t=>{
  const {root,module,outbox,state}=await fixture(t);let calls=0;
  const first=module.createRunReporter({root,config:config(),callTool:async()=>{calls++;throw new Error('offline');}});
  await assert.rejects(first.report(event('run_started')));const original=await readFile(outbox,'utf8');
  const other=config();other.reporting.siteUrl='https://other.example';
  await assert.rejects(module.createRunReporter({root,config:other,callTool:async()=>{calls++;}}).flush(),error=>error.code==='REPORTING_DESTINATION_CHANGED');
  assert.equal(await readFile(outbox,'utf8'),original);
  const broken=await state();broken.pending[0].event.reasoning='do not send';await writeFile(outbox,JSON.stringify(broken));
  await assert.rejects(first.flush(),error=>error.code==='REPORTING_OUTBOX_INVALID');
  assert.equal(calls,1);
});

test('a live cross-process outbox lock never permits an uncoordinated overwrite',async t=>{
  const {root,module,outbox}=await fixture(t);const directory=path.dirname(outbox);await mkdir(directory,{recursive:true});
  const lock=path.join(directory,'outbox.lock');const owner={pid:process.pid,token:'other-instance'};await writeFile(lock,JSON.stringify(owner));
  const reporter=module.createRunReporter({root,config:config(),callTool:async()=>assert.fail('must not call')});
  await assert.rejects(reporter.report(event('run_started')),error=>error.code==='REPORTING_LOCKED');
  assert.deepEqual(JSON.parse(await readFile(lock,'utf8')),owner);await assert.rejects(access(outbox),{code:'ENOENT'});
});

test('managed Site reporting binds exact public connector identity without supplying credentials',async t=>{
  const {root,module,state}=await fixture(t),remote=mockRemote();
  const managed=config();delete managed.reporting.server;managed.reporting.connectorId=connectorId;
  const reporter=module.createRunReporter({root,config:managed,callTool:remote.call});
  await reporter.report(event('run_started'));
  assert.equal(remote.calls[0].expectedConnectorId,connectorId);
  assert.equal(remote.calls[0].expectedOrigin,origin);
  assert.equal(remote.calls[0].tool,'workflow_record_events','native transport resolves the verified managed tool name');
  assert.deepEqual(Object.keys(remote.calls[0]).sort(),['agentId','arguments','expectedConnectorId','expectedOrigin','root','server','tool']);
  assert.equal((await state()).destination.connectorId,connectorId);
  const changed=structuredClone(managed);changed.reporting.connectorId='asdk_app_sites_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  await assert.rejects(module.createRunReporter({root,config:changed,callTool:remote.call}).flush(),error=>error.code==='REPORTING_DESTINATION_CHANGED');
  assert.equal(remote.calls.length,1);
});

test('malformed managed connector IDs fail before transport and direct MCP remains optional',async t=>{
  const {root,module}=await fixture(t),remote=mockRemote();
  for(const value of ['',null,42,'codex_apps','asdk_app_sites_123','asdk_app_sites_'+'a'.repeat(32)+'\n','asdk_app_sites_'+'a'.repeat(33),'asdk_app_sites_'+'A'.repeat(32)]) {
    const invalid=config();invalid.reporting.connectorId=value;
    assert.throws(()=>module.createRunReporter({root,config:invalid,callTool:remote.call}),/exact managed Sites app ID/);
  }
  await module.createRunReporter({root,config:config(),callTool:remote.call}).report(event('run_started'));
  assert.equal(Object.hasOwn(remote.calls[0],'expectedConnectorId'),false);
  assert.equal(remote.calls[0].expectedOrigin,origin);
});
