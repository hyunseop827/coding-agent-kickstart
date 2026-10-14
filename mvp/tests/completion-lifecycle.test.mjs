import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate as nextTick} from 'node:timers/promises';
import {getHandoffRuntimeSource} from '../public/handoff-runtime.mjs';
import {getHandoffModelSource,createHandoffPreset} from '../public/handoff-model.mjs';

// Exercise the generated runtime and real state/lock files with bounded fake
// adapters. No native CLI, terminal window, credentials, or model is used.
const done=()=>({exitCode:0,result:{status:'done',summary:'Fixture work verified',handoff:'Fixture evidence',evidence:['result.txt:1'],question:''}});
const delivered=()=>({status:'delivered',modelTurn:true,toolCalls:0});
const deferred=()=>{let resolve;const promise=new Promise(ready=>{resolve=ready;});return {promise,resolve};};
async function deadline(promise){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Lifecycle fixture did not reach its checkpoint')),3000);})]);}finally{clearTimeout(timer);}}

async function fixture(t,{pair=['claude','codex'],primaryAgent='B'}={}){
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-completion-lifecycle-'));
  t.after(async()=>{
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-completion-lifecycle-'));
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  const lib=path.join(root,'.workflow/lib');await mkdir(lib,{recursive:true});
  await writeFile(path.join(lib,'model.mjs'),getHandoffModelSource());
  await writeFile(path.join(lib,'handoff.mjs'),getHandoffRuntimeSource());
  const workflow={id:'completion-flow',name:'Completion lifecycle',primaryAgent,commonInstructions:'Keep existing native sessions',steps:'A builds; B reviews',agents:['A','B'].map((id,index)=>({id,enabled:true,cli:pair[index],model:'model-'+id,editMode:'configured',role:index?'review':'build',instructions:'Fixture '+id})),handoff:createHandoffPreset('review')};
  const config={schemaVersion:2,project:{name:'Completion fixture',context:'Known context'},defaultWorkflowId:workflow.id,workflows:[workflow]};
  await writeFile(path.join(root,'.workflow/project.json'),JSON.stringify(config));
  await writeFile(path.join(root,'.workflow/PROJECT_CONTEXT.md'),'Confirmed shared context');
  const docs=path.join(root,'.workflow/workflows',workflow.id);await mkdir(docs,{recursive:true});
  for(const name of ['WORKFLOW','COMMON','A','B'])await writeFile(path.join(docs,name+'.md'),name+' fixture instructions');
  await writeFile(path.join(root,'request.txt'),'Execute and independently verify the fixture request.');
  await writeFile(path.join(root,'answer.txt'),'Confirmed fixture answer.');
  const runtime=await import(pathToFileURL(path.join(lib,'handoff.mjs')).href);
  const stateFile=id=>path.join(root,'.workflow/runs',id,'state.json');
  return {root,workflow,runtime,stateFile,readState:async id=>JSON.parse(await readFile(stateFile(id),'utf8')),lock:async()=>JSON.parse(await readFile(path.join(root,'.workflow/run.lock'),'utf8'))};
}

const closedReceipt=workflow=>({status:'closed',reason:'completed_and_reported',agents:workflow.agents.filter(agent=>agent.enabled).map(agent=>({agent:agent.id,cli:agent.cli,status:'closed'}))});
async function unlocked(f){await assert.rejects(f.lock(),{code:'ENOENT'});}

test('completion waits for terminal and notice progress acknowledgements before closing, then persists receipt and releases lock',async t=>{
  const f=await fixture(t),order=[],terminalEntered=deferred(),terminalAck=deferred(),progressEntered=deferred(),progressAck=deferred(),logs=[];
  const controller=new AbortController(),receipt=closedReceipt(f.workflow);let closeCalls=0;
  const adapter=async()=>done();
  adapter.notice=async input=>{order.push('notice');assert.equal(input.agentId,'B');assert.equal(input.notice.status,'completed');assert.equal(order.at(-2),'terminal-ack');return delivered();};
  adapter.closeCompleted=async({state,signal})=>{
    closeCalls++;order.push('close');assert.equal(signal,controller.signal);
    assert.deepEqual(order,['terminal-pending','terminal-ack','notice','progress-pending','progress-ack','close']);
    assert.equal(state.status,'completed');assert.equal(state.notices.at(-1).status,'delivered');
    assert.deepEqual(state.snapshot.modelAssignments,{A:'model-A',B:'model-B'});
    assert.equal((await f.readState(state.id)).notices.at(-1).status,'delivered');
    assert.equal((await f.lock()).runId,state.id,'The project remains locked while closure runs');
    state.snapshot.workflow.name='MUTATED_ADAPTER_COPY';
    return receipt;
  };
  const runner=f.runtime.createRuntime({root:f.root,adapter,signal:controller.signal,log:line=>logs.push(line),onEvent:async event=>{
    if(event.type==='run_completed'){order.push('terminal-pending');terminalEntered.resolve();await terminalAck.promise;order.push('terminal-ack');}
    if(event.type==='progress'){order.push('progress-pending');progressEntered.resolve();await progressAck.promise;order.push('progress-ack');}
  }});
  const pending=runner.run(['run','--request-file','request.txt']);pending.catch(()=>{});
  let state;
  try{
    await deadline(terminalEntered.promise);await nextTick();assert.equal(closeCalls,0);assert.deepEqual(order,['terminal-pending']);
    terminalAck.resolve();await deadline(progressEntered.promise);await nextTick();assert.equal(closeCalls,0);
    progressAck.resolve();state=await pending;
  }finally{terminalAck.resolve();progressAck.resolve();await pending.catch(()=>{});}
  assert.equal(closeCalls,1);assert.equal(state.status,'completed');assert.deepEqual(state.windowClosure,receipt);
  const stored=await f.readState(state.id);assert.deepEqual(stored.windowClosure,receipt);assert.equal(stored.snapshot.workflow.name,'Completion lifecycle');
  assert.deepEqual(JSON.parse(logs.at(-1)).windowClosure,receipt);await unlocked(f);
  const statusLogs=[];
  await f.runtime.createRuntime({root:f.root,adapter,log:line=>statusLogs.push(line)}).run(['status',state.id]);
  assert.deepEqual(JSON.parse(statusLogs.at(-1)).windowClosure,receipt);assert.equal(closeCalls,1,'Reading status must never repeat closure');
});

test('completed closure receives the correct pair and primary for all four provider assignments',async t=>{
  for(const pair of [['claude','claude'],['claude','codex'],['codex','claude'],['codex','codex']])for(const primaryAgent of ['A','B']){
    const f=await fixture(t,{pair,primaryAgent}),calls=[];
    const adapter=async({agent})=>{calls.push(agent.id);return done();};
    adapter.notice=async({agentId,cli})=>{assert.equal(agentId,primaryAgent);assert.equal(cli,pair[primaryAgent==='A'?0:1]);return delivered();};
    adapter.closeCompleted=async({state})=>{
      assert.deepEqual(state.snapshot.workflow.agents.map(agent=>agent.cli),pair);
      assert.equal(state.notices.at(-1).agentId,primaryAgent);return closedReceipt(f.workflow);
    };
    const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
    assert.deepEqual(calls,['A','B']);assert.equal(state.windowClosure.status,'closed');assert.equal(state.windowClosure.agents.length,2);await unlocked(f);
  }
});

test('a question keeps windows open; resume requires a new delivered completion notice before closure',async t=>{
  for(const completionNotice of [false,true]){
    const f=await fixture(t);let stageCalls=0,closeCalls=0;const noticeStatuses=[];
    const adapter=async()=>++stageCalls===1?{exitCode:0,result:{...done().result,status:'needs_input',question:'Confirm the fixture detail?'}}:done();
    adapter.notice=async({notice})=>{noticeStatuses.push(notice.status);return delivered();};
    adapter.closeCompleted=async()=>{closeCalls++;return closedReceipt(f.workflow);};
    const paused=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
    assert.equal(paused.status,'paused');assert.equal(closeCalls,0);assert.deepEqual(noticeStatuses,['paused']);await unlocked(f);
    if(!completionNotice)delete adapter.notice;
    const completed=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['resume',paused.id,'--answer-file','answer.txt']);
    assert.equal(completed.status,'completed');assert.equal(completed.id,paused.id);assert.equal(completed.answers.length,1);
    assert.equal(closeCalls,completionNotice?1:0,'A prior question notice does not acknowledge completion');
    assert.equal(completed.windowClosure.status,completionNotice?'closed':'kept_open');await unlocked(f);
  }
});

test('a failed stage never closes windows even when its failure notice is delivered',async t=>{
  const f=await fixture(t);let closeCalls=0;
  const adapter=async()=>({exitCode:1,stderr:'fixture stage failed'});
  adapter.notice=async({notice})=>{assert.equal(notice.status,'failed');return delivered();};
  adapter.closeCompleted=async()=>{closeCalls++;return closedReceipt(f.workflow);};
  const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
  assert.equal(state.status,'failed');assert.equal(state.notices.at(-1).status,'delivered');assert.equal(closeCalls,0);await unlocked(f);
});

test('completed work keeps windows open when the primary notice is absent or fails',async t=>{
  for(const mode of ['missing','throw','failed-receipt']){
    const f=await fixture(t);let closeCalls=0;const adapter=async()=>done();
    if(mode!=='missing')adapter.notice=async()=>{if(mode==='throw')throw new Error('fixture notice unavailable');return {status:'failed',error:'fixture delivery rejected'};};
    adapter.closeCompleted=async()=>{closeCalls++;return closedReceipt(f.workflow);};
    const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
    assert.equal(state.status,'completed');assert.equal(closeCalls,0);assert.equal(state.windowClosure.status,'kept_open');
    assert.equal((await f.readState(state.id)).status,'completed');await unlocked(f);
  }
});

test('failed terminal or notice progress acknowledgement prevents closure without losing completed results',async t=>{
  for(const failureType of ['run_completed','progress']){
    const f=await fixture(t);let closeCalls=0;const adapter=async()=>done();adapter.notice=async()=>delivered();
    adapter.closeCompleted=async()=>{closeCalls++;return closedReceipt(f.workflow);};
    const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{},onEvent:async event=>{if(event.type===failureType)throw new Error('fixture '+failureType+' ACK unavailable');}}).run(['run','--request-file','request.txt']);
    assert.equal(state.status,'completed');assert.equal(state.notices.at(-1).status,'delivered');assert.equal(closeCalls,0);
    assert.match(state.reportingError,/ACK unavailable/);assert.equal(state.windowClosure.status,'kept_open');
    const stored=await f.readState(state.id);assert.equal(stored.status,'completed');assert.equal(stored.reportingError,state.reportingError);await unlocked(f);
  }
});

test('uncertain notice cleanup keeps windows and the project lock while preserving completed work',async t=>{
  const f=await fixture(t);let closeCalls=0;const adapter=async()=>done();
  adapter.notice=async()=>{throw Object.assign(new Error('fixture notice child still active'),{cleanupRequired:true});};
  adapter.closeCompleted=async()=>{closeCalls++;return closedReceipt(f.workflow);};
  const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
  assert.equal(state.status,'completed');assert.equal(state.cleanupRequired,true);assert.equal(closeCalls,0);assert.equal(state.windowClosure.status,'kept_open');
  const lock=await f.lock();assert.equal(lock.runId,state.id);assert.equal(lock.cleanupRequired,true);assert.equal((await f.readState(state.id)).cleanupRequired,true);
});

test('abort after delivered notice and before closure keeps windows without undoing completed work',async t=>{
  const f=await fixture(t),controller=new AbortController();let closeCalls=0;const adapter=async()=>done();adapter.notice=async()=>delivered();
  adapter.closeCompleted=async()=>{closeCalls++;return closedReceipt(f.workflow);};
  const state=await f.runtime.createRuntime({root:f.root,adapter,signal:controller.signal,log:()=>{},onEvent:async event=>{if(event.type==='progress')controller.abort(new Error('fixture cancellation after notice'));}}).run(['run','--request-file','request.txt']);
  assert.equal(state.status,'completed');assert.equal(state.notices.at(-1).status,'delivered');assert.equal(closeCalls,0);assert.equal(state.windowClosure.status,'kept_open');await unlocked(f);
});

test('closure exception is persisted separately and cannot convert completed work to failure or retain its lock',async t=>{
  const f=await fixture(t),logs=[];const adapter=async()=>done();adapter.notice=async()=>delivered();
  adapter.closeCompleted=async()=>{throw new Error('fixture identity changed before close');};
  const state=await f.runtime.createRuntime({root:f.root,adapter,log:line=>logs.push(line)}).run(['run','--request-file','request.txt']);
  assert.equal(state.status,'completed');assert.ok(state.attempts.every(attempt=>attempt.status==='completed'));assert.equal(state.notices.at(-1).status,'delivered');
  assert.equal(state.windowClosure.status,'kept_open');assert.match(state.windowClosure.error||state.windowClosure.reason,/identity changed/);
  const stored=await f.readState(state.id);assert.deepEqual(stored.windowClosure,state.windowClosure);assert.equal(stored.status,'completed');
  assert.deepEqual(JSON.parse(logs.at(-1)).windowClosure,state.windowClosure);await unlocked(f);
});

test('a structured refusal from the closer is retained as a completed run with windows kept open',async t=>{
  const f=await fixture(t),receipt={status:'kept_open',reason:'one_session_busy',agents:[{agent:'A',status:'kept_open',reason:'busy'},{agent:'B',status:'kept_open',reason:'peer_busy'}]};
  const adapter=async()=>done();adapter.notice=async()=>delivered();adapter.closeCompleted=async()=>receipt;
  const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
  assert.equal(state.status,'completed');assert.deepEqual(state.windowClosure,receipt);assert.deepEqual((await f.readState(state.id)).windowClosure,receipt);await unlocked(f);
});

test('malformed closure receipts fail closed while completed state and lock release remain reliable',async t=>{
  for(const receipt of [undefined,null,{}, {status:'closed'}, {status:'unknown',agents:[]}, {status:'closed',agents:{}}]){
    const f=await fixture(t);const adapter=async()=>done();adapter.notice=async()=>delivered();adapter.closeCompleted=async()=>receipt;
    const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.txt']);
    assert.equal(state.status,'completed');assert.equal(state.windowClosure.status,'kept_open');assert.ok(state.windowClosure.error||state.windowClosure.reason);
    assert.equal((await f.readState(state.id)).status,'completed');await unlocked(f);
  }
});
