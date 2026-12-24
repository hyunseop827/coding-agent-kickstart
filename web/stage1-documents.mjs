import {CONTEXT_MARKER,CLI_LABELS,OS_LABELS} from './stage1-config.mjs';

/** Korean Markdown placed in the stage-1 ZIP (docs/STAGE1_DESIGN.md 4). Every generator takes the
 * resolved configuration (resolveStage1). User text appears here only, never in a launcher script.
 * An agent reads three things: AGENTS.md (loaded by the CLI itself at every session start, with the
 * table, rules and common instructions), the project description and its own role document. */

// Where the page is, where people ask, the terms of use and each CLI's own install guide with the account it needs
// (checked 2026-12-23). index.html repeats all but SITE_URL as text; tests/stage1-page.test.mjs compares them.
export const SITE_URL='https://coding-agent-kickstart.hs827.workers.dev/';
export const REPOSITORY_URL='https://github.com/hyunseop827/coding-agent-kickstart';
export const USE_TERMS='회사 일을 포함해 어떤 프로젝트에든 쓰고 고쳐도 됩니다. 이 사이트나 템플릿 자체를 팔거나 유료 서비스로 내놓는 것은 안 됩니다. 보증은 없습니다.';
export const CLI_SETUP=Object.freeze({
  claude:{maker:'Anthropic',guide:'https://code.claude.com/docs/ko/quickstart',account:'유료 요금제(Pro 이상)나 Console 계정이 있어야 합니다.'},
  codex:{maker:'OpenAI',guide:'https://learn.chatgpt.com/ko-KR/docs/codex/cli',account:'ChatGPT Plus 이상이나 API 키가 있어야 합니다.'},
});
// The last check of each launcher (docs/VERIFICATION.md). Change it with the next one: it also tells how old a ZIP is.
const CHECKED={
  macos:'macOS 27.3에서 Claude Code 2.1.352와 Codex 0.179.0으로 확인했습니다(2026-12-24).',
  windows:'Windows용은 자동 시험으로 확인했고(2026-12-22), 실제 컴퓨터에서는 일부만 확인했습니다(2026-10-19). 막히면 알려 주세요.',
  linux:'Linux용은 자동 시험으로 확인했고, 실제 컴퓨터에서는 아직 확인하지 못했습니다(2026-12-22). 막히면 알려 주세요.',
};

/** .workflow-relative documents an agent reads, in reading order, in its window and in the setup session (its Windows
 * Codex snapshots list them the same way). */
export const agentDocuments=id=>['PROJECT_CONTEXT.md','agents/'+id+'.md'];

const line=text=>text.endsWith('\n')?text:text+'\n';
const cell=text=>text.replaceAll('\\','\\\\').replaceAll('|','\\|');
const idList=config=>config.agents.map(agent=>agent.id).join('·');
const clis=config=>[...new Set(config.agents.map(agent=>agent.cli))];
const cliList=config=>clis(config).map(cli=>CLI_LABELS[cli]).join(', ');
const code=text=>text.includes('`')?text:'`'+text+'`';
const snapshotAgent=(config,agent)=>config.os==='windows'&&agent.cli==='codex';
const hasSnapshot=config=>config.agents.some(agent=>snapshotAgent(config,agent));
const hasClaude=config=>config.agents.some(agent=>agent.cli==='claude');
const hasCodex=config=>config.agents.some(agent=>agent.cli==='codex');
const QUIT='Claude Code는 `/exit`, Codex는 `/quit`';
// Codex started with a first prompt (agent windows and the setup session) only prints an update notice and goes on;
// its Update now/Skip screen comes only without a prompt (docs/STAGE1_DESIGN.md 6). The notice may leave the screen when
// Codex ends, so the user notes the command first. On Windows npm's command goes to cmd (PowerShell's default policy may
// block npm's .ps1 shim) but the standalone installer's command starts with powershell and breaks in cmd.
const codexUpdate=windows=>'- **Codex 담당 창 위에 `Update available!`이 뜰 때:** 새 판이 나왔다는 알림일 뿐이고, 담당은 그대로 첫 지시를 받아 일합니다(담당 창에서는 업데이트를 고르는 화면이 뜨지 않습니다). 업데이트하려면 알림에 나온 명령을 적어 두었다가, 담당 작업을 마치고 담당 창을 모두 끝낸 뒤 '+(windows?'실행하세요. 명령이 `powershell`로 시작하면 PowerShell에서, 그 밖에는 cmd(명령 프롬프트)에서 실행합니다.':'새 터미널 창에서 실행하세요.');
const TOPICS='목적, 사용자, 핵심 기능, 기술 스택·플랫폼, 제약, 현재 상태, 실행·검증 명령';
const SHELL_WRITE='셸 명령(Set-Content, Add-Content, Out-File, >, >>)으로 쓰지 말고 파일 편집 도구(apply_patch)로 쓰세요.';
const UTF8_READ='`Get-Content -Raw -Encoding UTF8`처럼 UTF-8로 읽으세요';
// How Windows Codex reads its snapshot: the same guards as its first prompt (stage1-prompts.mjs). The
// escaped copy is several times the size of the documents, so it may be read by line range.
const SNAPSHOT_READ='문서마다 `lines`에 원래 문서의 줄이 차례로 한 줄씩 들어 있습니다(500자가 넘는 줄은 나뉘어 다음 항목으로 이어집니다). 읽기 전용 명령으로 읽고, 이스케이프된 글을 그대로 그 문서들로 읽으세요. 출력이 길어 중간이 잘리면 남은 부분을 줄 범위로 나눠 읽으세요(예: `Get-Content <파일> | Select-Object -Skip 30 -First 30`). 다른 명령(ConvertFrom-Json 등)으로 바꾸지 마세요(바꾼 한국어는 PowerShell 출력에서 깨질 수 있습니다). 읽기용 도우미 스크립트·임시 파일·문서를 바꾼 사본을 만들지 말고, 셸·시스템 인코딩 설정도 바꾸지 마세요.';
const LANGUAGE='사용자에게는 이 문서와 같은 언어(한국어)로 답하세요.';
const DOCS='.workflow/PROJECT_CONTEXT.md .workflow/agents/<내 ID>.md';

function agentTable(config,{model=false}={}){
  const head=model?'| ID | 역할 이름 | CLI | 모델 |\n| --- | --- | --- | --- |\n':'| ID | 역할 | CLI |\n| --- | --- | --- |\n';
  return head+config.agents.map(agent=>`| ${agent.id} | ${cell(agent.roleName)} | ${CLI_LABELS[agent.cli]} |${model?` ${agent.model??'CLI 기본값'} |`:''}`).join('\n')+'\n';
}

// How to see whether the two documents changed since they were read: BSD stat on macOS, GNU stat on Linux, or
// PowerShell / Git Bash on Windows.
function modifiedCheck(config){
  // Plain stat, not /usr/bin/stat: Claude Code runs the plain name without asking in its default mode (real CLI, 2026-10-18).
  if(config.os==='macos')return `\n  \`\`\`sh\n  stat -f '%m %N' ${DOCS}\n  \`\`\`\n\n  이 명령이 실패하면(다른 \`stat\`이 먼저 잡힌 경우) \`/usr/bin/stat\`으로 다시 실행하세요.\n`;
  if(config.os==='linux')return `\n  \`\`\`sh\n  stat -c '%Y %n' ${DOCS}\n  \`\`\`\n`;
  return `\n  \`\`\`powershell\n  Get-Item -LiteralPath ${DOCS.replace(' ',', ')} | Select-Object Name, LastWriteTimeUtc\n  \`\`\`\n\n  Bash(Git Bash)에서는 \`stat -c '%Y %n' ${DOCS}\`입니다.\n`;
}

/** The ZIP's AGENTS.md: Codex reads it at every session start, Claude Code through CLAUDE.md. It is the
 * work table all agents share, so it survives a new conversation, compaction and a CLI restarted by hand. */
export function agentsDocument(config){
  const multi=config.agents.length>1,{commonInstructions}=config.workflow;
  const who=multi
    ?'- 창을 열 때 받은 첫 지시와 시스템 지침에 담당 ID가 있습니다. 그 ID로 일하세요.\n- ID를 모르면(이 폴더에서 CLI를 직접 켰을 때 등) 사용자에게 어느 담당인지 묻고, 답을 받기 전에는 다른 일을 하지 마세요.'
    :'- 이 폴더의 담당은 A 한 명입니다. 당신은 A 담당입니다.';
  const reading=[
    `- 이 대화에서 두 문서를 아직 읽지 않았으면, 다른 일을 하기 전에 먼저 읽으세요.${hasClaude(config)?' Claude Code는 셸 명령이 아니라 Read 도구로 읽습니다.':''}`,
    ...(hasSnapshot(config)?[`- Windows의 Codex 담당은 두 문서를 셸 명령으로 직접 읽지 마세요(Windows PowerShell 5.1의 출력에서는 UTF-8로 읽어도 한국어가 깨질 수 있습니다). 두 문서는 \`.workflow/runtime/context/<내 ID>.json\`(정리 세션은 \`setup-<내 ID>.json\`)에 ASCII로 이스케이프한 JSON 사본으로 들어 있습니다. ${SNAPSHOT_READ} 창이나 정리 세션이 열리며 받은 첫 지시로 처음 읽을 때 말고는(새 대화, 요약 뒤, 문서가 바뀌었을 때), 사본을 읽기 전에 언제나 PowerShell에서 \`./workflow context <내 ID>\`로 \`<내 ID>.json\`을 새로 만드세요. 이유: 사본은 만든 때의 문서라 그 뒤의 변경이 없습니다. 사본을 만들 수 없으면 두 문서의 \`.md\` 파일을 ${UTF8_READ}.`]:[]),
    `- 읽을 때 두 문서의 수정 시각도 확인해 두세요.\n${modifiedCheck(config)}`,
    '- 새 작업을 받을 때마다 수정 시각만 다시 확인하고, 바뀐 문서만 다시 읽으세요. 마지막으로 읽은 수정 시각을 모르면(대화가 요약됐을 때 등) 다시 읽으세요.',
    // The snapshot holds the two documents only: other files (a template's Korean work records) are read as
    // UTF-8, also by line range and Select-String (5.1 reads BOM-less UTF-8 as ANSI otherwise), and garbled Korean
    // stops the agent. Text a shell writes or pipes is ANSI, UTF-16 or ASCII by default in 5.1.
    ...(hasSnapshot(config)?[`- Windows의 Codex 담당은 두 문서 말고 다른 파일(한국어가 든 \`.md\`·코드 등)을 ${UTF8_READ}. 길면 줄 범위로 나눠 읽되, 줄 범위나 PowerShell 검색(\`Select-String\`)에도 \`-Encoding UTF8\`을 붙이세요(예: \`Get-Content -Encoding UTF8 <파일> | Select-Object -Skip 30 -First 30\`). 읽은 한국어가 깨져 보이면 짐작해 진행하지 말고 사용자에게 알리세요. 파일 내용을 직접 쓸 때는 두 문서를 포함해 언제나 ${SHELL_WRITE} apply_patch로 쓸 수 없으면 셸로 대신 쓰지 말고 사용자에게 알리세요. 한국어 커밋 메시지는 \`git commit -m\`으로 넘기고 파이프로 넘기지 마세요.`]:[]),
  ];
  const empty=multi
    ?'- 첫 지시가 정리를 맡긴 경우에만 그 파일의 "정리 방법"대로 정리합니다.\n- 그 밖에는 사용자에게 프로젝트 설명이 비어 있다고 알리세요. 열린 담당 창들을 닫고 터미널에서 `./workflow`를 다시 실행하면 정리할 담당을 고를 수 있다고 안내한 뒤 기다리세요. 사용자가 그대로 진행하자고 하면 진행합니다.'
    :'- 시작할 때 먼저 그 파일의 "정리 방법"대로 사용자와 정리한 뒤, 역할을 요약하고 기다립니다.';
  const exchange=multi
    ?'## 담당끼리 주고받기\n\n담당끼리는 직접 연결되어 있지 않습니다. 다른 담당에게 넘길 내용은 짧게 정리해 사용자에게 보여 주고, 받을 담당의 창에 옮겨 달라고 부탁하세요. 다른 담당의 CLI(claude, codex)를 직접 실행하거나 다른 담당의 일을 대신하지 마세요.\n'
    :'## 다른 CLI\n\n다른 CLI(claude, codex)를 직접 실행해 일을 나누지 마세요.\n';
  return `# 작업 방식 — ${config.project.name}

이 폴더에서 일하는 모든 담당이 따르는 작업 방식입니다. Claude Code와 Codex는 시작할 때마다 이 문서를 자동으로 읽습니다.

## 담당

${agentTable(config)}
${multi?`담당 ${config.agents.length}명(${idList(config)})이 각자 다른 창에서 일합니다.`:'담당은 A 한 명입니다.'}

## 내가 누구인지

${who}
- 내 역할은 \`.workflow/agents/<내 ID>.md\`에 있습니다. 다른 담당의 역할 문서는 따르지 마세요.

## 문서 읽기

| 문서 | 내용 |
| --- | --- |
| \`.workflow/PROJECT_CONTEXT.md\` | 프로젝트 설명(모든 담당) |
| \`.workflow/agents/<내 ID>.md\` | 내 역할 |

${reading.join('\n')}

## 시작할 때

창이 열리며 시작하라는 첫 지시를 받으면:

1. 위 두 문서를 읽습니다.
2. 읽기만 합니다. 구현, 파일 수정, 테스트 실행, 브랜치 만들기는 사용자가 요청할 때 시작합니다. 역할 문서에 작업 절차가 있어도 같습니다. 아래 "프로젝트 설명이 비어 있을 때"의 정리만 예외입니다.
3. 이해한 역할을 3줄 이내로 요약하고 사용자의 요청을 기다립니다. 다음 할 일을 스스로 정해 시작하지 마세요.

## 프로젝트 설명이 비어 있을 때

\`.workflow/PROJECT_CONTEXT.md\`에 \`${CONTEXT_MARKER}\` 표식이 있으면(어느 줄에 있든) 아직 비어 있는 것입니다.

${empty}

## 공통 지침

${commonInstructions?line(commonInstructions):'따로 정한 공통 지침은 없습니다.\n'}
${exchange}
## 언어

${LANGUAGE}
`;
}

/** CLAUDE.md, only when a Claude Code agent exists: Claude Code skips a lone AGENTS.md in older
 * versions and whenever a CLAUDE.md is found in a parent folder, but always follows this import. */
export const claudeDocument=()=>'@AGENTS.md\n';

export function readmeDocument(config){
  const mac=config.os==='macos',linux=config.os==='linux',posix=mac||linux,multi=config.agents.length>1,folder=config.folderName,template=config.workflow.templateName;
  // Ghostty 1.3.1 cannot run a file under a non-ASCII path, so the launcher opens Terminal for this folder
  // when its name has such text; only the folders it is unpacked under are unknown here.
  const ghostty=mac&&!/[^ -~]/.test(folder);
  const open=mac
    ?'Terminal 앱이나 Ghostty를 열고 이 폴더로 이동합니다. `cd `(끝에 공백 하나)를 입력하고 Finder에서 이 폴더를 그 창으로 끌어다 놓은 뒤 Return을 누르면 됩니다. '+(ghostty
      ?'담당 창은 `./workflow`를 실행한 앱에서 열립니다(Ghostty면 Ghostty, 그 밖의 앱은 Terminal). 다만 Ghostty 안의 tmux에서 실행했거나 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Terminal에서 열립니다(Ghostty가 그런 경로의 파일을 실행하지 못합니다).'
      :'담당 창은 Terminal에서 열립니다. 이 폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal에서 엽니다(Ghostty가 그런 경로의 파일을 실행하지 못합니다).')
    :linux?'이 폴더에서 터미널을 엽니다. 파일 관리자에서 이 폴더를 오른쪽 클릭해 "터미널에서 열기"(파일 관리자마다 이름이 조금 다르고, 없으면 폴더를 열고 빈 곳을 오른쪽 클릭)를 고르거나, 터미널을 열고 `cd `(끝에 공백 하나)를 입력한 뒤 이 폴더를 그 창으로 끌어다 놓고 Enter를 누르면 됩니다. 담당 창은 `./workflow`를 실행한 터미널 앱에서 열립니다. 실행기가 모르는 앱이면(편집기 안의 터미널, tmux 등) 시스템의 기본 터미널에서 엽니다.'
    :'이 폴더에서 PowerShell을 엽니다. 탐색기에서 이 폴더를 열고 빈 곳을 오른쪽 클릭해 "터미널에서 열기"를 고르거나, 주소 표시줄에 `powershell`을 입력하고 Enter를 누르면 됩니다.';
  const run=posix?'다음 명령을 실행합니다.\n\n   ```sh\n   ./workflow\n   ```'
    :'다음 명령을 실행합니다(PowerShell).\n\n   ```powershell\n   ./workflow\n   ```\n\n   cmd(명령 프롬프트)에서는 `workflow`를 입력합니다.';
  const context=multi
    ?'`.workflow/PROJECT_CONTEXT.md`가 비어 있으면 `누구와 정리할까요?`를 묻습니다. 설정한 담당 중에서 고르고, Enter만 누르면 A입니다. 고른 담당이 **지금 터미널에서** 프로젝트에 대해 질문하고 `.workflow/PROJECT_CONTEXT.md`를 씁니다. 정리가 끝나면 그 CLI를 종료하세요('+QUIT+'). 그러면 다음 단계로 넘어갑니다. 문서가 여전히 비어 있으면 `프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`를 묻습니다. 설명이 이미 있으면 이 단계는 건너뜁니다.'
    :'`.workflow/PROJECT_CONTEXT.md`가 비어 있어도 따로 묻지 않습니다. 창에서 시작한 A 담당이 먼저 프로젝트에 대해 질문하고 설명을 정리합니다.';
  // macOS: the app ./workflow runs in (Ghostty, otherwise Terminal); Linux: the terminal it runs in, otherwise the
  // system's default; Windows: the system's default terminal.
  const windows=ghostty?'새 Terminal 창(Ghostty에서 실행하면 Ghostty 창이나 탭)':mac?'새 Terminal 창':linux?'새 터미널 창':'새 창(Windows 기본 터미널)';
  const gitMissing=mac?'Git이 없으면 `xcode-select --install`로 Command Line Tools를 설치하면 Git도 함께 설치됩니다.':linux?'Git이 없으면 배포판의 패키지 관리자로 설치하세요(예: Ubuntu는 `sudo apt install git`).':'Git이 없으면 Git for Windows(<https://git-scm.com/install/windows>)를 설치하고 PowerShell 창을 새로 여세요.';
  // Every template works in a Git repository (its own documents say what happens without one).
  const prepare=[...clis(config).map(cli=>`- **${CLI_LABELS[cli]}:** 터미널에서 쓰는 \`${cli}\`를 설치하고 로그인해 두세요(데스크톱 앱이 아닙니다). ${CLI_SETUP[cli].account} 설치 안내: <${CLI_SETUP[cli].guide}>`),
    ...(template?['- **Git:** 이 작업 방식(템플릿)은 Git 저장소에서 일합니다. '+gitMissing+' Git을 처음 쓰면 커밋에 적힐 이름과 메일도 한 번 정해 두세요: `git config --global user.name "이름"`, `git config --global user.email "메일 주소"`.']:[])];
  // Merging a new ZIP into this folder, keeping the project description. In Finder, Replace deletes the whole old folder,
  // code and all. ditto and cp -T merge folders, also when the path is dragged in (it ends in a space, which would turn
  // cp -R <folder>/. . into a copy of the whole disk). Windows: the copy comes before unpacking, because Explorer offers a
  // folder that can be this project's own. A description nobody has touched stays the new ZIP's: its setup steps fit the new agents.
  const replaced=hasClaude(config)?'`AGENTS.md`·`CLAUDE.md`와 역할 문서':'`AGENTS.md`와 역할 문서(새 ZIP에 Claude Code 담당이 있으면 `CLAUDE.md`도)';
  const merge=posix?'열린 담당 창을 모두 닫고 새 ZIP을 **다른 곳에** 풉니다. '+replaced+'는 새 ZIP의 것으로 바뀌니, 직접 고친 것이 있으면 먼저 다른 곳에 복사해 둡니다.\n2. 이 폴더의 터미널에서 차례로 실행합니다. `<새 폴더>` 자리에 새 폴더를 끌어다 놓으면 경로가 적힙니다. 이 폴더의 `PROJECT_CONTEXT.md`에 웹에서 적은 설명도, 정리하거나 더한 것도 아직 없으면 가운데 줄만 실행합니다.\n\n   ```sh\n   cp .workflow/PROJECT_CONTEXT.md context.bak\n   '+(mac?'ditto':'cp -rT')+' <새 폴더> .\n   mv context.bak .workflow/PROJECT_CONTEXT.md\n   ```'
      +(mac?'\n\n   Finder에서 새 폴더를 이 폴더 위에 옮겨 `대치`를 누르지 마세요. 이 폴더가 코드까지 통째로 지워집니다.':'')
    :'열린 담당 창을 모두 닫고, 이 폴더의 `.workflow`에 있는 `PROJECT_CONTEXT.md`를 다른 곳에 복사해 둡니다(웹에서 적은 설명도, 정리하거나 더한 것도 아직 없으면 건너뜁니다). '+replaced+'도 새 ZIP의 것으로 바뀌니, 직접 고친 것이 있으면 함께 복사해 둡니다.\n2. 새 ZIP을 **다른 곳에** 풀고, `README-workflow` 파일이 보이는 안쪽 폴더를 엽니다. 그 안의 것을 모두 골라 이 폴더로 옮기며 같은 이름의 파일을 덮어쓰고, 복사해 둔 `PROJECT_CONTEXT.md`를 `.workflow`에 되돌려 놓습니다.';
  // Codex on Windows, once the folder is trusted and while no sandbox is set (its tui/src/chatwidget/windows_sandbox_prompts.rs,
  // read in 0.179.0 and 0.180.0): not yet seen on a real PC (docs/MVP_STATUS.md W8).
  const sandbox=!posix&&hasCodex(config)?' Codex는 처음 한 번 샌드박스(명령이 닿는 범위를 막는 장치)를 어떻게 둘지도 물을 수 있습니다. 첫 번째를 고르면 Windows가 관리자 권한을 묻고, `Use non-admin sandbox`는 관리자 권한 없이 되지만 보호가 더 약합니다.':'';
  const reopen=posix?'새 터미널 창':'새 PowerShell 창';
  // The file that starts one agent again (macOS and Linux; the launcher writes it).
  const startFile='`.workflow/runtime/start/<ID>.'+(mac?'command':'sh')+'`';
  // Ghostty asks before it runs each window's file (Ghostty 1.3.1, every time).
  const allow=ghostty?' Ghostty에서 열 때는 Ghostty가 창마다 실행해도 되는지(`Allow Ghostty to execute "…"?`) 물으니 Allow를 누르세요.':'';
  const trouble=[...(posix?[
    '- **CLI를 찾지 못한다고 할 때:** 각 CLI의 공식 안내에 따라 설치하고 로그인한 뒤 '+reopen+'에서 다시 `./workflow`를 실행하세요. `claude --version` 또는 `codex --version`으로 설치를 확인할 수 있습니다. 이 명령은 되는데 찾지 못한다고 하면 셸 별칭(alias)으로만 등록된 경우입니다. 실행기는 별칭을 보지 않고 PATH에서만 찾으므로(Claude Code는 `~/.local/bin/claude`, `~/.claude/local/claude`도 봅니다) 실행 파일이 있는 폴더를 PATH에 넣으세요.',
    '- **`permission denied`가 나올 때:** 압축을 푼 도구가 실행 권한을 남기지 않은 경우입니다. `sh workflow`로 실행하거나, `chmod +x workflow`를 한 번 실행한 뒤 `./workflow`를 실행하세요.',
    ...(mac?['- **Terminal이 붙여넣기를 막을 때:** 웹에서 복사한 명령을 붙여 넣으면 macOS가 `붙여넣기가 차단됨`이라고 알릴 수 있습니다. 붙여 넣지 말고 `./workflow`를 직접 입력하세요.',
      '- **Terminal·Ghostty가 폴더 접근 권한을 물을 때:** 문서·데스크탑·다운로드 폴더 아래에서 실행하면 macOS가 그 앱(Terminal 또는 Ghostty)이 그 폴더의 파일에 접근해도 되는지 묻는 창을 띄울 수 있습니다. 허용을 누르세요. 거부했다면 시스템 설정 → 개인정보 보호 및 보안 → 파일 및 폴더에서 그 앱을 허용한 뒤 다시 실행하세요.']:[]),
    ...(linux?['- **담당 창이 열리지 않을 때:** 실행기는 담당마다 창이 실제로 열렸는지 확인하고, 확인하지 못한 담당은 그 담당을 시작하는 명령(`sh \'…/.workflow/runtime/start/<ID>.sh\'`)을 보여 줍니다. 담당마다 새 터미널 창이나 탭을 열고 그 명령을 붙여 넣으세요. 터미널 앱을 찾지 못했을 때와 화면이 없는 곳(SSH, 데스크톱 없는 서버, WSL 등)에서 실행했을 때도 같습니다.']:[]),
    // Status 0 ends the window script, also for an unintended Ctrl+C on empty input (Codex: one press) or Codex's
    // trust-screen Quit; a closed agent comes back only as a new conversation from its start file (docs/STAGE1_DESIGN.md 6).
    // Terminal keeps an ended window unless its profile closes on a clean shell exit (labels as in Terminal's Korean UI).
    '- **담당 창이 닫히거나 끝났을 때:** 담당 창은 CLI가 정상 종료하면 함께 끝납니다'+(linux?'(터미널 앱에 따라 창이 닫히거나 끝난 채로 남습니다).':'. Terminal은 설정에 따라 창이 닫히거나 `[프로세스 완료됨]`으로 남습니다(닫히게 하려면 Terminal 설정 → 프로필에서 `기본`으로 표시된 프로필을 고르고, 셸 탭의 `셸 종료 시:`에서 `셸이 완전히 종료된 경우에 닫기`를 고르세요. 영어 화면은 Profiles → Shell → When the shell exits → Close if the shell exited cleanly)'+(ghostty?'. Ghostty는 키를 한 번 더 누르면 닫힙니다.':'.'))+' CLI를 끝내는 명령('+QUIT+') 말고도 입력이 비어 있을 때 Ctrl+C를 누르면(Claude Code는 두 번, Codex는 한 번) 정상 종료하고, Codex 폴더 신뢰 화면에서 `Quit`을 골라도 같습니다. 끝난 담당만 다시 열려면 새 터미널 창에서 이 폴더로 이동해 그 담당의 '+startFile+'를 실행하세요(새 대화로 시작합니다). 열린 담당 창을 모두 닫고 `./workflow`를 다시 실행해도 됩니다(다시 실행하면 모든 담당 창이 새로 열립니다).',
    // The window script leaves a shell only when the CLI ends with an error; its notice names the agent's start file.
    // That file run from the shell is the shell's child, so the restarted CLI comes back to the shell (docs/STAGE1_DESIGN.md 6).
    '- **담당 창에 `CLI가 끝났습니다(종료 코드 N)`가 뜰 때:** 이 안내는 CLI가 오류로 끝났을 때 뜹니다(예: Claude Code 폴더 신뢰 화면에서 Enter만 눌러 `No, exit`). 창은 이 폴더의 셸로 남습니다. 그 셸에서 안내대로 그 담당의 '+startFile+'를 실행하면 그 담당이 처음처럼 다시 시작합니다(`claude`나 `codex`만 입력하면 담당 ID·웹에서 고른 모델·첫 지시 없이 시작합니다). 창을 끝내려면 `exit`를 입력하세요. 다시 시작한 CLI는 정상 종료해도 창을 끝내지 않고 이 셸로 돌아오며, 또 오류로 끝나면 셸이 하나 더 생겨 `exit`를 한 번 더 입력해야 창이 끝납니다.',
    ...(ghostty?['- **Ghostty가 실행해도 되는지 물을 때:** Ghostty에서 실행하면 Ghostty가 담당 창을 열 때마다 `Allow Ghostty to execute "…"?`를 묻습니다. Allow를 누르세요. Cancel을 누르면 그 담당의 창은 열리지 않습니다. 그때는 새 터미널 창에서 이 폴더로 이동해 그 담당의 `.workflow/runtime/start/<ID>.command`를 실행하세요. 열린 담당 창을 모두 닫고 `./workflow`를 다시 실행해도 됩니다(다시 실행하면 모든 담당 창이 새로 열립니다).']:[]),
  ]:[
    '- **CLI를 찾지 못한다고 할 때:** 각 CLI의 공식 안내에 따라 설치하고 로그인한 뒤 '+reopen+'에서 다시 `./workflow`를 실행하세요. cmd(명령 프롬프트)에서 `claude --version` 또는 `codex --version`으로 설치를 확인할 수 있습니다(PowerShell에서는 설치 방법에 따라 CLI가 스크립트 실행 정책 때문에 실행되지 않을 수 있습니다).',
    '- **PowerShell에서 `./workflow`가 실행되지 않을 때:** `.\\workflow.cmd`를 실행하세요. cmd에서는 `workflow`입니다. 폴더 경로에 `%`가 들어 있으면 PowerShell에서는 둘 다 실행되지 않을 수 있으니 cmd(명령 프롬프트)에서 `workflow`를 실행하세요.',
    '- **`workflow.cmd`(탐색기에는 `workflow`로 보일 수 있음)를 두 번 눌러 열었을 때:** 끝나거나 멈추면 그 창이 바로 닫혀 안내를 읽을 수 없습니다. 위 "시작하기"처럼 PowerShell에서 `./workflow`를 실행하세요.',
    // -NoExit: however the CLI ends, the window stays as PowerShell (docs/STAGE1_DESIGN.md 7).
    '- **담당 창에 `PS C:\\…>`만 남았을 때:** 그 창의 CLI가 끝난 것입니다(예: Claude Code 폴더 신뢰 화면에서 Enter만 눌러 `No, exit`). 열린 담당 창을 모두 닫고 `./workflow`를 다시 실행하세요. 그 창에서 `claude`나 `codex`만 입력하면 담당 ID·웹에서 고른 모델·첫 지시 없이 시작합니다.',
    '- **폴더가 한 겹 더 생겼을 때:** 탐색기의 "압축 풀기"는 '+code(folder+'\\'+folder)+'처럼 바깥 폴더를 하나 더 만들 수 있습니다. 그때는 `README-workflow` 파일이 보이는 안쪽 '+code(folder)+' 폴더에서 실행하세요.',
    '- **폴더 경로에 `[` 또는 `]`가 있다고 멈출 때:** Windows PowerShell 5.1은 실행기 경로의 `[ ]`를 와일드카드로 읽어 실행기를 찾지 못하거나 이름이 비슷한 다른 폴더의 실행기를 실행할 수 있어서, `workflow`가 PowerShell을 부르기 전에 멈춥니다. 바깥 폴더까지 포함한 경로에 `[ ]`가 없는 곳으로 이 폴더를 옮긴 뒤 다시 실행하세요.',
    '- **폴더 경로가 `\\\\`로 시작한다고 멈출 때:** 네트워크 공유(`\\\\서버\\공유\\…`, 회사에서 문서 폴더를 공유로 옮겨 둔 경우 포함)나 WSL 폴더(`\\\\wsl.localhost\\…`)는 cmd가 현재 폴더로 쓸 수 없어 실행할 수 없습니다. `C:\\work`처럼 드라이브 문자로 시작하는 폴더로 이 폴더를 옮기거나, 그 공유를 네트워크 드라이브(예: `Z:`)로 연결한 뒤 그 드라이브의 폴더에서 다시 실행하세요.',
    '- **압축 파일 안에서 바로 실행했을 때:** ZIP을 연 상태로는 실행되지 않습니다. 먼저 "압축 풀기"로 푼 뒤 그 폴더에서 실행하세요.',
  ]),...(hasCodex(config)?[codexUpdate(!posix)]:[]),'- **다른 OS용 ZIP이라고 할 때:** 웹에서 개발 OS를 다시 골라 ZIP을 새로 받으세요'+(posix?'.':'(WSL 안에서 쓰려면 Linux).')];
  const files=[
    '- `AGENTS.md` — 모든 담당이 따르는 작업 방식(담당 표, 공통 지침, 규칙). Claude Code와 Codex가 시작할 때 자동으로 읽습니다',
    ...(hasClaude(config)?['- `CLAUDE.md` — Claude Code가 `AGENTS.md`를 읽게 하는 한 줄(`@AGENTS.md`)']:[]),
    '- `.workflow/PROJECT_CONTEXT.md` — 프로젝트 설명(모든 담당이 읽음)',
    '- `.workflow/agents/<ID>.md` — 담당별 역할 문서',
    ...(posix?[
      '- `workflow` — 실행기(`./workflow`)',
      `- \`workflow.cmd\` — Windows에서 실행하면 이 ZIP이 ${OS_LABELS[config.os]}용이라고 안내합니다`,
    ]:[
      '- `workflow.cmd` — 실행 진입 파일(PowerShell `./workflow`, cmd `workflow`)',
      '- `.workflow/start/launch.ps1` — 실행기 본체',
      '- `workflow` — Git Bash에서 실행하면 `workflow.cmd`로 넘깁니다',
    ]),
    ...(multi?['- `.workflow/start/menu.txt` — `./workflow`가 보여 주는 정리 담당 메뉴']:[]),
    '- `.workflow/runtime/` — 실행할 때 만들어지는 파일(Git에서 제외)',
    '- `README-workflow.md` — 이 안내',
  ];
  return `# ${config.project.name} — 작업 폴더 안내 (${OS_LABELS[config.os]})

이 폴더는 웹에서 설정해 받은 ${OS_LABELS[config.os]}용 작업 폴더입니다. 압축을 풀면 생긴 이 폴더(${code(folder)})가 곧 프로젝트 폴더입니다. 명령 하나(\`./workflow\`)로 담당마다 ${windows}이 열리고, 각 창에서 담당이 자기 문서를 읽고 요청을 기다립니다.

## 미리 준비할 것

${prepare.join('\n')}

## 담당

${agentTable(config,{model:true})}${config.workflow.templateName?`\n작업 방식: 템플릿 — ${config.workflow.templateName}\n`:''}
## 시작하기

1. ${open}
2. ${run}
3. 창을 열기 전에 차례로 확인합니다.
   1. **OS:** 이 ZIP이 ${OS_LABELS[config.os]}용인지 확인합니다. 다른 OS에서 실행하면 맞는 ZIP을 받으라고 안내하고 멈춥니다.
   2. **CLI:** 설정한 CLI(${cliList(config)})가 설치되어 있는지 확인합니다. 없으면 무엇이 없는지 알려 주고 창을 열지 않습니다.
   3. **Git:** Git이 있고 이 폴더가 아직 Git 저장소가 아니면 \`Git 저장소로 만들까요? (git init) [Y/n]\`를 묻습니다. ${template?'이 작업 방식에는 Git 저장소가 필요하니 Enter를 누르세요. ':''}거절하면 다음부터 묻지 않습니다. Git이 없으면 한 줄 안내만 하고 계속합니다.
   4. **프로젝트 설명:** ${context}
4. 담당 수만큼 ${windows}이 ${linux?'차례로':'한 번에'} 열리고, 각 창에서 설정한 CLI가 웹에서 고른 모델로 시작합니다.${allow} 각 담당은 자기 문서를 읽고 이해한 역할을 짧게 요약한 뒤 요청을 기다립니다. 처음 여는 폴더라면 CLI가 먼저 폴더를 신뢰할지, 로그인할지, 명령을 실행해도 되는지 물을 수 있습니다. 그 창${multi?'(정리 단계에서는 지금 터미널)':''}에서 답하면 담당이 문서를 읽기 시작합니다.${hasClaude(config)?' Claude Code의 폴더 신뢰 화면은 기본 선택이 `No, exit`이라 Enter만 누르면 종료됩니다. 화살표로 `Yes, I trust this folder`를 고른 뒤 Enter를 누르세요.':''}${sandbox}

\`./workflow\`를 다시 실행하면 창이 새로 열립니다.

## Git

${template?'이 작업 방식(템플릿)은 Git 저장소에서 일합니다. 위 질문을 거절했거나 Git을 나중에 설치했으면 이 폴더에서 '+(posix?'':'PowerShell을 새로 열고 ')+'`git init`을 실행하세요.':'Git 저장소로 만들지 않아도 담당들은 일할 수 있습니다. 나중에 Git을 쓰려면 이 폴더에서 `git init`을 실행하세요. '+gitMissing} \`.workflow/runtime/\`은 실행할 때 만들어지는 파일이라 \`.workflow/.gitignore\`로 Git에서 뺍니다.

## 담당과 일하기

각 담당에게는 그 담당의 창에서 직접 요청하세요.${template&&multi?' 새 일은 A 담당에게 먼저 맡깁니다.':''} 담당이 만드는 파일은 이 폴더 안에 생깁니다. 담당은 \`AGENTS.md\`(작업 방식), \`.workflow/PROJECT_CONTEXT.md\`(프로젝트 설명), 자기 역할 문서(\`.workflow/agents/<ID>.md\`)를 따릅니다.

- **권한과 승인:** 담당은 고른 CLI의 권한으로 이 컴퓨터에서 일합니다. 파일을 고치거나 명령을 실행하기 전에 CLI가 승인을 여러 번 물을 수 있으니, 무엇을 하려는지 읽고 답하세요.
- **사용량과 보내는 것:** 담당마다 그 CLI 계정의 사용량이 듭니다. CLI는 이 폴더에서 읽은 내용을 만든 회사의 서비스로 보냅니다(${clis(config).map(cli=>`${CLI_LABELS[cli]}는 ${CLI_SETUP[cli].maker}`).join(', ')}).
- **문서를 고쳤을 때:** 프로젝트 설명이나 역할 문서를 고치면, 담당이 다음 작업을 받을 때 수정 시각을 보고 알아서 다시 읽습니다. \`AGENTS.md\`를 고쳤다면 \`./workflow\`를 다시 실행해 창을 새로 여세요(CLI는 이 문서를 시작할 때 읽습니다).
- **새 대화를 시작하거나 CLI를 다시 켰을 때:** \`./workflow\`가 연 창에서는 \`/clear\`·\`/new\`로 새 대화를 시작해도 담당이 자기 ID를 기억하고 문서를 다시 읽습니다. ${multi?'이 폴더에서 CLI를 직접 켜면 담당이 어느 담당인지 먼저 묻습니다.':'이 폴더에서 CLI를 직접 켜도 담당은 A로 일합니다.'}
${multi?`
## 담당끼리 주고받기

담당끼리는 직접 연결되어 있지 않습니다. 한 담당이 다른 담당에게 넘길 내용을 짧게 정리해 주면, 그 내용을 복사해 받을 담당의 창에 붙여 넣으세요.
`:''}
## 모델 바꾸기

시작할 때 쓰는 모델은 웹에서 고른 값입니다(비워 두면 CLI 기본값). 쓰는 중에 바꾸려면 그 창의 CLI 안에서 \`/model\`을 입력하세요.

## 설정 바꾸기

담당 수·CLI·모델·역할 같은 설정을 바꾸려면 웹에서 다시 설정해 ZIP을 새로 받으세요. 일하던 이 폴더에서 계속하려면 새 파일을 이 폴더에 합치되, 적어 둔 프로젝트 설명은 남겨야 합니다.

1. ${merge}
3. 복사해 둔 문서가 있으면 직접 고쳤던 내용을 새 문서에 옮겨 적고, \`./workflow\`를 다시 실행합니다.

## 문제 해결

${trouble.join('\n')}

## 폴더 안의 파일

${files.join('\n')}

## 만든 곳과 사용 조건

- **만든 곳:** Coding Agent Kickstart <${SITE_URL}> (개인이 만든 비공식 도구이며 Anthropic·OpenAI와 관계없습니다)
- **문의:** <${REPOSITORY_URL}>
- **사용 조건:** ${USE_TERMS}
- **확인한 환경:** ${CHECKED[config.os]}
`;
}

export function agentDocument(agent){
  return `# ${agent.id} 담당 — ${agent.roleName}\n\n${line(agent.roleDocument)}`;
}

/** The project description. While empty it carries the marker and the setup steps the chosen agent
 * follows; that agent rewrites the whole file, so the steps leave with the marker. Sections an agent
 * added before setup (a template's commands, when the user skipped setup) stay. */
export function projectContextDocument(config){
  const {name,context}=config.project,multi=config.agents.length>1;
  if(context)return `# 프로젝트 설명\n\n- 프로젝트: ${name}\n\n${line(context)}`;
  const who=multi?'`./workflow`를 실행할 때 고른 정리 담당':'A 담당';
  const finish=multi
    ?`다 썼으면 사용자에게 CLI를 종료하라고 안내하세요(${QUIT}). 종료하면 담당 창들이 열립니다.`
    :'다 썼으면 `AGENTS.md`의 시작 절차대로 역할을 요약하고 기다리세요.';
  return `${CONTEXT_MARKER}
# 프로젝트 설명

- 프로젝트: ${name}

아직 비어 있습니다. 아래 "정리 방법"은 ${who}만 따릅니다.

## 정리 방법

1. 사용자에게 다음을 하나씩 물으세요. 이미 아는 내용(이 파일에 이미 있는 절 포함)은 다시 묻지 말고 맞는지만 확인하세요. ${LANGUAGE}
   - 목적: 무엇을 왜 만드는지
   - 사용자: 누가 쓰는지
   - 핵심 기능
   - 기술 스택·플랫폼
   - 제약: 일정, 성능, 보안, 지켜야 할 규칙 등
   - 현재 상태: 처음 시작하는지, 이미 있는 코드나 문서가 있는지
   - 실행·검증 명령: 빌드·시험·실행 명령
2. 정리한 내용을 짧게 요약해 보여 주고 맞는지 확인받으세요. 고칠 점이 있으면 반영해 다시 확인받습니다.
3. 확인받은 내용으로 이 파일(\`.workflow/PROJECT_CONTEXT.md\`)을 통째로 다시 쓰세요.
   - 제목은 \`# 프로젝트 설명\`이고, 그 아래에 ${TOPICS}을 절로 나눠 분명하게 씁니다. 절 제목은 항목 이름 그대로입니다(예: \`## 실행·검증 명령\`). 모르는 항목은 "미정"으로 둡니다. 단, 실행·검증 명령을 모르면 그 절은 쓰지 않습니다(담당이 일하며 찾아 더합니다).
   - 첫 줄의 표식, "아직 비어 있습니다"로 시작하는 문단과 이 "정리 방법"은 남기지 마세요. 표식을 설명 안에 인용하지도 마세요. 표식이 파일 어디에든 있으면 아직 비어 있는 것으로 봅니다.
   - 그 밖에 이 파일에 이미 있는 절(예: 정리 전에 담당이 더한 \`## 실행·검증 명령\`)은 빠뜨리지 말고 확인받은 대로 남기세요. 위 항목과 이름이 같은 절이면 그 절에 담습니다.
   - 파일은 UTF-8로 저장하세요.${hasSnapshot(config)?' Windows의 Codex라면 '+SHELL_WRITE:''}
4. 구현하거나, 빌드·시험을 실행하거나, 이 파일 말고 다른 파일을 만들거나 고치지 마세요.
5. ${finish}
`;
}
