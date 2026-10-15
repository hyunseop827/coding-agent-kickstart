/** Finite per-window hosts and conservative, explicit workflow completion cleanup. */
export function getTerminalLifecycleSource(){
  return String.raw`import {readFile,writeFile,mkdir,stat,chmod,rename,realpath} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomUUID,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {createServer,connect} from 'node:net';
import {spawn,spawnSync} from 'node:child_process';
import {childEnvironment} from './native-codex.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const inside=(root,file)=>{const relative=path.relative(path.resolve(root),path.resolve(file));return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
const fail=reason=>{throw Object.assign(new Error(reason),{reason});};
const uuid=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function json(file){const info=await stat(file);if(!info.isFile()||info.size>2*1024*1024)fail('invalid_host_record');return JSON.parse(await readFile(file,'utf8'));}
async function atomic(file,value){const temp=file+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(value),{mode:0o600,flag:'wx'});await rename(temp,file);}
const delay=(ms,signal)=>new Promise((resolve,reject)=>{if(signal?.aborted){reject(new Error('cancelled'));return;}const abort=()=>{clearTimeout(timer);reject(new Error('cancelled'));};const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);signal?.addEventListener('abort',abort,{once:true});});
async function protect(directory){
  if(process.platform!=='win32'){await chmod(directory,0o700);return;}
  const script='$ErrorActionPreference="Stop"; $d=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("'+Buffer.from(directory).toString('base64')+'")); $s=[Security.Principal.WindowsIdentity]::GetCurrent().User; $a=[Security.AccessControl.DirectorySecurity]::new(); $a.SetAccessRuleProtection($true,$false); $a.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($s,"FullControl","ContainerInherit,ObjectInherit","None","Allow")); [IO.Directory]::SetAccessControl($d,$a); $v=[IO.Directory]::GetAccessControl($d); $r=@($v.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])); if(!$v.AreAccessRulesProtected -or $r.Count -ne 1 -or $r[0].IdentityReference -ne $s -or $r[0].FileSystemRights -ne "FullControl") { throw "Private host ACL verification failed" }';
  const result=spawnSync(path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',timeout:15000,windowsHide:true,shell:false,env:childEnvironment()});
  if(result.status!==0)fail('private_host_directory_unavailable');
}

/** No secret is returned or placed in launch.json / native public session metadata. */
export async function prepareTerminalHost({root,runDir,plan,config,workflow}){
  root=path.resolve(root);if(!inside(path.join(root,'.workflow/runtime'),runDir)||!['A','B'].includes(plan.agent)||!['claude','codex'].includes(plan.cli)||!uuid(plan.threadId||plan.sessionId))fail('invalid_host_plan');
  const hostId=randomUUID(),directory=path.join(runDir,plan.agent+'-host');await mkdir(directory,{mode:0o700});await protect(directory);
  const descriptorPath=path.join(directory,'descriptor.json');
  const descriptor={schemaVersion:1,hostId,root,directory,agent:plan.agent,cli:plan.cli,threadId:plan.threadId||plan.sessionId,model:plan.model??null,workflowId:workflow.id,configHash:hash(config),token:randomBytes(32).toString('hex'),address:process.platform==='win32'?'\\\\.\\pipe\\workflow-terminal-'+hostId:path.join(os.tmpdir(),'wft-'+randomBytes(8).toString('hex')+'.sock'),receiptPath:plan.receiptPath,executable:plan.executable,args:plan.args,env:plan.env||{}};
  if(process.platform!=='win32'&&Buffer.byteLength(descriptor.address)>104)fail('temporary_directory_path_too_long');
  await atomic(descriptorPath,descriptor);
  return {descriptorPath,hostId};
}
async function descriptorFor(root,control){
  if(!control||!uuid(control.hostId)||typeof control.descriptorPath!=='string'||!inside(path.join(root,'.workflow/runtime'),control.descriptorPath))fail('legacy_or_unknown_host');
  if(!inside(await realpath(path.join(root,'.workflow/runtime')),await realpath(control.descriptorPath)))fail('host_path_changed');
  const descriptor=await json(control.descriptorPath);
  if(descriptor.schemaVersion!==1||descriptor.root!==path.resolve(root)||descriptor.hostId!==control.hostId||descriptor.directory!==path.dirname(control.descriptorPath)||!/^[a-f0-9]{64}$/.test(descriptor.token))fail('host_binding_changed');
  return descriptor;
}
export function completionTargets({root,proof}){
  if(proof?.status!=='completed'||proof.cleanupRequired||proof.reportingError||proof.error)fail('workflow_not_cleanly_completed');
  const workflow=proof.snapshot?.workflow,config=proof.snapshot?.config;
  if(!workflow||!config||proof.workflowId!==workflow.id||!Array.isArray(proof.sessions))fail('completion_proof_missing');
  const primary=proof.notices?.at(-1);
  if(primary?.agentId!==workflow.primaryAgent||primary.status!=='delivered'||primary.toolCalls!==0||!primary.nativeTurnId)fail('completion_notice_not_delivered');
  const enabled=workflow.agents.filter(agent=>agent.enabled);
  if(!enabled.length||enabled.length>2||proof.sessions.length!==enabled.length)fail('session_proof_incomplete');
  return enabled.map(agent=>{
    const sessions=proof.sessions.filter(session=>session.agent===agent.id),session=sessions[0];
    if(sessions.length!==1||session.cli!==agent.cli||!session.terminalControl||!uuid(session.threadId)||!Number.isInteger(session.terminalPid)||session.terminalPid<1||typeof session.terminalStartedTicks!=='string'||!session.terminalStartedTicks)fail('legacy_or_unknown_host');
    if((session.model??null)!==proof.snapshot.modelAssignments?.[agent.id])fail('model_binding_changed');
    const attempt=proof.attempts?.filter(item=>item.agent===agent.id).at(-1),notice=proof.notices?.filter(item=>item.agentId===agent.id).at(-1),last=notice||attempt;
    if(!last||notice&&notice.status!=='delivered'||!notice&&attempt.status!=='completed'||typeof last.nativeTurnId!=='string'||!last.nativeTurnId||last.nativeThreadId!==session.threadId)fail('last_owned_turn_unknown');
    return {...session,model:session.model??null,lastOwnedTurnId:last.nativeTurnId,root:path.resolve(root),workflowId:workflow.id,configHash:hash(config)};
  });
}
async function inspect(target,signal){
  const module=await import(target.cli==='codex'?'./native-codex.mjs':'./native-claude.mjs');
  return (target.cli==='codex'?module.inspectCodexCompletion:module.inspectClaudeCompletion)({root:target.root,expected:target,workflowId:target.workflowId,configHash:target.configHash,signal});
}
async function exchange(descriptor,payload,signal){
  if(signal?.aborted)fail('cancelled');
  return new Promise((resolve,reject)=>{
    let text='',settled=false;const socket=connect(descriptor.address),timer=setTimeout(()=>finish(new Error('host_unresponsive')),12000);
    const abort=()=>finish(new Error('cancelled'));
    function finish(error,value){if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);socket.destroy();error?reject(error):resolve(value);}
    socket.on('connect',()=>socket.write(JSON.stringify({...payload,token:descriptor.token,hostId:descriptor.hostId})+'\n'));
    socket.setEncoding('utf8');socket.on('data',chunk=>{text+=chunk;if(Buffer.byteLength(text)>65536){finish(new Error('invalid_host_reply'));return;}const end=text.indexOf('\n');if(end>=0){try{finish(null,JSON.parse(text.slice(0,end)));}catch{finish(new Error('invalid_host_reply'));}}});
    socket.on('error',()=>finish(new Error('host_unavailable')));socket.on('end',()=>{if(!settled)finish(new Error('host_reply_missing'));});signal?.addEventListener('abort',abort,{once:true});
  });
}
function matchingHost(target,descriptor,status){
  return descriptor.root===target.root&&descriptor.agent===target.agent&&descriptor.cli===target.cli&&descriptor.threadId===target.threadId&&descriptor.model===target.model&&descriptor.workflowId===target.workflowId&&descriptor.configHash===target.configHash&&status?.status==='running'&&status.hostId===descriptor.hostId&&status.terminalPid===target.terminalPid&&status.terminalStartedTicks===target.terminalStartedTicks;
}
/** No external PID kill. Only a live authenticated host can terminate its own child. */
export async function closeCompletedTerminals({root,proof,signal,inspectSession=inspect,hostRequest=exchange,sleep=delay,readDescriptor=descriptorFor,closeMacTab=closeOwnedMacTab}={}){
  const closed=[];let targets,descriptors;
  try{
    targets=completionTargets({root,proof});descriptors=await Promise.all(targets.map(target=>readDescriptor(root,target.terminalControl)));
    const checkAll=async()=>{
      if(signal?.aborted)fail('cancelled');
      for(let index=0;index<targets.length;index++){
        const target=targets[index],descriptor=descriptors[index];
        const host=await hostRequest(descriptor,{type:'status'},signal);if(!matchingHost(target,descriptor,host))fail('host_binding_changed');
        const current=await inspectSession(target,signal);if(!current?.idle||current.lastOwnedTurnId!==target.lastOwnedTurnId)fail('native_activity_changed');
      }
    };
    await checkAll();
    // The primary completion notice announces this grace period. New user turns,
    // approvals and unknown state keep all windows open. No protocol offers an
    // atomic compare-and-exit; the host performs one final check before signalling.
    for(let elapsed=0;elapsed<5000;elapsed+=500){await sleep(500,signal);await checkAll();}
    for(let index=0;index<targets.length;index++){
      const target=targets[index],reply=await hostRequest(descriptors[index],{type:'close',target},signal);
      if(reply?.status!=='closed'||reply.hostId!==target.terminalControl.hostId)fail('host_declined_closure');
      closed.push({agent:target.agent,cli:target.cli,processExitConfirmed:true,windowClosure:process.platform==='darwin'?await closeMacTab(root,target.terminalControl):'terminal-profile-dependent'});
    }
    return {status:'closed',agents:closed,graceMs:5000,atomicExit:false};
  }catch(error){return {status:closed.length?'partial':'kept_open',reason:error.reason||'completion_or_host_unconfirmed',agents:closed,graceMs:5000,atomicExit:false};}
}

/** Match the freshly created Terminal tab by both window id and tty; never quit Terminal. */
export async function closeOwnedMacTab(root,control,{runProcess=spawnSync,platform=process.platform}={}){
  if(platform!=='darwin')return 'not-applicable';
  const descriptor=await descriptorFor(root,control),binding=await json(path.join(descriptor.directory,'mac-tab.json'));
  if(!Number.isSafeInteger(binding.windowId)||binding.windowId<1||!/^\/dev\/ttys[0-9]+$/.test(binding.tty))return 'tab-identity-unconfirmed';
  const source='tell application "Terminal"\nrepeat 30 times\nif not (exists window id '+binding.windowId+') then return "already-closed"\nrepeat with ownTab in tabs of window id '+binding.windowId+'\nif tty of ownTab is "'+binding.tty+'" then\nif not busy of ownTab then\nclose ownTab\nreturn "closed"\nend if\nend if\nend repeat\ndelay 0.1\nend repeat\nreturn "kept-open"\nend tell';
  const result=runProcess('/usr/bin/osascript',['-e',source],{encoding:'utf8',timeout:5000,shell:false,windowsHide:true,env:childEnvironment()});
  return result.status===0&&['closed','already-closed'].includes(String(result.stdout).trim())?'own-tab-closed':'tab-kept-open';
}
export async function recordMacTerminalTab({root,control,windowId,tty}){
  const descriptor=await descriptorFor(root,control);if(!Number.isSafeInteger(windowId)||windowId<1||!/^\/dev\/ttys[0-9]+$/.test(tty))fail('invalid_mac_tab_receipt');await atomic(path.join(descriptor.directory,'mac-tab.json'),{windowId,tty});
}

/** Lives only inside one explicitly opened project terminal, as parent of its CLI. */
export async function runTerminalHost({descriptorPath,spawnProcess=spawn,inspectSession=inspect,platform=process.platform}={}){
  const initial=await json(descriptorPath),descriptor=await descriptorFor(initial.root,{descriptorPath,hostId:initial.hostId});
  let terminal;
  if(platform==='win32')terminal=await json(descriptor.receiptPath);
  else {const stamp=spawnSync('/bin/ps',['-p',String(process.pid),'-o','lstart='],{encoding:'utf8',timeout:3000,shell:false});if(stamp.status!==0||!stamp.stdout.trim())fail('host_process_identity_unavailable');terminal={pid:process.pid,agent:descriptor.agent,processStartedTicks:stamp.stdout.trim()};await atomic(descriptor.receiptPath,terminal);}
  if(terminal.agent!==descriptor.agent||!Number.isInteger(terminal.pid)||typeof terminal.processStartedTicks!=='string'||!terminal.processStartedTicks||platform==='win32'&&terminal.pid!==process.ppid)fail('invalid_terminal_receipt');
  let child,closing=false,childEnded=false,exitCode=1,readyResolve;
  const ready=new Promise(resolve=>{readyResolve=resolve;});
  const finished=new Promise(resolve=>{
    child=spawnProcess(descriptor.executable,descriptor.args,{cwd:descriptor.root,stdio:'inherit',shell:false,windowsHide:false,env:{...childEnvironment(),...descriptor.env}});
    child.once('spawn',()=>readyResolve());child.once('error',()=>{childEnded=true;readyResolve();resolve();});child.once('close',code=>{childEnded=true;exitCode=closing?0:(Number.isInteger(code)?code:1);resolve();});
  });
  await ready;if(childEnded)return {exitCode:1};
  const status=()=>({status:childEnded?'closed':'running',hostId:descriptor.hostId,terminalPid:terminal.pid,terminalStartedTicks:terminal.processStartedTicks});
  const sockets=new Set();
  const server=createServer(socket=>{
    sockets.add(socket);socket.once('close',()=>sockets.delete(socket));
    const controller=new AbortController(),deadline=Date.now()+11000;
    const expire=setTimeout(()=>{controller.abort();socket.destroy();},11000);
    socket.once('close',()=>{clearTimeout(expire);controller.abort();});
    let text='',handled=false;socket.setEncoding('utf8');socket.on('error',()=>{});
    socket.on('data',chunk=>{if(handled)return;text+=chunk;if(Buffer.byteLength(text)>65536){socket.destroy();return;}const end=text.indexOf('\n');if(end<0)return;handled=true;
      Promise.resolve().then(async()=>{
        const request=JSON.parse(text.slice(0,end)),provided=Buffer.from(String(request.token||'')),secret=Buffer.from(descriptor.token);
        if(request.hostId!==descriptor.hostId||provided.length!==secret.length||!timingSafeEqual(provided,secret))fail('unauthorized_host_request');
        if(request.type==='status')return status();
        if(request.type!=='close'||closing||childEnded)fail('host_not_closable');
        const target=request.target;
        if(!matchingHost(target,descriptor,status())||!same(target.terminalControl,{descriptorPath,hostId:descriptor.hostId}))fail('host_binding_changed');
        const observed=await inspectSession(target,controller.signal);
        if(!observed?.idle||observed.lastOwnedTurnId!==target.lastOwnedTurnId||observed.cliPid!==undefined&&observed.cliPid!==child.pid)fail('native_activity_changed');
        if(controller.signal.aborted||socket.destroyed||Date.now()>=deadline||childEnded||closing)fail('closure_request_expired');
        // Uses the ChildProcess handle spawned here, never a PID supplied by the caller.
        closing=true;if(!child.kill('SIGTERM')){closing=false;fail('child_exit_unconfirmed');}
        let timer;const ended=await Promise.race([finished.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),5000);})]);clearTimeout(timer);
        if(!ended){closing=false;fail('child_exit_unconfirmed');}
        return {status:'closed',hostId:descriptor.hostId};
      }).then(value=>socket.end(JSON.stringify(value)+'\n'),()=>socket.end(JSON.stringify({status:'kept_open',reason:'closure_unconfirmed'})+'\n'));
    });
  });
  try{
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(descriptor.address,resolve);});if(platform!=='win32')await chmod(descriptor.address,0o600);
    await atomic(path.join(descriptor.directory,'host.json'),{schemaVersion:1,hostId:descriptor.hostId,hostPid:process.pid,childPid:child.pid,...status()});
    await finished;await new Promise(resolve=>server.close(resolve));
    await atomic(path.join(descriptor.directory,'host.json'),{schemaVersion:1,hostId:descriptor.hostId,status:'closed',exitCode});
    return {exitCode};
  }catch(error){
    // Startup failure can only clean up the child created in this function.
    for(const socket of sockets)socket.destroy();if(server.listening)await new Promise(resolve=>server.close(resolve));
    if(!childEnded){child.kill('SIGTERM');let timer;await Promise.race([finished,new Promise(resolve=>{timer=setTimeout(resolve,5000);})]);clearTimeout(timer);if(!childEnded){child.kill('SIGKILL');await Promise.race([finished,new Promise(resolve=>{timer=setTimeout(resolve,2000);})]);clearTimeout(timer);}}
    throw error;
  }
}
if(process.argv[2]==='host'&&process.argv[3]&&path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  try{const result=await runTerminalHost({descriptorPath:path.resolve(process.argv[3])});process.exitCode=result.exitCode;}
  catch{console.error('Workflow terminal host failed. No other terminal was closed.');process.exitCode=1;}
}
`;
}
