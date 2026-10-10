/** Source copied into each ZIP. No persistent local connector is installed. */
export function getLauncherSource() {
  return String.raw`#!/usr/bin/env node
import {readFile, mkdir, writeFile, chmod} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const help = argv.length === 0 || argv.includes('--help');
const quotePS = value => "'" + value.replaceAll("'", "''") + "'";
const quoteSH = value => "'" + value.replaceAll("'", "'\\''") + "'";
const encodePS = source => Buffer.from(source, 'utf16le').toString('base64');

if (help) {
  console.log('Workflow Studio\n\n  node workflow.mjs start\n  node workflow.mjs start --dry-run\n  node workflow.mjs run --request-file FILE [--workflow ID] [--dry-run]\n  node workflow.mjs resume RUN_ID --answer-file FILE\n  node workflow.mjs resume RUN_ID --retry\n  node workflow.mjs status [RUN_ID]\n\nNode.js 20+ and installed, signed-in official CLIs are required.');
  process.exit(0);
}
if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node.js 20 or newer is required.');
const taskCommand = ['run','resume','status'].includes(argv[0]);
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
    const prompt = 'Read ' + startup + ' first. Follow its startup-only instructions. Read the actual project documents and your assigned instructions. Do not implement, test, review, create branches, or resume work on startup.';
    plans.push({agent:agent.id, cli:agent.cli, cwd:root, startup, args:[prompt]});
  }
  if (dryRun) {
    console.log(JSON.stringify({mode:'dry-run',platform:process.platform,workflowId:workflow.id,primaryAgent:workflow.primaryAgent,plans}, null, 2));
    return;
  }
  if (!['win32', 'darwin'].includes(process.platform)) throw new Error('This MVP launcher supports Windows and macOS. Linux terminal launching is not included yet.');

  // Resolve every CLI before launching any window. No installation or login is automated.
  for (const plan of plans) {
    if (process.platform === 'win32') {
      const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command', '$ErrorActionPreference="Stop"; $c=Get-Command ' + quotePS(plan.cli) + ' -CommandType Application -ErrorAction Stop | Where-Object { $_.Extension -in @(".exe",".cmd",".bat") } | Select-Object -First 1; if (!$c) { throw "No Windows CLI executable found" }; $c.Source'], {encoding:'utf8',windowsHide:true});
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
  for (const plan of plans) {
    if (process.platform === 'win32') {
      // JSON is data; no project name, instructions, or user content is evaluated as shell source.
      const data = Buffer.from(JSON.stringify(plan), 'utf8').toString('base64');
      const childSource = '$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); ' +
        'if ($env:TERM -eq "dumb") { Remove-Item Env:TERM }; ' +
        '$p=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(' + quotePS(data) + '))|ConvertFrom-Json; ' +
        '$Host.UI.RawUI.WindowTitle="Workflow Studio / "+$p.agent+" / "+$p.cli; ' +
        'Set-Location -LiteralPath $p.cwd; Write-Host ("Starting agent "+$p.agent+" with "+$p.cli); ' +
        '$agentArgs=@($p.args); & $p.executable @agentArgs; ' +
        'if ($LASTEXITCODE -ne 0) { Write-Host ("CLI exited with code "+$LASTEXITCODE) }';
      const encoded = encodePS(childSource);
      const hostSource = '$p=Start-Process -FilePath powershell.exe -WindowStyle Normal -ArgumentList @("-NoProfile","-NoExit","-EncodedCommand",' + quotePS(encoded) + ') -PassThru; $p.Id';
      const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand',encodePS(hostSource)], {encoding:'utf8',windowsHide:true});
      if (result.status !== 0) throw new Error('Could not open the terminal for agent ' + plan.agent + '. Earlier agents may already be open.');
      plan.terminalPid = Number(result.stdout.trim());
    } else {
      const commandPath = path.join(runDir, plan.agent + '.command');
      const content = '#!/bin/zsh\ncd -- ' + quoteSH(root) + ' || exit 1\n' + quoteSH(plan.executable) + ' ' + plan.args.map(quoteSH).join(' ') + '\n';
      await writeFile(commandPath, content, {mode:0o700});
      await chmod(commandPath, 0o700);
      const result = spawnSync('/usr/bin/open', ['-a','Terminal',commandPath], {encoding:'utf8'});
      if (result.status !== 0) throw new Error('Could not open Terminal for agent ' + plan.agent + '. Earlier agents may already be open.');
    }
    console.log('Opened ' + plan.agent + ' / ' + plan.cli + (plan.terminalPid ? ' / terminal PID ' + plan.terminalPid : ''));
  }
  await writeFile(path.join(runDir, 'launch.json'), JSON.stringify({runId,workflowId:workflow.id,plans},null,2));
  console.log('Startup instructions delivered. Complete any native CLI trust or login prompts in each window.');
  console.log(workflow.handoff?.enabled ? 'After your request, task-scoped CLI sessions follow the configured handoff stages. No background connector is installed.' : 'Automatic handoff is off for this workflow. Configure its stages in the web builder to enable it.');
}

if (taskCommand) {
  try { const {runCommand} = await import('./.workflow/lib/handoff.mjs'); await runCommand({root,argv}); }
  catch (error) { console.error('Workflow task failed: ' + error.message); process.exitCode=1; }
} else main().catch(error => {console.error('Workflow start failed: ' + error.message);process.exitCode=1;});
`;
}
