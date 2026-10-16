# 1단계 설계 — Node 없는 시작과 1~3명 구성 (2026-10-16)

이 문서는 2026-10-16 사용자와 합의한 1단계 요구사항과 그 구현 설계입니다. 구현·시험·리뷰는 이 문서를 기준으로 합니다. 문서와 코드가 다르면 문서를 먼저 고치고 이유를 적습니다.

## 1. 목표

웹에서 설정한 내용을 ZIP으로 받고, **명령 하나로 각 에이전트가 켜져서 자기 문서를 전부 읽고 시작**하게 합니다. 사용자에게 Node.js는 필요 없고, 쓰려는 CLI(Claude Code, Codex CLI)의 설치·로그인만 필요합니다.

## 2. 요구사항 (사용자 합의)

### 2.1 웹 흐름

| 단계 | 내용 |
| --- | --- |
| 1 | 웹사이트 접속 |
| 2 | **개발 OS 선택:** macOS / Windows. Linux는 "준비 중"으로 보이되 선택할 수 없음. 기본 선택 없음(필수) |
| 3 | **프로젝트 이름**(필수, ZIP 루트 폴더 이름) + **프로젝트 설명**(선택. 비우면 실행 때 정리) |
| 4 | **작업 방식:** 템플릿 선택 또는 직접 작성 |
| 5 | **담당 설정:** 4에서 정해진 수만큼만 칸 표시. 담당마다 CLI(Claude Code / Codex)와 모델. ID는 A·B·C 고정 |
| 6 | **ZIP 다운로드:** `<폴더 이름>/` 폴더째 압축 |

4번 세부:

| 구분 | 템플릿 | 직접 작성 |
| --- | --- | --- |
| 담당 수 | 템플릿이 정함(1·2·3 중 하나) | 사용자가 1·2·3 중 선택 |
| 역할 이름·역할 문서 | 템플릿이 제공, **수정 불가**(화면에서 읽기만) | 담당마다 짧은 역할 이름(필수)과 역할 문서(필수) 작성 |
| 공통 지침 | 템플릿이 제공(있으면), 수정 불가 | 선택 입력 |
| 목록 | 지금은 **빈 목록**으로 배포(내용은 사용자가 나중에 추가). 빈 목록이면 "등록된 템플릿이 아직 없습니다" 안내 | — |

### 2.2 실행 흐름

1. 압축을 풀면 생기는 `<폴더 이름>/`이 곧 프로젝트 폴더입니다. 기존 프로젝트에 붙이는 경우는 없다고 가정하고 안내하지 않습니다.
2. 그 폴더의 터미널에서 **명령 하나**: `./workflow` (macOS zsh·bash, Windows PowerShell 공통). Windows cmd에서는 `workflow`.
3. 창을 열기 전에 차례로 확인합니다.
   1. **OS 확인:** 다른 OS용 ZIP이면 "이 ZIP은 ○○용입니다. 웹에서 ○○를 골라 다시 받으세요"를 보여 주고 멈춤.
   2. **CLI 설치 확인:** 설정한 CLI가 없으면 무엇이 없는지 알려 주고, 창을 열지 않고 멈춤.
   3. **Git 저장소 확인:** Git이 있고 아직 저장소가 아니면 `Git 저장소로 만들까요? (git init) [Y/n]`. 거절하면 다음부터 묻지 않음. Git이 없으면 한 줄 안내만 하고 계속.
   4. **프로젝트 설명 확인:** 비어 있고 담당이 2~3명이면 "누구와 정리할까요?"를 묻고(보기는 설정한 담당만, Enter=A), 고른 담당이 **지금 터미널에서** 질문하고 `.workflow/PROJECT_CONTEXT.md`를 작성. 그 CLI를 종료하면 다음 단계로. 문서가 여전히 비어 있으면 "그대로 열까요? [y/N]". 담당이 1명이면 묻지 않고 그 담당이 시작하자마자 정리부터 함.
   5. **창 열기:** 담당 수만큼 새 창(macOS: 기본 Terminal, Windows: 기본 터미널)을 한 번에 열고, 각 창에서 설정한 CLI가 웹에서 고른 모델과 첫 지시로 시작.
4. 각 담당은 첫 지시에 따라 자기 문서를 읽고, 이해한 역할을 짧게 요약한 뒤 사용자의 요청을 기다립니다.
5. 담당끼리 주고받기는 **수동**입니다. 담당이 다른 담당에게 넘길 내용을 짧게 정리하면 사용자가 그 창에 옮깁니다.

### 2.3 지킬 조건

- macOS와 Windows를 **동시에** 지원합니다(Windows를 미루지 않음).
- 더블클릭이 아니라 터미널 명령으로 실행합니다(보안 경고를 피하기 위해).
- 모델은 웹에서만 고릅니다. 시작할 때 묻지 않고, 바꾸려면 CLI 안에서 `/model`.
- 사용자 프로젝트의 `CLAUDE.md`, `AGENTS.md` 같은 파일을 만들거나 덮어쓰지 않습니다.
- 담당은 A/B 고정이 아니라 목록(최대 3개)으로 다룹니다.
- **2단계 코드와 2단계 ZIP은 바꾸지 않습니다.** `tests/mvp1-zip-text.test.mjs`의 `STAGE_TWO_DIGESTS`는 그대로 통과해야 합니다.

### 2.4 1단계에서 빼는 것

Linux 실행, 자동 인계·서브에이전트·MCP, 인계 노트 형식, 작업 현황·웹 기록, 템플릿 내용, 터미널 앱별 창 열기(Ghostty·iTerm2), 시작할 때 모델 묻기, 여러 작업 방식 저장, 구성 백업·불러오기, 기존 프로젝트에 붙이기 안내.

## 3. 구조

### 3.1 2단계와의 경계

- 1단계 코드는 모두 새 모듈 `web/stage1-*.mjs`에 둡니다. 이 모듈들은 `package.mjs`, `builder-state.mjs`, `export-config.mjs`, `handoff-*.mjs`, `*-template.mjs`를 **import하지 않습니다.** 반대로 그 모듈들도 `stage1-*`를 import하지 않습니다(시험으로 고정).
- `package.mjs`의 `normalizeConfig`·`validateConfig`·`createDefaults`·`createZip`, 모든 `*-template.mjs`, `handoff-*.mjs`는 **한 글자도 바꾸지 않습니다.** 앞의 두 함수는 `Function#toString`으로 2단계 ZIP에 들어갑니다.
- 기존 생성기 화면(`index.html` + `app.mjs`)은 `web/stage2-builder.html`로 **그대로 옮겨 보관**합니다(내용 바이트 동일). 2단계 포터블 서버는 `web/`를 직접 서빙하므로 이 파일로 예전 화면을 열 수 있습니다. 공개 배포(`dist/`)에서는 `scripts/export-static.mjs`가 이 파일을 제외합니다.
- `web/index.html`은 새 1단계 화면이 되고 `web/stage1-app.mjs`만 불러옵니다.

### 3.2 새 모듈

| 모듈 | 내용 |
| --- | --- |
| `stage1-config.mjs` | 상태 형식, 기본값, 정규화(초안 허용), 다운로드 검증, 템플릿 반영(`resolveStage1`), 폴더 이름 규칙 |
| `stage1-templates.mjs` | `STAGE1_TEMPLATES`(지금은 빈 배열)와 템플릿 형식 검증 |
| `stage1-zip.mjs` | ZIP 작성기. `package.mjs`의 `createZip`과 같은 바이트 규칙에 **파일별 선택 `mode`**(Unix 권한)만 추가 |
| `stage1-documents.mjs` | ZIP 안 Markdown 문서 생성(README, WORKFLOW, START, 역할 문서, PROJECT_CONTEXT, CONTEXT-SETUP) |
| `stage1-launcher-posix.mjs` | macOS `workflow`(POSIX sh)와, Windows ZIP용 sh 안내 스텁 |
| `stage1-launcher-windows.mjs` | Windows `workflow.cmd`, `.workflow/start/launch.ps1`, macOS ZIP용 `.cmd` 안내 스텁 |
| `stage1-package.mjs` | 위를 모아 파일 목록과 ZIP 생성 |
| `stage1-app.mjs` | 1단계 화면 컨트롤러 |

### 3.3 구성 형식

브라우저 저장 키는 `workflow-studio.stage1.v1`입니다. v1·v2 키(`workflow-studio.config.v1/v2`)는 **읽지도 쓰지도 지우지도 않습니다**(2단계 보관).

```js
// 화면 상태(저장 형식). 숨긴 담당 칸의 내용도 남겨 둠(담당 수를 다시 늘리면 복원).
{format:'workflow-studio.stage1', version:1,
 os:null|'macos'|'windows',
 project:{name:'', context:''},
 mode:'custom'|'template',
 templateId:null|string,
 agentCount:1|2|3,                 // 직접 작성일 때 담당 수
 commonInstructions:'',            // 직접 작성일 때 공통 지침(선택)
 agents:{A:{cli,model,roleName,roleDocument}, B:{...}, C:{...}}}
```

`resolveStage1(state, templates)`는 다운로드·미리보기·검증에 쓰는 확정 형식을 만듭니다.

```js
{format:'workflow-studio.stage1', version:1, os, project:{name,context}, folderName,
 workflow:{mode, templateId, templateName|null, commonInstructions},
 agents:[{id:'A', cli, model|null, roleName, roleDocument}, ...]}   // 길이 = 담당 수
```

- 템플릿 모드에서는 담당 수·역할 이름·역할 문서·공통 지침을 **템플릿에서만** 가져옵니다. 상태에 저장된 역할 값은 쓰지 않습니다.
- `.workflow/project.json`은 확정 형식을 담습니다(참고용. 실행기는 읽지 않음).

검증 규칙(오류 문구는 한국어, 순서는 화면 순서와 같음):

| 항목 | 규칙 |
| --- | --- |
| OS | `macos` 또는 `windows` 필수("개발 OS를 선택해주세요.") |
| 프로젝트 이름 | 필수. 폴더 이름 규칙(아래)을 통과해야 함 |
| 프로젝트 설명 | 0~100,000자 |
| 템플릿 | 템플릿 모드면 목록에 있는 id여야 함 |
| 담당 수 | 직접 작성이면 1~3 |
| 역할 이름 | 직접 작성이면 담당마다 1~40자, 한 줄, 제어문자 금지 |
| 역할 문서 | 직접 작성이면 담당마다 1~100,000자 |
| 공통 지침 | 0~100,000자 |
| CLI | `claude` 또는 `codex` |
| 모델 | 비우면 CLI 기본값. 있으면 `/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/` |

폴더 이름 규칙(`folderNameError(name)`): 앞뒤 공백 없이 1~64자(코드 포인트), `\ / : * ? " < > |`와 제어문자 금지, `.`으로 시작하거나 `.`·공백으로 끝나면 안 됨, Windows 예약 이름(`CON PRN AUX NUL COM1-9 LPT1-9`, 확장자가 붙은 형태 포함, 대소문자 무시) 금지. 고쳐 쓰지 않고 거부합니다. 한글은 허용합니다. ZIP 파일 이름은 `<폴더 이름>.zip`입니다.

### 3.4 템플릿 형식

```js
{id:'review-flow',            // /^[a-z][a-z0-9-]{0,63}$/
 name:'설계·구현·리뷰', description:'…',
 commonInstructions:'…',      // 선택
 agents:[{id:'A', roleName:'설계', roleDocument:'…'}, …]}   // 1~3명, id는 A부터 차례로
```

`validateTemplates`가 형식을 검사하고 `npm test`가 배포 목록 전체를 검사합니다(잘못된 템플릿은 배포를 막음). 화면은 템플릿 목록을 import로만 받습니다(CSP `connect-src 'none'`).

## 4. ZIP 내용

모든 경로는 `<폴더 이름>/`으로 시작합니다. 디렉터리 항목은 넣지 않습니다.

| 경로 | macOS ZIP | Windows ZIP |
| --- | --- | --- |
| `workflow` | **실행기**(POSIX sh, LF, mode 0755) | 안내 스텁(sh, 0755). Git Bash에서는 `workflow.cmd`로 넘기고, macOS·Linux에서는 "이 ZIP은 Windows용" 안내 |
| `workflow.cmd` | 안내 스텁("이 ZIP은 macOS용") | **진입 파일**(ASCII, CRLF) → PowerShell 5.1로 `launch.ps1` 실행 |
| `.workflow/start/launch.ps1` | 없음 | **실행기**(UTF-8 BOM, CRLF, 제한 언어 모드 친화) |
| `.workflow/start/menu.txt` | 담당 2명 이상일 때 | 담당 2명 이상일 때 |
| `README-workflow.md` | OS별 안내 | OS별 안내 |
| `.workflow/.gitignore` | `runtime/` | `runtime/` |
| `.workflow/project.json` | 확정 구성 | 확정 구성 |
| `.workflow/PROJECT_CONTEXT.md` | 설명 또는 빈 표식 | 설명 또는 빈 표식 |
| `.workflow/WORKFLOW.md` | 공통 문서 | 공통 문서 |
| `.workflow/agents/<X>.md` | 담당별 역할 문서 | 담당별 역할 문서 |
| `.workflow/START-<X>.md` | 담당별 시작 안내 | 담당별 시작 안내 |
| `.workflow/CONTEXT-SETUP.md` | 담당 2명 이상일 때 | 담당 2명 이상일 때 |

- `.mjs` 파일과 `workflow.mjs`는 하나도 없습니다.
- `workflow`만 Unix 권한 0755(중앙 디렉터리 version made by `0x0314`, external attributes `0o100755<<16`)를 기록합니다. 나머지 항목은 `package.mjs`의 `createZip`과 같은 바이트 규칙(made by 20, attrs 0)입니다. 같은 입력이면 같은 바이트입니다.
- **사용자가 쓴 문장(프로젝트 이름·설명, 역할 이름·문서, 공통 지침)은 sh·cmd·ps1 원문에 절대 넣지 않습니다.** 실행기 원문에 들어가는 구성 값은 검증된 토큰(담당 ID, CLI 종류, 모델 ID, 담당 수, 고정 ASCII 첫 지시)뿐입니다. 메뉴의 역할 이름은 `menu.txt`(데이터 파일)에서 읽어 그대로 출력만 합니다.
- 빈 프로젝트 설명 표식은 `PROJECT_CONTEXT.md` 첫 줄 `<!-- workflow-studio:context-empty -->`입니다. 실행기는 이 줄이 **한 줄 전체로** 있으면 비어 있다고 봅니다. 정리 담당은 파일을 다시 쓰면서 이 줄을 지웁니다.

## 5. 첫 지시(고정 ASCII)

첫 지시는 따옴표·`$`·백틱·`%`·`!`·`^`·`&`·`|`·`<`·`>`·`;`·`\`·줄바꿈이 없는 영어 한 줄입니다(셸 인용과 PowerShell 5.1 인자 전달에 안전). `-`로 시작하지 않습니다.

| 경우 | 첫 지시 |
| --- | --- |
| Claude Code (두 OS) | `Use your Read tool to read .workflow/START-A.md and follow its startup instructions. Read the files it lists with the Read tool, not with shell commands.` |
| Codex, macOS | `Read .workflow/START-B.md and follow its startup instructions.` |
| Codex, Windows | `Read .workflow/runtime/context/B.json first. It is ASCII-escaped JSON that holds your START document and the documents it lists. Decode it and follow the START document. Do not read the Korean .md files with shell commands.` |
| 정리 세션 | 위와 같은 형식으로 `.workflow/CONTEXT-SETUP.md`를 가리킴(Windows Codex는 `setup-<X>.json`) |

`<X>`는 해당 담당 ID로 바뀝니다. 모델이 있으면 `--model <ID>`를 앞에 붙입니다(Claude Code `claude --model`, Codex `codex --model`).

## 6. macOS 실행기 (`workflow`, POSIX sh)

- `#!/bin/sh`, LF, BOM 없음, UTF-8(한국어 안내 문구 허용). bash·zsh 전용 문법 금지(dash로 `sh -n` 통과).
- 외부 명령은 **이름으로** 부릅니다(`uname`, `open`, `git`, `xcode-select`, `claude`, `codex`). 시험이 PATH 스텁으로 바꿔 끼울 수 있게 하기 위해서입니다. 절대경로 호출 금지.
- 순서: 자기 위치로 `cd`(`pwd -P`) → 인자(`--dry-run`, `--help`) → OS 확인(`uname -s`: `Darwin`만 진행, `MINGW*|MSYS*|CYGWIN*`은 "이 ZIP은 macOS용", `Linux`는 "준비 중") → 필수 파일 확인 → CLI 확인(PATH, 없으면 `$HOME/.local/bin/claude`) → Git → 프로젝트 설명 → 창 열기.
- Git: `git`이 `/usr/bin/git`이고 `xcode-select -p`가 실패하면 Git이 없는 것으로 봅니다(Command Line Tools 설치 창이 뜨지 않게). 대화형 터미널(`[ -t 0 ]`)에서만 묻고, 거절하면 `.workflow/runtime/state/git-init-declined`를 남깁니다.
- 정리 세션은 현재 터미널에서 실행하고 끝날 때까지 기다립니다. 실행 중 `trap ':' INT`로 실행기 자신만 Ctrl+C에 살아남게 합니다(무시가 아니라 빈 처리기라서 자식 CLI는 기본 동작을 그대로 받음). 대화형 터미널이 아니면 정리 세션을 건너뜁니다.
- 창 열기: 담당마다 `.workflow/runtime/start/<X>.command`를 `printf`로 **새로 써서**(격리 속성 없음) `chmod 700` 후 `open -a Terminal <파일>`. osascript는 쓰지 않습니다(Apple Events 권한 창을 피함). `.command` 내용: 자기 위치에서 프로젝트 루트로 `cd`, 환경변수 정리, `exec '<CLI 절대경로>' [--model '<ID>'] '<첫 지시>'`. CLI 경로는 작은따옴표 인용 함수로 넣습니다.
- 환경변수 정리(창과 정리 세션 모두): `CLAUDECODE CLAUDE_CODE_MESSAGING_SOCKET CLAUDE_CODE_MESSAGING_TOKEN CODEX_SESSION_ID CODEX_THREAD_ID CODEX_APP_TOOLS_PIPE_PATH CODEX_INTERNAL_ORIGINATOR_OVERRIDE CODEX_TASK_WORKSPACE_VERIFYING_IDENTITY`, `TERM=dumb`이면 `TERM`.
- `--dry-run`: 파일을 쓰거나 Git·CLI·창을 실행하지 않고, 판단 결과를 `key=value` 줄로 출력합니다(시험용 계획).

## 7. Windows 실행기 (`workflow.cmd` + `launch.ps1`)

- `workflow.cmd`: ASCII, CRLF, BOM 없음. `setlocal DisableDelayedExpansion` → `cd /d "%~dp0"` → `launch.ps1`이 없으면(ZIP을 풀지 않고 실행) 영어 한 줄 안내 → `"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File ".workflow\start\launch.ps1" %*`.
- `launch.ps1`: UTF-8 **BOM 포함**(5.1이 BOM 없는 파일을 ANSI로 읽기 때문), CRLF. 제한 언어 모드에서 막히는 .NET 정적 호출·`::new`·`Add-Type`을 쓰지 않고 cmdlet과 기본 연산자만 씁니다. `ConvertTo-Json`을 쓰지 않습니다.
- 순서는 macOS와 같습니다. CLI는 `Get-Command <이름> -CommandType Application`(`.exe`·`.cmd`), 없으면 `%USERPROFILE%\.local\bin\claude.exe`.
- **경로·사용자 값을 PowerShell 원문에 넣지 않습니다**(PowerShell은 ‘ ’ ‚ ‛도 작은따옴표로 읽음). 창마다 `Start-Process powershell.exe -WorkingDirectory <루트> -ArgumentList '-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-NoExit','-EncodedCommand',<고정 스크립트>`로 열고, CLI 경로·모델·첫 지시·창 제목은 **환경변수**(`WORKFLOW_STUDIO_*`)로 넘깁니다. 자식 스크립트는 값을 읽은 뒤 그 변수를 지우고 `& $cli [--model $m] $prompt`를 실행합니다.
- Windows Codex용 문서 사본: 창을 열기 전(정리 세션 전에도) 담당의 문서 묶음을 ASCII 이스케이프 JSON으로 `.workflow/runtime/context/<X>.json`(정리 세션은 `setup-<X>.json`)에 씁니다. 읽기는 `Get-Content -Raw -Encoding UTF8`, 잘못된 UTF-8은 U+FFFD 검사로 거부, 문자 단위로 이스케이프(규칙은 2단계 `context` 명령과 같음: `"`→`\"`, `\`→`\\`, `\b \t \n \f \r`, 그 밖의 0x00-0x1F와 0x7F 초과 UTF-16 코드 단위는 `\uXXXX` 소문자), `Set-Content -Encoding Ascii`. 문서 합계 2 MiB 상한. 실패하면 경고하고 Codex에게 `.md`를 직접 읽게 하는 첫 지시로 바꿉니다.
- `./workflow context <X>`: 위 사본을 다시 만듭니다(에이전트가 문서가 바뀐 뒤 다시 읽을 때 사용. Windows START 문서에 안내).
- `--dry-run`: macOS와 같은 `key=value` 계획.

## 8. 화면

- 순서: 01 개발 OS → 02 프로젝트 → 03 작업 방식(템플릿/직접 작성, 담당 수, 역할) → 04 담당 설정(CLI·모델) → 오른쪽 패널(파일 트리, 내용 보기, 다운로드, 누락 목록) → 다운로드 뒤 시작 안내(OS별 `./workflow`, 복사 버튼).
- 누락 목록과 포커스 이동 순서는 화면 순서와 같습니다.
- 담당 수·CLI를 바꿔도 다른 칸의 내용과 포커스를 잃지 않습니다.
- 라디오 상태는 렌더할 때 저장 상태에서 다시 맞춥니다(브라우저 양식 복원과 어긋나지 않게).
- 저장 값을 읽지 못하면 원문을 `workflow-studio.stage1.v1.unreadable`로 옮긴 뒤 빈 화면으로 엽니다(덮어써서 잃지 않게).
- CSP 그대로(`script-src 'self'`, 인라인 금지, `connect-src 'none'`). 390px에서 가로 넘침 없음, axe 위반 0.
- 페이지에 `node workflow.mjs`, "Node.js 20", "Windows Terminal 필요" 문구가 없어야 합니다.

## 9. 검증 계획

| 범위 | 방법 |
| --- | --- |
| 구성·문서·ZIP | `tests/stage1-*.test.mjs` 단위 시험(Node 내장만) |
| 2단계 불변 | `STAGE_TWO_DIGESTS` 그대로 통과, import 경계 시험, `package.mjs` 무수정 |
| macOS 실행기 | PATH 스텁(`uname`·`open`·`git`·`xcode-select`·가짜 CLI, Node 없는 PATH)으로 실제 `./workflow` 실행. dash로 문법 검사. 이 Mac에서 실제 Terminal 창 열기(가짜 CLI) |
| Windows 실행기 | `windows-latest` CI job(PowerShell 5.1, cmd, Node 없는 PATH, 가짜 `.cmd` CLI, MOTW·Restricted 정책 재현, `./workflow`가 `workflow.cmd`로 해석되는지) |
| 화면 | 브라우저 E2E(데스크톱·390px, OS·템플릿 주입·담당 1~3·다운로드·압축 해제·`./workflow --dry-run`) |
| 실제 CLI | 사용자 승인 뒤 이 Mac에서 실제 Claude Code·Codex로 1회 확인 |

## 10. 실제 PC에서만 확인할 수 있는 것

- Windows PowerShell 5.1에서 `./workflow`가 확장자 없는 `workflow`가 아니라 `workflow.cmd`로 해석되는지(CI로 1차 확인)
- 탐색기 "압축 풀기"가 한글 폴더 이름(UTF-8 플래그)을 제대로 푸는지
- macOS Archive Utility가 0755를 복원하는지, 격리 속성이 붙은 `workflow`를 Terminal에서 실행할 때 막히지 않는지
- `open -a Terminal`이 권한 창 없이 창을 여는지, Downloads·Documents 아래 폴더에서 Terminal의 파일 접근 권한 창이 뜨는지
- Smart App Control·그룹 정책이 켜진 Windows에서 `-ExecutionPolicy Bypass -File`이 실행되는지
