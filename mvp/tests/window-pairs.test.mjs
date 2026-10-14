import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {getHandoffRuntimeSource} from '../public/handoff-runtime.mjs';
import {getHandoffModelSource} from '../public/handoff-model.mjs';

// The shared guard is real; provider turns and the finite Windows observer are
// controlled fixtures. Native process-handle behavior has separate native tests.
const done={exitCode:0,result:{status:'done',summary:'done',handoff:'',evidence:[],question:''}};
const lost=agentId=>Object.assign(new Error('Required window '+agentId+' closed.'),{name:'AbortError',code:'NATIVE_WINDOW_CLOSED',agentId});
async function fixture(t,{pair=['codex','claude'],disabled,primary='B'}={}) {
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-window-pairs-'));
  t.after(async()=>{
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  const directory=path.join(root,'.workflow','lib');await mkdir(directory,{recursive:true});
  await writeFile(path.join(directory,'model.mjs'),getHandoffModelSource());
  await writeFile(path.join(directory,'handoff.mjs'),getHandoffRuntimeSource());
  const modules={};
  for(const [cli,createName,noticeName] of [['codex','createNativeStageAdapter','deliverNativeNotice'],['claude','createClaudeStageAdapter','deliverClaudeNotice']]) {
    await writeFile(path.join(directory,'native-'+cli+'.mjs'),`let hooks;
      export function configure(value){hooks=value;}
      export function ${createName}(){const adapter=input=>hooks.stage(input);adapter.preflight=(clis,context)=>hooks.preflight?.(clis,context);return adapter;}
      export function ${noticeName}(input){return hooks.notice(input);}`);
    modules[cli]=await import(pathToFileURL(path.join(directory,'native-'+cli+'.mjs')).href);
    modules[cli].configure({stage:async()=>done,notice:async()=>({status:'delivered',modelTurn:true})});
  }
  const runtime=await import(pathToFileURL(path.join(directory,'handoff.mjs')).href);
  const workflow={id:'pair-windows',name:'Required windows',description:'',commonInstructions:'Follow request.',steps:'A does the work; B receives the result.',primaryAgent:primary,
    agents:['A','B'].map((id,index)=>({id,enabled:id!==disabled,cli:pair[index],role:'Configured role',instructions:id+' instructions'})),
    handoff:{enabled:true,entryStageId:'build',stageTimeoutSeconds:30,maxTransitions:3,stages:[{id:'build',name:'Build',agent:disabled==='A'?'B':'A',instructions:'Do requested work.',done:'$finish',revise:'$pause'}]}};
  const config={schemaVersion:2,project:{name:'Guard test',context:''},defaultWorkflowId:workflow.id,workflows:[workflow]};
  const snapshot={workflow,config},metadata={};
  for(const cli of new Set(pair))metadata[cli]={schemaVersion:1,root,workflowId:workflow.id,configHash:createHash('sha256').update(JSON.stringify(config)).digest('hex'),agents:workflow.agents.filter(agent=>agent.enabled&&agent.cli===cli).map(agent=>({agent:agent.id,cli,terminalPid:agent.id==='A'?1001:1002,terminalStartedTicks:agent.id==='A'?'12345':'23456'}))};
  const observers=[],reads=[];
  const readSessions=async({cli})=>{reads.push(cli);return metadata[cli];};
  const windowMonitorFactory=async input=>{const observer={...input,checks:0,closed:false};observers.push(observer);return {check:async()=>{observer.checks++;if(observer.failure)throw observer.failure;},close:async()=>{observer.closed=true;if(observer.cleanupFailure)throw observer.cleanupFailure;}};};
  const adapter=runtime.createTaskAdapter({root,readSessions,windowMonitorFactory,abortWaitMs:35});
  await writeFile(path.join(root,'.workflow','project.json'),JSON.stringify(config));
  const docs=path.join(root,'.workflow','workflows',workflow.id);await mkdir(docs,{recursive:true});
  await writeFile(path.join(root,'.workflow','PROJECT_CONTEXT.md'),'Project context');
  for(const name of ['WORKFLOW','COMMON','A','B'])await writeFile(path.join(docs,name+'.md'),name+' instructions');
  await writeFile(path.join(root,'request.md'),'An explicit bounded task');
  return {root,runtime,workflow,config,snapshot,metadata,modules,observers,reads,adapter,readSessions,windowMonitorFactory};
}
const preflight=f=>f.adapter.preflight([f.workflow.agents.find(agent=>agent.id===f.workflow.handoff.stages[0].agent).cli],{snapshot:f.snapshot,runId:'guard-test'});
const stageArgs=f=>({cli:f.workflow.agents[0].cli,agent:f.workflow.agents[0],prompt:'task',attemptDir:path.join(f.root,'attempt')});

for(const pair of [['codex','claude'],['claude','codex'],['claude','claude'],['codex','codex']]) {
  test(pair.join('/')+' monitors every enabled assignment during stages and primary notices',async t=>{
    const f=await fixture(t,{pair}),checked=[];
    for(const cli of new Set(pair))f.modules[cli].configure({stage:async()=>done,notice:async()=>({status:'delivered',modelTurn:true}),preflight:async clis=>checked.push({cli,clis})});
    await preflight(f);
    assert.deepEqual(new Set(checked.map(item=>item.cli)),new Set(pair));
    assert.ok(checked.every(item=>new Set(item.clis).size===new Set(pair).size));
    assert.deepEqual(await f.adapter(stageArgs(f)),done);
    assert.equal((await f.adapter.notice({cli:pair[1],agentId:'B',notice:{status:'completed'}})).status,'delivered');
    assert.equal(f.observers.length,3);
    for(const observer of f.observers){assert.deepEqual(observer.sessions.map(session=>session.agent).sort(),['A','B']);assert.ok(observer.checks>=2);assert.equal(observer.closed,true);assert.ok(observer.sessions.every(session=>session.terminalPid&&session.terminalStartedTicks));}
    assert.equal(f.reads.length,new Set(pair).size*3,'metadata is read anew for preflight, stage, and notice');
  });
}

test('disabled assignment does not create an extra required window or provider',async t=>{
  const f=await fixture(t,{pair:['claude','codex'],disabled:'B',primary:'A'});
  await preflight(f);await f.adapter(stageArgs(f));
  assert.ok(f.observers.every(observer=>observer.sessions.length===1&&observer.sessions[0].agent==='A'));
  assert.deepEqual(f.reads,['claude','claude']);
});

for(const pair of [['codex','claude'],['claude','codex']]) {
  for(const cleanupRequired of [false,true]) {
    test(pair.join('/')+' aborts the active stage when the other window closes and preserves provider cleanup '+cleanupRequired,async t=>{
      const f=await fixture(t,{pair});await preflight(f);const ordering=[];
      f.modules[pair[0]].configure({stage:async input=>{
        await input.onSession({threadId:'active-thread',turnId:'active-turn',terminalPid:1001});
        return new Promise((_,reject)=>{
          input.signal.addEventListener('abort',()=>{ordering.push('abort');setTimeout(()=>{ordering.push('provider-cleanup');const error=input.signal.reason;error.cleanupRequired=cleanupRequired;reject(error);},5);},{once:true});
          f.observers.at(-1).onLost(lost('B'));
        });
      }});
      await assert.rejects(f.adapter(stageArgs(f)),error=>error.code==='NATIVE_WINDOW_CLOSED'&&error.agentId==='B'&&Boolean(error.cleanupRequired)===cleanupRequired&&error.threadId==='active-thread'&&error.turnId==='active-turn');
      assert.deepEqual(ordering,['abort','provider-cleanup']);assert.equal(f.observers.at(-1).closed,true);
    });
  }
}

test('a primary notice also stops when the non-primary provider window closes',async t=>{
  const f=await fixture(t);await preflight(f);
  f.modules.claude.configure({notice:async input=>{
    await input.onSession({threadId:'notice-thread',turnId:'notice-turn',terminalPid:1002});
    return new Promise((_,reject)=>{input.signal.addEventListener('abort',()=>reject(Object.assign(input.signal.reason,{cleanupRequired:true})),{once:true});f.observers.at(-1).onLost(lost('A'));});
  }});
  await assert.rejects(f.adapter.notice({cli:'claude',agentId:'B',notice:{status:'completed'}}),error=>error.code==='NATIVE_WINDOW_CLOSED'&&error.agentId==='A'&&error.cleanupRequired&&error.modelTurn&&error.threadId==='notice-thread');
  assert.equal(f.observers.at(-1).closed,true);
});

test('an unresponsive provider is bounded and leaves cleanup required after window loss',async t=>{
  const f=await fixture(t);await preflight(f);
  f.modules.codex.configure({stage:()=>{f.observers.at(-1).onLost(lost('B'));return new Promise(()=>{});}});
  await assert.rejects(f.adapter(stageArgs(f)),error=>error.code==='NATIVE_WINDOW_CLOSED'&&error.cleanupRequired);
  assert.equal(f.observers.at(-1).closed,true);
});

test('metadata changes and missing windows reject before a new provider turn',async t=>{
  const f=await fixture(t);await preflight(f);let started=false;
  f.modules.codex.configure({stage:async()=>{started=true;return done;}});
  f.metadata.claude.configHash='changed';
  await assert.rejects(f.adapter(stageArgs(f)),/differs from the saved workflow/);
  f.metadata.claude.configHash=f.metadata.codex.configHash;f.metadata.claude.agents=[];
  await assert.rejects(f.adapter(stageArgs(f)),/missing or ambiguous/);
  assert.equal(started,false);assert.equal(f.observers.length,1);
});

test('observer failure before turn start never starts a hidden session',async t=>{
  const f=await fixture(t);let started=false,closed=false;
  const adapter=f.runtime.createTaskAdapter({root:f.root,readSessions:f.readSessions,windowMonitorFactory:async()=>({check:async()=>{throw lost('B');},close:async()=>{closed=true;}})});
  f.modules.codex.configure({stage:async()=>{started=true;return done;}});
  await assert.rejects(adapter.preflight(['codex'],{snapshot:f.snapshot}),error=>error.code==='NATIVE_WINDOW_CLOSED');
  assert.equal(started,false);assert.equal(closed,true);
});

test('external cancellation reaches the provider and unconfirmed observer shutdown retains cleanup',async t=>{
  const f=await fixture(t);await preflight(f);const controller=new AbortController();
  f.modules.codex.configure({stage:input=>new Promise((_,reject)=>{input.signal.addEventListener('abort',()=>reject(input.signal.reason),{once:true});f.observers.at(-1).cleanupFailure=new Error('observer still running');controller.abort(new Error('User stopped the task'));})});
  await assert.rejects(f.adapter({...stageArgs(f),signal:controller.signal}),error=>error.cleanupRequired&&error.message.includes('User stopped the task')&&error.message.includes('observer cleanup'));
});

test('runtime preflights an enabled primary provider even when only the other agent has stages',async t=>{
  const f=await fixture(t);let clis,notice;
  const adapter=async()=>done;adapter.preflight=async(value)=>{clis=value;};adapter.notice=async input=>{notice=input;return {status:'delivered',modelTurn:true};};
  const state=await f.runtime.createRuntime({root:f.root,adapter,log:()=>{}}).run(['run','--request-file','request.md']);
  assert.equal(state.status,'completed');assert.deepEqual(clis,['codex','claude']);assert.equal(notice.cli,'claude');assert.equal(notice.agentId,'B');
});

test('detached coordinators do not inherit a parent Claude inbox socket or bearer token',async t=>{
  const f=await fixture(t),keys=['CLAUDE_CODE_MESSAGING_SOCKET','CLAUDE_CODE_MESSAGING_TOKEN'];
  const saved=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  t.after(()=>{for(const key of keys)saved[key]===undefined?delete process.env[key]:process.env[key]=saved[key];});
  for(const key of keys)process.env[key]='fixture-private-value';
  await writeFile(path.join(f.root,'workflow.mjs'),`import {writeFile} from 'node:fs/promises';import path from 'node:path';
    await writeFile(path.join(process.cwd(),'detached-environment.json'),JSON.stringify({socket:Object.hasOwn(process.env,'CLAUDE_CODE_MESSAGING_SOCKET'),token:Object.hasOwn(process.env,'CLAUDE_CODE_MESSAGING_TOKEN')}));
    process.send({type:'workflow_started',runId:'environment-test'});process.disconnect();`);
  const started=await f.runtime.runCommand({root:f.root,argv:['run','--request-file','request.md','--detach']});
  assert.equal(started.runId,'environment-test');
  assert.deepEqual(JSON.parse(await readFile(path.join(f.root,'detached-environment.json'),'utf8')),{socket:false,token:false});
});
