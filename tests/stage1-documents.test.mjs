import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveStage1,AGENT_IDS,CONTEXT_MARKER,OS_CHOICES} from '../web/stage1-config.mjs';
import {stage1State} from './stage1-project.mjs';
import {CLI_SETUP,REPOSITORY_URL,SITE_URL,USE_TERMS,readmeDocument,agentsDocument,claudeDocument,agentDocument,projectContextDocument,agentDocuments} from '../web/stage1-documents.mjs';

const resolved=({templates,templateId,...options}={})=>resolveStage1({...stage1State({name:'내 프로젝트',roles:AGENT_IDS.map((id,index)=>id+' 역할 '+'|'.repeat(index)),documents:AGENT_IDS.map(id=>`## ${id} 지침\n\n원문 그대로 *유지* \`code\`\n`),...options}),...(templateId&&{mode:'template',templateId})},{templates});
const all=config=>[readmeDocument(config),agentsDocument(config),projectContextDocument(config),...config.agents.map(agent=>agentDocument(agent))];
// Stage-1 documents describe no Node.js runner, stage-2 command or feature.
const FORBIDDEN=[/node/i,/workflow\.mjs/,/\bnpm\b/,/\brun\b/,/resume/i,/--detach/,/native/i,/자동 인계/,/웹 기록/,/작업 현황/,/대시보드/,/\bdoctor\b/,/--model-a/];

test('README per OS: one ./workflow command, the pre-checks, manual exchange, /model, re-download and troubleshooting',()=>{
  const mac=readmeDocument(resolved()),windows=readmeDocument(resolved({os:'windows'})),linux=readmeDocument(resolved({os:'linux'}));
  for(const readme of [mac,windows,linux]){
    assert.match(readme,/^# 내 프로젝트 — 작업 폴더 안내/);
    assert.match(readme,/\n   \.\/workflow\n/);
    assert.match(readme,/\*\*OS:\*\*/);assert.match(readme,/\*\*CLI:\*\*.*없으면 무엇이 없는지 알려 주고 창을 열지 않습니다/);
    assert.match(readme,/`Git 저장소로 만들까요\? \(git init\) \[Y\/n\]`/);assert.match(readme,/거절하면 다음부터 묻지 않습니다/);assert.match(readme,/Git이 없으면 한 줄 안내만 하고 계속합니다/);
    assert.match(readme,/`누구와 정리할까요\?`/);assert.match(readme,/Enter만 누르면 A/);assert.ok(readme.includes('`프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`'),'the prompt both launchers print');
    assert.match(readme,/Claude Code는 `\/exit`, Codex는 `\/quit`/);
    assert.ok(readme.includes('Claude Code의 폴더 신뢰 화면은 기본 선택이 `No, exit`이라 Enter만 누르면 종료됩니다. 화살표로 `Yes, I trust this folder`를 고른 뒤 Enter를 누르세요.'));
    assert.match(readme,/그 창의 CLI 안에서 `\/model`/);
    assert.match(readme,/웹에서 다시 설정해 ZIP을 새로 받으세요/);
    assert.match(readme,/## 담당끼리 주고받기\n\n담당끼리는 직접 연결되어 있지 않습니다\. .*받을 담당의 창에 붙여 넣으세요/);
    assert.match(readme,/각 담당에게는 그 담당의 창에서 직접 요청하세요/);
    assert.match(readme,/CLI를 찾지 못한다고 할 때/);
    assert.match(readme,/\| A \| A 역할 \| Claude Code \| CLI 기본값 \|/);assert.match(readme,/\| B \| B 역할 \\\| \| Codex \| CLI 기본값 \|/,'| in a role name is escaped in tables');
    assert.match(readme,/담당은 `AGENTS\.md`\(작업 방식\), `\.workflow\/PROJECT_CONTEXT\.md`\(프로젝트 설명\), 자기 역할 문서\(`\.workflow\/agents\/<ID>\.md`\)를 따릅니다/);
    assert.match(readme,/\*\*문서를 고쳤을 때:\*\* .*수정 시각을 보고 알아서 다시 읽습니다\. `AGENTS\.md`를 고쳤다면 `\.\/workflow`를 다시 실행해 창을 새로 여세요/);
    assert.match(readme,/`\/clear`·`\/new`로 새 대화를 시작해도 담당이 자기 ID를 기억하고 문서를 다시 읽습니다\. 이 폴더에서 CLI를 직접 켜면 담당이 어느 담당인지 먼저 묻습니다/);
    for(const file of ['AGENTS.md','CLAUDE.md','.workflow/PROJECT_CONTEXT.md','.workflow/agents/<ID>.md','.workflow/start/menu.txt','.workflow/runtime/','README-workflow.md'])assert.ok(readme.includes('- `'+file+'` — '),file);
    assert.doesNotMatch(readme,/START-|WORKFLOW\.md|CONTEXT-SETUP|project\.json/);
    for(const pattern of FORBIDDEN)assert.doesNotMatch(readme,pattern);
  }
  assert.match(mac,/\(macOS\)/);assert.match(mac,/Terminal 앱/);assert.match(mac,/`sh workflow`/);assert.match(mac,/`chmod \+x workflow`/);assert.match(mac,/permission denied/);
  assert.match(mac,/\*\*Terminal·Ghostty가 폴더 접근 권한을 물을 때:\*\* 문서·데스크탑·다운로드 폴더 아래에서 실행하면 macOS가 그 앱\(Terminal 또는 Ghostty\)이 그 폴더의 파일에 접근해도 되는지/);
  // The windows open in the app ./workflow runs in: Ghostty, otherwise Terminal (owner decision 2026-10-25).
  // Ghostty inside tmux reports tmux, and Ghostty 1.3.1 cannot run a file under a non-ASCII path: both get Terminal.
  const ascii=readmeDocument(resolved({name:'my-app'}));
  assert.match(ascii,/Terminal 앱이나 Ghostty를 열고 이 폴더로 이동합니다\. .*담당 창은 `\.\/workflow`를 실행한 앱에서 열립니다\(Ghostty면 Ghostty, 그 밖의 앱은 Terminal\)\. 다만 Ghostty 안의 tmux에서 실행했거나 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Terminal에서 열립니다\(Ghostty가 그런 경로의 파일을 실행하지 못합니다\)\./);
  assert.equal(ascii.split('새 Terminal 창(Ghostty에서 실행하면 Ghostty 창이나 탭)').length-1,2,'the intro and step 4');
  // Ghostty asks before it runs each window's file: said in step 4, and what to do after Cancel in the troubleshooting list.
  assert.match(ascii,/\n4\. 담당 수만큼 새 Terminal 창\(Ghostty에서 실행하면 Ghostty 창이나 탭\)이 한 번에 열리고, 각 창에서 설정한 CLI가 웹에서 고른 모델로 시작합니다\. Ghostty에서 열 때는 Ghostty가 창마다 실행해도 되는지\(`Allow Ghostty to execute "…"\?`\) 물으니 Allow를 누르세요\. 각 담당은/);
  assert.match(ascii,/\*\*Ghostty가 실행해도 되는지 물을 때:\*\* Ghostty에서 실행하면 Ghostty가 담당 창을 열 때마다 `Allow Ghostty to execute "…"\?`를 묻습니다\. Allow를 누르세요\. Cancel을 누르면 그 담당의 창은 열리지 않습니다\. 그때는 새 터미널 창에서 이 폴더로 이동해 그 담당의 `\.workflow\/runtime\/start\/<ID>\.command`를 실행하세요\. 열린 담당 창을 모두 닫고 `\.\/workflow`를 다시 실행해도 됩니다\(다시 실행하면 모든 담당 창이 새로 열립니다\)\./);
  // A folder name with Korean (the default here) always opens Terminal, so no Ghostty window, tab or Allow is promised.
  assert.match(mac,/Terminal 앱이나 Ghostty를 열고 이 폴더로 이동합니다\. .*누르면 됩니다\. 담당 창은 Terminal에서 열립니다\. 이 폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal에서 엽니다\(Ghostty가 그런 경로의 파일을 실행하지 못합니다\)\.\n/);
  assert.match(mac,/\n4\. 담당 수만큼 새 Terminal 창이 한 번에 열리고, 각 창에서 설정한 CLI가 웹에서 고른 모델로 시작합니다\. 각 담당은/);
  assert.match(mac,/담당마다 새 Terminal 창이 열리고/);
  assert.doesNotMatch(mac,/Ghostty 창|Allow|Ghostty가 실행해도/);
  assert.match(mac,/\*\*Terminal·Ghostty가 폴더 접근 권한을 물을 때:\*\*/,'./workflow itself may still run in Ghostty');
  // A window CLI that ends with status 0 ends the window, also for an empty-input Ctrl+C (Codex: one press) or
  // Codex's trust-screen Quit; the agent's .command reopens it from a new terminal window as a new conversation.
  // Terminal keeps the ended window unless its profile setting (named as in its Korean UI) closes it.
  const closed='- **담당 창이 닫히거나 끝났을 때:** 담당 창은 CLI가 정상 종료하면 함께 끝납니다. Terminal은 설정에 따라 창이 닫히거나 `[프로세스 완료됨]`으로 남습니다(닫히게 하려면 Terminal 설정 → 프로필에서 `기본`으로 표시된 프로필을 고르고, 셸 탭의 `셸 종료 시:`에서 `셸이 완전히 종료된 경우에 닫기`를 고르세요. 영어 화면은 Profiles → Shell → When the shell exits → Close if the shell exited cleanly)';
  const closedRest=' CLI를 끝내는 명령(Claude Code는 `/exit`, Codex는 `/quit`) 말고도 입력이 비어 있을 때 Ctrl+C를 누르면(Claude Code는 두 번, Codex는 한 번) 정상 종료하고, Codex 폴더 신뢰 화면에서 `Quit`을 골라도 같습니다. 끝난 담당만 다시 열려면 새 터미널 창에서 이 폴더로 이동해 그 담당의 `.workflow/runtime/start/<ID>.command`를 실행하세요(새 대화로 시작합니다). 열린 담당 창을 모두 닫고 `./workflow`를 다시 실행해도 됩니다(다시 실행하면 모든 담당 창이 새로 열립니다).\n';
  // A window CLI that ends with an error leaves a shell and the notice; its .command starts the agent again,
  // as a child of that shell, so the restarted CLI comes back to it and a second error adds a shell.
  const restart='- **담당 창에 `CLI가 끝났습니다(종료 코드 N)`가 뜰 때:** 이 안내는 CLI가 오류로 끝났을 때 뜹니다(예: Claude Code 폴더 신뢰 화면에서 Enter만 눌러 `No, exit`). 창은 이 폴더의 셸로 남습니다. 그 셸에서 안내대로 그 담당의 `.workflow/runtime/start/<ID>.command`를 실행하면 그 담당이 처음처럼 다시 시작합니다(`claude`나 `codex`만 입력하면 담당 ID·웹에서 고른 모델·첫 지시 없이 시작합니다). 창을 끝내려면 `exit`를 입력하세요. 다시 시작한 CLI는 정상 종료해도 창을 끝내지 않고 이 셸로 돌아오며, 또 오류로 끝나면 셸이 하나 더 생겨 `exit`를 한 번 더 입력해야 창이 끝납니다.\n';
  assert.ok(mac.includes(closed+'.'+closedRest+restart),'Terminal only for a Korean folder name');
  assert.ok(ascii.includes(closed+'. Ghostty는 키를 한 번 더 누르면 닫힙니다.'+closedRest+restart));
  for(const clis of [['claude'],['codex','codex']])assert.ok(readmeDocument(resolved({count:clis.length,clis})).includes(closedRest+restart),String(clis));
  assert.doesNotMatch(windows,/CLI가 끝났습니다|runtime\/start|담당 창이 닫히거나|Ctrl\+C/,'Windows windows stay PowerShell');
  // Codex started with a first prompt only prints an update notice (no Update now/Skip screen); both READMEs say so once
  // when any agent runs Codex; the noted command runs after the agent windows end (Windows: PowerShell for the standalone
  // installer's powershell command, which cmd's quoting breaks; cmd otherwise, as PowerShell may block npm's .ps1 shim).
  const update=where=>'- **Codex 담당 창 위에 `Update available!`이 뜰 때:** 새 판이 나왔다는 알림일 뿐이고, 담당은 그대로 첫 지시를 받아 일합니다(담당 창에서는 업데이트를 고르는 화면이 뜨지 않습니다). 업데이트하려면 알림에 나온 명령을 적어 두었다가, 담당 작업을 마치고 담당 창을 모두 끝낸 뒤 '+where+'\n';
  for(const [os,where] of [['macos','새 터미널 창에서 실행하세요.'],['linux','새 터미널 창에서 실행하세요.'],['windows','실행하세요. 명령이 `powershell`로 시작하면 PowerShell에서, 그 밖에는 cmd(명령 프롬프트)에서 실행합니다.']])for(const clis of [['claude','codex'],['codex'],['codex','codex','codex','codex']])assert.equal(readmeDocument(resolved({os,count:clis.length,clis})).split(update(where)).length-1,1,`${os} ${clis}`);
  assert.ok(ascii.includes(update('새 터미널 창에서 실행하세요.')));
  for(const os of OS_CHOICES)assert.doesNotMatch(readmeDocument(resolved({os,clis:['claude','claude']})),/Update available/,os);
  assert.doesNotMatch(mac+windows+linux,/Update now|Skip/,'no update screen in agent windows');
  assert.match(readmeDocument(resolved({name:'앱 1'})),/Terminal에서 엽니다/,'any non-ASCII letter');
  assert.match(readmeDocument(resolved({name:'café'})),/Terminal에서 엽니다/);
  for(const name of ['my app','App_1 (copy)','a~b'])assert.match(readmeDocument(resolved({name})),/Ghostty에서 실행하면 Ghostty 창이나 탭/,name);
  assert.match(mac,/로그인한 뒤 새 터미널 창에서 다시 `\.\/workflow`를 실행하세요/);
  assert.doesNotMatch(mac,/Terminal 창으로|Terminal 창에서/);
  assert.match(mac,/셸 별칭\(alias\)으로만 등록된 경우입니다\. 실행기는 별칭을 보지 않고 PATH에서만 찾으므로\(Claude Code는 `~\/\.local\/bin\/claude`, `~\/\.claude\/local\/claude`도 봅니다\)/);
  assert.doesNotMatch(mac,/안쪽 `내 프로젝트` 폴더|PowerShell|탐색기/);
  assert.match(windows,/\(Windows\)/);assert.match(windows,/cmd\(명령 프롬프트\)에서는 `workflow`/);
  // Launcher-started Codex runs embedded (its -c override), so no README note about Codex's shared server (docs/STAGE1_DESIGN.md 4).
  for(const os of OS_CHOICES)for(const clis of [['claude','codex'],['codex','codex','codex','codex'],['codex']])assert.doesNotMatch(readmeDocument(resolved({os,count:clis.length,clis})),/app-server|백그라운드 서버|공용 서버/,`${os} ${clis}`);
  assert.match(windows,/cmd\(명령 프롬프트\)에서 `claude --version` 또는 `codex --version`으로 설치를 확인할 수 있습니다\(PowerShell에서는/);
  assert.match(windows,/PowerShell에서 `\.\/workflow`가 실행되지 않을 때:\*\* `\.\\workflow\.cmd`를 실행하세요/);
  assert.match(windows,/폴더 경로에 `%`가 들어 있으면 PowerShell에서는 둘 다 실행되지 않을 수 있으니 cmd\(명령 프롬프트\)에서 `workflow`를 실행하세요/);
  assert.match(windows,/탐색기의 "압축 풀기"는 `내 프로젝트\\내 프로젝트`처럼 바깥 폴더를 하나 더 만들 수 있습니다\. 그때는 `README-workflow` 파일이 보이는 안쪽 `내 프로젝트` 폴더에서 실행하세요/,'Explorer hides .cmd');
  assert.ok(windows.includes('\n1. 이 폴더에서 PowerShell을 엽니다. 탐색기에서 이 폴더를 열고 빈 곳을 오른쪽 클릭해 "터미널에서 열기"를 고르거나, 주소 표시줄에 `powershell`을 입력하고 Enter를 누르면 됩니다.\n'));
  assert.doesNotMatch(windows,/chmod|Terminal 앱|xcode-select|Ghostty/);
  assert.equal(windows.split('새 창(Windows 기본 터미널)').length-1,2,'Windows: the system default terminal');
  // Linux: the windows open one after another in the terminal ./workflow runs in, whatever the folder name; a window that
  // does not open has a command to paste. A window script ends in .sh; how an ended window looks is up to the terminal.
  assert.match(linux,/\(Linux\)/);
  assert.match(linux,/\n1\. 이 폴더에서 터미널을 엽니다\. 파일 관리자에서 이 폴더를 오른쪽 클릭해 "터미널에서 열기"\(파일 관리자마다 이름이 조금 다르고, 없으면 폴더를 열고 빈 곳을 오른쪽 클릭\)를 고르거나, 터미널을 열고 `cd `\(끝에 공백 하나\)를 입력한 뒤 이 폴더를 그 창으로 끌어다 놓고 Enter를 누르면 됩니다\. 담당 창은 `\.\/workflow`를 실행한 터미널 앱에서 열립니다\. 실행기가 모르는 앱이면\(편집기 안의 터미널, tmux 등\) 시스템의 기본 터미널에서 엽니다\.\n/);
  assert.match(linux,/\n4\. 담당 수만큼 새 터미널 창이 차례로 열리고, 각 창에서 설정한 CLI가 웹에서 고른 모델로 시작합니다\. 각 담당은/);
  assert.match(linux,/`permission denied`가 나올 때:\*\* .*`sh workflow`로 실행하거나, `chmod \+x workflow`/);
  assert.ok(linux.includes("- **담당 창이 열리지 않을 때:** 실행기는 담당마다 창이 실제로 열렸는지 확인하고, 확인하지 못한 담당은 그 담당을 시작하는 명령(`sh '…/.workflow/runtime/start/<ID>.sh'`)을 보여 줍니다. 담당마다 새 터미널 창이나 탭을 열고 그 명령을 붙여 넣으세요. 터미널 앱을 찾지 못했을 때와 화면이 없는 곳(SSH, 데스크톱 없는 서버, WSL 등)에서 실행했을 때도 같습니다.\n"));
  assert.ok(linux.includes('- **담당 창이 닫히거나 끝났을 때:** 담당 창은 CLI가 정상 종료하면 함께 끝납니다(터미널 앱에 따라 창이 닫히거나 끝난 채로 남습니다).'+(closedRest+restart).replaceAll('<ID>.command','<ID>.sh')));
  assert.match(linux,/Git이 없으면 배포판의 패키지 관리자로 설치하세요\(예: Ubuntu는 `sudo apt install git`\)\./);
  assert.match(linux,/- `workflow\.cmd` — Windows에서 실행하면 이 ZIP이 Linux용이라고 안내합니다/);assert.match(mac,/- `workflow\.cmd` — Windows에서 실행하면 이 ZIP이 macOS용이라고 안내합니다/);
  assert.doesNotMatch(linux,/\.command|Ghostty|Terminal|macOS|xcode-select|PowerShell|탐색기|Finder|한 번에 열리고/);
  assert.doesNotMatch(mac+windows,/차례로 열리고|담당 창이 열리지 않을 때/);
  assert.equal(readmeDocument(resolved({os:'linux',name:'my-app'})).replaceAll('my-app','내 프로젝트'),linux,'the folder name changes no other text');
  // One agent: no setup question and no exchange section.
  const solo=readmeDocument(resolved({count:1}));
  assert.doesNotMatch(solo,/누구와 정리할까요|담당끼리 주고받기/);assert.match(solo,/A 담당이 먼저 프로젝트에 대해 질문하고 설명을 정리합니다/);
  assert.match(solo,/설정한 CLI\(Claude Code\)/);
  assert.doesNotMatch(solo,/menu\.txt|어느 담당인지 먼저 묻습니다/);assert.match(solo,/이 폴더에서 CLI를 직접 켜도 담당은 A로 일합니다\./);
  // CLAUDE.md is listed only when a Claude Code agent exists.
  assert.doesNotMatch(readmeDocument(resolved({clis:['codex','codex']})),/^- `CLAUDE\.md` — /m);assert.match(solo,/^- `CLAUDE\.md` — /m);
  // The CLI's own trust, login and approval questions come before it reads anything.
  const asks=(where,rest)=>' 처음 여는 폴더라면 CLI가 먼저 폴더를 신뢰할지, 로그인할지, 명령을 실행해도 되는지 물을 수 있습니다. 그 창'+where+'에서 답하면 담당이 문서를 읽기 시작합니다.'+rest+'\n';
  const trust=' Claude Code의 폴더 신뢰 화면은 기본 선택이 `No, exit`이라 Enter만 누르면 종료됩니다. 화살표로 `Yes, I trust this folder`를 고른 뒤 Enter를 누르세요.';
  // Codex on Windows also asks about its sandbox, in English and with an administrator prompt behind the first choice.
  const sandbox=' Codex는 처음 한 번 샌드박스(명령이 닿는 범위를 막는 장치)를 어떻게 둘지도 물을 수 있습니다. 첫 번째를 고르면 Windows가 관리자 권한을 묻고, `Use non-admin sandbox`는 관리자 권한 없이 되지만 보호가 더 약합니다.';
  for(const os of OS_CHOICES)for(const clis of [['claude'],['codex'],['claude','codex'],['codex','codex']]){
    const text=asks(clis.length>1?'(정리 단계에서는 지금 터미널)':'',(clis.includes('claude')?trust:'')+(os==='windows'&&clis.includes('codex')?sandbox:''));
    assert.ok(readmeDocument(resolved({os,count:clis.length,clis})).includes(text),`${os} ${clis}`);
  }
  // workflow.cmd stops on [ ] in the path; README says why and what to do.
  assert.match(windows,/\*\*폴더 경로에 `\[` 또는 `\]`가 있다고 멈출 때:\*\* Windows PowerShell 5\.1은 실행기 경로의 `\[ \]`를 와일드카드로 읽어 .*바깥 폴더까지 포함한 경로에 `\[ \]`가 없는 곳으로 이 폴더를 옮긴 뒤 다시 실행하세요\./);
  assert.doesNotMatch(mac,/와일드카드/);
  // workflow.cmd stops on a UNC path (a network share, a redirected Documents folder, WSL); README says what to do.
  assert.ok(windows.includes('- **폴더 경로가 `\\\\`로 시작한다고 멈출 때:** 네트워크 공유(`\\\\서버\\공유\\…`, 회사에서 문서 폴더를 공유로 옮겨 둔 경우 포함)나 WSL 폴더(`\\\\wsl.localhost\\…`)는 cmd가 현재 폴더로 쓸 수 없어 실행할 수 없습니다. `C:\\work`처럼 드라이브 문자로 시작하는 폴더로 이 폴더를 옮기거나, 그 공유를 네트워크 드라이브(예: `Z:`)로 연결한 뒤 그 드라이브의 폴더에서 다시 실행하세요.'));
  assert.doesNotMatch(mac,/wsl\.localhost|네트워크 드라이브/);
  // A folder name with a backtick is not put in a code span (the page refuses such names, 3.3; the
  // helper still guards a configuration built another way).
  const config=resolved({os:'windows'});
  assert.match(readmeDocument({...config,folderName:'a`b',project:{...config.project,name:'a`b'}}),/는 a`b\\a`b처럼/);
});

test('README for people new to it: what to prepare, how to merge a new ZIP without losing work, the usual stops, and who made it on what terms',()=>{
  const section=(readme,title)=>readme.slice(readme.indexOf('\n## '+title+'\n')+1).split('\n## ')[0];
  const templates=[{id:'pair',name:'짝 작업',description:'설명',agents:[{id:'A',roleName:'구현',roleDocument:'# A'},{id:'B',roleName:'검토',roleDocument:'# B'}],commonInstructions:''}];
  const setup={claude:`- **Claude Code:** 터미널에서 쓰는 \`claude\`를 설치하고 로그인해 두세요(데스크톱 앱이 아닙니다). ${CLI_SETUP.claude.account} 설치 안내: <${CLI_SETUP.claude.guide}>\n`,
    codex:`- **Codex:** 터미널에서 쓰는 \`codex\`를 설치하고 로그인해 두세요(데스크톱 앱이 아닙니다). ${CLI_SETUP.codex.account} 설치 안내: <${CLI_SETUP.codex.guide}>\n`};
  const git={macos:'`xcode-select --install`',linux:'`sudo apt install git`',windows:'Git for Windows(<https://git-scm.com/install/windows>)를 설치하고 PowerShell 창을 새로 여세요.'};
  for(const os of OS_CHOICES){
    // Only the CLIs of this ZIP; Git is needed by templates only.
    for(const clis of [['claude'],['codex','codex'],['claude','codex']])assert.equal(section(readmeDocument(resolved({os,count:clis.length,clis})),'미리 준비할 것'),'## 미리 준비할 것\n\n'+[...new Set(clis)].map(cli=>setup[cli]).join(''),`${os} ${clis}`);
    const own=readmeDocument(resolved({os})),template=readmeDocument(resolved({os,templates,templateId:'pair'}));
    assert.ok(section(template,'미리 준비할 것').includes('\n- **Git:** 이 작업 방식(템플릿)은 Git 저장소에서 일합니다. Git이 없으면 ')&&section(template,'미리 준비할 것').includes(git[os]),os);
    // A new Git on Windows or Linux refuses the first commit without them, and a template begins with one.
    assert.ok(section(template,'미리 준비할 것').endsWith(' Git을 처음 쓰면 커밋에 적힐 이름과 메일도 한 번 정해 두세요: `git config --global user.name "이름"`, `git config --global user.email "메일 주소"`.\n'));
    assert.ok(section(template,'Git').includes(`설치했으면 이 폴더에서 ${os==='windows'?'PowerShell을 새로 열고 ':''}\`git init\`을 실행하세요.`));
    assert.match(template,/`를 묻습니다\. 이 작업 방식에는 Git 저장소가 필요하니 Enter를 누르세요\. 거절하면/);assert.match(own,/`를 묻습니다\. 거절하면/);
    assert.match(section(own,'Git'),/Git 저장소로 만들지 않아도 담당들은 일할 수 있습니다/);assert.ok(section(own,'Git').includes(git[os]));
    assert.doesNotMatch(template,/만들지 않아도/,'not true for a template');
    assert.match(template,/직접 요청하세요\. 새 일은 A 담당에게 먼저 맡깁니다\./);assert.doesNotMatch(own,/A 담당에게 먼저/);
    // A new ZIP brings an empty PROJECT_CONTEXT.md, none of the project's code, and replaces the documents people edit: said
    // before they are gone. Windows: the copy comes before unpacking, and the folder to move from is the inner one.
    const merge=section(own,'설정 바꾸기');
    const steps=os==='windows'?'\n1. 열린 담당 창을 모두 닫고, 이 폴더의 `.workflow`에 있는 `PROJECT_CONTEXT.md`를 다른 곳에 복사해 둡니다(웹에서 적은 설명도, 정리하거나 더한 것도 아직 없으면 건너뜁니다). `AGENTS.md`·`CLAUDE.md`와 역할 문서도 새 ZIP의 것으로 바뀌니, 직접 고친 것이 있으면 함께 복사해 둡니다.\n2. 새 ZIP을 **다른 곳에** 풀고, `README-workflow` 파일이 보이는 안쪽 폴더를 엽니다. 그 안의 것을 모두 골라 이 폴더로 옮기며 같은 이름의 파일을 덮어쓰고, 복사해 둔 `PROJECT_CONTEXT.md`를 `.workflow`에 되돌려 놓습니다.\n'
      :'\n1. 열린 담당 창을 모두 닫고 새 ZIP을 **다른 곳에** 풉니다. `AGENTS.md`·`CLAUDE.md`와 역할 문서는 새 ZIP의 것으로 바뀌니, 직접 고친 것이 있으면 먼저 다른 곳에 복사해 둡니다.\n2. 이 폴더의 터미널에서 차례로 실행합니다. `<새 폴더>` 자리에 새 폴더를 끌어다 놓으면 경로가 적힙니다. 이 폴더의 `PROJECT_CONTEXT.md`에 웹에서 적은 설명도, 정리하거나 더한 것도 아직 없으면 가운데 줄만 실행합니다.\n\n   ```sh\n   cp .workflow/PROJECT_CONTEXT.md context.bak\n   '+(os==='macos'?'ditto':'cp -rT')+' <새 폴더> .\n   mv context.bak .workflow/PROJECT_CONTEXT.md\n   ```\n';
    assert.ok(merge.includes(steps),os);
    assert.ok(merge.endsWith('\n3. 복사해 둔 문서가 있으면 직접 고쳤던 내용을 새 문서에 옮겨 적고, `./workflow`를 다시 실행합니다.\n'));
    // A ZIP without Claude Code has no CLAUDE.md, but the next one can bring it over one the user wrote.
    const codex=readmeDocument(resolved({os,count:1,clis:['codex']})),brings='`AGENTS.md`와 역할 문서(새 ZIP에 Claude Code 담당이 있으면 `CLAUDE.md`도)'+(os==='windows'?'도':'는')+' 새 ZIP의 것으로 바뀌니,';
    assert.ok(section(codex,'설정 바꾸기').includes(brings),os);assert.doesNotMatch(codex.replace(brings,''),/CLAUDE\.md/);
    assert.equal(/`대치`를 누르지 마세요\. 이 폴더가 코드까지 통째로 지워집니다\./.test(merge),os==='macos','Finder replaces a folder; the other file managers merge');
    const about=section(own,'만든 곳과 사용 조건');
    for(const text of ['Coding Agent Kickstart <'+SITE_URL+'>',REPOSITORY_URL,USE_TERMS,'개인이 만든 비공식 도구이며 Anthropic·OpenAI와 관계없습니다'])assert.ok(about.includes(text),text);
    assert.match(about,/\n- \*\*확인한 환경:\*\* .*\(20\d\d-\d\d-\d\d\)/);
    assert.match(own,/CLI가 승인을 여러 번 물을 수 있으니/);
  }
  const [mac,windows,linux]=['macos','windows','linux'].map(os=>readmeDocument(resolved({os})));
  assert.match(mac,/만든 회사의 서비스로 보냅니다\(Claude Code는 Anthropic, Codex는 OpenAI\)/);assert.match(readmeDocument(resolved({count:1})),/보냅니다\(Claude Code는 Anthropic\)/);
  assert.match(mac,/\*\*Terminal이 붙여넣기를 막을 때:\*\* .*`붙여넣기가 차단됨`.*`\.\/workflow`를 직접 입력하세요\./);assert.doesNotMatch(windows+linux,/붙여넣기를 막을 때/);
  assert.ok(windows.includes('\n- **`workflow.cmd`(탐색기에는 `workflow`로 보일 수 있음)를 두 번 눌러 열었을 때:** 끝나거나 멈추면 그 창이 바로 닫혀 안내를 읽을 수 없습니다. 위 "시작하기"처럼 PowerShell에서 `./workflow`를 실행하세요.\n'));
  assert.ok(windows.includes('\n- **담당 창에 `PS C:\\…>`만 남았을 때:** 그 창의 CLI가 끝난 것입니다(예: Claude Code 폴더 신뢰 화면에서 Enter만 눌러 `No, exit`). 열린 담당 창을 모두 닫고 `./workflow`를 다시 실행하세요. 그 창에서 `claude`나 `codex`만 입력하면 담당 ID·웹에서 고른 모델·첫 지시 없이 시작합니다.\n'));
  assert.ok(windows.includes('\n- **압축 파일 안에서 바로 실행했을 때:** ZIP을 연 상태로는 실행되지 않습니다. 먼저 "압축 풀기"로 푼 뒤 그 폴더에서 실행하세요.\n'));
  assert.match(windows,/ZIP을 새로 받으세요\(WSL 안에서 쓰려면 Linux\)\./);
});

test('AGENTS.md: the shared table, who the agent is, what to read and when to read again, startup, empty context, common instructions and the exchange rule',()=>{
  const custom=resolved({count:3,models:['opus','','gpt-5[x]'],common:'공통 규칙 원문\n- 항목'}),text=agentsDocument(custom);
  assert.match(text,/^# 작업 방식 — 내 프로젝트\n\n이 폴더에서 일하는 모든 담당이 따르는 작업 방식입니다\. Claude Code와 Codex는 시작할 때마다 이 문서를 자동으로 읽습니다\./);
  // No model column: the agents do not need it (README keeps it).
  assert.match(text,/\| ID \| 역할 \| CLI \|\n\| --- \| --- \| --- \|\n\| A \| A 역할 \| Claude Code \|\n\| B \| B 역할 \\\| \| Codex \|\n\| C \| C 역할 \\\|\\\| \| Claude Code \|\n/);
  assert.doesNotMatch(text,/opus|gpt-5|CLI 기본값/);
  assert.match(text,/담당 3명\(A·B·C\)이 각자 다른 창에서 일합니다/);
  assert.match(text,/- 창을 열 때 받은 첫 지시와 시스템 지침에 담당 ID가 있습니다\. 그 ID로 일하세요\.\n- ID를 모르면\(이 폴더에서 CLI를 직접 켰을 때 등\) 사용자에게 어느 담당인지 묻고, 답을 받기 전에는 다른 일을 하지 마세요\./);
  assert.match(text,/내 역할은 `\.workflow\/agents\/<내 ID>\.md`에 있습니다\. 다른 담당의 역할 문서는 따르지 마세요/);
  for(const file of agentDocuments('<내 ID>'))assert.ok(text.includes('| `.workflow/'+file+'` |'),file);
  assert.match(text,/이 대화에서 두 문서를 아직 읽지 않았으면, 다른 일을 하기 전에 먼저 읽으세요\. Claude Code는 셸 명령이 아니라 Read 도구로 읽습니다\./);
  assert.ok(text.includes("  stat -f '%m %N' .workflow/PROJECT_CONTEXT.md .workflow/agents/<내 ID>.md\n"),'macOS modification-time check');
  assert.ok(text.includes('이 명령이 실패하면(다른 `stat`이 먼저 잡힌 경우) `/usr/bin/stat`으로 다시 실행하세요.'),'a GNU stat first on PATH has a way out');
  assert.match(text,/새 작업을 받을 때마다 수정 시각만 다시 확인하고, 바뀐 문서만 다시 읽으세요\. 마지막으로 읽은 수정 시각을 모르면\(대화가 요약됐을 때 등\) 다시 읽으세요\./);
  assert.match(text,/2\. 읽기만 합니다\. 구현, 파일 수정, 테스트 실행, 브랜치 만들기는 사용자가 요청할 때 시작합니다\. 역할 문서에 작업 절차가 있어도 같습니다\. 아래 "프로젝트 설명이 비어 있을 때"의 정리만 예외입니다\.\n3\. 이해한 역할을 3줄 이내로 요약하고 사용자의 요청을 기다립니다\. 다음 할 일을 스스로 정해 시작하지 마세요\./);
  assert.ok(text.includes('`'+CONTEXT_MARKER+'` 표식이 있으면(어느 줄에 있든) 아직 비어 있는 것입니다.'),'the launchers find the marker anywhere');
  assert.match(text,/- 첫 지시가 정리를 맡긴 경우에만 그 파일의 "정리 방법"대로 정리합니다\.\n- 그 밖에는 사용자에게 프로젝트 설명이 비어 있다고 알리세요\. 열린 담당 창들을 닫고 터미널에서 `\.\/workflow`를 다시 실행하면 정리할 담당을 고를 수 있다고 안내한 뒤 기다리세요\./);
  assert.match(text,/## 공통 지침\n\n공통 규칙 원문\n- 항목\n/);
  assert.match(text,/## 담당끼리 주고받기\n\n담당끼리는 직접 연결되어 있지 않습니다\. .*받을 담당의 창에 옮겨 달라고 부탁하세요\. 다른 담당의 CLI\(claude, codex\)를 직접 실행하거나 다른 담당의 일을 대신하지 마세요\./);
  assert.match(text,/## 언어\n\n사용자에게는 이 문서와 같은 언어\(한국어\)로 답하세요\.\n$/);
  assert.doesNotMatch(text,/runtime\/context|Get-Item|apply_patch/,'nothing for Windows on macOS');
  for(const pattern of FORBIDDEN)assert.doesNotMatch(text,pattern);
  // Without common instructions the section says so; Codex-only agents get no Read tool line.
  const codexOnly=agentsDocument(resolved({clis:['codex','codex']}));
  assert.match(codexOnly,/## 공통 지침\n\n따로 정한 공통 지침은 없습니다\.\n/);assert.doesNotMatch(codexOnly,/Read 도구/);
  // One agent: it is A, sets up an empty description itself, and splits no work over other CLIs.
  const solo=agentsDocument(resolved({count:1}));
  assert.match(solo,/담당은 A 한 명입니다\./);assert.match(solo,/- 이 폴더의 담당은 A 한 명입니다\. 당신은 A 담당입니다\./);assert.doesNotMatch(solo,/ID를 모르면|담당끼리 주고받기|정리할 담당을 고를 수/);
  assert.match(solo,/- 시작할 때 먼저 그 파일의 "정리 방법"대로 사용자와 정리한 뒤, 역할을 요약하고 기다립니다\./);
  assert.match(solo,/## 다른 CLI\n\n다른 CLI\(claude, codex\)를 직접 실행해 일을 나누지 마세요\./);
  // Windows: the PowerShell and Git Bash checks, and the snapshot rules only when a Codex agent exists.
  const windows=agentsDocument(resolved({os:'windows',clis:['claude','codex']}));
  assert.ok(windows.includes('  Get-Item -LiteralPath .workflow/PROJECT_CONTEXT.md, .workflow/agents/<내 ID>.md | Select-Object Name, LastWriteTimeUtc\n'));
  assert.ok(windows.includes("Bash(Git Bash)에서는 `stat -c '%Y %n' .workflow/PROJECT_CONTEXT.md .workflow/agents/<내 ID>.md`입니다."));
  assert.doesNotMatch(windows,/stat -f/);
  assert.match(windows,/Windows의 Codex 담당은 두 문서를 셸 명령으로 직접 읽지 마세요\(Windows PowerShell 5\.1의 출력에서는 UTF-8로 읽어도 한국어가 깨질 수 있습니다\)\. 두 문서는 `\.workflow\/runtime\/context\/<내 ID>\.json`\(정리 세션은 `setup-<내 ID>\.json`\)에 ASCII로 이스케이프한 JSON 사본으로 들어 있습니다\./);
  // The guards of its first prompt, and the copy is rebuilt only when the documents changed.
  assert.match(windows,/문서마다 `lines`에 원래 문서의 줄이 차례로 한 줄씩 들어 있습니다\(500자가 넘는 줄은 나뉘어 다음 항목으로 이어집니다\)\. 읽기 전용 명령으로 읽고, 이스케이프된 글을 그대로 그 문서들로 읽으세요\. 출력이 길어 중간이 잘리면 남은 부분을 줄 범위로 나눠 읽으세요\(예: `Get-Content <파일> \| Select-Object -Skip 30 -First 30`\)\. 다른 명령\(ConvertFrom-Json 등\)으로 바꾸지 마세요/);
  assert.match(windows,/읽기용 도우미 스크립트·임시 파일·문서를 바꾼 사본을 만들지 말고, 셸·시스템 인코딩 설정도 바꾸지 마세요/);
  // A copy is the documents as they were when it was made: every read but the first one rebuilds it first.
  assert.match(windows,/창이나 정리 세션이 열리며 받은 첫 지시로 처음 읽을 때 말고는\(새 대화, 요약 뒤, 문서가 바뀌었을 때\), 사본을 읽기 전에 언제나 PowerShell에서 `\.\/workflow context <내 ID>`로 `<내 ID>\.json`을 새로 만드세요\. 이유: 사본은 만든 때의 문서라 그 뒤의 변경이 없습니다\. 사본을 만들 수 없으면 두 문서의 `\.md` 파일을 `Get-Content -Raw -Encoding UTF8`처럼 UTF-8로 읽으세요\./);
  // The copy holds the two documents only, so other Korean files (a template's work records) are read as
  // UTF-8 and file contents are written with the edit tool, never with a shell command.
  assert.doesNotMatch(windows,/한국어 `\.md` 파일을 셸 명령으로 직접 읽지/,'no ban on every Korean file');
  assert.match(windows,/\n- Windows의 Codex 담당은 두 문서 말고 다른 파일\(한국어가 든 `\.md`·코드 등\)을 `Get-Content -Raw -Encoding UTF8`처럼 UTF-8로 읽으세요\. 길면 줄 범위로 나눠 읽되, 줄 범위나 PowerShell 검색\(`Select-String`\)에도 `-Encoding UTF8`을 붙이세요\(예: `Get-Content -Encoding UTF8 <파일> \| Select-Object -Skip 30 -First 30`\)\. 읽은 한국어가 깨져 보이면 짐작해 진행하지 말고 사용자에게 알리세요\. 파일 내용을 직접 쓸 때는 두 문서를 포함해 언제나 셸 명령\(Set-Content, Add-Content, Out-File, >, >>\)으로 쓰지 말고 파일 편집 도구\(apply_patch\)로 쓰세요\. apply_patch로 쓸 수 없으면 셸로 대신 쓰지 말고 사용자에게 알리세요\. 한국어 커밋 메시지는 `git commit -m`으로 넘기고 파이프로 넘기지 마세요\.\n\n## 시작할 때/);
  assert.doesNotMatch(agentsDocument(resolved({os:'windows',clis:['claude','claude']})),/runtime\/context|Get-Content|apply_patch/);
  // Linux: GNU stat, and nothing for macOS or Windows; the rest is the macOS document.
  const gnu=agentsDocument(resolved({os:'linux',clis:['claude','codex']}));
  assert.ok(gnu.includes("  ```sh\n  stat -c '%Y %n' .workflow/PROJECT_CONTEXT.md .workflow/agents/<내 ID>.md\n  ```\n"));
  assert.doesNotMatch(gnu,/stat -f|\/usr\/bin\/stat|runtime\/context|Get-Item|apply_patch|PowerShell/);
  const withoutCheck=text=>text.split('\n').filter(line=>line&&!line.includes('stat')).join('\n');
  assert.equal(withoutCheck(gnu),withoutCheck(agentsDocument(resolved({clis:['claude','codex']}))));
  // Template mode: the template's common instructions, never the page's.
  const templates=[{id:'pair',name:'짝 작업',commonInstructions:'템플릿 지침',agents:[{id:'A',roleName:'설계',roleDocument:'설계 문서'},{id:'B',roleName:'구현',roleDocument:'구현 문서'}]}];
  const template=agentsDocument(resolved({templates,templateId:'pair',common:'무시됨'}));
  assert.match(template,/## 공통 지침\n\n템플릿 지침\n/);assert.doesNotMatch(template,/무시됨/);
  assert.match(readmeDocument(resolved({templates,templateId:'pair'})),/작업 방식: 템플릿 — 짝 작업/);
});

test('AGENTS.md stays far below the 32 KiB Codex reads, even at every length limit',()=>{
  const big='가'.repeat(5000),name='나'.repeat(64),role='다'.repeat(40);
  const bytes=new TextEncoder().encode(agentsDocument(resolved({os:'windows',count:4,name,common:big,roles:Array(4).fill(role)}))).length;
  assert.ok(bytes<=24*1024,`${bytes} bytes`);
});

test('CLAUDE.md is the one import line Claude Code follows to AGENTS.md',()=>{
  assert.equal(claudeDocument(),'@AGENTS.md\n');
});

test('agents/X.md holds the role name and the role document verbatim',()=>{
  const config=resolved();
  assert.equal(agentDocument(config.agents[0]),'# A 담당 — A 역할\n\n## A 지침\n\n원문 그대로 *유지* `code`\n');
  assert.equal(agentDocument({...config.agents[0],roleDocument:'끝 줄바꿈 없음'}),'# A 담당 — A 역할\n\n끝 줄바꿈 없음\n');
});

test('PROJECT_CONTEXT.md: an empty one holds the marker once and the setup steps; a filled one holds the description only',()=>{
  const keep='   - 그 밖에 이 파일에 이미 있는 절(예: 정리 전에 담당이 더한 `## 실행·검증 명령`)은 빠뜨리지 말고 확인받은 대로 남기세요. 위 항목과 이름이 같은 절이면 그 절에 담습니다.\n';
  const commands='   - 실행·검증 명령: 빌드·시험·실행 명령\n';
  const empty=projectContextDocument(resolved({os:'windows',clis:['claude','codex']}));
  assert.equal(empty.split('\n')[0],CONTEXT_MARKER);
  assert.equal(empty.split(CONTEXT_MARKER).length,2,'the steps never quote the marker');
  assert.match(empty,/- 프로젝트: 내 프로젝트/);assert.match(empty,/아래 "정리 방법"은 `\.\/workflow`를 실행할 때 고른 정리 담당만 따릅니다\./);
  for(const topic of ['목적:','사용자:','핵심 기능','기술 스택·플랫폼','제약:','현재 상태:'])assert.ok(empty.includes('   - '+topic),topic);
  assert.ok(empty.includes(commands),'step 1 asks for the commands');
  assert.match(empty,/이미 아는 내용\(이 파일에 이미 있는 절 포함\)은 다시 묻지 말고 맞는지만 확인하세요\./);
  assert.match(empty,/요약해 보여 주고 맞는지 확인받으세요/);
  assert.match(empty,/이 파일\(`\.workflow\/PROJECT_CONTEXT\.md`\)을 통째로 다시 쓰세요/);
  assert.ok(empty.includes('그 아래에 목적, 사용자, 핵심 기능, 기술 스택·플랫폼, 제약, 현재 상태, 실행·검증 명령을 절로 나눠 분명하게 씁니다. 절 제목은 항목 이름 그대로입니다(예: `## 실행·검증 명령`). 모르는 항목은 "미정"으로 둡니다. 단, 실행·검증 명령을 모르면 그 절은 쓰지 않습니다(담당이 일하며 찾아 더합니다).\n'),'the commands get their own section, titled as the template reads it, and none when unknown so the template has A add it');
  assert.match(empty,/첫 줄의 표식, "아직 비어 있습니다"로 시작하는 문단과 이 "정리 방법"은 남기지 마세요\. 표식을 설명 안에 인용하지도 마세요\. 표식이 파일 어디에든 있으면 아직 비어 있는 것으로 봅니다\./);
  // Step 3 tells the setup agent to keep a section an agent added after the user skipped setup.
  assert.ok(empty.includes(keep),'step 3 keeps sections already in the file');
  assert.match(empty,/파일은 UTF-8로 저장하세요\. Windows의 Codex라면 셸 명령\(Set-Content, Add-Content, Out-File, >, >>\)으로 쓰지 말고 파일 편집 도구\(apply_patch\)로 쓰세요\./);
  assert.match(empty,/구현하거나, 빌드·시험을 실행하거나, 이 파일 말고 다른 파일을 만들거나 고치지 마세요/);
  assert.match(empty,/CLI를 종료하라고 안내하세요\(Claude Code는 `\/exit`, Codex는 `\/quit`\)\. 종료하면 담당 창들이 열립니다/);
  assert.match(empty,/맞는지만 확인하세요\. 사용자에게는 이 문서와 같은 언어\(한국어\)로 답하세요\./);
  assert.doesNotMatch(projectContextDocument(resolved({clis:['claude','codex']})),/apply_patch/,'macOS Codex writes as usual');
  assert.equal(projectContextDocument(resolved({os:'linux',clis:['claude','codex']})),projectContextDocument(resolved({clis:['claude','codex']})),'the same on Linux');
  const solo=projectContextDocument(resolved({count:1}));
  assert.ok(solo.includes(keep),'one agent keeps sections too');assert.ok(solo.includes(commands),'one agent is asked for the commands too');
  assert.match(solo,/아래 "정리 방법"은 A 담당만 따릅니다\./);assert.match(solo,/다 썼으면 `AGENTS\.md`의 시작 절차대로 역할을 요약하고 기다리세요\./);assert.doesNotMatch(solo,/\/exit/);
  const filled=projectContextDocument(resolved({context:'검색 서비스를 만듭니다.\n\n## 기능\n- 검색'}));
  assert.equal(filled,'# 프로젝트 설명\n\n- 프로젝트: 내 프로젝트\n\n검색 서비스를 만듭니다.\n\n## 기능\n- 검색\n');
  assert.ok(!filled.includes(CONTEXT_MARKER));
  for(const pattern of FORBIDDEN)assert.doesNotMatch(empty,pattern);
});

test('every generated document avoids Node.js, stage-2 commands and stage-2 features',()=>{
  for(const os of OS_CHOICES)for(const count of [1,2,3,4])for(const clis of [['claude','claude','claude','claude'],['codex','codex','codex','codex'],['claude','codex','claude','codex']])
    for(const text of all(resolved({os,count,clis})))for(const pattern of FORBIDDEN)assert.doesNotMatch(text,pattern,`${os} ${count} ${clis}`);
});

test('document lists match what AGENTS.md and the setup steps tell the agent to read',()=>{
  assert.deepEqual(agentDocuments('B'),['PROJECT_CONTEXT.md','agents/B.md']);
});
