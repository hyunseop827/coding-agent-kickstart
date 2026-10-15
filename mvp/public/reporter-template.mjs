/** Finite-run reporting through managed MCP, OAuth MCP, or a portable HTTPS API. */
export function getReporterSource() {
  return String.raw`import {mkdir, open, readFile, rename, unlink, stat} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONNECTOR_ID=/^asdk_app_sites_[a-f0-9]{32}$/;
const RUN_ID=/^[a-z0-9][a-z0-9-]{0,95}$/;
const STAGE_ID=/^[a-z][a-z0-9-]{0,63}$/;
const TYPES=['run_started','stage_started','progress','handoff','question','answer','stage_completed','run_completed','run_failed','run_paused'];
// Leave room for the JSON-RPC envelope in the server's 256 KiB HTTP limit.
const MAX_BATCH_BYTES=256*1024-4096, MAX_OUTBOX_BYTES=32*1024*1024, MAX_PENDING=10000;
const queues=new Map();
const stamp=()=>new Date().toISOString();
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fail=(message,code='REPORTING_INVALID')=>{const error=new Error(message);error.code=code;throw error;};
const clone=value=>JSON.parse(JSON.stringify(value));
const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}};

function settings(config) {
  const value=config?.reporting;
  if(value===undefined||value?.enabled===false)return null;
  if(!isObject(value)||value.enabled!==true)fail('Reporting enabled must be a boolean.');
  if(typeof value.projectId!=='string'||!UUID.test(value.projectId))fail('Reporting requires the project UUID saved by the website.');
  if(value.transport!==undefined&&!['managed-mcp','oauth-mcp','https'].includes(value.transport))fail('Unsupported reporting transport.');
  let url;try{url=new URL(value.siteUrl);}catch{fail('Reporting requires an HTTPS web origin.');}
  const local=value.transport==='https'&&url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname);
  if((url.protocol!=='https:'&&!local)||url.username||url.password||url.search||url.hash||url.pathname!=='/'||url.origin!==value.siteUrl)fail('Reporting requires an HTTPS web origin without credentials, a path, query, or fragment.');
  for(const key of ['apiUrl','mcpUrl'])if(value[key]!==undefined){let endpoint;try{endpoint=new URL(value[key]);}catch{fail('Invalid reporting endpoint.');}if(endpoint.origin!==url.origin||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname==='/'||/%(?:2f|5c|2e)/i.test(endpoint.pathname))fail('Reporting endpoints must be paths on the configured web origin.');}
  if(value.transport==='https'&&(value.connectorId!==undefined||value.mcpUrl!==undefined||value.server!==undefined))fail('HTTPS reporting cannot include MCP settings.');
  if(value.server!==undefined&&(typeof value.server!=='string'||!value.server||value.server.length>200||/[\s\u0000-\u001f\u007f]/u.test(value.server)))fail('Reporting MCP server must be a nonempty name of at most 200 characters.');
  if(value.connectorId!==undefined&&(typeof value.connectorId!=='string'||!CONNECTOR_ID.test(value.connectorId)))fail('Reporting connectorId must be the exact managed Sites app ID.');
  return {projectId:value.projectId.toLowerCase(),siteUrl:url.origin,...Object.fromEntries(['transport','apiUrl','mcpUrl','server','connectorId'].filter(key=>value[key]!==undefined).map(key=>[key,value[key]]))};
}

function carrier(config,workflowId) {
  if(typeof workflowId!=='string'||!STAGE_ID.test(workflowId))fail('Reporting requires a valid workflow ID.');
  const workflow=config?.workflows?.find(item=>item.id===workflowId);
  if(!workflow||!Array.isArray(workflow.agents))fail('Reporting workflow was not found in the run configuration.');
  const agents=workflow.agents.filter(item=>item?.enabled===true&&['codex','claude'].includes(item.cli)&&['A','B'].includes(item.id));
  const codex=agents.filter(item=>item.cli==='codex');
  const agent=codex.find(item=>item.id===workflow.primaryAgent)||codex[0]||agents.find(item=>item.id===workflow.primaryAgent)||agents[0];
  if(!agent)fail('Web reporting requires an enabled workflow agent.','REPORTING_UNSUPPORTED');
  return {agentId:agent.id,cli:agent.cli};
}

function shortened(value,maximum,label) {
  if(typeof value!=='string')fail(label+' must be text.');
  if(value.length<=maximum)return value;
  const marker=' [truncated]';let prefix=value.slice(0,maximum-marker.length);
  if(/[\uD800-\uDBFF]$/.test(prefix))prefix=prefix.slice(0,-1);
  return prefix+marker;
}

/** Explicit public fields only: no raw prompts, model reasoning, tool bodies, or tokens. */
function publicEvent(input) {
  if(!isObject(input)||!TYPES.includes(input.type))fail('Unsupported public workflow event type.');
  if(typeof input.runId!=='string'||!RUN_ID.test(input.runId))fail('Reporting requires a valid run ID.');
  if(typeof input.workflowId!=='string'||!STAGE_ID.test(input.workflowId))fail('Reporting requires a valid workflow ID.');
  const at=input.at===undefined?stamp():input.at;
  if(typeof at!=='string'||at.length>80||!at.includes('T')||!Number.isFinite(Date.parse(at)))fail('Event at must be an ISO timestamp.');
  const event={id:randomUUID(),type:input.type,at,message:shortened(input.message??'',4000,'Event message')};
  if(input.agentId!==undefined){if(!['A','B'].includes(input.agentId))fail('Event agentId must be A or B.');event.agentId=input.agentId;}
  if(input.stageId!==undefined){if(typeof input.stageId!=='string'||!STAGE_ID.test(input.stageId))fail('Event stageId is invalid.');event.stageId=input.stageId;}
  if(input.status!==undefined){if(typeof input.status!=='string'||!input.status.trim()||input.status.length>40)fail('Event status must be nonempty text of at most 40 characters.');event.status=input.status;}
  if(input.evidence!==undefined&&(!Array.isArray(input.evidence)||input.evidence.some(item=>typeof item!=='string')))fail('Event evidence must contain text entries.');
  event.evidence=(input.evidence||[]).slice(0,20).map(item=>shortened(item,1000,'Evidence'));
  if((input.evidence||[]).length>20)event.evidence[19]='[Additional evidence omitted: '+(input.evidence.length-19)+']';
  return {runId:input.runId,workflowId:input.workflowId,event};
}

function validateStoredEvent(event) {
  if(!isObject(event)||Object.keys(event).some(key=>!['id','type','at','message','agentId','stageId','status','evidence'].includes(key)))fail('Reporting outbox contains unsupported event fields.','REPORTING_OUTBOX_INVALID');
  if(typeof event.id!=='string'||!UUID.test(event.id)||!TYPES.includes(event.type)||typeof event.at!=='string'||event.at.length>80||!event.at.includes('T')||!Number.isFinite(Date.parse(event.at))||typeof event.message!=='string'||event.message.length>4000)fail('Reporting outbox contains an invalid event.','REPORTING_OUTBOX_INVALID');
  if(event.agentId!==undefined&&!['A','B'].includes(event.agentId)||event.stageId!==undefined&&(typeof event.stageId!=='string'||!STAGE_ID.test(event.stageId))||event.status!==undefined&&(typeof event.status!=='string'||!event.status.trim()||event.status.length>40))fail('Reporting outbox contains invalid event metadata.','REPORTING_OUTBOX_INVALID');
  if(!Array.isArray(event.evidence)||event.evidence.length>20||event.evidence.some(item=>typeof item!=='string'||item.length>1000))fail('Reporting outbox contains invalid evidence.','REPORTING_OUTBOX_INVALID');
}

async function atomicJSON(file,value) {
  const text=JSON.stringify(value)+'\n';
  if(Buffer.byteLength(text)>MAX_OUTBOX_BYTES)fail('Reporting outbox reached 32 MiB. Restore the Site connection and flush existing events before recording more.','REPORTING_OUTBOX_FULL');
  const temporary=file+'.'+randomUUID()+'.tmp';let handle;
  try {handle=await open(temporary,'wx',0o600);await handle.writeFile(text,'utf8');await handle.sync();await handle.close();handle=null;await rename(temporary,file);}
  catch(error){await handle?.close().catch(()=>{});await unlink(temporary).catch(()=>{});throw error;}
}

function unwrap(result) {
  if(!isObject(result)||result.isError===true)fail('The Site MCP tool rejected the request.','REPORTING_REMOTE_ERROR');
  if(isObject(result.structuredContent))return result.structuredContent;
  const candidates=(Array.isArray(result.content)?result.content:[]).filter(item=>item?.type==='text'&&typeof item.text==='string');
  if(candidates.length===1){try{const data=JSON.parse(candidates[0].text);if(isObject(data))return data;}catch{}}
  fail('The Site MCP tool returned no valid acknowledgement.','REPORTING_BAD_ACK');
}

function acknowledge(result,batch) {
  const data=unwrap(result), run=data.run;
  const accepted=data.acceptedEventIds, duplicates=data.duplicateEventIds;
  if(!isObject(run)||run.projectId!==batch.projectId||(run.runId??run.id)!==batch.runId||run.workflowId!==batch.workflowId||!Number.isSafeInteger(data.lastCursor)||data.lastCursor<1||!Array.isArray(accepted)||!Array.isArray(duplicates)||data.accepted!==accepted.length||data.duplicates!==duplicates.length)fail('The Site acknowledgement does not match this run.','REPORTING_BAD_ACK');
  const ids=[...accepted,...duplicates], expected=new Set(batch.events.map(item=>item.id));
  if(ids.length!==expected.size||new Set(ids).size!==ids.length||ids.some(id=>!expected.has(id)))fail('The Site did not acknowledge every queued event.','REPORTING_BAD_ACK');
  return data.lastCursor;
}

function serialize(file,operation) {
  const previous=queues.get(file)||Promise.resolve();
  const result=previous.catch(()=>{}).then(operation);
  const tail=result.catch(()=>{});queues.set(file,tail);
  tail.finally(()=>{if(queues.get(file)===tail)queues.delete(file);});
  return result;
}

/** Every method is finite. A failed send stays pending and rejects visibly. */
export function createRunReporter({root,config,callTool}={}) {
  const destination=settings(config);
  if(!destination){const disabled=async()=>({enabled:false,pending:0,delivered:0});return {report:disabled,flush:disabled,preflight:disabled};}
  if(typeof root!=='string'||!path.isAbsolute(root))fail('Reporting requires an absolute project directory.');
  const snapshot=clone(config), directory=path.join(root,'.workflow','reporting'), file=path.join(directory,'outbox.json'), lockFile=path.join(directory,'outbox.lock');
  const invoke=callTool|| (async(args,{cli})=>{
    if(destination.transport==='https')return (await import('./https-reporter.mjs')).callWorkflowHttpsTool({...args,config:snapshot});
    if(destination.transport==='oauth-mcp'||cli==='claude'){
      if(destination.transport==='managed-mcp')fail('A managed MCP connection requires an enabled Codex agent. Use independent OAuth or HTTPS reporting.','REPORTING_AUTH_REQUIRED');
      return (await import('./mcp-oauth.mjs')).callWorkflowMcpTool({...args,config:snapshot});
    }
    return (await import('./native-codex.mjs')).callConfiguredMcpTool(args);
  });
  if(typeof invoke!=='function')fail('Reporting transport must be a function.');

  async function takeLock() {
    await mkdir(directory,{recursive:true});
    const owner={pid:process.pid,token:randomUUID()};
    for(let attempt=0;attempt<2;attempt++) {
      try {const handle=await open(lockFile,'wx',0o600);try{await handle.writeFile(JSON.stringify(owner));await handle.sync();}finally{await handle.close();}return async()=>{const current=JSON.parse(await readFile(lockFile,'utf8'));if(current.token===owner.token)await unlink(lockFile);};}
      catch(error) {
        if(error.code!=='EEXIST')throw error;
        const recovery=lockFile+'.recovery';let handle;
        try{handle=await open(recovery,'wx',0o600);}catch{fail('Another reporter is checking the outbox lock. Retry after that process finishes.','REPORTING_LOCKED');}
        try{const current=JSON.parse(await readFile(lockFile,'utf8'));if(!Number.isInteger(current.pid)||current.pid<1||alive(current.pid))fail('Another process is reporting this project. Retry after it finishes.','REPORTING_LOCKED');await unlink(lockFile);}
        catch(recoveryError){if(recoveryError.code!=='ENOENT')throw recoveryError;}
        finally{await handle.close();await unlink(recovery);}
      }
    }
    fail('Could not acquire the reporting outbox lock.','REPORTING_LOCKED');
  }

  async function load() {
    let state;
    try{if((await stat(file)).size>MAX_OUTBOX_BYTES)fail('Reporting outbox exceeds 32 MiB. Inspect it before retrying.','REPORTING_OUTBOX_INVALID');state=JSON.parse(await readFile(file,'utf8'));}
    catch(error){if(error.code==='ENOENT')return {schemaVersion:1,destination,runs:{},pending:[],lastError:null};throw error;}
    if(!isObject(state)||state.schemaVersion!==1||!isObject(state.runs)||!Array.isArray(state.pending)||state.pending.length>MAX_PENDING)fail('Reporting outbox is invalid. Preserve it for recovery.','REPORTING_OUTBOX_INVALID');
    if(JSON.stringify(state.destination)!==JSON.stringify(destination))fail('Reporting destination changed. Preserve or finish the existing outbox before connecting this folder to another Site project.','REPORTING_DESTINATION_CHANGED');
    for(const [id,run] of Object.entries(state.runs))if(!RUN_ID.test(id)||!isObject(run)||!STAGE_ID.test(run.workflowId)||!['A','B'].includes(run.agentId)||(run.cli!==undefined&&!['codex','claude'].includes(run.cli))||!Number.isSafeInteger(run.lastCursor)||run.lastCursor<0)fail('Reporting outbox run metadata is invalid.','REPORTING_OUTBOX_INVALID');
    const ids=new Set();
    for(const item of state.pending) {
      if(!isObject(item)||!Object.hasOwn(state.runs,item.runId)||state.runs[item.runId].workflowId!==item.workflowId)fail('Reporting outbox refers to an unknown run.','REPORTING_OUTBOX_INVALID');
      validateStoredEvent(item.event);
      if(ids.has(item.event.id))fail('Reporting outbox contains duplicate event IDs.','REPORTING_OUTBOX_INVALID');
      ids.add(item.event.id);
    }
    return state;
  }

  function nextBatch(state) {
    const first=state.pending[0], batch={projectId:destination.projectId,runId:first.runId,workflowId:first.workflowId,events:[]};
    // Keep headroom for authentication and bookkeeping on free hosted APIs.
    // D1 batch SQL statements are not assumed to equal Worker subrequests.
    const maximumEvents=destination.transport==='https'?40:100;
    for(const item of state.pending) {
      if(item.runId!==first.runId||batch.events.length===maximumEvents)break;
      batch.events.push(item.event);
      if(Buffer.byteLength(JSON.stringify(batch))>MAX_BATCH_BYTES){batch.events.pop();break;}
    }
    if(!batch.events.length)fail('A queued event exceeds the Site batch limit.','REPORTING_OUTBOX_INVALID');
    return batch;
  }

  async function transmit(state) {
    let delivered=0,lastCursor=0;
    while(state.pending.length) {
      const batch=nextBatch(state), agentId=state.runs[batch.runId].agentId;
      let result;
      try{result=await invoke({root,agentId,server:destination.server,tool:'workflow_record_events',arguments:clone(batch),expectedOrigin:destination.siteUrl,...(destination.connectorId===undefined?{}:{expectedConnectorId:destination.connectorId})},{cli:state.runs[batch.runId].cli||'codex'});}
      catch(cause){const auth=['AUTH_NOT_CONNECTED','AUTH_CLIENT_REGISTRATION_REQUIRED','AUTH_EXPIRED','MCP_AUTH_REQUIRED','HTTPS_AUTH_REQUIRED','HTTPS_REPORTING_NOT_CONNECTED','HTTPS_REPORTING_REJECTED','REPORTING_AUTH_REQUIRED'].includes(cause.code);const error=new Error(auth?'Connect this project to its web service before retrying synchronization.':'The authenticated web call failed. Check the connection and project ownership.');error.code=auth?'REPORTING_AUTH_REQUIRED':'REPORTING_TRANSPORT_FAILED';error.cause=cause;throw error;}
      const cursor=acknowledge(result,batch);
      if(cursor<state.runs[batch.runId].lastCursor)fail('The Site acknowledgement cursor moved backwards.','REPORTING_BAD_ACK');
      // Persist the acknowledgement before changing the working state. If this
      // write fails, retrying the original UUIDs remains safe on the server.
      const next={...state,pending:state.pending.slice(batch.events.length),runs:{...state.runs,[batch.runId]:{...state.runs[batch.runId],lastCursor:cursor}},lastError:null};
      await atomicJSON(file,next);Object.assign(state,next);
      delivered+=batch.events.length;lastCursor=Math.max(lastCursor,cursor);
    }
    return {enabled:true,pending:0,delivered,lastCursor};
  }

  async function attempt(state) {
    try{return await transmit(state);}
    catch(cause) {
      const code=typeof cause.code==='string'&&cause.code.startsWith('REPORTING_')?cause.code:'REPORTING_STORAGE_FAILED';
      const detail=code==='REPORTING_BAD_ACK'?'The web service did not return a complete acknowledgement.':code==='REPORTING_AUTH_REQUIRED'?'Connect this project first: use workflow.mjs connect --token-file FILE for HTTPS, or a registered OAuth client for OAuth MCP. See README-workflow.md.':code==='REPORTING_TRANSPORT_FAILED'?'The authenticated web call failed.':'Reporting could not be completed.';
      // This text can become a public run_failed message: name the outbox relative
      // to the project folder. The absolute path stays in error.outboxPath only.
      const message=detail+' '+state.pending.length+' event(s) remain in .workflow/reporting/outbox.json under the project folder. Restore the connection and retry flush; do not start a duplicate workflow run.';
      state.lastError={at:stamp(),code,message};
      // Never replace the only durable copy when saving an error also fails.
      let persistenceError;try{await atomicJSON(file,state);}catch(error){persistenceError=error;}
      const error=new Error(message);error.code=code;error.pending=state.pending.length;error.outboxPath=file;error.cause=cause;if(persistenceError)error.persistenceError=persistenceError;throw error;
    }
  }

  function locked(operation) {
    return serialize(file,async()=>{const release=await takeLock();try{return await operation(await load());}finally{await release();}});
  }

  return {
    report(input) {
      // Capture caller-owned data now so later mutation cannot alter a queued event.
      let item,agentId,cli;try{item=publicEvent(input);({agentId,cli}=carrier(snapshot,item.workflowId));}catch(error){return Promise.reject(error);}
      return locked(async state=>{
        const previous=Object.hasOwn(state.runs,item.runId)?state.runs[item.runId]:null;
        if(!previous&&item.event.type!=='run_started')fail('The first recorded event of a run must be run_started.');
        if(previous&&(previous.workflowId!==item.workflowId||previous.agentId!==agentId||(previous.cli||'codex')!==cli))fail('Reporting run workflow or authenticated agent changed. Use its saved configuration.','REPORTING_RUN_CONFLICT');
        if(state.pending.length>=MAX_PENDING)fail('Reporting outbox reached 10,000 pending events. Flush it before recording more.','REPORTING_OUTBOX_FULL');
        if(!previous)state.runs[item.runId]={workflowId:item.workflowId,agentId,cli,lastCursor:0};
        state.pending.push(item);await atomicJSON(file,state);
        return {...await attempt(state),eventId:item.event.id};
      });
    },
    flush() {return locked(state=>attempt(state));},
    preflight({workflowId=snapshot.defaultWorkflowId}={}) {
      let agentId,cli;try{({agentId,cli}=carrier(snapshot,workflowId));}catch(error){return Promise.reject(error);}
      return locked(async state=>({...await attempt(state),agentId,cli,authenticationVerified:false,note:'The first run_started acknowledgement verifies Site authentication and project ownership before work begins.'}));
    }
  };
}
`;
}
