import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync,realpathSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {WINDOW_CHILD_COMMAND} from '../web/stage1-launcher-windows.mjs';
import {resolveStage1} from '../web/stage1-config.mjs';
import {buildStage1Spec} from '../web/stage1-package.mjs';
import {windowsState,writeProject,expectedSnapshot,parsePlan} from './stage1-windows-helpers.mjs';

// Windows only (a windows-latest CI runner): the real workflow.cmd and launch.ps1 under cmd and
// Windows PowerShell 5.1, with a PATH that has no Node.js (System32, WindowsPowerShell\v1.0 and a
// stub folder of fake claude.cmd, codex.cmd and git.cmd), every ZIP file marked as downloaded
// (Zone.Identifier ZoneId=3), and a project path with Korean, spaces and cmd metacharacters.
// The full run opens real windows through Start-Process; they are closed afterwards by matching
// their command line (the constant -EncodedCommand), because the launcher that started them has
// already exited. Elsewhere tests/stage1-windows-format.test.mjs covers the same logic with pwsh.
const WINDOWS=process.platform==='win32';
const SKIP=WINDOWS?false:'Windows only';
const SYSTEM_ROOT=process.env.SystemRoot||'C:\\Windows';
const POWERSHELL=path.join(SYSTEM_ROOT,'System32','WindowsPowerShell','v1.0','powershell.exe');
const CMD=path.join(SYSTEM_ROOT,'System32','cmd.exe');
// PowerShell 7 (preinstalled on windows-latest), the default shell of many Windows Terminal setups.
const PWSH7=WINDOWS?[process.env.ProgramFiles&&path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe'),...(process.env.PATH||'').split(';').filter(Boolean).map(directory=>path.join(directory,'pwsh.exe'))].find(file=>file&&existsSync(file))||null:null;
const RUN_LIMIT=60000;

// Every call writes its own call-<n>\log.txt; mkdir is atomic, so two windows never share one.
const fakeCli=name=>[
  '@echo off',
  'setlocal DisableDelayedExpansion',
  ':claim',
  'set "WS_ID=%RANDOM%%RANDOM%%RANDOM%"',
  'mkdir "%WS_TEST_DIR%\\call-%WS_ID%" 2>nul || goto claim',
  'set "WS_OUT=%WS_TEST_DIR%\\call-%WS_ID%\\log.txt"',
  'set "WS_CWD=other"',
  'if exist ".workflow\\PROJECT_CONTEXT.md" set "WS_CWD=root"',
  ...['CLAUDECODE','CODEX_THREAD_ID','TERM','WORKFLOW_STUDIO_CLI','WORKFLOW_STUDIO_PROMPT','WORKFLOW_STUDIO_ID_FLAG','WORKFLOW_STUDIO_ID_TEXT','WORKFLOW_STUDIO_ROOT','WORKFLOW_STUDIO_MODEL','PSExecutionPolicyPreference','CLAUDE_CODE_DISABLE_TERMINAL_TITLE'].flatMap(key=>[`set "WS_V=unset"`,`if defined ${key} set "WS_V=set"`,`>>"%WS_OUT%" echo env.${key}=%WS_V%`]),
  `>>"%WS_OUT%" echo name=${name}`,
  '>>"%WS_OUT%" echo cwd=%WS_CWD%',
  '>>"%WS_OUT%" echo args=%*',
  '>>"%WS_OUT%" echo end',
  'exit /b 0',
].join('\r\n')+'\r\n';
const fakeGit='@echo off\r\n>>"%WS_TEST_DIR%\\git.log" echo git %*\r\nexit /b 0\r\n';

function windowsEnv(overrides){
  const drop=new Set(Object.keys(overrides).map(key=>key.toUpperCase())),env={};
  for(const [key,value] of Object.entries(process.env))if(!drop.has(key.toUpperCase()))env[key]=value;
  for(const [key,value] of Object.entries(overrides))if(value!==undefined)env[key]=value;
  return env;
}
const markDownloaded=files=>{for(const file of files)writeFileSync(file+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n');};
// Redirected output uses the console code page, so non-ASCII may come back as '?'.
const sameText=(actual,expected)=>actual===expected||actual===expected.replace(/[^\x00-\x7f]/g,'?');

function setup(t,state,{clis=['claude','codex'],git=true,parent='작업 & 100% !x! ^'}={}){
  const base=realpathSync.native(mkdtempSync(path.join(tmpdir(),'ws-win-')));
  // A window that is still closing may hold the folder for a moment; cleanup never fails a test.
  t.after(()=>{try{rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:300});}catch{}});
  const {root,files}=writeProject(path.join(base,parent),state);
  markDownloaded(files.map(item=>path.join(path.join(base,parent),...item.path.split('/'))));
  const stub=path.join(base,'stub'),logs=path.join(base,'logs'),home=path.join(base,'home');
  for(const directory of [stub,logs,home])mkdirSync(directory,{recursive:true});
  for(const cli of clis)writeFileSync(path.join(stub,cli+'.cmd'),fakeCli(cli));
  if(git)writeFileSync(path.join(stub,'git.cmd'),fakeGit);
  const env=windowsEnv({
    PATH:[path.join(SYSTEM_ROOT,'System32'),SYSTEM_ROOT,path.join(SYSTEM_ROOT,'System32','Wbem'),path.dirname(POWERSHELL),stub].join(';'),
    USERPROFILE:home,WS_TEST_DIR:logs,CLAUDECODE:'1',CODEX_THREAD_ID:'thread',TERM:'dumb',WORKFLOW_STUDIO_PROMPT:'stale',
  });
  const cmd=(line,{input='',extraEnv={}}={})=>spawnSync(CMD,['/d','/c',line],{cwd:root,input,encoding:'utf8',env:{...env,...extraEnv},timeout:RUN_LIMIT,windowsVerbatimArguments:true});
  const calls=()=>readdirSync(logs).filter(name=>name.startsWith('call-')).map(name=>{
    try{return readFileSync(path.join(logs,name,'log.txt'),'utf8');}catch{return '';}
  });
  return {base,root,files,stub,logs,env,cmd,calls,state};
}
function parseCall(text){
  const value={};
  for(const line of text.trim().split(/\r?\n/)){const at=line.indexOf('=');if(at>0)value[line.slice(0,at)]=line.slice(at+1).trim();}
  value.argv=[...(value.args||'').matchAll(/"([^"]*)"|(\S+)/g)].map(match=>match[1]??match[2]);
  return value;
}
async function waitForCalls(project,count,limit=45000){
  for(let waited=0;waited<limit;waited+=250){
    const calls=project.calls();
    if(calls.length>=count&&calls.every(text=>/\bend\s*$/.test(text)))return calls.map(parseCall);
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.fail('timed out waiting for '+count+' CLI calls, saw '+project.calls().length);
}
/** Closes the windows the launcher opened: their command line holds the constant window script. */
function closeWindows(){
  spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-NonInteractive','-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like ('*' + $env:WS_CHILD + '*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"],
    {env:{...process.env,WS_CHILD:WINDOW_CHILD_COMMAND},timeout:30000,encoding:'utf8'});
}

test('cmd runs workflow --dry-run from a hostile, downloaded folder with a Node-free PATH',{skip:SKIP},t=>{
  const project=setup(t,windowsState({count:2,clis:['claude','codex'],models:['','gpt-5.1:high']}));
  const result=project.cmd('workflow --dry-run');
  assert.equal(result.status,0,result.stdout+result.stderr);
  const plan=parsePlan(result.stdout);
  assert.ok(sameText(plan.root,project.root),plan.root);
  delete plan.root;
  assert.deepEqual(plan,{mode:'dry-run',os:'windows',agents:'A B','cli.A':'claude','model.A':'','cli.B':'codex','model.B':'gpt-5.1:high',
    'path.claude':path.join(project.stub,'claude.cmd'),'path.codex':path.join(project.stub,'codex.cmd'),git:'not-repo',context:'empty',setup:'ask','snapshot.B':'.workflow/runtime/context/B.json'});
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime')),'dry-run writes nothing');
  assert.deepEqual(project.calls(),[]);assert.ok(!existsSync(path.join(project.logs,'git.log')));
  assert.equal(project.cmd('workflow --help').status,0);
  assert.equal(project.cmd('workflow --nope').status,2,'the launcher exit code reaches the caller');
  // Options are case-sensitive and checked before --help, as on macOS.
  for(const line of ['workflow --DRY-RUN','workflow --help --nope','workflow CONTEXT B'])assert.equal(project.cmd(line).status,2,line);
});

test('cmd runs workflow from a folder whose path holds %OS%, which only cmd leaves alone',{skip:SKIP},t=>{
  // A typed command holds no path, so cmd expands nothing in it; README sends PowerShell users here.
  const project=setup(t,windowsState({count:1,clis:['claude']}),{clis:['claude'],parent:'p %OS% %USERNAME% 100%'});
  const result=project.cmd('workflow --dry-run');
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.ok(sameText(parsePlan(result.stdout).root,project.root),parsePlan(result.stdout).root);
});

test('PowerShell 7 runs ./workflow through workflow.cmd and Windows PowerShell 5.1 still loads its own modules',{skip:SKIP||(!PWSH7&&'PowerShell 7 (pwsh.exe) not found')},t=>{
  const project=setup(t,windowsState({count:2,clis:['claude','codex']}));
  const result=spawnSync(PWSH7,['-NoLogo','-NoProfile','-Command','./workflow --dry-run; exit $LASTEXITCODE'],{cwd:project.root,encoding:'utf8',env:project.env,timeout:RUN_LIMIT});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.equal(parsePlan(result.stdout).os,'windows');
  assert.doesNotMatch(result.stdout+result.stderr,/could not be loaded|CommandNotFoundException/);
});

test('PowerShell with the Restricted policy runs ./workflow as workflow.cmd, not the sh stub beside it',{skip:SKIP},t=>{
  const project=setup(t,windowsState({count:1,clis:['claude']}),{clis:['claude']});
  assert.ok(existsSync(path.join(project.root,'workflow')),'the extensionless sh stub is there');
  const result=spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-ExecutionPolicy','Restricted','-Command','./workflow --dry-run; exit $LASTEXITCODE'],{cwd:project.root,encoding:'utf8',env:project.env,timeout:RUN_LIMIT});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.equal(parsePlan(result.stdout).os,'windows');
  const failed=spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-ExecutionPolicy','Restricted','-Command','./workflow --nope; exit $LASTEXITCODE'],{cwd:project.root,encoding:'utf8',env:project.env,timeout:RUN_LIMIT});
  assert.equal(failed.status,2);
});

test('a path with [ or ] stops in workflow.cmd before Windows PowerShell 5.1, which would read it as a wildcard pattern',{skip:SKIP},t=>{
  // 5.1 resolves the -File path as a pattern before the literal path: '[web-app]' (a reversed range) and
  // 'app [1' are invalid patterns, and 'set [2]' matches a sibling 'set 2', whose launch.ps1 it would run.
  // Project names cannot hold [ ] (3.3), but the folders above them can.
  for(const parent of ['[web-app] 사이트','app [1','p [x]','set [2]']){
    const project=setup(t,windowsState({count:1,clis:['claude'],name:'앱'}),{clis:['claude'],parent});
    const sibling=parent==='set [2]'?writeProject(path.join(project.base,'set 2'),windowsState({count:1,clis:['claude'],name:'앱'})).root:null;
    const viaCmd=project.cmd('workflow --dry-run');
    assert.equal(viaCmd.status,1,parent+' cmd: '+viaCmd.stdout+viaCmd.stderr);
    assert.doesNotMatch(viaCmd.stdout,/mode=dry-run/,parent+' cmd: no launcher ran');
    assert.ok(viaCmd.stdout.trim().length>0||/contains \[ or \]/.test(viaCmd.stderr),parent+' cmd: the note was shown');
    // From PowerShell, ./workflow reaches workflow.cmd (or 5.1 may not resolve it at all): no launcher runs either way.
    // The shell is first put literally in the folder (Set-Location -LiteralPath, the path comes through the
    // environment): 5.1 then resolves ./workflow as a pattern, and in 'set [2]' it starts the sibling 'set 2'
    // folder's workflow.cmd, which must stop on the [ ] of the caller's current folder (%CD%).
    const literal=spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-Command','Set-Location -LiteralPath $env:WS_TEST_ROOT; ./workflow --dry-run; if ($null -eq $LASTEXITCODE) { exit 99 }; exit $LASTEXITCODE'],{cwd:project.base,encoding:'utf8',env:{...project.env,WS_TEST_ROOT:project.root},timeout:RUN_LIMIT});
    t.diagnostic(parent+' PowerShell exit '+literal.status);
    assert.notEqual(literal.status,0,parent+' PowerShell: '+literal.stdout+literal.stderr);
    assert.doesNotMatch(literal.stdout,/mode=dry-run/,parent+' PowerShell: no launcher ran');
    // Started with the folder as its process working folder, 5.1 itself can resolve its first location as a
    // pattern: for 'set [2]' it then starts in the sibling 'set 2' folder (first Windows CI run, 2026-10-17)
    // and every relative path, ./workflow included, is that folder's. Nothing can run for the [ ] project.
    const started=spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-Command','Write-Host ("location=" + (Get-Location).ProviderPath); ./workflow --dry-run; if ($null -eq $LASTEXITCODE) { exit 99 }; exit $LASTEXITCODE'],{cwd:project.root,encoding:'utf8',env:project.env,timeout:RUN_LIMIT});
    const location=(started.stdout.match(/^location=(.*)$/m)||[])[1];
    t.diagnostic(parent+' PowerShell started in '+location+', exit '+started.status);
    assert.ok(!started.stdout.split(/\r?\n/).includes('root='+project.root),parent+': no launcher ran for the [ ] project');
    if(location===project.root){
      assert.notEqual(started.status,0,parent+' PowerShell: '+started.stdout+started.stderr);
      assert.doesNotMatch(started.stdout,/mode=dry-run/,parent+' PowerShell: no launcher ran');
    }else if(sibling)assert.equal(location,sibling,parent+': 5.1 started in the sibling the pattern matched');
    assert.ok(!existsSync(path.join(project.root,'.workflow','runtime')),parent);
    if(sibling)assert.ok(!existsSync(path.join(sibling,'.workflow','runtime')),'the sibling project is untouched');
  }
});

// The same folder through the administrative share of its drive (\\localhost\C$\...): a UNC path, as a
// network share or \\wsl.localhost\... folder is. cmd cannot use one as its current folder.
const uncPath=local=>/^[A-Za-z]:\\/.test(local)?'\\\\localhost\\'+local[0]+'$'+local.slice(2):null;
const uncSkip=()=>{
  if(!WINDOWS)return 'Windows only';
  const share=uncPath(tmpdir());
  return share&&existsSync(share)?false:'the administrative share of the temp folder is not reachable';
};
test('a folder on a UNC path stops in workflow.cmd with a note, from cmd and from PowerShell',{skip:uncSkip()},t=>{
  // Plain ASCII names: the typed cmd line holds the path, and cmd would expand a % in it.
  const project=setup(t,windowsState({count:1,clis:['claude'],name:'unc-app'}),{clis:['claude'],parent:'unc'});
  const share=uncPath(project.root);
  assert.ok(existsSync(path.join(share,'workflow.cmd')),share);
  const viaCmd=spawnSync(CMD,['/d','/c','"'+path.join(share,'workflow.cmd')+'" --dry-run'],{cwd:project.base,encoding:'utf8',env:project.env,timeout:RUN_LIMIT,windowsVerbatimArguments:true});
  assert.equal(viaCmd.status,1,viaCmd.stdout+viaCmd.stderr);
  assert.doesNotMatch(viaCmd.stdout,/mode=dry-run/,'no launcher ran');
  assert.ok(viaCmd.stdout.trim().length>0||/starts with \\\\/.test(viaCmd.stderr),'the note was shown: '+viaCmd.stdout+viaCmd.stderr);
  // PowerShell can stand in a UNC folder; ./workflow then starts cmd there, which falls back to C:\Windows.
  const viaPowerShell=spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-Command','Set-Location -LiteralPath $env:WS_SHARE; ./workflow --dry-run; exit $LASTEXITCODE'],
    {cwd:project.base,encoding:'utf8',env:{...project.env,WS_SHARE:share},timeout:RUN_LIMIT});
  assert.equal(viaPowerShell.status,1,viaPowerShell.stdout+viaPowerShell.stderr);
  assert.doesNotMatch(viaPowerShell.stdout,/mode=dry-run/);
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime')));
});

test('a full run opens one real window per agent with exact arguments and a clean environment',{skip:SKIP},async t=>{
  // A model before an agent without one: each window starts from a clean set of start values.
  const state=windowsState({count:3,clis:['claude','codex','claude'],models:['claude-opus-4[1m]','','claude-sonnet-4-5'],context:'이미 정리된 설명 😀',name:'윈도우 (1) 앱'});
  const project=setup(t,state);
  try{await fullRun(project);}finally{closeWindows();}
});
async function fullRun(project){
  writeFileSync(path.join(project.root,'.workflow','agents','B.md'),'# 규칙 😀\r\n"따옴표" \\역슬래시\\ \t탭 \u0001\u007f\u0080 \u2028 끝\n');
  // No input: Read-Host sees the end of input, so nothing is asked, run or recorded.
  const result=project.cmd('workflow');
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/: A B C\r?\n/,'all three windows reported');
  assert.ok(!existsSync(path.join(project.logs,'git.log')),'no git init without an answer');
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','state')),'no decline marker without an answer');
  const calls=await waitForCalls(project,3);
  const byPrompt=Object.fromEntries(calls.map(call=>[call.argv.at(-1),call]));
  const spec=buildStage1Spec(resolveStage1(project.state));
  // The agent ID goes in first as the CLI's own instructions (--append-system-prompt, -c developer_instructions=…).
  const [a,b,c]=spec.agents;
  const expected=[['claude',[...a.identityArgs,'--model','claude-opus-4[1m]'],a.windowPrompt],['codex',[...b.identityArgs],b.windowPrompt],['claude',[...c.identityArgs,'--model','claude-sonnet-4-5'],c.windowPrompt]];
  for(const [name,options,prompt] of expected){
    const call=byPrompt[prompt];
    assert.ok(call,'window for '+prompt);
    assert.deepEqual({name:call.name,argv:call.argv,cwd:call.cwd},{name,argv:[...options,prompt],cwd:'root'});
    // The launcher's -ExecutionPolicy Bypass (PSExecutionPolicyPreference) never reaches a window or CLI.
    for(const key of ['CLAUDECODE','CODEX_THREAD_ID','TERM','WORKFLOW_STUDIO_CLI','WORKFLOW_STUDIO_PROMPT','WORKFLOW_STUDIO_ID_FLAG','WORKFLOW_STUDIO_ID_TEXT','WORKFLOW_STUDIO_ROOT','WORKFLOW_STUDIO_MODEL','PSExecutionPolicyPreference'])assert.equal(call['env.'+key],'unset',name+' '+key);
    assert.equal(call['env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE'],name==='claude'?'set':'unset',name+': Claude Code keeps the Workflow title');
  }
  assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1'),
    expectedSnapshot(project.root,'B',['PROJECT_CONTEXT.md','agents/B.md']));
}

test('context <ID> writes the snapshot the JS cross-check expects for Korean and emoji documents',{skip:SKIP},t=>{
  const project=setup(t,windowsState({count:2,clis:['claude','codex'],context:'한국어 설명 😀\r\n둘째 줄'}));
  writeFileSync(path.join(project.root,'.workflow','agents','B.md'),'\uFEFF# 역할 😀\n\u0000\u001f\u2029');
  const result=project.cmd('workflow context B');
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.equal(result.stdout.trim(),'.workflow/runtime/context/B.json');
  const written=readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1');
  assert.equal(written,expectedSnapshot(project.root,'B',['PROJECT_CONTEXT.md','agents/B.md']));
  assert.match(written,/^[\x00-\x7f]*$/);
  assert.deepEqual(JSON.parse(written).documents.map(item=>item.path),['.workflow/PROJECT_CONTEXT.md','.workflow/agents/B.md']);
});

test('a missing CLI stops before Git and windows; a .ps1 shim is not a CLI',{skip:SKIP},t=>{
  const project=setup(t,windowsState({count:2,clis:['claude','codex']}),{clis:['claude']});
  writeFileSync(path.join(project.stub,'codex.ps1'),"Write-Host 'shim'\r\n");
  const result=project.cmd('workflow',{input:'y\r\n1\r\n'});
  assert.equal(result.status,1);
  assert.match(result.stdout,/Codex\(codex\)/);
  assert.doesNotMatch(result.stdout,/Claude Code\(claude\)/);
  assert.deepEqual(project.calls(),[]);assert.ok(!existsSync(path.join(project.logs,'git.log')));
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime')));
});

test('Git and the setup menu take answers from standard input',{skip:SKIP},async t=>{
  const project=setup(t,windowsState({count:2,clis:['claude','codex']}));
  // n declines git init; x is not an agent; 2 picks B (Codex), which gets its setup snapshot; n keeps the windows closed.
  let result=project.cmd('workflow',{input:'n\r\nx\r\n2\r\nn\r\n'});
  assert.equal(result.status,1,result.stdout+result.stderr);
  assert.ok(existsSync(path.join(project.root,'.workflow','runtime','state','git-init-declined')));
  assert.ok(!existsSync(path.join(project.logs,'git.log')));
  let calls=project.calls().map(parseCall);
  assert.deepEqual(calls.map(call=>[call.name,call.argv,call.cwd,call['env.CLAUDECODE'],call['env.TERM'],call['env.PSExecutionPolicyPreference']]),
    [['codex',[...buildStage1Spec(resolveStage1(project.state)).agents[1].identityArgs,buildStage1Spec(resolveStage1(project.state)).agents[1].setupPrompt],'root','unset','unset','unset']]);
  assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','context','setup-B.json'),'latin1'),expectedSnapshot(project.root,'B',['PROJECT_CONTEXT.md','agents/B.md']));
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','context','B.json')),'no window snapshot when no window opens');
  // A fresh folder: Enter accepts git init, Enter picks A, and an unanswered [y/N] keeps the windows closed.
  const second=setup(t,windowsState({count:2,clis:['claude','codex']}));
  result=second.cmd('workflow',{input:'\r\n\r\n'});
  assert.equal(result.status,1,result.stdout+result.stderr);
  assert.equal(readFileSync(path.join(second.logs,'git.log'),'utf8').trim(),'git init -q');
  calls=second.calls().map(parseCall);
  assert.deepEqual(calls.map(call=>[call.name,call.argv]),[['claude',[...buildStage1Spec(resolveStage1(second.state)).agents[0].identityArgs,buildStage1Spec(resolveStage1(second.state)).agents[0].setupPrompt]]]);
  // Three answers that name no agent stop the run.
  unlinkSync(path.join(second.logs,'git.log'));
  mkdirSync(path.join(second.root,'.git'));
  result=second.cmd('workflow',{input:'x\r\nD\r\n4\r\n'});
  assert.equal(result.status,1);
  assert.equal(second.calls().length,1);assert.ok(!existsSync(path.join(second.logs,'git.log')));
  // No answer after a wrong one also stops; only a first no-answer skips the setup.
  result=second.cmd('workflow',{input:'x\r\n'});
  assert.equal(result.status,1,result.stdout+result.stderr);
  assert.equal(second.calls().length,1,'no window and no setup session');
});

test('workflow.cmd without launch.ps1 and the macOS ZIP stub both stop with exit code 1',{skip:SKIP},t=>{
  const project=setup(t,windowsState({count:1,clis:['claude']}),{clis:['claude']});
  unlinkSync(path.join(project.root,'.workflow','start','launch.ps1'));
  let result=project.cmd('workflow');
  assert.equal(result.status,1);
  assert.match(result.stderr,/launch\.ps1 was not found\. Extract the whole ZIP first/);
  const mac=setup(t,windowsState({os:'macos',count:1,clis:['claude']}),{clis:['claude']});
  result=mac.cmd('workflow');
  assert.equal(result.status,1);
  assert.doesNotMatch(result.stderr,/This ZIP is for macOS/,'the Korean notice came from Windows PowerShell');
  assert.ok(result.stdout.trim().length>0);
});
