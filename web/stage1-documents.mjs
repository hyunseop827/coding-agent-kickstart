import {CONTEXT_MARKER,CLI_LABELS,OS_LABELS} from './stage1-config.mjs';

/** Korean Markdown placed in the stage-1 ZIP. Every generator takes the resolved configuration
 * (resolveStage1). User text appears here only, never in a launcher script. */

export const OPTIONAL_ROOT_DOCUMENTS=Object.freeze(['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md']);
/** .workflow-relative documents an agent reads, in reading order (its Windows Codex snapshot lists them the same way). */
export const windowDocuments=id=>['START-'+id+'.md','PROJECT_CONTEXT.md','WORKFLOW.md','agents/'+id+'.md'];
export const setupDocuments=()=>['CONTEXT-SETUP.md','PROJECT_CONTEXT.md','WORKFLOW.md'];

const line=text=>text.endsWith('\n')?text:text+'\n';
const cell=text=>text.replaceAll('\\','\\\\').replaceAll('|','\\|');
const idList=config=>config.agents.map(agent=>agent.id).join('·');
const cliList=config=>[...new Set(config.agents.map(agent=>agent.cli))].map(cli=>CLI_LABELS[cli]).join(', ');
const code=text=>text.includes('`')?text:'`'+text+'`';
const snapshotAgent=(config,agent)=>config.os==='windows'&&agent.cli==='codex';
const QUIT='Claude Code는 `/exit`, Codex는 `/quit`';
const rootList=OPTIONAL_ROOT_DOCUMENTS.map(name=>'`'+name+'`').join(', ');
const TOPICS='목적, 사용자, 핵심 기능, 기술 스택·플랫폼, 제약, 현재 상태';
const SHELL_WRITE='셸 명령(Set-Content, Out-File, >)으로 쓰지 말고 파일 편집 도구(apply_patch)로 쓰세요.';
const UTF8_READ='`Get-Content -Raw -Encoding UTF8`처럼 UTF-8로 읽으세요';
// How Windows Codex reads its snapshot: the same guards as its first prompt (stage1-prompts.mjs). The
// escaped copy is several times the size of the documents, so it may be read by line range.
const SNAPSHOT_READ='문서마다 `lines`에 원래 문서의 줄이 차례로 한 줄씩 들어 있습니다(500자가 넘는 줄은 나뉘어 다음 항목으로 이어집니다). 읽기 전용 명령으로 읽고, 이스케이프된 글을 그대로 그 문서들로 읽으세요. 출력이 길어 중간이 잘리면 남은 부분을 줄 범위로 나눠 읽으세요(예: `Get-Content <파일> | Select-Object -Skip 30 -First 30`). 다른 명령(ConvertFrom-Json 등)으로 바꾸지 마세요(바꾼 한국어는 PowerShell 출력에서 깨질 수 있습니다). 읽기용 도우미 스크립트·임시 파일·문서를 바꾼 사본을 만들지 말고, 셸·시스템 인코딩 설정도 바꾸지 마세요. 한국어 `.md` 파일을 셸 명령으로 직접 읽지 마세요(Windows PowerShell 5.1은 UTF-8 문서를 잘못 읽을 수 있습니다).';
const LANGUAGE='사용자에게는 이 문서와 같은 언어(한국어)로 답하세요.';

function agentTable(config){
  return '| ID | 역할 이름 | CLI | 모델 |\n| --- | --- | --- | --- |\n'+config.agents.map(agent=>`| ${agent.id} | ${cell(agent.roleName)} | ${CLI_LABELS[agent.cli]} | ${agent.model?cell(agent.model):'CLI 기본값'} |`).join('\n')+'\n';
}

export function readmeDocument(config){
  const mac=config.os==='macos',multi=config.agents.length>1,folder=config.folderName;
  const open=mac
    ?'Terminal 앱을 열고 이 폴더로 이동합니다. `cd `(끝에 공백 하나)를 입력하고 Finder에서 이 폴더를 Terminal 창으로 끌어다 놓은 뒤 Return을 누르면 됩니다.'
    :'이 폴더에서 PowerShell을 엽니다. 탐색기에서 이 폴더를 열고 빈 곳을 오른쪽 클릭해 "터미널에서 열기"를 고르거나, 주소 표시줄에 `powershell`을 입력하고 Enter를 누르면 됩니다.';
  const run=mac?'다음 명령을 실행합니다.\n\n   ```sh\n   ./workflow\n   ```'
    :'다음 명령을 실행합니다(PowerShell).\n\n   ```powershell\n   ./workflow\n   ```\n\n   cmd(명령 프롬프트)에서는 `workflow`를 입력합니다.';
  const context=multi
    ?'`.workflow/PROJECT_CONTEXT.md`가 비어 있으면 `누구와 정리할까요?`를 묻습니다. 설정한 담당 중에서 고르고, Enter만 누르면 A입니다. 고른 담당이 **지금 터미널에서** 프로젝트에 대해 질문하고 `.workflow/PROJECT_CONTEXT.md`를 씁니다. 정리가 끝나면 그 CLI를 종료하세요('+QUIT+'). 그러면 다음 단계로 넘어갑니다. 문서가 여전히 비어 있으면 `프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`를 묻습니다. 설명이 이미 있으면 이 단계는 건너뜁니다.'
    :'`.workflow/PROJECT_CONTEXT.md`가 비어 있어도 따로 묻지 않습니다. 창에서 시작한 A 담당이 먼저 프로젝트에 대해 질문하고 설명을 정리합니다.';
  const windows=mac?'새 Terminal 창':'새 창(Windows 기본 터미널)';
  const gitMissing=mac?'Git이 없으면 `xcode-select --install`로 Command Line Tools를 설치하면 Git도 함께 설치됩니다.':'Git이 없으면 Git for Windows를 설치하세요.';
  const reopen=mac?'새 Terminal 창':'새 PowerShell 창';
  const trouble=mac?[
    '- **CLI를 찾지 못한다고 할 때:** 각 CLI의 공식 안내에 따라 설치하고 로그인한 뒤 '+reopen+'에서 다시 `./workflow`를 실행하세요. `claude --version` 또는 `codex --version`으로 설치를 확인할 수 있습니다. 이 명령은 되는데 찾지 못한다고 하면 셸 별칭(alias)으로만 등록된 경우입니다. 실행기는 별칭을 보지 않고 PATH에서만 찾으므로(Claude Code는 `~/.local/bin/claude`, `~/.claude/local/claude`도 봅니다) 실행 파일이 있는 폴더를 PATH에 넣으세요.',
    '- **`permission denied`가 나올 때:** 압축을 푼 도구가 실행 권한을 남기지 않은 경우입니다. `sh workflow`로 실행하거나, `chmod +x workflow`를 한 번 실행한 뒤 `./workflow`를 실행하세요.',
    '- **Terminal이 폴더 접근 권한을 물을 때:** 문서·데스크탑·다운로드 폴더 아래에서 실행하면 macOS가 Terminal이 그 폴더의 파일에 접근해도 되는지 묻는 창을 띄울 수 있습니다. 허용을 누르세요. 거부했다면 시스템 설정 → 개인정보 보호 및 보안 → 파일 및 폴더에서 Terminal을 허용한 뒤 다시 실행하세요.',
    '- **다른 OS용 ZIP이라고 할 때:** 웹에서 개발 OS를 다시 골라 ZIP을 새로 받으세요.',
  ]:[
    '- **CLI를 찾지 못한다고 할 때:** 각 CLI의 공식 안내에 따라 설치하고 로그인한 뒤 '+reopen+'에서 다시 `./workflow`를 실행하세요. `claude --version` 또는 `codex --version`으로 설치를 확인할 수 있습니다.',
    '- **PowerShell에서 `./workflow`가 실행되지 않을 때:** `.\\workflow.cmd`를 실행하세요. cmd에서는 `workflow`입니다. 폴더 경로에 `%`가 들어 있으면 PowerShell에서는 둘 다 실행되지 않을 수 있으니 cmd(명령 프롬프트)에서 `workflow`를 실행하세요.',
    '- **폴더가 한 겹 더 생겼을 때:** 탐색기의 "압축 풀기"는 '+code(folder+'\\'+folder)+'처럼 바깥 폴더를 하나 더 만들 수 있습니다. 그때는 `workflow.cmd`가 들어 있는 안쪽 '+code(folder)+' 폴더에서 실행하세요.',
    '- **폴더 경로에 `[` 또는 `]`가 있다고 멈출 때:** Windows PowerShell 5.1은 실행기 경로의 `[ ]`를 와일드카드로 읽어 실행기를 찾지 못하거나 이름이 비슷한 다른 폴더의 실행기를 실행할 수 있어서, `workflow`가 PowerShell을 부르기 전에 멈춥니다. 바깥 폴더까지 포함한 경로에 `[ ]`가 없는 곳으로 이 폴더를 옮긴 뒤 다시 실행하세요.',
    '- **폴더 경로가 `\\\\`로 시작한다고 멈출 때:** 네트워크 공유(`\\\\서버\\공유\\…`, 회사에서 문서 폴더를 공유로 옮겨 둔 경우 포함)나 WSL 폴더(`\\\\wsl.localhost\\…`)는 cmd가 현재 폴더로 쓸 수 없어 실행할 수 없습니다. `C:\\work`처럼 드라이브 문자로 시작하는 폴더로 이 폴더를 옮기거나, 그 공유를 네트워크 드라이브(예: `Z:`)로 연결한 뒤 그 드라이브의 폴더에서 다시 실행하세요.',
    '- **압축 파일 안에서 바로 실행했을 때:** ZIP을 연 상태로는 실행되지 않습니다. 먼저 "압축 풀기"로 푼 뒤 그 폴더에서 실행하세요.',
    '- **다른 OS용 ZIP이라고 할 때:** 웹에서 개발 OS를 다시 골라 ZIP을 새로 받으세요.',
  ];
  const files=mac?[
    '- `workflow` — 실행기(`./workflow`)',
    '- `workflow.cmd` — Windows에서 실행하면 이 ZIP이 macOS용이라고 안내합니다',
  ]:[
    '- `workflow.cmd` — 실행 진입 파일(PowerShell `./workflow`, cmd `workflow`)',
    '- `.workflow/start/launch.ps1` — 실행기 본체',
    '- `workflow` — Git Bash에서 실행하면 `workflow.cmd`로 넘깁니다',
  ];
  return `# ${config.project.name} — 작업 폴더 안내 (${OS_LABELS[config.os]})

이 폴더는 웹에서 설정해 받은 ${OS_LABELS[config.os]}용 작업 폴더입니다. 압축을 풀면 생긴 이 폴더(${code(folder)})가 곧 프로젝트 폴더입니다. 명령 하나(\`./workflow\`)로 담당마다 ${windows}이 열리고, 각 창에서 설정한 CLI가 자기 문서를 읽고 시작합니다. 미리 필요한 것은 설정한 CLI(${cliList(config)})의 설치와 로그인뿐입니다.

## 담당

${agentTable(config)}
## 시작하기

1. ${open}
2. ${run}
3. 창을 열기 전에 차례로 확인합니다.
   1. **OS:** 이 ZIP이 ${OS_LABELS[config.os]}용인지 확인합니다. 다른 OS에서 실행하면 맞는 ZIP을 받으라고 안내하고 멈춥니다.
   2. **CLI:** 설정한 CLI(${cliList(config)})가 설치되어 있는지 확인합니다. 없으면 무엇이 없는지 알려 주고 창을 열지 않습니다.
   3. **Git:** Git이 있고 이 폴더가 아직 Git 저장소가 아니면 \`Git 저장소로 만들까요? (git init) [Y/n]\`를 묻습니다. 거절하면 다음부터 묻지 않습니다. Git이 없으면 한 줄 안내만 하고 계속합니다.
   4. **프로젝트 설명:** ${context}
4. 담당 수만큼 ${windows}이 한 번에 열리고, 각 창에서 설정한 CLI가 웹에서 고른 모델로 시작합니다. 각 담당은 자기 문서를 읽고 이해한 역할을 짧게 요약한 뒤 요청을 기다립니다. 처음 여는 폴더라면 CLI가 먼저 폴더를 신뢰할지, 로그인할지, 명령을 실행해도 되는지 물을 수 있습니다. 그 창(정리 단계에서는 지금 터미널)에서 답하면 담당이 문서를 읽기 시작합니다. Claude Code의 폴더 신뢰 화면은 기본 선택이 \`No, exit\`이라 Enter만 누르면 종료됩니다. 화살표로 \`Yes, I trust this folder\`를 고른 뒤 Enter를 누르세요.

\`./workflow\`를 다시 실행하면 창이 새로 열립니다.

## Git

Git 저장소로 만들지 않아도 담당들은 일할 수 있습니다. 나중에 Git을 쓰려면 이 폴더에서 \`git init\`을 실행하세요. ${gitMissing} \`.workflow/runtime/\`은 실행할 때 만들어지는 파일이라 \`.workflow/.gitignore\`로 Git에서 뺍니다.

## 담당과 일하기

각 담당에게는 그 담당의 창에서 직접 요청하세요. 담당은 자기 역할 문서(\`.workflow/agents/<ID>.md\`)와 공통 문서(\`.workflow/WORKFLOW.md\`, \`.workflow/PROJECT_CONTEXT.md\`)를 따릅니다.
${multi?`
## 담당끼리 주고받기

담당끼리는 직접 연결되어 있지 않습니다. 한 담당이 다른 담당에게 넘길 내용을 짧게 정리해 주면, 그 내용을 복사해 받을 담당의 창에 붙여 넣으세요.
`:''}
## 모델 바꾸기

시작할 때 쓰는 모델은 웹에서 고른 값입니다(비워 두면 CLI 기본값). 쓰는 중에 바꾸려면 그 창의 CLI 안에서 \`/model\`을 입력하세요.

## 설정 바꾸기

담당 수·CLI·모델·역할 같은 설정을 바꾸려면 웹에서 다시 설정해 ZIP을 새로 받으세요.

## 문제 해결

${trouble.join('\n')}

## 폴더 안의 파일

${files.join('\n')}
- \`README-workflow.md\` — 이 안내
- \`.workflow/\` — 담당 문서와 설정(자세한 내용은 \`.workflow/WORKFLOW.md\`)
`;
}

// What .workflow/start/ holds: launch.ps1 on Windows, menu.txt with two or three agents.
function startRow(config){
  const multi=config.agents.length>1;
  if(config.os==='windows')return [['`.workflow/start/`',multi?'실행기(`launch.ps1`)와 정리 담당 메뉴(`menu.txt`)':'실행기(`launch.ps1`)']];
  return multi?[['`.workflow/start/`','정리 담당 메뉴(`menu.txt`)']]:[];
}

export function workflowDocument(config){
  const multi=config.agents.length>1,{workflow}=config;
  const files=[
    ['`.workflow/PROJECT_CONTEXT.md`','프로젝트 설명(모든 담당이 읽음)'],
    ['`.workflow/WORKFLOW.md`','이 문서'],
    ['`.workflow/agents/<ID>.md`','담당별 역할 문서'],
    ['`.workflow/START-<ID>.md`','담당별 시작 안내'],
    ...(multi?[['`.workflow/CONTEXT-SETUP.md`','프로젝트 설명 정리 안내']]:[]),
    ['`.workflow/project.json`','웹에서 고른 설정(참고용)'],
    ...startRow(config),
    ['`.workflow/runtime/`','실행할 때 만들어지는 파일(Git에서 제외)'],
    ['`README-workflow.md`','사용 안내'],
  ];
  const exchange=multi
    ?'## 담당끼리 주고받기 (수동)\n\n담당끼리는 직접 연결되어 있지 않습니다. 다른 담당에게 넘길 내용이 생기면 짧게 정리해 사용자에게 보여 주고, 그 내용을 받을 담당의 창에 옮겨 달라고 사용자에게 부탁하세요. 다른 담당의 CLI(claude, codex)를 직접 실행하거나 다른 담당의 일을 대신하지 마세요.\n'
    :'## 다른 CLI\n\n이 구성의 담당은 A 한 명입니다. 다른 CLI(claude, codex)를 직접 실행해 일을 나누지 마세요.\n';
  return `# 작업 방식

- 프로젝트: ${config.project.name}
- 작업 방식: ${workflow.templateName?'템플릿 — '+workflow.templateName:'직접 작성'}
- 개발 OS: ${OS_LABELS[config.os]}

## 담당

${agentTable(config)}
${multi?`담당 ${config.agents.length}명(${idList(config)})이 각자 다른 창에서 일합니다. `:''}각 담당은 자기 역할 문서(\`.workflow/agents/<ID>.md\`)를 따르고, 다른 담당의 역할 문서를 자기 규칙으로 쓰지 않습니다. 모델은 각 CLI 안에서 \`/model\`로 바꿀 수 있습니다.
${workflow.commonInstructions?`
## 공통 지침

${line(workflow.commonInstructions)}`:''}
${exchange}
## 프로젝트 설명

\`.workflow/PROJECT_CONTEXT.md\`가 지금의 프로젝트 설명입니다. 새 작업을 받을 때마다 다시 읽으세요.

## 파일

| 경로 | 내용 |
| --- | --- |
${files.map(([file,text])=>`| ${file} | ${text} |`).join('\n')}
`;
}

export function agentDocument(config,agent){
  return `# ${agent.id} 담당 — ${agent.roleName}\n\n${line(agent.roleDocument)}`;
}

function readingNote(config,agent){
  if(agent.cli==='claude')return '문서는 Read 도구로 읽으세요. 셸 명령(cat, Get-Content 등)으로 읽지 마세요. 없는 파일은 건너뜁니다.';
  if(!snapshotAgent(config,agent))return '다음 문서를 차례로 읽으세요. 없는 파일은 건너뜁니다.';
  return `당신의 문서는 \`.workflow/runtime/context/${agent.id}.json\`에 들어 있습니다. 이 파일은 이 안내와 아래 문서(있는 것만)를 ASCII로 이스케이프한 JSON입니다. ${SNAPSHOT_READ} 다시 읽어야 하면 PowerShell에서 \`./workflow context ${agent.id}\`를 실행해 사본을 새로 만든 뒤 그 JSON을 다시 읽으세요. 사본이 없어 이 안내를 \`.md\`로 직접 받았다면 문서를 ${UTF8_READ}.`;
}

export function startDocument(config,agent){
  const multi=config.agents.length>1,snapshot=snapshotAgent(config,agent);
  const write='파일은 UTF-8로 저장하세요.'+(snapshot?' '+SHELL_WRITE:'');
  const empty=multi
    ?`사용자에게 프로젝트 설명이 아직 정리되지 않았다고 알리세요. 지금 열린 담당 창들을 닫고 터미널에서 \`./workflow\`를 다시 실행하면 설명을 정리할 담당을 고를 수 있다고 권한 뒤 기다리세요. 직접 정리하지 마세요. 사용자가 그대로 진행하자고 하면 4로 넘어갑니다.`
    :`당신이 유일한 담당이므로 먼저 설명을 정리합니다.

1. 사용자에게 ${TOPICS}를 차례로 물으세요. 기존 문서에 이미 있는 내용은 다시 묻지 말고 맞는지만 확인하세요.
2. 정리한 내용을 짧게 요약해 맞는지 확인받으세요.
3. 확인받은 내용으로 \`.workflow/PROJECT_CONTEXT.md\`를 다시 쓰세요. 표식은 파일 어디에도 남기지 말고(설명 안에 인용하지도 마세요), ${TOPICS}를 절로 나눠 분명하게 씁니다. ${write}
4. 그다음 4로 넘어갑니다.`;
  // A Windows Codex agent cannot tell from the escaped copy whether the .md files changed, so it always refreshes it.
  const later=[
    snapshot?`- 새 작업을 받을 때마다 PowerShell에서 \`./workflow context ${agent.id}\`로 사본을 새로 만든 뒤 \`.workflow/runtime/context/${agent.id}.json\`을 다시 읽으세요(\`.workflow/PROJECT_CONTEXT.md\`가 들어 있습니다).`
      :'- 새 작업을 받을 때마다 `.workflow/PROJECT_CONTEXT.md`를 다시 읽으세요.',
    ...(multi?['- 다른 담당에게 넘길 내용은 짧게 정리해 사용자에게 보여 주고, 그 담당의 창에 옮겨 달라고 부탁하세요. 다른 담당의 CLI를 직접 실행하지 마세요.']:[]),
  ];
  return `# 시작 안내 — ${agent.id} 담당

- 프로젝트: ${config.project.name}
- 담당 ID: ${agent.id}
- 역할 이름: ${agent.roleName}
- CLI: ${CLI_LABELS[agent.cli]}

당신은 이 프로젝트의 ${agent.id} 담당입니다. ${multi?`이 프로젝트에는 담당 ${config.agents.length}명(${idList(config)})이 각자 다른 창에서 일합니다.`:'이 프로젝트의 담당은 당신 한 명입니다.'}

## 1. 문서 읽기

${readingNote(config,agent)}

1. \`.workflow/PROJECT_CONTEXT.md\` — 프로젝트 설명
2. \`.workflow/WORKFLOW.md\` — 담당 구성과 함께 일하는 규칙
3. \`.workflow/agents/${agent.id}.md\` — 당신의 역할 문서
4. 프로젝트 루트의 ${rootList} — 있는 것만 읽고, 적용되는 지침을 확인하세요.

## 2. 시작할 때는 읽기만 합니다

지금은 시작 단계입니다. 문서와 파일을 읽기만 하세요. 구현, 파일 수정, 테스트 실행, 브랜치 만들기는 하지 마세요. 역할 문서에 작업 절차가 있어도 사용자가 요청할 때 시작합니다.${multi?'':' 아래 3의 프로젝트 설명 정리만 예외입니다.'}

## 3. 프로젝트 설명이 비어 있을 때

\`.workflow/PROJECT_CONTEXT.md\`에 \`${CONTEXT_MARKER}\` 표식이 있으면(어느 줄에 있든) 프로젝트 설명이 아직 정리되지 않은 것입니다. 표식이 없으면 4로 넘어갑니다.

${empty}

## 4. 요약하고 기다리기

읽은 내용으로 이해한 역할을 짧게 요약하고, 사용자의 요청을 기다리세요. 다음 할 일을 스스로 정해 시작하지 마세요. ${LANGUAGE}

## 이후

${later.join('\n')}
`;
}

export function projectContextDocument(config){
  const {name,context}=config.project;
  if(context)return `# 프로젝트 설명\n\n- 프로젝트: ${name}\n\n${line(context)}`;
  const who=config.agents.length>1?'`./workflow`를 실행할 때 고른 정리 담당이':'A 담당이 시작하면서';
  return `${CONTEXT_MARKER}\n# 프로젝트 설명\n\n- 프로젝트: ${name}\n\n아직 정리되지 않았습니다. ${who} 사용자와 대화해 이 파일을 다시 씁니다. 다시 쓸 때 첫 줄의 표식은 지웁니다.\n`;
}

/** Only for two or three agents: the setup agent the user picks runs in the current terminal. */
export function contextSetupDocument(config){
  const claude=config.agents.some(agent=>agent.cli==='claude'),snapshot=config.agents.some(agent=>snapshotAgent(config,agent));
  const notes=[
    ...(claude?['- Claude Code라면 문서는 Read 도구로 읽으세요. 셸 명령으로 읽지 마세요.']:[]),
    ...(snapshot?['- Windows의 Codex라면 이 안내와 아래 문서(있는 것만)는 `.workflow/runtime/context/setup-<당신의 ID>.json`에 ASCII로 이스케이프한 JSON으로 들어 있습니다. '+SNAPSHOT_READ+' 사본이 없어 이 안내를 `.md`로 직접 받았다면 문서를 '+UTF8_READ+'.']:[]),
    '- 없는 파일은 건너뜁니다.',
  ];
  return `# 프로젝트 설명 정리 안내

당신은 이 프로젝트의 정리 담당입니다. 사용자가 고른 담당으로, 사용자가 지금 쓰는 터미널에서 실행되었습니다. 이 정리가 끝나야 담당 창들이 열립니다. 지금 할 일은 프로젝트 설명 정리뿐입니다.

## 1. 기존 문서 읽기

${notes.join('\n')}

1. \`.workflow/PROJECT_CONTEXT.md\` — 지금의 프로젝트 설명(아직 비어 있음)
2. \`.workflow/WORKFLOW.md\` — 담당 구성
3. 프로젝트 루트의 ${rootList} — 있는 것만

## 2. 사용자에게 묻기

다음을 하나씩 물으세요. 문서에 이미 있는 내용은 다시 묻지 말고 맞는지만 확인하세요. ${LANGUAGE}

- 목적: 무엇을 왜 만드는지
- 사용자: 누가 쓰는지
- 핵심 기능
- 기술 스택·플랫폼
- 제약: 일정, 성능, 보안, 지켜야 할 규칙 등
- 현재 상태: 처음 시작하는지, 이미 있는 코드나 문서가 있는지

## 3. 요약 확인

정리한 내용을 짧게 요약해 보여 주고 맞는지 확인받으세요. 고칠 점이 있으면 반영해 다시 확인받습니다.

## 4. PROJECT_CONTEXT.md 다시 쓰기

확인받은 내용으로 \`.workflow/PROJECT_CONTEXT.md\`를 다시 쓰세요.

- 첫 줄의 \`${CONTEXT_MARKER}\` 표식은 파일 어디에도 남기지 마세요(설명 안에 인용하지도 마세요). 표식이 파일 어디에든 있으면 아직 정리되지 않은 것으로 봅니다.
- 제목 아래에 ${TOPICS}를 절로 나눠 분명하게 씁니다. 모르는 항목은 "미정"으로 둡니다.
- 파일은 UTF-8로 저장하세요.${snapshot?' Windows의 Codex라면 '+SHELL_WRITE:''}

구현하거나, 이 파일 말고 다른 파일을 만들거나 고치지 마세요.

## 5. 마치기

다 썼으면 사용자에게 CLI를 종료하라고 안내하세요(${QUIT}). 종료하면 담당 창들이 열립니다.
`;
}
