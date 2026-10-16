import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,chmod,stat} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {getNativeClaudeSource} from '../web/native-claude-template.mjs';
import {getNativeCodexSource} from '../web/native-codex-template.mjs';
import {getClaudeStateSource} from '../web/claude-state-template.mjs';

const final={status:'done',summary:'검증 완료',handoff:'다음 담당에게 전달',evidence:['fixture only'],question:''};
const supported=()=>({status:0,stdout:'2.1.296 (Claude Code)\n'});
const monitor=async()=>({check:async()=>{},close:async()=>{}});
// Controlled registry transitions only; these fixtures do not run real AI sessions.
const sessionStateProbeFactory=()=>{let calls=0;return async()=>({status:++calls===2?'busy':'idle',startedAt:1});};
async function resolverFixture(t){
  const root=await mkdtemp(path.join(os.tmpdir(),'native-claude-resolver-'));
  t.after(()=>{const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('native-claude-resolver-'));return rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});});
  await writeFile(path.join(root,'native-codex.mjs'),getNativeCodexSource());
  await writeFile(path.join(root,'native-claude.mjs'),getNativeClaudeSource());
  await writeFile(path.join(root,'claude-state.mjs'),getClaudeStateSource());
  const native=await import(pathToFileURL(path.join(root,'native-claude.mjs')).href);
  const makeFile=async file=>{await mkdir(path.dirname(file),{recursive:true});await writeFile(file,'resolver fixture only; never execute\n',{mode:0o700});if(process.platform!=='win32')await chmod(file,0o700);return file;};
  return {root,native,makeFile};
}

test('Claude resolver finds the official native installation after stale or empty PATH on Windows and Unix',async t=>{
  const f=await resolverFixture(t);
  for(const platform of ['win32','darwin','linux']){
    const homeDirectory=path.join(f.root,platform);
    const executable=await f.makeFile(path.join(homeDirectory,'.local','bin',platform==='win32'?'claude.exe':'claude'));
    assert.deepEqual(await f.native.resolveClaudeCommand({searchPath:'',homeDirectory,platform}),{file:executable,prefix:[]});
    const stalePath=platform==='win32'?path.join(f.root,'stale-windows-path'):'/nonexistent/workflow-claude-fixture';
    assert.deepEqual(await f.native.resolveClaudeCommand({searchPath:stalePath,homeDirectory,platform}),{file:executable,prefix:[]});
  }
});

test('Claude resolver preserves PATH ordering before the per-user native fallback',async t=>{
  const f=await resolverFixture(t),name=process.platform==='win32'?'claude.exe':'claude';
  await f.makeFile(path.join(f.root,'.local','bin',name));
  const preferred=await f.makeFile(path.join(f.root,'preferred path',name));
  await f.makeFile(path.join(f.root,'later path',name));
  const searchPath=['"'+path.dirname(preferred)+'"',path.join(f.root,'later path')].join(path.delimiter);
  assert.deepEqual(await f.native.resolveClaudeCommand({searchPath,homeDirectory:f.root}),{file:preferred,prefix:[]});
});

test('Claude resolver never returns a shell wrapper and preserves the known Windows Node CLI route',async t=>{
  const f=await resolverFixture(t),homeDirectory=path.join(f.root,'home'),directory=path.join(f.root,'npm');
  const fallback=await f.makeFile(path.join(homeDirectory,'.local','bin','claude.exe'));
  await f.makeFile(path.join(directory,'claude.cmd'));
  assert.deepEqual(await f.native.resolveClaudeCommand({searchPath:directory,homeDirectory,platform:'win32'}),{file:fallback,prefix:[]});
  const entry=await f.makeFile(path.join(directory,'node_modules','@anthropic-ai','claude-code','cli.js'));
  assert.deepEqual(await f.native.resolveClaudeCommand({searchPath:directory,homeDirectory,platform:'win32'}),{file:process.execPath,prefix:[entry]});
  assert.throws(()=>f.native.verifyClaudeVersion({file:path.join(directory,'claude.cmd'),prefix:[]}),/not a shell wrapper/);
});

test('Claude resolver reports a missing installation without executing wrapper-only fallbacks',async t=>{
  const f=await resolverFixture(t);
  await f.makeFile(path.join(f.root,'.local','bin','claude.cmd'));
  await assert.rejects(f.native.resolveClaudeCommand({searchPath:'',homeDirectory:f.root,platform:'win32'}),/PATH or in ~\/.local\/bin/);
  const homeDirectory=path.join(f.root,'directory-instead-of-executable');
  await mkdir(path.join(homeDirectory,'.local','bin','claude.exe'),{recursive:true});
  await assert.rejects(f.native.resolveClaudeCommand({searchPath:'',homeDirectory,platform:'win32'}),/Install and sign in to official Claude Code 2\.1\.296/);
});

test('final envelope accepts a prose preamble, standard or legacy fences, and escaped Korean paths',async t=>{
  const f=await resolverFixture(t),nonce=randomUUID();
  const envelope={workflowNonce:nonce,result:{...final,summary:'한글 파일 확인: "완료"와 괄호 { } [ ]',handoff:'C:\\Users\\사용자\\프로젝트\\acceptance.txt',evidence:['UTF-8 파일 읽기 완료\n마지막 개행 확인']}};
  const body=JSON.stringify(envelope),prose='I created acceptance.txt and verified it by reading it back. No tests or review were run.\n\n';
  for(const text of [body,prose+body,prose+'```json\n'+body+'\n```',prose+'~~~json\r\n'+body+'\r\n~~~','```\n'+body+'\n```','  '+body+'\n\t'])assert.deepEqual(f.native.parseClaudeFinalEnvelope(text),envelope);
  assert.deepEqual(f.native.parseClaudeFinalEnvelope(prose+body.replace('한글','\\uD55C\\uAE00')),envelope);
  const notice={workflowNonce:nonce,message:'담당 B에게 완료 결과를 전달했습니다.'};
  assert.deepEqual(f.native.parseClaudeFinalEnvelope('알림을 전달합니다.\n~~~json\n'+JSON.stringify(notice)+'\n~~~'),notice);
});

test('final envelope rejects ambiguous, malformed, truncated, trailing and over-limit output',async t=>{
  const f=await resolverFixture(t),nonce=randomUUID(),body=JSON.stringify({workflowNonce:nonce,result:final});
  const invalid=[
    '', '설명만 있고 결과가 없습니다.', body+'\n'+body,
    JSON.stringify({workflowNonce:randomUUID(),result:final})+'\nFinal:\n'+body,
    body+'\n추가 설명', '```json\n'+body+'\n```\n추가 설명',
    '['+body+']', JSON.stringify({wrapper:{workflowNonce:nonce,result:final}}),
    '{"unrelated":true}\n'+body, body.slice(0,-1), body.slice(0,-1)+']',
    '```json\n'+body, body+'\n```', '```json\n'+body+'\n~~~',
    JSON.stringify({workflowNonce:nonce,result:final,message:'competing notice'}),
    JSON.stringify({result:final}), JSON.stringify({workflowNonce:nonce,unrelated:true}),
    '{"workflowNonce":"'+nonce+'","\\u0077orkflowNonce":"'+nonce+'","result":'+JSON.stringify(final)+'}',
    body.replace('"status":"done"','"status":"done","status":"revise"'),
    'x'.repeat(1024*1024)+body,
    '{"workflowNonce":"'+nonce+'","result":'+'['.repeat(257)+'0'+']'.repeat(257)+'}'
  ];
  for(const text of invalid)assert.throws(()=>f.native.parseClaudeFinalEnvelope(text),error=>error.code==='CLAUDE_RESULT_INVALID'&&error.message==='Claude must finish with exactly one valid workflow JSON envelope.');
});

async function fixture(t,{register=true,models={},modelAssignments,version='2.1.296'}={}){
  const root=await mkdtemp(path.join(os.tmpdir(),'native-claude-'));
  t.after(()=>{const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('native-claude-'));return rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});});
  const lib=path.join(root,'.workflow','lib');await mkdir(lib,{recursive:true});
  await writeFile(path.join(lib,'native-codex.mjs'),getNativeCodexSource());
  await writeFile(path.join(lib,'native-claude.mjs'),getNativeClaudeSource());
  await writeFile(path.join(lib,'claude-state.mjs'),getClaudeStateSource());
  const native=await import(pathToFileURL(path.join(lib,'native-claude.mjs')).href);
  const workflow={id:'test',primaryAgent:'B',agents:['A','B'].map(id=>({id,cli:'claude',enabled:true,editMode:'configured',...(models[id]===undefined?{}:{model:models[id]})}))};
  const config={schemaVersion:2,defaultWorkflowId:'test',workflows:[workflow]},launches={};
  for(const agent of workflow.agents){
    launches[agent.id]=await native.prepareClaudeLaunch({root,config,workflow,agent,modelAssignments,command:{file:'fixture-never-executed',prefix:[]},versionRunner:()=>({status:0,stdout:version+' (Claude Code)\n'})});
    await native.recordClaudeTerminal({root,agentId:agent.id,terminalPid:process.pid,terminalStartedTicks:'12345'});
  }
  const hook=(id,event,extra={},env={})=>native.handleClaudeHook({descriptorPath:launches[id].descriptorPath,input:{session_id:launches[id].sessionId,cwd:root,hook_event_name:event,...extra},env,cliPid:process.pid});
  if(register)for(const id of ['A','B']){await hook(id,'SessionStart',{}, {CLAUDE_CODE_MESSAGING_SOCKET:'fixture-inbox-'+id,CLAUDE_CODE_MESSAGING_TOKEN:'fixture-secret-'+id});await hook(id,'UserPromptSubmit',{prompt:'startup read only'});await hook(id,'Stop',{last_assistant_message:'Ready.',background_tasks:[],session_crons:[]});}
  const attemptDir=path.join(root,'attempt');await mkdir(attemptDir);
  const adapter=options=>native.createClaudeStageAdapter({root,windowMonitorFactory:monitor,sessionStateProbeFactory,pollMs:1,acceptanceTimeoutMs:30,...options});
  const execute=(adapter,id='A',extra={})=>adapter({agent:workflow.agents.find(agent=>agent.id===id),prompt:'한글 요청 $(not code) & instructions',attemptDir,signal:new AbortController().signal,...extra});
  async function complete(request,{id='A',result=final,nonce=request.nonce,turnId=randomUUID(),beforeStop,stop={}}={}){
    const accepted=await hook(id,'UserPromptSubmit',{prompt:request.content});assert.deepEqual(accepted,{});
    await hook(id,'MessageDisplay',{turn_id:turnId,message_id:randomUUID(),index:0,final:true,delta:'공개 진행\n'});
    if(beforeStop)await beforeStop();
    await hook(id,'Stop',{last_assistant_message:JSON.stringify({workflowNonce:nonce,result}),background_tasks:[],session_crons:[],...stop});return turnId;
  }
  return {root,lib,native,workflow,config,launches,hook,adapter,execute,complete,attemptDir};
}

test('Claude launch pins verified version and allocates independent native sessions and shell-free hooks',async t=>{
  const f=await fixture(t),metadata=await f.native.readClaudeSessions(f.root);
  assert.notEqual(f.launches.A.sessionId,f.launches.B.sessionId);
  assert.deepEqual(metadata.agents.map(item=>item.agent),['A','B']);
  assert.ok(!JSON.stringify(metadata).includes('fixture-secret'));
  assert.equal(f.launches.A.args[0],'--session-id');assert.equal(f.launches.A.args[1],f.launches.A.sessionId);
  const settings=JSON.parse(await readFile(f.launches.A.settingsPath,'utf8'));
  // The hook script path is fileURLToPath(import.meta.url), which Node resolves with fs.realpathSync
  // (macOS: /var -> /private/var); the descriptor path keeps the root spelling given to the launch.
  const hookScript=realpathSync(path.join(f.lib,'native-claude.mjs'));
  for(const event of ['SessionStart','UserPromptSubmit','Stop','MessageDisplay','PreToolUse','PermissionDenied']){
    const hook=settings.hooks[event][0].hooks[0];assert.equal(hook.command,process.execPath);assert.deepEqual(hook.args,[hookScript,'hook',f.launches.A.descriptorPath]);
    assert.equal(hook.onFailure,['UserPromptSubmit','PreToolUse'].includes(event)?'block':undefined);
  }
  assert.deepEqual(Object.keys(settings),['hooks']);
  assert.throws(()=>f.native.verifyClaudeVersion({file:'fixture',prefix:[]},()=>({status:0,stdout:'2.1.297 (Claude Code)'})),error=>error.code==='CLAUDE_VERSION_UNSUPPORTED');
  assert.throws(()=>f.native.verifyClaudeVersion({file:'claude.cmd',prefix:[]}),/shell wrapper/);
  await assert.rejects(f.native.prepareClaudeLaunch({root:f.root,config:f.config,workflow:f.workflow,agent:f.workflow.agents[0],command:{file:'fixture',prefix:[]},versionRunner:supported}),/previous Claude window/);
});

test('Claude compatibility list accepts only explicit releases and returns the actual executable version',async t=>{
  const {native}=await resolverFixture(t),command={file:'fixture-no-execution',prefix:[]};
  assert.equal(native.CLAUDE_INBOX_VERSION,'2.1.296');
  assert.deepEqual(native.SUPPORTED_CLAUDE_INBOX_VERSIONS,['2.1.296','2.1.299']);assert.ok(Object.isFrozen(native.SUPPORTED_CLAUDE_INBOX_VERSIONS));
  for(const version of native.SUPPORTED_CLAUDE_INBOX_VERSIONS)assert.equal(native.verifyClaudeVersion(command,()=>({status:0,stdout:version+' (Claude Code)\n'})),version);
  for(const version of ['2.1.295','2.1.297','2.1.298','2.1.300','2.2.0','2.1.299-extra'])assert.throws(()=>native.verifyClaudeVersion(command,()=>({status:0,stdout:version+' (Claude Code)'})),error=>error.code==='CLAUDE_VERSION_UNSUPPORTED');
  assert.throws(()=>native.verifyClaudeVersion(command,()=>({status:1,stdout:'2.1.299 (Claude Code)'})),error=>error.code==='CLAUDE_VERSION_UNSUPPORTED');
});

test('Claude 2.1.299 launch and deterministic hook stages retain the real version and reject mixed-version receipts',async t=>{
  // This is compatibility coverage with synthetic hook/registry receipts, not
  // evidence that a real 2.1.299 model session has completed a workflow.
  const f=await fixture(t,{version:'2.1.299'}),metadataPath=path.join(f.root,'.workflow/runtime/claude-sessions.json');
  const metadata=await f.native.readClaudeSessions(f.root),descriptor=JSON.parse(await readFile(f.launches.A.descriptorPath,'utf8'));
  assert.equal(f.launches.A.version,'2.1.299');assert.equal(descriptor.version,'2.1.299');assert.ok(metadata.agents.every(agent=>agent.version==='2.1.299'));
  await f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow}});
  const response=await f.execute(f.adapter({inboxSender:request=>f.complete(request)}));assert.deepEqual(response.result,final);
  metadata.agents[0].version='2.1.296';await writeFile(metadataPath,JSON.stringify(metadata));
  await assert.rejects(f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow}}),/assignment metadata changed/);
  metadata.agents[0].version='2.1.299';await writeFile(metadataPath,JSON.stringify(metadata));
  const credentialsPath=path.join(descriptor.directory,'inbox-private.json'),credentials=JSON.parse(await readFile(credentialsPath,'utf8'));
  credentials.version='2.1.296';await writeFile(credentialsPath,JSON.stringify(credentials));
  await assert.rejects(f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow}}),/not registered a live official inbox/);
  credentials.version='2.1.299';await writeFile(credentialsPath,JSON.stringify(credentials));
  descriptor.version='2.1.300';await writeFile(f.launches.A.descriptorPath,JSON.stringify(descriptor));
  await assert.rejects(f.hook('A','UserPromptSubmit',{prompt:'ordinary user prompt'}),/Invalid Claude launch descriptor/);
});

test('Claude launch adds only the selected session model and preserves config and hook-only settings',async t=>{
  const f=await fixture(t,{models:{A:'sonnet',B:'opus'},modelAssignments:{A:'opus[1m]',B:null}}),metadata=await f.native.readClaudeSessions(f.root);
  assert.deepEqual(f.launches.A.args.slice(-2),['--model','opus[1m]']);assert.ok(!f.launches.B.args.includes('--model'));
  assert.deepEqual(metadata.agents.map(({agent,model,modelAtStart})=>({agent,model,modelAtStart})),[{agent:'A',model:'opus[1m]',modelAtStart:null},{agent:'B',model:null,modelAtStart:null}]);
  assert.equal(metadata.configHash,f.native.configurationHash(f.config));assert.deepEqual(metadata.configSnapshot,f.config);
  for(const id of ['A','B']){
    assert.equal(JSON.parse(await readFile(f.launches[id].descriptorPath,'utf8')).model,id==='A'?'opus[1m]':null);
    assert.deepEqual(Object.keys(JSON.parse(await readFile(f.launches[id].settingsPath,'utf8'))),['hooks']);
  }
  await f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow,modelAssignments:{A:'opus[1m]',B:null}}});
  await assert.rejects(f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow,modelAssignments:{A:'sonnet',B:null}}}),/model assignment differs/);
});

test('Claude web model fallback is explicit and invalid model fails before version check or process work',async t=>{
  const f=await fixture(t,{models:{A:'sonnet'}});
  assert.deepEqual(f.launches.A.args.slice(-2),['--model','sonnet']);assert.ok(!f.launches.B.args.includes('--model'));
  for(const model of ['--dangerous','a b','a\n--flag','x'.repeat(161),{}])await assert.rejects(f.native.prepareClaudeLaunch({root:f.root,config:f.config,workflow:f.workflow,agent:f.workflow.agents[0],modelAssignments:{A:model},command:{file:'never',prefix:[]},versionRunner:()=>assert.fail('Invalid model must fail before starting any process')}),/Invalid model selection/);
  const metadataPath=path.join(f.root,'.workflow/runtime/claude-sessions.json'),metadata=JSON.parse(await readFile(metadataPath,'utf8'));
  metadata.agents[0].model='opus';await writeFile(metadataPath,JSON.stringify(metadata));
  await assert.rejects(f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow}}),/assignment metadata changed/);
});

test('registration is private and rejects foreign native sessions or missing official auth',async t=>{
  const f=await fixture(t,{register:false});
  const directory=path.dirname(f.launches.A.descriptorPath),statePath=path.join(directory,'state.json'),credentialsPath=path.join(directory,'inbox-private.json');
  await assert.rejects(f.hook('A','SessionStart'),/credentials are unavailable/);
  assert.deepEqual(await f.hook('A','SessionStart',{session_id:randomUUID()}),{});
  // Neither the missing-auth nor the foreign-session hook may leave a registration behind.
  for(const file of [statePath,credentialsPath])await assert.rejects(readFile(file),{code:'ENOENT'});
  await assert.rejects(f.adapter({}).preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow}}),/not registered/);
  // Spawn exactly the configured hook command. Its script path is the realpath spelling that the
  // module compares with import.meta.url; with the /var spelling on macOS the entry check would not
  // match and the hook would exit 0 without doing anything, so the checks below would be vacuous.
  const settings=JSON.parse(await readFile(f.launches.A.settingsPath,'utf8')),configured=settings.hooks.SessionStart[0].hooks[0];
  assert.equal(configured.command,process.execPath);assert.equal(configured.args[0],realpathSync(path.join(f.lib,'native-claude.mjs')));
  const child=spawnSync(configured.command,configured.args,{input:JSON.stringify({session_id:f.launches.A.sessionId,cwd:f.root,hook_event_name:'SessionStart'}),encoding:'utf8',env:{...process.env,CLAUDE_CODE_MESSAGING_SOCKET:'fixture-inbox',CLAUDE_CODE_MESSAGING_TOKEN:'fixture-secret'},windowsHide:true});
  assert.equal(child.status,0);assert.equal(child.stdout,'');assert.equal(child.stderr,'');
  // The real hook process registered this session: state and the private credentials were written.
  const state=JSON.parse(await readFile(statePath,'utf8'));
  assert.equal(state.sessionId,f.launches.A.sessionId);assert.equal(state.phase,'starting');assert.equal(state.active,null);
  assert.equal(state.cliPid,process.pid);assert.ok(Number.isFinite(Date.parse(state.registeredAt)));
  assert.deepEqual(JSON.parse(await readFile(credentialsPath,'utf8')),{sessionId:f.launches.A.sessionId,socket:'fixture-inbox',token:'fixture-secret',version:'2.1.296'});
  if(process.platform!=='win32')assert.equal((await stat(credentialsPath)).mode&0o077,0);
  assert.ok(!JSON.stringify(state).includes('fixture-secret'));
});

test('official inbox sends auth and verified user envelope over a real local socket without claiming ACK',async t=>{
  const f=await fixture(t),socket=process.platform==='win32'?'\\\\.\\pipe\\workflow-claude-test-'+randomUUID():path.join(f.root,'inbox.sock');
  let received;const receivedPromise=new Promise(resolve=>{received=resolve;});
  const server=createServer(connection=>{let text='';connection.on('data',chunk=>{text+=chunk;});connection.on('end',()=>{received(text.trim().split('\n').map(JSON.parse));connection.end();});});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(socket,resolve);});t.after(()=>new Promise(resolve=>server.close(resolve)));
  const nonce=randomUUID(),sessionId=f.launches.A.sessionId;
  assert.deepEqual(await f.native.sendClaudeInbox({socket,token:'fixture-child-token',sessionId,nonce,content:'한글 direct inbox'}),{transportClosed:true});
  assert.deepEqual(await receivedPromise,[{type:'auth',token:'fixture-child-token'},{type:'user',msgV:1,msg_id:nonce,uuid:nonce,session_id:sessionId,priority:'next',message:{role:'user',content:'한글 direct inbox'}}]);
});

test('Claude stage links original session, native turn and nonce result; long snapshots stay in project file',async t=>{
  const f=await fixture(t),bindings=[],events=[];let inbox;
  const adapter=f.adapter({onEvent:event=>events.push(event),inboxSender:async request=>{inbox=request;await f.complete(request,{id:'B'});}});
  await adapter.preflight(['claude'],{snapshot:{config:f.config,workflow:f.workflow}});
  const prompt='한글'.repeat(600000);const result=await f.execute(adapter,'B',{prompt,onSession:binding=>bindings.push(binding)});
  assert.deepEqual(result.result,final);assert.equal(result.nativeWindowLinked,true);assert.equal(result.threadId,f.launches.B.sessionId);
  assert.equal(inbox.token,'fixture-secret-B');assert.ok(Buffer.byteLength(inbox.content)<2000);assert.ok(inbox.content.includes(path.join(f.attemptDir,'prompt.txt').replaceAll('\\','\\\\')));
  assert.equal(await readFile(path.join(f.attemptDir,'prompt.txt'),'utf8'),prompt);
  assert.equal(bindings[0].turnId,null);assert.match(bindings[1].turnId,/^[\da-f-]{36}$/);
  assert.equal(result.turnId,bindings[1].turnId);assert.ok(events.some(event=>event.type==='turn_completed'));
  assert.ok(!(await readFile(path.join(f.attemptDir,'native-events.jsonl'),'utf8')).includes('fixture-secret'));
  assert.deepEqual(JSON.parse(await readFile(path.join(f.attemptDir,'result.json'),'utf8')),final);
});

test('needs_input stays on the assigned native conversation with the exact question',async t=>{
  const f=await fixture(t),answer={...final,status:'needs_input',question:'범위를 선택해 주세요.'};
  const result=await f.execute(f.adapter({inboxSender:request=>f.complete(request,{result:answer})}));
  assert.equal(result.result.status,'needs_input');assert.equal(result.result.question,answer.question);
});

test('a real-style explanatory paragraph before the final stage envelope keeps the exact result and nonce binding',async t=>{
  const f=await fixture(t),expected={...final,summary:'acceptance.txt 생성 완료',handoff:'C:\\Users\\사용자\\프로젝트\\acceptance.txt 독립 검토',evidence:['Read result: "workflow-context-shared\\n"']};
  const value=await f.execute(f.adapter({inboxSender:request=>f.complete(request,{stop:{last_assistant_message:'I created acceptance.txt at the project root and verified it by reading it back.\n\n'+JSON.stringify({workflowNonce:request.nonce,result:expected})}})}));
  assert.deepEqual(value.result,expected);assert.equal(value.threadId,f.launches.A.sessionId);
});

test('transport close without hook acceptance cannot acknowledge or succeed and stale queued prompt is blocked',async t=>{
  const f=await fixture(t);let queued;
  await assert.rejects(f.execute(f.adapter({inboxSender:async request=>{queued=request;}})),error=>error.code==='CLAUDE_ACCEPTANCE_TIMEOUT'&&error.cleanupRequired===true);
  const result=await f.hook('A','UserPromptSubmit',{prompt:queued.content});assert.equal(result.decision,'block');
});

test('nonce mismatch and missing native turn ID never produce a successful result',async t=>{
  for(const mode of ['nonce','turn']){
    const f=await fixture(t);
    const adapter=f.adapter({inboxSender:async request=>{
      if(mode==='nonce')await f.complete(request,{stop:{last_assistant_message:'작업을 완료했습니다.\n\n'+JSON.stringify({workflowNonce:randomUUID(),result:final})}});
      else{await f.hook('A','UserPromptSubmit',{prompt:request.content});await f.hook('A','Stop',{last_assistant_message:JSON.stringify({workflowNonce:request.nonce,result:final}),background_tasks:[],session_crons:[]});}
    }});
    await assert.rejects(f.execute(adapter),mode==='nonce'?/ownership nonce/:/native turn ID/);
  }
});

test('permission denial, missing tool completion, interruption and background work prevent next stage',async t=>{
  const cases=[
    {event:'PermissionDenied',data:{tool_name:'Bash'},message:/permission denial/},
    {event:'PreToolUse',data:{tool_name:'Bash',tool_use_id:'denied-call'},message:/no completion receipt/},
    {event:'PostToolUseFailure',data:{tool_name:'Bash',tool_use_id:'interrupted-call',is_interrupt:true},message:/interrupted/},
    {stop:{background_tasks:[{id:'still-running'}]},message:/background tasks/,cleanup:true},
    {stop:{background_tasks:undefined},message:/background tasks/,cleanup:true}
  ];
  for(const entry of cases){
    const f=await fixture(t);
    const adapter=f.adapter({inboxSender:request=>f.complete(request,{beforeStop:entry.event?()=>f.hook('A',entry.event,entry.data):undefined,stop:entry.stop})});
    await assert.rejects(f.execute(adapter),error=>{assert.match(error.message,entry.message);assert.equal(error.cleanupRequired,Boolean(entry.cleanup));return true;});
  }
});

test('ordinary tool errors can be corrected but all issued tool IDs must finish',async t=>{
  const f=await fixture(t);
  const adapter=f.adapter({inboxSender:request=>f.complete(request,{beforeStop:async()=>{
    await f.hook('A','PreToolUse',{tool_name:'Bash',tool_use_id:'test-failed'});
    await f.hook('A','PostToolUseFailure',{tool_name:'Bash',tool_use_id:'test-failed',is_interrupt:false,error:'Exit code 1 fixture'});
    await f.hook('A','PreToolUse',{agent_id:'owned-child',tool_name:'Read',tool_use_id:'child-read'});
    await f.hook('A','PostToolUse',{agent_id:'owned-child',tool_name:'Read',tool_use_id:'child-read'});
  }})});
  assert.deepEqual((await f.execute(adapter)).result,final);
});

test('orphan tool completion cannot conceal a failed PreToolUse hook in a stage',async t=>{
  for(const event of ['PostToolUse','PostToolUseFailure']){
    const f=await fixture(t);let inbox;
    const adapter=f.adapter({inboxSender:async request=>{inbox=request;await f.complete(request,{beforeStop:()=>f.hook('A',event,{tool_name:'Bash',tool_use_id:'orphan-tool',is_interrupt:false})});}});
    await assert.rejects(f.execute(adapter),/without a matching start receipt/);
    const receipt=JSON.parse(await readFile(path.join(path.dirname(f.launches.A.descriptorPath),'requests',inbox.nonce+'.json'),'utf8'));
    assert.equal(receipt.toolCalls,1);assert.equal(receipt.toolReceiptMismatch,true);assert.equal(receipt.status,'failed');
  }
});

test('a notice counts and rejects tools even when only their completion hooks are received',async t=>{
  for(const event of ['PostToolUse','PostToolUseFailure']){
    const f=await fixture(t);let queued;
    await assert.rejects(f.native.deliverClaudeNotice({root:f.root,agentId:'B',notice:{status:'completed'},windowMonitorFactory:monitor,sessionStateProbeFactory,pollMs:1,inboxSender:async inbox=>{
      queued=inbox;await f.hook('B','UserPromptSubmit',{prompt:inbox.content});await f.hook('B','MessageDisplay',{turn_id:randomUUID(),delta:'notice'});
      await f.hook('B',event,{tool_name:'Bash',tool_use_id:'unobserved-start'});
      await f.hook('B',event,{tool_name:'Bash',tool_use_id:'unobserved-start'});
      await f.hook('B','Stop',{last_assistant_message:JSON.stringify({workflowNonce:inbox.nonce,message:'done'}),background_tasks:[],session_crons:[]});
    }}),/without a matching start receipt/);
    const receipt=JSON.parse(await readFile(path.join(path.dirname(f.launches.B.descriptorPath),'requests',queued.nonce+'.json'),'utf8'));
    assert.equal(receipt.toolCalls,1,'duplicate completion receipts do not inflate the number of distinct calls');
    assert.equal(receipt.noticeToolAttempt,true);assert.equal(receipt.status,'failed');
  }
});

test('prototype-like tool IDs are tracked as own properties and still need matching receipts',async t=>{
  const f=await fixture(t);
  const adapter=f.adapter({inboxSender:request=>f.complete(request,{beforeStop:async()=>{
    await f.hook('A','PreToolUse',{tool_name:'Read',tool_use_id:'__proto__'});
    await f.hook('A','PostToolUse',{tool_name:'Read',tool_use_id:'__proto__'});
  }})});
  assert.deepEqual((await f.execute(adapter)).result,final);
});

async function seedProgress(f,inbox,{last=10000,count=10000}={}){
  const file=path.join(path.dirname(f.launches.A.descriptorPath),'requests',inbox.nonce+'.json');
  const receipt=JSON.parse(await readFile(file,'utf8'));
  receipt.eventSequence=last;receipt.events=Array.from({length:count},(_,index)=>({type:'agent_message',message:'fixture progress',nativeSequence:last-count+index+1,threadId:f.launches.A.sessionId,turnId:receipt.turnId}));
  await writeFile(file,JSON.stringify(receipt));return file;
}

test('progress continues after the 10000-event ring wraps without duplicate delivery',async t=>{
  const f=await fixture(t),seen=[],turnId=randomUUID();let queued,extended=false;
  const adapter=f.adapter({inboxSender:async inbox=>{
    queued=inbox;await f.hook('A','UserPromptSubmit',{prompt:inbox.content});await f.hook('A','MessageDisplay',{turn_id:turnId,delta:'first'});await seedProgress(f,inbox);
  },onEvent:async event=>{
    seen.push(event);
    if(event.nativeSequence===10000&&!extended){extended=true;await f.hook('A','MessageDisplay',{turn_id:turnId,delta:'after wrap one'});await f.hook('A','MessageDisplay',{turn_id:turnId,delta:'after wrap two'});await f.hook('A','Stop',{last_assistant_message:JSON.stringify({workflowNonce:queued.nonce,result:final}),background_tasks:[],session_crons:[]});}
  }});
  assert.deepEqual((await f.execute(adapter)).result,final);
  assert.equal(seen.length,10003);assert.ok(seen.every((event,index)=>event.nativeSequence===index+1));
  assert.deepEqual(seen.slice(-3).map(event=>event.message),['after wrap one','after wrap two','completed']);
  assert.equal(seen.some(event=>event.type==='progress_gap'),false);
  const log=(await readFile(path.join(f.attemptDir,'native-events.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(log.length,10001);assert.equal(log[0].type,'progress_gap');assert.equal(log[0].missingTo,3);assert.equal(log[1].nativeSequence,4);assert.equal(log.at(-1).nativeSequence,10003);
});

test('a consumer that misses retained progress gets an explicit gap and all remaining records',async t=>{
  const f=await fixture(t),seen=[];
  const adapter=f.adapter({onEvent:event=>seen.push(event),inboxSender:inbox=>f.complete(inbox,{beforeStop:()=>seedProgress(f,inbox,{last:10005})})});
  assert.deepEqual((await f.execute(adapter)).result,final);
  assert.equal(seen[0].type,'progress_gap');assert.equal(seen[0].missingFrom,1);assert.equal(seen[0].missingTo,5);
  assert.equal(seen[1].nativeSequence,6);assert.equal(seen.at(-1).nativeSequence,10006);assert.equal(seen.at(-1).type,'turn_completed');
  const log=(await readFile(path.join(f.attemptDir,'native-events.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(log[0].type,'progress_gap');assert.equal(log[0].missingTo,6);assert.equal(log.at(-1).nativeSequence,10006);
});

test('discontinuous progress within a receipt fails instead of silently skipping records',async t=>{
  const f=await fixture(t);
  const adapter=f.adapter({inboxSender:inbox=>f.complete(inbox,{beforeStop:async()=>{
    const file=await seedProgress(f,inbox,{last:3,count:3}),receipt=JSON.parse(await readFile(file,'utf8'));receipt.events[1].nativeSequence=1;await writeFile(file,JSON.stringify(receipt));
  }})});
  await assert.rejects(f.execute(adapter),error=>error.code==='CLAUDE_EVENT_SEQUENCE_INVALID'&&error.cleanupRequired);
});

test('ordinary user work is never blocked or accepted as workflow work',async t=>{
  const f=await fixture(t);let queued;
  const adapter=f.adapter({inboxSender:async request=>{
    queued=request;assert.deepEqual(await f.hook('A','UserPromptSubmit',{prompt:'사용자의 다른 작업'}),{});
    assert.equal((await f.hook('A','UserPromptSubmit',{prompt:request.content})).decision,'block');
    await f.hook('A','Stop',{last_assistant_message:JSON.stringify({workflowNonce:request.nonce,result:final})});
  }});
  await assert.rejects(f.execute(adapter),error=>error.code==='NATIVE_TURN_CONFLICT');assert.ok(queued);
});

test('busy user turn waits and aborts without sending or killing native processes',async t=>{
  const f=await fixture(t),controller=new AbortController();let calls=0;
  await f.hook('A','UserPromptSubmit',{prompt:'current user task'});
  const adapter=f.adapter({inboxSender:async()=>{calls++;},onEvent:event=>{if(event.type==='waiting_for_cli')controller.abort(new Error('fixture cancelled'));}});
  await assert.rejects(f.execute(adapter,'A',{signal:controller.signal}),/fixture cancelled/);assert.equal(calls,0);
  assert.deepEqual(await f.hook('A','Stop',{last_assistant_message:'user done'}),{});
});

test('unrelated user background tasks are not treated as an idle Claude session',async t=>{
  const f=await fixture(t),controller=new AbortController();let calls=0;
  await f.hook('A','UserPromptSubmit',{prompt:'existing user background work'});
  await f.hook('A','Stop',{last_assistant_message:'Background work still running.',background_tasks:[{id:'user-task'}],session_crons:[]});
  const adapter=f.adapter({inboxSender:async()=>{calls++;},onEvent:event=>{if(event.type==='waiting_for_cli')controller.abort(new Error('waiting safely'));}});
  await assert.rejects(f.execute(adapter,'A',{signal:controller.signal}),/waiting safely/);assert.equal(calls,0);
});

test('cancellation after native acceptance leaves uncertain cleanup and never interrupts unrelated work',async t=>{
  const f=await fixture(t),controller=new AbortController();let sent;
  const adapter=f.adapter({inboxSender:async request=>{sent=request;await f.hook('A','UserPromptSubmit',{prompt:request.content});controller.abort(new Error('cancel active'));}});
  await assert.rejects(f.execute(adapter,'A',{signal:controller.signal}),error=>error.cleanupRequired===true&&/cancel active/.test(error.message));
  assert.deepEqual(await f.hook('A','UserPromptSubmit',{prompt:'new user task'}),{});
  assert.equal((await f.hook('A','UserPromptSubmit',{prompt:sent.content})).decision,'block');
});

test('notice is displayed in primary native session without tools; attempts to call tools are denied',async t=>{
  for(const toolAttempt of [false,true]){
    const f=await fixture(t);let denied;
    const request=f.native.deliverClaudeNotice({root:f.root,agentId:'B',notice:{runId:'fixture',status:'completed'},windowMonitorFactory:monitor,sessionStateProbeFactory,pollMs:1,inboxSender:async inbox=>{
      await f.hook('B','UserPromptSubmit',{prompt:inbox.content});await f.hook('B','MessageDisplay',{turn_id:randomUUID(),delta:'완료 알림',final:true,index:0});
      if(toolAttempt)denied=await f.hook('B','PreToolUse',{tool_name:'Bash',tool_use_id:'notice-command'});
      await f.hook('B','Stop',{last_assistant_message:'결과를 전달합니다.\n```json\n'+JSON.stringify({workflowNonce:inbox.nonce,message:'담당 B / fixture 완료'})+'\n```',background_tasks:[],session_crons:[]});
    }});
    if(toolAttempt){await assert.rejects(request,/no completion receipt|attempted a tool/);assert.equal(denied.hookSpecificOutput.permissionDecision,'deny');}
    else{const value=await request;assert.equal(value.status,'delivered');assert.equal(value.threadId,f.launches.B.sessionId);assert.equal(value.toolCalls,0);}
  }
});

test('preflight rejects changed config, closed CLI and unsupported project permissions before dispatch',async t=>{
  const f=await fixture(t),adapter=f.adapter({inboxSender:()=>{throw new Error('must not send');}});
  await assert.rejects(adapter.preflight(['claude'],{snapshot:{config:{...f.config,changed:true},workflow:f.workflow}}),/configuration differs/);
  await assert.rejects(f.execute(adapter,'A',{agent:{...f.workflow.agents[0],editMode:'project'}}),/cannot be restored safely/);
  await f.hook('A','SessionEnd');await assert.rejects(f.execute(adapter),/not registered/);
});

test('parallel Stop continuation stays uncommitted until the latest candidate reaches actual native idle',async t=>{
  const f=await fixture(t),turnId=randomUUID();let inbox,calls=0,continued=false;
  const revised={...final,summary:'continued work really finished'};
  const adapter=f.adapter({inboxSender:async request=>{inbox=request;await f.complete(request,{turnId});},sessionStateProbeFactory:()=>async()=>{
    calls++;
    if(calls===1)return {status:'idle'};
    const receiptFile=path.join(path.dirname(f.launches.A.descriptorPath),'requests',inbox.nonce+'.json');
    if(calls===2){assert.equal(JSON.parse(await readFile(receiptFile,'utf8')).status,'candidate');return {status:'busy'};}
    if(calls===3){
      await f.hook('A','PreToolUse',{tool_name:'Read',tool_use_id:'stop-hook-continued'});
      assert.equal(JSON.parse(await readFile(receiptFile,'utf8')).status,'accepted');
      await f.hook('A','PostToolUse',{tool_name:'Read',tool_use_id:'stop-hook-continued'});
      await f.hook('A','MessageDisplay',{turn_id:turnId,delta:'parallel Stop hook continued work'});
      await f.hook('A','Stop',{last_assistant_message:JSON.stringify({workflowNonce:inbox.nonce,result:revised}),background_tasks:[],session_crons:[]});
      continued=true;return {status:'busy'};
    }
    if(calls===4){assert.equal(JSON.parse(await readFile(receiptFile,'utf8')).status,'candidate');return {status:'waiting'};}
    return {status:'idle'};
  }});
  const result=await f.execute(adapter,'A',{signal:AbortSignal.timeout(3000)});
  assert.equal(continued,true);assert.deepEqual(result.result,revised);assert.ok(calls>=5);
  const receipt=JSON.parse(await readFile(path.join(path.dirname(f.launches.A.descriptorPath),'requests',inbox.nonce+'.json'),'utf8'));
  assert.equal(receipt.nativeIdleConfirmed,true);assert.equal(receipt.events.filter(e=>e.type==='turn_completed').length,1);
});

test('an idle-only registry observation cannot certify a fast or missed native turn',async t=>{
  const f=await fixture(t);let inbox;
  const adapter=f.adapter({sessionStateProbeFactory:()=>async()=>({status:'idle'}),inboxSender:async request=>{inbox=request;await f.complete(request);}});
  await assert.rejects(f.execute(adapter),error=>error.code==='CLAUDE_BUSY_NOT_OBSERVED'&&error.cleanupRequired===true);
  const receipt=JSON.parse(await readFile(path.join(path.dirname(f.launches.A.descriptorPath),'requests',inbox.nonce+'.json'),'utf8'));
  assert.notEqual(receipt.status,'completed');assert.equal(receipt.nativeIdleConfirmed,undefined);
});

test('ownership changing during the final native idle query prevents completion',async t=>{
  const f=await fixture(t);let calls=0;
  const adapter=f.adapter({inboxSender:request=>f.complete(request),sessionStateProbeFactory:()=>async()=>{
    if(++calls===1)return {status:'idle'};
    if(calls===2)return {status:'busy'};
    await f.hook('A','UserPromptSubmit',{prompt:'unrelated user instruction while querying'});
    return {status:'idle'};
  }});
  await assert.rejects(f.execute(adapter,'A',{signal:AbortSignal.timeout(3000)}),error=>error.code==='NATIVE_TURN_CONFLICT'&&error.cleanupRequired);
});

test('a native status failure after acceptance preserves uncertain cleanup',async t=>{
  const f=await fixture(t);let calls=0;
  const adapter=f.adapter({inboxSender:request=>f.complete(request),sessionStateProbeFactory:()=>async()=>{
    if(++calls===1)return {status:'idle'};
    throw Object.assign(new Error('fixture status unavailable'),{code:'CLAUDE_STATE_UNAVAILABLE'});
  }});
  await assert.rejects(f.execute(adapter),error=>error.code==='CLAUDE_STATE_UNAVAILABLE'&&error.cleanupRequired===true);
});

test('StopFailure with empty registries fails promptly without waiting for a stopping phase',async t=>{
  const f=await fixture(t);let calls=0;
  const adapter=f.adapter({sessionStateProbeFactory:()=>async()=>{calls++;return {status:'idle'};},inboxSender:async request=>{
    await f.hook('A','UserPromptSubmit',{prompt:request.content});
    await f.hook('A','StopFailure',{error:'rate_limit',background_tasks:[],session_crons:[]});
  }});
  await assert.rejects(f.execute(adapter,'A',{signal:AbortSignal.timeout(1000)}),error=>/rate_limit/.test(error.message)&&error.cleanupRequired);
  assert.equal(calls,1,'API failure must not wait for a success-completion state');
});
