/** Source copied into each ZIP. No persistent local connector is installed. */
export function getLauncherSource() {
  return String.raw`#!/usr/bin/env node
import {readFile, mkdir, writeFile, chmod} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {resolveCodexCommand,prepareNativeSessions,saveNativeSessions,childEnvironment,acquireStartupLock} from './.workflow/lib/native-codex.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const help = argv.length === 0 || argv.includes('--help');
const quotePS = value => "'" + value.replaceAll("'", "''") + "'";
const quoteSH = value => "'" + value.replaceAll("'", "'\\''") + "'";
const encodePS = source => Buffer.from(source, 'utf16le').toString('base64');
const powershell=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const childEnv=childEnvironment();

if (help) {
  console.log('Workflow Studio\n\n  node workflow.mjs start\n  node workflow.mjs start --dry-run\n  node workflow.mjs run --request-file FILE [--workflow ID] [--dry-run] [--detach]\n  node workflow.mjs resume RUN_ID --answer-file FILE [--detach]\n  node workflow.mjs resume RUN_ID --retry [--detach]\n  node workflow.mjs status [RUN_ID]\n\nInside an agent CLI use --detach, then finish that turn so its native session can accept the workflow stage. Node.js 20+ and installed, signed-in official CLIs are required.');
  process.exit(0);
}
if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node.js 20 or newer is required.');
const taskCommand = ['run','resume','status','sync'].includes(argv[0]);
if (!taskCommand && (argv[0] !== 'start' || argv.some(arg => !['start', '--dry-run'].includes(arg)))) throw new Error('Use: node workflow.mjs --help');

async function main() {
  const config = JSON.parse(await readFile(path.join(root, '.workflow', 'project.json'), 'utf8'));
  if (![1,2].includes(config.schemaVersion)) throw new Error('Unsupported project configuration version.');
  const workflow = config.workflows?.find(item => item.id === config.defaultWorkflowId);
  if (!workflow || !/^[a-z][a-z0-9-]{0,63}$/.test(workflow.id)) throw new Error('Invalid default workflow.');
  const agents = workflow.agents?.filter(agent => agent.enabled);
  if (!agents?.length || agents.length > 2 || new Set(agents.map(agent => agent.id)).size !== agents.length || !agents.some(agent => agent.id === workflow.primaryAgent)) throw new Error('Invalid agent selection or primary agent.');
  const plans = [];
  for (const agent of agents) {
    if (!['A', 'B'].includes(agent.id) || !['codex', 'claude'].includes(agent.cli)) throw new Error('Unsupported agent or CLI.');
    const startup = '.workflow/workflows/' + workflow.id + '/START-' + agent.id + '.md';
    await readFile(path.join(root, startup), 'utf8');
    const prompt = 'Read ' + startup + ' first. Follow its startup-only instructions. Read the actual project documents and your assigned instructions. Do not implement, test, review, create branches, or resume work on startup. Respond in the language used by the project instructions.' + (process.platform === 'win32' ? ' These documents are UTF-8. To prevent Korean text corruption in Windows shell output, read them with Node.js fs.readFileSync(path, "utf8"), JSON-stringify the content, and escape non-ASCII characters as Unicode sequences before printing. Read the decoded JSON text as the document; do not rewrite files or change system encoding settings.' : '');
    plans.push({agent:agent.id, cli:agent.cli, cwd:root, startup, args:[prompt]});
  }
  if (dryRun) {
    console.log(JSON.stringify({mode:'dry-run',platform:process.platform,workflowId:workflow.id,primaryAgent:workflow.primaryAgent,plans}, null, 2));
    return;
  }
  if (!['win32', 'darwin'].includes(process.platform)) throw new Error('This MVP launcher supports Windows and macOS. Linux terminal launching is not included yet.');
  const releaseStartup=await acquireStartupLock(root);
  try {
  let windowsTerminal;
  if(process.platform==='win32'){
    const found=spawnSync(powershell,['-NoProfile','-NonInteractive','-Command','(Get-Command wt.exe -CommandType Application -ErrorAction Stop).Source'],{encoding:'utf8',windowsHide:true,env:childEnv});
    if(found.status!==0||!found.stdout.trim())throw new Error('Windows Terminal (wt.exe) is required to open the native A/B CLI windows. Install Windows Terminal and retry.');
    windowsTerminal=found.stdout.trim();
  }

  // Resolve every CLI before launching any window. No installation or login is automated.
  for (const plan of plans) {
    if(plan.cli==='codex'){const command=await resolveCodexCommand();plan.executable=command.file;plan.prefix=command.prefix;continue;}
    if (process.platform === 'win32') {
      const result = spawnSync(powershell, ['-NoProfile','-NonInteractive','-Command', '$ErrorActionPreference="Stop"; $c=Get-Command ' + quotePS(plan.cli) + ' -CommandType Application -ErrorAction Stop | Where-Object { $_.Extension -in @(".exe",".cmd",".bat") } | Select-Object -First 1; if (!$c) { throw "No Windows CLI executable found" }; $c.Source'], {encoding:'utf8',windowsHide:true,env:childEnv});
      if (result.status !== 0 || !result.stdout.trim()) throw new Error(plan.cli + ' CLI was not found on PATH. Install and sign in to the official CLI, then retry. No agent was launched.');
      plan.executable = result.stdout.trim().split(/\r?\n/).at(-1);
    } else {
      const result = spawnSync('/bin/zsh', ['-lc','command -v ' + quoteSH(plan.cli)], {encoding:'utf8'});
      if (result.status !== 0 || !result.stdout.trim()) throw new Error(plan.cli + ' CLI was not found on PATH. Install and sign in to the official CLI, then retry. No agent was launched.');
      plan.executable = result.stdout.trim().split(/\r?\n/).at(-1);
    }
  }

  const runId = Date.now().toString(36) + '-' + process.pid;
  const runDir = path.join(root, '.workflow', 'runtime', runId);
  await mkdir(runDir, {recursive:true});
  const codexPlan=plans.find(plan=>plan.cli==='codex');
  const native=codexPlan?await prepareNativeSessions({root,config,workflow,startupLockHeld:true,command:{file:codexPlan.executable,prefix:codexPlan.prefix||[]}}):null;
  for (const plan of plans) {
    if(plan.cli==='codex'){const session=native.metadata.agents.find(item=>item.agent===plan.agent);plan.threadId=session.threadId;plan.args=[...(plan.prefix||[]),'--remote',native.metadata.endpoint.url,'resume',session.threadId,...plan.args];}
    if (process.platform === 'win32') {
      // JSON is data; no project name, instructions, or user content is evaluated as shell source.
      plan.receiptPath=path.join(runDir,plan.agent+'-terminal.json');
      const data = Buffer.from(JSON.stringify(plan), 'utf8').toString('base64');
      const childSource = '$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); ' +
        'if ($env:TERM -eq "dumb") { Remove-Item Env:TERM }; ' +
        '$p=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(' + quotePS(data) + '))|ConvertFrom-Json; ' +
        '$Host.UI.RawUI.WindowTitle="Workflow Studio / "+$p.agent+" / "+$p.cli; ' +
        'Set-Location -LiteralPath $p.cwd; Write-Host ("Starting agent "+$p.agent+" with "+$p.cli); ' +
        '[System.IO.File]::WriteAllText($p.receiptPath,(@{pid=$PID;agent=$p.agent;startedAt=[DateTime]::UtcNow.ToString("o");processStartedTicks=([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString())}|ConvertTo-Json),[System.Text.UTF8Encoding]::new($false)); ' +
        '$agentArgs=@($p.args); & $p.executable @agentArgs; ' +
        'exit $LASTEXITCODE';
      const encoded = encodePS(childSource);
      const result = spawnSync(windowsTerminal,['-w','new','new-tab','--title','Workflow '+plan.agent,powershell,'-NoProfile','-EncodedCommand',encoded],{encoding:'utf8',windowsHide:false,env:childEnv});
      if (result.status !== 0) throw new Error('Could not open the terminal for agent ' + plan.agent + '. Earlier agents may already be open.');
      const deadline=Date.now()+10000;
      while(Date.now()<deadline){try{const receipt=JSON.parse(await readFile(plan.receiptPath,'utf8'));if(receipt.agent===plan.agent&&Number.isInteger(receipt.pid)&&/^[0-9]+$/.test(receipt.processStartedTicks||'')){plan.terminalPid=receipt.pid;plan.terminalStartedTicks=receipt.processStartedTicks;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
      if(!plan.terminalPid)throw new Error('The Windows Terminal window did not acknowledge startup for '+plan.agent+'. Inspect the opened window before retrying.');
    } else {
      const commandPath = path.join(runDir, plan.agent + '.command');
      const content = '#!/bin/zsh\ncd -- ' + quoteSH(root) + ' || exit 1\n' + quoteSH(plan.executable) + ' ' + plan.args.map(quoteSH).join(' ') + '\n';
      await writeFile(commandPath, content, {mode:0o700});
      await chmod(commandPath, 0o700);
      const result = spawnSync('/usr/bin/open', ['-a','Terminal',commandPath], {encoding:'utf8'});
      if (result.status !== 0) throw new Error('Could not open Terminal for agent ' + plan.agent + '. Earlier agents may already be open.');
    }
    if(plan.cli==='codex'){const session=native.metadata.agents.find(item=>item.agent===plan.agent);session.terminalPid=plan.terminalPid||null;session.terminalStartedTicks=plan.terminalStartedTicks||null;session.startupStatus='requested_in_native_cli';await saveNativeSessions(root,native.metadata);}
    console.log('Opened ' + plan.agent + ' / ' + plan.cli + (plan.terminalPid ? ' / terminal PID ' + plan.terminalPid : ''));
  }
  await writeFile(path.join(runDir, 'launch.json'), JSON.stringify({runId,workflowId:workflow.id,plans},null,2));
  console.log('Startup instructions delivered. Complete any native CLI trust or login prompts in each window.');
  console.log(workflow.handoff?.enabled ? 'Codex stages run in these same visible native CLI sessions after your request. Use --detach from a CLI turn. No custom background connector is installed.' : 'Automatic handoff is off for this workflow. Configure its stages in the web builder to enable it.');
  if(plans.some(plan=>plan.cli==='claude'))console.log('Claude task execution is supported, but linking its work into the visible startup window is not supported in this version.');
  } finally {await releaseStartup();}
}

if (taskCommand) {
  let reporter;
  try {
    const {runCommand,loadRunSnapshot} = await import('./.workflow/lib/handoff.mjs');
    if(argv[0]!=='status'&&!argv.includes('--detach')&&!argv.includes('--dry-run')){
      if(argv[0]==='sync'&&(argv.length>2||argv.some(item=>item.startsWith('--'))))throw new Error('Use node workflow.mjs sync [RUN_ID].');
      const snapshot=argv[0]==='resume'||(argv[0]==='sync'&&argv[1])?await loadRunSnapshot({root,runId:argv[1]}):null;
      const config=snapshot?.config||JSON.parse(await readFile(path.join(root,'.workflow/project.json'),'utf8'));
      const {createRunReporter}=await import('./.workflow/lib/reporter.mjs');reporter=createRunReporter({root,config});
      const workflowIndex=argv.indexOf('--workflow');await reporter.preflight({workflowId:snapshot?.workflow.id||(workflowIndex>=0?argv[workflowIndex+1]:undefined)});
    }
    if(argv[0]==='sync'){await reporter.flush();console.log('Pending web events synchronized. No workflow stage was executed.');}
    else await runCommand({root,argv,onEvent:reporter?event=>reporter.report(event):undefined});
  }
  catch (error) { if(process.connected)process.send({type:'workflow_failed',error:error.message});console.error('Workflow task failed: ' + error.message); process.exitCode=1; }
  finally {if(reporter)try{await reporter.flush();}catch(error){console.error('Web synchronization is incomplete. Local events are preserved: '+error.message);process.exitCode=1;}}
} else main().catch(error => {console.error('Workflow start failed: ' + error.message);process.exitCode=1;});
`;
}
