import test,{after,describe} from 'node:test';
import assert from 'node:assert/strict';
import {AGENT_SESSION_ENV_VARS,CLAUDE_TRUST_HINT} from '../web/stage1-config.mjs';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,chmodSync,readdirSync,realpathSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {resolveStage1} from '../web/stage1-config.mjs';
import {buildStage1Files,buildStage1Spec} from '../web/stage1-package.mjs';
import {windowsEntryCmd,windowsLauncherPs1,windowsStubCmd,encodePowerShellCommand,WINDOW_CHILD_SCRIPT,WINDOW_CHILD_COMMAND} from '../web/stage1-launcher-windows.mjs';
import {windowsState,fileOf,writeProject,snapshotJson,snapshotLines,expectedSnapshot,parsePlan,decodePowerShellCommand,findPwsh,powerShellCode,listTree,CONTEXT_CASES} from './stage1-windows-helpers.mjs';

// Format and source checks run everywhere. The behavior checks run launch.ps1 with PowerShell 7
// (pwsh) where it is available: WORKFLOW_TEST_PWSH or pwsh on PATH. They set OS=Windows_NT in the
// child environment to pass the launcher's OS gate, use POSIX fake CLIs named claude.cmd/codex.cmd,
// and run the launcher in Constrained Language Mode (set by a runner script, as an AppLocker or
// WDAC policy would). Start-Process reaches a fake powershell.exe: on POSIX a file name may contain
// backslashes, so $env:SystemRoot + '\System32\WindowsPowerShell\v1.0\powershell.exe' is a real
// file there. Windows PowerShell 5.1, cmd and real windows are covered by
// tests/stage1-launcher-windows.test.mjs on Windows only.

const CRLF_ONLY=text=>!/(?<!\r)\n/.test(text)&&!/\r(?!\n)/.test(text);
const ps1Of=(state)=>fileOf(buildStage1Files(state),'.workflow/start/launch.ps1').content;
const STATES=[1,2,3,4].flatMap(count=>[['claude','codex','codex','claude'],['codex','claude','claude','codex'],['claude','claude','claude','claude']].map(clis=>windowsState({count,clis,models:['claude-opus-4[1m]','gpt-5.1:high','','']})));

test('workflow.cmd is ASCII with CRLF and no BOM, enters its folder and returns the launcher exit code',()=>{
  const cmd=windowsEntryCmd();
  assert.match(cmd,/^[\x20-\x7e\r\n]*$/,'printable ASCII only');assert.ok(CRLF_ONLY(cmd));assert.ok(cmd.endsWith('\r\n'));
  const lines=cmd.split('\r\n');
  assert.equal(lines[0],'@echo off');assert.equal(lines[1],'setlocal DisableDelayedExpansion');
  assert.ok(lines.includes('cd /d "%~dp0" || exit /b 1'));
  // cmd cannot use a UNC folder (\\server\share, \\wsl.localhost\...) as its current folder: such a path
  // stops before cd, whose English error would be all the user saw, with a Korean note or English.
  const unc=lines.indexOf('if "%WS_PATH:~0,2%"=="\\\\" goto unc');
  assert.ok(unc>0&&lines[unc-2]==='set "WS_PATH=%~dp0"'&&lines[unc+1]==='cd /d "%~dp0" || exit /b 1',lines.slice(unc-2,unc+2).join('\n'));
  const uncNote=lines.slice(lines.indexOf(':unc'),lines.indexOf(':uncEnglish')+3);
  assert.equal(uncNote[1],'if not exist "%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" goto uncEnglish');
  const uncEncoded=uncNote[2].match(/^"%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe" -NoLogo -NoProfile -NonInteractive -EncodedCommand ([A-Za-z0-9+/=]+)$/)[1];
  assert.match(decodePowerShellCommand(uncEncoded),/^Write-Host '이 폴더의 경로가 \\\\로 시작해\(네트워크 공유, WSL 폴더 등\) 멈춥니다\. [^']*C:\\work처럼 드라이브 문자로 시작하는 폴더로 [^']*다시 실행하세요\.'\nexit 0\n$/);
  assert.deepEqual(uncNote.slice(3),['if errorlevel 1 goto uncEnglish','exit /b 1',':uncEnglish','>&2 echo workflow: The folder path starts with \\\\, such as a network share or a WSL folder, which cmd cannot use. Move the project folder to a drive letter path such as C:\\work, then run workflow again.','exit /b 1']);
  assert.match(uncNote[6],/^>&2 echo [A-Za-z][^&|<>^%!()]*$/,'one English line without cmd metacharacters');
  assert.equal(lines.at(-2),'exit /b 1','the note is the last block');
  // PowerShell 7 puts its own module folders first in PSModulePath for its children; unset, 5.1 builds its own.
  assert.ok(lines.indexOf('set "PSModulePath="')>lines.indexOf('setlocal DisableDelayedExpansion'));
  assert.ok(lines.indexOf('set "PSModulePath="')<lines.findIndex(line=>line.startsWith('"')&&line.includes(' -File ')));
  assert.ok(lines.includes('if not exist ".workflow\\start\\launch.ps1" goto missing'));
  const file=lines.findIndex(line=>line.startsWith('"')&&line.includes(' -File '));
  assert.equal(lines[file],'"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File ".workflow\\start\\launch.ps1" %*');
  assert.equal(lines[file+1],'exit /b %ERRORLEVEL%');
  // Windows PowerShell 5.1 resolves the -File path as a wildcard pattern first: [ or ] anywhere in the
  // folder's path stops here, before PowerShell, with the Korean note (an encoded command) or English.
  // PowerShell resolves ./workflow itself the same way: in a 'set [2]' folder it can start a sibling 'set 2'
  // folder's workflow.cmd, so the caller's folder (PowerShell keeps it as the working folder) is checked too.
  assert.deepEqual(lines.slice(file-6,file),['set "WS_PLAIN=%WS_PATH:[=%"','set "WS_PLAIN=%WS_PLAIN:]=%"','if not "%WS_PLAIN%"=="%WS_PATH%" goto brackets',
    'set "WS_PLAIN=%WS_CWD:[=%"','set "WS_PLAIN=%WS_PLAIN:]=%"','if not "%WS_PLAIN%"=="%WS_CWD%" goto brackets']);
  const cwd=lines.indexOf('set "WS_CWD=%CD%"');
  assert.ok(cwd>0&&cwd<lines.indexOf('cd /d "%~dp0" || exit /b 1'),'the caller folder is kept before cd');
  assert.ok(lines.indexOf('if not exist ".workflow\\start\\launch.ps1" goto missing')<file-6,'an unextracted ZIP is still named first');
  const missing=lines.slice(lines.indexOf(':missing'));
  assert.match(missing[1],/^>&2 echo [A-Za-z][^&|<>^%!()]*$/,'one English line without cmd metacharacters');
  assert.equal(missing[2],'exit /b 1');
  const brackets=lines.slice(lines.indexOf(':brackets'),lines.indexOf(':unc'));
  assert.equal(brackets[1],'if not exist "%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" goto bracketsEnglish');
  const encoded=brackets[2].match(/^"%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe" -NoLogo -NoProfile -NonInteractive -EncodedCommand ([A-Za-z0-9+/=]+)$/)[1];
  assert.match(decodePowerShellCommand(encoded),/^Write-Host '현재 폴더나 이 폴더의 경로\(바깥 폴더 포함\)에 \[ 또는 \]가 들어 있어 멈춥니다\. [^']*옮긴 뒤 다시 실행하세요\.'\nexit 0\n$/);
  assert.deepEqual(brackets.slice(3),['if errorlevel 1 goto bracketsEnglish','exit /b 1',':bracketsEnglish','>&2 echo workflow: The current folder or the project folder path contains [ or ]. Move the project folder to a path without them, then run workflow again.','exit /b 1']);
  assert.match(brackets.at(-2),/^>&2 echo [A-Za-z][^&|<>^%!()]*$/);
  // % only in %~dp0, %SystemRoot%, %*, %ERRORLEVEL% and the variables of the UNC and bracket checks.
  assert.equal(cmd.replace(/%~dp0|%SystemRoot%|%\*|%ERRORLEVEL%|%WS_PATH:~0,2%|%WS_PATH:\[=%|%WS_PLAIN:\]=%|%WS_PLAIN%|%WS_PATH%|%CD%|%WS_CWD:\[=%|%WS_CWD%/g,'').includes('%'),false);
  assert.doesNotMatch(cmd,/!|`/);
});

test('the workflow.cmd of a macOS or Linux ZIP says so in Korean through an encoded command and has an English fallback',()=>{
  for(const [os,name] of [['macos','macOS'],['linux','Linux']]){
    const cmd=windowsStubCmd(os);
    assert.match(cmd,/^[\x20-\x7e\r\n]*$/);assert.ok(CRLF_ONLY(cmd));assert.ok(!cmd.startsWith('\uFEFF'));
    const encoded=cmd.match(/-EncodedCommand ([A-Za-z0-9+/=]+)\r\n/)[1];
    assert.equal(decodePowerShellCommand(encoded),`Write-Host '이 ZIP은 ${name}용입니다. 웹에서 Windows를 골라 다시 받으세요.'\nexit 0\n`);
    assert.match(cmd,/-NoLogo -NoProfile -NonInteractive -EncodedCommand/);
    assert.ok(cmd.endsWith(`\r\n>&2 echo This ZIP is for ${name}. On the website, choose Windows and download the ZIP again.\r\nexit /b 1\r\n`));
    assert.equal(cmd.match(/^exit \/b 1$/gm).length,2,'every path exits with 1');
    assert.equal(fileOf(buildStage1Files(windowsState({os})),'workflow.cmd').content,cmd);
  }
  for(const os of ['windows','freebsd',undefined])assert.throws(()=>windowsStubCmd(os));
  assert.equal(fileOf(buildStage1Files(windowsState()),'workflow.cmd').content,windowsEntryCmd());
});

test('launch.ps1 is UTF-8 with one BOM and CRLF, without typographic quotes or backticks',()=>{
  for(const state of STATES){
    const ps1=ps1Of(state);
    assert.ok(ps1.startsWith('\uFEFF'));assert.equal(ps1.indexOf('\uFEFF',1),-1);
    assert.ok(CRLF_ONLY(ps1));assert.ok(ps1.endsWith('\r\n'));
    // PowerShell reads U+2018-U+201E as quotes, and the backtick is its escape character.
    assert.doesNotMatch(ps1,/[\u2018-\u201e`]/);
    assert.doesNotMatch(ps1,/\$\{/,'no braced variables');
  }
});

const ALLOWED_TYPES=new Set(['string','char','int','bool']);
const ALLOWED_METHODS=new Set(['Trim','Contains','ToCharArray']);
const FORBIDDEN_WORDS=/\b(?:Add-Type|New-Object|ConvertTo-Json|ConvertFrom-Json|Invoke-Expression|iex|Invoke-WebRequest|Invoke-RestMethod|Start-Job|ForEach-Object\s+-Parallel|Out-File)\b|-[ci]?replace\b|\$Is(?:Windows|MacOS|Linux)\b|\[(?:System|IO|Text|Console|Environment|Convert|Math|scriptblock)\b/i;
/** Constrained Language Mode blocks .NET static calls, ::new and Add-Type; PowerShell 5.1 has no &&, ||, ?:, ?? or ?.  */
function assertConstrainedFriendly(source,label){
  const code=powerShellCode(source);
  assert.doesNotMatch(code,/::/,label+': no static member access');
  assert.doesNotMatch(code,/"/,label+': no double-quoted strings (no interpolation or escapes)');
  assert.doesNotMatch(code,/\?/,label+': no ternary, null-coalescing, null-conditional or ? alias');
  assert.doesNotMatch(code,/&&|\|\|/,label+': no pipeline chain operators');
  assert.doesNotMatch(code,FORBIDDEN_WORDS,label);
  for(const [,type] of code.matchAll(/\[([A-Za-z][\w.]*)\]/g))assert.ok(ALLOWED_TYPES.has(type.toLowerCase()),label+': type literal ['+type+']');
  for(const [,method] of code.matchAll(/\.([A-Za-z_]\w*)\s*\(/g))assert.ok(ALLOWED_METHODS.has(method),label+': method .'+method+'()');
  // Every quote was paired by the scanner, so no string runs across lines.
  assert.doesNotMatch(code.replaceAll("''",''),/'/,label+': unterminated single-quoted string');
}

test('launch.ps1 and the window script use only Constrained Language Mode and PowerShell 5.1 constructs',()=>{
  for(const state of STATES)assertConstrainedFriendly(ps1Of(state),'launch.ps1');
  assertConstrainedFriendly(WINDOW_CHILD_SCRIPT,'window script');
  assert.equal(powerShellCode("$a = 'it''s' # x 'y'\n$b"),"$a = '' \n$b",'the scanner removes strings and comments');
});

test('the window command is a constant UTF-16LE base64 script that reads, clears and passes the start values',()=>{
  assert.equal(WINDOW_CHILD_COMMAND,Buffer.from(WINDOW_CHILD_SCRIPT,'utf16le').toString('base64'));
  assert.equal(decodePowerShellCommand(WINDOW_CHILD_COMMAND),WINDOW_CHILD_SCRIPT);
  assert.match(WINDOW_CHILD_SCRIPT,/^[\x20-\x7e\n]*$/);
  assert.deepEqual([...WINDOW_CHILD_SCRIPT.matchAll(/\$env:([A-Z_]+)/g)].map(match=>match[1]),['WORKFLOW_STUDIO_CLI','WORKFLOW_STUDIO_MODEL','WORKFLOW_STUDIO_PROMPT','WORKFLOW_STUDIO_ID_FLAG','WORKFLOW_STUDIO_ID_TEXT','WORKFLOW_STUDIO_TITLE','WORKFLOW_STUDIO_ROOT']);
  const lines=WINDOW_CHILD_SCRIPT.trimEnd().split('\n');
  assert.match(lines[7],/^foreach \(\$n in @\('CLI', 'MODEL', 'PROMPT', 'ID_FLAG', 'ID_TEXT', 'TITLE', 'ROOT'\)\) \{ Remove-Item -LiteralPath \('Env:WORKFLOW_STUDIO_' \+ \$n\)/,'removed before the CLI starts');
  // The agent ID goes in as the CLI's own instructions first (--append-system-prompt or -c developer_instructions=…).
  assert.match(lines.at(-1),/^if \(\$c -and \$p -and \$f -and \$i\) \{ if \(\$m\) \{ & \$c \$f \$i --model \$m \$p \} else \{ & \$c \$f \$i \$p \} \}/);
  for(const sample of ['','a','ab','abc','가','😀 x\n',WINDOW_CHILD_SCRIPT])assert.equal(encodePowerShellCommand(sample),Buffer.from(sample,'utf16le').toString('base64'),JSON.stringify(sample));
  for(const state of STATES){
    const ps1=ps1Of(state);
    assert.ok(ps1.includes("\r\n$ChildCommand = '"+WINDOW_CHILD_COMMAND+"'\r\n"));
    // No -ExecutionPolicy for the windows (an -EncodedCommand is not a script file), and the launcher's own
    // Bypass (PSExecutionPolicyPreference, set by powershell.exe -ExecutionPolicy) is removed before any CLI or window.
    assert.ok(ps1.includes("$ChildArguments = @('-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', $ChildCommand)"));
    assert.equal(powerShellCode(ps1).match(/ExecutionPolicy/g),null);
    assert.ok(ps1.includes("\r\n$LauncherVariables = @('PSExecutionPolicyPreference')\r\n"));
    assert.ok(ps1.includes("  foreach ($name in ($SessionVariables + $StartVariables + $LauncherVariables)) { Remove-Item -LiteralPath ('Env:' + $name) -ErrorAction SilentlyContinue }\r\n"));
    assert.ok(ps1.includes("\r\n  if ($env:GIT_EDITOR -eq 'true') { Remove-Item -LiteralPath 'Env:GIT_EDITOR' -ErrorAction SilentlyContinue }\r\n"),'the host GIT_EDITOR=true is cleared');
    assert.equal(ps1.split("Write-Host '"+CLAUDE_TRUST_HINT.replaceAll("'","''")+"'").length-1,2,'the trust hint before the setup session and after the windows open');
    // The same agent-session markers as the macOS launcher (web/stage1-config.mjs), e.g. CLAUDE_CODE_CHILD_SESSION.
    assert.ok(ps1.includes('\r\n$SessionVariables = @('+AGENT_SESSION_ENV_VARS.map(name=>"'"+name+"'").join(', ')+')\r\n'));
    assert.ok(ps1.includes("$PowerShellPath = $SystemRoot + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'"));
    assert.ok(ps1.includes('$WorkingDirectory = ConvertTo-WildcardLiteral $Root\r\n'));
    assert.ok(ps1.includes('Start-Process -FilePath $PowerShellPath -WorkingDirectory $WorkingDirectory -ArgumentList $ChildArguments -ErrorAction Stop'));
    assert.equal(powerShellCode(ps1).match(/Start-Process/g).length,1);
    assert.ok(ps1.includes("  if ($env:TERM -eq 'dumb') { Remove-Item -LiteralPath 'Env:TERM' -ErrorAction SilentlyContinue }\r\n"));
  }
});

test('launch.ps1 embeds the validated spec only, and the same tokens give the same script whatever the user wrote',()=>{
  const plain=windowsState({count:4,clis:['claude','codex','claude','codex'],models:['','gpt-5.1:high','claude-opus-4[1m]','']});
  const hostile=structuredClone(plain);
  hostile.project={name:"’$(ZQ0);&!x!^ (1) {2} 고유표식",context:"‘$(touch ZQ1)’\n`ZQ2`\n%PATH%\n[3]\n"};
  hostile.commonInstructions="'; Remove-Item -Recurse C:\\ ZQ3 #";
  for(const id of ['A','B','C','D'])Object.assign(hostile.agents[id],{roleName:"$(ZQ4) ‛"+id,roleDocument:"\"ZQ5\" `n $env:PATH"});
  const ps1=ps1Of(plain);
  assert.equal(ps1Of(hostile),ps1);
  assert.doesNotMatch(ps1,/ZQ\d|고유표식|[ABCD] 역할|윈도우 앱|공통 지침/);
  const spec=buildStage1Spec(resolveStage1(plain));
  assert.ok(ps1.includes("$Marker = '<!-- workflow-studio:context-empty -->'"));
  assert.ok(ps1.includes("$Clis = @('claude', 'codex')"));
  assert.ok(ps1.includes("$HasMenu = $true"));
  assert.ok(!ps1.includes('OptionalRootDocuments'),'the snapshot holds the two .workflow documents only');
  assert.ok(ps1.includes("$RequiredFiles = @('AGENTS.md', '.workflow/PROJECT_CONTEXT.md', '.workflow/agents/A.md', '.workflow/agents/B.md', '.workflow/agents/C.md', '.workflow/agents/D.md', '.workflow/start/menu.txt')"));
  const b=spec.agents[1];
  assert.ok(ps1.includes(`  @{ Id = 'B'; Cli = 'codex'; Model = 'gpt-5.1:high'; Snapshot = $true; IdFlag = '-c'; IdText = '${b.identityArgs[1]}'; WindowPrompt = '${b.windowPrompt}'; FallbackWindowPrompt = '${b.fallbackWindowPrompt}'; SetupPrompt = '${b.setupPrompt}'; FallbackSetupPrompt = '${b.fallbackSetupPrompt}'; WindowDocuments = @('PROJECT_CONTEXT.md', 'agents/B.md'); SetupDocuments = @('PROJECT_CONTEXT.md', 'agents/B.md') },\r\n`));
  assert.ok(ps1.includes("@{ Id = 'A'; Cli = 'claude'; Model = $null; Snapshot = $false; IdFlag = '--append-system-prompt'; IdText = 'You are workflow agent A in this project folder. Follow AGENTS.md as agent A. Your role document is .workflow/agents/A.md.';"));
  const solo=ps1Of(windowsState({count:1,clis:['codex']}));
  assert.ok(solo.includes("SetupPrompt = $null; FallbackSetupPrompt = $null; WindowDocuments = @('PROJECT_CONTEXT.md', 'agents/A.md'); SetupDocuments = $null }\r\n)"));
  assert.ok(solo.includes("$HasMenu = $false"));
  assert.ok(powerShellCode(ps1).match(/\$HasMenu\b/g).length>1,'$HasMenu is read, not only set');
  assert.ok(solo.includes("\r\n$RequiredFiles = @('AGENTS.md', '.workflow/PROJECT_CONTEXT.md', '.workflow/agents/A.md')\r\n"),'no menu for one agent');
  // Defense in depth: a spec that buildStage1Spec would not make is refused.
  const good=spec,broken=[
    {...good,os:'macos'},{...good,contextMarker:'x'},{...good,hasMenu:false},{...good,agents:[]},
    {...good,agents:good.agents.map((agent,index)=>index?agent:{...agent,model:"x'y"})},
    {...good,agents:good.agents.map((agent,index)=>index?agent:{...agent,windowPrompt:"Read it'; Remove-Item x"})},
    {...good,agents:good.agents.map((agent,index)=>index?agent:{...agent,documents:{...agent.documents,window:['../x.md']}})},
    {...good,agents:good.agents.map((agent,index)=>index?agent:{...agent,setupPrompt:null})},
    {...good,agents:good.agents.map((agent,index)=>index?agent:{...agent,identityArgs:['-c',agent.identityArgs[1]]})},
    {...good,agents:good.agents.map((agent,index)=>index?agent:{...agent,identityArgs:[agent.identityArgs[0],"You are A'; Remove-Item x"]})},
    {...good,agents:good.agents.map((agent,index)=>index!==1?agent:{...agent,identityArgs:['-c','model=x']})},
  ];
  for(const value of broken)assert.throws(()=>windowsLauncherPs1(value),/Invalid Windows launcher spec/);
});

test('the JS cross-check escapes as launch.ps1 does (JSON.stringify, then every code unit above 0x7F as \\uXXXX)',()=>{
  const value={schemaVersion:2,agentId:'B',documents:[{path:'.workflow/agents/B.md',lines:['가"\\\b\f\n','\r\t\u0000\u001b\u007f\u0080\u2028😀']}]};
  assert.equal(snapshotJson(value),'{\n  "schemaVersion": 2,\n  "agentId": "B",\n  "documents": [\n    {\n      "path": ".workflow/agents/B.md",\n      "lines": [\n        "\\uac00\\"\\\\\\b\\f\\n",\n        "\\r\\t\\u0000\\u001b\u007f\\u0080\\u2028\\ud83d\\ude00"\n      ]\n    }\n  ]\n}');
  assert.deepEqual(JSON.parse(snapshotJson(value)),value);
});

test('the snapshot keeps every document line on its own JSON line, cutting a long line at 500 code points',()=>{
  assert.deepEqual(snapshotLines(''),[]);
  assert.deepEqual(snapshotLines('a\r\nb\n\nc'),['a\r\n','b\n','\n','c']);
  assert.deepEqual(snapshotLines('x\ry\n'),['x\ry\n'],'only LF ends a line');
  // 499 Hangul and an emoji fill the first part (the pair is one code point); the rest goes on.
  const long='가'.repeat(499)+'😀'+'나'.repeat(600)+'\n';
  assert.deepEqual(snapshotLines(long),['가'.repeat(499)+'😀','나'.repeat(500),'나'.repeat(100)+'\n']);
  assert.deepEqual(snapshotLines('😀'.repeat(501)),['😀'.repeat(500),'😀']);
  for(const text of [long,'a\r\nb\n\nc','😀'.repeat(501)])assert.equal(snapshotLines(text).join(''),text);
});

// --- PowerShell 7 behavior checks ------------------------------------------------------------
/** spawnSync without blocking the event loop, so the pwsh checks can run side by side. */
function run(file,args,{input='',timeout=60000,...options}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,options);let stdout='',stderr='';
    child.stdout.setEncoding('utf8').on('data',chunk=>{stdout+=chunk;});
    child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
    const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
    child.on('error',reject);
    child.on('close',status=>{clearTimeout(timer);resolve({status,stdout,stderr});});
    child.stdin.end(input);
  });
}
const PWSH=findPwsh();
const SKIP=PWSH?false:'PowerShell 7 not found (set WORKFLOW_TEST_PWSH or put pwsh on PATH)';
const sh=(file,body)=>{writeFileSync(file,'#!/bin/sh\n'+body);chmodSync(file,0o755);};
// powershell.exe keeps -ExecutionPolicy Bypass in PSExecutionPolicyPreference (the Process scope), which
// pwsh on POSIX does not, so setup() sets it as workflow.cmd's 5.1 would; the launcher removes it before
// any CLI or window. Claude Code windows get CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1 to keep their title.
const WATCHED=['PSExecutionPolicyPreference','CLAUDE_CODE_DISABLE_TERMINAL_TITLE'];
// Logs every call; with WS_TEST_FILL a setup session also writes a project description.
const fakeCli=name=>[
  'log="$WS_TEST_DIR/call-'+name+'-$$.log"',
  'if [ -n "$WS_TEST_FILL" ]; then case "$*" in *"its setup agent"*) printf \'# 프로젝트 설명\\n\\n정리됨\\n\' > .workflow/PROJECT_CONTEXT.md;; esac; fi',
  '{',
  "printf 'name=%s\\n' "+name,
  "printf 'pwd=%s\\n' \"$(pwd)\"",
  'for a in "$@"; do printf \'arg=%s\\n\' "$a"; done',
  ...['CLAUDECODE','CODEX_THREAD_ID','TERM','WORKFLOW_STUDIO_CLI','WORKFLOW_STUDIO_PROMPT','WORKFLOW_STUDIO_ID_FLAG','WORKFLOW_STUDIO_ID_TEXT','WORKFLOW_STUDIO_ROOT',...WATCHED].map(key=>`printf 'env.${key}=%s\\n' "\${${key}-unset}"`),
  "printf 'end\\n'",
  '} > "$log"',
  '',
].join('\n');
const fakePowerShell=[
  '{',
  "printf 'name=powershell\\n'",
  'for a in "$@"; do printf \'arg=%s\\n\' "$a"; done',
  "printf 'pwd=%s\\n' \"$(pwd)\"",
  ...[...['CLI','MODEL','PROMPT','ID_FLAG','ID_TEXT','TITLE','ROOT'].map(key=>'WORKFLOW_STUDIO_'+key),...WATCHED].map(key=>`printf 'env.${key}=%s\\n' "\${${key}-unset}"`),
  "printf 'end\\n'",
  '} > "$WS_TEST_DIR/window-$$.log"',
  'prev=; encoded=',
  'for a in "$@"; do if [ "$prev" = -EncodedCommand ]; then encoded=$a; fi; prev=$a; done',
  'exec "$WS_TEST_PWSH" -NoLogo -NoProfile -NonInteractive -EncodedCommand "$encoded" </dev/null >"$WS_TEST_DIR/window-$$.out" 2>&1',
  '',
].join('\n');
// The launcher runs git only for git init (a repository is found by looking for .git).
const fakeGit='printf \'git %s\\n\' "$*" >> "$WS_TEST_DIR/git.log"\n';
// One HOME for every pwsh run of this file: pwsh keeps its startup caches there.
const PWSH_HOME=PWSH?realpathSync(mkdtempSync(path.join(tmpdir(),'ws-pwsh-home-'))):null;
if(PWSH_HOME)after(()=>rmSync(PWSH_HOME,{recursive:true,force:true}));
// Under Constrained Language Mode a blocked operation (such as setting a property of a non-core type)
// is only an error record and the script goes on; Stop makes it end the run, and every launch also
// requires an empty stderr, so such a violation cannot pass unnoticed.
const RUNNER="$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n$ErrorActionPreference = 'Stop'\n$target = $args[0]\n$rest = @($args | Select-Object -Skip 1)\n& $target @rest\nexit $LASTEXITCODE\n";

/** A project and a stub folder (the only PATH entry) in a fresh temporary folder. */
function setup(t,state,{clis=['claude','codex'],git=true,home=null}={}){
  const base=realpathSync(mkdtempSync(path.join(tmpdir(),'ws-win-')));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const {root,files}=writeProject(path.join(base,"작업 [1] & 100% !x! ^"),state);
  const stub=path.join(base,'stub'),logs=path.join(base,'logs'),system=path.join(base,'sys');
  for(const directory of [stub,logs,system])mkdirSync(directory,{recursive:true});
  for(const cli of clis)sh(path.join(stub,cli+'.cmd'),fakeCli(cli));
  if(git)sh(path.join(stub,'git'),fakeGit);
  sh(path.join(system,'root\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'),fakePowerShell);
  writeFileSync(path.join(base,'runner.ps1'),RUNNER);
  const env={PATH:stub,HOME:PWSH_HOME,TMPDIR:process.env.TMPDIR||tmpdir(),OS:'Windows_NT',SystemRoot:path.join(system,'root'),WS_TEST_DIR:logs,WS_TEST_PWSH:PWSH,
    CLAUDECODE:'1',CODEX_THREAD_ID:'thread',TERM:'xterm-256color',WORKFLOW_STUDIO_PROMPT:'stale',PSExecutionPolicyPreference:'Bypass',...(home?{USERPROFILE:path.join(base,'profile')}:{})};
  if(home)mkdirSync(path.join(base,'profile'));
  const launch=async(args,{input='',extraEnv={},constrained=true,omit=[],flags=[]}={})=>{
    const script=path.join(root,'.workflow','start','launch.ps1');
    const environment={...env,...extraEnv};for(const key of omit)delete environment[key];
    const result=await run(PWSH,['-NoLogo','-NoProfile',...flags,'-File',...(constrained?[path.join(base,'runner.ps1'),script]:[script]),...args],{cwd:base,input,env:environment});
    // The launcher writes only with Write-Host; anything on stderr is a PowerShell error record.
    assert.equal(result.stderr,'',args.join(' ')+': stderr\n'+result.stdout);
    return result;
  };
  const calls=()=>readdirSync(logs).filter(name=>name.endsWith('.log')&&name!=='git.log').sort().map(name=>readFileSync(path.join(logs,name),'utf8'));
  return {base,root,files,stub,logs,launch,calls,profile:home?path.join(base,'profile'):null,spec:buildStage1Spec(resolveStage1(state))};
}
const parseLog=text=>{const value={args:[]};for(const line of text.trimEnd().split('\n')){const at=line.indexOf('=');const key=line.slice(0,at),item=line.slice(at+1);if(key==='arg')value.args.push(item);else if(line!=='end')value[key]=item;}return value;};
// Each window writes its powershell log and then, from the window script, its CLI log.
async function waitForLogs(project,count){
  for(let waited=0;waited<20000;waited+=100){
    const logs=project.calls();
    if(logs.length>=count&&logs.every(text=>text.endsWith('end\n')))return logs.map(parseLog);
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.fail('timed out waiting for '+count+' logs: '+project.calls().length);
}

// Each check uses its own folders, so they run concurrently.
describe('pwsh',{concurrency:true},()=>{
  test('launch.ps1 parses without errors for every agent set',{skip:SKIP},async t=>{
    const base=mkdtempSync(path.join(tmpdir(),'ws-parse-'));t.after(()=>rmSync(base,{recursive:true,force:true}));
    const checker=path.join(base,'parse.ps1');
    writeFileSync(checker,"$failed = 0\nforeach ($file in $args) { $tokens = $null; $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$errors); foreach ($e in $errors) { Write-Host ($file + ': ' + $e.ToString()) }; $failed += $errors.Count }\nexit $failed\n");
    const scripts=STATES.map((state,index)=>{const file=path.join(base,index+'.ps1');writeFileSync(file,ps1Of(state));return file;});
    const child=path.join(base,'child.ps1');writeFileSync(child,WINDOW_CHILD_SCRIPT);
    const result=await run(PWSH,['-NoLogo','-NoProfile','-File',checker,...scripts,child]);
    assert.equal(result.status,0,result.stdout+result.stderr);
  });

  test('--dry-run prints the plan in Constrained Language Mode and writes nothing',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex'],models:['','gpt-5.1:high']}));
    const before=listTree(project.root);
    const result=await project.launch(['--dry-run']);
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.deepEqual(parsePlan(result.stdout),{mode:'dry-run',os:'windows',root:project.root,agents:'A B','cli.A':'claude','model.A':'','cli.B':'codex','model.B':'gpt-5.1:high',
      'path.claude':path.join(project.stub,'claude.cmd'),'path.codex':path.join(project.stub,'codex.cmd'),git:'not-repo',context:'empty',setup:'ask','snapshot.B':'.workflow/runtime/context/B.json'});
    assert.deepEqual(listTree(project.root),before,'no file written');
    assert.deepEqual(project.calls(),[]);
    assert.ok(!existsSync(path.join(project.logs,'git.log')),'git is not run');
    assert.deepEqual(result.stdout.split('\n').filter(line=>line&&!/^[a-z][a-zA-Z.]*=/.test(line)),[],'only key=value lines');
    // The same plan without the language restriction.
    assert.equal((await project.launch(['--dry-run'],{constrained:false})).stdout,result.stdout);
  });

  test('--dry-run reports Git, description and setup states',{skip:SKIP},async t=>{
    // A .git above the project folder also counts, like on macOS.
    const solo=setup(t,windowsState({count:1,clis:['codex'],context:'이미 있는 설명'}),{clis:['codex']});
    mkdirSync(path.join(path.dirname(solo.root),'.git'));
    let plan=parsePlan((await solo.launch(['--dry-run'])).stdout);
    assert.deepEqual([plan.git,plan.context,plan.setup,plan['snapshot.A'],plan.agents],['repo','filled','none','.workflow/runtime/context/A.json','A']);
    const empty=setup(t,windowsState({count:1,clis:['claude']}),{clis:['claude'],git:false});
    plan=parsePlan((await empty.launch(['--dry-run'])).stdout);
    assert.deepEqual([plan.git,plan.context,plan.setup,plan['snapshot.A']],['missing','empty','none',undefined]);
    const three=setup(t,windowsState({count:3,clis:['claude','claude','claude'],context:'설명\n<!-- workflow-studio:context --> 아님\n'}),{clis:['claude']});
    mkdirSync(path.join(three.root,'.workflow','runtime','state'),{recursive:true});
    writeFileSync(path.join(three.root,'.workflow','runtime','state','git-init-declined'),'');
    plan=parsePlan((await three.launch(['--dry-run'])).stdout);
    assert.deepEqual([plan.git,plan.agents,plan.context,plan.setup,plan['path.codex'],Object.keys(plan).filter(key=>key.startsWith('snapshot.')).length],['declined','A B C','filled','none',undefined,0]);
    writeFileSync(path.join(three.root,'.workflow','PROJECT_CONTEXT.md'),'# 제목\r\n  <!-- workflow-studio:context-empty -->  \r\n');
    assert.equal(parsePlan((await three.launch(['--dry-run'])).stdout).setup,'ask');
  });

  test('the marker anywhere in PROJECT_CONTEXT.md means an empty description, the same cases as the macOS launcher',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','claude'],context:'설명'}),{clis:['claude']});
    for(const [text,expected] of CONTEXT_CASES){
      writeFileSync(path.join(project.root,'.workflow','PROJECT_CONTEXT.md'),text);
      const plan=parsePlan((await project.launch(['--dry-run'])).stdout);
      assert.deepEqual([plan.context,plan.setup],[expected,expected==='empty'?'ask':'none'],JSON.stringify(text));
    }
  });

  test('arguments, the OS gate, missing files and missing CLIs stop before anything runs',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex']}),{clis:['claude']});
    sh(path.join(project.stub,'codex'),fakeCli('codex'));
    writeFileSync(path.join(project.stub,'codex.ps1'),"Write-Host 'shim'\n");
    let result=await project.launch(['--help']);
    assert.equal(result.status,0);assert.match(result.stdout,/사용법: \.\/workflow \[--dry-run\]/);
    for(const args of [['--nope'],['-h'],['context'],['context','A','B']]){result=await project.launch(args);assert.equal(result.status,2,args.join(' '));assert.match(result.stdout,/사용법/);}
    // As on macOS: options are case-sensitive and every argument is checked before --help is shown.
    for(const args of [['--help','--nope'],['--nope','--help'],['--DRY-RUN'],['--Help'],['CONTEXT','b'],['Context','B']]){
      result=await project.launch(args);
      assert.equal(result.status,2,args.join(' '));
      assert.match(result.stdout,/^(?:알 수 없는 옵션입니다: \S+\n)사용법:/,args.join(' '));
    }
    for(const args of [['--dry-run','--help'],['--help','--dry-run'],['--help','--help']]){
      result=await project.launch(args);
      assert.equal(result.status,0,args.join(' '));assert.match(result.stdout,/^사용법: \.\/workflow \[--dry-run\]/);assert.doesNotMatch(result.stdout,/mode=/);
    }
    result=await project.launch(['--dry-run'],{omit:['OS']});
    assert.equal(result.status,1);assert.match(result.stdout,/이 ZIP은 Windows용입니다\. 웹에서 macOS를 골라 다시 받으세요\./);
    assert.doesNotMatch(result.stdout,/os=/);
    // Only .exe, .cmd and .bat count: a bare executable or a .ps1 shim is not a CLI.
    result=await project.launch([]);
    assert.equal(result.status,1);
    assert.match(result.stdout,/Codex\(codex\)를 찾지 못했습니다\.\n설치하고 로그인한 뒤 새 PowerShell 창에서 다시 \.\/workflow 를 실행하세요\. 창은 열지 않았습니다\./);
    assert.doesNotMatch(result.stdout,/Claude Code\(claude\)를 찾지 못했습니다/);
    assert.ok(!existsSync(path.join(project.root,'.workflow','runtime')),'nothing written');
    assert.deepEqual(project.calls(),[]);assert.ok(!existsSync(path.join(project.logs,'git.log')));
    result=await project.launch(['--dry-run']);
    assert.equal(result.status,1,'a missing CLI stops the dry run too');
    assert.deepEqual(Object.keys(parsePlan(result.stdout)),['mode','os','root','agents','cli.A','model.A','cli.B','model.B','path.claude','path.codex'],'the plan stops after path.*');
    assert.equal(parsePlan(result.stdout)['path.codex'],'');
    assert.match(result.stdout,/Codex\(codex\)를 찾지 못했습니다\./);
    unlinkSync(path.join(project.root,'.workflow','agents','B.md'));
    result=await project.launch(['--dry-run']);
    assert.equal(result.status,1);assert.match(result.stdout,/^필요한 파일이 없습니다: \.workflow\/agents\/B\.md\nZIP을 다시 풀고 그 폴더에서 실행하세요\. 창은 열지 않았습니다\.\n$/);
  });

  const HARD_TEXT='# 규칙 😀\r\n"따옴표" \\역슬래시\\ \t탭 \b\f\u0000\u001b\u007f\u0080 \u2028\u2029 끝\n';
  test('context <ID> writes the ASCII snapshot the JS cross-check expects',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex']}));
    writeFileSync(path.join(project.root,'.workflow','agents','B.md'),HARD_TEXT);
    writeFileSync(path.join(project.root,'.workflow','PROJECT_CONTEXT.md'),'\uFEFF관례\n');
    let result=await project.launch(['context','b']);
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.equal(result.stdout,'.workflow/runtime/context/B.json\n');
    const written=readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1');
    assert.equal(written,expectedSnapshot(project.root,'B',project.spec.agents[1].documents.window));
    assert.match(written,/^[\x00-\x7f]*$/);
    const parsed=JSON.parse(written);
    // The two .workflow documents only: AGENTS.md is read by Codex itself (UTF-8, no shell).
    assert.deepEqual(Object.keys(parsed),['schemaVersion','agentId','documents']);
    assert.deepEqual(parsed.documents.map(item=>item.path),['.workflow/PROJECT_CONTEXT.md','.workflow/agents/B.md']);
    const text=item=>item.lines.join('');
    assert.equal(text(parsed.documents[1]),HARD_TEXT);assert.deepEqual(parsed.documents[0].lines,['관례\n'],'a leading BOM is dropped');
    assert.deepEqual(parsed.documents[1].lines,['# 규칙 😀\r\n','"따옴표" \\역슬래시\\ \t탭 \b\f\u0000\u001b\u007f\u0080 \u2028\u2029 끝\n']);
    // A long Korean role document: every snapshot line stays short, so a tool that cuts long output can be
    // followed by reads of line ranges; the parts join back into the document. Four long paragraphs: the
    // snapshot holds only PROJECT_CONTEXT.md and this document, and must still be far over a 10 KiB cap
    // (about 50,000 characters).
    const role='# 역할\n\n'+('한국어 역할 문서의 긴 문단입니다. 😀 '.repeat(120)+'\n').repeat(4)+'끝 줄';
    writeFileSync(path.join(project.root,'.workflow','agents','B.md'),role);
    result=await project.launch(['context','B']);
    assert.equal(result.status,0,result.stdout);
    const long=readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1');
    assert.equal(long,expectedSnapshot(project.root,'B',project.spec.agents[1].documents.window));
    assert.ok(long.length>40000,'a document far over a 10 KiB tool-output cap: '+long.length);
    assert.ok(Math.max(...long.split('\n').map(line=>line.length))<=500*12+16,'no line over 500 code points (at most 12 bytes each escaped)');
    assert.equal(text(JSON.parse(long).documents[1]),role);
    // Invalid UTF-8 and more than 2 MiB are refused, and the old snapshot is removed.
    // Get-Content decodes both an invalid byte and a literal U+FFFD to U+FFFD; the message names both.
    for(const bytes of [Buffer.from([0x61,0xff,0x62]),Buffer.from('a\uFFFDb')]){
      writeFileSync(path.join(project.root,'.workflow','agents','B.md'),bytes);
      result=await project.launch(['context','B']);
      assert.equal(result.status,1);assert.match(result.stdout,/문서 사본\(\.workflow\/runtime\/context\/B\.json\)을 만들지 못했습니다: \.workflow\/agents\/B\.md 파일이 올바른 UTF-8이 아니거나 깨진 문자\(U\+FFFD\)가 들어 있습니다\./);
      assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','context','B.json')));
    }
    // One byte over the limit on its own, whatever the other document holds.
    writeFileSync(path.join(project.root,'.workflow','agents','B.md'),'a'.repeat(2*1024*1024+1));
    result=await project.launch(['context','B']);
    assert.equal(result.status,1);assert.match(result.stdout,/문서 합계가 2 MiB를 넘습니다/);
    result=await project.launch(['context','Z']);
    assert.equal(result.status,2);assert.match(result.stdout,/알 수 없는 담당 ID입니다: Z \(쓸 수 있는 ID: A, B\)/);
    assert.deepEqual(project.calls(),[]);
  });

  test('a full run declines Git, picks the setup agent, writes snapshots and opens one clean window per agent',{skip:SKIP},async t=>{
    // A model before an agent without one: each window starts from a clean set of start values.
    const state=windowsState({count:3,clis:['claude','codex','claude'],models:['claude-opus-4[1m]','','claude-sonnet-4-5']});
    const project=setup(t,state);
    writeFileSync(path.join(project.root,'.workflow','agents','B.md'),HARD_TEXT);
    const setupSnapshot=expectedSnapshot(project.root,'B',project.spec.agents[1].documents.setup);
    const result=await project.launch([],{input:'n\nx\nb\n',extraEnv:{WS_TEST_FILL:'1'}});
    assert.equal(result.status,0,result.stdout+result.stderr);
    const menu=fileOf(project.files,'.workflow/start/menu.txt').content;
    menu.trimEnd().split('\n').forEach((line,index)=>assert.ok(result.stdout.includes('  '+(index+1)+') '+line+'\n'),'menu line printed as is: '+line));
    assert.match(result.stdout,/1~3 중에서 번호를 고르세요\./);
    assert.match(result.stdout,/- Git: 저장소로 만들지 않습니다\. 다음부터 묻지 않습니다/);
    assert.match(result.stdout,/- 프로젝트 설명: 정리되었습니다\./);
    assert.match(result.stdout,/담당 창을 열었습니다: A B C\n/);
    assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','state','git-init-declined'),'utf8'),'');
    assert.ok(!existsSync(path.join(project.logs,'git.log')),'git is only run for git init');
    assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','context','setup-B.json'),'latin1'),setupSnapshot);
    assert.equal(readFileSync(path.join(project.root,'.workflow','runtime','context','B.json'),'latin1'),expectedSnapshot(project.root,'B',project.spec.agents[1].documents.window));
    assert.match(readFileSync(path.join(project.root,'.workflow','PROJECT_CONTEXT.md'),'utf8'),/정리됨/,'the window snapshot was taken after the setup session');
    const logs=await waitForLogs(project,7);
    // pwsh on POSIX gives children TERM=dumb when TERM is unset, so only Windows checks TERM=dumb removal.
    const clean={'env.CLAUDECODE':'unset','env.CODEX_THREAD_ID':'unset','env.TERM':'xterm-256color','env.WORKFLOW_STUDIO_CLI':'unset','env.WORKFLOW_STUDIO_PROMPT':'unset','env.WORKFLOW_STUDIO_ID_FLAG':'unset','env.WORKFLOW_STUDIO_ID_TEXT':'unset','env.WORKFLOW_STUDIO_ROOT':'unset',
      'env.PSExecutionPolicyPreference':'unset','env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE':'unset'};
    const [a,b,c]=project.spec.agents,cli=name=>path.join(project.stub,name+'.cmd');
    const sessions=logs.filter(item=>item.name!=='powershell').map(({name,pwd,args,...env})=>({name,pwd,args,env}));
    const titled={...clean,'env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE':'1'};
    const expected=[
      {name:'codex',args:[...b.identityArgs,b.setupPrompt],env:clean},
      {name:'claude',args:[...a.identityArgs,'--model','claude-opus-4[1m]',a.windowPrompt],env:titled},{name:'codex',args:[...b.identityArgs,b.windowPrompt],env:clean},{name:'claude',args:[...c.identityArgs,'--model','claude-sonnet-4-5',c.windowPrompt],env:titled},
    ].map(item=>({...item,pwd:project.root}));
    const order=item=>JSON.stringify([item.args.includes(b.setupPrompt),item.args]);
    assert.deepEqual(sessions.sort((x,y)=>order(x)<order(y)?-1:1),expected.sort((x,y)=>order(x)<order(y)?-1:1));
    const windows=logs.filter(item=>item.name==='powershell').sort((x,y)=>x['env.WORKFLOW_STUDIO_TITLE']<y['env.WORKFLOW_STUDIO_TITLE']?-1:1);
    assert.deepEqual(windows,[[a,'claude-opus-4[1m]','Claude Code','claude'],[b,'unset','Codex','codex'],[c,'claude-sonnet-4-5','Claude Code','claude']].map(([agent,model,label,name])=>({
      name:'powershell',args:['-NoLogo','-NoProfile','-NoExit','-EncodedCommand',WINDOW_CHILD_COMMAND],pwd:project.root,
      'env.WORKFLOW_STUDIO_CLI':cli(name),'env.WORKFLOW_STUDIO_MODEL':model,'env.WORKFLOW_STUDIO_PROMPT':agent.windowPrompt,'env.WORKFLOW_STUDIO_ID_FLAG':agent.identityArgs[0],'env.WORKFLOW_STUDIO_ID_TEXT':agent.identityArgs[1],'env.WORKFLOW_STUDIO_TITLE':'Workflow '+agent.id+' - '+label,'env.WORKFLOW_STUDIO_ROOT':project.root,
      'env.PSExecutionPolicyPreference':'unset','env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE':name==='claude'?'1':'unset'})));
  });

  test('Enter accepts git init and A; an empty description after setup asks before opening',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex']}));
    let result=await project.launch([],{input:'\n\n'});
    assert.equal(result.status,1,result.stdout+result.stderr);
    assert.match(result.stdout,/그대로 작업 창을 열까요\? \[y\/N\]/);
    assert.match(result.stdout,/창을 열지 않았습니다\. \.\/workflow 를 다시 실행하면 정리할 담당을 다시 고를 수 있습니다\./);
    assert.equal(readFileSync(path.join(project.logs,'git.log'),'utf8'),'git init -q\n');
    assert.match(result.stdout,/- Git: 저장소를 만들었습니다\./);
    const logs=project.calls().map(parseLog);
    assert.deepEqual(logs.map(item=>[item.name,item.args]),[['claude',[...project.spec.agents[0].identityArgs,project.spec.agents[0].setupPrompt]]]);
    assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','context','setup-A.json')),'no snapshot for Claude Code');
    // Three answers that name no agent stop the run (the folder is a repository now, so Git asks nothing).
    mkdirSync(path.join(project.root,'.git'));
    result=await project.launch([],{input:'x\nD\n4\n'});
    assert.equal(result.status,1);assert.match(result.stdout,/정리할 담당을 고르지 않아 멈춥니다\. 창은 열지 않았습니다\./);
    assert.equal(project.calls().length,1);
    // y opens the windows anyway.
    result=await project.launch([],{input:'2\ny\n'});
    assert.equal(result.status,0,result.stdout);
    assert.match(result.stdout,/- Git: 이미 Git 저장소입니다\./);
    await waitForLogs(project,6);
  });

  test('no answer after a wrong menu answer stops like macOS; only a first no-answer skips the setup',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex']}));
    // The first run declines git init, so the second one is not asked about Git.
    for(const [input,wrong] of [['n\nx\n',1],['x\n9\n',2]]){
      const result=await project.launch([],{input});
      assert.equal(result.status,1,JSON.stringify(input)+'\n'+result.stdout);
      assert.equal(result.stdout.split('1~2 중에서 번호를 고르세요.').length-1,wrong);
      assert.match(result.stdout,/정리할 담당을 고르지 않아 멈춥니다\. 창은 열지 않았습니다\./);
      assert.doesNotMatch(result.stdout,/입력을 받을 수 없어|담당 창을 열었습니다/);
    }
    assert.deepEqual(project.calls(),[]);
    assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','context')),'no snapshot either');
  });

  test('Claude Code in %USERPROFILE%\\.local\\bin is found when it is not on PATH',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:1,clis:['claude'],context:'설명'}),{clis:[],git:false,home:true});
    const installed=path.join(project.profile,'.local','bin','claude.exe');
    mkdirSync(path.dirname(installed),{recursive:true});sh(installed,fakeCli('claude'));
    const plan=parsePlan((await project.launch(['--dry-run'])).stdout);
    assert.equal(plan['path.claude'],installed);
    const result=await project.launch([]);
    assert.equal(result.status,0,result.stdout);
    const logs=await waitForLogs(project,2);
    assert.equal(logs.find(item=>item.name==='powershell')['env.WORKFLOW_STUDIO_CLI'],installed);
    assert.deepEqual(logs.find(item=>item.name==='claude').args,[...project.spec.agents[0].identityArgs,project.spec.agents[0].windowPrompt]);
    // A codex.exe there does not count: the fallback is for Claude Code only.
    const codex=setup(t,windowsState({count:1,clis:['codex'],context:'설명'}),{clis:[],git:false,home:true});
    mkdirSync(path.join(codex.profile,'.local','bin'),{recursive:true});sh(path.join(codex.profile,'.local','bin','codex.exe'),fakeCli('codex'));
    const missing=await codex.launch(['--dry-run']);
    assert.equal(missing.status,1);assert.equal(parsePlan(missing.stdout)['path.codex'],'');
  });

  test('when the setup snapshot cannot be written, the setup session starts with the .md fallback prompt',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex'],models:['','gpt-5.1:high']}),{git:false});
    mkdirSync(path.join(project.root,'.workflow','runtime'),{recursive:true});
    writeFileSync(path.join(project.root,'.workflow','runtime','context'),'not a folder');
    const result=await project.launch([],{input:'2\n',extraEnv:{WS_TEST_FILL:'1'}});
    assert.equal(result.status,0,result.stdout);
    assert.match(result.stdout,/B 담당의 문서 사본\(\.workflow\/runtime\/context\/setup-B\.json\)을 만들지 못했습니다: \.workflow\/runtime\/context\/setup-B\.json 파일을 쓸 수 없습니다\./);
    assert.match(result.stdout,/- 프로젝트 설명: 정리되었습니다\./);
    const logs=await waitForLogs(project,5);
    const [a,b]=project.spec.agents,codex=logs.filter(item=>item.name==='codex').map(item=>item.args);
    assert.deepEqual(codex.sort(),[[...b.identityArgs,'--model','gpt-5.1:high',b.fallbackSetupPrompt],[...b.identityArgs,'--model','gpt-5.1:high',b.fallbackWindowPrompt]].sort());
    assert.deepEqual(logs.find(item=>item.name==='claude').args,[...a.identityArgs,a.windowPrompt]);
  });

  test('without input nothing is asked or recorded and the windows still open',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:2,clis:['claude','codex']}));
    // The user's own title setting stays for the Codex window; the Claude Code window gets 1.
    const result=await project.launch([],{extraEnv:{CLAUDE_CODE_DISABLE_TERMINAL_TITLE:'mine'}});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/- Git: 답이 없어 이번에는 건너뜁니다\./);
    assert.match(result.stdout,/- 프로젝트 설명: 입력을 받을 수 없어 정리 단계를 건너뜁니다/);
    assert.ok(!existsSync(path.join(project.root,'.workflow','runtime','state')),'no decline marker');
    assert.ok(!existsSync(path.join(project.logs,'git.log')));
    const logs=await waitForLogs(project,4);
    assert.deepEqual(logs.filter(item=>item.name!=='powershell').map(item=>item.args.at(-1)).sort(),project.spec.agents.map(agent=>agent.windowPrompt).sort());
    assert.deepEqual(logs.filter(item=>item.name!=='powershell').map(item=>[item.name,item['env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE'],item['env.PSExecutionPolicyPreference']]).sort(),[['claude','1','unset'],['codex','mine','unset']]);
    // -NonInteractive makes Read-Host throw, which also counts as no input.
    const again=await project.launch([],{input:'y\nA\n',flags:['-NonInteractive']});
    assert.equal(again.status,0,again.stdout+again.stderr);
    assert.match(again.stdout,/- Git: 답이 없어 이번에는 건너뜁니다\./);
    assert.match(again.stdout,/- 프로젝트 설명: 입력을 받을 수 없어 정리 단계를 건너뜁니다/);
    await waitForLogs(project,8);
  });

  test('when the snapshot cannot be written, Codex starts with the .md fallback prompt',{skip:SKIP},async t=>{
    const project=setup(t,windowsState({count:1,clis:['codex'],context:'설명'}),{clis:['codex'],git:false});
    mkdirSync(path.join(project.root,'.workflow','runtime'),{recursive:true});
    writeFileSync(path.join(project.root,'.workflow','runtime','context'),'not a folder');
    const result=await project.launch([]);
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/- Git: 찾지 못해 저장소 확인을 건너뜁니다/);
    assert.match(result.stdout,/- 프로젝트 설명: 작성되어 있습니다\./);
    assert.match(result.stdout,/A 담당의 문서 사본\(\.workflow\/runtime\/context\/A\.json\)을 만들지 못했습니다: \.workflow\/runtime\/context\/A\.json 파일을 쓸 수 없습니다\./);
    assert.match(result.stdout,/A 담당은 \.md 문서를 UTF-8로 직접 읽도록 시작합니다/);
    const logs=await waitForLogs(project,2);
    assert.deepEqual(logs.find(item=>item.name==='codex').args,[...project.spec.agents[0].identityArgs,project.spec.agents[0].fallbackWindowPrompt]);
    assert.equal(logs.find(item=>item.name==='powershell')['env.WORKFLOW_STUDIO_PROMPT'],project.spec.agents[0].fallbackWindowPrompt);
  });

  test('the window script passes hostile paths and values as exact arguments in Constrained Language Mode',{skip:SKIP},async t=>{
    const base=realpathSync(mkdtempSync(path.join(tmpdir(),'ws-child-')));t.after(()=>rmSync(base,{recursive:true,force:true}));
    const root=path.join(base,"프로젝트 ’$(ZQ1)` & %PATH% [x] ;"),bin=path.join(base,"bin ‘q’ $(x) ;");
    mkdirSync(root);mkdirSync(bin);
    const cli=path.join(bin,"claude ’ $x.cmd");sh(cli,fakeCli('claude'));
    writeFileSync(path.join(base,'child.ps1'),WINDOW_CHILD_SCRIPT);writeFileSync(path.join(base,'runner.ps1'),RUNNER);
    const prompt='You are agent A. Follow the startup steps in AGENTS.md as agent A. (UTF-8: ok)',flag='-c',identity='developer_instructions=You are workflow agent A in this project folder.';
    for(const [model,args] of [['claude-opus-4[1m]',[flag,identity,'--model','claude-opus-4[1m]',prompt]],[undefined,[flag,identity,prompt]]]){
      const env={PATH:bin,HOME:PWSH_HOME,TMPDIR:process.env.TMPDIR||tmpdir(),WS_TEST_DIR:base,WORKFLOW_STUDIO_CLI:cli,WORKFLOW_STUDIO_PROMPT:prompt,WORKFLOW_STUDIO_ID_FLAG:flag,WORKFLOW_STUDIO_ID_TEXT:identity,WORKFLOW_STUDIO_TITLE:'Workflow A - Claude Code',WORKFLOW_STUDIO_ROOT:root,CLAUDECODE:'1',...(model?{WORKFLOW_STUDIO_MODEL:model}:{})};
      const result=await run(PWSH,['-NoLogo','-NoProfile','-NonInteractive','-File',path.join(base,'runner.ps1'),path.join(base,'child.ps1')],{cwd:base,env});
      assert.equal(result.status,0,result.stdout+result.stderr);
      assert.equal(result.stderr,'','no error record in Constrained Language Mode');
      const [log]=readdirSync(base).filter(name=>name.startsWith('call-'));
      const call=parseLog(readFileSync(path.join(base,log),'utf8'));unlinkSync(path.join(base,log));
      assert.deepEqual(call.args,args);assert.equal(call.pwd,root);
      for(const key of ['CLI','PROMPT','ID_FLAG','ID_TEXT','ROOT'])assert.equal(call['env.WORKFLOW_STUDIO_'+key],'unset',key);
      assert.equal(call['env.CLAUDECODE'],'1','the launcher, not the window script, clears session variables');
    }
    // Without start values it says so instead of running anything.
    const result=await run(PWSH,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',WINDOW_CHILD_COMMAND],{cwd:base,env:{PATH:bin,HOME:PWSH_HOME}});
    assert.match(result.stdout,/Workflow Studio: the start values are missing/);
    assert.equal(readdirSync(base).filter(name=>name.startsWith('call-')).length,0);
  });
});
