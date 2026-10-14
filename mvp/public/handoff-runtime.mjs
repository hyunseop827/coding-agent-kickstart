/** A finite, user-requested task runner. It installs no service or custom daemon. */
export function getHandoffRuntimeSource() {
  return String.raw`import {readFile, writeFile, mkdir, rename, unlink, readdir, access, stat, realpath, open} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {validateHandoff, RESULT_SCHEMA} from './model.mjs';

const RUN_ID = /^[a-z0-9][a-z0-9-]{0,95}$/;
const clone = value => JSON.parse(JSON.stringify(value));
const stamp = () => new Date().toISOString();
const fail = message => { throw new Error(message); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; } };
const validModel = value => typeof value==='string'&&value===value.trim()&&/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/.test(value);
function selectedModels(workflow,assignments){
  if(assignments!==undefined&&(!assignments||typeof assignments!=='object'||Array.isArray(assignments)||Object.keys(assignments).some(id=>!workflow.agents.some(agent=>agent.enabled&&agent.id===id))))fail('Invalid saved model assignments.');
  return Object.fromEntries(workflow.agents.filter(agent=>agent.enabled).map(agent=>{
    if(assignments!==undefined&&!Object.hasOwn(assignments,agent.id))fail('Missing saved model assignment for '+agent.id+'.');
    const value=assignments===undefined?(agent.model||null):assignments[agent.id];
    if(value!==null&&!validModel(value))fail('Invalid saved model selection for '+agent.id+'.');
    return [agent.id,value];
  }));
}

export function validateAssignments(workflow) {
  const errors=[];
  if(!workflow||typeof workflow!=='object'||Array.isArray(workflow))return ['Workflow assignments must be an object.'];
  if(!Array.isArray(workflow.agents)||workflow.agents.length!==2)return ['Workflow assignments require exactly one A and one B.'];
  const ids=new Set();
  for(const agent of workflow.agents) {
    if(!agent||typeof agent!=='object'||Array.isArray(agent)){errors.push('Agent assignment must be an object.');continue;}
    if(!['A','B'].includes(agent.id)||ids.has(agent.id))errors.push('Agent assignment IDs must be unique A and B.');
    ids.add(agent.id);
    if(typeof agent.enabled!=='boolean')errors.push('Agent enabled must be a boolean.');
    if(!['codex','claude'].includes(agent.cli))errors.push('Agent CLI must be codex or claude; executable paths are not allowed.');
    if(agent.model!==undefined&&agent.model!==null&&agent.model!==''&&!validModel(agent.model))errors.push('Agent model must be a model ID of at most 160 characters.');
    if(agent.editMode!==undefined&&!['configured','project'].includes(agent.editMode))errors.push('Agent edit mode must be configured or project.');
    if(typeof agent.role!=='string'||agent.role.length>120||(agent.enabled===true&&!agent.role.trim()))errors.push('Enabled agent role must be nonempty text, at most 120 characters.');
    if(typeof agent.instructions!=='string'||agent.instructions.length>100000||(agent.enabled===true&&!agent.instructions.trim()))errors.push('Enabled agent instructions must be nonempty text, at most 100,000 characters.');
  }
  if(!['A','B'].includes(workflow.primaryAgent)||!workflow.agents.some(agent=>agent?.id===workflow.primaryAgent&&agent.enabled===true))errors.push('Primary agent must be an enabled A or B.');
  return errors;
}

export function validateResult(value) {
  const fields = ['status','summary','handoff','evidence','question'];
  if (!value || Array.isArray(value) || typeof value !== 'object' || Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value,key))) fail('Stage result must have exactly status, summary, handoff, evidence, question.');
  if (!['done','revise','needs_input'].includes(value.status)) fail('Invalid stage result status.');
  for (const key of ['summary','handoff','question']) if (typeof value[key] !== 'string') fail('Stage result ' + key + ' must be a string.');
  if (!value.summary.trim()) fail('Stage result summary is empty.');
  if (!Array.isArray(value.evidence) || value.evidence.some(item => typeof item !== 'string')) fail('Stage evidence must be an array of strings.');
  if (value.status === 'needs_input' && !value.question.trim()) fail('needs_input requires a question.');
  return clone(value);
}

export function parseCliResult(cli, text) {
  const parsed = JSON.parse(text);
  if (cli === 'claude') {
    if (parsed.is_error || (parsed.subtype && parsed.subtype !== 'success')) fail('Claude reported an unsuccessful result.');
    if(Array.isArray(parsed.permission_denials)&&parsed.permission_denials.length)fail('Claude reported denied permissions. The stage is not complete; inspect permissions and explicitly retry.');
    return validateResult(parsed.structured_output);
  }
  return validateResult(parsed);
}

export function buildCliPlan(cli, attemptDir, editMode='configured') {
  if(!['configured','project'].includes(editMode))fail('Invalid agent edit mode.');
  if (cli === 'codex') return {cli, args:['exec',...(editMode==='project'?['--sandbox','workspace-write']:[]),'--json','--output-schema',path.join(attemptDir,'result-schema.json'),'-o',path.join(attemptDir,'result.json'),'-']};
  if (cli === 'claude') return {cli, args:['-p',...(editMode==='project'?['--permission-mode','acceptEdits']:[]),'--output-format','json','--json-schema',JSON.stringify(RESULT_SCHEMA)]};
  fail('Unsupported CLI: ' + cli);
}

async function executable(file) {
  try { if (!(await stat(file)).isFile()) return false; await access(file, process.platform === 'win32' ? constants.F_OK : constants.X_OK); return true; } catch { return false; }
}

async function resolveCli(cli) {
  for (const entry of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const dir = entry.replace(/^"|"$/g,'');
    if (process.platform !== 'win32') { const file=path.resolve(dir,cli); if (await executable(file)) {const target=await realpath(file);return {file,prefix:[],wrapper:/\.(?:[cm]?js|sh)$/.test(target)};} continue; }
    const native = path.resolve(dir,cli+'.exe');
    if (await executable(native)) return {file:native,prefix:[]};
    // Official npm packages: invoke their JS entry directly, avoiding cmd.exe parsing
    // of schema, project paths, and prompts. Never evaluate a third-party shim.
    const shim = path.resolve(dir,cli+'.cmd');
    if (await executable(shim)) {
      const relative = cli === 'codex' ? ['@openai','codex','bin','codex.js'] : ['@anthropic-ai','claude-code','cli.js'];
      for(const modules of [path.join(dir,'node_modules'),path.resolve(dir,'..')]) {
        const entryFile = path.join(modules,...relative);
        try {
          if(!(await stat(entryFile)).isFile())continue;
          if(cli==='codex') {
            const triple=(process.arch==='arm64'?'aarch64':'x86_64')+'-pc-windows-msvc';
            for(const packageName of ['codex','codex-win32-'+process.arch])for(const folder of ['codex','bin']){const candidate=path.join(modules,'@openai',packageName,'vendor',triple,folder,'codex.exe');if(await executable(candidate))return {file:candidate,prefix:[]};}
          }
          return {file:process.execPath,prefix:[entryFile],wrapper:true};
        } catch {}
      }
    }
  }
  fail(cli + ' official CLI executable was not found on PATH. Install and sign in to it first. On Windows use the native CLI or its official npm installation.');
}

export function createCliAdapter() {
  const resolved = new Map();
  const adapter = async ({cli,args,prompt,cwd,attemptDir,signal,onSpawn}) => {
    const command = resolved.get(cli) || await resolveCli(cli);
    const result = await new Promise((resolve,reject) => {
      if (signal.aborted) { reject(signal.reason || new Error('Interrupted')); return; }
      const env={...process.env};
      for(const key of ['CODEX_SESSION_ID','CODEX_THREAD_ID','CODEX_APP_TOOLS_PIPE_PATH','CODEX_INTERNAL_ORIGINATOR_OVERRIDE','CODEX_TASK_WORKSPACE_VERIFYING_IDENTITY','CLAUDECODE','CLAUDE_CODE_MESSAGING_SOCKET','CLAUDE_CODE_MESSAGING_TOKEN']) delete env[key];
      const child = spawn(command.file,[...command.prefix,...args],{cwd,stdio:['pipe','pipe','pipe'],shell:false,windowsHide:true,env});
      let stdout='',stderr='',settled=false,failure;
      const limit=8*1024*1024;
      const abort=()=>{ child.kill(); };
      signal.addEventListener('abort',abort,{once:true});
      const finish=(error,value)=>{ if(settled)return; settled=true; signal.removeEventListener('abort',abort); error?reject(error):resolve(value); };
      child.on('spawn',()=>{Promise.resolve(onSpawn?.(child.pid,{wrapper:Boolean(command.wrapper)})).then(()=>{if(!signal.aborted)child.stdin.end(prompt,'utf8');else child.kill();}).catch(error=>{failure=error;child.kill();});});
      child.on('error',error=>finish(error));
      child.stdin.on('error',error=>{ if(error.code!=='EPIPE') finish(error); });
      child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
      child.stdout.on('data',data=>{ stdout+=data; if(Buffer.byteLength(stdout)>limit){ failure=new Error('CLI output exceeded 8 MiB; stopped this stage.');child.kill(); } });
      child.stderr.on('data',data=>{ stderr=(stderr+data).slice(-65536); });
      child.on('close',(exitCode,exitSignal)=>finish(failure,{exitCode,exitSignal,stdout,stderr}));
    });
    await writeFile(path.join(attemptDir,'stdout.log'),result.stdout);
    await writeFile(path.join(attemptDir,'stderr.log'),result.stderr);
    if (result.exitCode !== 0) return result;
    const text = cli === 'codex' ? await readFile(path.join(attemptDir,'result.json'),'utf8') : result.stdout;
    return {...result,result:parseCliResult(cli,text)};
  };
  adapter.preflight = async clis => { for(const cli of new Set(clis)) resolved.set(cli,await resolveCli(cli)); };
  return adapter;
}

export function createTaskAdapter({root,onEvent,readSessions,windowMonitorFactory,abortWaitMs=3500}={}) {
  const providers=new Map(),modules=new Map();let snapshot,preparedSessions;
  if(!Number.isFinite(abortWaitMs)||abortWaitMs<1||abortWaitMs>10000)fail('Invalid native cancellation wait.');
  const moduleFor=async cli=>{
    if(!['codex','claude'].includes(cli))fail('Unsupported CLI: '+cli);
    if(!modules.has(cli))modules.set(cli,await import(cli==='codex'?'./native-codex.mjs':'./native-claude.mjs'));
    return modules.get(cli);
  };
  const load=async cli=>{
    const module=await moduleFor(cli);
    if(!providers.has(cli))providers.set(cli,cli==='codex'?module.createNativeStageAdapter({root,onEvent}):module.createClaudeStageAdapter({root,onEvent}));
    return providers.get(cli);
  };
  const requiredSessions=async()=>{
    if(!snapshot?.workflow)fail('Native task execution requires the saved workflow snapshot. Run preflight before a stage or notice.');
    const assignments=snapshot.workflow.agents.filter(agent=>agent.enabled),sessions=[];
    const expectedHash=snapshot.config?createHash('sha256').update(JSON.stringify(snapshot.config)).digest('hex'):null;
    for(const cli of new Set(assignments.map(agent=>agent.cli))){
      const module=await moduleFor(cli);
      const metadata=await(readSessions?readSessions({root,cli}):(cli==='codex'?module.readNativeSessions(root):module.readClaudeSessions(root)));
      if(!metadata||metadata.schemaVersion!==1||metadata.root!==path.resolve(root)||!Array.isArray(metadata.agents)||metadata.workflowId!==snapshot.workflow.id||expectedHash&&metadata.configHash!==expectedHash)fail('Required native window metadata differs from the saved workflow. Run the startup command with that configuration.');
      for(const agent of assignments.filter(item=>item.cli===cli)){
        const matches=metadata.agents.filter(item=>item.agent===agent.id);
        if(matches.length!==1||matches[0].cli!==undefined&&matches[0].cli!==cli)fail('Required native '+cli+' window is missing or ambiguous for '+agent.id+'. Run the startup command.');
        const model=matches[0].model??null;
        if(model!==null&&!validModel(model))fail('Invalid native model selection for '+agent.id+'.');
        if(snapshot.modelAssignments&&snapshot.modelAssignments[agent.id]!==model)fail('Native model assignment differs from this saved run for '+agent.id+'. Start the CLI with the saved model selection before resuming.');
        sessions.push({...matches[0],agent:agent.id,cli,model});
      }
    }
    return sessions;
  };
  const guarded=async(args,operation)=>{
    const controller=new AbortController();let monitor,pending,operationError,receipt;
    const forward=()=>controller.abort(args.signal.reason||new Error('Workflow interrupted.'));
    args.signal?.addEventListener('abort',forward,{once:true});if(args.signal?.aborted)forward();
    const check=async()=>{if(controller.signal.aborted)throw controller.signal.reason;await monitor.check();if(controller.signal.aborted)throw controller.signal.reason;};
    let rejectStopped;
    const stopped=new Promise((_,reject)=>{rejectStopped=reject;});stopped.catch(()=>{});
    const stop=()=>rejectStopped(controller.signal.reason||new Error('Required native window was lost.'));
    controller.signal.addEventListener('abort',stop,{once:true});if(controller.signal.aborted)stop();
    try{
      const sessions=await requiredSessions();
      const factory=windowMonitorFactory||(await moduleFor('codex')).createWindowsWindowMonitor;
      monitor=await factory({sessions,onLost:error=>controller.abort(error)});
      await check();
      pending=Promise.resolve().then(()=>operation({...args,signal:controller.signal,onSession:async value=>{receipt=value;await args.onSession?.(value);}},sessions));
      const result=await Promise.race([pending,stopped]);
      await check();return result;
    }catch(error){
      operationError=error;
      if(controller.signal.aborted&&pending){
        let timer;const finished=await Promise.race([pending.then(value=>({settled:true,value}),failure=>({settled:true,error:failure})),new Promise(resolve=>{timer=setTimeout(()=>resolve({settled:false}),abortWaitMs);})]);clearTimeout(timer);
        if(!finished.settled||finished.error?.cleanupRequired)error.cleanupRequired=true;
        if(finished.error&&finished.error!==error){for(const key of ['threadId','turnId','modelTurn'])if(finished.error[key]!==undefined)error[key]=finished.error[key];}
      }
      if(receipt){error.threadId=error.threadId||receipt.threadId;error.turnId=error.turnId||receipt.turnId;error.modelTurn=Boolean(error.modelTurn||receipt.turnId);}
      throw error;
    }finally{
      args.signal?.removeEventListener('abort',forward);controller.signal.removeEventListener('abort',stop);
      try{await monitor?.close();}catch(error){if(!operationError){error.cleanupRequired=true;throw error;}operationError.cleanupRequired=true;operationError.message+=' Required-window observer cleanup could not be confirmed.';}
    }
  };
  const adapter=async args=>{const provider=await load(args.cli);return guarded(args,input=>provider({...input,outputSchema:RESULT_SCHEMA}));};
  adapter.preflight=async(clis,context)=>{
    snapshot=context?.snapshot?clone(context.snapshot):null;
    if(!snapshot?.workflow)fail('Native preflight requires a saved workflow snapshot.');
    const errors=validateAssignments(snapshot.workflow);if(errors.length)fail('Invalid saved assignments: '+errors.join('; '));
    const required=[...new Set([...clis,...snapshot.workflow.agents.filter(agent=>agent.enabled).map(agent=>agent.cli)])];
    for(const cli of required)await(await load(cli)).preflight(required,context);
    const sessions=await guarded({},async(input,sessions)=>sessions);
    preparedSessions=clone(sessions);
    const modelAssignments=Object.fromEntries(sessions.map(session=>[session.agent,session.model]));
    const modelObservations=Object.fromEntries(sessions.map(session=>[session.agent,validModel(session.modelAtStart)?session.modelAtStart:null]));
    snapshot.modelAssignments=modelAssignments;
    return {modelAssignments,modelObservations};
  };
  adapter.notice=async args=>{
    if(args.cli==='codex')return guarded(args,async input=>(await moduleFor('codex')).deliverNativeNotice({root,...input}));
    if(args.cli==='claude')return guarded(args,async input=>(await moduleFor('claude')).deliverClaudeNotice({root,...input}));
    fail('Unsupported notice CLI: '+args.cli);
  };
  adapter.closeCompleted=async({state,signal})=>{
    if(!preparedSessions)fail('Terminal closure requires the original prepared sessions.');
    const {closeCompletedTerminals}=await import('./terminal-lifecycle.mjs');
    return closeCompletedTerminals({root,proof:{...clone(state),sessions:clone(preparedSessions)},signal});
  };
  return adapter;
}

async function atomicJSON(file,value) {
  const temp=file+'.'+randomUUID()+'.tmp';
  await writeFile(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  try { await rename(temp,file); } catch(error) { await unlink(temp).catch(()=>{}); throw error; }
}

async function takeLock(root,runId) {
  const file=path.join(root,'.workflow','run.lock');
  const owner={pid:process.pid,runId,token:randomUUID(),createdAt:stamp()};
  for(let tries=0;tries<2;tries++) {
    try { await writeFile(file,JSON.stringify(owner),{flag:'wx',mode:0o600}); return async()=>{ const current=JSON.parse(await readFile(file,'utf8')); if(current.token===owner.token) await unlink(file); }; }
    catch(error) {
      if(error.code!=='EEXIST') throw error;
      const recovery=file+'.recovery';
      try {await writeFile(recovery,JSON.stringify(owner),{flag:'wx',mode:0o600});}catch(recoveryError){if(recoveryError.code==='EEXIST')fail('Another process is inspecting the project lock. Retry shortly; if it persists inspect run.lock.recovery.');throw recoveryError;}
      try {
        let previous;
        try { previous=JSON.parse(await readFile(file,'utf8')); } catch(readError) {if(readError.code==='ENOENT')continue;fail('Project run lock is unreadable. Inspect .workflow/run.lock before retrying.');}
        if(previous.cleanupRequired)fail('Previous CLI cleanup could not be confirmed. Inspect its process and child tools, then remove .workflow/run.lock only after they stop.');
        if(!Number.isInteger(previous.pid)||previous.pid<1||alive(previous.pid)) fail('Another workflow is active or its lock cannot be verified: '+(previous.runId||'unknown')+'.');
        if(previous.childRunning!==false&&(previous.cliWrapper||previous.childPid&&alive(previous.childPid)))fail('Previous runner stopped, but its stage CLI may still be active. Inspect its process before removing the project lock.');
        if(previous.nativeRunning)fail('Previous runner stopped while a native CLI turn was active. Inspect that assigned CLI before removing the project lock.');
        // Recoverers are serialized. Never terminate a process to acquire a lock.
        await unlink(file);
      } finally {await unlink(recovery);}
    }
  }
  fail('Could not acquire project run lock.');
}

function parseArgs(argv) {
  const [command,...rest]=argv;
  if(!['run','resume','status'].includes(command)) fail('Use run, resume, or status.');
  const options={command};
  for(let i=0;i<rest.length;i++) {
    const item=rest[i];
    if(['--dry-run','--retry'].includes(item)) { if(options[item]) fail('Duplicate '+item); options[item]=true; }
    else if(['--request-file','--answer-file','--workflow'].includes(item)) { if(options[item] || !rest[i+1] || rest[i+1].startsWith('--')) fail('Missing or duplicate '+item); options[item]=rest[++i]; }
    else if(!item.startsWith('-') && !options.runId && command!=='run') options.runId=item;
    else fail('Unexpected argument: '+item);
  }
  if(options.runId&&!RUN_ID.test(options.runId)) fail('Invalid run ID.');
  const allowed=command==='run'?['command','--request-file','--workflow','--dry-run']:command==='resume'?['command','runId','--answer-file','--retry']:['command','runId'];
  if(Object.keys(options).some(key=>!allowed.includes(key))) fail('Option does not apply to '+command+'.');
  if(command==='run'&&!options['--request-file']) fail('run requires --request-file PATH.');
  if(command==='resume'&&(!options.runId || Boolean(options['--answer-file'])===Boolean(options['--retry']))) fail('resume requires RUNID and exactly one of --answer-file PATH or --retry.');
  return options;
}

async function readInput(root,file) {
  const content=await readFile(path.resolve(root,file),'utf8');
  if(!content.trim()||Buffer.byteLength(content)>1024*1024) fail('Request/answer file must contain 1 byte to 1 MiB of text.');
  return content;
}

function makePrompt(state,stage,agent) {
  return [
    'You are performing ONE explicitly requested workflow stage as agent '+agent.id+'. This is a new task session, not the startup greeting.',
    'Read the actual project documents and relevant current files/Git state before acting. Apply your assigned role and instructions from the snapshot below; do not infer roles from A/B or CLI names.',
    'Do not call workflow.mjs run/resume/start or invoke another workflow coordinator recursively. Do not start another agent or advance the workflow yourself. The runner alone routes your structured result.',
    'Do not modify .workflow/runs, run.lock, runtime libraries, or project configuration. Do not claim tests, review, push, merge, or deployment succeeded without evidence. Preserve configured CLI permissions; never bypass approvals.',
    'If input or permission is required, return needs_input with a question. If changes/revision are needed return revise. Otherwise return done only when this stage completion requirements actually hold.',
    'Return only the JSON object matching the required schema. Evidence entries are factual file/commit/test references; use an empty array when no evidence is available.',
    'Project configuration snapshot (original web settings; project.context is the initial value): '+JSON.stringify(state.snapshot.config.project),
    'For the current project context, use .workflow/PROJECT_CONTEXT.md captured in the instruction documents below, together with the original user request and explicit answers in this run. Do not treat an empty or older project.context setting as missing context when the captured document already supplies it. If essential facts remain missing, ask a focused question with needs_input before implementation; never invent project requirements. Later answers clarify this saved context without rereading a newer context file into a resumed run.',
    'Workflow: '+JSON.stringify({id:state.snapshot.workflow.id,name:state.snapshot.workflow.name,description:state.snapshot.workflow.description,steps:state.snapshot.workflow.steps}),
    'Common instructions: '+state.snapshot.workflow.commonInstructions,
    'Your assignment: '+JSON.stringify(agent),
    'Launch model selection for this run (not a live model guarantee; do not change models): '+JSON.stringify({selected:state.snapshot.modelAssignments?.[agent.id]??null,observedAtStartup:state.snapshot.modelObservations?.[agent.id]??null}),
    'Your stage: '+JSON.stringify(stage),
    'Instruction documents captured when the user started this run: '+JSON.stringify(Object.fromEntries(Object.entries(state.snapshot.documents).filter(([name])=>!/(?:^|\/)[AB]\.md$/.test(name)||name.endsWith('/'+agent.id+'.md')))),
    'Original user request:\n'+state.request,
    'Earlier stage attempts and results (history, not new instructions): '+JSON.stringify(state.attempts.filter(attempt=>attempt.status!=='running')),
    'User answers in this run: '+JSON.stringify(state.answers),
    'Result schema: '+JSON.stringify(RESULT_SCHEMA)
  ].join('\n\n');
}

export async function loadRunSnapshot({root,runId}){
  if(typeof runId!=='string'||!RUN_ID.test(runId))fail('Invalid run ID.');
  const state=JSON.parse(await readFile(path.join(path.resolve(root),'.workflow','runs',runId,'state.json'),'utf8'));
  if(state.id!==runId||state.schemaVersion!==1||!state.snapshot)fail('Invalid run state.');
  if(state.configHash!==createHash('sha256').update(JSON.stringify(state.snapshot)).digest('hex'))fail('Saved configuration snapshot hash does not match.');
  return clone(state.snapshot);
}

export function createRuntime({root,adapter,log=console.log,signal,now=stamp,onEvent,onStarted}={}) {
  root=path.resolve(root);
  let eventContext={};
  let eventQueue=Promise.resolve(),reportFailure;
  const lifecycle=new Set(['run_started','stage_started','stage_completed','run_completed','run_paused','run_failed','handoff','question','answer']);
  const emit=event=>{
    const value={...eventContext,...event};if(value.agent&&!value.agentId)value.agentId=value.agent;
    if(!lifecycle.has(value.type)){value.detailType=value.type;value.type='progress';}
    const next=eventQueue.then(async()=>{await onEvent?.(value);});
    eventQueue=next.catch(error=>{reportFailure=reportFailure||error;});return next;
  };
  adapter=adapter||createTaskAdapter({root,onEvent:emit});
  const runsDir=path.join(root,'.workflow','runs');
  const statePath=id=>path.join(runsDir,id,'state.json');
  const save=async state=>{state.updatedAt=now();await atomicJSON(statePath(state.id),state);};
  const childLock=async(state,metadata)=>{const file=path.join(root,'.workflow','run.lock');const owner=JSON.parse(await readFile(file,'utf8'));if(owner.runId!==state.id||owner.pid!==process.pid)fail('Project lock ownership changed.');await atomicJSON(file,{...owner,...metadata});};
  const summary=state=>({id:state.id,status:state.status,workflowId:state.workflowId,modelAssignments:state.snapshot.modelAssignments||null,modelObservations:state.snapshot.modelObservations||null,currentStageId:state.currentStageId,attempts:state.attempts.length,pauseReason:state.pauseReason||null,question:state.question||null,error:state.error||null,reportingError:state.reportingError||null,cleanupRequired:Boolean(state.cleanupRequired),lastResult:state.attempts.at(-1)?.result||null,primaryNotice:state.notices?.at(-1)||null,windowClosure:state.windowClosure||null,statePath:statePath(state.id),configHash:state.configHash});

  async function load(id) { const state=JSON.parse(await readFile(statePath(id),'utf8')); if(state.id!==id||state.schemaVersion!==1||!state.snapshot) fail('Invalid run state.'); if(state.configHash!==createHash('sha256').update(JSON.stringify(state.snapshot)).digest('hex'))fail('Saved configuration snapshot hash does not match.'); return state; }

  async function snapshot(workflowId) {
    const config=JSON.parse(await readFile(path.join(root,'.workflow','project.json'),'utf8'));
    if(config.schemaVersion!==2) fail('Automatic handoff requires project schemaVersion 2. Download an updated ZIP.');
    const workflow=config.workflows?.find(item=>item.id===(workflowId||config.defaultWorkflowId));
    if(!workflow||!/^[a-z][a-z0-9-]{0,63}$/.test(workflow.id)) fail('Unknown or invalid workflow.');
    const assignmentErrors=validateAssignments(workflow);
    if(assignmentErrors.length) fail('Invalid assignments: '+assignmentErrors.join('; '));
    const errors=validateHandoff(workflow.handoff,workflow.agents);
    if(errors.length) fail('Invalid handoff: '+errors.join('; '));
    if(!workflow.handoff.enabled) fail('Automatic handoff is disabled for this workflow.');
    const documents={};
    const base='.workflow/workflows/'+workflow.id+'/';
    for(const relative of ['.workflow/PROJECT_CONTEXT.md',base+'WORKFLOW.md',base+'COMMON.md',...workflow.agents.filter(agent=>agent.enabled).map(agent=>base+agent.id+'.md')]) documents[relative]=await readFile(path.join(root,relative),'utf8');
    return clone({config,workflow,documents});
  }

  async function drive(state) {
    const workflow=state.snapshot.workflow;
    while(true) {
      if(signal?.aborted) {state.status='interrupted';state.error='Run interrupted before the next stage.';await save(state);return state;}
      if(state.attempts.length>=workflow.handoff.maxTransitions) {state.status='paused';state.pauseReason='transition_limit';state.error='Maximum stage executions reached. Review records and start a new explicit request if more work is needed.';await save(state);return state;}
      const stage=workflow.handoff.stages.find(item=>item.id===state.currentStageId);
      const configuredAgent=workflow.agents.find(item=>item.id===stage.agent&&item.enabled);
      const agent={...configuredAgent,model:state.snapshot.modelAssignments?.[configuredAgent.id]??null};
      const number=state.attempts.length+1;
      const attemptDir=path.join(runsDir,state.id,'attempt-'+String(number).padStart(3,'0'));
      await mkdir(attemptDir,{recursive:true});
      const attempt={number,stageId:stage.id,agent:agent.id,cli:agent.cli,model:state.snapshot.modelAssignments?.[agent.id]??null,modelAtStart:state.snapshot.modelObservations?.[agent.id]??null,status:'running',startedAt:now()};
      eventContext={runId:state.id,workflowId:workflow.id,stageId:stage.id,agentId:agent.id,attempt:number};
      await emit({type:'stage_started',message:stage.name});
      if(reportFailure)throw reportFailure;
      state.attempts.push(attempt);state.status='running';state.pauseReason=null;state.question=null;state.error=null;state.ownerPid=process.pid;
      await save(state);
      const plan=buildCliPlan(agent.cli,attemptDir,agent.editMode||'configured');
      const prompt=makePrompt(state,stage,agent);
      await writeFile(path.join(attemptDir,'prompt.txt'),prompt,{mode:0o600});
      await writeFile(path.join(attemptDir,'result-schema.json'),JSON.stringify(RESULT_SCHEMA),{mode:0o600});
      log('['+state.id+'] '+stage.id+' / '+agent.id+' / '+agent.cli+' / selected model: '+(attempt.model||'CLI default')+' (attempt '+number+')');
      const controller=new AbortController();
      let timer,abort,pending;
      try {
        const stopped=new Promise((resolve,reject)=>{
          abort=()=>{const error=new Error('Run interrupted. Inspect current files before an explicit --retry.');error.name='AbortError';controller.abort(error);reject(error);};
          if(signal) signal.addEventListener('abort',abort,{once:true});
          timer=setTimeout(()=>{const error=new Error('Stage timed out. Cancellation was requested for this assigned task; inspect its native CLI or child tool activity before --retry.');error.name='TimeoutError';controller.abort(error);reject(error);},workflow.handoff.stageTimeoutSeconds*1000);
          if(signal?.aborted) abort();
        });
        pending=Promise.resolve().then(()=>adapter({...plan,prompt,cwd:root,stage:clone(stage),agent:clone(agent),attemptDir,signal:controller.signal,onEvent:emit,onSession:async metadata=>{attempt.nativeThreadId=metadata.threadId;attempt.nativeTurnId=metadata.turnId;attempt.terminalPid=metadata.terminalPid;await childLock(state,{nativeThreadId:metadata.threadId,nativeTurnId:metadata.turnId,nativeRunning:true});await save(state);},onSpawn:async(pid,metadata={})=>{attempt.childPid=pid;attempt.cliWrapper=Boolean(metadata.wrapper);await childLock(state,{childPid:pid,cliWrapper:attempt.cliWrapper,childRunning:true});await save(state);}}));
        const response=await Promise.race([pending,stopped]);
        if(attempt.childPid)await childLock(state,{childRunning:false});
        if(attempt.nativeTurnId)await childLock(state,{nativeRunning:false});
        if(response.exitCode!==0) fail('CLI failed with exit code '+response.exitCode+'. '+(response.stderr||'No successful result was returned.').slice(-1500));
        const result=validateResult(response.result);
        attempt.status='completed';attempt.result=result;attempt.finishedAt=now();
        emit({type:'stage_completed',message:result.summary,status:result.status,evidence:result.evidence});
        await atomicJSON(path.join(attemptDir,'validated-result.json'),result);
        const target=result.status==='done'?stage.done:result.status==='revise'?stage.revise:'$pause';
        if(result.status==='needs_input'||target==='$pause') {
          state.status='paused';state.pauseReason=result.status;state.question=result.question||result.handoff||'Review the revision result and provide guidance to continue this stage.';await save(state);emit({type:'question',message:state.question,status:result.status});return state;
        }
        if(target==='$finish') {state.status='completed';state.completedAt=now();await save(state);return state;}
        state.currentStageId=target;await save(state);emit({type:'handoff',message:result.handoff||('Handing work to '+target),status:result.status,evidence:result.evidence});
      } catch(error) {
        if(controller.signal.aborted&&pending&&(attempt.childPid||attempt.nativeThreadId)) {
          let waitTimer;
          const closed=await Promise.race([pending.then(()=>true,nativeError=>{if(nativeError.cleanupRequired)state.cleanupRequired=true;return true;}),new Promise(resolve=>{waitTimer=setTimeout(()=>resolve(false),3000);})]);clearTimeout(waitTimer);
          if(!closed||attempt.cliWrapper||(attempt.childPid&&alive(attempt.childPid)))state.cleanupRequired=true;
        }
        if(error.cleanupRequired)state.cleanupRequired=true;
        attempt.status=error.name==='AbortError'?'interrupted':'failed';attempt.error=error.message;attempt.finishedAt=now();
        state.status=attempt.status;state.error=error.message;await save(state);return state;
      } finally {clearTimeout(timer);if(signal&&abort)signal.removeEventListener('abort',abort);}
    }
  }

  async function run(argv) {
    const options=parseArgs(argv);
    if(options.command==='status') {
      if(options.runId) {const state=await load(options.runId);const view=summary(state);if(state.status==='running'&&!alive(state.ownerPid))view.status='interrupted';log(JSON.stringify(view,null,2));return state;}
      const ids=await readdir(runsDir).catch(error=>error.code==='ENOENT'?[]:Promise.reject(error));
      const states=[];for(const id of ids.filter(id=>RUN_ID.test(id)))states.push(summary(await load(id)));log(JSON.stringify(states,null,2));return states;
    }
    let state,newAnswer;
    if(options.command==='run') {
      const captured=await snapshot(options['--workflow']);
      const request=await readInput(root,options['--request-file']);
      if(options['--dry-run']) {const plan={mode:'dry-run',workflowId:captured.workflow.id,entryStageId:captured.workflow.handoff.entryStageId,maxTransitions:captured.workflow.handoff.maxTransitions,stageTimeoutSeconds:captured.workflow.handoff.stageTimeoutSeconds,stages:captured.workflow.handoff.stages.map(stage=>({stage:stage.id,agent:stage.agent,cli:captured.workflow.agents.find(agent=>agent.id===stage.agent).cli,done:stage.done,revise:stage.revise}))};log(JSON.stringify(plan,null,2));return plan;}
      const id=Date.now().toString(36)+'-'+randomUUID().slice(0,8);
      state={schemaVersion:1,id,workflowId:captured.workflow.id,configHash:createHash('sha256').update(JSON.stringify(captured)).digest('hex'),snapshot:captured,request,status:'running',currentStageId:captured.workflow.handoff.entryStageId,attempts:[],answers:[],createdAt:now(),ownerPid:process.pid};
    } else state=await load(options.runId);
    await mkdir(runsDir,{recursive:true});
    const release=await takeLock(root,state.id);
    try {
      if(options.command==='resume') {
        const unfinished=state.attempts.at(-1);if(['running','failed','interrupted'].includes(state.status)&&unfinished?.childPid&&alive(unfinished.childPid))fail('The previous stage CLI process is still alive. Verify it has stopped before resuming. No process was terminated.');
        if(state.status==='running'&&!alive(state.ownerPid)) {state.status='interrupted';for(const attempt of state.attempts)if(attempt.status==='running'){attempt.status='interrupted';attempt.error='Previous runner exited before recording a result.';}}
        if(options['--retry']) {if(!['failed','interrupted'].includes(state.status))fail('--retry is only allowed after a failed or interrupted stage.');}
        else {if(state.status!=='paused'||!['needs_input','revise'].includes(state.pauseReason))fail('--answer-file is only allowed for a question or revision pause.');newAnswer={stageId:state.currentStageId,at:now(),text:await readInput(root,options['--answer-file'])};state.answers.push(newAnswer);}
        state.cleanupRequired=false;
      }
      const workflow=state.snapshot.workflow;
      const assignmentErrors=validateAssignments(workflow);if(assignmentErrors.length)fail('Saved assignments are invalid: '+assignmentErrors.join('; '));
      const errors=validateHandoff(workflow.handoff,workflow.agents);if(errors.length)fail('Saved configuration is invalid: '+errors.join('; '));
      const requiredClis=workflow.handoff.stages.map(stage=>workflow.agents.find(agent=>agent.id===stage.agent).cli);
      for(const agent of workflow.agents.filter(item=>item.enabled))if(!requiredClis.includes(agent.cli))requiredClis.push(agent.cli);
      if(state.snapshot.modelAssignments)selectedModels(workflow,state.snapshot.modelAssignments);
      const prepared=await adapter.preflight?.(requiredClis,{snapshot:state.snapshot,runId:state.id});
      if(options.command==='run'){
        state.snapshot.modelAssignments=selectedModels(workflow,prepared?.modelAssignments);
        // Startup observations are historical; interactive CLI model changes are not tracked.
        state.snapshot.modelObservations=Object.fromEntries(workflow.agents.filter(agent=>agent.enabled).map(agent=>[agent.id,validModel(prepared?.modelObservations?.[agent.id])?prepared.modelObservations[agent.id]:null]));
        state.configHash=createHash('sha256').update(JSON.stringify(state.snapshot)).digest('hex');
      }else if(state.snapshot.modelAssignments&&prepared?.modelAssignments){
        const current=selectedModels(workflow,prepared.modelAssignments);
        if(Object.keys(current).some(id=>current[id]!==state.snapshot.modelAssignments[id]))fail('Native model assignment differs from this saved run. Start the CLI with the saved model selection before resuming.');
      }
      await mkdir(path.dirname(statePath(state.id)),{recursive:true});await save(state);
      eventContext={runId:state.id,workflowId:workflow.id};
      try{await emit({type:'run_started',message:options.command==='resume'?'Resuming the requested workflow.':'Starting the requested workflow.'});}
      catch(error){state.status='failed';state.error='Web reporting was not acknowledged; no stage was started: '+error.message;state.reportingError=error.message;await save(state);try{await emit({type:'run_failed',message:state.error,status:'failed'});}catch{}throw new Error(state.error);}
      if(newAnswer)await emit({type:'answer',message:newAnswer.text,stageId:newAnswer.stageId});
      await onStarted?.({runId:state.id,statePath:statePath(state.id)});
      let result;
      try{result=await drive(state);}catch(error){state.status='failed';state.error='Stopped before the next stage: '+error.message;state.reportingError=error.message;await save(state);result=state;}
      eventContext={runId:state.id,workflowId:workflow.id};
      try{await emit({type:result.status==='completed'?'run_completed':result.status==='paused'?'run_paused':'run_failed',message:result.question||result.error||result.attempts.at(-1)?.result?.summary||result.status,status:result.status,evidence:result.attempts.at(-1)?.result?.evidence||[]});await eventQueue;if(reportFailure)throw reportFailure;state.reportingError=null;await save(state);}
      catch(error){state.reportingError=error.message;await save(state);log('Web synchronization is incomplete: '+error.message);}
      let currentNotice;
      if(adapter.notice&&state.attempts.length&&!state.cleanupRequired&&!signal?.aborted){
        const primary=workflow.agents.find(agent=>agent.id===workflow.primaryAgent),last=state.attempts.at(-1);
        const delivery={agentId:primary.id,fromAgent:last.agent,model:state.snapshot.modelAssignments?.[primary.id]??null,modelAtStart:state.snapshot.modelObservations?.[primary.id]??null,status:'sending',createdAt:now(),modelTurn:false};(state.notices||=[]).push(delivery);await save(state);
        currentNotice=delivery;
        {
          log('Delivering the recorded workflow result to primary '+primary.id+' using one additional bounded native model turn.');
          try{const notice=await adapter.notice({cli:primary.cli,agentId:primary.id,signal,notice:{runId:state.id,status:state.status,responsibleAgent:last.agent,summary:last.result?.summary||state.error,error:state.error||null,reportingError:state.reportingError||null,question:state.question||null,evidence:last.result?.evidence||[],nextAction:state.status==='paused'?'Wait for the user answer; do not resume automatically.':state.status==='completed'&&adapter.closeCompleted&&!state.reportingError?'Report the recorded result only. Mention that the result is saved in .workflow/runs/'+state.id+'/state.json and the runner will attempt to close the owned idle A/B sessions after a five-second grace period. Do not perform more work.':'Report the recorded result only; do not perform more work.'},onSession:async metadata=>{delivery.nativeThreadId=metadata.threadId;delivery.nativeTurnId=metadata.turnId;delivery.modelTurn=Boolean(metadata.turnId);await childLock(state,{nativeThreadId:metadata.threadId,nativeTurnId:metadata.turnId,nativeRunning:true});await save(state);}});Object.assign(delivery,notice,{finishedAt:now()});await childLock(state,{nativeRunning:false});}
          catch(error){delivery.status='failed';delivery.error=error.message;delivery.nativeThreadId=error.threadId||delivery.nativeThreadId;delivery.nativeTurnId=error.turnId||delivery.nativeTurnId;delivery.modelTurn=Boolean(error.modelTurn||delivery.modelTurn);delivery.finishedAt=now();if(error.cleanupRequired)state.cleanupRequired=true;else await childLock(state,{nativeRunning:false});log('Primary CLI notice was not delivered: '+error.message);}
          await save(state);
          try{await emit({type:'progress',agentId:primary.id,status:delivery.status==='delivered'?'notice_delivered':'notice_failed',message:delivery.status==='delivered'?'The primary native CLI received the recorded workflow result.':'Primary CLI notice delivery failed: '+delivery.error});await eventQueue;if(reportFailure)throw reportFailure;}
          catch(error){state.reportingError=state.reportingError||error.message;await save(state);log('Primary notice web synchronization is incomplete: '+error.message);}
        }
      }
      if(adapter.closeCompleted&&state.status==='completed'){
        if(currentNotice?.status!=='delivered'||state.cleanupRequired||state.reportingError||signal?.aborted){
          state.windowClosure={status:'kept_open',reason:signal?.aborted?'interrupted':state.reportingError?'web_sync_incomplete':state.cleanupRequired?'cleanup_unconfirmed':'notice_not_delivered',agents:[]};
        }else{
          log('Completion was reported and saved. Closing the owned idle A/B sessions after a five-second grace period.');
          try{
            const closure=await adapter.closeCompleted({state:clone(state),signal});
            if(!closure||!['closed','kept_open','partial'].includes(closure.status)||!Array.isArray(closure.agents))throw new Error('Terminal closure returned an invalid receipt.');
            state.windowClosure=closure;
          }
          catch(error){state.windowClosure={status:'kept_open',reason:'closure_unconfirmed',error:error.message,agents:[]};}
        }
        await save(state);
        log('Terminal closure: '+state.windowClosure.status+(state.windowClosure.reason?' ('+state.windowClosure.reason+')':'')+'.');
      }
      log(JSON.stringify(summary(result),null,2));return result;
    } finally {
      if(state.cleanupRequired) {const file=path.join(root,'.workflow','run.lock');const lock=JSON.parse(await readFile(file,'utf8'));lock.cleanupRequired=true;lock.childPid=state.attempts.at(-1)?.childPid;await atomicJSON(file,lock);}
      else await release();
    }
  }
  return {run};
}

export async function runCommand({root,argv,onEvent}) {
  if(argv.includes('--detach')) {
    if(!['run','resume'].includes(argv[0])||argv.includes('--dry-run'))fail('--detach is only available for a real run or resume.');
    const childArgs=argv.filter(item=>item!=='--detach');parseArgs(childArgs);
    const directory=path.join(root,'.workflow','runtime','detached');await mkdir(directory,{recursive:true});
    const logPath=path.join(directory,Date.now()+'-'+randomUUID().slice(0,8)+'.log');const logFile=await open(logPath,'wx',0o600);
    const env={...process.env};for(const key of ['CODEX_SESSION_ID','CODEX_THREAD_ID','CODEX_APP_TOOLS_PIPE_PATH','CODEX_INTERNAL_ORIGINATOR_OVERRIDE','CODEX_TASK_WORKSPACE_VERIFYING_IDENTITY','CLAUDECODE','CLAUDE_CODE_MESSAGING_SOCKET','CLAUDE_CODE_MESSAGING_TOKEN'])delete env[key];
    const child=spawn(process.execPath,[path.join(root,'workflow.mjs'),...childArgs],{cwd:root,detached:true,stdio:['ignore',logFile.fd,logFile.fd,'ipc'],windowsHide:true,env});await logFile.close();
    const started=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{if(child.connected)child.disconnect();child.unref();reject(new Error('Detached runner did not acknowledge within 30 seconds. Inspect '+logPath+' and project status before retrying.'));},30000);child.once('message',message=>{clearTimeout(timer);if(message?.type==='workflow_failed'){if(child.connected)child.disconnect();child.unref();reject(new Error('Detached runner could not start: '+message.error+'. See '+logPath));}else if(message?.type==='workflow_started')resolve(message);else{if(child.connected)child.disconnect();child.unref();reject(new Error('Unexpected detached runner acknowledgement. Inspect '+logPath));}});child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',code=>{clearTimeout(timer);reject(new Error('Detached runner exited before starting ('+code+'). See '+logPath));});});
    if(child.connected)child.disconnect();child.unref();console.log(JSON.stringify({...started,mode:'detached',pid:child.pid,logPath,message:'Task runner started. End this CLI turn so the assigned native agent can receive the next stage.'},null,2));return started;
  }
  const controller=new AbortController();
  const interrupt=()=>controller.abort(new Error('User interrupted the workflow.'));
  process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt);
  try {const result=await createRuntime({root,signal:controller.signal,onEvent,onStarted:async event=>{if(process.connected)process.send({type:'workflow_started',...event});}}).run(argv);if(['failed','interrupted'].includes(result?.status)||result?.reportingError||result?.notices?.at(-1)?.status==='failed')process.exitCode=result.status==='interrupted'?130:1;return result;}
  finally {process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',interrupt);}
}
`;
}
