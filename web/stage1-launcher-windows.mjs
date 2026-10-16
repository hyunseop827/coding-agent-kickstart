import {AGENT_SESSION_ENV_VARS,CLAUDE_TRUST_HINT,CONTEXT_MARKER,MODEL_PATTERN} from './stage1-config.mjs';
import {isSafePrompt} from './stage1-prompts.mjs';

/** Stage-1 Windows scripts (docs/STAGE1_DESIGN.md 7): workflow.cmd starts .workflow/start/launch.ps1
 * with Windows PowerShell 5.1. The scripts hold validated spec tokens and fixed text only; paths
 * and values for the agent windows travel as environment variables, never as PowerShell source. */
const crlf=text=>text.replace(/\r?\n/g,'\r\n');
const lines=list=>crlf(list.join('\n')+'\n');
const POWERSHELL='%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const BASE64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** powershell.exe -EncodedCommand value: base64 of the UTF-16LE script (no Buffer, so it also runs in the page). */
export function encodePowerShellCommand(script){
  const bytes=[];
  for(let index=0;index<script.length;index++){const code=script.charCodeAt(index);bytes.push(code&255,code>>>8);}
  let out='';
  for(let index=0;index<bytes.length;index+=3){
    const [a,b,c]=[bytes[index],bytes[index+1],bytes[index+2]],n=(a<<16)|((b??0)<<8)|(c??0);
    out+=BASE64[n>>>18&63]+BASE64[n>>>12&63]+(b===undefined?'=':BASE64[n>>>6&63])+(c===undefined?'=':BASE64[n&63]);
  }
  return out;
}

const BRACKET_SCRIPT="Write-Host '현재 폴더나 이 폴더의 경로(바깥 폴더 포함)에 [ 또는 ]가 들어 있어 멈춥니다. Windows PowerShell 5.1은 이런 경로의 실행기를 찾지 못하거나 이름이 비슷한 다른 폴더의 실행기를 실행할 수 있습니다. 경로에 [ ]가 없는 곳으로 프로젝트 폴더를 옮긴 뒤 다시 실행하세요.'\nexit 0\n";
const UNC_SCRIPT="Write-Host '이 폴더의 경로가 \\\\로 시작해(네트워크 공유, WSL 폴더 등) 멈춥니다. cmd는 이런 경로를 현재 폴더로 쓸 수 없어 이 폴더에서는 실행할 수 없습니다. C:\\work처럼 드라이브 문자로 시작하는 폴더로 프로젝트 폴더를 옮기거나, 그 공유를 네트워크 드라이브(예: Z:)로 연결한 뒤 그 드라이브의 폴더에서 다시 실행하세요.'\nexit 0\n";
/** A fixed Korean note through Windows PowerShell (an encoded command, so the .cmd stays ASCII), or
 * one English line when it cannot run; either way exit code 1. */
const noteLines=(label,script,english)=>[
  ':'+label,
  `if not exist "${POWERSHELL}" goto ${label}English`,
  `"${POWERSHELL}" -NoLogo -NoProfile -NonInteractive -EncodedCommand ${encodePowerShellCommand(script)}`,
  `if errorlevel 1 goto ${label}English`,
  'exit /b 1',
  ':'+label+'English',
  '>&2 echo workflow: '+english,
  'exit /b 1',
];
/** workflow.cmd in the Windows ZIP (ASCII, CRLF). setlocal also restores the caller's folder.
 * cmd cannot use a UNC path (\\server\share, \\wsl.localhost\...) as its current folder, so such a
 * folder stops first with a note instead of cd's English error. Windows PowerShell 5.1 resolves a
 * -File path as a wildcard pattern before the literal path, so [ or ] anywhere in the folder's
 * path can stop the launcher or run another folder's launch.ps1; such a path stops here too. PowerShell
 * itself resolves ./workflow the same way, so in a 'set [2]' folder it can start a sibling 'set 2'
 * folder's workflow.cmd; the caller's current folder (kept as the working folder) is checked as well. */
export function windowsEntryCmd(){
  return lines([
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'rem Workflow Studio: runs .workflow\\start\\launch.ps1 with Windows PowerShell 5.1 and returns its exit code.',
    'rem From PowerShell 7, PSModulePath starts with modules for PowerShell 7. Unset, 5.1 builds its own default.',
    'set "PSModulePath="',
    'rem The folder the caller was in: PowerShell 5.1 may have resolved ./workflow in a [ ] folder to a similar sibling.',
    'set "WS_CWD=%CD%"',
    'set "WS_PATH=%~dp0"',
    'rem cmd cannot enter a UNC folder, and npm CLI launchers would run elsewhere from one.',
    'if "%WS_PATH:~0,2%"=="\\\\" goto unc',
    'cd /d "%~dp0" || exit /b 1',
    'if not exist ".workflow\\start\\launch.ps1" goto missing',
    'rem Windows PowerShell 5.1 resolves the script path as a wildcard pattern first, so the path may not hold [ or ].',
    'set "WS_PLAIN=%WS_PATH:[=%"',
    'set "WS_PLAIN=%WS_PLAIN:]=%"',
    'if not "%WS_PLAIN%"=="%WS_PATH%" goto brackets',
    'set "WS_PLAIN=%WS_CWD:[=%"',
    'set "WS_PLAIN=%WS_PLAIN:]=%"',
    'if not "%WS_PLAIN%"=="%WS_CWD%" goto brackets',
    `"${POWERSHELL}" -NoLogo -NoProfile -ExecutionPolicy Bypass -File ".workflow\\start\\launch.ps1" %*`,
    'exit /b %ERRORLEVEL%',
    ':missing',
    '>&2 echo workflow: .workflow\\start\\launch.ps1 was not found. Extract the whole ZIP first, then run workflow in the extracted folder.',
    'exit /b 1',
    ...noteLines('brackets',BRACKET_SCRIPT,'The current folder or the project folder path contains [ or ]. Move the project folder to a path without them, then run workflow again.'),
    ...noteLines('unc',UNC_SCRIPT,'The folder path starts with \\\\, such as a network share or a WSL folder, which cmd cannot use. Move the project folder to a drive letter path such as C:\\work, then run workflow again.'),
  ]);
}

const MAC_STUB_SCRIPT="Write-Host '이 ZIP은 macOS용입니다. 웹에서 Windows를 골라 다시 받으세요.'\nexit 0\n";
/** workflow.cmd in the macOS ZIP: the Korean notice is an encoded command, so the .cmd stays ASCII. */
export function windowsMacStubCmd(){
  return lines([
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'rem Workflow Studio: this ZIP is for macOS.',
    `if not exist "${POWERSHELL}" goto english`,
    `"${POWERSHELL}" -NoLogo -NoProfile -NonInteractive -EncodedCommand ${encodePowerShellCommand(MAC_STUB_SCRIPT)}`,
    'if errorlevel 1 goto english',
    'exit /b 1',
    ':english',
    '>&2 echo This ZIP is for macOS. On the website, choose Windows and download the ZIP again.',
    'exit /b 1',
  ]);
}

/** Runs in each new window. It takes its values from WORKFLOW_STUDIO_* and removes them before the CLI starts. */
export const WINDOW_CHILD_SCRIPT=[
  '$c = $env:WORKFLOW_STUDIO_CLI',
  '$m = $env:WORKFLOW_STUDIO_MODEL',
  '$p = $env:WORKFLOW_STUDIO_PROMPT',
  '$t = $env:WORKFLOW_STUDIO_TITLE',
  '$r = $env:WORKFLOW_STUDIO_ROOT',
  "foreach ($n in @('CLI', 'MODEL', 'PROMPT', 'TITLE', 'ROOT')) { Remove-Item -LiteralPath ('Env:WORKFLOW_STUDIO_' + $n) -ErrorAction SilentlyContinue }",
  'if ($t) { try { $Host.UI.RawUI.WindowTitle = $t } catch {} }',
  "if ($r) { try { Set-Location -LiteralPath $r -ErrorAction Stop } catch { $c = $null } }",
  "if ($c -and $p) { if ($m) { & $c --model $m $p } else { & $c $p } } else { Write-Host 'Workflow Studio: the start values are missing. Run ./workflow again in the project folder.' }",
].join('\n')+'\n';
export const WINDOW_CHILD_COMMAND=encodePowerShellCommand(WINDOW_CHILD_SCRIPT);

const AGENT_IDS=['A','B','C'];
const DOCUMENT=/^(?:agents\/)?[A-Za-z0-9][A-Za-z0-9_.-]*\.md$/;
const ROOT_DOCUMENT=/^[A-Za-z0-9][A-Za-z0-9_.-]*\.md$/;
const invalid=()=>{throw new Error('Invalid Windows launcher spec.');};
const documents=(list,expected)=>expected?Array.isArray(list)&&list.length>0&&list.every(item=>typeof item==='string'&&DOCUMENT.test(item)):list===null;
const prompt=(text,expected)=>expected?isSafePrompt(text):text===null;
/** Defense in depth: only the shape buildStage1Spec makes is accepted. */
function checkSpec(spec){
  if(spec?.os!=='windows'||spec.contextMarker!==CONTEXT_MARKER||!Array.isArray(spec.agents)||spec.agents.length<1||spec.agents.length>3)invalid();
  const multi=spec.agents.length>1;
  if(spec.hasMenu!==multi||!Array.isArray(spec.optionalRootDocuments)||!spec.optionalRootDocuments.every(item=>typeof item==='string'&&ROOT_DOCUMENT.test(item)))invalid();
  spec.agents.forEach((agent,index)=>{
    if(agent?.id!==AGENT_IDS[index]||!['claude','codex'].includes(agent.cli)||agent.model!==null&&!(typeof agent.model==='string'&&MODEL_PATTERN.test(agent.model)))invalid();
    if(!prompt(agent.windowPrompt,true)||!prompt(agent.fallbackWindowPrompt,true)||!prompt(agent.setupPrompt,multi)||!prompt(agent.fallbackSetupPrompt,multi))invalid();
    if(!documents(agent.documents?.window,true)||!documents(agent.documents?.setup,multi))invalid();
  });
  return multi;
}
// Every value is validated ASCII without quotes, so a single-quoted literal is exact.
const literal=value=>{
  if(value===null)return '$null';
  if(typeof value==='boolean')return value?'$true':'$false';
  if(typeof value!=='string'||!/^[\x20-\x7e]*$/.test(value)||value.includes("'"))invalid();
  return "'"+value+"'";
};
const list=values=>'@('+values.map(literal).join(', ')+')';

function dataBlock(spec,multi){
  const agents=spec.agents.map(agent=>'  @{ '+[
    ['Id',literal(agent.id)],['Cli',literal(agent.cli)],['Model',literal(agent.model)],['Snapshot',literal(agent.cli==='codex')],
    ['WindowPrompt',literal(agent.windowPrompt)],['FallbackWindowPrompt',literal(agent.fallbackWindowPrompt)],
    ['SetupPrompt',literal(agent.setupPrompt)],['FallbackSetupPrompt',literal(agent.fallbackSetupPrompt)],
    ['WindowDocuments',list(agent.documents.window)],['SetupDocuments',agent.documents.setup?list(agent.documents.setup):'$null'],
  ].map(([key,value])=>key+' = '+value).join('; ')+' }');
  const required=[...new Set(spec.agents.flatMap(agent=>[...agent.documents.window,...(agent.documents.setup||[])]).map(item=>'.workflow/'+item))];
  if(multi)required.push('.workflow/start/menu.txt');
  return [
    '$Marker = '+literal(spec.contextMarker),
    '$Agents = @(',
    agents.join(',\n'),
    ')',
    '$Clis = '+list([...new Set(spec.agents.map(agent=>agent.cli))]),
    '$OptionalRootDocuments = '+list(spec.optionalRootDocuments),
    '$RequiredFiles = '+list(required),
    '$HasMenu = '+literal(multi),
    '$ChildCommand = '+literal(WINDOW_CHILD_COMMAND),
  ].join('\n');
}

// PowerShell source below: no backticks (the PowerShell escape character), no double-quoted
// strings and no .NET static calls, so it parses the same in 5.1 and runs in Constrained Language Mode.
const HEADER=String.raw`# Workflow Studio launcher for Windows PowerShell 5.1 (generated with the ZIP; do not edit).
# Cmdlets and basic operators only: no .NET static calls, ::new, Add-Type or ConvertTo-Json, so it
# also runs in Constrained Language Mode. No path or user-written text is part of this source;
# each agent window gets its values through WORKFLOW_STUDIO_* environment variables.
`;
const BODY=String.raw`
$LF = [string][char]10
$CliLabels = @{ claude = 'Claude Code'; codex = 'Codex' }
$SessionVariables = @(${AGENT_SESSION_ENV_VARS.map(name=>"'"+name+"'").join(', ')})
$StartVariables = @('WORKFLOW_STUDIO_CLI', 'WORKFLOW_STUDIO_MODEL', 'WORKFLOW_STUDIO_PROMPT', 'WORKFLOW_STUDIO_TITLE', 'WORKFLOW_STUDIO_ROOT')
$LauncherVariables = @('PSExecutionPolicyPreference')
$ContextFile = '.workflow/PROJECT_CONTEXT.md'
$DeclinedMarker = '.workflow/runtime/state/git-init-declined'
$SnapshotLimit = 2097152
$SnapshotLineLimit = 500
$SnapshotLinePattern = '(?s)((?:[\ud800-\udbff][\udc00-\udfff]|.){1,500})'
$ScriptArgs = @($args)

# Messages go to the console with Write-Host: Constrained Language Mode allows no stderr writer.
function Stop-Launcher([string]$Text, [int]$Code) {
  Write-Host $Text -ForegroundColor Red
  exit $Code
}
function Show-Usage {
  Write-Host '사용법: ./workflow [--dry-run] [--help]'
  Write-Host '        ./workflow context <ID>'
  Write-Host ''
  Write-Host '  (옵션 없음)   OS, CLI, Git, 프로젝트 설명을 확인한 뒤 담당마다 새 PowerShell 창을 엽니다.'
  Write-Host '  --dry-run     파일을 쓰거나 Git, CLI, 창을 실행하지 않고 판단 결과만 key=value 줄로 보여 줍니다.'
  Write-Host '  context <ID>  Codex 담당의 문서 사본(.workflow/runtime/context/<ID>.json)을 다시 만들고 그 경로를 보여 줍니다.'
  Write-Host '  --help        이 도움말을 보여 줍니다.'
  Write-Host ''
  Write-Host '자세한 안내는 README-workflow.md에 있습니다.'
}

# Read-Host is the interactivity test: it throws under -NonInteractive or in a host without a UI,
# and returns $null at the end of redirected input. Neither counts as an answer.
function Read-Answer([string]$Prompt) {
  try { $answer = Read-Host -Prompt $Prompt } catch { return $null }
  if ($null -eq $answer) { return $null }
  return ([string]$answer).Trim()
}
# 'yes', 'no' or $null (no input, or three unclear answers). Enter gives $Default.
function Read-YesNo([string]$Prompt, [string]$Default) {
  for ($try = 0; $try -lt 3; $try++) {
    $answer = Read-Answer $Prompt
    if ($null -eq $answer) { return $null }
    if ($answer -eq '') { return $Default }
    if (@('y', 'yes', '예', '네') -contains $answer) { return 'yes' }
    if (@('n', 'no', '아니요', '아니오') -contains $answer) { return 'no' }
    Write-Host 'y 또는 n으로 답하세요.'
  }
  return $null
}

function Find-Cli([string]$Name) {
  # .exe first, then npm's .cmd launcher; PowerShell .ps1 shims are never used.
  foreach ($extension in @('.exe', '.cmd', '.bat')) {
    $found = @(Get-Command -Name ($Name + $extension) -CommandType Application -ErrorAction SilentlyContinue)
    if ($found.Count -gt 0) { return $found[0].Path }
  }
  if ($Name -eq 'claude' -and $env:USERPROFILE) {
    $installed = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
    if (Test-Path -LiteralPath $installed -PathType Leaf) { return $installed }
  }
  return $null
}
# A repository is a .git in the project folder or above it, as on macOS: git is not run for it.
function Test-InRepository {
  $directory = $Root
  while ($directory) {
    if (Test-Path -LiteralPath (Join-Path $directory '.git')) { return $true }
    $parent = Split-Path -Parent $directory
    if ($parent -eq $directory) { return $false }
    $directory = $parent
  }
  return $false
}

# workflow.cmd starts this launcher with -ExecutionPolicy Bypass, which powershell.exe keeps in
# PSExecutionPolicyPreference (the Process scope). It is removed here so the Bypass covers this
# script only, not the CLIs, the shells they start or the window that stays open after them.
function Clear-SessionEnvironment {
  foreach ($name in ($SessionVariables + $StartVariables + $LauncherVariables)) { Remove-Item -LiteralPath ('Env:' + $name) -ErrorAction SilentlyContinue }
  if ($env:TERM -eq 'dumb') { Remove-Item -LiteralPath 'Env:TERM' -ErrorAction SilentlyContinue }
  if ($env:GIT_EDITOR -eq 'true') { Remove-Item -LiteralPath 'Env:GIT_EDITOR' -ErrorAction SilentlyContinue }
}

# The marker anywhere in the file means empty, the same rule as the macOS launcher and the page.
function Test-ContextEmpty {
  try { $text = Get-Content -LiteralPath $ContextFile -Raw -Encoding UTF8 -ErrorAction Stop } catch { return $false }
  if ($null -eq $text) { return $false }
  return ([string]$text).Contains($Marker)
}

# JSON string with every UTF-16 code unit above 0x7F and every control character as \uXXXX
# (lowercase), plus the short escapes: the same text as JSON.stringify followed by ASCII escaping.
# Runs that need no escaping are copied whole; every other character is escaped on its own.
function ConvertTo-JsonString([string]$Text) {
  $pieces = $Text -csplit '([^\x20\x21\x23-\x5b\x5d-\x7f])'
  $escaped = foreach ($piece in $pieces) {
    if ($piece.Length -ne 1) { $piece; continue }
    $code = [int][char]$piece
    if ($code -eq 34) { '\"' }
    elseif ($code -eq 92) { '\\' }
    elseif ($code -ge 32 -and $code -le 127) { $piece }
    elseif ($code -eq 8) { '\b' }
    elseif ($code -eq 9) { '\t' }
    elseif ($code -eq 10) { '\n' }
    elseif ($code -eq 12) { '\f' }
    elseif ($code -eq 13) { '\r' }
    else { '\u' + ('{0:x4}' -f $code) }
  }
  return ('"' + ($escaped -join '') + '"')
}
# A document as a JSON array of its lines (each keeps its line break), one item per output line, so an
# agent whose tool cuts long output can read the rest by line range. A line of more than
# $SnapshotLineLimit characters is cut into parts of at most that many, never inside a surrogate pair.
function ConvertTo-JsonLines([string]$Text) {
  $parts = @(foreach ($line in ($Text -csplit '(?<=\n)')) {
    if ($line.Length -le $SnapshotLineLimit) { if ($line.Length -gt 0) { $line } }
    else { foreach ($part in ($line -csplit $SnapshotLinePattern)) { if ($part.Length -gt 0) { $part } } }
  })
  if ($parts.Count -eq 0) { return '[]' }
  $escaped = @(foreach ($part in $parts) { '        ' + (ConvertTo-JsonString $part) })
  return ('[' + $LF + ($escaped -join (',' + $LF)) + $LF + '      ]')
}

# Writes the ASCII-escaped document bundle for a Codex agent. Returns $null, or why it failed.
function Write-Snapshot([string]$AgentId, $Documents, [string]$Target) {
  if (Test-Path -LiteralPath $Target -PathType Leaf) { Remove-Item -LiteralPath $Target -Force -ErrorAction SilentlyContinue }
  $paths = @()
  $optional = @()
  foreach ($document in $Documents) { $paths += ('.workflow/' + $document); $optional += $false }
  foreach ($document in $OptionalRootDocuments) { $paths += $document; $optional += $true }
  $items = @()
  $missing = @()
  $total = 0
  for ($index = 0; $index -lt $paths.Count; $index++) {
    $path = $paths[$index]
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
      if ($optional[$index]) { $missing += $path; continue }
      return ($path + ' 파일이 없습니다.')
    }
    try {
      $total += (Get-Item -LiteralPath $path -Force -ErrorAction Stop).Length
      if ($total -gt $SnapshotLimit) { return '문서 합계가 2 MiB를 넘습니다.' }
      $text = Get-Content -LiteralPath $path -Raw -Encoding UTF8 -ErrorAction Stop
    } catch { return ($path + ' 파일을 읽을 수 없습니다.') }
    if ($null -eq $text) { $text = '' }
    $text = [string]$text
    # Get-Content turns invalid UTF-8 into U+FFFD, so a decode error and a literal U+FFFD look the same.
    if ($text.Contains([string][char]65533)) { return ($path + ' 파일이 올바른 UTF-8이 아니거나 깨진 문자(U+FFFD)가 들어 있습니다.') }
    $items += ('    {' + $LF + '      "path": ' + (ConvertTo-JsonString $path) + ',' + $LF + '      "lines": ' + (ConvertTo-JsonLines $text) + $LF + '    }')
  }
  $documentsJson = '[]'
  if ($items.Count -gt 0) { $documentsJson = '[' + $LF + ($items -join (',' + $LF)) + $LF + '  ]' }
  $missingJson = '[]'
  if ($missing.Count -gt 0) {
    $names = @()
    foreach ($path in $missing) { $names += ('    ' + (ConvertTo-JsonString $path)) }
    $missingJson = '[' + $LF + ($names -join (',' + $LF)) + $LF + '  ]'
  }
  $json = '{' + $LF + '  "schemaVersion": 1,' + $LF + '  "agentId": ' + (ConvertTo-JsonString $AgentId) + ',' + $LF + '  "documents": ' + $documentsJson + ',' + $LF + '  "missingOptionalDocuments": ' + $missingJson + $LF + '}'
  if ($json -cmatch '[^\x00-\x7f]') { return '사본에 ASCII가 아닌 문자가 남았습니다.' }
  try {
    $null = New-Item -ItemType Directory -Force -Path '.workflow/runtime/context' -ErrorAction Stop
    Set-Content -LiteralPath $Target -Value $json -Encoding Ascii -NoNewline -ErrorAction Stop
  } catch { return ($Target + ' 파일을 쓸 수 없습니다.') }
  return $null
}
# Start-Process resolves -WorkingDirectory as a wildcard pattern (5.1 and 7), so a folder such as
# 'app [1]' needs its wildcard characters escaped with the backtick, made here as [char]96.
function ConvertTo-WildcardLiteral([string]$Path) {
  $tick = [string][char]96
  $characters = foreach ($character in $Path.ToCharArray()) {
    if (@('[', ']', '*', '?', $tick) -ccontains [string]$character) { $tick + $character } else { [string]$character }
  }
  return ($characters -join '')
}
function Get-SnapshotPath([string]$Name) { return ('.workflow/runtime/context/' + $Name + '.json') }
# The prompt to start with: the normal one, or the .md fallback with a warning when the snapshot fails.
function Get-StartPrompt($Agent, [bool]$Setup) {
  $prompt = $Agent.WindowPrompt
  $fallback = $Agent.FallbackWindowPrompt
  $documents = $Agent.WindowDocuments
  $name = $Agent.Id
  if ($Setup) { $prompt = $Agent.SetupPrompt; $fallback = $Agent.FallbackSetupPrompt; $documents = $Agent.SetupDocuments; $name = 'setup-' + $Agent.Id }
  if (-not $Agent.Snapshot) { return $prompt }
  $target = Get-SnapshotPath $name
  $failure = Write-Snapshot $Agent.Id $documents $target
  if ($null -eq $failure) { return $prompt }
  Write-Host ($Agent.Id + ' 담당의 문서 사본(' + $target + ')을 만들지 못했습니다: ' + $failure) -ForegroundColor Yellow
  Write-Host ($Agent.Id + ' 담당은 .md 문서를 UTF-8로 직접 읽도록 시작합니다.') -ForegroundColor Yellow
  return $fallback
}

# --- arguments ---------------------------------------------------------------------------------
# Options are case-sensitive as on macOS (-ceq), and every argument is checked before --help.
$DryRun = $false
$Help = $false
$ContextId = $null
if ($ScriptArgs.Count -gt 0 -and [string]$ScriptArgs[0] -ceq 'context') {
  if ($ScriptArgs.Count -ne 2) { Write-Host 'context 다음에 담당 ID 하나를 쓰세요. 예: ./workflow context B' -ForegroundColor Red; Show-Usage; exit 2 }
  $ContextId = [string]$ScriptArgs[1]
} else {
  foreach ($argument in $ScriptArgs) {
    if ([string]$argument -ceq '--dry-run') { $DryRun = $true }
    elseif ([string]$argument -ceq '--help') { $Help = $true }
    else { Write-Host ('알 수 없는 옵션입니다: ' + $argument) -ForegroundColor Red; Show-Usage; exit 2 }
  }
}
if ($Help) { Show-Usage; exit 0 }

# --- project folder, OS and files ---------------------------------------------------------------
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $Root
if ($env:OS -ne 'Windows_NT') { Stop-Launcher '이 ZIP은 Windows용입니다. 웹에서 macOS를 골라 다시 받으세요.' 1 }
$MissingFiles = @($RequiredFiles | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) })
if ($MissingFiles.Count -gt 0) {
  foreach ($file in $MissingFiles) { Write-Host ('필요한 파일이 없습니다: ' + $file) -ForegroundColor Red }
  Stop-Launcher 'ZIP을 다시 풀고 그 폴더에서 실행하세요. 창은 열지 않았습니다.' 1
}

# --- ./workflow context <ID> ---------------------------------------------------------------------
if ($null -ne $ContextId) {
  $agent = @($Agents | Where-Object { $_.Id -eq $ContextId })
  if ($agent.Count -ne 1) { Stop-Launcher ('알 수 없는 담당 ID입니다: ' + $ContextId + ' (쓸 수 있는 ID: ' + (@($Agents | ForEach-Object { $_.Id }) -join ', ') + ')') 2 }
  $target = Get-SnapshotPath $agent[0].Id
  $failure = Write-Snapshot $agent[0].Id $agent[0].WindowDocuments $target
  if ($null -ne $failure) { Stop-Launcher ('문서 사본(' + $target + ')을 만들지 못했습니다: ' + $failure) 1 }
  Write-Host $target
  exit 0
}

# --- CLIs ----------------------------------------------------------------------------------------
$Ids = @($Agents | ForEach-Object { $_.Id })
$CliPaths = @{}
foreach ($cli in $Clis) { $CliPaths[$cli] = Find-Cli $cli }
if ($DryRun) {
  Write-Host 'mode=dry-run'
  Write-Host 'os=windows'
  Write-Host ('root=' + $Root)
  Write-Host ('agents=' + ($Ids -join ' '))
  foreach ($agent in $Agents) { Write-Host ('cli.' + $agent.Id + '=' + $agent.Cli); Write-Host ('model.' + $agent.Id + '=' + [string]$agent.Model) }
  foreach ($cli in $Clis) { Write-Host ('path.' + $cli + '=' + [string]$CliPaths[$cli]) }
} else {
  Write-Host ('Workflow Studio (Windows) - 담당 ' + $Agents.Count + '명: ' + ($Ids -join ', '))
  foreach ($cli in $Clis) { if ($CliPaths[$cli]) { Write-Host ('- CLI ' + $cli + ': ' + $CliPaths[$cli]) } }
}
$Absent = @($Clis | Where-Object { -not $CliPaths[$_] })
if ($Absent.Count -gt 0) {
  foreach ($cli in $Absent) { Write-Host ($CliLabels[$cli] + '(' + $cli + ')를 찾지 못했습니다.') -ForegroundColor Red }
  Stop-Launcher '설치하고 로그인한 뒤 새 PowerShell 창에서 다시 ./workflow 를 실행하세요. 창은 열지 않았습니다.' 1
}

# --- Git and project description: the same decisions for --dry-run and a real run --------------
$GitPath = $null
$found = @(Get-Command -Name 'git' -CommandType Application -ErrorAction SilentlyContinue)
if ($found.Count -gt 0) { $GitPath = $found[0].Path }
$GitState = 'not-repo'
if (-not $GitPath) { $GitState = 'missing' }
elseif (Test-InRepository) { $GitState = 'repo' }
elseif (Test-Path -LiteralPath $DeclinedMarker) { $GitState = 'declined' }
$ContextState = 'filled'
if (Test-ContextEmpty) { $ContextState = 'empty' }
# Two or three agents choose a setup agent here; whether anyone answers is known only when asking.
$SetupState = 'none'
if ($ContextState -eq 'empty' -and $HasMenu) { $SetupState = 'ask' }
if ($DryRun) {
  Write-Host ('git=' + $GitState)
  Write-Host ('context=' + $ContextState)
  Write-Host ('setup=' + $SetupState)
  foreach ($agent in $Agents) { if ($agent.Snapshot) { Write-Host ('snapshot.' + $agent.Id + '=' + (Get-SnapshotPath $agent.Id)) } }
  exit 0
}

if ($GitState -eq 'missing') { Write-Host '- Git: 찾지 못해 저장소 확인을 건너뜁니다(Git for Windows를 설치하면 나중에 git init 으로 만들 수 있습니다).' }
elseif ($GitState -eq 'repo') { Write-Host '- Git: 이미 Git 저장소입니다.' }
elseif ($GitState -eq 'declined') { Write-Host '- Git: 저장소로 만들지 않기로 했습니다(다시 묻지 않습니다).' }
else {
  $answer = Read-YesNo 'Git 저장소로 만들까요? (git init) [Y/n]' 'yes'
  if ($answer -eq 'yes') {
    & $GitPath init -q
    if ($LASTEXITCODE -eq 0) { Write-Host '- Git: 저장소를 만들었습니다.' } else { Write-Host '- Git: git init에 실패했습니다. 저장소 없이 계속합니다.' -ForegroundColor Yellow }
  } elseif ($answer -eq 'no') {
    try {
      $null = New-Item -ItemType Directory -Force -Path '.workflow/runtime/state' -ErrorAction Stop
      Set-Content -LiteralPath $DeclinedMarker -Value '' -Encoding Ascii -NoNewline -ErrorAction Stop
      Write-Host '- Git: 저장소로 만들지 않습니다. 다음부터 묻지 않습니다(나중에 git init 으로 만들 수 있습니다).'
    } catch { Write-Host '- Git: 거절을 기록하지 못했습니다. 다음에 다시 묻습니다.' -ForegroundColor Yellow }
  } else { Write-Host '- Git: 답이 없어 이번에는 건너뜁니다.' }
}

if ($ContextState -eq 'filled') { Write-Host '- 프로젝트 설명: 작성되어 있습니다.' }
elseif (-not $HasMenu) { Write-Host '- 프로젝트 설명: 비어 있습니다. A 담당이 창에서 시작하자마자 함께 정리합니다.' }
else {
  Write-Host ''
  Write-Host '프로젝트 설명(.workflow/PROJECT_CONTEXT.md)이 비어 있습니다.'
  Write-Host '누구와 정리할까요? 고른 담당이 이 터미널에서 질문하고 설명을 씁니다.'
  $labels = @()
  try { $labels = @(Get-Content -LiteralPath '.workflow/start/menu.txt' -Encoding UTF8 -ErrorAction Stop) } catch {}
  for ($index = 0; $index -lt $Agents.Count; $index++) {
    # menu.txt is data written with the ZIP: its lines are printed as they are, never run.
    $label = ''
    if ($index -lt $labels.Count) { $label = [string]$labels[$index] }
    if (-not $label) { $label = $Agents[$index].Id + ' (' + $Agents[$index].Cli + ')' }
    Write-Host ('  ' + ($index + 1) + ') ' + $label)
  }
  # Only a first answer of no input means nobody can answer; no input after a wrong answer stops like macOS.
  $chosen = $null
  $interactive = $true
  for ($try = 0; $try -lt 3 -and $null -eq $chosen; $try++) {
    $answer = Read-Answer '번호를 고르세요 [Enter=1]'
    if ($null -eq $answer) { if ($try -eq 0) { $interactive = $false }; break }
    if ($answer -eq '') { $chosen = $Agents[0] }
    else {
      for ($index = 0; $index -lt $Agents.Count; $index++) {
        if ($answer -eq [string]($index + 1) -or $answer -eq $Agents[$index].Id) { $chosen = $Agents[$index] }
      }
      if ($null -eq $chosen) { Write-Host ('1~' + $Agents.Count + ' 중에서 번호를 고르세요.') }
    }
  }
  if (-not $interactive) {
    Write-Host '- 프로젝트 설명: 입력을 받을 수 없어 정리 단계를 건너뜁니다(담당 창에서 안내합니다).'
  } elseif ($null -eq $chosen) {
    Stop-Launcher '정리할 담당을 고르지 않아 멈춥니다. 창은 열지 않았습니다.' 1
  } else {
    $prompt = Get-StartPrompt $chosen $true
    Write-Host ''
    Write-Host ($chosen.Id + ' 담당과 프로젝트 설명을 정리합니다. 끝나면 CLI를 종료하세요(Claude Code는 /exit, Codex는 /quit). 그다음 담당 창들이 열립니다.')
    Write-Host '${CLAUDE_TRUST_HINT.replaceAll("'","''")}'
    Write-Host ''
    Clear-SessionEnvironment
    # The CLI runs in this console; its raw input mode keeps Ctrl+C a key press for the CLI.
    $cliPath = $CliPaths[$chosen.Cli]
    if ($chosen.Model) { & $cliPath --model $chosen.Model $prompt } else { & $cliPath $prompt }
    Write-Host ''
    if (Test-ContextEmpty) {
      $answer = Read-YesNo '프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]' 'no'
      if ($answer -ne 'yes') { Stop-Launcher '창을 열지 않았습니다. ./workflow 를 다시 실행하면 정리할 담당을 다시 고를 수 있습니다.' 1 }
    } else { Write-Host '- 프로젝트 설명: 정리되었습니다.' }
  }
}

# --- windows -------------------------------------------------------------------------------------
$SystemRoot = $env:SystemRoot
if (-not $SystemRoot) { $SystemRoot = $env:windir }
if (-not $SystemRoot) { $SystemRoot = 'C:\Windows' }
$PowerShellPath = $SystemRoot + '\System32\WindowsPowerShell\v1.0\powershell.exe'
$WorkingDirectory = ConvertTo-WildcardLiteral $Root
# No -ExecutionPolicy: an -EncodedCommand is not a script file, so the user's own policy applies in the window.
$ChildArguments = @('-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', $ChildCommand)
$Prompts = @{}
foreach ($agent in $Agents) { $Prompts[$agent.Id] = Get-StartPrompt $agent $false }
# Claude Code rewrites the window title unless CLAUDE_CODE_DISABLE_TERMINAL_TITLE is set, so its
# windows get it and keep their Workflow title. Codex windows and this console keep the user's value.
$TitleSetting = [string]$env:CLAUDE_CODE_DISABLE_TERMINAL_TITLE
function Set-TitleSetting([bool]$Keep) {
  if ($Keep) { $env:CLAUDE_CODE_DISABLE_TERMINAL_TITLE = '1' }
  elseif ($TitleSetting) { $env:CLAUDE_CODE_DISABLE_TERMINAL_TITLE = $TitleSetting }
  else { Remove-Item -LiteralPath 'Env:CLAUDE_CODE_DISABLE_TERMINAL_TITLE' -ErrorAction SilentlyContinue }
}
$Opened = @()
foreach ($agent in $Agents) {
  Clear-SessionEnvironment
  Set-TitleSetting ($agent.Cli -eq 'claude')
  $env:WORKFLOW_STUDIO_CLI = $CliPaths[$agent.Cli]
  if ($agent.Model) { $env:WORKFLOW_STUDIO_MODEL = $agent.Model }
  $env:WORKFLOW_STUDIO_PROMPT = $Prompts[$agent.Id]
  $env:WORKFLOW_STUDIO_TITLE = 'Workflow ' + $agent.Id + ' - ' + $CliLabels[$agent.Cli]
  $env:WORKFLOW_STUDIO_ROOT = $Root
  try { Start-Process -FilePath $PowerShellPath -WorkingDirectory $WorkingDirectory -ArgumentList $ChildArguments -ErrorAction Stop; $Opened += $agent.Id }
  catch {
    Clear-SessionEnvironment
    Set-TitleSetting $false
    if ($Opened.Count -gt 0) { Write-Host ('담당 창을 열었습니다: ' + ($Opened -join ' ')) }
    Stop-Launcher ($agent.Id + ' 담당 창을 열지 못했습니다: ' + $_.Exception.Message) 1
  }
}
Clear-SessionEnvironment
Set-TitleSetting $false
Write-Host ''
Write-Host ('담당 창을 열었습니다: ' + ($Opened -join ' '))
Write-Host '각 창에서 담당이 자기 문서를 읽고 이해한 역할을 짧게 요약한 뒤 요청을 기다립니다.'
if ($HasMenu) { Write-Host '담당끼리 넘길 내용은 받을 담당의 창에 직접 옮겨 주세요.' }
if (@($Agents | Where-Object { $_.Cli -eq 'claude' }).Count -gt 0) { Write-Host '${CLAUDE_TRUST_HINT.replaceAll("'","''")}' }
Write-Host '모델은 각 CLI 안에서 /model 로 바꿀 수 있습니다. ./workflow 를 다시 실행하면 창이 새로 열립니다.'
exit 0
`;

/** .workflow/start/launch.ps1 (UTF-8 with BOM: 5.1 reads a file without one as ANSI; CRLF). */
export function windowsLauncherPs1(spec){
  const multi=checkSpec(spec);
  return '\uFEFF'+crlf(HEADER+dataBlock(spec,multi)+'\n'+BODY);
}
