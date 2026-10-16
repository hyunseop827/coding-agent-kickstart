import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {connect,createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {getTerminalLifecycleSource} from '../web/terminal-lifecycle-template.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const deferred=()=>{let resolve;const promise=new Promise(ready=>{resolve=ready;});return {promise,resolve};};
async function bounded(promise,ms=5000,label='operation'){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Terminal lifecycle fixture timed out: '+label)),ms);})]);}finally{clearTimeout(timer);}}

async function fixture(t,{pair=['claude','codex'],primaryAgent='B'}={}){
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-terminal-lifecycle-'));
  t.after(async()=>{
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-terminal-lifecycle-'));
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  const lib=path.join(root,'.workflow/lib');await mkdir(lib,{recursive:true});
  await writeFile(path.join(lib,'terminal-lifecycle.mjs'),getTerminalLifecycleSource());
  // The host uses only environment sanitization from this dependency here.
  // Native provider inspection is supplied explicitly; no AI CLI is executed.
  await writeFile(path.join(lib,'native-codex.mjs'),'export const childEnvironment=()=>({...process.env});\n');
  const native=await import(pathToFileURL(path.join(lib,'terminal-lifecycle.mjs')).href);
  const workflow={id:'lifecycle',primaryAgent,agents:['A','B'].map((id,index)=>({id,enabled:true,cli:pair[index]}))};
  const config={schemaVersion:2,defaultWorkflowId:workflow.id,workflows:[workflow]};
  const sessions=workflow.agents.map((agent,index)=>({agent:agent.id,cli:agent.cli,threadId:randomUUID(),model:'model-'+agent.id,terminalPid:10001+index,terminalStartedTicks:'fixture-start-'+agent.id,terminalControl:{descriptorPath:path.join(root,'.workflow/runtime',agent.id,'descriptor.json'),hostId:randomUUID()}}));
  const attempts=sessions.map(session=>({agent:session.agent,status:'completed',nativeThreadId:session.threadId,nativeTurnId:'stage-'+session.agent}));
  const primary=sessions.find(session=>session.agent===primaryAgent);
  const proof={id:'fixture-run',workflowId:workflow.id,status:'completed',snapshot:{workflow,config,modelAssignments:{A:'model-A',B:'model-B'}},sessions,attempts,notices:[{agentId:primaryAgent,status:'delivered',toolCalls:0,nativeThreadId:primary.threadId,nativeTurnId:'notice-'+primaryAgent}]};
  const descriptors=new Map(sessions.map(session=>[session.terminalControl.hostId,{schemaVersion:1,hostId:session.terminalControl.hostId,root,directory:path.dirname(session.terminalControl.descriptorPath),agent:session.agent,cli:session.cli,threadId:session.threadId,model:session.model,workflowId:workflow.id,configHash:hash(config),token:randomBytes(32).toString('hex'),address:process.platform==='win32'?'\\\\.\\pipe\\workflow-test-'+randomUUID():path.join(root,session.agent+'.sock'),receiptPath:path.join(root,session.agent+'-receipt.json'),executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],env:{}}]));
  const calls=[],sleeps=[],macTabs=[];
  const dependencies={
    readDescriptor:async(_root,control)=>{calls.push('descriptor:'+control.hostId);return descriptors.get(control.hostId);},
    hostRequest:async(descriptor,payload)=>{calls.push(payload.type+':'+descriptor.agent);const session=sessions.find(item=>item.agent===descriptor.agent);return payload.type==='status'?{status:'running',hostId:descriptor.hostId,terminalPid:session.terminalPid,terminalStartedTicks:session.terminalStartedTicks}:{status:'closed',hostId:descriptor.hostId};},
    inspectSession:async target=>{calls.push('inspect:'+target.agent);return {idle:true,lastOwnedTurnId:target.lastOwnedTurnId};},
    sleep:async ms=>{sleeps.push(ms);},
    // On macOS the close path also closes the owned Terminal tab. Record the request instead of
    // reading mac-tab.json or running osascript; closeOwnedMacTab has its own test below.
    closeMacTab:async(_root,control)=>{macTabs.push(control.hostId);return 'own-tab-closed';}
  };
  const writeDescriptors=async()=>{for(const session of sessions){await mkdir(path.dirname(session.terminalControl.descriptorPath),{recursive:true});await writeFile(session.terminalControl.descriptorPath,JSON.stringify(descriptors.get(session.terminalControl.hostId)));}};
  return {root,native,workflow,config,proof,sessions,descriptors,dependencies,calls,sleeps,macTabs,writeDescriptors};
}

test('completion proof identifies the latest owned turn and saved model for every pair and primary',async t=>{
  for(const pair of [['claude','claude'],['claude','codex'],['codex','claude'],['codex','codex']])for(const primaryAgent of ['A','B']){
    const f=await fixture(t,{pair,primaryAgent}),targets=f.native.completionTargets({root:f.root,proof:f.proof});
    assert.deepEqual(targets.map(item=>item.cli),pair);
    for(const target of targets){
      assert.equal(target.lastOwnedTurnId,(target.agent===primaryAgent?'notice-':'stage-')+target.agent);
      assert.equal(target.model,'model-'+target.agent);assert.equal(target.configHash,hash(f.config));assert.equal(target.root,path.resolve(f.root));
      assert.equal(target.threadId,f.sessions.find(item=>item.agent===target.agent).threadId);
    }
  }
});

test('incomplete, unsafe, legacy, changed model and unowned-turn proofs never reach host communication',async t=>{
  const f=await fixture(t);
  const mutations=[
    proof=>{proof.status='paused';},proof=>{proof.cleanupRequired=true;},proof=>{proof.reportingError='unacknowledged';},proof=>{proof.error='failed';},
    proof=>{proof.notices[0].status='failed';},proof=>{proof.notices[0].toolCalls=1;},proof=>{proof.notices[0].agentId='A';},
    proof=>{proof.sessions.pop();},proof=>{delete proof.sessions[0].terminalControl;},proof=>{proof.sessions[0].terminalPid=null;},
    proof=>{proof.sessions[0].terminalStartedTicks='';},proof=>{proof.sessions[0].model='different';},
    proof=>{proof.attempts[0].nativeThreadId=randomUUID();},proof=>{proof.attempts[0].nativeTurnId='';},proof=>{proof.attempts[0].status='failed';}
  ];
  for(const mutate of mutations){const proof=structuredClone(f.proof);mutate(proof);const receipt=await f.native.closeCompletedTerminals({root:f.root,proof,...f.dependencies});assert.equal(receipt.status,'kept_open');assert.deepEqual(receipt.agents,[]);}
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.sleeps,[]);
});

test('all four pairs wait the full grace period and recheck both sessions before owned host close',async t=>{
  for(const pair of [['claude','claude'],['claude','codex'],['codex','claude'],['codex','codex']]){
    const f=await fixture(t,{pair}),receipt=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...f.dependencies});
    assert.equal(receipt.status,'closed');assert.deepEqual(receipt.agents.map(item=>item.cli),pair);
    assert.ok(receipt.agents.every(item=>item.processExitConfirmed));assert.equal(receipt.graceMs,5000);assert.equal(receipt.atomicExit,false);
    assert.deepEqual(f.sleeps,Array(10).fill(500));assert.equal(f.calls.filter(item=>item.startsWith('status:')).length,22);assert.equal(f.calls.filter(item=>item.startsWith('inspect:')).length,22);
    assert.deepEqual(f.calls.slice(-2),['close:A','close:B']);
    const darwin=process.platform==='darwin';
    assert.deepEqual(receipt.agents.map(item=>item.windowClosure),Array(2).fill(darwin?'own-tab-closed':'terminal-profile-dependent'));
    assert.deepEqual(f.macTabs,darwin?f.sessions.map(session=>session.terminalControl.hostId):[]);
  }
});

test('changed host PID, creation time, identity, model or workflow blocks every close',async t=>{
  for(const changed of ['terminalPid','terminalStartedTicks','hostId','threadId','model','workflowId','configHash']){
    const f=await fixture(t),original=f.dependencies.hostRequest;
    if(['terminalPid','terminalStartedTicks','hostId'].includes(changed))f.dependencies.hostRequest=async(descriptor,payload)=>({...await original(descriptor,payload),[changed]:changed==='terminalPid'?99999:'changed'});
    else f.descriptors.get(f.sessions[1].terminalControl.hostId)[changed]='changed';
    const receipt=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...f.dependencies});
    assert.equal(receipt.status,'kept_open');assert.equal(receipt.reason,'host_binding_changed');assert.ok(!f.calls.some(item=>item.startsWith('close:')));assert.deepEqual(f.sleeps,[]);
  }
});

test('a busy session or different current native turn preserves both windows',async t=>{
  for(const observed of [{idle:false},{idle:true,lastOwnedTurnId:'new-user-turn'}]){
    const f=await fixture(t),inspect=f.dependencies.inspectSession;
    f.dependencies.inspectSession=async target=>target.agent==='B'?observed:inspect(target);
    const receipt=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...f.dependencies});
    assert.equal(receipt.status,'kept_open');assert.equal(receipt.reason,'native_activity_changed');assert.ok(!f.calls.some(item=>item.startsWith('close:')));
  }
});

test('new native activity or cancellation during the grace period prevents both close requests',async t=>{
  for(const cause of ['activity','abort']){
    const f=await fixture(t),controller=new AbortController(),inspect=f.dependencies.inspectSession;let ticks=0;
    f.dependencies.sleep=async ms=>{assert.equal(ms,500);ticks++;if(cause==='abort'&&ticks===3)controller.abort();};
    f.dependencies.inspectSession=async target=>cause==='activity'&&ticks===3&&target.agent==='A'?{idle:false}:inspect(target);
    const receipt=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,signal:controller.signal,...f.dependencies});
    assert.equal(ticks,3);assert.equal(receipt.status,'kept_open');assert.ok(!f.calls.some(item=>item.startsWith('close:')));
    assert.equal(receipt.reason,cause==='abort'?'cancelled':'native_activity_changed');
  }
});

test('a later host refusal preserves the confirmed partial receipt without retrying or targeting another process',async t=>{
  const f=await fixture(t),hostRequest=f.dependencies.hostRequest;
  f.dependencies.hostRequest=async(descriptor,payload)=>{if(payload.type==='close'&&descriptor.agent==='B'){f.calls.push('close:B');return {status:'kept_open',reason:'new_native_activity'};}return hostRequest(descriptor,payload);};
  const receipt=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...f.dependencies});
  assert.equal(receipt.status,'partial');assert.equal(receipt.reason,'host_declined_closure');assert.deepEqual(receipt.agents.map(item=>item.agent),['A']);assert.deepEqual(f.calls.slice(-2),['close:A','close:B']);
  // Only the host that confirmed its exit may have its macOS tab closed.
  assert.deepEqual(f.macTabs,process.platform==='darwin'?[f.sessions.find(session=>session.agent==='A').terminalControl.hostId]:[]);
});

test('real descriptor validation rejects unknown, malformed and escaped paths before host access',async t=>{
  const f=await fixture(t);await f.writeDescriptors();
  const {readDescriptor:unused,...dependencies}=f.dependencies;assert.equal(typeof unused,'function');
  const control=f.proof.sessions[0].terminalControl,original=control.descriptorPath;
  const descriptor=await readFile(original,'utf8');
  for(const text of ['{',JSON.stringify({...JSON.parse(descriptor),root:path.dirname(f.root)}),JSON.stringify({...JSON.parse(descriptor),token:'short'})]){
    await writeFile(original,text);const receipt=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...dependencies});assert.equal(receipt.status,'kept_open');
  }
  await writeFile(original,descriptor);
  const outside=path.join(f.root,'outside');await mkdir(outside);await writeFile(path.join(outside,'descriptor.json'),descriptor);
  const link=path.join(f.root,'.workflow/runtime/escaped');await symlink(outside,link,process.platform==='win32'?'junction':'dir');
  control.descriptorPath=path.join(link,'descriptor.json');
  const escaped=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...dependencies});assert.equal(escaped.status,'kept_open');assert.equal(escaped.reason,'host_path_changed');
  control.descriptorPath=path.join(outside,'descriptor.json');
  const external=await f.native.closeCompletedTerminals({root:f.root,proof:f.proof,...dependencies});assert.equal(external.reason,'legacy_or_unknown_host');assert.deepEqual(f.calls,[]);
});

test('macOS tab closure targets only the recorded window and tty without global profile changes',async t=>{
  const f=await fixture(t);await f.writeDescriptors();const control=f.sessions[0].terminalControl;
  await f.native.recordMacTerminalTab({root:f.root,control,windowId:123,tty:'/dev/ttys004'});
  let source;
  const result=await f.native.closeOwnedMacTab(f.root,control,{platform:'darwin',runProcess:(file,args,options)=>{
    assert.equal(file,'/usr/bin/osascript');assert.equal(args[0],'-e');source=args[1];assert.equal(options.shell,false);assert.equal(options.timeout,5000);return {status:0,stdout:'closed\n'};
  }});
  assert.equal(result,'own-tab-closed');assert.match(source,/window id 123/);assert.match(source,/tty of ownTab is "\/dev\/ttys004"/);assert.match(source,/if not busy of ownTab/);assert.match(source,/close ownTab/);assert.doesNotMatch(source,/quit|close windows|settings set|profile/i);
  await assert.rejects(f.native.recordMacTerminalTab({root:f.root,control,windowId:123,tty:'/dev/ttys004" & quit'}),/invalid_mac_tab_receipt/);
  assert.equal(await f.native.closeOwnedMacTab(f.root,control,{platform:'darwin',runProcess:()=>({status:0,stdout:'kept-open'})}),'tab-kept-open');
});

async function waitForHost(file,pending){
  for(let count=0;count<150;count++){
    const state=await readFile(file,'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(state?.status==='running')return state;
    await Promise.race([delay(20),pending.then(()=>{throw new Error('Host exited before becoming ready');})]);
  }
  throw new Error('Host did not become ready');
}

function request(descriptor,payload){
  return bounded(new Promise((resolve,reject)=>{
    const socket=connect(descriptor.address);let text='';
    socket.setEncoding('utf8');socket.once('error',reject);socket.once('connect',()=>socket.write(JSON.stringify({token:descriptor.token,hostId:descriptor.hostId,...payload})+'\n'));
    socket.on('data',chunk=>{text+=chunk;const end=text.indexOf('\n');if(end>=0){socket.destroy();try{resolve(JSON.parse(text.slice(0,end)));}catch(error){reject(error);}}});
    socket.once('end',()=>{if(!text)reject(new Error('Host ended without a response'));});
  }),5000,'host request '+payload.type);
}

test('a real local host rejects unauthenticated, changed-child and disconnected requests, then closes only its own harmless child',async t=>{
  const f=await fixture(t),session=f.sessions[0],descriptor=f.descriptors.get(session.terminalControl.hostId);
  session.terminalPid=process.ppid;await f.writeDescriptors();await writeFile(descriptor.receiptPath,JSON.stringify({pid:process.ppid,agent:session.agent,processStartedTicks:session.terminalStartedTicks}));
  const target=f.native.completionTargets({root:f.root,proof:f.proof})[0];
  let child,mode='wrong-child',inspections=0;const inspectionEntered=deferred(),releaseInspection=deferred(),disconnected=deferred();
  const pending=f.native.runTerminalHost({descriptorPath:session.terminalControl.descriptorPath,platform:'win32',spawnProcess:(file,args,options)=>{assert.equal(file,process.execPath);assert.equal(options.shell,false);child=spawn(file,args,{...options,stdio:'ignore',windowsHide:true});return child;},inspectSession:async(_target,signal)=>{
    inspections++;if(mode==='disconnect'){signal.addEventListener('abort',()=>disconnected.resolve(),{once:true});inspectionEntered.resolve();await releaseInspection.promise;}
    return {idle:true,lastOwnedTurnId:target.lastOwnedTurnId,cliPid:mode==='wrong-child'?child.pid+1:child.pid};
  }});pending.catch(()=>{});
  try{
    const host=await bounded(waitForHost(path.join(descriptor.directory,'host.json'),pending));assert.equal(host.childPid,child.pid);assert.equal(host.terminalPid,process.ppid);
    const denied=await request(descriptor,{type:'close',target,token:'incorrect'});assert.equal(denied.status,'kept_open');assert.equal(inspections,0);assert.equal(child.exitCode,null);
    const changed=await request(descriptor,{type:'close',target});assert.equal(changed.status,'kept_open');assert.equal(child.exitCode,null);
    mode='disconnect';const socket=connect(descriptor.address);socket.on('error',()=>{});socket.once('connect',()=>socket.write(JSON.stringify({token:descriptor.token,hostId:descriptor.hostId,type:'close',target})+'\n'));
    await bounded(inspectionEntered.promise,5000,'inspection entered');socket.destroy();await bounded(disconnected.promise,5000,'disconnection observed');releaseInspection.resolve();await delay(20);assert.equal(child.exitCode,null);assert.equal(child.signalCode,null);
    mode='close';const status=await request(descriptor,{type:'status'});assert.equal(status.status,'running');
    const closed=await request(descriptor,{type:'close',target});assert.equal(closed.status,'closed');assert.equal(closed.hostId,descriptor.hostId);
    assert.deepEqual(await bounded(pending),{exitCode:0});assert.equal((await readFile(path.join(descriptor.directory,'host.json'),'utf8').then(JSON.parse)).status,'closed');
  }finally{
    releaseInspection.resolve();if(child&&child.exitCode===null&&child.signalCode===null)child.kill();await bounded(pending).catch(()=>{});
  }
});

test('host rejects a mismatched terminal parent receipt before spawning any child',async t=>{
  const f=await fixture(t),session=f.sessions[0],descriptor=f.descriptors.get(session.terminalControl.hostId);await f.writeDescriptors();
  await writeFile(descriptor.receiptPath,JSON.stringify({pid:process.ppid+1,agent:session.agent,processStartedTicks:session.terminalStartedTicks}));
  let spawned=false;await assert.rejects(f.native.runTerminalHost({descriptorPath:session.terminalControl.descriptorPath,platform:'win32',spawnProcess:()=>{spawned=true;throw new Error('must not spawn');}}),/invalid_terminal_receipt/);assert.equal(spawned,false);
});

test('a harmless child exiting naturally terminates its host without an external close request',async t=>{
  const f=await fixture(t),session=f.sessions[0],descriptor=f.descriptors.get(session.terminalControl.hostId);descriptor.args=['-e','setTimeout(()=>process.exit(7),150)'];await f.writeDescriptors();
  await writeFile(descriptor.receiptPath,JSON.stringify({pid:process.ppid,agent:session.agent,processStartedTicks:session.terminalStartedTicks}));
  let child;const pending=f.native.runTerminalHost({descriptorPath:session.terminalControl.descriptorPath,platform:'win32',spawnProcess:(file,args,options)=>{child=spawn(file,args,{...options,stdio:'ignore',windowsHide:true});return child;},inspectSession:()=>{throw new Error('No inspection expected');}});
  try{assert.deepEqual(await bounded(pending),{exitCode:7});assert.equal(child.exitCode,7);assert.equal((await readFile(path.join(descriptor.directory,'host.json'),'utf8').then(JSON.parse)).status,'closed');}
  finally{if(child&&child.exitCode===null&&child.signalCode===null)child.kill();await bounded(pending).catch(()=>{});}
});

test('host socket startup failure cleans up only the harmless child it just spawned',async t=>{
  const f=await fixture(t),session=f.sessions[0],descriptor=f.descriptors.get(session.terminalControl.hostId);await f.writeDescriptors();
  await writeFile(descriptor.receiptPath,JSON.stringify({pid:process.ppid,agent:session.agent,processStartedTicks:session.terminalStartedTicks}));
  const occupied=createServer();await new Promise((resolve,reject)=>{occupied.once('error',reject);occupied.listen(descriptor.address,resolve);});
  let child;const pending=f.native.runTerminalHost({descriptorPath:session.terminalControl.descriptorPath,platform:'win32',spawnProcess:(file,args,options)=>{child=spawn(file,args,{...options,stdio:'ignore',windowsHide:true});return child;},inspectSession:()=>{throw new Error('No completion inspection expected');}});
  try{await assert.rejects(bounded(pending,8000,'startup failure cleanup'),/EADDRINUSE|address already in use/);assert.ok(child);assert.ok(child.exitCode!==null||child.signalCode!==null);assert.equal(occupied.listening,true);}
  finally{if(child&&child.exitCode===null&&child.signalCode===null)child.kill();await new Promise(resolve=>occupied.close(resolve));await pending.catch(()=>{});}
});
