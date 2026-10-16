import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,stat,rm,rmdir,symlink} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {buildPackageFiles,createDefaults} from '../web/package.mjs';
import {createDisabledHandoff} from '../web/handoff-model.mjs';

const SECRET='fixture-secret-never-print@example.invalid';
// Automatic handoff off: start opens each official CLI directly (simple start), as in every stage-1 ZIP.
function simpleConfig(mutate){const config=createDefaults();mutate?.(config);for(const workflow of config.workflows)workflow.handoff=createDisabledHandoff();return config;}
async function fixture(t,config=createDefaults(),{fakeProviders=false}={}){
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-doctor-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const file of buildPackageFiles(config)){const target=path.join(root,file.path);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,file.content);}
  if(fakeProviders){
    await writeFile(path.join(root,'fake-cli.mjs'),String.raw`
const [cli,...args]=process.argv.slice(2),mode=process.env.DOCTOR_FIXTURE_CASE||'ok';
const secret='fixture-secret-never-print@example.invalid';
console.error(secret);
if(args.length===1&&args[0]==='--version'){
  if(mode==='timeout'){setInterval(()=>{},1000);}
  else if(mode==='overflow')console.log('x'.repeat(131072));
  else if(mode==='malformed_version')console.log('version '+secret);
  else if(cli==='claude')console.log((mode==='old'?'2.1.295':'2.1.296')+' (Claude Code)');
  else console.log('codex-cli '+(mode==='old'?'0.161.0':'0.163.0-alpha.5'));
}else if(args.join(' ')===(cli==='claude'?'auth status':'login status')){
  if(mode==='auth_error'){console.log(secret);process.exitCode=7;}
  else if(cli==='claude'){console.log(JSON.stringify({loggedIn:mode!=='signed_out',email:secret,token:secret}));process.exitCode=mode==='signed_out'?1:0;}
  else if(mode==='signed_out'){console.error('Not logged in');process.exitCode=1;}
  else console.log('Logged in using ChatGPT '+secret);
}else {console.log('UNEXPECTED_COMMAND '+secret);process.exitCode=99;}
`);
    const command=cli=>`{file:process.execPath,prefix:[fileURLToPath(new URL('../../fake-cli.mjs',import.meta.url)),${JSON.stringify(cli)}]}`;
    await writeFile(path.join(root,'.workflow/lib/native-codex.mjs'),`import {fileURLToPath} from 'node:url';
export const childEnvironment=()=>({...process.env});
export async function resolveCodexCommand(){if(process.env.DOCTOR_FORBID_CODEX)throw new Error(${JSON.stringify(SECRET)});return ${command('codex')};}
export const prepareNativeSessions=()=>{throw new Error('FORBIDDEN_SESSION_START')};
export const saveNativeSessions=()=>{throw new Error('FORBIDDEN_SESSION_WRITE')};
export const acquireStartupLock=()=>{throw new Error('FORBIDDEN_LOCK_WRITE')};
`);
    await writeFile(path.join(root,'.workflow/lib/native-claude.mjs'),`import {fileURLToPath} from 'node:url';
export const CLAUDE_INBOX_VERSION='2.1.296';
export const SUPPORTED_CLAUDE_INBOX_VERSIONS=['2.1.296','2.1.299'];
export async function resolveClaudeCommand(){if(process.env.DOCTOR_FORBID_CLAUDE)throw new Error(${JSON.stringify(SECRET)});return ${command('claude')};}
export const prepareClaudeLaunch=()=>{throw new Error('FORBIDDEN_SESSION_START')};
`);
  }
  const doctor=await import(pathToFileURL(path.join(root,'.workflow/lib/doctor.mjs')).href);
  return {root,config,module:doctor,cli:(args,environment={})=>spawnSync(process.execPath,[path.join(root,'workflow.mjs'),...args],{cwd:os.tmpdir(),encoding:'utf8',timeout:25000,maxBuffer:256*1024,env:{...process.env,...environment}})};
}

async function treeSnapshot(root){
  const files={};
  async function visit(directory){for(const item of await readdir(directory,{withFileTypes:true})){
    const file=path.join(directory,item.name);if(item.isDirectory())await visit(file);
    else{const info=await stat(file);files[path.relative(root,file)]={hash:createHash('sha256').update(await readFile(file)).digest('hex'),mtimeMs:info.mtimeMs};}
  }}
  await visit(root);return files;
}

function dependencies({versions={},auth={},failures={},resolvers={}}={}){
  const calls=[];
  return {calls,platform:'win32',nodeVersion:'22.14.0',checkTerminal:async()=>true,environment:{},resolveCommands:{codex:async()=>({file:process.execPath,prefix:['codex']}),claude:async()=>({file:process.execPath,prefix:['claude']}),...resolvers},runProcess(file,args,options){
    calls.push({file,args,options});const cli=args[0],command=args.slice(1).join(' ');
    if(failures[cli])return failures[cli];
    if(command==='--version')return {status:0,stdout:cli==='claude'?(versions.claude||'2.1.296')+' (Claude Code)':'codex-cli '+(versions.codex||'0.163.0-alpha.5'),stderr:SECRET};
    assert.equal(command,cli==='claude'?'auth status':'login status');
    const loggedIn=auth[cli]!==false;
    return {status:loggedIn?0:1,stdout:cli==='claude'?JSON.stringify({loggedIn,email:SECRET,accessToken:SECRET}):loggedIn?'Logged in using ChatGPT '+SECRET:'Not logged in',stderr:SECRET};
  }};
}

test('generated start selects a saved nondefault workflow without changing config or creating sessions',async t=>{
  const config=createDefaults();config.workflows[1].primaryAgent='B';config.workflows[1].agents.forEach(agent=>agent.cli='claude');
  const {root,cli}=await fixture(t,config,{fakeProviders:true});const before=await treeSnapshot(root);
  const result=cli(['start','--workflow','design-build','--dry-run']);assert.equal(result.status,0,result.stderr);
  const plan=JSON.parse(result.stdout);
  assert.equal(plan.workflowId,'design-build');assert.equal(plan.defaultWorkflowId,'build-review');assert.equal(plan.primaryAgent,'B');
  assert.deepEqual(plan.plans.map(item=>item.cli),['claude','claude']);
  // The launcher derives its root from import.meta.url, which Node resolves with fs.realpathSync
  // (macOS: /var -> /private/var), so compare against the same spelling of the fixture root.
  assert.ok(plan.plans.every(item=>item.startup.includes('/design-build/')&&item.cwd===realpathSync(root)));
  for(const item of plan.plans){
    assert.ok(item.args[0].includes('\nnode workflow.mjs context --agent '+item.agent+' --workflow design-build\n'));
    assert.match(item.args[0],/Do not create helper scripts, temporary reader files/);
    assert.doesNotMatch(item.args[0],/fs\.readFileSync|JSON-stringify/);
  }
  assert.deepEqual(await treeSnapshot(root),before);
});

test('startup model choices apply per agent with explicit reset and preserve saved files across four pairs',async t=>{
  for(const [a,b] of [['claude','claude'],['claude','codex'],['codex','claude'],['codex','codex']]){
    const config=createDefaults(),workflow=config.workflows[0];
    workflow.agents[0].cli=a;workflow.agents[1].cli=b;workflow.agents[0].model='saved-a';workflow.agents[1].model='saved-b';
    const {root,cli}=await fixture(t,config,{fakeProviders:true});const before=await treeSnapshot(root);
    const result=cli(['start','--model-a','override-a','--model-b','default','--no-model-prompt','--dry-run']);
    assert.equal(result.status,0,result.stderr);const plan=JSON.parse(result.stdout);
    assert.deepEqual(plan.plans.map(item=>[item.cli,item.model,item.modelSource]),[[a,'override-a','startup'],[b,null,'startup']]);
    const saved=cli(['start','--dry-run']);assert.equal(saved.status,0,saved.stderr);
    assert.deepEqual(JSON.parse(saved.stdout).plans.map(item=>[item.model,item.modelSource]),[['saved-a','web'],['saved-b','web']]);
    assert.deepEqual(await treeSnapshot(root),before);
  }
});

test('interactive selection supports keeping saved values, numbered options, custom identifiers and cancel',async t=>{
  const config=createDefaults(),workflow=config.workflows[0];workflow.agents[0].model='web-model';
  const {module}=await fixture(t,config);const before=structuredClone(workflow),messages=[],answers=['','999','--bad','custom/model:1'];
  const selected=await module.selectStartupModels({workflow,interactive:true,catalogs:{claude:['sonnet','opus'],codex:['example-model']},display:text=>messages.push(text),ask:async()=>answers.shift()});
  assert.deepEqual(selected,{models:{A:'web-model',B:'custom/model:1'},sources:{A:'web',B:'startup'}});
  assert.equal(messages.filter(text=>text.startsWith('목록의')).length,2);assert.deepEqual(workflow,before);
  const choices=['2','0'];
  const numbered=await module.selectStartupModels({workflow,interactive:true,catalogs:{claude:['sonnet','opus']},ask:async()=>choices.shift()});
  assert.deepEqual(numbered.models,{A:'opus',B:null});
  let calls=0;
  const explicit=await module.selectStartupModels({workflow,overrides:{A:null},interactive:true,ask:async()=>{calls++;return '';}});
  assert.equal(calls,1);assert.equal(explicit.models.A,null);
  await assert.rejects(module.selectStartupModels({workflow,interactive:true,ask:async()=>undefined}),/cancelled/);
  workflow.agents[1].enabled=false;
  await assert.rejects(module.selectStartupModels({workflow,overrides:{B:'unused'}}),/disabled/);
});

test('model options reject invalid input before any session or file mutation',async t=>{
  const {root,cli}=await fixture(t,createDefaults(),{fakeProviders:true});const before=await treeSnapshot(root);
  for(const args of [
    ['start','--model-a'],['start','--model-a','--dry-run'],['start','--model-a','bad;command'],
    ['start','--model-b','a'.repeat(161)],['start','--model-a','x','--model-a','y'],
    ['doctor','--model-a','x'],['context','--agent','A','--model-b','x'],['doctor','--no-model-prompt']
  ]){const result=cli(args);assert.equal(result.status,2,JSON.stringify(args));assert.equal(result.stdout,'');}
  assert.deepEqual(await treeSnapshot(root),before);
});

test('official model catalog is bounded, read-only, filtered and never returns raw CLI diagnostics',async t=>{
  const {module,root}=await fixture(t);const command={file:process.execPath,prefix:['official-entry.mjs']};
  const calls=[];
  const catalog=module.readStartupModelCatalog({root,command,runProcess(file,args,options){
    calls.push({file,args,options});return {status:0,stdout:JSON.stringify({models:[{slug:'available-model',visibility:'list'},{slug:'hidden-model',visibility:'hide'},{slug:'bad;model',visibility:'list'},{slug:'available-model',visibility:'list'}]}),stderr:SECRET};
  }});
  assert.deepEqual(catalog,{models:['available-model'],available:true});
  assert.deepEqual(calls[0].args,['official-entry.mjs','debug','models']);
  assert.equal(calls[0].options.timeout,15000);assert.equal(calls[0].options.shell,false);assert.equal(calls[0].options.windowsHide,true);
  assert.deepEqual(calls[0].options.stdio,['ignore','pipe','pipe']);
  for(const result of [{status:1,stderr:SECRET},{status:0,stdout:SECRET},{status:0,stdout:'{}'},{status:0,error:new Error(SECRET)}]){
    assert.deepEqual(module.readStartupModelCatalog({root,command,runProcess:()=>result}),{models:[],available:false});
  }
  assert.deepEqual(module.readStartupModelCatalog({root,command,runProcess:()=>{throw new Error(SECRET);}}),{models:[],available:false});
});

test('start and doctor reject unsupported, duplicate, missing and misplaced options before executing commands',async t=>{
  const {root,cli}=await fixture(t,createDefaults(),{fakeProviders:true});const before=await treeSnapshot(root);
  for(const args of [
    ['start','--workflow'],['doctor','--workflow','--json'],['start','--workflow','../outside','--dry-run'],
    ['start','--workflow','build-review','--workflow','design-build'],['doctor','--json','--json'],
    ['start','--dry-run','--dry-run'],['start','--json'],['doctor','--dry-run'],['start','bogus'],
    ['start','--workflow','--help'],['doctor','--json','--help'],['doctor','--workflow=design-build'],['unknown']
  ]){const result=cli(args);assert.equal(result.status,2,JSON.stringify(args)+' '+result.stderr);assert.equal(result.stdout,'');assert.doesNotMatch(result.stderr,/FORBIDDEN|fixture-secret/);}
  assert.deepEqual(await treeSnapshot(root),before);
});

test('doctor generated CLI executes only status/version for selected providers and suppresses raw account output',async t=>{
  const config=createDefaults();config.workflows[1].agents.forEach(agent=>agent.cli='claude');
  const {root,cli}=await fixture(t,config,{fakeProviders:true});const before=await treeSnapshot(root);
  const result=cli(['doctor','--workflow','design-build','--json'],{DOCTOR_FORBID_CODEX:'1'});
  assert.equal(result.error,undefined);const report=JSON.parse(result.stdout);
  assert.equal(result.status,report.checks.some(item=>item.status==='fail')?1:0);
  assert.equal(report.workflowId,'design-build');assert.equal(report.defaultWorkflowId,'build-review');
  assert.equal(report.checks.filter(item=>item.id==='claude.auth').length,1);assert.equal(report.checks.find(item=>item.id==='claude.auth').loggedIn,true);
  assert.equal(report.checks.find(item=>item.id==='claude.version').version,'2.1.296');
  assert.equal(report.checks.some(item=>item.id.startsWith('codex.')),false);
  assert.equal(report.modelExecutionTested,false);assert.equal(report.nativeSessionTested,false);
  assert.deepEqual(report.reporting,{selected:false,connectionRequiredByDefault:false,connectionTested:false});
  assert.match(report.checks.find(item=>item.id==='reporting').message,/not required/);
  assert.doesNotMatch(result.stdout+result.stderr,/fixture-secret|UNEXPECTED_COMMAND|FORBIDDEN/);
  assert.deepEqual(await treeSnapshot(root),before);
});

test('doctor exact required commands are bounded, shell-free and do not receive interactive stdin',async t=>{
  const {root,module}=await fixture(t);const mock=dependencies();
  const report=await module.runDoctor({root,...mock});assert.equal(report.ok,true);assert.equal(report.exitCode,0);
  assert.deepEqual(mock.calls.map(call=>call.args),[['claude','--version'],['claude','auth','status'],['codex','--version'],['codex','login','status']]);
  for(const call of mock.calls){assert.equal(call.options.timeout,10000);assert.equal(call.options.maxBuffer,65536);assert.equal(call.options.shell,false);assert.equal(call.options.windowsHide,true);assert.deepEqual(call.options.stdio,['ignore','pipe','pipe']);assert.equal(call.options.cwd,root);}
  assert.doesNotMatch(JSON.stringify(report),/fixture-secret/);
});

test('doctor rejects missing login and unknown command failures without printing subprocess diagnostics',async t=>{
  const {cli}=await fixture(t,createDefaults(),{fakeProviders:true});
  for(const mode of ['signed_out','auth_error']){
    const result=cli(['doctor','--json'],{DOCTOR_FIXTURE_CASE:mode});assert.equal(result.status,1);
    const report=JSON.parse(result.stdout);
    for(const provider of ['codex','claude']){const check=report.checks.find(item=>item.id===provider+'.auth');assert.equal(check.loggedIn,mode==='signed_out'?false:null);assert.equal(check.status,'fail');}
    assert.doesNotMatch(result.stdout+result.stderr,/fixture-secret/);
  }
});

test('doctor unsupported or malformed version fails closed before authentication',async t=>{
  const {root,module,cli}=await fixture(t,createDefaults(),{fakeProviders:true});
  for(const mode of ['old','malformed_version','overflow']){
    const result=cli(['doctor','--json'],{DOCTOR_FIXTURE_CASE:mode});assert.equal(result.status,1,result.stderr);
    const report=JSON.parse(result.stdout);
    assert.equal(report.checks.filter(check=>check.code==='AUTH_NOT_CHECKED').length,2);
    assert.doesNotMatch(result.stdout+result.stderr,/fixture-secret/);
  }
  const mock=dependencies({versions:{claude:'2.1.295',codex:'0.161.0'}});
  const report=await module.runDoctor({root,...mock});assert.equal(report.ok,false);
  assert.deepEqual(mock.calls.map(call=>call.args),[['claude','--version'],['codex','--version']]);
});

test('doctor marks nonbaseline Codex version unverified and macOS window-close monitoring unimplemented',async t=>{
  const {root,module}=await fixture(t);
  const report=await module.runDoctor({root,...dependencies({versions:{codex:'0.162.1'}}),platform:'darwin'});
  assert.equal(report.ok,true);assert.equal(report.modelExecutionTested,false);
  assert.equal(report.checks.find(check=>check.id==='codex.version').status,'warning');
  assert.equal(report.checks.find(check=>check.id==='codex.version').code,'CODEX_VERSION_UNVERIFIED');
  assert.match(report.checks.find(check=>check.id==='os.live_test').message,/window-close monitoring is not implemented/);
});

test('doctor accepts the exact tested Codex app build and preserves the previous acceptance baseline',async t=>{
  const {root,module}=await fixture(t);const before=await treeSnapshot(root);
  for(const [version,code] of [['0.162.0-alpha.17.2','CODEX_VERIFIED_APP_BUILD'],['0.163.0-alpha.5','CODEX_VERIFIED_BASELINE']]){
    const mock=dependencies({versions:{codex:version}}),report=await module.runDoctor({root,...mock});
    const check=report.checks.find(item=>item.id==='codex.version');
    assert.equal(report.ok,true);assert.equal(report.exitCode,0);assert.equal(check.status,'pass');assert.equal(check.code,code);
    assert.equal(check.verifiedVersion,'0.163.0-alpha.5');assert.equal(check.testedAppVersion,'0.162.0-alpha.17.2');assert.equal(check.required,'>=0.162.1 or 0.162.0-alpha.17.2');
    assert.equal(report.checks.some(item=>item.code==='CODEX_VERSION_NOT_LIVE_TESTED'),false);
    assert.deepEqual(mock.calls.map(call=>call.args),[['claude','--version'],['claude','auth','status'],['codex','--version'],['codex','login','status']]);
    assert.equal(report.modelExecutionTested,false);assert.equal(report.nativeSessionTested,false);
    if(version==='0.162.0-alpha.17.2'){
      const scope=report.checks.find(item=>item.id==='codex.live_test').message;
      assert.match(scope,/mixed-provider automatic handoff, question\/answer resume and bounded result notices/);
      assert.match(scope,/does not run those checks or establish complete workflow acceptance/);
    }
  }
  assert.deepEqual(await treeSnapshot(root),before);
});

test('doctor exact app-build exception does not admit neighboring or other older Codex versions',async t=>{
  const {root,module}=await fixture(t);
  for(const version of ['0.161.0','0.162.0','0.162.0-alpha.17.1','0.162.0-alpha.17.3','0.162.0-alpha.17.2-extra','0.162.1-alpha.1']){
    const mock=dependencies({versions:{codex:version}}),report=await module.runDoctor({root,...mock});
    assert.equal(report.ok,false,version);assert.equal(report.checks.find(item=>item.id==='codex.version').code,'CLI_VERSION_UNSUPPORTED',version);
    assert.equal(report.checks.find(item=>item.id==='codex.auth').code,'AUTH_NOT_CHECKED',version);
    assert.ok(!mock.calls.some(call=>call.args.join(' ')==='codex login status'),version);
  }
});

test('doctor bounded timeout and maxBuffer errors are failures and cannot leak child errors',async t=>{
  const {root,module}=await fixture(t);
  for(const code of ['ETIMEDOUT','ENOBUFS','EACCES']){
    const mock=dependencies({failures:{claude:{status:null,error:Object.assign(new Error(SECRET),{code}),stdout:SECRET,stderr:SECRET}}});
    const report=await module.runDoctor({root,...mock});assert.equal(report.ok,false);
    assert.equal(report.checks.find(check=>check.id==='claude.version').version,null);
    assert.doesNotMatch(JSON.stringify(report),/fixture-secret/);
  }
});

test('doctor terminates a real nonresponsive status child at the bounded deadline',async t=>{
  const config=createDefaults();config.workflows[0].agents.forEach(agent=>agent.cli='claude');
  const {root,module}=await fixture(t,config,{fakeProviders:true});const before=await treeSnapshot(root),started=Date.now();
  const report=await module.runDoctor({root,checkTerminal:async()=>true,environment:{...process.env,DOCTOR_FIXTURE_CASE:'timeout'}});
  assert.ok(Date.now()-started<18000,'the one selected CLI must not keep doctor alive indefinitely');
  assert.equal(report.exitCode,1);assert.equal(report.checks.find(check=>check.id==='claude.version').version,null);
  assert.equal(report.checks.find(check=>check.id==='claude.auth').code,'AUTH_NOT_CHECKED');
  assert.doesNotMatch(JSON.stringify(report),/fixture-secret/);assert.deepEqual(await treeSnapshot(root),before);
});

test('doctor unavailable CLI, terminal, unsupported platform and old Node produce explicit failures',async t=>{
  const {root,module}=await fixture(t);
  const mock=dependencies({resolvers:{claude:async()=>{throw new Error(SECRET);}}});
  const report=await module.runDoctor({root,...mock,platform:'linux',nodeVersion:'18.20.0',checkTerminal:async()=>false});
  for(const id of ['node','os','terminal','claude.command'])assert.equal(report.checks.find(check=>check.id===id).status,'fail');
  assert.equal(report.exitCode,1);assert.doesNotMatch(JSON.stringify(report),/fixture-secret/);
});

test('doctor detects configuration and document errors without exposing project text or executing CLI',async t=>{
  const {root,module,cli,config}=await fixture(t,createDefaults(),{fakeProviders:true});
  const unknown=cli(['doctor','--workflow','not-saved','--json']);assert.equal(unknown.status,1);assert.equal(JSON.parse(unknown.stdout).checks.find(check=>check.id==='configuration').code,'WORKFLOW_MISSING');
  config.workflows[0].name=SECRET;config.workflows[0].agents[0].cli='unsupported-'+SECRET;
  await writeFile(path.join(root,'.workflow/project.json'),JSON.stringify(config));
  const mock=dependencies();const invalid=await module.runDoctor({root,...mock});assert.equal(invalid.ok,false);assert.equal(mock.calls.length,0);assert.doesNotMatch(JSON.stringify(invalid),/fixture-secret/);
  config.workflows[0].agents[0].cli='claude';await writeFile(path.join(root,'.workflow/project.json'),JSON.stringify(config));
  await rm(path.join(root,'.workflow/workflows/build-review/START-A.md'));
  const missing=await module.runDoctor({root,...dependencies()});assert.equal(missing.ok,false);assert.equal(missing.checks.find(check=>check.id==='documents').code,'DOCUMENTS_MISSING');
});

test('doctor uses builder stage validation, rejects malformed booleans and explains unsupported project edit mode',async t=>{
  const {root,module,config}=await fixture(t);
  for(const mutate of [value=>value.workflows[0].agents[0].enabled='true',value=>value.workflows[0].handoff.stages[0].done='missing-target']){
    const changed=structuredClone(config);mutate(changed);await writeFile(path.join(root,'.workflow/project.json'),JSON.stringify(changed));
    const report=await module.runDoctor({root,...dependencies()});assert.equal(report.checks.find(check=>check.id==='configuration').status,'fail');
  }
  config.workflows[0].agents[0].editMode='project';await writeFile(path.join(root,'.workflow/project.json'),JSON.stringify(config));
  const report=await module.runDoctor({root,...dependencies()});assert.equal(report.ok,false);assert.equal(report.checks.find(check=>check.id==='workflow.permissions').code,'EDIT_MODE_UNSUPPORTED');
});

test('schema 1 startup preserves raw configuration and continues without executable handoff stages',async t=>{
  const {root,module,cli,config}=await fixture(t);
  config.schemaVersion=1;for(const workflow of config.workflows)delete workflow.handoff;
  await writeFile(path.join(root,'.workflow/project.json'),JSON.stringify(config));const before=await treeSnapshot(root);
  const selected=await module.loadPreparationConfiguration({root,workflowId:'design-build'});assert.deepEqual(selected.config,config);assert.equal(selected.workflow.handoff,undefined);
  const result=cli(['start','--workflow','design-build','--dry-run']);assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).workflowId,'design-build');
  const report=await module.runDoctor({root,...dependencies()});assert.equal(report.ok,true);assert.equal(report.checks.find(check=>check.id==='workflow.handoff').code,'HANDOFF_DISABLED');
  assert.deepEqual(await treeSnapshot(root),before);
});

test('simple start doctor shows any CLI version as reference and checks authentication once per CLI',async t=>{
  const {root,module}=await fixture(t,simpleConfig());const before=await treeSnapshot(root);
  for(const versions of [{claude:'2.1.300',codex:'0.170.0'},{claude:'2.1.295',codex:'0.161.0'}]){
    const mock=dependencies({versions}),report=await module.runDoctor({root,...mock});
    assert.equal(report.ok,true);assert.equal(report.exitCode,0);assert.equal(report.startMode,'simple');
    for(const cli of ['claude','codex']){
      const version=report.checks.find(item=>item.id===cli+'.version');
      assert.deepEqual([version.status,version.code,version.version],['info','CLI_VERSION_DETECTED',versions[cli]]);
      assert.equal(report.checks.find(item=>item.id===cli+'.auth').status,'pass');
    }
    assert.deepEqual(mock.calls.map(call=>call.args),[['claude','--version'],['claude','auth','status'],['codex','--version'],['codex','login','status']]);
    assert.equal(report.checks.some(item=>/UNSUPPORTED|PROTOCOL|VERIFIED|NOT_CHECKED/.test(item.code)||/\.(live_test|saved_sessions)$/.test(item.id)),false);
    assert.equal(report.checks.find(item=>item.id==='workflow.handoff').code,'HANDOFF_DISABLED');
    const text=module.formatDoctorReport(report);assert.match(text,/Start: simple/);assert.match(text,/Version: /);assert.match(text,/do not prove model access/);
    assert.doesNotMatch(JSON.stringify(report)+text,/fixture-secret|2\.1\.29[69]/);
  }
  assert.deepEqual(await treeSnapshot(root),before);
});

test('simple start doctor names a Windows npm launcher found without its executable',async t=>{
  const {root,module}=await fixture(t,simpleConfig());
  const lone=Object.assign(new Error(SECRET),{code:'SIMPLE_START_CLI_NOT_FOUND',wrappers:['C:\\Users\\me\\AppData\\Roaming\\npm']});
  const report=await module.runDoctor({root,...dependencies({resolvers:{claude:async()=>{throw lone;},codex:async()=>{throw new Error(SECRET);}}})});
  const claude=report.checks.find(item=>item.id==='claude.command'),codex=report.checks.find(item=>item.id==='codex.command');
  assert.equal(claude.status,'fail');assert.equal(claude.message,'Found only claude.cmd on PATH (C:\\Users\\me\\AppData\\Roaming\\npm) and could not locate the official executable it starts. Reinstall it with its official installer or npm; doctor does not install or log in.');
  assert.match(codex.message,/^Official codex executable was not resolved on PATH\./);assert.doesNotMatch(JSON.stringify(report),/fixture-secret/);
});

test('simple start doctor warns on an unreadable version or login status and fails a missing login',async t=>{
  const {root,module}=await fixture(t,simpleConfig());
  const malformed=dependencies({versions:{claude:'not-a-version'}}),unreadable=await module.runDoctor({root,...malformed});
  assert.deepEqual(['status','code','version'].map(key=>unreadable.checks.find(item=>item.id==='claude.version')[key]),['warning','CLI_VERSION_UNKNOWN',null]);
  assert.equal(unreadable.checks.find(item=>item.id==='claude.auth').status,'pass','authentication is still checked');
  assert.equal(malformed.calls.length,4);assert.equal(unreadable.ok,true);
  const signedOut=await module.runDoctor({root,...dependencies({auth:{codex:false}})});
  assert.deepEqual(['status','code','loggedIn'].map(key=>signedOut.checks.find(item=>item.id==='codex.auth')[key]),['fail','AUTH_MISSING',false]);
  assert.equal(signedOut.ok,false);assert.equal(signedOut.exitCode,1);
  const failing=dependencies({failures:{claude:{status:null,error:Object.assign(new Error(SECRET),{code:'ETIMEDOUT'}),stdout:SECRET,stderr:SECRET}}});
  const unknown=await module.runDoctor({root,...failing});
  assert.deepEqual(['status','code','loggedIn'].map(key=>unknown.checks.find(item=>item.id==='claude.auth')[key]),['warning','AUTH_UNKNOWN',null]);
  assert.equal(unknown.checks.find(item=>item.id==='claude.version').status,'warning');
  assert.deepEqual(failing.calls.map(call=>call.args),[['claude','--version'],['claude','auth','status'],['codex','--version'],['codex','login','status']]);
  assert.equal(unknown.ok,true);assert.doesNotMatch(JSON.stringify(unknown),/fixture-secret/);
  const federated=dependencies(),manual=await module.runDoctor({root,...federated,environment:{OPENAI_IDENTITY_TOKEN_FILE:SECRET}});
  assert.deepEqual(['status','code'].map(key=>manual.checks.find(item=>item.id==='codex.auth')[key]),['warning','AUTH_MANUAL_CHECK_REQUIRED']);
  assert.ok(federated.calls.every(call=>call.args.join(' ')!=='codex login status'));assert.doesNotMatch(JSON.stringify(manual),/fixture-secret/);
});

test('simple start doctor skips native-only checks and treats a saved project edit mode as unused',async t=>{
  const {root,module}=await fixture(t,simpleConfig(config=>{config.workflows[0].agents[0].editMode='project';}));
  await mkdir(path.join(root,'.workflow/runtime'),{recursive:true});
  await writeFile(path.join(root,'.workflow/runtime/sessions.json'),JSON.stringify({schemaVersion:1,root,workflowId:'other',configHash:'a'.repeat(64),token:SECRET}));
  const before=await treeSnapshot(root);
  const report=await module.runDoctor({root,...dependencies({versions:{codex:'0.162.1'}})});
  assert.equal(report.ok,true);
  assert.deepEqual(['status','code'].map(key=>report.checks.find(item=>item.id==='workflow.permissions')[key]),['info','EDIT_MODE_NOT_USED']);
  assert.equal(report.checks.some(item=>item.id.endsWith('.saved_sessions')||item.id.endsWith('.live_test')),false);
  assert.equal(report.checks.find(item=>item.id==='codex.version').status,'info');
  const mac=await module.runDoctor({root,...dependencies(),platform:'darwin'});
  assert.deepEqual(['status','code'].map(key=>mac.checks.find(item=>item.id==='os.live_test')[key]),['warning','MACOS_START_UNVERIFIED']);
  assert.doesNotMatch(mac.checks.find(item=>item.id==='os.live_test').message,/window-close|handoff/);
  const linux=await module.runDoctor({root,...dependencies(),platform:'linux'});
  assert.equal(linux.checks.find(item=>item.id==='os').status,'fail');assert.equal(linux.ok,false);
  assert.doesNotMatch(JSON.stringify([report,mac,linux]),/fixture-secret/);
  assert.deepEqual(await treeSnapshot(root),before);
  // Automatic handoff on keeps the native start checks for the same settings.
  const native=createDefaults();native.workflows[0].agents[0].editMode='project';
  const nativeFixture=await fixture(t,native);
  await mkdir(path.join(nativeFixture.root,'.workflow/runtime'),{recursive:true});
  await writeFile(path.join(nativeFixture.root,'.workflow/runtime/sessions.json'),JSON.stringify({schemaVersion:1,root:nativeFixture.root,workflowId:'other',configHash:'a'.repeat(64)}));
  const nativeReport=await nativeFixture.module.runDoctor({root:nativeFixture.root,...dependencies(),platform:'darwin'});
  assert.equal(nativeReport.startMode,'native');assert.equal(nativeReport.checks.find(item=>item.id==='workflow.permissions').code,'EDIT_MODE_UNSUPPORTED');
  assert.equal(nativeReport.checks.find(item=>item.id==='codex.saved_sessions').code,'SAVED_BINDING_MISMATCH');
  assert.equal(nativeReport.checks.find(item=>item.id==='os.live_test').code,'MACOS_WINDOW_GUARD_UNIMPLEMENTED');
});

test('generated simple start doctor resolves CLIs like start and reports an older official CLI version without failing it',{skip:process.platform==='win32'&&'POSIX PATH wrapper'},async t=>{
  const {root,cli}=await fixture(t,simpleConfig(),{fakeProviders:true});
  // Simple mode resolves Claude with the start helper's resolver (PATH), not the native module's (forbidden here).
  const bin=path.join(root,'..',path.basename(root)+'-bin');await mkdir(bin);t.after(()=>rm(bin,{recursive:true,force:true}));
  await writeFile(path.join(bin,'claude'),'#!/bin/sh\nexec "'+process.execPath+'" "'+path.join(root,'fake-cli.mjs')+'" claude "$@"\n',{mode:0o755});
  const before=await treeSnapshot(root);
  const result=cli(['doctor','--json'],{DOCTOR_FIXTURE_CASE:'old',DOCTOR_FORBID_CLAUDE:'1',PATH:bin+path.delimiter+process.env.PATH});
  const report=JSON.parse(result.stdout);assert.equal(report.startMode,'simple');
  assert.deepEqual(report.checks.filter(item=>/\.(version|auth)$/.test(item.id)).map(item=>[item.id,item.status,item.version??item.loggedIn]),[['claude.version','info','2.1.295'],['claude.auth','pass',true],['codex.version','info','0.161.0'],['codex.auth','pass',true]]);
  assert.equal(result.status,report.checks.some(item=>item.status==='fail')?1:0);
  assert.doesNotMatch(result.stdout+result.stderr,/fixture-secret|UNEXPECTED_COMMAND|FORBIDDEN/);
  assert.deepEqual(await treeSnapshot(root),before);
});

test('saved binding mismatch is read-only, sanitized and reflected in selected startup plan',async t=>{
  const {root,module,cli,config}=await fixture(t);
  await mkdir(path.join(root,'.workflow/runtime'),{recursive:true});
  await writeFile(path.join(root,'.workflow/runtime/sessions.json'),JSON.stringify({schemaVersion:1,root,workflowId:'build-review',configHash:createHash('sha256').update(JSON.stringify(config)).digest('hex'),token:SECRET}));
  const before=await treeSnapshot(root);
  const matching=await module.runDoctor({root,...dependencies()});assert.equal(matching.checks.find(check=>check.id==='codex.saved_sessions').code,'SAVED_BINDING_MATCH');
  const other=await module.runDoctor({root,workflowId:'design-build',...dependencies()});assert.equal(other.checks.find(check=>check.id==='codex.saved_sessions').code,'SAVED_BINDING_MISMATCH');
  const plan=JSON.parse(cli(['start','--workflow','design-build','--dry-run']).stdout);assert.equal(plan.bindingChecks.find(check=>check.id==='codex.saved_sessions').code,'SAVED_BINDING_MISMATCH');
  assert.doesNotMatch(JSON.stringify(other)+JSON.stringify(plan),/fixture-secret/);assert.deepEqual(await treeSnapshot(root),before);
});

async function startupBinding(root,cli,{agent='A',terminalPid=null,cliPid=303,state=true}={}){
  const runtime=path.join(root,'.workflow/runtime'),threadId=agent==='A'?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222';
  const directory=path.join(runtime,'claude',agent,threadId),descriptorPath=path.join(directory,'descriptor.json');
  const metadata={schemaVersion:1,root,workflowId:'old-workflow',configHash:'a'.repeat(64),agents:[{agent,cli,threadId,terminalPid,...(cli==='claude'?{descriptorPath}:{})}]};
  const metadataPath=path.join(runtime,cli==='codex'?'sessions.json':'claude-sessions.json');
  await mkdir(runtime,{recursive:true});await writeFile(metadataPath,JSON.stringify(metadata));
  const descriptor={schemaVersion:1,root,directory,agent,sessionId:threadId,workflowId:metadata.workflowId,configHash:metadata.configHash};
  const statePath=path.join(directory,'state.json'),sessionState={schemaVersion:1,sessionId:threadId,phase:'idle',cliPid};
  if(cli==='claude'){
    await mkdir(directory,{recursive:true});await writeFile(descriptorPath,JSON.stringify(descriptor));
    if(state)await writeFile(statePath,JSON.stringify(sessionState));
  }
  return {metadata,metadataPath,descriptor,descriptorPath,directory,statePath,sessionState};
}

test('startup guard allows missing or stopped bindings without modifying records',async t=>{
  const {root,module}=await fixture(t);const empty=await treeSnapshot(root);
  await module.assertNoActiveStartupBindings({root,isProcessAlive:()=>assert.fail('Missing bindings must not inspect processes')});
  assert.deepEqual(await treeSnapshot(root),empty);
  await startupBinding(root,'codex',{terminalPid:101});
  const claude=await startupBinding(root,'claude',{agent:'B',terminalPid:202,cliPid:303});
  const before=await treeSnapshot(root),calls=[];
  await module.assertNoActiveStartupBindings({root,isProcessAlive:pid=>{calls.push(pid);return false;}});
  assert.deepEqual(calls,[101,202,303]);assert.deepEqual(await treeSnapshot(root),before);
  await rm(claude.statePath);const unregistered=await treeSnapshot(root);
  await module.assertNoActiveStartupBindings({root,isProcessAlive:()=>false});
  assert.deepEqual(await treeSnapshot(root),unregistered);
});

test('startup guard blocks a live window from either old provider after the selected pair changes',async t=>{
  for(const oldCli of ['codex','claude']){
    const config=createDefaults();config.workflows[0].agents.forEach(agent=>agent.cli=oldCli==='codex'?'claude':'codex');
    const {root,module}=await fixture(t,config);await startupBinding(root,oldCli,{agent:'B',terminalPid:707});
    const before=await treeSnapshot(root),calls=[];
    await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:pid=>{calls.push(pid);return true;}}),error=>error.code==='STARTUP_BINDING_ACTIVE'&&error.message.includes(oldCli)&&error.message.includes('agent B'));
    assert.deepEqual(calls,[707]);assert.deepEqual(await treeSnapshot(root),before);
  }
});

test('startup guard checks Claude own CLI PID without a live terminal receipt, even after a closed hook',async t=>{
  const {root,module}=await fixture(t);const binding=await startupBinding(root,'claude',{cliPid:808});
  for(const terminalPid of [null,707]){
    binding.metadata.agents[0].terminalPid=terminalPid;
    await writeFile(binding.metadataPath,JSON.stringify(binding.metadata));
    await writeFile(binding.statePath,JSON.stringify({...binding.sessionState,phase:'closed'}));
    const before=await treeSnapshot(root),calls=[];
    await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:pid=>{calls.push(pid);return pid===808;}}),error=>error.code==='STARTUP_BINDING_ACTIVE');
    assert.deepEqual(calls,terminalPid===null?[808]:[707,808]);assert.deepEqual(await treeSnapshot(root),before);
  }
});

test('startup guard preserves any existing run lock and requires request cleanup before process checks',async t=>{
  const {root,module}=await fixture(t);await startupBinding(root,'codex',{terminalPid:909});
  const lock=path.join(root,'.workflow/run.lock');
  for(const contents of [SECRET,JSON.stringify({pid:909,cleanupRequired:true})]){
    await writeFile(lock,contents);const before=await treeSnapshot(root);
    await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:()=>assert.fail('A lock blocks before PID inspection')}),error=>error.code==='STARTUP_RUN_LOCKED'&&/finish or clean up/.test(error.message)&&!error.message.includes(SECRET));
    assert.deepEqual(await treeSnapshot(root),before);
  }
});

test('startup guard fails closed on malformed metadata, ownership, missing descriptor and PID probes',async t=>{
  const {root,module}=await fixture(t);const binding=await startupBinding(root,'claude');
  const cases=[
    [binding.metadataPath,SECRET],
    [binding.metadataPath,JSON.stringify({...binding.metadata,root:path.dirname(root)})],
    [binding.metadataPath,JSON.stringify({...binding.metadata,agents:{}})],
    [binding.metadataPath,JSON.stringify({...binding.metadata,agents:[binding.metadata.agents[0],binding.metadata.agents[0]]})],
    [binding.metadataPath,JSON.stringify({...binding.metadata,agents:[{...binding.metadata.agents[0],terminalPid:'123'}]})],
    [binding.metadataPath,JSON.stringify({...binding.metadata,agents:[{...binding.metadata.agents[0],descriptorPath:path.join(path.dirname(root),SECRET)}]})],
    [binding.descriptorPath,JSON.stringify({...binding.descriptor,directory:path.dirname(root)})],
    [binding.descriptorPath,JSON.stringify({...binding.descriptor,agent:'B'})],
    [binding.statePath,JSON.stringify({...binding.sessionState,sessionId:'other-session'})],
    [binding.statePath,JSON.stringify({...binding.sessionState,cliPid:null})],
    [binding.statePath,JSON.stringify({...binding.sessionState,cliPid:1.5})],
    [binding.statePath,SECRET]
  ];
  for(const [file,contents] of cases){
    await writeFile(binding.metadataPath,JSON.stringify(binding.metadata));await writeFile(binding.descriptorPath,JSON.stringify(binding.descriptor));await writeFile(binding.statePath,JSON.stringify(binding.sessionState));
    await writeFile(file,contents);const before=await treeSnapshot(root);
    await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:()=>false}),error=>error.code==='STARTUP_BINDING_INVALID'&&!error.message.includes(SECRET));
    assert.deepEqual(await treeSnapshot(root),before);
  }
  await writeFile(binding.statePath,JSON.stringify(binding.sessionState));await rm(binding.descriptorPath);
  await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:()=>false}),error=>error.code==='STARTUP_BINDING_INVALID');
  await writeFile(binding.descriptorPath,JSON.stringify(binding.descriptor));
  binding.metadata.agents[0].terminalPid=123;await writeFile(binding.metadataPath,JSON.stringify(binding.metadata));
  for(const probe of [()=>undefined,()=>{throw new Error(SECRET);}])await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:probe}),error=>error.code==='STARTUP_BINDING_INVALID'&&!error.message.includes(SECRET));
});

test('startup guard rejects a Claude descriptor directory redirected outside the project',async t=>{
  const {root,module}=await fixture(t);const binding=await startupBinding(root,'claude');
  const outside=await mkdtemp(path.join(os.tmpdir(),'workflow-startup-outside-'));
  t.after(()=>rm(outside,{recursive:true,force:true}));
  await writeFile(path.join(outside,'descriptor.json'),JSON.stringify(binding.descriptor));
  await writeFile(path.join(outside,'state.json'),JSON.stringify({...binding.sessionState,cliPid:123}));
  const before=await treeSnapshot(outside);await rm(binding.directory,{recursive:true});
  try{await symlink(outside,binding.directory,process.platform==='win32'?'junction':'dir');}
  catch(error){if(['EPERM','EACCES'].includes(error.code)){t.skip('Directory-link creation is unavailable without elevation; no escalation requested.');return;}throw error;}
  await assert.rejects(module.assertNoActiveStartupBindings({root,isProcessAlive:()=>assert.fail('Escaped records must not be trusted')}),error=>error.code==='STARTUP_BINDING_INVALID');
  assert.deepEqual(await treeSnapshot(outside),before);
});

test('optional reporting is described but never connected by doctor, including all-Claude configurations',async t=>{
  const config=createDefaults();config.workflows[0].agents.forEach(agent=>agent.cli='claude');
  config.reporting={enabled:true,projectId:'b8b49941-1b17-4cbb-a86b-70a85eecfc5d',siteUrl:'https://records.example',transport:'https',apiUrl:'https://records.example/api'};
  const {root,module}=await fixture(t,config);const before=await treeSnapshot(root);const mock=dependencies({resolvers:{codex:async()=>{throw new Error('Codex must not be resolved');}}});
  const report=await module.runDoctor({root,...mock});assert.equal(report.ok,true);
  assert.deepEqual(report.reporting,{selected:true,connectionRequiredByDefault:false,connectionTested:false,transport:'https'});
  assert.ok(mock.calls.every(call=>call.args[0]==='claude'));assert.deepEqual(await treeSnapshot(root),before);
});

test('federated auth status is skipped instead of exchanging a possibly single-use assertion',async t=>{
  const {root,module}=await fixture(t);const mock=dependencies();
  const report=await module.runDoctor({root,...mock,environment:{OPENAI_FEDERATION_RULE_ID:SECRET}});
  assert.equal(report.ok,false);assert.equal(report.checks.find(check=>check.id==='codex.auth').code,'AUTH_MANUAL_CHECK_REQUIRED');
  assert.ok(mock.calls.every(call=>call.args.join(' ')!=='codex login status'));assert.doesNotMatch(JSON.stringify(report),/fixture-secret/);
});

test('human diagnostics and package instructions distinguish preparation from model success',async t=>{
  const {module,root}=await fixture(t);const report=await module.runDoctor({root,...dependencies()});
  const text=module.formatDoctorReport(report);assert.match(text,/^Workflow doctor: preparation checks passed$/m);assert.match(text,/do not prove model access/);
  assert.match(text,/Exit status: 0 \(0 no failed check, warnings may remain; 1 a check failed, including a required check that could not be confirmed; 2 invalid options\)/);
  const readme=await readFile(path.join(root,'README-workflow.md'),'utf8');assert.match(readme,/node workflow\.mjs doctor --workflow/);assert.match(readme,/defaultWorkflowId를 바꾸지 않습니다/);assert.match(readme,/실제 AI 작업/);
  assert.match(readme,/종료 코드 0은 실패 항목 없음\(경고가 남을 수 있음\), 1은 실패 항목 있음/);assert.doesNotMatch(readme,/1은 실패 또는 미확인/);
});

test('doctor summary says when it passed with warnings, matching the exit status legend and the stage-1 guide',async t=>{
  const {module,root}=await fixture(t,simpleConfig());
  const failing=dependencies({failures:{codex:{status:null,error:Object.assign(new Error(SECRET),{code:'ETIMEDOUT'})}}});
  const report=await module.runDoctor({root,...failing});
  assert.equal(report.ok,true);assert.equal(report.exitCode,0);
  assert.deepEqual(report.checks.filter(item=>item.status==='warning').map(item=>item.id),['codex.version','codex.auth']);
  const text=module.formatDoctorReport(report);
  assert.match(text,/^Workflow doctor: preparation checks passed with 2 warning\(s\) \/ 준비 확인 통과, 경고 2개: WARNING 항목을 확인하세요$/m);
  assert.match(text,/\[WARNING\] codex\.auth: /);assert.match(text,/Exit status: 0 \(0 no failed check, warnings may remain;/);
  assert.doesNotMatch(text,/fixture-secret/);
  const clean=module.formatDoctorReport(await module.runDoctor({root,...dependencies()}));
  assert.match(clean,/^Workflow doctor: preparation checks passed$/m);assert.doesNotMatch(clean,/warning\(s\)|경고/);
  const failed=module.formatDoctorReport(await module.runDoctor({root,...dependencies({auth:{claude:false}})}));
  assert.match(failed,/^Workflow doctor: preparation incomplete$/m);assert.match(failed,/Exit status: 1 /);
  const readme=await readFile(path.join(root,'README-workflow.md'),'utf8');
  assert.match(readme,/종료 코드 0은 실패 항목 없음, 1은 실패 항목 있음, 2는 옵션 오류입니다\. 로그인 상태처럼 확인하지 못한 항목은 실패가 아니라 WARNING으로 남으며, 이때 요약에 “경고”가 표시되니/);
  assert.doesNotMatch(readme,/1은 실패 또는 미확인/);
});

test('context generated CLI prints assigned UTF-8 docs as ASCII JSON for every provider pairing and primary',async t=>{
  for(const pair of [['codex','codex'],['codex','claude'],['claude','codex'],['claude','claude']])for(const primary of ['A','B']){
    const config=createDefaults(),workflow=config.workflows[1];workflow.primaryAgent=primary;
    workflow.agents.forEach((agent,index)=>{agent.cli=pair[index];agent.instructions='개별 지침 '+agent.id+'-PRIVATE-ONLY 💡';});
    const {root,cli}=await fixture(t,config,{fakeProviders:true});
    const shared='사용자가 지금 확인한 목적: 한글 🧭와 "인용", 역슬래시 \\를 보존합니다.\n범위는 로컬 문서 읽기입니다.';
    await writeFile(path.join(root,'.workflow/PROJECT_CONTEXT.md'),shared);
    const rootDocs=['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md'];
    for(const name of rootDocs)await writeFile(path.join(root,name),'기존 프로젝트 '+name+' 지침 한글 🚀\n$(not executed)');
    // These unrelated locations must not be inspected or exposed by context.
    await mkdir(path.join(root,'.workflow/runtime'),{recursive:true});
    await writeFile(path.join(root,'.workflow/runtime/claude-sessions.json'),SECRET);
    await writeFile(path.join(root,'.env'),SECRET);
    const before=await treeSnapshot(root);
    for(const agent of ['A','B']){
      const result=cli(['context','--agent',agent,'--workflow','design-build'],{DOCTOR_FORBID_CODEX:'1',DOCTOR_FORBID_CLAUDE:'1'});
      assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');assert.match(result.stdout,/^[\x00-\x7f]*$/);
      const output=JSON.parse(result.stdout),documents=Object.fromEntries(output.documents.map(document=>[document.path,document.content]));
      assert.equal(output.command,'context');assert.equal(output.readOnly,true);assert.equal(output.workflowId,'design-build');assert.equal(output.agentId,agent);assert.equal(output.primaryAgent,primary);
      assert.equal(output.cli,pair[agent==='A'?0:1]);assert.equal(documents['.workflow/PROJECT_CONTEXT.md'],shared);
      assert.deepEqual(output.missingOptionalDocuments,[]);
      assert.deepEqual(Object.keys(documents),['.workflow/workflows/design-build/START-'+agent+'.md','.workflow/PROJECT_CONTEXT.md','.workflow/workflows/design-build/WORKFLOW.md','.workflow/workflows/design-build/COMMON.md','.workflow/workflows/design-build/'+agent+'.md',...rootDocs]);
      assert.equal(output.totalBytes,output.documents.reduce((total,document)=>total+Buffer.byteLength(document.content,'utf8'),0));
      assert.ok(documents['.workflow/workflows/design-build/'+agent+'.md'].includes(agent+'-PRIVATE-ONLY'));
      assert.doesNotMatch(JSON.stringify(output),new RegExp((agent==='A'?'B':'A')+'-PRIVATE-ONLY'));
      assert.doesNotMatch(result.stdout,/fixture-secret|UNEXPECTED_COMMAND|FORBIDDEN/);
      for(const name of rootDocs)assert.equal(documents[name],await readFile(path.join(root,name),'utf8'));
    }
    assert.deepEqual(await treeSnapshot(root),before);
  }
});

test('context allows missing optional root docs and rereads updated shared context without changing configuration',async t=>{
  const {root,cli}=await fixture(t,createDefaults(),{fakeProviders:true});
  const configBefore=await readFile(path.join(root,'.workflow/project.json'),'utf8');
  const first=cli(['context','--agent','A']);assert.equal(first.status,0,first.stderr);
  assert.deepEqual(JSON.parse(first.stdout).missingOptionalDocuments,['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md']);
  await writeFile(path.join(root,'.workflow/PROJECT_CONTEXT.md'),'처음 준비 뒤 사용자가 확정한 새 설명 🎯');const before=await treeSnapshot(root);
  const updated=cli(['context','--agent','B']);assert.equal(updated.status,0,updated.stderr);
  assert.equal(JSON.parse(updated.stdout).documents.find(document=>document.path==='.workflow/PROJECT_CONTEXT.md').content,'처음 준비 뒤 사용자가 확정한 새 설명 🎯');
  assert.equal(await readFile(path.join(root,'.workflow/project.json'),'utf8'),configBefore);
  assert.deepEqual(await treeSnapshot(root),before);
});

test('context rejects invalid, missing, duplicate or inappropriate options before reading documents',async t=>{
  const {root,cli}=await fixture(t,createDefaults(),{fakeProviders:true});const before=await treeSnapshot(root);
  for(const args of [
    ['context'],['context','--agent'],['context','--agent','C'],['context','--agent','../A'],['context','--agent','a'],
    ['context','--agent','A','--agent','B'],['context','--agent','A','--workflow'],
    ['context','--agent','A','--workflow','build-review','--workflow','design-build'],
    ['context','--agent','A','--json'],['context','--agent','A','--dry-run'],['context','--agent=A'],
    ['context','--agent','A','--workflow','../outside'],['context','--agent','A','--help']
  ]){const result=cli(args);assert.equal(result.status,2,JSON.stringify(args));assert.equal(result.stdout,'');}
  assert.deepEqual(await treeSnapshot(root),before);
});

test('context rejects disabled agent and unknown workflow without showing unassigned documents',async t=>{
  const config=createDefaults();config.workflows[0].agents[0].enabled=false;config.workflows[0].primaryAgent='B';config.workflows[0].handoff.enabled=false;
  const {root,cli}=await fixture(t,config,{fakeProviders:true});const before=await treeSnapshot(root);
  const disabled=cli(['context','--agent','A']);assert.equal(disabled.status,1);assert.equal(disabled.stdout,'');assert.match(disabled.stderr,/agent is disabled/);
  const unknown=cli(['context','--agent','B','--workflow','not-saved']);assert.equal(unknown.status,1);assert.equal(unknown.stdout,'');assert.match(unknown.stderr,/not saved/);
  const enabled=cli(['context','--agent','B']);assert.equal(enabled.status,0,enabled.stderr);
  assert.deepEqual(await treeSnapshot(root),before);
});

test('context document size and read errors fail clearly without a partial document dump',async t=>{
  const {root,cli,module}=await fixture(t,createDefaults(),{fakeProviders:true});
  const context=path.join(root,'.workflow/PROJECT_CONTEXT.md');
  await writeFile(context,'x'.repeat(module.CONTEXT_MAX_BYTES));
  const oversized=cli(['context','--agent','A']);assert.equal(oversized.status,1);assert.equal(oversized.stdout,'');assert.match(oversized.stderr,/2 MiB total limit/);
  await writeFile(context,'정상 문맥');
  await mkdir(path.join(root,'AGENTS.md'));
  const badOptional=cli(['context','--agent','A']);assert.equal(badOptional.status,1);assert.equal(badOptional.stdout,'');assert.match(badOptional.stderr,/regular file: AGENTS.md/);
  await rmdir(path.join(root,'AGENTS.md'));
  await rm(path.join(root,'.workflow/workflows/build-review/START-A.md'));
  const missing=cli(['context','--agent','A']);assert.equal(missing.status,1);assert.equal(missing.stdout,'');assert.match(missing.stderr,/Cannot read context document: .workflow\/workflows\/build-review\/START-A.md/);
});

test('context invalid UTF-8 cannot silently alter source instructions',async t=>{
  const {root,cli}=await fixture(t,createDefaults(),{fakeProviders:true});await writeFile(path.join(root,'CLAUDE.md'),Buffer.from([0xc3,0x28]));
  const before=await treeSnapshot(root),result=cli(['context','--agent','A']);
  assert.equal(result.status,1);assert.equal(result.stdout,'');assert.match(result.stderr,/valid UTF-8: CLAUDE.md/);assert.deepEqual(await treeSnapshot(root),before);
});
