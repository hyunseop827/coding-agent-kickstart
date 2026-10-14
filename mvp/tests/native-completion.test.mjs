// Deterministic read-only provider guards. These tests make no AI/model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {getNativeCodexSource} from '../public/native-codex-template.mjs';
import {getNativeClaudeSource} from '../public/native-claude-template.mjs';
import {getClaudeStateSource} from '../public/claude-state-template.mjs';

async function fixture(t,cli){
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-completion-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25}));
  const lib=path.join(root,'.workflow/lib');await mkdir(lib,{recursive:true});
  for(const [name,source] of [['native-codex',getNativeCodexSource()],['native-claude',getNativeClaudeSource()],['claude-state',getClaudeStateSource()]])await writeFile(path.join(lib,name+'.mjs'),source);
  const native=await import(pathToFileURL(path.join(lib,'native-'+cli+'.mjs')).href);
  const threadId=randomUUID(),workflowId='review',configHash=createHash('sha256').update('fixture').digest('hex');
  const expected={agent:'A',cli,threadId,terminalPid:process.pid,terminalStartedTicks:'123',model:'fixture',terminalControl:{hostId:randomUUID(),descriptorPath:path.join(root,'.workflow/runtime/host/descriptor.json')},lastOwnedTurnId:'owned-turn'};
  const directory=path.join(root,'.workflow/runtime/claude/A',threadId);await mkdir(path.join(directory,'requests'),{recursive:true});
  if(cli==='claude')Object.assign(expected,{descriptorPath:path.join(directory,'descriptor.json'),command:{file:process.execPath,prefix:['fixture-only']},version:'2.1.299'});
  const metadata={schemaVersion:1,root,workflowId,configHash,agents:[{...expected}]};
  const metadataPath=path.join(root,'.workflow/runtime',cli==='codex'?'sessions.json':'claude-sessions.json');
  await writeFile(metadataPath,JSON.stringify(metadata));
  const save=async(file,value)=>writeFile(file,JSON.stringify(value));
  if(cli==='claude'){
    await save(expected.descriptorPath,{schemaVersion:1,version:expected.version,sessionId:threadId,root,directory,agent:'A'});
    await save(path.join(directory,'state.json'),{sessionId:threadId,phase:'idle',active:null,cliPid:process.pid});
    const nonce=randomUUID();await save(path.join(directory,'requests',nonce+'.json'),{nonce,turnId:expected.lastOwnedTurnId,createdAt:'2026-10-14T00:00:00.000Z',status:'completed',nativeIdleConfirmed:true});
  }
  return {root,native,expected,metadata,metadataPath,directory,save,args:{root,expected,configHash,workflowId}};
}
function peer(f,handler){
  const calls=[];let listener;return {calls,closed:false,onMessage(fn){listener=fn;return()=>{listener=null;};},emit(message){listener?.(message);},close(){this.closed=true;},async rpc(method,params){calls.push(method);return handler?.(method,params,this)??(method==='thread/read'?{thread:{id:f.expected.threadId,status:{type:'idle'}}}:{data:[{id:f.expected.lastOwnedTurnId,status:'completed'}]});}};
}
test('Codex completion checks idle and latest owned turn twice through read-only APIs',async t=>{
  const f=await fixture(t,'codex'),connection=peer(f);
  assert.deepEqual(await f.native.inspectCodexCompletion({...f.args,connectionFactory:async()=>connection}),{idle:true,lastOwnedTurnId:'owned-turn'});
  assert.deepEqual(connection.calls,['thread/read','thread/turns/list','thread/read','thread/turns/list']);assert.equal(connection.closed,true);
});
test('Codex completion rejects approval, newer user turn, changed history, and in-flight activity',async t=>{
  for(const mode of ['approval','new-turn','changed-history','notification'])await t.test(mode,async t=>{
    const f=await fixture(t,'codex');let history=0;
    const connection=peer(f,(method,params,self)=>{
      if(mode==='approval'&&method==='thread/read')return {thread:{id:f.expected.threadId,status:{type:'active',activeFlags:['waitingOnApproval']}}};
      if(method==='thread/turns/list'){
        history++;if(mode==='notification'&&history===2)self.emit({method:'turn/started',params:{threadId:f.expected.threadId,turn:{id:'foreign'}}});
        if(mode==='new-turn'||mode==='changed-history'&&history===2)return {data:[{id:'foreign',status:'completed'}]};
      }
    });
    await assert.rejects(f.native.inspectCodexCompletion({...f.args,connectionFactory:async()=>connection}),/idle|different|activity/);assert.equal(connection.closed,true);
  });
});
test('Codex legacy history fallback is limited to method-not-found and still verifies last turn',async t=>{
  const f=await fixture(t,'codex'),connection=peer(f,(method,params)=>{
    if(method==='thread/turns/list')throw Object.assign(new Error('unsupported'),{rpcError:{code:-32601}});
    if(params.includeTurns)return {thread:{id:f.expected.threadId,status:{type:'idle'},turns:[{id:'owned-turn',status:'completed'}]}};
  });
  assert.equal((await f.native.inspectCodexCompletion({...f.args,connectionFactory:async()=>connection})).idle,true);
  const rejected=peer(f,method=>{if(method==='thread/turns/list')throw Object.assign(new Error('RPC rejected'),{rpcError:{code:-32603}});});
  await assert.rejects(f.native.inspectCodexCompletion({...f.args,connectionFactory:async()=>rejected}),/RPC rejected/);
});
test('Codex cancelled completion never waits for a late proxy connection or mutates a session',async t=>{
  const f=await fixture(t,'codex'),controller=new AbortController(),connection=peer(f);let connect;
  const pending=f.native.inspectCodexCompletion({...f.args,signal:controller.signal,connectionFactory:()=>new Promise(resolve=>{connect=resolve;})});
  while(!connect)await new Promise(resolve=>setTimeout(resolve,1));controller.abort();await assert.rejects(pending,/interrupted/);
  connect(connection);await new Promise(resolve=>setImmediate(resolve));assert.equal(connection.closed,true);assert.deepEqual(connection.calls,[]);
});
test('Claude completion requires the owned finished receipt plus official idle observation',async t=>{
  const f=await fixture(t,'claude');let calls=0;
  const result=await f.native.inspectClaudeCompletion({...f.args,sessionStateProbeFactory:options=>{assert.equal(options.cliPid,process.pid);assert.equal(options.sessionId,f.expected.threadId);return async()=>{calls++;return {status:'idle'};};}});
  assert.deepEqual(result,{idle:true,lastOwnedTurnId:'owned-turn',cliPid:process.pid});assert.equal(calls,1);
});
test('Claude rejects unowned input, busy registry, new completion receipts and changed launch identity',async t=>{
  for(const mode of ['user-input','busy-registry','new-receipt','changed-version','changed-model'])await t.test(mode,async t=>{
    const f=await fixture(t,'claude');
    if(mode==='user-input')await f.save(path.join(f.directory,'state.json'),{sessionId:f.expected.threadId,phase:'stopping',active:null,cliPid:process.pid});
    if(mode==='changed-version'||mode==='changed-model'){f.metadata.agents[0][mode==='changed-version'?'version':'model']='changed';await f.save(f.metadataPath,f.metadata);}
    const sessionStateProbeFactory=()=>async()=>{if(mode==='new-receipt'){const nonce=randomUUID();await f.save(path.join(f.directory,'requests',nonce+'.json'),{nonce,turnId:'foreign',createdAt:'2026-10-14T00:00:01.000Z',status:'completed',nativeIdleConfirmed:true});}return {status:mode==='busy-registry'?'busy':'idle'};};
    await assert.rejects(f.native.inspectClaudeCompletion({...f.args,sessionStateProbeFactory}),/idle|activity|binding|descriptor/);
  });
});
test('Both providers reject duplicate or changed terminal metadata before probing',async t=>{
  for(const cli of ['claude','codex'])await t.test(cli,async t=>{
    const f=await fixture(t,cli);f.metadata.agents.push({...f.metadata.agents[0]});await f.save(f.metadataPath,f.metadata);
    const forbid=()=>{throw new Error('MUST_NOT_PROBE');};
    await assert.rejects(f.native[cli==='claude'?'inspectClaudeCompletion':'inspectCodexCompletion']({...f.args,connectionFactory:forbid,sessionStateProbeFactory:forbid}),/binding changed/);
    const stored=JSON.parse(await readFile(f.metadataPath,'utf8'));assert.equal(stored.agents.length,2);
  });
});

test('Claude completion bounds cumulative receipt bytes before querying the official registry',async t=>{
  const f=await fixture(t,'claude');
  for(let index=0;index<2;index++){
    const nonce=randomUUID();await f.save(path.join(f.directory,'requests',nonce+'.json'),{nonce,turnId:'old-'+index,createdAt:'2026-10-13T00:00:00.000Z',status:'completed',nativeIdleConfirmed:true,events:['x'.repeat(9*1024*1024)]});
  }
  let probed=false;
  await assert.rejects(f.native.inspectClaudeCompletion({...f.args,sessionStateProbeFactory:()=>{probed=true;return async()=>({status:'idle'});}}),/total read budget/);
  assert.equal(probed,false);
});

test('Claude cancellation after a delayed registry observation cannot authorize closure',async t=>{
  const f=await fixture(t,'claude'),controller=new AbortController();let release,entered;
  const started=new Promise(resolve=>{entered=resolve;});
  const pending=f.native.inspectClaudeCompletion({...f.args,signal:controller.signal,sessionStateProbeFactory:()=>async({signal})=>{
    assert.equal(signal,controller.signal);entered();await new Promise(resolve=>{release=resolve;});return {status:'idle'};
  }});
  await started;controller.abort();release();await assert.rejects(pending,/interrupted or timed out/);
});
