/** Stage-1 start, copied into each ZIP: one new terminal window per agent runs the official interactive CLI with its first prompt. */
export function getSimpleStartSource() {
  return String.raw`import {mkdir,writeFile,chmod,realpath,stat,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {childEnvironment,resolveCodexCommand} from './native-codex.mjs';

// Used when the selected workflow has automatic handoff off. Each window runs the official
// CLI as a user would type it, plus one first prompt that asks it to read its documents.
// Nothing here creates session records, a startup lock, hooks, an app-server or a terminal
// host, and no CLI version is required. Automatic handoff keeps the native start path.
export const HELPER_PATH='.workflow/lib/simple-start.mjs';
// Bounded so that the Windows Terminal command line (UTF-16 PowerShell script) stays below 32767 characters.
export const MAX_LAUNCH_LENGTH=11000;
const MODEL=/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/;
const CLI_NAMES={claude:'Claude Code',codex:'Codex CLI'};
const failure=(code,message)=>Object.assign(new Error(message),{code});
const quoteSH=value=>"'"+value.replaceAll("'","'\\''")+"'";
const appleString=value=>'"'+value.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('\n','\\n').replaceAll('\r','\\r')+'"';
const invalidLaunch=()=>failure('SIMPLE_START_LAUNCH_INVALID','Invalid start window data.');

/** Official interactive form: [entry prefix] [--model ID] PROMPT. */
export function cliArguments({prefix=[],model=null,prompt}){
  if(!Array.isArray(prefix)||prefix.some(value=>typeof value!=='string'))throw failure('SIMPLE_START_COMMAND_INVALID','The resolved CLI command is invalid.');
  if(model!==null&&(typeof model!=='string'||!MODEL.test(model)))throw failure('SIMPLE_START_MODEL_INVALID','Model must be an identifier of at most 160 characters.');
  // A leading dash would be read as a CLI option, and an empty prompt would skip the documents.
  if(typeof prompt!=='string'||!prompt.trim()||prompt.startsWith('-')||prompt.includes('\0'))throw failure('SIMPLE_START_PROMPT_INVALID','The first prompt must be nonempty text that does not start with "-".');
  return [...prefix,...(model?['--model',model]:[]),prompt];
}

async function executableFile(file,platform){try{return (await stat(file)).isFile()&&(await access(file,platform==='win32'?constants.F_OK:constants.X_OK),true);}catch{return false;}}
const pathEntries=(searchPath,platform)=>searchPath.split(platform==='win32'?';':':').filter(Boolean).map(entry=>entry.replace(/^"|"$/g,''));
function notFound(cli,wrappers=[]){
  // A Windows npm install puts only a .cmd launcher on PATH; say so instead of "not installed".
  if(wrappers.length)return Object.assign(failure('SIMPLE_START_CLI_NOT_FOUND','Found only '+cli+'.cmd on PATH ('+wrappers.join(', ')+') and could not locate the official '+CLI_NAMES[cli]+' executable it starts ('+(cli==='claude'?'node_modules/@anthropic-ai/claude-code/bin/claude.exe or cli.js':'the @openai/codex package executable or bin/codex.js')+'). Reinstall it with its official installer or npm, then check with node workflow.mjs doctor. No CLI windows were opened.'),{wrappers:[...wrappers]});
  return failure('SIMPLE_START_CLI_NOT_FOUND','The official '+CLI_NAMES[cli]+' ('+cli+') executable was not found on PATH'+(cli==='claude'?' or in ~/.local/bin':'')+'. Install it and sign in separately, then check with node workflow.mjs doctor. No CLI windows were opened.');
}
/** PATH first, then the official installer location. A Windows npm install (claude.cmd) starts
 * node_modules/@anthropic-ai/claude-code/bin/claude.exe in current packages and cli.js with Node in older ones. */
export async function resolveClaudeExecutable({searchPath=process.env.PATH||'',homeDirectory=homedir(),platform=process.platform,execPath=process.execPath}={}){
  const wrappers=[];
  for(const directory of pathEntries(searchPath,platform)){
    const native=path.join(directory,platform==='win32'?'claude.exe':'claude');
    if(await executableFile(native,platform))return {file:native,prefix:[]};
    if(platform!=='win32'||!await executableFile(path.join(directory,'claude.cmd'),platform))continue;
    wrappers.push(directory);
    for(const modules of [path.join(directory,'node_modules'),path.resolve(directory,'..')]){
      const pkg=path.join(modules,'@anthropic-ai','claude-code');
      if(await executableFile(path.join(pkg,'bin','claude.exe'),platform))return {file:path.join(pkg,'bin','claude.exe'),prefix:[]};
      if(await executableFile(path.join(pkg,'cli.js'),platform))return {file:execPath,prefix:[path.join(pkg,'cli.js')]};
    }
  }
  const installed=path.join(homeDirectory,'.local','bin',platform==='win32'?'claude.exe':'claude');
  if(await executableFile(installed,platform))return {file:installed,prefix:[]};
  throw notFound('claude',wrappers);
}
/** The Codex resolver already follows codex.cmd to the npm package executable or bin/codex.js. */
export async function resolveCodexExecutable({searchPath=process.env.PATH||'',platform=process.platform,resolveNative=resolveCodexCommand}={}){
  try{return await resolveNative();}
  catch{
    const wrappers=[];
    if(platform==='win32')for(const directory of pathEntries(searchPath,platform))if(await executableFile(path.join(directory,'codex.cmd'),platform))wrappers.push(directory);
    throw notFound('codex',wrappers);
  }
}

/** Shared by start and doctor in simple mode. Messages never name native-session versions. */
export async function resolveCliCommand(cli,{resolvers={claude:resolveClaudeExecutable,codex:resolveCodexExecutable}}={}){
  if(!Object.hasOwn(CLI_NAMES,cli))throw failure('SIMPLE_START_CLI_INVALID','Unsupported agent CLI.');
  let command;
  try{command=await resolvers[cli]();}catch(error){if(error?.code==='SIMPLE_START_CLI_NOT_FOUND')throw error;}
  if(!command||typeof command.file!=='string'||!path.isAbsolute(command.file)||/\.(cmd|bat)$/i.test(command.file)||!Array.isArray(command.prefix)||command.prefix.some(value=>typeof value!=='string'))throw notFound(cli);
  return {file:command.file,prefix:[...command.prefix]};
}

function checkLaunch(value){
  const absolute=item=>typeof item==='string'&&item.length<=4096&&!item.includes('\0')&&path.isAbsolute(item);
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='agent,args,cli,cwd,executable')throw invalidLaunch();
  if(!['A','B'].includes(value.agent)||!Object.hasOwn(CLI_NAMES,value.cli)||!absolute(value.cwd)||!absolute(value.executable)||/\.(cmd|bat)$/i.test(value.executable))throw invalidLaunch();
  if(!Array.isArray(value.args)||!value.args.length||value.args.length>64||value.args.some(item=>typeof item!=='string'||item.includes('\0')))throw invalidLaunch();
  return {agent:value.agent,cli:value.cli,cwd:value.cwd,executable:value.executable,args:[...value.args]};
}
/** Launch data travels as one base64 argument (only A-Z a-z 0-9 + / =): the paths and prompt it carries are never parsed as shell, PowerShell or AppleScript text. */
export function encodeLaunch(value){
  const launch=checkLaunch(value),encoded=Buffer.from(JSON.stringify(launch),'utf8').toString('base64');
  if(encoded.length>MAX_LAUNCH_LENGTH)throw failure('SIMPLE_START_LAUNCH_TOO_LARGE','The start data for agent '+launch.agent+' is too long for a terminal command line. Move the project to a shorter folder path. No CLI windows were opened.');
  return encoded;
}
export function decodeLaunch(encoded){
  if(typeof encoded!=='string'||!encoded||encoded.length>MAX_LAUNCH_LENGTH||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw invalidLaunch();
  const bytes=Buffer.from(encoded,'base64');if(bytes.toString('base64')!==encoded)throw invalidLaunch();
  let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw invalidLaunch();}
  return checkLaunch(value);
}

/** PowerShell only decodes the data, enters the project and starts Node; Node starts the CLI without a shell.
 * The script is fixed text plus two base64 strings: no path or prompt is PowerShell source. Quoting would
 * not be enough, because PowerShell also treats the typographic quotes U+2018-U+201B as single quotes. */
export function windowsScript({encoded,nodeExecutable}){
  decodeLaunch(encoded);
  if(typeof nodeExecutable!=='string'||!nodeExecutable||nodeExecutable.length>4096||nodeExecutable.includes('\0'))throw failure('SIMPLE_START_NODE_INVALID','The Node.js executable path is invalid.');
  const node=Buffer.from(nodeExecutable,'utf8').toString('base64');
  return '$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); '+
    'if ($env:TERM -eq "dumb") { Remove-Item Env:TERM }; '+
    "$d='"+encoded+"'; "+
    "$n=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('"+node+"')); "+
    '$p=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($d))|ConvertFrom-Json; '+
    'try { $Host.UI.RawUI.WindowTitle="Workflow Studio / "+$p.agent+" / "+$p.cli } catch {}; '+
    'Set-Location -LiteralPath $p.cwd; '+
    "& $n '"+HELPER_PATH+"' window $d; "+
    'exit $LASTEXITCODE';
}
export function windowsCommand({windowsTerminal,powershell,agent,encoded,nodeExecutable}){
  const script=windowsScript({encoded,nodeExecutable});
  // One new Windows Terminal window per agent. wt.exe receives fixed tokens and base64 only (no ';').
  const args=['-w','new','new-tab','--title','Workflow '+agent,powershell,'-NoProfile','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')];
  if(args.reduce((total,item)=>total+item.length+3,windowsTerminal.length+3)>32000)throw failure('SIMPLE_START_LAUNCH_TOO_LARGE','The start command for agent '+agent+' is too long for Windows Terminal. Move the project to a shorter folder path. No CLI windows were opened.');
  return {file:windowsTerminal,args};
}
export function macCommandScript({root,nodeExecutable,encoded}){
  decodeLaunch(encoded);
  return '#!/bin/zsh\ncd -- '+quoteSH(root)+' || exit 1\nexec '+[nodeExecutable,HELPER_PATH,'window',encoded].map(quoteSH).join(' ')+'\n';
}
export function macAppleScript(commandPath){
  return 'tell application "Terminal"\nactivate\ndo script '+appleString('exec '+quoteSH(commandPath))+'\nend tell';
}
function findWindowsTerminal({powershell,runProcess,environment}){
  const found=runProcess(powershell,['-NoProfile','-NonInteractive','-Command','(Get-Command wt.exe -CommandType Application -ErrorAction Stop).Source'],{encoding:'utf8',windowsHide:true,env:environment});
  const file=String(found?.stdout||'').trim().split(/\r?\n/)[0];
  if(found?.error||found?.status!==0||!file)throw failure('SIMPLE_START_TERMINAL_MISSING','Windows Terminal (wt.exe) is required to open the agent windows. Install Windows Terminal and retry. No CLI windows were opened.');
  return file;
}

export function dryRunPlan({platform=process.platform,config,workflow,plans}){
  return {mode:'dry-run',startMode:'simple',platform,workflowId:workflow.id,defaultWorkflowId:config.defaultWorkflowId,primaryAgent:workflow.primaryAgent,
    window:platform==='win32'?'windows-terminal-new-window':platform==='darwin'?'macos-terminal-window':'unsupported',
    plans:plans.map(plan=>({agent:plan.agent,cli:plan.cli,model:plan.model,modelSource:plan.modelSource,cwd:plan.cwd,startup:plan.startup,prompt:plan.prompt,args:cliArguments({model:plan.model,prompt:plan.prompt})})),
    notice:'This plan does not check CLI installation, sign-in or model access, and opens no window. start opens one new terminal window per agent, runs that official CLI interactively with these arguments, and keeps no session records or startup lock. Use the same --workflow ID to start this workflow; the saved default is unchanged.'};
}

/** Opens one window per agent after validating every window's data. Earlier windows stay open if a later one fails. */
export async function openSimpleWindows({root,plans,platform=process.platform,runProcess=spawnSync,findTerminal=findWindowsTerminal,nodeExecutable=process.execPath,environment=childEnvironment(),powershell=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),runId=Date.now().toString(36)+'-'+process.pid,log=()=>{}}){
  root=path.resolve(root);
  if(!['win32','darwin'].includes(platform))throw failure('SIMPLE_START_PLATFORM','This MVP launcher supports Windows and macOS. Linux terminal launching is not included yet.');
  if(!Array.isArray(plans)||!plans.length||plans.length>2)throw failure('SIMPLE_START_PLAN_INVALID','Invalid agent selection.');
  const launches=plans.map(plan=>({plan,encoded:encodeLaunch({agent:plan.agent,cli:plan.cli,cwd:root,executable:plan.executable,args:cliArguments({prefix:plan.prefix||[],model:plan.model??null,prompt:plan.prompt})})}));
  if(platform==='win32'){
    const windowsTerminal=findTerminal({powershell,runProcess,environment});
    const commands=launches.map(({plan,encoded})=>({plan,...windowsCommand({windowsTerminal,powershell,agent:plan.agent,encoded,nodeExecutable})}));
    for(const {plan,file,args} of commands){
      const result=runProcess(file,args,{encoding:'utf8',windowsHide:false,env:environment});
      if(result?.error||result?.status!==0)throw failure('SIMPLE_START_WINDOW_FAILED','Could not open the terminal for agent '+plan.agent+'. Earlier agents may already be open.');
      log('Opened '+plan.agent+' / '+plan.cli+' in a new Windows Terminal window.');
    }
    return {windows:commands.length};
  }
  // Terminal.app runs a file. The .command file holds the project and Node paths single-quoted for the POSIX shell
  // (cd, exec) and the launch data as base64; the AppleScript holds only the quoted, escaped .command path.
  const directory=path.join(root,'.workflow','runtime','start',runId);
  await mkdir(directory,{recursive:true,mode:0o700});
  for(const {plan,encoded} of launches){
    const commandPath=path.join(directory,plan.agent+'.command');
    await writeFile(commandPath,macCommandScript({root,nodeExecutable,encoded}),{mode:0o700});
    await chmod(commandPath,0o700);
    const result=runProcess('/usr/bin/osascript',['-e',macAppleScript(commandPath)],{encoding:'utf8',timeout:15000,shell:false,env:environment});
    if(result?.error||result?.status!==0)throw failure('SIMPLE_START_WINDOW_FAILED','Could not open Terminal for agent '+plan.agent+'. Earlier agents may already be open.');
    log('Opened '+plan.agent+' / '+plan.cli+' in a new Terminal window.');
  }
  return {windows:launches.length};
}

/** Runs inside the new window: starts the CLI without a shell and returns its exit code. */
export function runWindow(encoded,{spawnProcess=spawn,environment=childEnvironment(),signals=process,platform=process.platform,log=message=>console.error(message)}={}){
  let launch;
  try{launch=decodeLaunch(encoded);}catch{log('Invalid start window data. Close this window and run node workflow.mjs start again.');return Promise.resolve(1);}
  // Ctrl+C belongs to the interactive CLI; this helper only waits for it.
  const ignored=platform==='win32'?['SIGINT','SIGBREAK']:['SIGINT'],ignore=()=>{};
  for(const name of ignored)signals.on(name,ignore);
  return new Promise(resolve=>{
    let settled=false;
    const finish=code=>{if(settled)return;settled=true;for(const name of ignored)signals.off(name,ignore);resolve(code);};
    const failed=()=>{log('Could not start the official '+CLI_NAMES[launch.cli]+' ('+launch.executable+'). Check it with node workflow.mjs doctor, then run node workflow.mjs start again.');finish(1);};
    let child;
    try{child=spawnProcess(launch.executable,launch.args,{cwd:launch.cwd,stdio:'inherit',shell:false,windowsHide:false,env:environment});}catch{failed();return;}
    child.once('error',failed);
    child.once('exit',code=>finish(Number.isInteger(code)?code:1));
  });
}

async function invokedDirectly(){
  if(!process.argv[1])return false;
  // realpath: macOS reports /var paths as /private/var.
  try{return await realpath(process.argv[1])===await realpath(fileURLToPath(import.meta.url));}catch{return false;}
}
if(process.argv[2]==='window'&&await invokedDirectly()){
  if(process.argv.length!==4){console.error('Use node workflow.mjs start; this helper only runs inside the windows it opens.');process.exitCode=2;}
  else process.exitCode=await runWindow(process.argv[3]);
}
`;
}
