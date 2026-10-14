import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {getClaudeStateSource} from '../public/claude-state-template.mjs';
import {getNativeCodexSource} from '../public/native-codex-template.mjs';

// These are deterministic registry/CLI fixtures, never Claude AI or login calls.
async function fixture(t){
  const root=await mkdtemp(path.join(os.tmpdir(),'claude-state-'));
  t.after(()=>{const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('claude-state-'));return rm(root,{recursive:true,force:true});});
  await writeFile(path.join(root,'native-codex.mjs'),getNativeCodexSource());
  await writeFile(path.join(root,'claude-state.mjs'),getClaudeStateSource());
  const state=await import(pathToFileURL(path.join(root,'claude-state.mjs')).href);
  const binding={root,sessionId:randomUUID(),cliPid:12345};
  const row={pid:binding.cliPid,cwd:root,kind:'interactive',startedAt:1791900000000,sessionId:binding.sessionId,status:'idle'};
  const command={file:path.join(root,process.platform==='win32'?'claude.exe':'claude'),prefix:[]};
  const output=value=>({stdout:Buffer.from(JSON.stringify(value)),stderr:Buffer.alloc(0)});
  const probe=options=>state.createClaudeStateProbe({...binding,command,runProcess:async()=>output([row]),...options});
  return {root,state,binding,row,command,output,probe};
}
function sanitized(error,code='CLAUDE_STATE_UNAVAILABLE'){
  assert.equal(error.code,code);assert.ok(!JSON.stringify(error).includes('private-marker'));
  assert.ok(!error.message.includes('private-marker'));assert.equal(error.stdout,undefined);assert.equal(error.stderr,undefined);assert.equal(error.cause,undefined);return true;
}

test('official JSON parser returns only the exact assigned interactive session state',async t=>{
  const f=await fixture(t);
  for(const status of ['idle','busy','waiting']){
    const value=f.state.parseClaudeStateOutput(Buffer.from(JSON.stringify([{...f.row,sessionId:randomUUID(),name:'private-marker'}, {...f.row,status,name:'own-private-marker'}])),f.binding);
    assert.deepEqual(value,{status,startedAt:f.row.startedAt});assert.ok(Object.isFrozen(value));
  }
  if(process.platform==='win32')assert.equal(f.state.parseClaudeStateOutput(JSON.stringify([{...f.row,cwd:f.root.toUpperCase()}]),f.binding).status,'idle');
});

test('missing, duplicate, malformed and mismatched identities fail closed',async t=>{
  const f=await fixture(t);
  const outputs=[{},null,[],[f.row,f.row],[null],[[]],[{...f.row,pid:12346}],[{...f.row,cwd:path.join(f.root,'child')}],[{...f.row,cwd:'.'}],[{...f.row,kind:'background'}],[{...f.row,sessionId:randomUUID()}],[{...f.row,status:'done'}],[{...f.row,status:undefined}],[{...f.row,startedAt:0}],[{...f.row,startedAt:1.5}],[{...f.row,startedAt:'1791900000000'}],[{...f.row,constructor:{}}]];
  for(const output of outputs)assert.throws(()=>f.state.parseClaudeStateOutput(JSON.stringify(output),f.binding),sanitized);
  assert.throws(()=>f.state.parseClaudeStateOutput(JSON.stringify([f.row]),{...f.binding,startedAt:f.row.startedAt+1}),sanitized);
  assert.throws(()=>f.state.parseClaudeStateOutput('[{"__proto__":{}}]',f.binding),sanitized);
});

test('invalid JSON, UTF-8 and oversized stdout never leak diagnostics',async t=>{
  const f=await fixture(t);
  for(const output of ['private-marker',Buffer.from([0xc0,0xaf]),Buffer.alloc(1024*1024+1,0x61),'한'.repeat(400000)])assert.throws(()=>f.state.parseClaudeStateOutput(output,f.binding),sanitized);
});

test('probe invokes only agents --json with bounded shell-free execution and child environment',async t=>{
  const f=await fixture(t);let call;
  const probe=f.probe({runProcess:async(...args)=>{call=args;return f.output([f.row]);}});
  assert.deepEqual(await probe(),{status:'idle',startedAt:f.row.startedAt});
  assert.equal(call[0],f.command.file);assert.deepEqual(call[1],['agents','--json']);
  const options=call[2];assert.equal(options.cwd,f.root);assert.equal(options.shell,false);assert.equal(options.windowsHide,true);assert.equal(options.timeout,5000);assert.equal(options.maxBuffer,1024*1024);assert.equal(options.encoding,'buffer');assert.ok(options.signal instanceof AbortSignal);
  for(const key of ['CLAUDECODE','CLAUDE_CODE_MESSAGING_SOCKET','CLAUDE_CODE_MESSAGING_TOKEN','CODEX_THREAD_ID','CODEX_APP_TOOLS_PIPE_PATH'])assert.equal(options.env[key],undefined);
});

test('command and binding reject shell wrappers, extra arguments and invalid configuration',async t=>{
  const f=await fixture(t);
  for(const command of [{file:'claude.cmd',prefix:[]},{file:'powershell.exe',prefix:[]},{file:'claude.exe',prefix:['--print']},{file:process.execPath,prefix:['relative-cli.js']},{file:process.execPath,prefix:[path.join(f.root,'cli.js'),'--print']},{file:'claude\nprivate-marker',prefix:[]}])assert.throws(()=>f.probe({command}),sanitized);
  for(const options of [{root:'.'},{sessionId:'invalid'},{cliPid:0},{minIntervalMs:0},{minIntervalMs:NaN},{minIntervalMs:Infinity},{runProcess:null}])assert.throws(()=>f.probe(options),sanitized);
});

test('first observed process start is bound across subsequent samples',async t=>{
  const f=await fixture(t);let count=0;
  const probe=f.probe({runProcess:async()=>f.output([{...f.row,startedAt:f.row.startedAt+count++}])});
  await probe();await assert.rejects(probe({force:true}),sanitized);
});

test('cache reuse does not bypass forced fresh queries or minimum spacing',async t=>{
  const f=await fixture(t);const started=[];let active=0,maxActive=0;
  const probe=f.probe({runProcess:async()=>{started.push(Date.now());active++;maxActive=Math.max(maxActive,active);await new Promise(resolve=>setTimeout(resolve,20));active--;return f.output([{...f.row,status:started.length===1?'idle':'busy'}]);}});
  const initial=await probe();assert.equal((await probe()).status,'idle');assert.equal(started.length,1);
  const values=await Promise.all([probe({force:true}),probe({force:true})]);
  assert.deepEqual(values.map(value=>value.status),['busy','busy']);assert.equal(initial.status,'idle');assert.equal(maxActive,1);assert.equal(started.length,3);
  assert.ok(started[1]-started[0]>=480);assert.ok(started[2]-started[1]>=480);
});

test('failed process, stderr overflow and runner exceptions produce fixed errors',async t=>{
  const f=await fixture(t);
  const results=[{...f.output([f.row]),status:1},{...f.output([f.row]),code:9},{...f.output([f.row]),signal:'SIGTERM'},{...f.output([f.row]),stderr:'private-marker'.repeat(100000)},null];
  for(const result of results)await assert.rejects(f.probe({runProcess:async()=>result})(),sanitized);
  await assert.rejects(f.probe({runProcess:async()=>{throw Object.assign(new Error('private-marker'),{stdout:'private-marker',stderr:'private-marker'});}})(),sanitized);
});

test('an already aborted request starts no process',async t=>{
  const f=await fixture(t);let calls=0;const controller=new AbortController();controller.abort(new Error('private-marker'));
  await assert.rejects(f.probe({runProcess:async()=>{calls++;return f.output([f.row]);}})({signal:controller.signal}),error=>sanitized(error,'CLAUDE_STATE_ABORTED'));assert.equal(calls,0);
});

test('in-flight abort propagates to the child and discards later output',async t=>{
  const f=await fixture(t);const controller=new AbortController();let childSignal,release,started;
  const ready=new Promise(resolve=>{started=resolve;});
  const probe=f.probe({runProcess:(_file,_args,options)=>{childSignal=options.signal;started();return new Promise(resolve=>{release=resolve;});}});
  const result=probe({signal:controller.signal});await ready;controller.abort(new Error('private-marker'));
  await assert.rejects(result,error=>sanitized(error,'CLAUDE_STATE_ABORTED'));assert.equal(childSignal.aborted,true);release(f.output([f.row]));
});

test('aborting a queued or throttled request never starts that process',async t=>{
  const f=await fixture(t);let calls=0,release,started;const ready=new Promise(resolve=>{started=resolve;});
  const probe=f.probe({runProcess:()=>{calls++;started();return new Promise(resolve=>{release=resolve;});}});
  const first=probe();await ready;
  const queuedController=new AbortController(),queued=probe({force:true,signal:queuedController.signal});queuedController.abort();
  await assert.rejects(queued,error=>sanitized(error,'CLAUDE_STATE_ABORTED'));release(f.output([f.row]));await first;
  const throttleController=new AbortController(),throttled=probe({force:true,signal:throttleController.signal});setTimeout(()=>throttleController.abort(),20);
  await assert.rejects(throttled,error=>sanitized(error,'CLAUDE_STATE_ABORTED'));assert.equal(calls,1);
});

test('hung injected runner has an independent five second deadline',async t=>{
  const f=await fixture(t);let childSignal;const started=Date.now();
  await assert.rejects(f.probe({runProcess:(_file,_args,options)=>{childSignal=options.signal;return new Promise(()=>{});}})(),error=>sanitized(error,'CLAUDE_STATE_TIMEOUT'));
  assert.ok(Date.now()-started>=4900);assert.ok(Date.now()-started<7000);assert.equal(childSignal.aborted,true);
});

test('default execFile runs a deterministic standalone CLI asynchronously with exact arguments',async t=>{
  const f=await fixture(t),script=path.join(f.root,'deterministic-cli.mjs');
  await writeFile(script,'if(JSON.stringify(process.argv.slice(2))!==JSON.stringify(["agents","--json"]))process.exit(3);setTimeout(()=>process.stdout.write('+JSON.stringify(JSON.stringify([f.row]))+'),40);');
  let responsive=false;setTimeout(()=>{responsive=true;},10);
  const probe=f.state.createClaudeStateProbe({...f.binding,command:{file:process.execPath,prefix:[script]}});
  assert.deepEqual(await probe(),{status:'idle',startedAt:f.row.startedAt});assert.equal(responsive,true);
});

test('default execFile rejects excessive stdout and nonzero exit without exposing output',async t=>{
  const f=await fixture(t),script=path.join(f.root,'failing-cli.mjs');
  await writeFile(script,'process.stdout.write("private-marker");process.stderr.write("private-marker");process.exitCode=2;');
  const options={...f.binding,command:{file:process.execPath,prefix:[script]}};
  await assert.rejects(f.state.createClaudeStateProbe(options)(),sanitized);
  await writeFile(script,'process.stdout.write("x".repeat(1024*1024+1));');
  await assert.rejects(f.state.createClaudeStateProbe(options)(),sanitized);
});

test('wall clock rollback does not extend the native state polling interval',async t=>{
  const f=await fixture(t);let calls=0;
  const probe=f.probe({runProcess:async()=>{calls++;return f.output([f.row]);}});
  await probe();t.mock.method(Date,'now',()=>-1000000000000);
  assert.equal((await probe({force:true,signal:AbortSignal.timeout(1500)})).status,'idle');
  assert.equal(calls,2);
});
