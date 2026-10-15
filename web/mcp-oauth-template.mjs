/** Optional direct MCP OAuth client. Credentials are created by explicit login, never imported from another CLI. */
export function getMcpOAuthSource() {
  return String.raw`import {mkdir,open,readFile,rename,unlink,lstat} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';

const MAX_BYTES=256*1024, CREDENTIAL_LIMIT=64*1024, PROTOCOL='2025-06-18';
const TOOLS=new Set(['workflow_record_events','workflow_get_run']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fail=(code,message)=>{const error=new Error(message);error.code=code;throw error;};
const nonce=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
/** Protect only a newly created, still-empty credential file, never its parent directory. */
export function protectCredentialFile(file,{platform=process.platform,run=spawnSync}={}) {
  if(platform!=='win32')return;
  const encoded=Buffer.from(file,'utf8').toString('base64');
  const script='$ErrorActionPreference="Stop"; $taskFile=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("'+encoded+'")); $taskSid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $taskAcl=[Security.AccessControl.FileSecurity]::new(); $taskAcl.SetAccessRuleProtection($true,$false); $taskAcl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($taskSid,"FullControl","Allow")); [IO.File]::SetAccessControl($taskFile,$taskAcl); $taskVerified=[IO.File]::GetAccessControl($taskFile); $taskRules=@($taskVerified.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])); if (!$taskVerified.AreAccessRulesProtected -or $taskRules.Count -ne 1 -or $taskRules[0].IdentityReference -ne $taskSid -or $taskRules[0].AccessControlType -ne "Allow" -or $taskRules[0].FileSystemRights -ne "FullControl") { throw "Private credential ACL verification failed" }';
  const command=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const result=run(command,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,shell:false,encoding:'utf8',timeout:15000});
  if(result.status!==0)fail('CREDENTIAL_ACL_FAILED','The operating system could not protect the local credential file. No new credential was saved.');
}
export async function writePrivateCredentials(file,value,{protect=protectCredentialFile}={}) {
  const temporary=file+'.'+nonce()+'.tmp';let handle;
  try {
    handle=await open(temporary,'wx',0o600);
    // mode:0600 is sufficient on POSIX, but does not limit a Windows DACL.
    // Apply and verify the DACL BEFORE any token bytes reach disk.
    await protect(temporary);await handle.writeFile(JSON.stringify(value)+'\n');await handle.sync();await handle.close();handle=null;
    await rename(temporary,file);
  } finally {if(handle)await handle.close();await unlink(temporary).catch(()=>{});}
}
function https(value,label) {
  let url;try{url=new URL(value);}catch{fail('AUTH_INVALID_CONFIG',label+' must be an HTTPS URL.');}
  if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search)fail('AUTH_INVALID_CONFIG',label+' must be HTTPS without credentials, query, or fragment.');
  return url;
}
function destination(config) {
  const reporting=config?.reporting;
  if(!object(reporting)||reporting.enabled!==true)fail('AUTH_INVALID_CONFIG','Enable web reporting before connecting.');
  const origin=https(reporting.siteUrl,'Site origin');
  if(origin.pathname!=='/')fail('AUTH_INVALID_CONFIG','Site URL must contain only the HTTPS origin.');
  if(typeof reporting.projectId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reporting.projectId))fail('AUTH_INVALID_CONFIG','Reporting project ID must be a UUID.');
  const endpoint=https(reporting.mcpUrl||origin.origin+'/mcp','MCP endpoint');
  if(endpoint.origin!==origin.origin)fail('AUTH_DESTINATION_MISMATCH','MCP endpoint must belong to the configured Site.');
  return {origin:origin.origin,endpoint:endpoint.href,projectId:reporting.projectId.toLowerCase()};
}
function options(input={}) {
  const requestTimeoutMs=input.requestTimeoutMs??15000;
  if(!Number.isFinite(requestTimeoutMs)||requestTimeoutMs<1||requestTimeoutMs>60000)fail('AUTH_INVALID_CONFIG','Request timeout must be between 1 and 60000 milliseconds.');
  return {fetchImpl:input.fetchImpl||fetch,now:input.now||Date.now,requestTimeoutMs};
}
async function boundedResponse(response,maximum=MAX_BYTES) {
  const declared=Number(response.headers.get('content-length'));
  if(Number.isFinite(declared)&&declared>maximum)fail('MCP_RESPONSE_TOO_LARGE','Response exceeded the allowed size.');
  if(!response.body)return '';
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maximum)fail('MCP_RESPONSE_TOO_LARGE','Response exceeded the allowed size.');chunks.push(value);}}
  catch(error){await reader.cancel().catch(()=>{});throw error;}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('MCP_INVALID_RESPONSE','Response must contain valid UTF-8.');}
}
async function request(url,init,opts,maximum=MAX_BYTES) {
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),opts.requestTimeoutMs);
  try {
    const response=await opts.fetchImpl(url,{...init,redirect:'error',signal:controller.signal});
    if(response.redirected||(response.url&&response.url!==String(url))||response.status>=300&&response.status<400)fail('AUTH_REDIRECT_REJECTED','HTTP redirects are not accepted for MCP or OAuth requests.');
    const body=await boundedResponse(response,maximum);
    return {status:response.status,headers:response.headers,body};
  } catch(error) {
    if(['AUTH_REDIRECT_REJECTED','MCP_RESPONSE_TOO_LARGE','MCP_INVALID_RESPONSE'].includes(error.code))throw error;
    fail(controller.signal.aborted?'AUTH_TIMEOUT':'AUTH_NETWORK_ERROR',controller.signal.aborted?'MCP/OAuth request timed out.':'MCP/OAuth request failed; credentials were not logged.');
  } finally {clearTimeout(timer);}
}
function json(response,label) {
  if(!/^application\/(?:[a-z0-9.+-]*\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))fail('AUTH_INVALID_METADATA',label+' did not return JSON.');
  let value;try{value=JSON.parse(response.body);}catch{fail('MCP_INVALID_RESPONSE',label+' returned invalid JSON.');}
  if(!object(value))fail('MCP_INVALID_RESPONSE',label+' must return an object.');return value;
}
async function discover(target,opts,expectedIssuer) {
  const initial=await request(target.endpoint,{method:'GET',headers:{Accept:'application/json, text/event-stream'}},opts);
  const challenge=initial.headers.get('www-authenticate')||'';
  const match=challenge.match(/(?:^|[,\s])resource_metadata="([^"\s]+)"/i);
  const resourceUrl=match?https(match[1],'Protected resource metadata'):new URL('/.well-known/oauth-protected-resource'+new URL(target.endpoint).pathname,target.origin);
  if(resourceUrl.origin!==target.origin)fail('AUTH_DESTINATION_MISMATCH','Protected resource metadata must belong to the configured Site.');
  const resourceResponse=await request(resourceUrl.href,{headers:{Accept:'application/json'}},opts);
  if(resourceResponse.status!==200)fail('AUTH_DISCOVERY_FAILED','Site OAuth resource metadata is unavailable.');
  const resource=json(resourceResponse,'Protected resource metadata');
  if(resource.resource!==target.endpoint)fail('AUTH_RESOURCE_MISMATCH','OAuth resource does not exactly match this MCP endpoint.');
  if(!Array.isArray(resource.authorization_servers)||resource.authorization_servers.length!==1)fail('AUTH_DISCOVERY_FAILED','Exactly one authorization server must be advertised.');
  const issuer=https(resource.authorization_servers[0],'Authorization server');
  if(expectedIssuer&&issuer.href!==https(expectedIssuer,'Expected authorization server').href)fail('AUTH_ISSUER_MISMATCH','Authorization server differs from the configured issuer.');
  const suffix=issuer.pathname==='/'?'':issuer.pathname.replace(/\/$/,'');
  const candidates=[issuer.origin+'/.well-known/oauth-authorization-server'+suffix,issuer.origin+suffix+'/.well-known/openid-configuration'];
  let metadata;
  for(const candidate of candidates){
    const response=await request(candidate,{headers:{Accept:'application/json'}},opts);
    if(response.status===200&&/^application\/(?:[a-z0-9.+-]*\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')){metadata=json(response,'Authorization server metadata');break;}
  }
  if(!metadata)fail('AUTH_DISCOVERY_FAILED','Authorization server metadata is unavailable.');
  if(typeof metadata.issuer!=='string'||https(metadata.issuer,'Metadata issuer').href!==issuer.href)fail('AUTH_ISSUER_MISMATCH','Authorization metadata issuer does not match discovery.');
  for(const name of ['authorization_endpoint','token_endpoint'])if(https(metadata[name],name).origin!==issuer.origin)fail('AUTH_DESTINATION_MISMATCH','OAuth endpoints must belong to the advertised authorization server.');
  if(metadata.registration_endpoint&&https(metadata.registration_endpoint,'Registration endpoint').origin!==issuer.origin)fail('AUTH_DESTINATION_MISMATCH','Registration endpoint must belong to the authorization server.');
  if(!Array.isArray(metadata.code_challenge_methods_supported)||!metadata.code_challenge_methods_supported.includes('S256'))fail('AUTH_PKCE_REQUIRED','The authorization server must support PKCE S256.');
  const challengeScopes=challenge.match(/(?:^|[,\s])scope="([^"\r\n]*)"/i)?.[1];
  const scopes=(challengeScopes?challengeScopes.split(/\s+/):Array.isArray(resource.scopes_supported)?resource.scopes_supported:[]).filter(Boolean);
  if(scopes.length>100||scopes.some(value=>typeof value!=='string'||!value||value.length>200||/[^\x21\x23-\x5b\x5d-\x7e]/.test(value))||scopes.join(' ').length>8192)fail('AUTH_INVALID_METADATA','Invalid OAuth scopes.');
  if(Array.isArray(resource.scopes_supported)&&resource.scopes_supported.includes('offline_access')&&!scopes.includes('offline_access'))scopes.push('offline_access');
  return {...metadata,issuer:issuer.href,resource:target.endpoint,scopes:[...new Set(scopes)]};
}
function localPaths(root){return {directory:path.join(root,'.workflow','runtime'),file:path.join(root,'.workflow','runtime','mcp-oauth.json'),lock:path.join(root,'.workflow','runtime','mcp-oauth.lock')};}
async function locked(root,action) {
  const paths=localPaths(root);await mkdir(paths.directory,{recursive:true,mode:0o700});let handle;
  for(const directory of [path.join(root,'.workflow'),paths.directory]){const entry=await lstat(directory);if(!entry.isDirectory()||entry.isSymbolicLink())fail('AUTH_INVALID_CREDENTIALS','MCP credentials require a local project runtime directory without symbolic links.');}
  try{handle=await open(paths.lock,'wx',0o600);}catch(error){if(error.code==='EEXIST')fail('AUTH_BUSY','Another MCP authorization or token refresh is active. If its process ended, inspect and remove .workflow/runtime/mcp-oauth.lock before retrying.');throw error;}
  try{await handle.writeFile(JSON.stringify({pid:process.pid}));return await action(paths);}finally{await handle.close();await unlink(paths.lock).catch(()=>{});}
}
async function save(paths,value) {
  await writePrivateCredentials(paths.file,value);
}
async function load(paths,target) {
  let value;
  try{const entry=await lstat(paths.file);if(!entry.isFile()||entry.isSymbolicLink()||entry.size>CREDENTIAL_LIMIT)fail('AUTH_INVALID_CREDENTIALS','Saved MCP credentials are invalid. Connect again.');value=JSON.parse(await readFile(paths.file,'utf8'));}
  catch(error){if(error.code==='ENOENT')fail('AUTH_NOT_CONNECTED','Run node workflow.mjs connect with a registered OAuth client ID before reporting.');if(error.code)throw error;fail('AUTH_INVALID_CREDENTIALS','Saved MCP credentials are invalid. Connect again.');}
  if(!object(value)||value.schemaVersion!==1||value.origin!==target.origin||value.endpoint!==target.endpoint||value.projectId!==target.projectId)fail('AUTH_DESTINATION_MISMATCH','Saved MCP credentials belong to a different project or endpoint. Connect this project explicitly.');
  if(typeof value.clientId!=='string'||!value.clientId||value.clientId.length>1024||/[\r\n]/.test(value.clientId)||typeof value.accessToken!=='string'||!value.accessToken||value.accessToken.length>16384||/[\r\n]/.test(value.accessToken)||!Number.isFinite(value.expiresAt))fail('AUTH_INVALID_CREDENTIALS','Saved MCP credentials are invalid. Connect again.');
  if(value.refreshToken!==undefined&&(typeof value.refreshToken!=='string'||!value.refreshToken||value.refreshToken.length>16384||/[\r\n]/.test(value.refreshToken)))fail('AUTH_INVALID_CREDENTIALS','Saved refresh credentials are invalid. Connect again.');
  const issuer=https(value.issuer,'Saved issuer');if(https(value.tokenEndpoint,'Saved token endpoint').origin!==issuer.origin)fail('AUTH_DESTINATION_MISMATCH','Saved token endpoint does not belong to its issuer.');
  return value;
}
function tokens(body,now,previousRefresh) {
  if(body.error)fail('AUTH_TOKEN_REJECTED','Authorization was rejected. Connect again; the provider response was not logged.');
  if(typeof body.access_token!=='string'||!body.access_token||body.access_token.length>16384||/[\r\n]/.test(body.access_token)||typeof body.token_type!=='string'||body.token_type.toLowerCase()!=='bearer'||!Number.isFinite(body.expires_in)||body.expires_in<=0||body.expires_in>31536000)fail('AUTH_INVALID_TOKEN_RESPONSE','OAuth did not return a valid expiring Bearer token.');
  const refresh=body.refresh_token??previousRefresh;
  if(refresh!==undefined&&(typeof refresh!=='string'||!refresh||refresh.length>16384||/[\r\n]/.test(refresh)))fail('AUTH_INVALID_TOKEN_RESPONSE','OAuth returned invalid refresh credentials.');
  if(body.scope!==undefined&&(typeof body.scope!=='string'||body.scope.length>8192||/[\r\n]/.test(body.scope)))fail('AUTH_INVALID_TOKEN_RESPONSE','OAuth returned an invalid scope.');
  return {accessToken:body.access_token,expiresAt:now+body.expires_in*1000,...(refresh?{refreshToken:refresh}:{}),...(typeof body.scope==='string'?{scope:body.scope}:{})};
}
async function tokenRequest(endpoint,form,opts,previousRefresh) {
  const response=await request(endpoint,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(form).toString()},opts,CREDENTIAL_LIMIT);
  if(response.status!==200)fail('AUTH_TOKEN_REJECTED','Authorization was rejected. Connect again; the provider response was not logged.');
  return tokens(json(response,'OAuth token endpoint'),opts.now(),previousRefresh);
}
function validateRedirect(value) {
  let url;try{url=new URL(value);}catch{fail('AUTH_INVALID_REDIRECT','Use an HTTP callback on 127.0.0.1.');}
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.search||url.hash||url.pathname==='/'||!url.port)fail('AUTH_INVALID_REDIRECT','Use an HTTP callback on 127.0.0.1 with an explicit port and callback path.');
  return url;
}
async function callbackListener(redirect,state,issuer,timeoutMs,requireIssuer=false) {
  let resolve,reject,timer;const result=new Promise((yes,no)=>{resolve=yes;reject=no;});result.catch(()=>{});
  const server=createServer((req,res)=>{
    const answer=(status,text)=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(text);};
    let url;try{url=new URL(req.url,redirect.origin);}catch{answer(400,'Invalid callback.');return;}
    if(req.method!=='GET'||req.headers.host!==redirect.host||url.pathname!==redirect.pathname){answer(404,'Not found.');return;}
    if(url.searchParams.getAll('state').length!==1||!equal(url.searchParams.get('state'),state)){answer(400,'Invalid authorization state.');return;}
    const finish=error=>{clearTimeout(timer);server.close();if(error)reject(error);};
    if(url.searchParams.get('error')){answer(400,'Authorization was not completed.');const error=new Error('Authorization was denied or cancelled.');error.code='AUTH_DENIED';finish(error);return;}
    const returnedIssuer=url.searchParams.get('iss');
    if(url.searchParams.getAll('iss').length>1||requireIssuer&&!returnedIssuer||returnedIssuer&&returnedIssuer.replace(/\/$/,'')!==issuer.replace(/\/$/,'')){answer(400,'Invalid authorization issuer.');const error=new Error('Authorization callback issuer does not match.');error.code='AUTH_ISSUER_MISMATCH';finish(error);return;}
    const code=url.searchParams.get('code');if(url.searchParams.getAll('code').length!==1||!code||code.length>4096){answer(400,'Invalid authorization code.');return;}
    answer(200,'Workflow Studio authorization received. You can close this tab.');finish();resolve(code);
  });
  await new Promise((resolveListen,rejectListen)=>{server.once('error',rejectListen);server.listen(Number(redirect.port),'127.0.0.1',resolveListen);});
  redirect.port=String(server.address().port);
  timer=setTimeout(()=>{server.close();server.closeAllConnections();const error=new Error('Authorization callback timed out.');error.code='AUTH_TIMEOUT';reject(error);},timeoutMs);
  return {redirect,result,close(){clearTimeout(timer);server.close();server.closeAllConnections();}};
}
async function openBrowser(url) {
  let command,args;
  if(process.platform==='win32'){command=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');args=['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("Start-Process -FilePath '"+url.replaceAll("'","''")+"'",'utf16le').toString('base64')];}
  else{command=process.platform==='darwin'?'open':'xdg-open';args=[url];}
  await new Promise((resolve,reject)=>{const child=spawn(command,args,{stdio:'ignore',windowsHide:true});const timer=setTimeout(()=>{child.kill();reject(Object.assign(new Error('The browser launcher timed out.'),{code:'AUTH_BROWSER_FAILED'}));},10000);child.once('error',()=>{clearTimeout(timer);reject(Object.assign(new Error('Could not open the browser for authorization.'),{code:'AUTH_BROWSER_FAILED'}));});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Object.assign(new Error('Could not open the browser for authorization.'),{code:'AUTH_BROWSER_FAILED'}));});});
}
function rpcResult(response,id) {
  if(response.status===401||response.status===403)fail('MCP_AUTH_REQUIRED','MCP authorization was rejected. Connect this project again.');
  if(response.status!==200)fail('MCP_HTTP_ERROR','MCP request failed with HTTP '+response.status+'.');
  const type=response.headers.get('content-type')||'';let body;
  if(/^text\/event-stream(?:\s*;|$)/i.test(type)){
    const matches=[];
    for(const block of response.body.replace(/\r\n/g,'\n').split(/\n\n+/)){
      const data=block.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).replace(/^ /,'')).join('\n');if(!data)continue;
      let value;try{value=JSON.parse(data);}catch{fail('MCP_INVALID_RESPONSE','MCP event stream returned invalid JSON.');}
      if(object(value)&&Object.hasOwn(value,'id')){if(value.id!==id)fail('MCP_INVALID_RESPONSE','MCP response ID differs from the request.');matches.push(value);}
      else if(!object(value)||value.jsonrpc!=='2.0'||typeof value.method!=='string')fail('MCP_INVALID_RESPONSE','Unexpected MCP event stream message.');
    }
    if(matches.length!==1)fail('MCP_INVALID_RESPONSE','MCP event stream must contain exactly one matching response.');body=matches[0];
  }else body=json(response,'MCP endpoint');
  if(body.jsonrpc!=='2.0'||body.id!==id||Object.hasOwn(body,'result')===Object.hasOwn(body,'error'))fail('MCP_INVALID_RESPONSE','MCP returned an invalid JSON-RPC response.');
  if(body.error)fail('MCP_RPC_ERROR','MCP rejected the request; the remote error body was not logged.');
  if(!object(body.result))fail('MCP_INVALID_RESPONSE','MCP result must be an object.');return body.result;
}
async function invoke(target,credentials,tool,args,opts) {
  const headers={Accept:'application/json, text/event-stream','Content-Type':'application/json',Authorization:'Bearer '+credentials.accessToken,'MCP-Protocol-Version':PROTOCOL};let session;
  const rpc=async(method,params,id)=>{
    const body=JSON.stringify({jsonrpc:'2.0',id,method,params});if(Buffer.byteLength(body)>MAX_BYTES)fail('MCP_REQUEST_TOO_LARGE','MCP request exceeds 256 KiB.');
    const response=await request(target.endpoint,{method:'POST',headers:{...headers,...(session?{'Mcp-Session-Id':session}:{})},body},opts);
    const incoming=response.headers.get('mcp-session-id');if(incoming){if(incoming.length>1024||/[^\x21-\x7e]/.test(incoming))fail('MCP_INVALID_RESPONSE','MCP session ID is invalid.');if(session&&incoming!==session)fail('MCP_INVALID_RESPONSE','MCP session changed unexpectedly.');session=incoming;}
    return rpcResult(response,id);
  };
  const initialized=await rpc('initialize',{protocolVersion:PROTOCOL,capabilities:{},clientInfo:{name:'workflow-studio',version:'0.3.0'}},1);
  if(!['2024-11-05','2025-03-26',PROTOCOL].includes(initialized.protocolVersion)||!object(initialized.capabilities))fail('MCP_INVALID_RESPONSE','MCP negotiated an unsupported protocol.');headers['MCP-Protocol-Version']=initialized.protocolVersion;
  const notice=await request(target.endpoint,{method:'POST',headers:{...headers,...(session?{'Mcp-Session-Id':session}:{})},body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})},opts);
  if(notice.status!==202&&notice.status!==204)fail('MCP_HTTP_ERROR','MCP initialization notification was rejected.');
  const listed=await rpc('tools/list',{},2);
  if(!Array.isArray(listed.tools)||listed.tools.filter(value=>value?.name===tool).length!==1)fail('MCP_TOOL_UNAVAILABLE','The exact Workflow Studio tool is not available.');
  if(args===undefined)return {connected:true,protocolVersion:initialized.protocolVersion};
  const result=await rpc('tools/call',{name:tool,arguments:args},3);
  if(result.isError!==undefined&&typeof result.isError!=='boolean'||!Array.isArray(result.content)&&!object(result.structuredContent))fail('MCP_INVALID_RESPONSE','MCP tool returned an invalid result.');
  return result;
}
export async function connectWorkflowMcp(input) {
  const {root,config,authorizationServer,allowDynamicRegistration=false}=input;const target=destination(config),opts=options(input);
  return locked(root,async paths=>{
    const metadata=await discover(target,opts,authorizationServer||config.reporting.oauth?.authorizationServer);
    let clientId=input.clientId||config.reporting.oauth?.clientId;
    if(clientId!==undefined&&(typeof clientId!=='string'||!clientId.trim()||clientId.length>1024||/[\u0000-\u0020\u007f]/.test(clientId)))fail('AUTH_INVALID_CONFIG','Use a registered OAuth client ID.');
    if(!clientId&&(!allowDynamicRegistration||!metadata.registration_endpoint))fail('AUTH_CLIENT_REGISTRATION_REQUIRED','This Site requires a registered external OAuth client ID and approved loopback redirect URI. Run connect --client-id <registered-id> --redirect-uri <registered-loopback-uri>. Codex credentials and managed plugin IDs cannot be reused.');
    const state=nonce(),verifier=nonce(),timeoutMs=input.timeoutMs??120000;
    if(!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>300000)fail('AUTH_INVALID_CONFIG','Authorization timeout must be between 1 and 300000 milliseconds.');
    const listener=await callbackListener(validateRedirect(input.redirectUri||config.reporting.oauth?.redirectUri||'http://127.0.0.1:0/workflow-mcp-callback'),state,metadata.issuer,timeoutMs,metadata.authorization_response_iss_parameter_supported===true);
    try{
      if(!clientId){
        const registered=await request(metadata.registration_endpoint,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_name:'Workflow Studio',redirect_uris:[listener.redirect.href],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none',application_type:'native'})},opts,CREDENTIAL_LIMIT);
        if(registered.status!==200&&registered.status!==201)fail('AUTH_CLIENT_REGISTRATION_REQUIRED','The authorization server did not register this client. Obtain an approved client ID.');
        const registration=json(registered,'OAuth registration');
        if(typeof registration.client_id!=='string'||!registration.client_id||registration.client_id.length>1024||/[\u0000-\u0020\u007f]/.test(registration.client_id)||registration.client_secret||registration.token_endpoint_auth_method&&registration.token_endpoint_auth_method!=='none')fail('AUTH_CLIENT_REGISTRATION_REQUIRED','Registration must create a public native client without a client secret.');clientId=registration.client_id;
      }
      const authorization=new URL(metadata.authorization_endpoint);
      for(const [key,value] of Object.entries({response_type:'code',client_id:clientId,redirect_uri:listener.redirect.href,scope:metadata.scopes.join(' '),resource:target.endpoint,state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}))authorization.searchParams.set(key,value);
      await Promise.race([Promise.resolve().then(()=>(input.authorize||openBrowser)(authorization.href)),listener.result]);
      const code=await listener.result;
      const issued=await tokenRequest(metadata.token_endpoint,{grant_type:'authorization_code',client_id:clientId,redirect_uri:listener.redirect.href,code,code_verifier:verifier,resource:target.endpoint},opts);
      const credentials={schemaVersion:1,...target,issuer:metadata.issuer,tokenEndpoint:metadata.token_endpoint,clientId,...issued};
      await invoke(target,credentials,'workflow_record_events',undefined,opts);
      await save(paths,credentials);
      return {connected:true,endpoint:target.endpoint,projectId:target.projectId,projectOwnershipVerified:false,expiresAt:issued.expiresAt};
    }finally{listener.close();}
  });
}
export async function callWorkflowMcpTool(input) {
  const {root,tool,arguments:args,expectedOrigin}=input,opts=options(input);
  if(!TOOLS.has(tool))fail('MCP_TOOL_UNAVAILABLE','Only Workflow Studio event recording and run lookup are allowed.');
  let config=input.config;
  if(config===undefined){try{config=JSON.parse(await readFile(path.join(root,'.workflow','project.json'),'utf8'));}catch{fail('AUTH_INVALID_CONFIG','Project configuration could not be read.');}}
  const target=destination(config);
  if(!expectedOrigin||https(expectedOrigin,'Expected Site origin').href!==target.origin+'/')fail('AUTH_DESTINATION_MISMATCH','The requested reporting origin differs from this project.');
  if(input.expectedConnectorId!==undefined&&input.expectedConnectorId!==config.reporting.connectorId)fail('AUTH_DESTINATION_MISMATCH','The requested connector differs from this project.');
  if(!object(args)||args.projectId!==target.projectId)fail('AUTH_DESTINATION_MISMATCH','Tool arguments must target this project.');
  return locked(root,async paths=>{
    let credentials=await load(paths,target);
    if(credentials.expiresAt<=opts.now()+30000){
      if(!credentials.refreshToken)fail('AUTH_EXPIRED','MCP authorization expired. Run connect again.');
      const metadata=await discover(target,opts,credentials.issuer);
      if(metadata.token_endpoint!==credentials.tokenEndpoint)fail('AUTH_DESTINATION_MISMATCH','OAuth token endpoint changed. Connect again before sending credentials.');
      const updated=await tokenRequest(credentials.tokenEndpoint,{grant_type:'refresh_token',client_id:credentials.clientId,refresh_token:credentials.refreshToken,resource:target.endpoint},opts,credentials.refreshToken);
      credentials={...credentials,...updated};await save(paths,credentials);
    }
    return invoke(target,credentials,tool,args,opts);
  });
}
`;
}
