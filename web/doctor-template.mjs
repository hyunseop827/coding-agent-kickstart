/** Read-only preparation diagnostics, bundled with the same configuration validator as the builder.
 * stageOne (web/package.mjs isStageOnePackage) only rewords four messages that would otherwise
 * mention the stage graph, run or an "off" switch; check codes and the stage-2 source are unchanged. */
export function getDoctorSource({normalizeConfig,validateConfig,stageOne=false}) {
  return String.raw`import {readFile,stat,access,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {normalizeHandoff,validateHandoff,createDisabledHandoff} from './model.mjs';
import {childEnvironment,resolveCodexCommand} from './native-codex.mjs';
import {resolveClaudeCommand,SUPPORTED_CLAUDE_INBOX_VERSIONS} from './native-claude.mjs';

const validId=value=>typeof value==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(value)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value);
const failure=(code,message)=>Object.assign(new Error(message),{code});
export const DOCTOR_PROCESS_LIMITS=Object.freeze({timeout:10000,maxBuffer:65536});
export const CONTEXT_MAX_BYTES=2*1024*1024;

export function parsePreparationOptions(argv) {
  const command=argv[0];
  if(!['start','doctor','context'].includes(command))throw failure('USAGE','Use start, doctor, or context with its documented options.');
  const options={command,workflowId:undefined,dryRun:false,json:false,agentId:undefined,modelOverrides:{},modelPrompt:true},seen=new Set();
  for(let index=1;index<argv.length;index++){
    const flag=argv[index];
    if(seen.has(flag))throw failure('USAGE','Duplicate preparation option.');
    seen.add(flag);
    if(flag==='--workflow'){
      if(!validId(argv[index+1]))throw failure('USAGE','--workflow requires a valid saved workflow ID.');
      options.workflowId=argv[++index];
    }else if(command==='context'&&flag==='--agent'){
      if(!['A','B'].includes(argv[index+1]))throw failure('USAGE','context requires --agent A or --agent B.');
      options.agentId=argv[++index];
    }else if(command==='start'&&['--model-a','--model-b'].includes(flag)){
      options.modelOverrides[flag==='--model-a'?'A':'B']=parseStartupModel(argv[++index]);
    }else if(command==='start'&&flag==='--no-model-prompt')options.modelPrompt=false;
    else if(command==='start'&&flag==='--dry-run')options.dryRun=true;
    else if(command==='doctor'&&flag==='--json')options.json=true;
    else throw failure('USAGE','Unsupported preparation option. Use node workflow.mjs --help.');
  }
  if(command==='context'&&!options.agentId)throw failure('USAGE','context requires --agent A or --agent B.');
  return options;
}

export function parseStartupModel(value){
  if(typeof value!=='string'||!value.trim()||!/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/.test(value.trim()))throw failure('USAGE','Model must be an identifier of at most 160 characters, or default.');
  return value.trim()==='default'?null:value.trim();
}

/** Official CLI catalog only: no inference, session creation, or raw account output. */
export function readStartupModelCatalog({command,root,runProcess=spawnSync}){
  let result;
  try{result=runProcess(command.file,[...(command.prefix||[]),'debug','models'],{cwd:root,encoding:'utf8',timeout:15000,maxBuffer:4*1024*1024,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],env:childEnvironment()});}
  catch{return {models:[],available:false};}
  if(result.error||result.status!==0)return {models:[],available:false};
  try{
    const value=JSON.parse(result.stdout);
    if(!Array.isArray(value.models)||value.models.length>1000)return {models:[],available:false};
    const models=[...new Set(value.models.filter(item=>item?.visibility==='list').map(item=>item.slug).filter(value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/.test(value)))];
    return {models,available:models.length>0};
  }catch{return {models:[],available:false};}
}

/** Resolve before opening either CLI. Never modify saved configuration or user settings. */
export async function selectStartupModels({workflow,overrides={},interactive=false,ask,display=()=>{},catalogs={}}){
  const agents=workflow.agents.filter(agent=>agent.enabled),models={},sources={};
  for(const id of Object.keys(overrides))if(!agents.some(agent=>agent.id===id))throw failure('USAGE','Model override names a disabled or unknown agent: '+id);
  for(const agent of agents){
    const explicit=Object.hasOwn(overrides,agent.id);
    const saved=agent.model?parseStartupModel(agent.model):null;
    models[agent.id]=explicit?(overrides[agent.id]===null?null:parseStartupModel(overrides[agent.id])):saved;
    sources[agent.id]=explicit?'startup':saved?'web':'cli-default';
    if(!interactive||explicit)continue;
    const choices=[...new Set((catalogs[agent.cli]||[]).filter(value=>typeof value==='string'&&value!=='default'&&/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/.test(value)))];
    display('\n'+agent.id+' / '+agent.cli+' / '+agent.role+'\n현재: '+(models[agent.id]||'CLI 기본 모델')+'\nEnter: 현재 값 유지 · 0: CLI 기본 모델 · 번호 또는 모델 ID 입력');
    choices.forEach((value,index)=>display(String(index+1)+'. '+value));
    while(true){
      const answer=await ask(agent.id+' 모델 > ');
      if(typeof answer!=='string')throw failure('MODEL_SELECTION_CANCELLED','Model selection cancelled. No CLI windows were opened.');
      const input=answer.trim();if(!input)break;
      try{
        const numeric=/^\d+$/.test(input);
        if(numeric&&input!=='0'&&(!Number.isSafeInteger(Number(input))||Number(input)<1||Number(input)>choices.length))throw new Error();
        models[agent.id]=input==='0'?null:parseStartupModel(numeric?choices[Number(input)-1]:input);
        sources[agent.id]='startup';break;
      }catch{display('목록의 번호 또는 유효한 모델 ID를 입력하세요.');}
    }
  }
  return {models,sources};
}

async function boundedJson(file,limit=64*1024*1024){
  const info=await stat(file);if(!info.isFile()||info.size>limit)throw new Error('Invalid configuration size.');
  return JSON.parse(await readFile(file,'utf8'));
}

export async function loadPreparationConfiguration({root,workflowId}) {
  let config;
  try{config=await boundedJson(path.join(root,'.workflow','project.json'));}
  catch{throw failure('CONFIG_UNREADABLE','Cannot read valid .workflow/project.json. Restore the generated configuration.');}
  try{
    if(validateConfig(config).length)throw new Error();
    for(const item of config.workflows){
      if(item.agents.some(agent=>typeof agent.enabled!=='boolean'))throw new Error();
      if(config.schemaVersion===2&&validateHandoff(item.handoff,item.agents).length)throw new Error();
    }
  }catch{throw failure('CONFIG_INVALID','Project configuration or workflow assignments are invalid. Validate them in the builder before retrying.');}
  const selected=workflowId===undefined?config.defaultWorkflowId:workflowId;
  if(!validId(selected))throw failure('WORKFLOW_INVALID','The selected workflow ID is invalid.');
  const workflow=config.workflows.find(item=>item.id===selected);
  if(!workflow)throw failure('WORKFLOW_MISSING','The selected workflow is not saved in this ZIP.');
  // Preserve the original object: native metadata and run snapshots hash this exact configuration.
  return {config,workflow};
}

/** Only the fixed assigned document allowlist is read. No discovery, subprocess, or writes. */
export async function readAgentContext({root,workflowId,agentId}){
  if(!['A','B'].includes(agentId))throw failure('CONTEXT_AGENT_INVALID','Context requires agent A or B.');
  const {workflow}=await loadPreparationConfiguration({root,workflowId});
  const agent=workflow.agents.find(item=>item.id===agentId&&item.enabled);
  if(!agent)throw failure('CONTEXT_AGENT_DISABLED','The requested agent is disabled in the selected workflow.');
  const base='.workflow/workflows/'+workflow.id+'/';
  const required=[base+'START-'+agentId+'.md','.workflow/PROJECT_CONTEXT.md',base+'WORKFLOW.md',base+'COMMON.md',base+agentId+'.md'];
  const optional=['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md'];
  const documents=[],missingOptionalDocuments=[];let totalBytes=0;
  for(const relative of [...required,...optional]){
    let handle;
    try{
      const source=path.join(root,relative);
      if(!(await stat(source)).isFile())throw failure('CONTEXT_DOCUMENT_UNREADABLE','Context document must be a regular file: '+relative);
      handle=await open(source,'r');
      const info=await handle.stat();
      if(!info.isFile())throw failure('CONTEXT_DOCUMENT_UNREADABLE','Context document must be a regular file: '+relative);
      const remaining=CONTEXT_MAX_BYTES-totalBytes;
      if(info.size>remaining)throw failure('CONTEXT_TOO_LARGE','Context documents exceed the 2 MiB total limit. Read source documents using the CLI read-only file tool; do not create helper files.');
      // The extra byte also detects a file that grows after stat, without an unbounded readFile.
      const buffer=Buffer.alloc(remaining+1);let length=0;
      while(length<buffer.length){const result=await handle.read(buffer,length,buffer.length-length,length);if(!result.bytesRead)break;length+=result.bytesRead;}
      if(length>remaining)throw failure('CONTEXT_TOO_LARGE','Context documents exceed the 2 MiB total limit. Read source documents using the CLI read-only file tool; do not create helper files.');
      let content;
      try{content=new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,length));}
      catch{throw failure('CONTEXT_INVALID_UTF8','Context document must contain valid UTF-8: '+relative);}
      totalBytes+=length;documents.push({path:relative,content});
    }catch(error){
      if(error.code==='ENOENT'&&optional.includes(relative)){missingOptionalDocuments.push(relative);continue;}
      if(['CONTEXT_TOO_LARGE','CONTEXT_DOCUMENT_UNREADABLE','CONTEXT_INVALID_UTF8'].includes(error.code))throw error;
      throw failure('CONTEXT_DOCUMENT_UNREADABLE','Cannot read context document: '+relative+'. Restore the file or check its read permissions.');
    }finally{await handle?.close();}
  }
  return {schemaVersion:1,command:'context',readOnly:true,workflowId:workflow.id,agentId:agent.id,cli:agent.cli,primaryAgent:workflow.primaryAgent,documents,missingOptionalDocuments,totalBytes};
}

export function asciiContextJson(value){return JSON.stringify(value,null,2).replace(/[^\x00-\x7f]/g,character=>'\\u'+character.charCodeAt(0).toString(16).padStart(4,'0'));}

async function readableFile(file){try{if(!(await stat(file)).isFile())return false;await access(file,constants.R_OK);return true;}catch{return false;}}

function executeReadOnly(command,args,{root,runProcess,environment}){
  if(!command||typeof command.file!=='string'||!path.isAbsolute(command.file)||/\.(cmd|bat)$/i.test(command.file)||!Array.isArray(command.prefix)||command.prefix.some(value=>typeof value!=='string'))return {status:null,error:true};
  try{return runProcess(command.file,[...command.prefix,...args],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true,env:environment,timeout:DOCTOR_PROCESS_LIMITS.timeout,maxBuffer:DOCTOR_PROCESS_LIMITS.maxBuffer,killSignal:'SIGKILL'});}
  catch{return {status:null,error:true};}
}
const processFailed=result=>Boolean(result.error||result.signal||!Number.isInteger(result.status));
function cliVersion(cli,result){
  if(processFailed(result)||result.status!==0)return null;
  const value=String(result.stdout||'').trim();
  const match=cli==='claude'?value.match(/^(\d{1,4}\.\d{1,4}\.\d{1,4})(?: \(Claude Code\))?$/):value.match(/^codex(?:-cli)? (\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-z0-9]+(?:\.[a-z0-9]+)*)?)$/);
  return match?.[1]||null;
}
const CODEX_ACCEPTANCE_BASELINE='0.163.0-alpha.5';
const CODEX_TESTED_APP_BUILD='0.162.0-alpha.17.2';
function codexSupported(version){
  if(!version)return false;
  // This exact app build passed native thread/start, selected-model, context
  // reading and write/read byte checks. Do not lower the general minimum.
  if(version===CODEX_TESTED_APP_BUILD)return true;
  const [major,minor,patch]=version.split('-')[0].split('.').map(Number);
  return major>0||minor>162||(minor===162&&patch>=1&&!version.includes('-'));
}
function loginState(cli,result){
  if(processFailed(result))return null;
  if(cli==='claude'){
    try{const value=JSON.parse(result.stdout);if(typeof value.loggedIn==='boolean'&&result.status===(value.loggedIn?0:1))return value.loggedIn;}catch{}
    return null;
  }
  // Official login status exit 0 only confirms that credentials are present, not account/model access.
  if(result.status===0)return true;
  if(result.status===1&&/^Not logged in\s*$/im.test(String(result.stdout||'')+'\n'+String(result.stderr||'')))return false;
  return null;
}

async function terminalAvailable({platform,root,runProcess,environment}){
  if(platform==='darwin')return await readableFile('/usr/bin/open')&&await readableFile('/usr/bin/osascript')&&await stat('/System/Applications/Utilities/Terminal.app').then(item=>item.isDirectory(),()=>false);
  if(platform!=='win32')return false;
  const file=path.join(environment.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const result=executeReadOnly({file,prefix:[]},['-NoProfile','-NonInteractive','-Command','if (Get-Command wt.exe -CommandType Application -ErrorAction SilentlyContinue) { [Console]::Out.Write("available") } else { exit 1 }'],{root,runProcess,environment});
  return !processFailed(result)&&result.status===0&&String(result.stdout).trim()==='available';
}

/** Project-wide startup guard: inspect both providers without changing files or processes. */
export async function assertNoActiveStartupBindings({root,isProcessAlive}){
  const {lstat,realpath}=await import('node:fs/promises');
  root=path.resolve(root);
  const invalid=()=>failure('STARTUP_BINDING_INVALID','Existing native session records are unreadable or invalid. Inspect .workflow/runtime and its CLI windows before retrying; no records were changed.');
  const inside=(directory,file)=>{const relative=path.relative(directory,file);return relative===''||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));};
  let realRoot;try{realRoot=await realpath(root);}catch{throw invalid();}
  const alive=isProcessAlive||((pid)=>{try{process.kill(pid,0);return true;}catch(error){if(error.code==='ESRCH')return false;if(error.code==='EPERM')return true;throw error;}});
  const validPid=pid=>pid===undefined||pid===null||(Number.isSafeInteger(pid)&&pid>0);
  const active=async(pid,cli,agent)=>{
    if(!validPid(pid))throw invalid();
    if(pid===undefined||pid===null)return;
    let running;try{running=await alive(pid);}catch{throw invalid();}
    if(typeof running!=='boolean')throw invalid();
    if(running)throw failure('STARTUP_BINDING_ACTIVE','A previous '+cli+' window for agent '+agent+' is still running in this project. Continue there, or finish its work and close that window before starting new sessions.');
  };
  const readOwnedJson=async(file,optional=false)=>{
    if(typeof file!=='string'||!path.isAbsolute(file)||!inside(root,path.resolve(file)))throw invalid();
    try{await lstat(file);}catch(error){if(optional&&error.code==='ENOENT')return null;throw invalid();}
    let resolved;try{resolved=await realpath(file);}catch{throw invalid();}
    if(!inside(realRoot,resolved))throw invalid();
    try{const value=await boundedJson(resolved,1024*1024);if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw invalid();}
  };
  try{
    await lstat(path.join(root,'.workflow','run.lock'));
    throw failure('STARTUP_RUN_LOCKED','An existing workflow request owns .workflow/run.lock. Inspect its status and finish or clean up that request and its child tools before starting new sessions. This guard never removes the lock.');
  }catch(error){if(error.code!=='ENOENT'){if(error.code==='STARTUP_RUN_LOCKED')throw error;throw invalid();}}
  for(const cli of ['codex','claude']){
    const metadata=await readOwnedJson(path.join(root,'.workflow','runtime',cli==='codex'?'sessions.json':'claude-sessions.json'),true);
    if(!metadata)continue;
    if(metadata.schemaVersion!==1||metadata.root!==root||!Array.isArray(metadata.agents)||metadata.agents.length>2)throw invalid();
    const seen=new Set();
    for(const agent of metadata.agents){
      if(!agent||typeof agent!=='object'||!['A','B'].includes(agent.agent)||seen.has(agent.agent)||(agent.cli!==undefined&&agent.cli!==cli))throw invalid();
      seen.add(agent.agent);await active(agent.terminalPid,cli,agent.agent);
      if(cli!=='claude')continue;
      if(typeof agent.threadId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(agent.threadId))throw invalid();
      const directory=path.join(root,'.workflow','runtime','claude',agent.agent,agent.threadId);
      if(agent.descriptorPath!==path.join(directory,'descriptor.json'))throw invalid();
      const descriptor=await readOwnedJson(agent.descriptorPath);
      if(descriptor.schemaVersion!==1||descriptor.root!==root||descriptor.directory!==directory||descriptor.agent!==agent.agent||descriptor.sessionId!==agent.threadId||descriptor.configHash!==metadata.configHash||descriptor.workflowId!==metadata.workflowId)throw invalid();
      const state=await readOwnedJson(path.join(directory,'state.json'),true);
      if(!state)continue;
      if(state.schemaVersion!==1||state.sessionId!==agent.threadId||!Number.isSafeInteger(state.cliPid)||state.cliPid<1)throw invalid();
      await active(state.cliPid,cli,agent.agent);
    }
  }
}

export async function inspectSavedSessionBindings({root,config,workflow}){
  const checks=[],configHash=createHash('sha256').update(JSON.stringify(config)).digest('hex');
  for(const cli of [...new Set(workflow.agents.filter(agent=>agent.enabled).map(agent=>agent.cli))]){
    const file=path.join(root,'.workflow','runtime',cli==='codex'?'sessions.json':'claude-sessions.json');
    try{
      const metadata=await boundedJson(file);
      const matches=metadata.schemaVersion===1&&metadata.root===path.resolve(root)&&metadata.workflowId===workflow.id&&metadata.configHash===configHash;
      checks.push({id:cli+'.saved_sessions',status:matches?'info':'warning',code:matches?'SAVED_BINDING_MATCH':'SAVED_BINDING_MISMATCH',message:matches?'Saved session binding matches; live windows and idle state were not checked.':'Saved sessions use another workflow or configuration. Finish existing work, close its windows, then start the selected workflow before run. Do not change configuration during an active run.'});
    }catch(error){if(error.code!=='ENOENT')checks.push({id:cli+'.saved_sessions',status:'warning',code:'SAVED_BINDING_UNREADABLE',message:'Saved session binding could not be read. Existing sessions were not changed or tested.'});}
  }
  return checks;
}

export async function runDoctor({root,workflowId,runProcess=spawnSync,resolveCommands,platform=process.platform,nodeVersion=process.versions.node,environment=childEnvironment(),checkTerminal=terminalAvailable}){
  const report={schemaVersion:1,command:'doctor',scope:'read_only_preparation',ok:false,exitCode:1,workflowId:null,defaultWorkflowId:null,startMode:null,modelExecutionTested:false,nativeSessionTested:false,reporting:{selected:false,connectionRequiredByDefault:false,connectionTested:false},checks:[],notice:'Preparation checks do not prove model access, native session delivery, permission approval, or feature-test success. No session, login, installation, or workflow write is requested.'};
  const add=(id,status,code,message,detail={})=>report.checks.push({id,status,code,message,...detail});
  add('node',Number(nodeVersion.split('.')[0])>=20?'pass':'fail','NODE_VERSION','Node.js 20 or newer is required.',{version:/^\d+\.\d+\.\d+$/.test(nodeVersion)?nodeVersion:null});
  add('os',['win32','darwin'].includes(platform)?'pass':'fail','OS_SUPPORT','Terminal startup supports Windows and macOS; Linux terminal startup is not implemented.',{platform:['win32','darwin','linux'].includes(platform)?platform:'other'});
  let config,workflow;
  try{({config,workflow}=await loadPreparationConfiguration({root,workflowId}));}
  catch(error){add('configuration','fail',error.code,error.message);return report;}
  // Same rule as start: only automatic handoff binds native sessions. Otherwise start opens each
  // official CLI interactively with a first prompt, so no CLI version or session record is required.
  const nativeStart=workflow.handoff?.enabled===true;report.startMode=nativeStart?'native':'simple';
  if(!nativeStart)report.notice='Preparation checks do not prove model access, terminal window opening, permission approval, or feature-test success. No session, login, installation, or workflow write is requested.';
  if(platform==='darwin')add('os.live_test','warning',nativeStart?'MACOS_WINDOW_GUARD_UNIMPLEMENTED':'MACOS_START_UNVERIFIED',nativeStart?'macOS native startup and handoff have not been verified with real CLI windows. Native window-close monitoring is not implemented on macOS.':'macOS terminal startup has not been verified with real CLI windows. The first run may ask to allow Terminal automation.');
  report.workflowId=workflow.id;report.defaultWorkflowId=config.defaultWorkflowId;
  report.assignments=workflow.agents.filter(agent=>agent.enabled).map(agent=>({agent:agent.id,cli:agent.cli,primary:agent.id===workflow.primaryAgent}));
  add('configuration','pass','CONFIG_VALID','${stageOne?'Saved configuration and assignments are valid.':'Saved configuration, assignments, and explicit stage graph are valid.'}');
  if(workflow.id!==config.defaultWorkflowId)add('workflow.selection','info','NONDEFAULT_WORKFLOW','Only the selected workflow is checked. defaultWorkflowId is unchanged; use the same --workflow ID for start${stageOne?'':' and run'}.');
  if(!nativeStart)add('workflow.handoff','info','HANDOFF_DISABLED','${stageOne?'Automatic handoff is a stage-2 feature and is not used by this ZIP.':'Automatic handoff is off for this workflow.'} start opens each enabled agent\'s official CLI in its own terminal window with a first prompt to read its documents; ask each agent directly in its window.');
  if(workflow.agents.some(agent=>agent.enabled&&agent.editMode==='project')){
    if(nativeStart)add('workflow.permissions','fail','EDIT_MODE_UNSUPPORTED','Attached native sessions require configured permissions. Per-stage project permissions cannot be safely restored.');
    else add('workflow.permissions','info','EDIT_MODE_NOT_USED','The saved file edit mode applies only to automatic handoff. Simple start keeps each official CLI\'s own permission settings and approvals.');
  }
  const base=path.join(root,'.workflow','workflows',workflow.id);
  const documents=[path.join(root,'.workflow','PROJECT_CONTEXT.md'),path.join(base,'WORKFLOW.md'),path.join(base,'COMMON.md'),...report.assignments.flatMap(agent=>[path.join(base,agent.agent+'.md'),path.join(base,'START-'+agent.agent+'.md')])];
  const documentsReady=(await Promise.all(documents.map(readableFile))).every(Boolean);
  add('documents',documentsReady?'pass':'fail',documentsReady?'DOCUMENTS_PRESENT':'DOCUMENTS_MISSING',documentsReady?'Selected startup documents are readable; their contents were not printed.':'Required selected startup documents are missing or unreadable. Restore the ZIP documents.');
  let terminal=false;try{terminal=await checkTerminal({platform,root,runProcess,environment});}catch{}
  add('terminal',terminal?'pass':'fail',terminal?'TERMINAL_FOUND':'TERMINAL_MISSING',terminal?'Required terminal application was found; no window was opened.':'Required terminal could not be confirmed. Windows needs Windows Terminal; macOS needs Terminal.app.');
  report.reporting.selected=config.reporting?.enabled===true;
  if(report.reporting.selected)report.reporting.transport=config.reporting.transport||'managed-mcp';
  add('reporting','info',report.reporting.selected?'OPTIONAL_REPORTING_SELECTED':'OPTIONAL_REPORTING_OFF',report.reporting.selected?'Optional web records are selected. Connection credentials and server access were not tested; selected reporting must pass its preflight before workflow execution.':'${stageOne?'Web records are a stage-2 feature and are not used by this ZIP.':'Web records are off.'} The website only generates the ZIP; web login, a reporting server, and a connection key are not required.');
  if(nativeStart)report.checks.push(...await inspectSavedSessionBindings({root,config,workflow}));
  // Resolve each CLI exactly as start will: simple start also follows Windows npm launchers.
  let resolvers=resolveCommands;
  if(!resolvers&&!nativeStart){
    try{const simple=await import('./simple-start.mjs');resolvers={codex:()=>simple.resolveCliCommand('codex'),claude:()=>simple.resolveCliCommand('claude')};}
    catch{add('start.helper','fail','START_HELPER_MISSING','The start helper .workflow/lib/simple-start.mjs is missing or invalid. Restore the generated ZIP.');}
  }
  resolvers??={codex:resolveCodexCommand,claude:resolveClaudeCommand};
  for(const cli of [...new Set(report.assignments.map(agent=>agent.cli))]){
    let command,reason;try{command=await resolvers[cli]();}catch(error){if(!nativeStart&&error?.code==='SIMPLE_START_CLI_NOT_FOUND'&&Array.isArray(error.wrappers)&&error.wrappers.length&&error.wrappers.every(item=>typeof item==='string'))reason='Found only '+cli+'.cmd on PATH ('+error.wrappers.join(', ')+') and could not locate the official executable it starts. Reinstall it with its official installer or npm; doctor does not install or log in.';}
    if(!command){add(cli+'.command','fail','CLI_NOT_FOUND',reason||'Official '+cli+' executable was not resolved on PATH'+(cli==='claude'?' or in its official install location':'')+'. Install it separately; doctor does not install or log in.',{cli,resolved:false});continue;}
    add(cli+'.command','pass','CLI_RESOLVED','CLI command resolved; only version and authentication-status commands are requested.',{cli,resolved:true});
    const invoke=args=>executeReadOnly(command,args,{root,runProcess,environment});
    if(!nativeStart){
      // Simple start passes only --model and the first prompt, so the version is reference only.
      const version=cliVersion(cli,invoke(['--version']));
      add(cli+'.version',version?'info':'warning',version?'CLI_VERSION_DETECTED':'CLI_VERSION_UNKNOWN',version?'Installed version, shown for reference. Simple start requires no specific CLI version.':'The installed version could not be read within the bounded check. Simple start requires no specific CLI version; authentication is still checked.',{version});
      if(cli==='codex'&&(environment.OPENAI_FEDERATION_RULE_ID||environment.OPENAI_IDENTITY_TOKEN_FILE)){
        add(cli+'.auth','warning','AUTH_MANUAL_CHECK_REQUIRED','Federated authentication status can exchange an identity assertion. It is skipped by this read-only doctor; confirm sign-in in the official CLI.',{loggedIn:null});continue;
      }
      const loggedIn=loginState(cli,invoke(cli==='claude'?['auth','status']:['login','status']));
      add(cli+'.auth',loggedIn===true?'pass':loggedIn===false?'fail':'warning',loggedIn===true?'AUTH_PRESENT':loggedIn===false?'AUTH_MISSING':'AUTH_UNKNOWN',loggedIn===true?'Official status reports credentials present. Model access, quota, permission settings, and AI execution remain untested.':loggedIn===false?'Official status reports no login. Sign in separately using the official CLI.':'Official authentication status could not be confirmed within the bounded read-only check. Confirm sign-in in the official CLI window.',{loggedIn});
      continue;
    }
    const version=cliVersion(cli,invoke(['--version']));
    const supported=cli==='claude'?SUPPORTED_CLAUDE_INBOX_VERSIONS.includes(version):codexSupported(version);
    const testedAppBuild=cli==='codex'&&version===CODEX_TESTED_APP_BUILD;
    const unverifiedCodex=supported&&cli==='codex'&&version!==CODEX_ACCEPTANCE_BASELINE&&!testedAppBuild;
    add(cli+'.version',!supported?'fail':unverifiedCodex?'warning':'pass',!supported?'CLI_VERSION_UNSUPPORTED':cli==='claude'?'CLAUDE_PROTOCOL_VERSION_MATCH':unverifiedCodex?'CODEX_VERSION_UNVERIFIED':testedAppBuild?'CODEX_VERIFIED_APP_BUILD':'CODEX_VERIFIED_BASELINE',cli==='claude'?'Native inbox protocol integration supports Claude Code '+SUPPORTED_CLAUDE_INBOX_VERSIONS.join(' or ')+'; a version match does not establish acceptance for this project.':'Codex requires at least 0.162.1, or the explicitly tested app build '+CODEX_TESTED_APP_BUILD+'. The recorded Windows acceptance baseline is '+CODEX_ACCEPTANCE_BASELINE+'; the app build has separate native startup, model selection and file I/O checks. Other versions remain unverified.',{version,required:cli==='claude'?SUPPORTED_CLAUDE_INBOX_VERSIONS.join(' or '):'>=0.162.1 or '+CODEX_TESTED_APP_BUILD,verifiedVersion:cli==='claude'?null:CODEX_ACCEPTANCE_BASELINE,...(cli==='codex'?{testedAppVersion:CODEX_TESTED_APP_BUILD}:{})});
    if(!supported){add(cli+'.auth','warning','AUTH_NOT_CHECKED','Authentication status was not requested from an unsupported or unconfirmed CLI version.',{loggedIn:null});continue;}
    if(unverifiedCodex)add(cli+'.live_test','warning','CODEX_VERSION_NOT_LIVE_TESTED','This Codex version is neither the recorded Windows acceptance baseline nor the explicitly tested app build. Version 0.162.1 previously failed that machine\'s sandbox test.');
    if(testedAppBuild)add(cli+'.live_test','info','CODEX_APP_BUILD_TEST_SCOPE','Recorded Windows checks cover native thread startup, selected models, context reading, file write/read bytes, mixed-provider automatic handoff, question/answer resume and bounded result notices for this exact app build. Doctor does not run those checks or establish complete workflow acceptance for this project.');
    // Federated status may exchange a single-use assertion. Avoid that in this local read-only diagnosis.
    if(cli==='codex'&&(environment.OPENAI_FEDERATION_RULE_ID||environment.OPENAI_IDENTITY_TOKEN_FILE)){
      add(cli+'.auth','fail','AUTH_MANUAL_CHECK_REQUIRED','Federated authentication status can exchange an identity assertion. It is skipped by this read-only doctor.',{loggedIn:null});continue;
    }
    const loggedIn=loginState(cli,invoke(cli==='claude'?['auth','status']:['login','status']));
    add(cli+'.auth',loggedIn===true?'pass':'fail',loggedIn===true?'AUTH_PRESENT':loggedIn===false?'AUTH_MISSING':'AUTH_UNKNOWN',loggedIn===true?'Official status reports credentials present. Model access, quota, permission settings, and AI execution remain untested.':loggedIn===false?'Official status reports no login. Sign in separately using the official CLI.':'Official authentication status could not be confirmed within the bounded read-only check.',{loggedIn});
  }
  report.ok=!report.checks.some(check=>check.status==='fail');report.exitCode=report.ok?0:1;
  return report;
}

export function formatDoctorReport(report){
  // A warning (for example an unconfirmable status in simple mode) does not fail the exit status, so say it here.
  const warnings=report.checks.filter(check=>check.status==='warning').length;
  return ['Workflow doctor: '+(!report.ok?'preparation incomplete':warnings?'preparation checks passed with '+warnings+' warning(s) / 준비 확인 통과, 경고 '+warnings+'개: WARNING 항목을 확인하세요':'preparation checks passed'),...(report.workflowId?['Workflow: '+report.workflowId+' (default: '+report.defaultWorkflowId+')']:[]),...(report.startMode?['Start: '+(report.startMode==='simple'?'simple (official CLI in a new terminal window with a first prompt)':'native session binding for automatic handoff')]:[]),...report.checks.map(check=>'['+check.status.toUpperCase()+'] '+check.id+': '+check.message+(check.version?' Version: '+check.version:'')),report.notice,'Exit status: '+report.exitCode+' (0 no failed check, warnings may remain; 1 a check failed, including a required check that could not be confirmed; 2 invalid options)'].join('\n');
}
`+'\n'+normalizeConfig.toString()+'\n'+validateConfig.toString()+'\n';
}
