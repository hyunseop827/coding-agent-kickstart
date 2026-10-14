/** Project-scoped HTTPS reporting without a provider-specific MCP connection. */
export function createHttpsReporterSource() {
  return String.raw`import {mkdir, open, readFile, rename, unlink, lstat} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN=/^wf_[a-f0-9]{64}$/;
const fail=(message,code='HTTPS_REPORTING_INVALID')=>{const error=new Error(message);error.code=code;throw error;};
/** Protect only a newly created, still-empty credential file, never its parent directory. */
export function protectCredentialFile(file,{platform=process.platform,run=spawnSync}={}) {
  if(platform!=='win32')return;
  const encoded=Buffer.from(file,'utf8').toString('base64');
  const script='$ErrorActionPreference="Stop"; $taskFile=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("'+encoded+'")); $taskSid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $taskAcl=[Security.AccessControl.FileSecurity]::new(); $taskAcl.SetAccessRuleProtection($true,$false); $taskAcl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($taskSid,"FullControl","Allow")); [IO.File]::SetAccessControl($taskFile,$taskAcl); $taskVerified=[IO.File]::GetAccessControl($taskFile); $taskRules=@($taskVerified.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])); if (!$taskVerified.AreAccessRulesProtected -or $taskRules.Count -ne 1 -or $taskRules[0].IdentityReference -ne $taskSid -or $taskRules[0].AccessControlType -ne "Allow" -or $taskRules[0].FileSystemRights -ne "FullControl") { throw "Private credential ACL verification failed" }';
  const command=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const result=run(command,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,shell:false,encoding:'utf8',timeout:15000});
  if(result.status!==0)fail('The operating system could not protect the local credential file. No new credential was saved.','CREDENTIAL_ACL_FAILED');
}
export async function writePrivateCredentials(file,value,{protect=protectCredentialFile}={}) {
  const temporary=file+'.'+randomUUID()+'.tmp';let handle;
  try {
    handle=await open(temporary,'wx',0o600);
    // mode:0600 is sufficient on POSIX, but does not limit a Windows DACL.
    // Apply and verify the DACL BEFORE any token bytes reach disk.
    await protect(temporary);await handle.writeFile(JSON.stringify(value)+'\n');await handle.sync();await handle.close();handle=null;
    await rename(temporary,file);
  } finally {if(handle)await handle.close();await unlink(temporary).catch(()=>{});}
}
function address(value,label) {
  let url;try{url=new URL(value);}catch{fail(label+' must be a valid URL.');}
  if(url.username||url.password||url.search||url.hash||(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))fail(label+' requires HTTPS (HTTP is allowed only on localhost).');
  return url;
}
async function destination(root,config,expectedOrigin) {
  if(typeof root!=='string'||!path.isAbsolute(root))fail('An absolute project directory is required.');
  const value=(config||JSON.parse(await readFile(path.join(root,'.workflow/project.json'),'utf8'))).reporting;
  if(!value||value.enabled!==true||value.transport!=='https'||typeof value.projectId!=='string'||!UUID.test(value.projectId))fail('This project must enable HTTPS reporting with its website project ID.');
  const site=address(value.siteUrl,'Site URL');
  if(site.pathname!=='/')fail('Site URL must be an origin without a path.');
  if(expectedOrigin!==undefined&&expectedOrigin!==site.origin)fail('The requested reporting origin differs from the saved run configuration.','HTTPS_REPORTING_DESTINATION_CHANGED');
  const api=address(value.apiUrl||site.origin+'/api','API URL');
  if(api.origin!==site.origin||/%|\\/.test(api.pathname))fail('Reporting API must use the same origin as the website.');
  return {projectId:value.projectId.toLowerCase(),origin:site.origin,apiUrl:api.href.replace(/\/$/,'')};
}
async function readLimited(file,maximum) {
  const info=await lstat(file);
  if(!info.isFile()||info.isSymbolicLink()||info.size>maximum)fail('The reporting credential file must be a regular file within the size limit.');
  return await readFile(file,'utf8');
}
async function exchange(url,token,body) {
  let response;
  try{response=await fetch(url,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
  catch{fail('Could not reach the configured workflow HTTPS service. Check its address and connection.','HTTPS_REPORTING_NETWORK');}
  if(!response.ok){try{await response.body?.cancel();}catch{}fail('The workflow HTTPS service rejected this request (HTTP '+response.status+'). Reconnect using a valid project reporting token if needed.','HTTPS_REPORTING_REJECTED');}
  try {
    if(!/^application\/json(?:\s*;\s*charset="?utf-8"?)?\s*$/i.test(response.headers.get('content-type')||''))throw new Error();
    const reader=response.body?.getReader();if(!reader)throw new Error();
    let size=0;const chunks=[];
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024){await reader.cancel();throw new Error();}chunks.push(value);}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks.map(chunk=>Buffer.from(chunk)))));
  } catch {fail('The workflow HTTPS service returned an incomplete or invalid acknowledgement.','HTTPS_REPORTING_BAD_ACK');}
}
export async function connectWorkflowHttps({root,config,tokenFile}={}) {
  const target=await destination(root,config);
  if(typeof tokenFile!=='string'||!tokenFile.trim())fail('Provide --token-file PATH containing the project reporting token.');
  const token=(await readLimited(path.resolve(root,tokenFile),16384)).trim();
  if(!TOKEN.test(token))fail('The token file does not contain a workflow project reporting token.');
  const acknowledgement=await exchange(target.apiUrl+'/projects/'+target.projectId+'/connection',token);
  if(acknowledgement?.projectId!==target.projectId||acknowledgement?.connected!==true)fail('The service did not confirm this project reporting token.');
  const directory=path.join(root,'.workflow/runtime');await mkdir(directory,{recursive:true,mode:0o700});
  if((await lstat(directory)).isSymbolicLink())fail('Runtime credential directory cannot be a symbolic link.');
  const file=path.join(directory,'https-reporting.json');
  await writePrivateCredentials(file,{schemaVersion:1,...target,token});
  return {connected:true,projectId:target.projectId,origin:target.origin,apiUrl:target.apiUrl};
}
export async function callWorkflowHttpsTool({root,config,tool,arguments:args,expectedOrigin}={}) {
  const target=await destination(root,config,expectedOrigin);
  if(tool!=='workflow_record_events')fail('Project reporting tokens can only record workflow events.');
  if(args?.projectId!==target.projectId)fail('The event batch belongs to a different project.','HTTPS_REPORTING_DESTINATION_CHANGED');
  let saved;
  try{saved=JSON.parse(await readLimited(path.join(root,'.workflow/runtime/https-reporting.json'),16384));}
  catch(error){if(error.code==='ENOENT')fail('Connect HTTPS reporting first using workflow.mjs connect --token-file PATH.','HTTPS_REPORTING_NOT_CONNECTED');throw error;}
  if(saved.schemaVersion!==1||saved.projectId!==target.projectId||saved.origin!==target.origin||saved.apiUrl!==target.apiUrl||!TOKEN.test(saved.token))fail('Stored reporting credentials do not match this project and API. Connect this destination explicitly.','HTTPS_REPORTING_DESTINATION_CHANGED');
  const data=await exchange(target.apiUrl+'/projects/'+target.projectId+'/events',saved.token,args);
  return {isError:false,structuredContent:data};
}
`;
}
