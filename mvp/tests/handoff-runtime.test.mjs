import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {getHandoffRuntimeSource} from '../public/handoff-runtime.mjs';
import {getHandoffModelSource,createHandoffPreset} from '../public/handoff-model.mjs';
import {getLauncherSource} from '../public/launcher-template.mjs';

async function fixture(t) {
  const root=await mkdtemp(path.join(os.tmpdir(),'handoff-runtime-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25}));
  const dir=path.join(root,'.workflow','lib');await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'model.mjs'),getHandoffModelSource());
  await writeFile(path.join(dir,'handoff.mjs'),getHandoffRuntimeSource());
  const runtime=await import(pathToFileURL(path.join(dir,'handoff.mjs')).href);
  const workflow={id:'custom-flow',name:'문서 후 구현',description:'자유 역할',commonInstructions:'공통 지침',steps:'임의 단계',primaryAgent:'B',agents:[{id:'A',enabled:true,cli:'claude',role:'개발',instructions:'A 지침'},{id:'B',enabled:true,cli:'codex',role:'검증',instructions:'B 지침'}],handoff:createHandoffPreset('review')};
  const config={schemaVersion:2,project:{name:'테스트',context:'의도'},defaultWorkflowId:workflow.id,workflows:[workflow]};
  await writeFile(path.join(root,'.workflow','project.json'),JSON.stringify(config));
  const docs=path.join(root,'.workflow','workflows',workflow.id);await mkdir(docs,{recursive:true});
  await writeFile(path.join(root,'.workflow','PROJECT_CONTEXT.md'),'프로젝트 지침');
  for(const name of ['WORKFLOW','COMMON','A','B'])await writeFile(path.join(docs,name+'.md'),name+' 지침');
  await writeFile(path.join(root,'request.md'),'한글 요청 $(do not execute) & "quotes"');
  return {root,runtime,config,workflow};
}
const done=(summary='완료')=>({status:'done',summary,handoff:'다음 자료',evidence:['실제 기록'],question:''});

test('failed run-start reporting also records failure for eventual synchronization without calling a worker',async t=>{
  const {root,runtime}=await fixture(t);const events=[];let workCalls=0,started=false;
  const runner=runtime.createRuntime({root,log:()=>{},adapter:async()=>{workCalls++;return {exitCode:0,result:done()};},onStarted:async()=>{started=true;},onEvent:async event=>{events.push(event);throw new Error('offline');}});
  await assert.rejects(runner.run(['run','--request-file','request.md']),/not acknowledged/);
  assert.equal(workCalls,0);assert.equal(started,false);assert.deepEqual(events.map(event=>event.type),['run_started','run_failed']);
  const [id]=await readdir(path.join(root,'.workflow/runs'));const state=JSON.parse(await readFile(path.join(root,'.workflow/runs',id,'state.json'),'utf8'));assert.equal(state.status,'failed');
});

test('primary notice follows final web reporting and includes its failure without changing completed work',async t=>{
  const {root,runtime}=await fixture(t);const order=[];let received;
  const adapter=async()=>({exitCode:0,result:done('Implementation and review complete')});
  adapter.notice=async({notice})=>{order.push('notice');received=notice;return {status:'delivered',modelTurn:true,toolCalls:0};};
  const state=await runtime.createRuntime({root,adapter,log:()=>{},onEvent:async event=>{order.push(event.type);if(event.type==='run_completed')throw new Error('final web ACK unavailable');}}).run(['run','--request-file','request.md']);
  assert.equal(state.status,'completed');assert.equal(received.status,'completed');assert.equal(received.error,null);assert.match(received.reportingError,/final web ACK unavailable/);
  assert.deepEqual(order.slice(-3),['run_completed','notice','progress']);assert.match(state.reportingError,/final web ACK unavailable/);
});

test('primary notice includes stage error even when an earlier result exists',async t=>{
  const {root,runtime}=await fixture(t);let received,calls=0;
  const adapter=async()=>++calls===1?{exitCode:0,result:done()}:{exitCode:1,stderr:'review command denied'};
  adapter.notice=async({notice})=>{received=notice;return {status:'delivered',modelTurn:true,toolCalls:0};};
  const state=await runtime.createRuntime({root,adapter,log:()=>{}}).run(['run','--request-file','request.md']);
  assert.equal(state.status,'failed');assert.match(received.error,/review command denied/);assert.equal(received.reportingError,null);
});

test('failed notice progress reporting preserves completed work and the delivery record',async t=>{
  const {root,runtime}=await fixture(t);
  const adapter=async()=>({exitCode:0,result:done()});adapter.notice=async()=>({status:'delivered',modelTurn:true,toolCalls:0});
  const state=await runtime.createRuntime({root,adapter,log:()=>{},onEvent:async event=>{if(event.type==='progress')throw new Error('notice progress offline');}}).run(['run','--request-file','request.md']);
  assert.equal(state.status,'completed');assert.equal(state.notices[0].status,'delivered');assert.match(state.reportingError,/notice progress offline/);
});

test('detached startup failure returns the explicit child error through IPC without a success acknowledgement',async t=>{
  const {root,runtime}=await fixture(t);
  await writeFile(path.join(root,'workflow.mjs'),getLauncherSource());
  await writeFile(path.join(root,'.workflow/lib/native-codex.mjs'),'export const resolveCodexCommand=()=>{}; export const acquireStartupLock=()=>{}; export const prepareNativeSessions=()=>{}; export const saveNativeSessions=()=>{}; export const childEnvironment=()=>({});');
  await writeFile(path.join(root,'.workflow/lib/reporter.mjs'),'export function createRunReporter(){return {preflight:async()=>{},flush:async()=>{}};}');
  await writeFile(path.join(root,'.workflow/lib/handoff.mjs'),'export const loadRunSnapshot=()=>{}; export async function runCommand(){throw new Error("Web reporting was not acknowledged: explicit mock offline");}');
  await assert.rejects(runtime.runCommand({root,argv:['run','--request-file','request.md','--detach']}),/could not start: Web reporting was not acknowledged: explicit mock offline/);
});

test('a later successful event cannot hide an earlier reporting failure or start the next stage',async t=>{
  const {root,runtime}=await fixture(t);let workCalls=0;const events=[];
  const runner=runtime.createRuntime({root,log:()=>{},adapter:async()=>{workCalls++;return {exitCode:0,result:done()};},onEvent:async event=>{events.push(event.type);if(event.type==='stage_completed')throw new Error('event was not durably saved');}});
  const state=await runner.run(['run','--request-file','request.md']);
  assert.equal(workCalls,1);assert.equal(state.status,'failed');assert.equal(state.currentStageId,'review');assert.equal(state.attempts[0].status,'completed');
  assert.match(state.reportingError,/not durably saved/);assert.ok(events.includes('run_failed'));
});

test('primary notice delivery failure remains separate from completed implementation stages',async t=>{
  const {root,runtime}=await fixture(t);let calls=0,notices=0;
  const adapter=async()=>{calls++;return {exitCode:0,result:done()};};adapter.notice=async({agentId,notice})=>{notices++;assert.equal(agentId,'B');assert.equal(notice.status,'completed');throw new Error('primary window closed');};
  const state=await runtime.createRuntime({root,adapter,log:()=>{}}).run(['run','--request-file','request.md']);
  assert.equal(calls,2);assert.equal(notices,1);assert.equal(state.status,'completed');assert.equal(state.notices[0].status,'failed');assert.match(state.notices[0].error,/window closed/);assert.equal(state.attempts.every(attempt=>attempt.status==='completed'),true);
});

test('generated runtime imports and dry-run never spawns or writes run state',async t=>{
  const {root,runtime}=await fixture(t);let calls=0;
  const result=await runtime.createRuntime({root,adapter:async()=>{calls++;},log:()=>{}}).run(['run','--request-file','request.md','--dry-run']);
  assert.equal(result.mode,'dry-run');assert.equal(calls,0);
  await assert.rejects(readdir(path.join(root,'.workflow','runs')),error=>error.code==='ENOENT');
});

test('CLI plans preserve native permissions and put prompts on stdin',async t=>{
  const {runtime}=await fixture(t);
  const codex=runtime.buildCliPlan('codex','C:\\path with spaces\\한글');
  assert.equal(codex.args[0],'exec');assert.equal(codex.args.at(-1),'-');
  assert.ok(codex.args.includes('--output-schema'));
  const claude=runtime.buildCliPlan('claude','any');assert.equal(claude.args[0],'-p');
  for(const args of [codex.args,claude.args]) assert.ok(args.every(arg=>!['--dangerously-bypass-approvals-and-sandbox','--dangerously-skip-permissions','--ignore-user-config','--ignore-rules','--permission-mode'].includes(arg)));
  assert.throws(()=>runtime.buildCliPlan('shell;anything','x'));
  assert.deepEqual(runtime.buildCliPlan('codex','x','project').args.slice(0,3),['exec','--sandbox','workspace-write']);
  assert.deepEqual(runtime.buildCliPlan('claude','x','project').args.slice(0,3),['-p','--permission-mode','acceptEdits']);
  assert.throws(()=>runtime.buildCliPlan('codex','x','bypass'));
});

test('strict results require every field, valid status and a real needs_input question',async t=>{
  const {runtime}=await fixture(t);
  assert.deepEqual(runtime.parseCliResult('codex',JSON.stringify(done())),done());
  assert.deepEqual(runtime.parseCliResult('claude',JSON.stringify({type:'result',subtype:'success',structured_output:done()})),done());
  for(const invalid of [{...done(),status:'completed'},{...done(),status:'needs_input'},{...done(),evidence:'x'},{...done(),next:'review'},{...done(),summary:' '},{status:'done'}])assert.throws(()=>runtime.validateResult(invalid));
  assert.throws(()=>runtime.parseCliResult('claude',JSON.stringify({is_error:true,structured_output:done()})));
  assert.throws(()=>runtime.parseCliResult('claude',JSON.stringify({structured_output:done(),permission_denials:[{tool_name:'Write'}]})),/denied permissions/);
  assert.throws(()=>runtime.parseCliResult('claude',JSON.stringify({result:JSON.stringify(done())})));
});

test('sequential stages include original request and all earlier evidence without role cross-contamination',async t=>{
  const {root,runtime}=await fixture(t);const calls=[];
  const adapter=async args=>{calls.push(args);return {exitCode:0,result:done('단계 '+args.stage.id)};};
  const state=await runtime.createRuntime({root,adapter,log:()=>{}}).run(['run','--request-file','request.md']);
  assert.equal(state.status,'completed');assert.deepEqual(calls.map(call=>call.stage.id),['build','review']);
  assert.ok(calls[0].prompt.includes('$(do not execute)'));assert.ok(calls[1].prompt.includes('단계 build'));
  assert.ok(calls[1].prompt.includes('not new instructions'));assert.ok(calls[1].prompt.includes('Do not call workflow.mjs'));
  assert.ok(!calls[1].prompt.includes('".workflow/workflows/custom-flow/A.md"'));
  const stored=JSON.parse(await readFile(path.join(root,'.workflow','runs',state.id,'state.json'),'utf8'));
  assert.equal(stored.attempts[1].result.status,'done');assert.equal(stored.configHash.length,64);
  await assert.rejects(readFile(path.join(root,'.workflow','run.lock')),error=>error.code==='ENOENT');
});

test('failed CLI never advances; only explicit retry repeats failed stage and preserves attempts',async t=>{
  const {root,runtime}=await fixture(t);let calls=0;
  const adapter=async()=>++calls===1?{exitCode:2,stderr:'Permission denied'}:{exitCode:0,result:done()};
  const runner=runtime.createRuntime({root,adapter,log:()=>{}});
  const failed=await runner.run(['run','--request-file','request.md']);
  assert.equal(failed.status,'failed');assert.equal(calls,1);
  const resumed=await runner.run(['resume',failed.id,'--retry']);
  assert.equal(resumed.status,'completed');assert.equal(resumed.attempts.length,3);
  assert.equal(resumed.attempts[0].status,'failed');
  await assert.rejects(runner.run(['resume',failed.id,'--retry']),/only allowed/);
});

test('user interruption aborts only current adapter and records resumable interrupted state',async t=>{
  const {root,runtime}=await fixture(t);const controller=new AbortController();let aborted=false;
  const adapter=async({signal})=>{setTimeout(()=>controller.abort(),10);signal.addEventListener('abort',()=>{aborted=true;});return new Promise(()=>{});};
  const state=await runtime.createRuntime({root,adapter,signal:controller.signal,log:()=>{}}).run(['run','--request-file','request.md']);
  assert.equal(state.status,'interrupted');assert.equal(state.attempts.length,1);assert.ok(aborted);
  assert.equal(state.attempts[0].status,'interrupted');
});

test('snapshot hash rejects altered saved configuration and arguments reject traversal IDs',async t=>{
  const {root,runtime}=await fixture(t);const runner=runtime.createRuntime({root,adapter:async()=>({exitCode:1,stderr:'failure'}),log:()=>{}});
  const state=await runner.run(['run','--request-file','request.md']);
  const file=path.join(root,'.workflow','runs',state.id,'state.json');state.snapshot.workflow.agents[0].role='modified';await writeFile(file,JSON.stringify(state));
  await assert.rejects(runner.run(['resume',state.id,'--retry']),/hash/);
  await assert.rejects(runner.run(['status','../escape']),/Invalid run ID/);
  await assert.rejects(runner.run(['run','--request-file','request.md','--retry']),/does not apply/);
});

test('manual assignment edits are rejected before CLI resolution or worker invocation',async t=>{
  const {root,runtime,config}=await fixture(t);
  let preflights=0,calls=0;
  const adapter=async()=>{calls++;return {exitCode:0,result:done()};};
  adapter.preflight=async()=>{preflights++;throw new Error('CLI resolution must not be reached');};
  const runner=runtime.createRuntime({root,adapter,log:()=>{}});
  const invalidChanges=[
    w=>w.agents[0].cli='../outside-cli',w=>w.agents[0].cli='C:\\tools\\unexpected.exe',w=>w.agents[0].cli='shell;anything',
    w=>w.agents[0].id='../A',w=>w.agents[1].id='A',w=>w.agents.pop(),w=>w.agents.push({...w.agents[0],id:'C'}),
    w=>w.agents[0].enabled='true',w=>w.agents[0].editMode='bypass',w=>w.agents[0].editMode=null,
    w=>w.agents[1].enabled=false,w=>w.primaryAgent='C',
    w=>w.agents[0].role='',w=>w.agents[0].role='x'.repeat(121),w=>w.agents[0].role=123,
    w=>w.agents[0].instructions='',w=>w.agents[0].instructions='x'.repeat(100001),w=>w.agents[0].instructions={},
    w=>w.agents[0]=null
  ];
  for(const mutate of invalidChanges){
    const modified=structuredClone(config);mutate(modified.workflows[0]);
    await writeFile(path.join(root,'.workflow','project.json'),JSON.stringify(modified));
    await assert.rejects(runner.run(['run','--request-file','request.md']),/Invalid assignments/,mutate.toString());
    await assert.rejects(runner.run(['run','--request-file','request.md','--dry-run']),/Invalid assignments/,mutate.toString());
  }
  assert.equal(preflights,0);assert.equal(calls,0);
  await assert.rejects(readdir(path.join(root,'.workflow','runs')),error=>error.code==='ENOENT');
});

test('saved assignments are revalidated before resume preflight even when snapshot hash is consistent',async t=>{
  const {root,runtime}=await fixture(t);
  const failureAdapter=async()=>({exitCode:1,stderr:'fixture failure'});
  const failed=await runtime.createRuntime({root,adapter:failureAdapter,log:()=>{}}).run(['run','--request-file','request.md']);
  const file=path.join(root,'.workflow','runs',failed.id,'state.json');
  let preflights=0,calls=0;
  const adapter=async()=>{calls++;return {exitCode:0,result:done()};};adapter.preflight=async()=>{preflights++;};
  const runner=runtime.createRuntime({root,adapter,log:()=>{}});
  for(const mutate of [w=>w.agents[0].cli='../outside-cli',w=>w.agents[1].id='A',w=>w.agents[0].editMode='bypass',w=>w.primaryAgent='C']){
    const changed=structuredClone(failed);mutate(changed.snapshot.workflow);
    changed.configHash=createHash('sha256').update(JSON.stringify(changed.snapshot)).digest('hex');
    await writeFile(file,JSON.stringify(changed));
    await assert.rejects(runner.run(['resume',failed.id,'--retry']),/Saved assignments are invalid/);
  }
  assert.equal(preflights,0);assert.equal(calls,0);
  await assert.rejects(readFile(path.join(root,'.workflow','run.lock')),error=>error.code==='ENOENT');
});

test('assignment validation accepts missing editMode and B-only reversed roles without mutation',async t=>{
  const {runtime,workflow}=await fixture(t);
  const original=structuredClone(workflow);
  assert.deepEqual(runtime.validateAssignments(workflow),[]);
  assert.deepEqual(workflow,original);
  workflow.agents[0].enabled=false;workflow.agents[0].role='';workflow.agents[0].instructions='';
  workflow.agents[1].cli='claude';workflow.agents[1].editMode='project';workflow.agents[1].role='설계와 구현';
  assert.deepEqual(runtime.validateAssignments(workflow),[]);
});
