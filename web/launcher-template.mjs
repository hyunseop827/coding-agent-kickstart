// The stage-2 help line, unchanged since automatic handoff and web records moved to stage 2.
const STAGE_TWO_HELP = String.raw`  console.log('Workflow Studio\n\n  node workflow.mjs doctor [--workflow ID] [--json]\n  node workflow.mjs context --agent A|B [--workflow ID]\n  node workflow.mjs start [--workflow ID] [--dry-run]\n  node workflow.mjs run --request-file FILE [--workflow ID] [--dry-run] [--detach]\n  node workflow.mjs resume RUN_ID --answer-file FILE [--detach]\n  node workflow.mjs resume RUN_ID --retry [--detach]\n  node workflow.mjs status [RUN_ID]\n  node workflow.mjs sync [RUN_ID]\n  node workflow.mjs connect --token-file FILE\n  node workflow.mjs connect --client-id REGISTERED_ID --redirect-uri LOOPBACK_URL\n\nContext reads assigned UTF-8 documents as ASCII-escaped JSON; it never starts sessions or creates helper files. Doctor only checks local preparation; it does not start sessions, log in, install CLIs, or prove AI execution. Web reporting is optional. Use the same --workflow ID for start and run; this does not change the saved default.\nstart opens one new terminal window per enabled agent and runs its official CLI interactively with a first prompt to read its documents; it needs no specific CLI version and keeps no session records or lock. Running it again opens new windows. Only a workflow with automatic handoff on binds native sessions at start; there, inside an agent CLI use run or resume with --detach, then finish that turn so its native session can accept the workflow stage. Node.js 20+ and installed, signed-in official CLIs are required.');`;
// A stage-1 ZIP lists only its own commands and says once that the stage-2 ones are not used.
const STAGE_ONE_HELP = String.raw`  console.log('Workflow Studio\n\n  node workflow.mjs doctor [--workflow ID] [--json]\n  node workflow.mjs context --agent A|B [--workflow ID]\n  node workflow.mjs start [--workflow ID] [--dry-run]\n\nContext reads assigned UTF-8 documents as ASCII-escaped JSON; it never starts sessions or creates helper files. Doctor only checks local preparation; it does not start sessions, log in, install CLIs, or prove AI execution. Use the same --workflow ID for doctor and start; this does not change the saved default.\nstart opens one new terminal window per enabled agent and runs its official CLI interactively with a first prompt to read its documents; it needs no specific CLI version and keeps no session records or lock. Running it again opens new windows. After start, ask each agent directly in its window. Node.js 20+ and installed, signed-in official CLIs are required.\n\nThis is a stage-1 ZIP: automatic handoff and web records are stage-2 features, so run, resume, status, sync and connect are not used here.\n이 ZIP은 1단계 구성이라 자동 인계·웹 기록(2단계)을 쓰지 않습니다. start 뒤에는 각 담당의 창에 직접 요청하세요.');`;
// In a stage-1 ZIP the stage-2 commands only say so: no runner, outbox, log or connection file.
// Exit status as before: status and sync alone succeed with nothing to show or send (0);
// a named run, an invalid option, run, resume and connect did not do what was asked (1).
const STAGE_ONE_COMMANDS = String.raw`// Stage-1 ZIP: automatic handoff and web records are stage-2 features, so their commands only explain that.
if(['run','resume','status','sync','connect'].includes(argv[0])){
  const result={run:['no workflow run was started','작업을 시작하지 않았습니다'],resume:['no run was resumed','재개할 실행이 없습니다'],status:['there are no automatic handoff runs to show','표시할 자동 인계 실행이 없습니다'],sync:['nothing was sent to the web','웹으로 보낸 것이 없습니다'],connect:['there is no web connection to set up','연결할 웹 기록이 없습니다']}[argv[0]];
  const message=argv[0]+' is a stage-2 command (automatic handoff and web records). This stage-1 ZIP does not use them, so '+result[0]+'.\n이 ZIP은 1단계 구성이라 자동 인계·웹 기록을 쓰지 않으므로 '+result[1]+'. 할 일은 각 담당의 창에 직접 요청하세요.';
  if(argv.length===1&&['status','sync'].includes(argv[0])){console.log(message);process.exit(0);}
  console.error(message);process.exit(1);
}
`;

/** Source copied into each ZIP. No persistent local connector is installed.
 * stageOne (web/package.mjs isStageOnePackage: automatic handoff off in every workflow and no
 * web records) only changes the help and answers the stage-2 commands with a short note;
 * otherwise the source is the stage-2 launcher unchanged. */
export function getLauncherSource({stageOne=false}={}) {
  return String.raw`#!/usr/bin/env node
import {readFile, mkdir, writeFile, chmod} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {resolveCodexCommand,prepareNativeSessions,saveNativeSessions,childEnvironment,acquireStartupLock} from './.workflow/lib/native-codex.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const help = argv.length === 0 || (argv.length===1&&argv[0]==='--help') || (argv.length===2&&['start','doctor','context','run','resume','status','sync','connect'].includes(argv[0])&&argv[1]==='--help');
const quotePS = value => "'" + value.replaceAll("'", "''") + "'";
const quoteSH = value => "'" + value.replaceAll("'", "'\\''") + "'";
const encodePS = source => Buffer.from(source, 'utf16le').toString('base64');
const powershell=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const childEnv=childEnvironment();

if (help) {
${stageOne?STAGE_ONE_HELP:STAGE_TWO_HELP}
  console.log('\nStart models: --model-a ID --model-b ID --no-model-prompt\nIn an interactive terminal, start asks for each enabled agent model. Enter keeps the saved value; default (or menu 0) uses that CLI\'s existing default. Explicit model flags skip that agent\'s question. Noninteractive and dry-run starts use flags, then web defaults, then CLI defaults without prompting. This changes only the new project sessions, not project.json or global CLI settings.');
  process.exit(0);
}
${stageOne?STAGE_ONE_COMMANDS:''}if (argv[0]!=='doctor'&&Number(process.versions.node.split('.')[0]) < 20) {console.error('Node.js 20 or newer is required.');process.exit(1);}
const taskCommand = ['run','resume','status','sync'].includes(argv[0]);
const connectCommand=argv[0]==='connect';
let preparation,preparationModule;
if (!taskCommand && !connectCommand) {
  if(!['start','doctor','context'].includes(argv[0])){console.error('Invalid command or options. Use: node workflow.mjs --help');process.exit(2);}
  try{preparationModule=await import('./.workflow/lib/doctor.mjs');}
  catch{console.error('Workflow preparation module is missing or invalid. Restore the generated ZIP.');process.exit(1);}
  try{preparation=preparationModule.parsePreparationOptions(argv);}
  catch{console.error('Invalid command or options. Use: node workflow.mjs --help');process.exit(2);}
}

const launchModelNote=(model,source)=>'\nLaunch model selection for this session: '+(model||'inherit the official CLI default')+'. Source: '+source+'. The documents show WEB DEFAULTS, which may differ from this launch selection. When explaining the assignment distinguish the launch selection from the saved web default. Do not claim an actual resolved model from the web document; the official CLI reports the model in use. Do not switch models during startup or workflow stages.';
async function loadSimpleStart(){
  try{return await import('./.workflow/lib/simple-start.mjs');}
  catch{throw new Error('The start helper .workflow/lib/simple-start.mjs is missing or invalid. Restore the generated ZIP.');}
}

async function main() {
  const {loadPreparationConfiguration,inspectSavedSessionBindings,selectStartupModels,assertNoActiveStartupBindings}=preparationModule;
  const {config,workflow}=await loadPreparationConfiguration({root,workflowId:preparation.workflowId});
  // Automatic handoff delivers stages into native sessions bound here. Without it, simple start
  // only opens each official CLI interactively with its first prompt (no version pin or records).
  const simple=workflow.handoff?.enabled===true?null:await loadSimpleStart();
  const agents = workflow.agents?.filter(agent => agent.enabled);
  if (!agents?.length || agents.length > 2 || new Set(agents.map(agent => agent.id)).size !== agents.length || !agents.some(agent => agent.id === workflow.primaryAgent)) throw new Error('Invalid agent selection or primary agent.');
  let modelSelection=await selectStartupModels({workflow,overrides:preparation.modelOverrides});
  const plans = [];
  for (const agent of agents) {
    if (!['A', 'B'].includes(agent.id) || !['codex', 'claude'].includes(agent.cli)) throw new Error('Unsupported agent or CLI.');
    const startup = '.workflow/workflows/' + workflow.id + '/START-' + agent.id + '.md';
    await readFile(path.join(root, startup), 'utf8');
    const contextCommand='node workflow.mjs context --agent '+agent.id+' --workflow '+workflow.id;
    const prompt = 'Run this exact read-only document command from the project root:\n'+contextCommand+'\nIt returns your assigned START document '+startup+', shared project and workflow documents, your own instructions, and existing root project instructions as ASCII-escaped JSON. Read the decoded JSON content and follow the START document startup-only instructions. Do not create helper scripts, temporary reader files, or rewritten document files. Do not change shell or system encoding settings. You may read other relevant project files using read-only tools. Do not implement, test, review, create branches, or resume work on startup. Respond in the language used by the project instructions.';
    plans.push({agent:agent.id, cli:agent.cli, model:modelSelection.models[agent.id],modelSource:modelSelection.sources[agent.id],cwd:root, startup, args:[prompt]});
  }
  if(simple){
    if(preparation.dryRun){console.log(JSON.stringify(simple.dryRunPlan({platform:process.platform,config,workflow,plans:plans.map(plan=>({...plan,prompt:plan.args[0]+launchModelNote(plan.model,plan.modelSource)}))}),null,2));return;}
    if (!['win32', 'darwin'].includes(process.platform)) throw new Error('This MVP launcher supports Windows and macOS. Linux terminal launching is not included yet.');
  }else{
  const bindingChecks=await inspectSavedSessionBindings({root,config,workflow});
  if (preparation.dryRun) {
    console.log(JSON.stringify({mode:'dry-run',startMode:'native',platform:process.platform,workflowId:workflow.id,defaultWorkflowId:config.defaultWorkflowId,primaryAgent:workflow.primaryAgent,plans,bindingChecks,notice:'This plan does not test CLI availability, authentication, or native sessions. Use the same --workflow ID for run; the saved default is unchanged.'}, null, 2));
    return;
  }
  for(const check of bindingChecks.filter(item=>item.status==='warning'))console.warn(check.message);
  if (!['win32', 'darwin'].includes(process.platform)) throw new Error('This MVP launcher supports Windows and macOS. Linux terminal launching is not included yet.');
  await assertNoActiveStartupBindings({root});
  }
  // Resolve every CLI before model selection or launching any window.
  const claude=!simple&&plans.some(plan=>plan.cli==='claude')?await import('./.workflow/lib/native-claude.mjs'):null;
  for(const plan of plans){
    const command=simple?await simple.resolveCliCommand(plan.cli):plan.cli==='codex'?await resolveCodexCommand():await claude.resolveClaudeCommand();
    plan.executable=command.file;plan.prefix=command.prefix;
  }
  if(preparation.modelPrompt&&process.stdin.isTTY&&process.stdout.isTTY){
    const catalogs={claude:['sonnet','opus','haiku']};
    const codexModelPlan=plans.find(plan=>plan.cli==='codex'&&!Object.hasOwn(preparation.modelOverrides,plan.agent));
    if(codexModelPlan){
      const catalog=preparationModule.readStartupModelCatalog({root,command:{file:codexModelPlan.executable,prefix:codexModelPlan.prefix}});
      catalogs.codex=catalog.models;
      console.log(catalog.available?'Codex 공식 모델 목록을 읽었습니다. 목록 표시는 계정 사용 권한이나 잔여 사용량을 보장하지 않습니다.':'Codex 모델 목록을 읽지 못했습니다. 저장값을 유지하거나 공식 CLI에서 확인한 모델 ID를 입력할 수 있습니다.');
    }
    const {createInterface}=await import('node:readline/promises');
    const input=createInterface({input:process.stdin,output:process.stdout});
    const abort=new AbortController();
    const cancel=()=>abort.abort(new Error('Model selection cancelled. No CLI windows were opened.'));
    input.once('SIGINT',cancel);input.once('close',cancel);
    try{
      modelSelection=await selectStartupModels({workflow,overrides:preparation.modelOverrides,interactive:true,catalogs,display:message=>console.log(message),ask:prompt=>input.question(prompt,{signal:abort.signal})});
    }finally{input.removeListener('SIGINT',cancel);input.removeListener('close',cancel);input.close();}
  }
  for(const plan of plans){
    plan.model=modelSelection.models[plan.agent];plan.modelSource=modelSelection.sources[plan.agent];
    plan.args[0]+=launchModelNote(plan.model,plan.modelSource);
  }
  console.log('선택한 모델: '+plans.map(plan=>plan.agent+' / '+plan.cli+' / '+(plan.model||'CLI 기본 모델')).join(', '));
  console.log('모델 접근은 각 공식 CLI의 계정과 정책에 따라 확인됩니다. 프로젝트 설정과 전역 모델 기본값은 변경하지 않습니다.');
  if(simple){
    await simple.openSimpleWindows({root,plans:plans.map(plan=>({agent:plan.agent,cli:plan.cli,executable:plan.executable,prefix:plan.prefix,model:plan.model,prompt:plan.args[0]})),log:message=>console.log(message)});
    console.log('각 창의 공식 CLI에 첫 지시로 문서 읽기를 전달했습니다. 신뢰·로그인·명령 실행 확인이 나타나면 그 창에서 진행하세요.');
    console.log('자동 인계가 꺼져 있습니다. 할 일은 각 담당의 창에 직접 요청하세요. 세션 기록과 시작 잠금은 만들지 않습니다.');
    console.log('start를 다시 실행하면 새 창이 열리고 기존 창은 확인하거나 닫지 않습니다. 다 쓴 창은 CLI를 종료(/exit)한 뒤 직접 닫으세요.');
    return;
  }
  const releaseStartup=await acquireStartupLock(root);
  try {
  await assertNoActiveStartupBindings({root});
  let windowsTerminal;
  if(process.platform==='win32'){
    const found=spawnSync(powershell,['-NoProfile','-NonInteractive','-Command','(Get-Command wt.exe -CommandType Application -ErrorAction Stop).Source'],{encoding:'utf8',windowsHide:true,env:childEnv});
    if(found.status!==0||!found.stdout.trim())throw new Error('Windows Terminal (wt.exe) is required to open the native A/B CLI windows. Install Windows Terminal and retry.');
    windowsTerminal=found.stdout.trim();
  }

  const runId = Date.now().toString(36) + '-' + process.pid;
  const runDir = path.join(root, '.workflow', 'runtime', runId);
  await mkdir(runDir, {recursive:true});
  for(const plan of plans.filter(item=>item.cli==='claude')){
    const agent=agents.find(item=>item.id===plan.agent);
    const prepared=await claude.prepareClaudeLaunch({root,config,workflow,agent,modelAssignments:modelSelection.models,command:{file:plan.executable,prefix:plan.prefix||[]}});
    plan.sessionId=prepared.sessionId;plan.env=prepared.env;plan.args=[...(plan.prefix||[]),...prepared.args,...plan.args];
  }
  const codexPlan=plans.find(plan=>plan.cli==='codex');
  const native=codexPlan?await prepareNativeSessions({root,config,workflow,modelAssignments:modelSelection.models,startupLockHeld:true,command:{file:codexPlan.executable,prefix:codexPlan.prefix||[]}}):null;
  const terminalLifecycle=await import('./.workflow/lib/terminal-lifecycle.mjs');
  for (const plan of plans) {
    if(plan.cli==='codex'){const session=native.metadata.agents.find(item=>item.agent===plan.agent);plan.threadId=session.threadId;plan.args=[...(plan.prefix||[]),...(plan.model?['--model',plan.model]:[]),'--remote',native.metadata.endpoint.url,'resume',session.threadId,...plan.args];}
    plan.receiptPath=path.join(runDir,plan.agent+'-terminal.json');
    plan.terminalControl=await terminalLifecycle.prepareTerminalHost({root,runDir,plan,config,workflow});
    plan.nodeExecutable=process.execPath;plan.hostModule=path.join(root,'.workflow/lib/terminal-lifecycle.mjs');
    if (process.platform === 'win32') {
      // JSON is data; no project name, instructions, or user content is evaluated as shell source.
      const data = Buffer.from(JSON.stringify(plan), 'utf8').toString('base64');
      const childSource = '$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); ' +
        'if ($env:TERM -eq "dumb") { Remove-Item Env:TERM }; ' +
        '$p=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(' + quotePS(data) + '))|ConvertFrom-Json; ' +
        'if ($p.env) { foreach ($item in $p.env.PSObject.Properties) { [Environment]::SetEnvironmentVariable($item.Name,[string]$item.Value,"Process") } }; ' +
        '$Host.UI.RawUI.WindowTitle="Workflow Studio / "+$p.agent+" / "+$p.cli; ' +
        'Set-Location -LiteralPath $p.cwd; Write-Host ("Starting agent "+$p.agent+" with "+$p.cli); ' +
        '[System.IO.File]::WriteAllText($p.receiptPath,(@{pid=$PID;agent=$p.agent;startedAt=[DateTime]::UtcNow.ToString("o");processStartedTicks=([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString())}|ConvertTo-Json),[System.Text.UTF8Encoding]::new($false)); ' +
        '& $p.nodeExecutable $p.hostModule host $p.terminalControl.descriptorPath; ' +
        'exit $LASTEXITCODE';
      const encoded = encodePS(childSource);
      const result = spawnSync(windowsTerminal,['-w','new','new-tab','--title','Workflow '+plan.agent,powershell,'-NoProfile','-EncodedCommand',encoded],{encoding:'utf8',windowsHide:false,env:childEnv});
      if (result.status !== 0) throw new Error('Could not open the terminal for agent ' + plan.agent + '. Earlier agents may already be open.');
      const deadline=Date.now()+10000;
      while(Date.now()<deadline){try{const receipt=JSON.parse(await readFile(plan.receiptPath,'utf8'));if(receipt.agent===plan.agent&&Number.isInteger(receipt.pid)&&/^[0-9]+$/.test(receipt.processStartedTicks||'')){plan.terminalPid=receipt.pid;plan.terminalStartedTicks=receipt.processStartedTicks;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
      if(!plan.terminalPid)throw new Error('The Windows Terminal window did not acknowledge startup for '+plan.agent+'. Inspect the opened window before retrying.');
    } else {
      const commandPath = path.join(runDir, plan.agent + '.command');
      const content = '#!/bin/zsh\ncd -- ' + quoteSH(root) + ' || exit 1\nexec ' + [plan.nodeExecutable,plan.hostModule,'host',plan.terminalControl.descriptorPath].map(quoteSH).join(' ') + '\n';
      await writeFile(commandPath, content, {mode:0o700});
      await chmod(commandPath, 0o700);
      const appleString=value=>'"'+value.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('\n','\\n').replaceAll('\r','\\r')+'"';
      const source='tell application "Terminal"\nactivate\nset ownTab to do script '+appleString('exec '+quoteSH(commandPath))+'\nset ownTTY to tty of ownTab\nrepeat with ownWindow in windows\nrepeat with candidate in tabs of ownWindow\nif tty of candidate is ownTTY then return (id of ownWindow as string) & linefeed & ownTTY\nend repeat\nend repeat\nerror "Could not identify new terminal tab"\nend tell';
      const result = spawnSync('/usr/bin/osascript', ['-e',source], {encoding:'utf8',timeout:15000,shell:false,env:childEnv});
      if (result.status !== 0) throw new Error('Could not open Terminal for agent ' + plan.agent + '. Earlier agents may already be open.');
      const [windowId,tty]=result.stdout.trim().split(/\r?\n/);
      await terminalLifecycle.recordMacTerminalTab({root,control:plan.terminalControl,windowId:Number(windowId),tty});
      const deadline=Date.now()+10000;
      while(Date.now()<deadline){try{const receipt=JSON.parse(await readFile(plan.receiptPath,'utf8'));if(receipt.agent===plan.agent&&Number.isInteger(receipt.pid)&&typeof receipt.processStartedTicks==='string'&&receipt.processStartedTicks){plan.terminalPid=receipt.pid;plan.terminalStartedTicks=receipt.processStartedTicks;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
      if(!plan.terminalPid)throw new Error('The new Terminal tab did not acknowledge startup for '+plan.agent+'. Inspect it before retrying.');
    }
    if(plan.cli==='codex'){const session=native.metadata.agents.find(item=>item.agent===plan.agent);session.terminalPid=plan.terminalPid;session.terminalStartedTicks=plan.terminalStartedTicks;session.terminalControl=plan.terminalControl;session.startupStatus='requested_in_native_cli';await saveNativeSessions(root,native.metadata);}
    if(plan.cli==='claude'){await claude.recordClaudeTerminal({root,agentId:plan.agent,terminalPid:plan.terminalPid,terminalStartedTicks:plan.terminalStartedTicks});await claude.recordClaudeTerminalControl({root,agentId:plan.agent,terminalControl:plan.terminalControl});}
    console.log('Opened ' + plan.agent + ' / ' + plan.cli + (plan.terminalPid ? ' / terminal PID ' + plan.terminalPid : ''));
  }
  await writeFile(path.join(runDir, 'launch.json'), JSON.stringify({runId,workflowId:workflow.id,modelSelection,plans},null,2));
  console.log('Startup instructions delivered. Complete any native CLI trust or login prompts in each window.');
  console.log(workflow.handoff?.enabled ? 'Workflow stages are delivered to the assigned official Claude or Codex sessions after your request. Use --detach from a CLI turn. No custom background connector is installed.' : 'Automatic handoff is off for this workflow. Configure its stages in the web builder to enable it.');
  } finally {await releaseStartup();}
}

if(preparation?.command==='context'){
  try{const context=await preparationModule.readAgentContext({root,workflowId:preparation.workflowId,agentId:preparation.agentId});console.log(preparationModule.asciiContextJson(context));}
  catch(error){const known=['CONTEXT_AGENT_INVALID','CONTEXT_AGENT_DISABLED','CONTEXT_TOO_LARGE','CONTEXT_DOCUMENT_UNREADABLE','CONTEXT_INVALID_UTF8','CONFIG_UNREADABLE','CONFIG_INVALID','WORKFLOW_INVALID','WORKFLOW_MISSING'];console.error('Workflow context failed: '+(known.includes(error.code)?error.message:'Could not read the assigned context documents.'));process.exitCode=1;}
}else if(preparation?.command==='doctor'){
  try{const report=await preparationModule.runDoctor({root,workflowId:preparation.workflowId});console.log(preparation.json?JSON.stringify(report,null,2):preparationModule.formatDoctorReport(report));process.exitCode=report.exitCode;}
  catch{console.error('Workflow doctor could not complete its read-only checks. No CLI output is included.');process.exitCode=1;}
}else if(connectCommand){
  try{
    const options={root,config:JSON.parse(await readFile(path.join(root,'.workflow','project.json'),'utf8'))};
    const seen=new Set();
    for(let index=1;index<argv.length;index++){
      const flag=argv[index];if(seen.has(flag))throw new Error('Duplicate connect option.');seen.add(flag);
      if(flag==='--register-client'){options.allowDynamicRegistration=true;continue;}
      if(!['--client-id','--redirect-uri','--token-file'].includes(flag)||!argv[index+1]||argv[index+1].startsWith('--'))throw new Error('Use: node workflow.mjs connect --token-file FILE (HTTPS) or --client-id REGISTERED_ID --redirect-uri LOOPBACK_URL (OAuth MCP)');
      options[{'--client-id':'clientId','--redirect-uri':'redirectUri','--token-file':'tokenFile'}[flag]]=argv[++index];
    }
    const portable=options.config.reporting?.transport==='https';
    if(portable&&(options.clientId||options.redirectUri||options.allowDynamicRegistration)||!portable&&options.tokenFile)throw new Error('Connection options must match the configured web transport.');
    const connect=portable?(await import('./.workflow/lib/https-reporter.mjs')).connectWorkflowHttps:(await import('./.workflow/lib/mcp-oauth.mjs')).connectWorkflowMcp;
    const result=await connect(options);console.log(JSON.stringify(result));
  }catch(error){console.error('Workflow connection failed: '+error.message);process.exitCode=1;}
} else if (taskCommand) {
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
    if(argv[0]==='sync'){const synced=await reporter.flush();console.log(synced.enabled===false?'Web records are off for this project (.workflow/project.json has no enabled reporting), so nothing was sent. No workflow stage was executed. To use the web dashboard, download a ZIP with web records selected and connect it.':'Pending web events synchronized. No workflow stage was executed.');}
    else await runCommand({root,argv,onEvent:reporter?event=>reporter.report(event):undefined});
  }
  catch (error) { if(process.connected)process.send({type:'workflow_failed',error:error.message});console.error('Workflow task failed: ' + error.message); process.exitCode=1; }
  finally {if(reporter)try{await reporter.flush();}catch(error){console.error('Web synchronization is incomplete. Local events are preserved: '+error.message);process.exitCode=1;}}
} else main().catch(error => {console.error('Workflow start failed: ' + error.message);process.exitCode=error.code==='USAGE'?2:1;});
`;
}
