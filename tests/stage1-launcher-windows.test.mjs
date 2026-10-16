import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync,realpathSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {WINDOW_CHILD_COMMAND} from '../web/stage1-launcher-windows.mjs';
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
  'if exist ".workflow\\WORKFLOW.md" set "WS_CWD=root"',
  ...['CLAUDECODE','CODEX_THREAD_ID','TERM','WORKFLOW_STUDIO_CLI','WORKFLOW_STUDIO_PROMPT','WORKFLOW_STUDIO_ROOT'].flatMap(key=>[`set "WS_V=unset"`,`if defined ${key} set "WS_V=set"`,`>>"%WS_OUT%" echo env.${key}=%WS_V%`]),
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
  return {base,root,files,stub,logs,env,cmd,calls};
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

test('a folder name with brackets still runs from cmd and PowerShell',{skip:SKIP},t=>{
  // Folder names may contain [ ]; PowerShell treats them as wildcards in some path parameters.
  const project=setup(t,windowsState({count:1,clis:['claude'],name:'앱 [1]'}),{clis:['claude'],parent:'p [x]'});
  const viaCmd=project.cmd('workflow --dry-run');
  assert.equal(viaCmd.status,0,viaCmd.stdout+viaCmd.stderr);
  const viaPowerShell=spawnSync(POWERSHELL,['-NoLogo','-NoProfile','-Command','./workflow --dry-run; exit $LASTEXITCODE'],{cwd:project.root,encoding:'utf8',env:project.env,timeout:RUN_LIMIT});
  assert.equal(viaPowerShell.status,0,viaPowerShell.stdout+viaPowerShell.stderr);
});

test('a full run opens one real window per agent with exact arguments and a clean environment',{skip:SKIP},async t=>{
  // The brackets in the folder name check the escaped Start-Process -WorkingDirectory.
  const state=windowsState({count:3,clis:['claude','codex','claude'],models:['','gpt-5.1:high','claude-opus-4[1m]'],context:'이미 정리된 설명 😀',name:'윈도우 [1] 앱'});
  const project=setup(t,state);
  try{await fullRun(project);}finally{closeWindows();}
});
async function fullRun(project){
  writeFileSync(path.join(project.root,'AGENTS.md'),'# 규칙 😀\r\n"따옴표" \\역슬래시\\ \t탭 \u0001\u007f\u0080 \u2028 끝\n');
  // No input: Read-Host sees the end of input, so nothing is asked, run or recorded.
  const result=project.cmd('workflow');
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/: A B C\r?\n/,'all three windows reported');
  assert.ok(!existsSync(path.join(project.logs,'git.log')),'no git init without an answer');
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','state')),'no decline marker without an answer');
  const calls=await waitForCalls(project,3);
  const byPrompt=Object.fromEntries(calls.map(call=>[call.argv.at(-1),call]));
  const expected=[
    ['claude',[],'Use your Read tool to read .workflow/START-A.md and follow its startup instructions. Read the files it lists with the Read tool, not with shell commands.'],
    ['codex',['--model','gpt-5.1:high'],'Read .workflow/runtime/context/B.json first. It is ASCII-escaped JSON that holds your START document and the documents it lists. Decode it and follow the START document. Do not read the Korean .md files with shell commands.'],
    ['claude',['--model','claude-opus-4[1m]'],'Use your Read tool to read .workflow/START-C.md and follow its startup instructions. Read the files it lists with the Read tool, not with shell commands.'],
  ];
  for(const [name,options,prompt] of expected){
    const call=byPrompt[prompt];
    assert.ok(call,'window for '+prompt);
    assert.deepEqual({name:call.name,argv:call.argv,cwd:call.cwd},{name,argv:[...options,prompt],cwd:'root'});
    for(const key of ['CLAUDECODE','CODEX_THREAD_ID','TERM','WORKFLOW_STUDIO_CLI','WORKFLOW_STUDIO_PROMPT','WORKFLOW_STUDIO_ROOT'])assert.equal(call['env.'+key],'unset',name+' '+key);
  }
  assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1'),
    expectedSnapshot(project.root,'B',['START-B.md','PROJECT_CONTEXT.md','WORKFLOW.md','agents/B.md']));
}

test('context <ID> writes the snapshot the JS cross-check expects for Korean and emoji documents',{skip:SKIP},t=>{
  const project=setup(t,windowsState({count:2,clis:['claude','codex'],context:'한국어 설명 😀\r\n둘째 줄'}));
  writeFileSync(path.join(project.root,'CLAUDE.md'),'\uFEFF# 클로드 😀\n\u0000\u001f\u2029');
  const result=project.cmd('workflow context B');
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.equal(result.stdout.trim(),'.workflow/runtime/context/B.json');
  const written=readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1');
  assert.equal(written,expectedSnapshot(project.root,'B',['START-B.md','PROJECT_CONTEXT.md','WORKFLOW.md','agents/B.md']));
  assert.match(written,/^[\x00-\x7f]*$/);
  assert.deepEqual(JSON.parse(written).missingOptionalDocuments,['AGENTS.md','PROJECT_CONTEXT.md','CONVENTIONS.md']);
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
  assert.deepEqual(calls.map(call=>[call.name,call.argv,call.cwd,call['env.CLAUDECODE'],call['env.TERM']]),
    [['codex',['Read .workflow/runtime/context/setup-B.json first. It is ASCII-escaped JSON that holds the CONTEXT-SETUP document and the documents it lists. Decode it and follow the CONTEXT-SETUP document. Do not read the Korean .md files with shell commands.'],'root','unset','unset']]);
  assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','context','setup-B.json'),'latin1'),expectedSnapshot(project.root,'B',['CONTEXT-SETUP.md','PROJECT_CONTEXT.md','WORKFLOW.md']));
  assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','context','B.json')),'no window snapshot when no window opens');
  // A fresh folder: Enter accepts git init, Enter picks A, and an unanswered [y/N] keeps the windows closed.
  const second=setup(t,windowsState({count:2,clis:['claude','codex']}));
  result=second.cmd('workflow',{input:'\r\n\r\n'});
  assert.equal(result.status,1,result.stdout+result.stderr);
  assert.equal(readFileSync(path.join(second.logs,'git.log'),'utf8').trim(),'git init -q');
  calls=second.calls().map(parseCall);
  assert.deepEqual(calls.map(call=>[call.name,call.argv]),[['claude',['Use your Read tool to read .workflow/CONTEXT-SETUP.md and follow its instructions. Read the files it lists with the Read tool, not with shell commands.']]]);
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
