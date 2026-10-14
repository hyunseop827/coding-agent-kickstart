import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {createHttpsReporterSource} from '../public/https-reporter-template.mjs';
import {getMcpOAuthSource} from '../public/mcp-oauth-template.mjs';

// Storage checks use dummy tokens only. The final test for each module executes
// and independently reads the actual Windows DACL; there is no ACL mock there.
const modules=[['HTTPS',createHttpsReporterSource],['OAuth',getMcpOAuthSource]];
async function fixture(t,source){
  const directory=await mkdtemp(path.join(os.tmpdir(),'workflow-credential-acl-'));
  t.after(async()=>{const relative=path.relative(os.tmpdir(),directory);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));await rm(directory,{recursive:true,force:true});});
  const module=await import('data:text/javascript;base64,'+Buffer.from(source()).toString('base64'));
  return {directory,file:path.join(directory,'credential.json'),module};
}
function inspectWindowsAcl(file,directory=false){
  const encoded=Buffer.from(file,'utf8').toString('base64');
  const script='$ErrorActionPreference="Stop"; $taskPath=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("'+encoded+'")); $taskAcl=[IO.'+(directory?'Directory':'File')+']::GetAccessControl($taskPath); $taskRules=@($taskAcl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])); $taskSid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $taskOnlyOwner=@($taskRules | Where-Object { $_.IdentityReference -ne $taskSid -or $_.AccessControlType -ne "Allow" -or $_.FileSystemRights -ne "FullControl" }).Count -eq 0; [Console]::WriteLine(($taskAcl.AreAccessRulesProtected.ToString()+"|"+$taskRules.Count+"|"+$taskOnlyOwner.ToString()+"|"+$taskAcl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access)))';
  const result=spawnSync(path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,shell:false,encoding:'utf8',timeout:15000});
  assert.equal(result.status,0,'The actual Windows ACL must be readable for this test.');return result.stdout.trim();
}
for(const [name,source] of modules){
  test(name+' ACL failure happens before token bytes are written and preserves the previous credential',async t=>{
    const f=await fixture(t,source),previous={token:'previous-fixture-token'},next={token:'next-fixture-token'};
    await writeFile(f.file,JSON.stringify(previous));let called=false;
    await assert.rejects(f.module.writePrivateCredentials(f.file,next,{protect:async temporary=>{
      called=true;assert.equal(await readFile(temporary,'utf8'),'');assert.equal(path.dirname(temporary),f.directory);
      f.module.protectCredentialFile(temporary,{platform:'win32',run:()=>({status:1,stderr:'DO_NOT_LOG_PROVIDER_OR_SHELL_CONTENT'})});
    }}),error=>error.code==='CREDENTIAL_ACL_FAILED'&&!error.message.includes('DO_NOT_LOG'));
    assert.equal(called,true);assert.deepEqual(JSON.parse(await readFile(f.file,'utf8')),previous);assert.deepEqual(await readdir(f.directory),['credential.json']);
  });
  test(name+' writes and replaces credentials with actual private OS permissions without changing the runtime directory',async t=>{
    const f=await fixture(t,source),before=process.platform==='win32'?inspectWindowsAcl(f.directory,true):(await stat(f.directory)).mode;
    // Replacing an old file must use the new temporary file's private ACL.
    await writeFile(f.file,'old credential fixture');
    await f.module.writePrivateCredentials(f.file,{token:'new-fixture-token'});
    assert.deepEqual(JSON.parse(await readFile(f.file,'utf8')),{token:'new-fixture-token'});
    assert.deepEqual(await readdir(f.directory),['credential.json']);
    if(process.platform==='win32'){
      assert.match(inspectWindowsAcl(f.file),/^True\|1\|True\|/);
      assert.equal(inspectWindowsAcl(f.directory,true),before);
    }else{assert.equal((await stat(f.file)).mode&0o777,0o600);assert.equal((await stat(f.directory)).mode,before);}
  });
}
