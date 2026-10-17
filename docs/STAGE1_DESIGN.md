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
   4. **프로젝트 설명 확인:** 비어 있고 담당이 2~3명이면 "누구와 정리할까요?"를 묻고(보기는 설정한 담당만, Enter=A), 고른 담당이 **지금 터미널에서** 질문하고 `.workflow/PROJECT_CONTEXT.md`를 작성. 그 CLI를 종료하면 다음 단계로. 문서가 여전히 비어 있으면 `프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`. 담당이 1명이면 묻지 않고 그 담당이 시작하자마자 정리부터 함.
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
| `stage1-templates.mjs` | `STAGE1_TEMPLATES`(지금은 빈 배열)와 템플릿 형식 검증. 직접 작성과 같이 쓰는 역할 이름·문서 규칙도 여기 둠(`stage1-config.mjs`가 import, 순환 import 없음) |
| `stage1-prompts.mjs` | 첫 지시(5절)와 `isSafePrompt` |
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

기본값(`createStage1Defaults`): OS 없음, 직접 작성, **담당 2명**(A Claude Code·B Codex·C Claude Code, 역할은 빈칸). 2명인 이유: 예전 생성기의 A/B 기본 구성과 같고, 처음부터 CLI가 하나씩 보여 담당 수 선택의 효과가 드러나며, 숨긴 칸의 내용이 남아 1명으로 줄이는 것도 클릭 한 번이기 때문입니다. 정규화(`normalizeStage1State`)는 모르는 키를 버리고, 잘못된 형식의 값은 기본값으로 바꾸고, 글은 입력한 그대로 둡니다(검증이 알려 줌). 다른 형식·버전은 한국어 오류로 거부합니다.

`resolveStage1(state, {templates})`(기본 `STAGE1_TEMPLATES`)는 다운로드·미리보기·검증에 쓰는 확정 형식을 만듭니다.

```js
{format:'workflow-studio.stage1', version:1, os, project:{name,context}, folderName,
 workflow:{mode, templateId, templateName|null, commonInstructions},
 agents:[{id:'A', cli, model|null, roleName, roleDocument}, ...]}   // 길이 = 담당 수
```

- 템플릿 모드에서는 담당 수·역할 이름·역할 문서·공통 지침을 **템플릿에서만** 가져옵니다. 상태에 저장된 역할 값은 쓰지 않습니다. CLI·모델은 두 모드 모두 화면 값입니다.
- 확정 때 역할 이름과 모델의 앞뒤 공백을 지웁니다(빈 모델은 `null`). 공백뿐인 프로젝트 설명·공통 지침은 `''`입니다. 역할 문서와 그 밖의 글은 그대로입니다.
- `.workflow/project.json`은 확정 형식을 담습니다(참고용. 실행기는 읽지 않음).

검증 규칙(오류 문구는 한국어, 순서는 화면 순서와 같음):

| 항목 | 규칙 |
| --- | --- |
| OS | `macos` 또는 `windows` 필수("개발 OS를 선택해주세요.") |
| 프로젝트 이름 | 필수. 폴더 이름 규칙(아래)을 통과해야 함 |
| 프로젝트 설명 | 0~100,000자. 빈 설명 표식(`<!-- workflow-studio:context-empty -->`)을 **어디에도** 넣을 수 없음(두 실행기가 표식이 파일 어디에든 있으면 빈 설명으로 보기 때문, 4절). 깨진 문자 금지 |
| 템플릿 | 템플릿 모드면 목록에 있고 형식이 올바른 id여야 함 |
| 담당 수 | 직접 작성이면 1~3(정규화가 맞춤) |
| 역할 이름 | 직접 작성이면 담당마다 1~40자(코드 포인트, 앞뒤 공백 제외), 한 줄, 제어문자 금지. 제어문자는 C0·C1·짝 없는 서로게이트·줄/문단 구분자(U+2028·U+2029)·양방향 제어(U+202A~202E, U+2066~2069). `menu.txt`로 터미널에 그대로 출력되기 때문. 깨진 문자 금지 |
| 역할 문서 | 직접 작성이면 담당마다 1~100,000자. 깨진 문자 금지 |
| 공통 지침 | 0~100,000자. 깨진 문자 금지 |
| CLI | `claude` 또는 `codex` |
| 모델 | 비우면 CLI 기본값. 있으면 `/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/`. Codex 담당에는 화면이 제안하는 Claude Code 별칭(`sonnet` `opus` `haiku`, `CLAUDE_MODEL_ALIASES`, 앞뒤 공백·대소문자 무시)을 쓸 수 없음("A 담당은 Codex인데 모델이 Claude Code 별칭(opus)입니다. Codex 모델 ID를 적거나 비워 두세요."). CLI를 바꿔도 모델 글은 남기 때문에(8절) Claude Code에서 고른 별칭이 Codex에 남을 수 있고, Codex는 첫 턴(문서 읽기 지시)에서 그 모델을 거부하기 때문입니다(2026-10-17 검토). Claude Code는 게이트웨이 모델 ID 등 어떤 ID든 받으므로 반대 방향은 막지 않습니다 |

**깨진 문자**는 U+FFFD와 짝 없는 서로게이트입니다. ZIP을 쓸 때 `TextEncoder`가 짝 없는 서로게이트를 U+FFFD의 바이트(`EF BF BD`)로 바꾸고, Windows 실행기는 U+FFFD를 잘못된 UTF-8로 보고 그 Codex 담당의 문서 사본을 만들지 않으므로(7절) 사용자가 쓰는 모든 글(프로젝트 이름·설명, 역할 이름·문서, 공통 지침)에서 막습니다. 오류는 "…에 깨진 문자(�)가 있습니다. 그 문자를 지워주세요."입니다. 이름에서는 짝 없는 서로게이트가 제어문자 규칙에 먼저 걸립니다.

폴더 이름 규칙(`folderNameError(name)`): 앞뒤 공백 없이 1~64자(코드 포인트), `` \ / : * ? " < > | % [ ] ` ``와 제어문자(역할 이름과 같은 범위)·깨진 문자 금지(`[ ]`와 백틱은 Windows PowerShell 5.1이 `-File`로 받은 실행기 경로를 리터럴 경로보다 먼저 와일드카드 패턴으로 풀기 때문. 범위가 잘못된 이름(`[web-app] 사이트`, `[2024-01] 자료`, `app [1`)이면 실행기가 아예 돌지 않고, 옆 폴더와 맞는 패턴(`app 2` 옆의 `app [2]`)이면 그 폴더의 `launch.ps1`을 실행함. 백틱은 그 패턴의 이스케이프 문자. 처음 설계는 `앱 [1]`을 허용했으나 2026-10-17 검토에서 5.1 원본 코드로 확인해 막았습니다. PowerShell 7은 리터럴 경로를 먼저 보므로 pwsh 시험으로는 드러나지 않습니다. 바깥 폴더 경로의 `[ ]`는 `workflow.cmd`가 PowerShell을 부르기 전에 멈추고 안내합니다(7절). `%`는 PowerShell에서 `./workflow`를 실행하면 Windows가 `cmd.exe /c "<workflow.cmd 경로>"`로 실행하고, cmd가 그 경로의 `%OS%` 같은 `%이름%`을 환경변수 값으로 바꿔 파일을 찾지 못하기 때문. 바깥 폴더 경로의 `%`는 막을 수 없어 README가 cmd의 `workflow`를 안내), `.`으로 시작하거나 `.`·공백으로 끝나면 안 됨, Windows 예약 이름(`CON PRN AUX NUL COM1-9 LPT1-9`, Windows가 같이 예약하는 `COM¹²³ LPT¹²³`, 확장자가 붙은 형태 포함, 대소문자 무시) 금지. 고쳐 쓰지 않고 거부합니다. 한글은 허용합니다. ZIP 파일 이름은 `<폴더 이름>.zip`입니다.

### 3.4 템플릿 형식

```js
{id:'review-flow',            // /^[a-z][a-z0-9-]{0,63}$/
 name:'설계·구현·리뷰', description:'…',
 commonInstructions:'…',      // 선택
 agents:[{id:'A', roleName:'설계', roleDocument:'…'}, …]}   // 1~3명, id는 A부터 차례로
```

규칙: 이름은 제어문자 없는 한 줄 1~100자, 설명 300자 이하, 공통 지침 100,000자 이하, 역할 이름은 직접 작성과 같은 규칙, 역할 문서 1~100,000자, 이름·설명·공통 지침·역할 이름·역할 문서에 깨진 문자(3.3) 금지, id는 겹치면 안 됨. `validateTemplates`가 형식을 검사하고 `npm test`가 배포 목록 전체를 검사합니다(잘못된 템플릿은 배포를 막음). 화면은 템플릿 목록을 import로만 받습니다(CSP `connect-src 'none'`).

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
- **모든 항목**에 Unix 권한을 기록합니다(중앙 디렉터리 version made by `0x0314`, external attributes 상위 16비트): `workflow`는 `0o100755`, 나머지는 `0o100644`. 처음 설계는 `workflow`만 권한을 두고 나머지는 `package.mjs`의 `createZip`과 같은 바이트 규칙(made by 20, attrs 0)이었습니다. 그런데 macOS의 `/usr/bin/unzip`(Info-ZIP 6.00, Unicode 지원 없이 빌드)은 UTF-8 플래그(0x800)를 무시하고 made by가 FAT인 항목 이름에 DOS 코드 페이지 변환을 해서, 폴더 이름이 한글이면 `workflow`만 풀리고 나머지는 `Illegal byte sequence`로 실패했습니다(종료 코드 2, 로캘과 무관. 2026-10-17 검토). made by Unix 항목은 이름을 그대로 씁니다. Finder(Archive Utility)·`ditto`·탐색기는 두 방식 모두 UTF-8 이름을 씁니다. `stage1-zip.mjs`는 `mode`가 없는 항목이면 여전히 `createZip`과 같은 바이트를 쓰고(`tests/stage1-zip.test.mjs`), 1단계 ZIP은 `stage1-package.mjs`가 모든 항목에 `mode`를 줍니다. `tests/stage1-package.test.mjs`가 한글 폴더 ZIP을 `unzip`으로 풀어 모든 파일과 권한을 확인합니다. 같은 입력이면 같은 바이트입니다.
- **사용자가 쓴 문장(프로젝트 이름·설명, 역할 이름·문서, 공통 지침)은 sh·cmd·ps1 원문에 절대 넣지 않습니다.** 실행기 원문에 들어가는 구성 값은 검증된 토큰(담당 ID, CLI 종류, 모델 ID, 담당 수, 고정 ASCII 첫 지시)뿐입니다. 메뉴의 역할 이름은 `menu.txt`(데이터 파일)에서 읽어 그대로 출력만 합니다.
- `menu.txt`는 담당 순서대로 한 줄씩 `A · <역할 이름> (Claude Code)`(Codex는 `(Codex)`), UTF-8, LF입니다. 실행기는 이 줄을 해석하지 않고 그대로 출력만 합니다.
- 실행기 모듈은 `stage1-package.mjs`의 `buildStage1Spec`이 만든 입력만 받습니다: `{os, contextMarker, agents:[{id, cli, model|null, windowPrompt, setupPrompt|null, fallbackWindowPrompt, fallbackSetupPrompt|null, documents:{window, setup|null}}], optionalRootDocuments, hasMenu}`. 정리용 값은 담당이 1명이면 `null`입니다. `documents`의 경로는 **`.workflow/` 기준 상대 경로**(`START-A.md`, `PROJECT_CONTEXT.md`, `WORKFLOW.md`, `agents/A.md` / 정리: `CONTEXT-SETUP.md`, `PROJECT_CONTEXT.md`, `WORKFLOW.md`)이고 사본에 들어가는 순서입니다. `optionalRootDocuments`(`AGENTS.md CLAUDE.md PROJECT_CONTEXT.md CONVENTIONS.md`)는 프로젝트 루트 기준이며 있을 때만 사본에 넣습니다. 이 입력은 ASCII이고 사용자가 쓴 글이 없습니다(시험으로 고정).
- 빈 프로젝트 설명 표식은 `PROJECT_CONTEXT.md` 첫 줄 `<!-- workflow-studio:context-empty -->`입니다. 두 실행기는 이 표식이 파일 **어디에든** 있으면(줄 위치·앞뒤 공백·CR·BOM과 상관없이) 비어 있다고 보고, 화면은 같은 이유로 설명 어디에도 표식을 받지 않습니다(3.3). 처음 설계는 "한 줄 전체"였지만 macOS(`grep -Fx`)·Windows(.NET `Trim`은 U+0085도 지움)·화면(JS `trim`)이 앞뒤 공백·BOM을 서로 다르게 다뤄 같은 파일을 다르게 판단했고, START 문서를 읽은 담당과 실행기의 판단이 어긋나면 "다시 실행하라"는 안내가 되풀이될 수 있어 2026-10-17에 "포함"으로 바꿨습니다. START·CONTEXT-SETUP 문서도 "표식이 있으면(어느 줄에 있든)", "표식을 파일 어디에도 남기지 말 것(인용도 하지 말 것)"으로 안내합니다. 정리 담당은 파일을 다시 쓰면서 표식을 지웁니다.

## 5. 첫 지시(고정 ASCII)

첫 지시는 따옴표·`$`·백틱·`%`·`!`·`^`·`&`·`|`·`<`·`>`·`;`·`\`·줄바꿈이 없는 영어 한 줄입니다(셸 인용과 PowerShell 5.1 인자 전달에 안전). `-`로 시작하지 않습니다. `isSafePrompt`가 이 규칙에 더해 출력 가능한 ASCII만, 600자 이하, 앞뒤 공백 없음을 검사합니다.

| 경우 | 첫 지시 |
| --- | --- |
| Claude Code (두 OS) | `Use your Read tool to read .workflow/START-A.md and follow its startup instructions. Read the files it lists with the Read tool, not with shell commands. Respond to the user in the language of the project documents.` |
| Codex, macOS | `Read .workflow/START-B.md and follow its startup instructions. Respond to the user in the language of the project documents.` |
| Codex, Windows | `Read .workflow/runtime/context/B.json first, with read-only commands. It is ASCII-escaped JSON that holds your START document and the documents it lists, split into lines: read the escaped text directly as those documents and follow the START document. If the output is cut, read the rest by line range. Do not convert it with other commands, create helper scripts, temporary reader files or converted copies of the documents, or change encoding settings. Do not read the Korean .md files with shell commands. Respond to the user in the language of the project documents.` |
| 정리 세션 | 위와 같은 형식으로 `.workflow/CONTEXT-SETUP.md`를 가리킴. Claude Code: `Use your Read tool to read .workflow/CONTEXT-SETUP.md and follow its instructions. Read the files it lists with the Read tool, not with shell commands. Respond to the user in the language of the project documents.` Codex(macOS): `Read .workflow/CONTEXT-SETUP.md and follow its instructions. Respond to the user in the language of the project documents.` Codex(Windows): Codex, Windows 지시에서 `B.json`을 `setup-B.json`으로, `your START`·`the START`를 `the CONTEXT-SETUP`으로 바꾼 것 |
| Windows Codex, 사본을 쓰지 못했을 때 | `Read .workflow/START-B.md and follow its startup instructions. The files are UTF-8 Markdown, so read them as UTF-8 text (in PowerShell use Get-Content -Raw -Encoding UTF8). Do not create helper scripts, reader files or converted copies of the documents, and do not change encoding settings. Respond to the user in the language of the project documents.` 정리 세션은 같은 꼬리로 `CONTEXT-SETUP.md`를 가리킴. 그 밖의 경우 대체 지시는 원래 지시와 같음 |

2026-10-17 검토로 두 가지를 더했습니다. (1) 모든 첫 지시 끝의 `Respond to the user in the language of the project documents.`: 첫 사용자 메시지는 영어이고 문서는 한국어라, 2단계 실기에서 Codex가 영어로 답한 일이 있었고(MVP_STATUS의 "0.3에서 확인한 사실") 2단계는 같은 문장을 넣어 고쳤습니다. START·CONTEXT-SETUP에도 "사용자에게는 이 문서와 같은 언어(한국어)로 답하세요."가 있습니다. (2) Windows Codex의 사본 읽기 지시: 2단계 실기에서 담당들이 UTF-8 읽기를 우회하려 임시 `reader.cjs`를 만들었고(읽기 전용 규칙 위반, MVP_STATUS의 2026-10-14 수용 이력), PowerShell 출력의 한국어가 깨져 읽기를 되풀이했습니다(같은 문서의 "0.3에서 확인한 사실"). 사본의 START 규칙은 사본을 읽은 뒤에야 보이므로 첫 지시에 "읽기 전용 명령 한 번, 이스케이프된 글을 그대로 읽기, 다른 명령으로 변환·도우미 스크립트·임시 파일·문서 사본·인코딩 설정 변경 금지"를 넣었습니다(처음 설계는 `Decode it`뿐). 같은 날 2차 검토에서 "명령 한 번"을 "읽기 전용 명령으로, 출력이 잘리면 남은 부분을 줄 범위로"로 바꾸고 사본을 문서 한 줄이 JSON 한 줄인 형식으로 바꿨습니다(7절). 이스케이프한 사본은 문서보다 몇 배 커서 자리표시 문서만으로도 Codex가 한 번에 보여 주는 출력 상한(알려진 값 약 10 KiB, 확인 못 함) 근처였고, 한 번에 다 읽으라는 지시로는 잘린 가운데를 되찾을 길이 없었기 때문입니다. 600자 상한 안에 넣으려고 "shell or system encoding settings"는 "encoding settings"로 줄였습니다(START 문서는 그대로 "셸·시스템 인코딩 설정"). "사본"만 막는 이유는 정리 세션과 1명 구성의 담당은 `.workflow/PROJECT_CONTEXT.md`를 다시 써야 하기 때문입니다. 이 문구가 실제로 지켜지는지는 실제 CLI 확인 항목입니다(10절).

`<X>`는 해당 담당 ID로 바뀝니다. 모델이 있으면 `--model <ID>`를 앞에 붙입니다(Claude Code `claude --model`, Codex `codex --model`).

## 6. macOS 실행기 (`workflow`, POSIX sh)

- `#!/bin/sh`, LF, BOM 없음, UTF-8(한국어 안내 문구 허용). bash·zsh 전용 문법 금지(dash로 `sh -n` 통과). `zsh workflow`로 실행해도 되도록 맨 앞에서 `ZSH_VERSION`이 있으면 `emulate sh`를 합니다(zsh는 기본으로 `$FILES` 같은 단어 목록을 나누지 않아 필수 파일이 모두 없다고 잘못 안내했음).
- 외부 명령은 **이름으로** 부릅니다(`uname`, `open`, `git`, `xcode-select`, `grep`, `mkdir`, `rm`, `chmod`). 시험이 PATH 스텁으로 바꿔 끼울 수 있게 하기 위해서입니다. 절대경로 호출 금지. CLI만은 확인 단계에서 찾은 **절대경로**로 실행합니다(`$HOME/.local/bin/claude`는 PATH에 없을 수 있음). 작은따옴표 인용은 외부 명령 없는 sh 함수로 합니다. `eval`은 쓰지 않습니다.
- 순서: 자기 위치로 `cd`(`pwd -P`) → 인자(`--dry-run`, `--help`) → OS 확인(`uname -s`: `Darwin`만 진행, `MINGW*|MSYS*|CYGWIN*`은 "이 ZIP은 macOS용입니다. 웹에서 Windows를 골라 다시 받으세요.", `Linux`는 "준비 중", 그 밖의 OS는 실행할 수 없다는 안내) → 필수 파일 확인(담당들의 문서와 `menu.txt`. 없으면 전부 알려 주고 멈춤) → CLI 확인(PATH, Claude Code는 없으면 `$HOME/.local/bin/claude`, 그다음 예전 로컬 설치의 `$HOME/.claude/local/claude`. 로컬 설치는 셸 별칭으로만 등록된 경우가 많은데 `/bin/sh`는 별칭을 보지 않음. README는 별칭만 있으면 실행 파일 폴더를 PATH에 넣으라고 안내) → (실제 실행만) `.workflow/runtime/start` 폴더 확인(`mkdir -p` 뒤 `[ -w ]`. 실패하면 "…폴더를 만들거나 쓸 수 없습니다. 프로젝트 폴더에 쓸 수 있는지 확인하세요. 창은 열지 않았습니다."와 종료 코드 1) → Git → 프로젝트 설명 → 창 열기. 폴더 확인을 Git 앞에 두는 이유: 처음 구현은 창 열기 단계에서야 이 폴더를 만들어, 쓸 수 없는 프로젝트 폴더에서는 Git 질문과 정리 세션 대화를 모두 마친 뒤에 멈췄습니다(2026-10-17 검토). 그래서 메뉴에서 취소해도 빈 `.workflow/runtime/start/`는 남을 수 있습니다(Git 제외 폴더). `--help`는 OS 확인 전에 처리하므로 어느 OS에서나 보입니다.
- 종료 코드: 창을 모두 열면 0, 멈추거나(OS·파일·CLI, 사용자가 취소) 창을 하나라도 열지 못하면 1, 알 수 없는 인자는 사용법 안내와 함께 2.
- Git: `git`이 `/usr/bin/git`이고 `xcode-select -p`가 실패하면 Git이 없는 것으로 봅니다(Command Line Tools 설치 창이 뜨지 않게). 저장소인지는 **git을 실행하지 않고** 프로젝트 폴더와 그 위 폴더의 `.git`으로 판단합니다(`--dry-run`과 실제 실행이 같은 판단을 하도록). 대화형 터미널(`[ -t 0 ]`)에서만 `Git 저장소로 만들까요? (git init) [Y/n]`를 묻습니다. Enter·y·yes·예·네는 `git init -q`, n·no·아니요·아니오는 거절이고 `.workflow/runtime/state/git-init-declined`를 남깁니다(다음부터 묻지 않음). 표식은 `{ printf '' > …; } 2>/dev/null`로 씁니다. `: > …`처럼 특수 내장 명령(`:`)의 리디렉션이 실패하면 dash는 스크립트 전체를 종료 코드 2로 끝내기 때문입니다. 표식을 쓰지 못하면 "거절을 기록하지 못했습니다. 다음에 다시 묻습니다." 경고만 하고 계속합니다. EOF(Ctrl+D)나 알 수 없는 답 3번이면 이번만 건너뜁니다(표식 없음). 대화형 터미널이 아니면 묻지 않고 한 줄 안내만 합니다. `git init`이 실패해도 안내만 하고 계속합니다.
- 프로젝트 설명: `PROJECT_CONTEXT.md` 어디에든 표식이 있으면(`grep -F`) 비어 있다고 봅니다(4절). 담당이 1명이면 묻지 않습니다. 2~3명이고 대화형 터미널이면 `menu.txt`의 줄을 `  1) <줄>` 형식으로 그대로 출력하고 `번호를 고르세요 [Enter=1]: `를 묻습니다. 번호나 담당 ID(대소문자 무시)를 받고, 잘못된 답은 다시 묻되 3번째에도 잘못되거나 EOF이면 창을 열지 않고 종료 코드 1로 멈춥니다.
- 정리 세션은 현재 터미널에서 실행하고 끝날 때까지 기다립니다(`[--model <ID>] <정리 첫 지시>`, 프로젝트 루트, 환경변수 정리는 하위 셸에서). 실행 중 `trap ':' INT`로 실행기 자신만 Ctrl+C에 살아남게 합니다(무시가 아니라 빈 처리기라서 자식 CLI는 기본 동작을 그대로 받음). CLI가 끝나면 표식을 다시 확인하고, 여전히 비어 있으면 `프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`(Enter·EOF는 아니오 → 종료 코드 1). 대화형 터미널이 아니면 정리 세션을 건너뛰고 한 줄 안내만 합니다(담당 창의 START 문서가 다시 실행하라고 안내).
- 창 열기: 담당마다 `.workflow/runtime/start/<X>.command`를 지우고 `printf`로 **새로 써서**(격리 속성 없음, umask 077) `chmod 700` 후 `open -a Terminal <절대경로>`. 모두 쓴 뒤에 엽니다(쓰기에 실패하면 창을 하나도 열지 않음). osascript는 쓰지 않습니다(Apple Events 권한 창을 피함). `.command` 내용: `#!/bin/sh` → 자기 위치(`$0`)에서 세 단계 위인 프로젝트 루트로 `cd`(루트에 `START-<X>.md`가 없으면 안내 후 종료) → 환경변수 정리 → `PATH='<실행기의 PATH>'; export PATH` → 창 제목 `printf '\033]0;%s\007' 'Workflow <X>'` → Claude Code 담당이면 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1; export CLAUDE_CODE_DISABLE_TERMINAL_TITLE`(Codex는 주석 한 줄) → `trap ':' INT` → `'<CLI 절대경로>' [--model '<ID>'] '<첫 지시>'` → `exec "${SHELL:-/bin/sh}" -i`. Claude Code는 이 변수가 없으면 실행 중 자기 상태로 창 제목(OSC 0)을 다시 써서 담당 2~3명의 창을 제목으로 구별할 수 없었습니다(설치된 Claude Code 2.1.299 실행 파일에서 확인, 실행하지는 않음. 2026-10-17 검토). 그 대신 그 창에서는 Claude Code의 진행 표시 제목이 보이지 않습니다. Codex는 제목을 다시 씁니다. Codex CLI 0.163.0-alpha.10.2를 실제로 실행해 보니 시작하자마자 `⠋ <폴더 이름>`, 일하는 동안 `⠋ <작업 요약> | <폴더 이름>`으로 바꿔 `Workflow <X>`가 남지 않았습니다(2026-10-17 실제 CLI 2차 확인). `-c 'tui.terminal_title=[]'`를 주면 시작 화면에서는 제목을 그대로 둡니다(작업 중 제목은 확인하지 않음). 다만 값의 형식이 맞지 않으면(`false`나 문자열) Codex는 `Error: invalid type`을 내고 시작하지 못합니다. 버전마다 이 키의 형식이 다르면 창이 열리지 않을 수 있다는 뜻입니다. 모르는 키(`tui.no_such_key_xyz=[]`)는 시작을 막지 않았습니다. 또 ChatGPT 앱에 든 그 버전은 `-c`가 하나라도 있으면 공용 백그라운드 서버(`codex app-server`) 없이 실행하고, 시작 화면에 경고 1개("command-line configuration overrides … requires embedded mode")를 띄웁니다. 서버 없이 실행하면 창의 환경 정리가 Codex 명령에도 닿을 것으로 보입니다(`-c`로 시작한 Codex에서 명령을 실행해 확인하지는 않음. 10절 "macOS 결과 2차"의 공용 서버). 그래서 `.command`에 이 `-c` 설정은 아직 넣지 않았습니다(넣을지는 사용자 결정). 변수를 넣은 Claude Code 창에서 CLI가 보내는 제목이 끝까지 `Workflow <X>`인 것은 같은 2차 확인에서 봤습니다. `open`이 실패하면 그 담당의 `.command` 경로를 작은따옴표로 인용해 직접 실행할 명령으로 보여 줍니다.
  - **CLI가 끝난 뒤의 창:** Terminal은 `.command`를 새 로그인 셸에 `<경로> ; exit;`를 입력해 실행합니다(Terminal 실행 파일의 `%@ ; exit;` 문자열). 처음 구현은 마지막 줄이 `exec '<CLI>'`라, CLI가 끝나면(`/exit`·`/quit`, 로그인·모델 오류로 시작 실패) 바깥 로그인 셸이 붙은 `exit`을 실행해 창이 `[Process completed]`로 끝나거나 닫혔고, 그 바깥 셸의 폴더는 프로젝트가 아니라 HOME이었습니다(`cd`는 자식 sh에서 했음). Windows 창은 `-NoExit`로 프로젝트 폴더의 PowerShell로 남는데 macOS만 달랐습니다(2026-10-17 2차 검토). 이제 CLI를 `exec` 없이 자식으로 실행하고, CLI가 끝나면 사용자의 셸(`$SHELL`, 비어 있으면 `/bin/sh`. macOS의 `/bin/sh`인 bash는 SHELL이 없으면 계정의 로그인 셸로 채움)을 프로젝트 폴더에서 대화형(`-i`)으로 엽니다. 그 셸에서 `exit`하면 창이 끝납니다. CLI가 실행되는 동안의 `trap ':' INT`는 정리 세션과 같은 빈 처리기라 Ctrl+C는 CLI가 기본 동작 그대로 받고 `.command`만 살아남습니다(무시 `''`는 CLI에 물려지므로 쓰지 않음).
  - **PATH:** Terminal은 창을 실행기 환경이 아니라 자기 환경과 로그인 셸 시작 파일로 엽니다(`open -a`는 호출한 셸의 환경을 넘기지 않음). 처음 구현은 실행기가 자기 PATH에서 찾은 CLI의 절대경로만 넘겨, npm으로 설치한 CLI(`#!/usr/bin/env node` 스크립트)는 창에서 node를 다시 찾다가 `env: node: No such file or directory`로 끝날 수 있었습니다. 실행기는 이미 "담당 창을 열었습니다"와 종료 코드 0을 낸 뒤이고, 같은 PATH를 물려받는 정리 세션은 되어서 구별도 어려웠습니다(현재 세션에서만 `nvm use`, 다른 셸을 쓰는 터미널 앱에서 실행한 경우 등. 2026-10-17 2차 검토). 그래서 실행기의 PATH를 `quote`로 인용해 그대로 씁니다. 실행할 때의 환경 값이라 ZIP의 실행기 원문에는 들어가지 않습니다(4절의 "사용자가 쓴 문장" 규칙과 무관). CLI 뒤에 여는 셸도 이 PATH를 물려받습니다.
- 환경변수 정리(창과 정리 세션 모두): `web/stage1-config.mjs`의 `AGENT_SESSION_ENV_VARS`(에이전트 세션과 그 데스크톱 앱이 자기가 띄운 셸에 넣는 표식: `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_CODE_SIMPLE`, `CLAUDE_CODE_MESSAGING_*`, `CLAUDE_AGENT_SDK_*`, `AI_AGENT`, `CODEX_THREAD_ID` 등 36개. 사용자 설정·로그인 변수(`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_DISABLE_CRON`, `CODEX_HOME` 등)는 넣지 않음), `TERM=dumb`이면 `TERM`, `GIT_EDITOR=true`(Claude Code가 자기 셸에 넣는 값. 남으면 창에 남는 셸의 `git commit`이 빈 메시지로 멈춤)이면 `GIT_EDITOR`. 또 `open`은 실행기 환경에서 `command -v open`으로 찾은 뒤 `env -i PATH=…`로 실행합니다. 새로 뜨는 앱에는 launchd가 `HOME USER LOGNAME SHELL TMPDIR` 등을 주고 Terminal이 `LANG`을 정하므로 PATH 말고는 넘기지 않습니다(넘기면 호출한 쪽의 값이 Terminal 전체에 남음). 아직 실행 중이 아닌 Terminal은 `open`의 환경으로 시작하고 이후 모든 창이 그것을 물려받기 때문입니다. 2026-10-17 실제 CLI 확인에서 에이전트 세션(Claude 앱 안의 셸)이 처음 띄운 Terminal이 그 표식 약 30개를 물려받았고, Claude Code 창이 `CLAUDE_CODE_CHILD_SESSION` 때문에 대화 기록을 저장하지 않았습니다. 그래서 목록을 넓히고 `open`의 환경을 줄였습니다. 목록에 없는 다른 변수(호스트 앱의 `DISABLE_AUTOUPDATER` 같은 설정)는 정리 세션으로는 그대로 넘어가고, 이미 그런 환경으로 떠 있는 Terminal의 창에도 남습니다. 확인 전에는 Terminal을 종료(Cmd+Q)한 뒤 실행하는 것이 깨끗합니다. ChatGPT 앱에 든 Codex(0.163.0-alpha)는 공용 백그라운드 서버(`codex app-server`)에서 명령을 실행하는 것으로 보여, 그 서버가 다른 환경에서 먼저 떠 있으면 이 정리가 Codex 명령에는 닿지 않을 수 있습니다(10절 "macOS 결과 2차").
- `--dry-run`: 파일을 쓰거나 Git·CLI·창을 실행하지 않고(읽기 전용인 `xcode-select -p`만 `/usr/bin/git`일 때 실행), 판단 결과를 `key=value` 줄로 출력합니다(시험용 계획). 순서: `mode=dry-run`, `os=macos`, `root=<실제 경로>`, `agents=A B`, 담당마다 `cli.<X>=`·`model.<X>=`(없으면 빈 값), CLI 종류마다 `path.<cli>=`(못 찾으면 빈 값), `git=repo|not-repo|missing|declined`, `context=empty|filled`, `setup=ask|skip|none`(`ask`는 2~3명·빈 설명·대화형 터미널, `skip`은 대화형 터미널이 아닐 때), 담당마다 `window.<X>=.workflow/runtime/start/<X>.command`. 앞 단계에서 멈추는 경우(OS·파일·CLI)는 실제 실행과 같은 안내와 종료 코드로 멈추고, CLI가 없으면 `path.*`까지만 출력합니다.
- Windows ZIP의 `workflow`(안내 스텁): `uname -s`가 `MINGW*|MSYS*|CYGWIN*`(Git Bash)이면 자기 폴더로 `cd`한 뒤 `exec cmd.exe //c workflow.cmd "$@"`, 그 밖에는 "이 ZIP은 Windows용입니다. 웹에서 macOS를 골라 다시 받으세요."(Linux는 "Linux 실행은 아직 준비 중입니다." 한 줄 더)와 종료 코드 1.
- 시험(`tests/stage1-launcher-posix.test.mjs`): 실제 파일 묶음을 임시 폴더에 쓰고 PATH를 스텁 폴더 하나로(Node 없음) 두고 실행합니다. 셸마다 다른 흐름(트랩·`read`·리디렉션)은 /bin/sh와, 있으면 dash·bash·zsh로 돌립니다. 오류 경로(`.command` 쓰기 실패 → 창 0개, 프로젝트 밖으로 옮긴 `.command` → 안내 후 종료, 거절 표식 쓰기 실패 → 경고 후 계속, `.workflow/runtime/start`를 만들거나 쓸 수 없음 → Git·정리 세션 전에 종료 코드 1)와 표식 판단(Windows 시험과 같은 사례 목록)도 확인합니다. Ctrl+C 시험의 가짜 CLI는 프로세스 그룹에 SIGINT를 보낸 뒤 살아 있으면 표식 파일을 남기므로, `trap '' INT`(무시가 자식에게 물려짐)로 바뀌면 실패합니다. 창 시험은 `.command`의 마지막 세 줄(`trap`·CLI·`exec "${SHELL:-/bin/sh}" -i`)과 `PATH` 줄을 보고, `SHELL`을 가짜 셸로 두고 실행해 CLI 다음에 그 셸이 프로젝트 폴더에서 `-i`로 시작되는지, 터미널에서 창 CLI가 SIGINT로 끝난 뒤에도 셸이 열리는지(셸마다), `#!/usr/bin/env` 셔뱅 가짜 CLI가 그 인터프리터가 없는 PATH로 연 창에서도 시작되는지 확인합니다. 대화형 터미널 흐름은 `script(1)`로 확인하고, `script`를 쓸 수 없는 환경에서는 그 시험만 건너뜁니다.

## 7. Windows 실행기 (`workflow.cmd` + `launch.ps1`)

- `workflow.cmd`: ASCII, CRLF, BOM 없음. `setlocal DisableDelayedExpansion`(호출한 cmd의 현재 폴더도 끝나면 돌려놓음) → `set "PSModulePath="`(PowerShell 7에서 `./workflow`를 실행하면 7이 자식 프로세스의 PSModulePath 앞에 자기 모듈 폴더를 넣고, cmd를 거치면 이것을 정리하지 않아 5.1이 7용 모듈을 읽으려 할 수 있음. 비워 두면 5.1이 자기 기본값으로 다시 만들고, 담당 창들은 그 값을 물려받음. 실행기는 기본 모듈의 cmdlet만 씀) → `set "WS_PATH=%~dp0"` → **UNC 확인:** 값이 `\\`로 시작하면(`\\server\share\…`, `\\wsl.localhost\…`, 회사에서 공유로 옮긴 문서 폴더, `\\?\…`) `:unc`로 가서 한국어 안내("이 폴더의 경로가 \\로 시작해(네트워크 공유, WSL 폴더 등) 멈춥니다. …드라이브 문자로 시작하는 폴더로 …옮기거나, 그 공유를 네트워크 드라이브(예: Z:)로 연결한 뒤 …다시 실행하세요.", 대괄호 안내와 같은 방식. PowerShell이 없거나 실패하면 영어 한 줄)와 `exit /b 1`. cmd의 `cd`는 UNC 경로로 이동하지 못해, 처음 구현은 cmd의 영어 오류("CMD does not support UNC paths as current directories.")만 보이고 멈췄습니다(2026-10-17 2차 검토). `pushd`는 임시 드라이브 문자를 만들지만 쓰지 않습니다: 끝날 때 `popd`로 지우면 이미 연 담당 창의 폴더와 루트 값이 사라진 드라이브를 가리키고, 지우지 않으면 실행할 때마다 드라이브 연결이 남습니다. UNC 폴더에서는 npm의 `claude.cmd`·`codex.cmd`도 cmd가 `C:\Windows`에서 시작해 프로젝트 밖에서 돌게 됩니다. PowerShell에서 `./workflow`를 실행하면 이 안내 앞에 cmd의 "UNC paths are not supported" 경고가 먼저 보입니다 → `cd /d "%~dp0"` → `launch.ps1`이 없으면(ZIP을 풀지 않고 실행) 영어 한 줄 안내를 stderr로 내고 `exit /b 1` → **경로의 `[ ]` 확인:** `WS_PATH`에서 `[`와 `]`를 지운 값이 다르면(바깥 폴더 포함 경로 어디에든 있으면) `:brackets`로 가서 한국어 안내("현재 폴더나 이 폴더의 경로(바깥 폴더 포함)에 [ 또는 ]가 들어 있어 멈춥니다. …옮긴 뒤 다시 실행하세요.", macOS 스텁처럼 고정 base64의 `-EncodedCommand`. PowerShell이 없거나 실패하면 영어 한 줄)와 `exit /b 1`. 5.1은 `-File` 경로를 와일드카드 패턴으로 먼저 풀어 실행기가 돌지 않거나 다른 폴더의 실행기를 돌릴 수 있기 때문입니다(3.3). 맞는 것이 없는 올바른 패턴(`p [x]`)은 5.1에서도 리터럴 경로로 돌아가 동작할 수 있지만 구별하지 않고 모두 멈춥니다. 같은 확인을 호출한 쪽의 현재 폴더(`set "WS_CWD=%CD%"`, `cd` 전에 저장)에도 합니다. PowerShell 5.1 자신도 `./workflow`를 패턴으로 풀어, `set [2]` 폴더에서 실행하면 옆의 `set 2` 폴더에 있는 `workflow.cmd`를 실행했습니다(2026-10-17 Windows CI 첫 실행에서 발견). PowerShell은 현재 위치를 작업 폴더로 넘기므로 그 `workflow.cmd`는 `%CD%`의 `[ ]`로 멈추고 옆 프로젝트는 건드리지 않습니다. 다만 같은 CI에서 PowerShell 5.1은 그 폴더를 작업 폴더로 받아 **시작할 때부터** 위치를 패턴으로 풀어 옆 `set 2` 폴더에서 시작하기도 했습니다. 이때는 PowerShell 자신이 그 폴더에 있다고 보므로(프롬프트도 그 경로) 실행기가 막을 수 없고, `[ ]` 프로젝트 쪽에서는 아무것도 실행되지 않습니다. 이름이 패턴으로 겹치는 옆 폴더가 있을 때만 생기는 일이며, 프로젝트 이름에는 `[ ]`를 받지 않습니다(3.3) → `"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File ".workflow\start\launch.ps1" %*` → `exit /b %ERRORLEVEL%`(실행기 종료 코드를 그대로 돌려줌). `%`는 `%~dp0 %SystemRoot% %* %ERRORLEVEL%`과 UNC·대괄호 확인의 `%CD% %WS_CWD% %WS_PATH% %WS_PLAIN%`(앞 두 글자 `:~0,2`, 치환 `:[=`·`:]=` 포함)에만 씁니다. 값의 `%`는 다시 펼쳐지지 않으므로 `%OS%`가 든 경로도 그대로 비교됩니다.
- macOS ZIP의 `workflow.cmd`(안내 스텁): ASCII를 지키려고 한국어 안내 "이 ZIP은 macOS용입니다. 웹에서 Windows를 골라 다시 받으세요."를 `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand <고정 base64>`로 출력합니다. PowerShell이 없거나 실패하면 영어 한 줄. 어느 경우든 `exit /b 1`.
- `launch.ps1`: UTF-8 **BOM 포함**(5.1이 BOM 없는 파일을 ANSI로 읽기 때문), CRLF. 제한 언어 모드에서 막히는 .NET 정적 호출·`::new`·`Add-Type`·`New-Object`를 쓰지 않고 cmdlet과 기본 연산자, 허용 형식(`[string] [char] [int] [bool]`) 변환, 문자열 메서드(`Trim Contains ToCharArray`)만 씁니다. `ConvertTo-Json`, `-replace`, 큰따옴표 문자열(보간·이스케이프), 백틱 문자, 5.1에 없는 `&& || ?: ?? ?.`도 쓰지 않습니다(시험이 원문을 검사). 백틱이 필요한 곳은 `[char]96`으로 만듭니다. 안내는 모두 `Write-Host`(제한 언어 모드에는 stderr 출력 수단이 없음).
- 원문에 들어가는 값은 `buildStage1Spec`의 검증된 토큰과 고정 ASCII 첫 지시뿐이며 모두 작은따옴표 리터럴입니다(실행기 모듈이 spec 형식을 다시 검사하고 아니면 거부). 필수 파일 목록(담당 문서·정리 문서·`menu.txt`)은 생성할 때 JS에서 만듭니다.
- 순서는 macOS와 같습니다: 루트(`$PSScriptRoot`의 두 단계 위)로 `Set-Location -LiteralPath` → 인자(`--dry-run`, `--help`, `context <X>`. 그 밖은 사용법과 함께 종료 코드 2. 옵션 이름은 macOS처럼 대소문자를 구별하고(`-ceq`), `--help`는 인자를 모두 확인한 뒤에 처리합니다. `--help --nope`는 2) → OS 확인(`$env:OS`가 `Windows_NT`가 아니면 "이 ZIP은 Windows용입니다. 웹에서 macOS를 골라 다시 받으세요.") → 필수 파일 확인 → CLI 확인 → Git → 프로젝트 설명 → 창 열기. 종료 코드는 macOS와 같습니다(모두 열면 0, 멈추면 1, 알 수 없는 인자·ID는 2).
- CLI는 `Get-Command <이름>.exe`, 없으면 `<이름>.cmd`, `<이름>.bat`(`-CommandType Application`, PATH 순서)로 찾고 `.ps1` 셈(shim)은 쓰지 않습니다. Claude Code는 마지막으로 `%USERPROFILE%\.local\bin\claude.exe`.
- **입력 받기:** 제한 언어 모드에서는 `[Console]::IsInputRedirected` 같은 정적 호출로 터미널인지 알 수 없어서, `Read-Host`가 답이 있는지로 판단합니다. `-NonInteractive`나 UI 없는 호스트에서는 `Read-Host`가 예외를 내고, 표준 입력이 끝나면 `$null`을 돌려주는데, 둘 다 "답 없음"입니다. 그래서 표준 입력으로 답을 넘길 수 있습니다(시험이 이렇게 함).
- Git: `Get-Command git -CommandType Application`이 없으면 한 줄 안내 후 계속. 저장소인지는 macOS처럼 **git을 실행하지 않고** 루트와 그 위 폴더의 `.git`으로 판단합니다. 아니면 `Git 저장소로 만들까요? (git init) [Y/n]`(답은 macOS와 같음, 알 수 없는 답은 3번까지 다시 물음): 예 → `git init -q`, 아니요 → `.workflow/runtime/state/git-init-declined`(빈 파일), 답 없음 → 이번만 건너뜀(표식 없음).
- 프로젝트 설명: `Get-Content -Raw -Encoding UTF8`로 읽어 어디에든 표식이 있으면(`Contains`, 4절) 비어 있다고 봅니다. 메뉴 분기는 spec의 `$HasMenu`를 씁니다. 1명이면 묻지 않습니다. 2~3명이면 `menu.txt`(UTF-8)의 줄을 `  1) <줄>`로 그대로 출력하고 `번호를 고르세요 [Enter=1]`. 번호나 담당 ID(대소문자 무시)를 받고, 잘못된 답 3번이면 종료 코드 1로 멈춥니다. **첫 답이 "답 없음"이면** macOS의 "대화형 터미널이 아님"과 같이 보고 정리 단계를 건너뛰어 창을 엽니다(macOS는 터미널에서 EOF를 받으면 멈춤. Windows는 둘을 구별할 수 없어서 다름). 잘못된 답 뒤의 "답 없음"은 답할 사람이 있었다는 뜻이므로 macOS처럼 창을 열지 않고 종료 코드 1로 멈춥니다.
- 정리 세션: 고른 담당이 Codex면 먼저 `setup-<X>.json` 사본을 쓰고, 환경변수를 정리한 뒤 **현재 콘솔에서** `& <CLI 경로> [--model <ID>] <정리 첫 지시>`를 실행하고 끝날 때까지 기다립니다. 제한 언어 모드에는 Ctrl+C를 잡을 수단이 없습니다. 다만 Claude Code·Codex는 실행 중 콘솔을 raw 모드로 두어 Ctrl+C를 키 입력으로 받으므로 실행기는 멈추지 않습니다. CLI가 콘솔을 잡기 전에 누른 Ctrl+C는 실행기를 끝냅니다(실제 PC 확인 항목). 끝나면 다시 확인하고, 여전히 비어 있으면 `프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`(Enter·답 없음은 아니오 → 종료 코드 1).
- **경로·사용자 값을 PowerShell 원문에 넣지 않습니다**(PowerShell은 ‘ ’ ‚ ‛도 작은따옴표로 읽음). 창마다 `Start-Process -FilePath <%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe> -WorkingDirectory <루트> -ArgumentList '-NoLogo','-NoProfile','-NoExit','-EncodedCommand',<고정 스크립트>`로 엽니다. 창에는 `-ExecutionPolicy`를 주지 않습니다. `-EncodedCommand`는 스크립트 파일이 아니라 실행 정책이 적용되지 않고, 처음 설계의 `Bypass`는 아무 일도 하지 않으면서 그 창의 CLI와 CLI가 띄우는 PowerShell, CLI를 끝낸 뒤 남는 셸까지 Bypass로 만들었습니다(2026-10-17 검토). 고정 스크립트는 생성할 때 JS에서 UTF-16LE base64로 만든 상수입니다. CLI 경로·모델·첫 지시·창 제목·루트는 **환경변수**(`WORKFLOW_STUDIO_CLI MODEL PROMPT TITLE ROOT`)로 넘깁니다. 자식 스크립트는 값을 읽은 뒤 그 변수를 지우고, 창 제목을 바꾸고(제한 언어 모드에서 막히면 건너뜀), `Set-Location -LiteralPath <루트>` 뒤 `& $cli [--model $m] $prompt`를 실행합니다. `-NoExit`라 CLI를 끝내면 그 창은 프로젝트 폴더의 PowerShell로 남습니다.
- `Start-Process`는 5.1·7 모두 `-WorkingDirectory`를 와일드카드 패턴으로 풉니다. 그래서 `[ ] * ? 백틱`을 백틱으로 이스케이프한 값을 넘깁니다. 지금은 프로젝트 이름에 `[ ]`·백틱이 없고 `workflow.cmd`가 `[ ]` 경로를 멈추므로, 바깥 폴더의 백틱이나 `launch.ps1`을 직접 실행한 경우를 위한 대비입니다. `ROOT` 환경변수는 그래도 다른 곳이 열렸을 때를 위한 대비입니다.
- 환경변수 정리: macOS와 같은 목록과 `TERM=dumb`, 앞 창의 `WORKFLOW_STUDIO_*`, 그리고 `PSExecutionPolicyPreference`를 정리 세션 전과 각 `Start-Process` 전에 실행기 자신의 환경에서 지웁니다(창은 실행기 환경을 물려받음). `powershell.exe -ExecutionPolicy Bypass`는 그 값을 이 변수(Process 범위)에 두고 자식이 물려받으므로, 지우지 않으면 `workflow.cmd`의 Bypass가 정리 세션의 CLI·모든 창·그 안의 셸로 퍼집니다. 실행기는 이미 실행 중이고 다른 스크립트 파일을 실행하지 않으므로 지워도 영향이 없습니다. pwsh(POSIX)는 이 변수를 만들지 않으므로 pwsh 시험은 이 값을 넣은 환경으로 실행기를 돌려 CLI·창에서 사라졌는지 봅니다. Claude Code 창에는 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`을 넣어 `Workflow <X> - Claude Code` 제목을 지키고(6절과 같은 이유), Codex 창과 마지막 창 뒤에는 사용자가 원래 둔 값(없으면 없음)으로 돌려놓습니다. Windows에는 `env -i`에 해당하는 방법이 없어 창은 실행기의 환경에서 목록과 `TERM=dumb`·`GIT_EDITOR=true`만 뺀 나머지를 물려받습니다.
- Windows Codex용 문서 사본(`Snapshot`, Codex 담당만): 정리 세션 전에 `setup-<X>.json`을, 창을 열기 직전(정리 뒤라 새 설명이 들어감)에 `<X>.json`을 `.workflow/runtime/context/`에 씁니다. 형식은 `{"schemaVersion": 1, "agentId": "B", "documents": [{"path", "lines": [...]}...], "missingOptionalDocuments": [...]}`이고, `JSON.stringify(값, null, 2)`와 같은 2칸 들여쓰기·LF입니다. `lines`는 문서를 LF 뒤에서 나눈 줄(줄 끝 LF 포함, CR은 그 줄에 남음)이고, 500 코드 포인트가 넘는 줄은 앞에서부터 500개씩 나눕니다(서로게이트 쌍은 하나로 셈). 차례로 이어 붙이면 원래 문서이고 빈 문서는 `[]`입니다. 배열 항목마다 출력 한 줄이라, 긴 명령 출력의 가운데를 잘라 보여 주는 CLI에서도 남은 부분을 줄 범위로 읽을 수 있습니다(5절 첫 지시, START 문서의 `Get-Content <파일> | Select-Object -Skip 30 -First 30` 예). 처음 설계는 문서마다 `"content"` 문자열 한 줄이었는데, 한글 한 글자가 `\uXXXX` 6바이트라 자리표시 문서만으로 사본이 약 9 KB(가장 긴 줄 약 5.5 KB), 1,000자 한국어 역할 문서를 넣으면 약 14.5 KB였습니다. Codex CLI는 긴 명령 출력의 앞뒤만 남기고 가운데를 잘라 모델에 보여 주므로(알려진 상한은 예전 빌드 약 10 KiB·256줄, 새 빌드 약 1만 바이트 또는 1만 토큰. ChatGPT 앱에 든 Codex CLI 0.163.0-alpha.10.2에서는 바깥 `exec` 도구의 기본 한도 약 1만 토큰에서 잘렸고 Codex가 그 한도를 직접 올릴 수 있었음, 2026-10-17 실제 CLI 2차·MVP_STATUS ⑥) START나 역할 문서 일부가 빠지고, 문서가 한 줄이라 줄 범위로 되읽을 수도 없었습니다(2026-10-17 2차 검토). 지금 크기(담당 2명, 자리표시 문서, JS 교차 확인 결과로 측정): 약 11 KB·118줄, 가장 긴 줄 약 1.7 KB. 1,000자 역할 문서면 약 17 KB이고, 한 줄은 많아야 500자(한글 약 3 KB, 이모지 약 6 KB)입니다. 줄 나누기는 `-csplit '(?<=\n)'`과 서로게이트 쌍을 한 단위로 보는 정규식(`-csplit`)으로 하며 제한 언어 모드에서 돕니다. 2 MiB 상한을 짧은 줄로만 채운 극단적인 경우 pwsh 7에서 약 5.5초(한 줄 형식은 약 2.7초)입니다. `path`는 루트 기준 `/` 경로이며, spec 문서(`.workflow/…`, 없으면 실패) 다음에 `optionalRootDocuments` 중 있는 것(없으면 `missingOptionalDocuments`)이 옵니다. 읽기는 `Get-Content -Raw -Encoding UTF8`(BOM 제거, 빈 파일은 `""`)이고, U+FFFD가 있으면 거부합니다. Get-Content는 잘못된 바이트를 U+FFFD로 바꾸므로 글자 그대로의 U+FFFD와 구별할 수 없어, 안내는 "올바른 UTF-8이 아니거나 깨진 문자(U+FFFD)가 들어 있습니다"입니다. ZIP이 만드는 문서에는 화면 검증(3.3) 덕분에 U+FFFD가 들어가지 않습니다. 파일 크기 합계는 2 MiB 상한입니다. 이스케이프 규칙은 2단계 `context` 명령과 같습니다(`"`→`\"`, `\`→`\\`, `\b \t \n \f \r`, 그 밖의 0x00-0x1F와 0x7F 초과 UTF-16 코드 단위는 `\uXXXX` 소문자, 0x7F는 그대로). 이스케이프할 필요 없는 ASCII 구간은 통째로 두고 나머지는 문자 하나씩 바꿉니다(`-csplit`). 결과가 ASCII인지 다시 확인한 뒤 `Set-Content -Encoding Ascii -NoNewline`으로 씁니다. 쓰기 전에 예전 사본을 지웁니다. 실패하면 이유와 함께 경고하고 그 담당은 `.md`를 직접 읽게 하는 대체 첫 지시로 시작합니다.
- `./workflow context <X>`: 설정한 담당 ID(대소문자 무시)의 창용 사본을 다시 만들고 경로 `.workflow/runtime/context/<X>.json` 한 줄만 출력합니다(에이전트가 문서가 바뀐 뒤 다시 읽을 때 사용. Windows START 문서에 안내). OS·필수 파일 확인 뒤에 처리하고 CLI·Git은 보지 않습니다. 실패는 종료 코드 1, 모르는 ID는 2.
- `--dry-run`: 파일을 쓰거나 Git·CLI·창을 실행하지 않고 macOS와 같은 순서로 출력합니다: `mode=dry-run`, `os=windows`, `root=`, `agents=A B`, `cli.<X>=`, `model.<X>=`, `path.<cli>=`, `git=repo|not-repo|missing|declined`, `context=empty|filled`, `setup=ask|none`, Codex 담당마다 `snapshot.<X>=.workflow/runtime/context/<X>.json`. `setup`에 `skip`이 없는 이유는 답할 사람이 있는지 물어봐야 알 수 있기 때문입니다. CLI가 없으면 `path.*`까지 출력하고 실제 실행과 같이 멈춥니다.
- 시험: `tests/stage1-windows-format.test.mjs`는 어디서나 형식·원문 검사(ASCII·CRLF·BOM, 제한 언어 모드 금지 구문, 사용자 글 없음, 고정 스크립트 디코드)를 하고, PowerShell 7(`pwsh`, 또는 `WORKFLOW_TEST_PWSH`)이 있으면 `$env:OS=Windows_NT`로 실행기를 **제한 언어 모드에서** 실제로 돌립니다(가짜 CLI, `Start-Process`는 가짜 `powershell.exe`가 받아 고정 스크립트를 `pwsh -EncodedCommand`로 실행). 사본은 JS로 따로 만든 결과와 바이트 단위로 비교합니다. `tests/stage1-launcher-windows.test.mjs`는 Windows에서만 cmd·Windows PowerShell 5.1·실제 창으로 같은 흐름을 확인합니다(Node 없는 PATH, `Zone.Identifier` ZoneId=3, Restricted 정책의 바깥 PowerShell에서 `./workflow`, 한글·공백·`& % ! ^` 경로, `%OS%`가 든 바깥 폴더에서 cmd의 `workflow`, PowerShell 7에서 `./workflow`, `[web-app]`·`app [1`·`p [x]`·옆에 `set 2`가 있는 `set [2]` 바깥 폴더에서 실행기가 돌지 않고 멈추는지, 같은 폴더를 관리 공유(`\\localhost\C$\…`, UNC 경로)로 열었을 때 cmd의 `workflow`와 PowerShell의 `./workflow`가 안내로 멈추는지(공유에 닿지 못하면 그 시험만 건너뜀), 창과 CLI에 `PSExecutionPolicyPreference`가 없는지, 모델 있는 담당 뒤의 모델 없는 담당에 `--model`이 붙지 않는지). 이 시험은 `.github/workflows/ci.yml`의 `windows` job(`windows-latest`, `node --test "tests/stage1-*.test.mjs"`)이 돌립니다. **이 job은 2026-10-17 main push부터 돌았고, 첫 실패(`9f046da`) 뒤 `3c1520a`에서 통과했습니다(MVP_STATUS 2026-10-17 절).** 실제 Windows PC 확인은 아직입니다(10절). pwsh 동작 시험은 대화형이 아닌 실행이 오류 레코드 없이 끝나는지도 확인합니다(실행기 `$ErrorActionPreference = 'Stop'`, stderr가 비어 있어야 함). 제한 언어 모드에서 막힌 동작은 종료하지 않는 오류라 종료 코드만으로는 드러나지 않기 때문입니다.

## 8. 화면

- 순서: 01 개발 OS → 02 프로젝트 → 03 작업 방식(템플릿/직접 작성, 담당 수, 역할) → 04 담당 설정(CLI·모델) → 오른쪽 패널(파일 트리, 내용 보기, 다운로드, 누락 목록) → 시작 안내(OS별 `./workflow`, 복사 버튼). 시작 안내는 **처음부터 보이고** 지금 설정에 맞춰 바뀌며, 다운로드 뒤에는 받은 파일 이름이 한 줄 더해집니다(아래 화면 세부). 처음 설계는 "다운로드 뒤"였지만, 받기 전에도 고른 OS의 실행 방법(Windows는 cmd 안내 포함)을 미리 볼 수 있게 하려고 2026-10-17 구현에서 바꿨습니다.
- 누락 목록과 포커스 이동 순서는 화면 순서와 같습니다.
- 담당 수·CLI를 바꿔도 다른 칸의 내용과 포커스를 잃지 않습니다.
- 라디오와 CLI 선택 상자는 렌더할 때마다 저장 상태에서 다시 맞춥니다(브라우저 양식 복원과 어긋나지 않게). 뒤로·앞으로 이동 때 브라우저가 컨트롤러가 그린 **뒤에** 예전 선택을 되살려, 화면은 Windows·Codex인데 ZIP은 macOS·Claude Code가 되는 문제가 있었습니다(2026-10-17 검토). 그래서 모든 라디오(템플릿 라디오 포함)와 선택 상자에 `autocomplete="off"`를 붙여 브라우저가 저장·복원하지 않게 하고(글 칸은 처음부터 붙어 있음), 두 번째 방어로 `pageshow`(복원 뒤, 뒤로·앞으로 이동 때도 옴)에서 모든 값을 상태에서 다시 씁니다. HTML 표준은 라디오에 `autocomplete`를 정의하지 않지만 Chromium·WebKit·Firefox는 이 값으로 양식 복원을 건너뜁니다. 두 방어 중 하나만 있어도 Chromium E2E가 통과하는 것을 확인했습니다.
- 저장 값을 읽지 못하면 원문을 `workflow-studio.stage1.v1.unreadable`로 옮긴 뒤 빈 화면으로 엽니다(덮어써서 잃지 않게). 그 키에 이미 다른 값이 있으면 지우지 않고 `.unreadable.2`~`.unreadable.9` 중 빈 키에 둡니다(같은 원문이 이미 있으면 그대로 씀). 모두 차 있으면 `.unreadable`에 쓰지 못한 경우와 같이 다룹니다(아래 저장).
- CSP 그대로(`script-src 'self'`, 인라인 금지, `connect-src 'none'`). 390px에서 가로 넘침 없음, axe 위반 0.
- 페이지에 `node workflow.mjs`, "Node.js 20", "Windows Terminal 필요" 문구가 없어야 합니다.

화면 세부(2026-10-17 구현. `web/index.html` + `web/stage1-app.mjs`):

- **03 직접 작성의 칸 순서:** 담당 수(1·2·3) → 담당별 역할 카드(A·B·C, 역할 이름·역할 문서, 파일 불러오기) → 공통 지침(선택). 공통 지침을 역할 카드 **뒤**에 둡니다. `validateStage1`의 오류 순서(역할 → 공통 지침)와 템플릿 읽기 전용 보기(역할 → 공통 지침)가 이 순서라서, 누락 목록과 포커스 이동이 화면 순서와 같아집니다(`tests/stage1-page.test.mjs`가 HTML의 칸 순서와 검증 순서를 비교).
- **템플릿:** 목록은 라디오입니다. 고른 템플릿의 담당 수·역할 이름·역할 문서·공통 지침은 고정 글(펼침 상자 안)로만 보여 주고 입력 칸이 없습니다. 담당 수 라디오와 역할 칸은 숨깁니다. 목록이 비어 있으면 "등록된 템플릿이 아직 없습니다. 직접 작성을 선택하세요."
- **04 담당 설정:** 지금 담당 수(또는 템플릿의 담당 수)만큼 카드 제목 `A · <역할 이름 또는 역할 미작성>`, CLI(Claude Code·Codex), 모델(선택, "비워 두면 CLI 기본 모델"). Claude Code일 때만 별칭 목록(`sonnet opus haiku`)을 제안합니다. CLI를 바꿔도 모델 글은 지우지 않습니다. Codex로 바꿨는데 그 별칭이 남아 있으면 칸 아래에 바로 오류로 알리고 다운로드를 막습니다(3.3 모델 규칙). "선택" 표시는 다른 선택 칸처럼 `<label>` 밖에 두어 칸 이름이 "A 담당 모델"입니다("모델 선택"으로 읽히지 않게).
- **역할 이름 길이:** 입력 칸에 `maxlength`를 두지 않습니다. 브라우저의 `maxlength`는 UTF-16 단위를 세서 이모지 같은 문자가 든 40자 이하 이름도 말없이 잘랐기 때문입니다. 40자(코드 포인트) 규칙은 `roleNameError`가 검사하고 칸 아래에 바로 알립니다.
- **바꾸지 않고 숨김:** 모든 입력 칸은 HTML에 고정으로 있고 담당 수·모드·템플릿에 따라 보이거나 숨길 뿐 다시 만들지 않습니다(포커스·글 유지). 템플릿 목록과 고른 템플릿의 읽기 전용 보기만 스크립트가 만듭니다.
- **저장:** 바뀔 때마다 `workflow-studio.stage1.v1`에 저장하고 저장 상태를 표시합니다. 읽지 못하면(JSON이 아니거나 1단계 형식이 아님) 원문을 `.unreadable` 키(위의 번호 규칙)에 쓴 **뒤에** 원래 키를 지우고(옮김) 기본값으로 엽니다. `.unreadable`에 쓰지 못하면 원래 키를 덮어쓰지 않도록 이 화면은 저장하지 않고 그렇게 표시합니다. 브라우저 저장을 쓸 수 없어도 화면은 동작합니다. **다른 탭:** 이 화면은 마지막으로 읽거나 쓴 저장 값을 기억하고, 저장하기 전에 지금 값과 비교합니다. 다른 탭이 다른 설정을 써 두었으면(storage 이벤트, `pageshow`, 저장 직전 비교 중 하나로 알게 됨) 이 탭은 더 저장하지 않고 "저장하지 않음 · 다른 탭에서 설정이 바뀌었습니다(새로 고치면 불러옵니다)"와 토스트로 한 번 알립니다. 처음 구현은 탭마다 바뀔 때마다 전체 상태를 써서, 오래된 탭에서 하나만 바꿔도 다른 탭의 최근 작업이 말없이 사라졌고 두 탭 모두 "저장됨"이라고 했습니다(2026-10-17 검토). 값이 지워졌거나 같은 값이면 잃을 것이 없으므로 계속 저장합니다. 다운로드는 그 탭의 화면 설정으로 그대로 됩니다. 저장하지 않는 두 경우(저장을 쓸 수 없음, 읽지 못한 값을 지키려고 저장하지 않음)는 4초 뒤 사라지는 토스트만이 아니라 다운로드 버튼 아래 저장 상태 줄에도 **처음 열 때부터** 표시합니다(첫 입력 뒤가 아니라).
- **파일 불러오기:** 불러온 글의 줄 끝 CRLF·CR은 LF로 바꿔 저장합니다. 글 칸(`textarea`)의 값은 CRLF를 LF로 바꾸므로, 그대로 두면 화면은 LF인데 저장·ZIP은 CRLF여서 문서의 줄 끝이 섞이고, 첫 입력에서 상태가 말없이 LF로 바뀌어 받은 파일 이름 줄이 사라졌습니다(2026-10-17 검토).
- **누락 목록:** 첫 다운로드(또는 내용 보기) 시도 뒤부터 보이고 입력에 따라 바뀝니다. 버튼을 누를 때마다 개수를 `role="alert"`로 한 번 알리고("확인이 필요한 항목이 N개 있습니다." 빠진 값만이 아니라 잘못된 값도 세므로) 첫 칸으로 포커스를 옮깁니다(입력 중에는 알리지 않음). 입력으로 개수가 달라지면 알림 영역을 알리지 않고 비웁니다(지난 개수가 남아 있지 않게).
- **칸별 오류:** 오류마다 그 칸 바로 아래에 같은 문구를 보이고(`<칸 id>-error`, OS는 묶음 아래, 템플릿은 목록 아래. 빈 템플릿 목록은 안내문이 이미 있어 생략) 칸의 `aria-describedby`로 연결하며, 글 칸에는 `aria-invalid="true"`와 위험 색 테두리를 붙입니다. 390px에서는 목록이 화면 아래에 있어 포커스가 옮겨 간 칸에서 무엇이 틀렸는지 보여야 하기 때문입니다. 첫 시도 전에는 사용자가 쓴 글의 오류(너무 긺, 금지 문자, 잘못된 모델 ID 등)만 바로 보이고, 빈 값은 첫 시도 뒤에 보입니다(프로젝트 이름과 같은 규칙).
- **펼침 상자:** `summary::before`의 +/− 표시는 그림으로만 쓰고 접근 가능한 이름에서는 뺍니다(CSS `content` 대체 글 `/ ""`).
- **시작 안내(`#next-steps`):** 항상 보이며 지금 고른 OS·폴더 이름·담당 수에 맞춘 순서(압축 풀기 → 안쪽 폴더에서 터미널(Windows는 "터미널에서 열기" 또는 탐색기 주소 표시줄의 `powershell`. 앞의 메뉴는 Windows Terminal이 있어야 보이므로 Windows 10에는 없을 수 있음) → `./workflow`(Windows는 cmd의 `workflow`도) → `git init`·정리 담당 질문 → 창 열기와 "CLI가 폴더 신뢰나 로그인을 물으면 그 창에서 답하세요")와 `./workflow` 복사 버튼을 보여 줍니다. 다운로드 뒤에는 받은 파일 이름을 더하고, 포커스는 ZIP 다운로드 버튼에 남기며, 화면 읽기 프로그램에는 상태 영역(`#announcer`) 하나로 한 번만 알립니다. 토스트는 시각용(`aria-hidden`)입니다. 받은 파일 이름 줄은 **지금 설정이 그 ZIP과 같을 때만**(확정 구성 `resolveStage1`이 같을 때) 보입니다. 아래 순서는 늘 지금 설정을 따르므로, 받은 뒤 OS·이름·담당 수·문서를 바꾸면 그 줄이 다른 ZIP을 가리키게 되기 때문입니다. 같은 설정으로 되돌리면 다시 보입니다.
- **시험:** `tests/stage1-page.test.mjs`(HTML 정적 검사, 페이지 id로 만든 가짜 DOM에서 저장·읽기 실패·`.unreadable` 번호 키·2단계 키 불변·칸별 오류·다운로드 뒤 안내·`pageshow` 복원·다른 탭이 저장한 뒤 저장 멈춤(이벤트·`pageshow`·저장 직전 비교)·불러온 CRLF 글·Codex에 남은 Claude Code 별칭·Windows 터미널 여는 방법), `e2e/generator.test.mjs`(데스크톱·390px, 템플릿은 `stage1-templates.mjs`를 브라우저에서 바꿔 끼워 확인. 다른 탭이 설정을 바꾼 뒤 이 탭이 저장을 멈추는지와 브라우저 저장이 막힌 경우의 뒤로·앞으로 이동, 잘못된 모델 ID와 Codex에 남은 별칭의 칸별 오류, Chromium 접근성 트리의 펼침 상자·모델 칸 이름).

## 9. 검증 계획

| 범위 | 방법 |
| --- | --- |
| 구성·문서·ZIP | `tests/stage1-*.test.mjs` 단위 시험(Node 내장만) |
| 2단계 불변 | `STAGE_TWO_DIGESTS` 그대로 통과, import 경계 시험, `package.mjs` 무수정 |
| macOS 실행기 | PATH 스텁(`uname`·`open`·`git`·`xcode-select`·가짜 CLI, Node 없는 PATH)으로 실제 `./workflow` 실행. dash로 문법 검사. 이 Mac에서 실제 Terminal 창 열기(가짜 CLI) |
| Windows 실행기 | 어디서나: 원문 형식·제한 언어 모드 금지 구문 검사. PowerShell 7이 있으면: 제한 언어 모드로 실행기 전체 흐름(가짜 CLI·가짜 `powershell.exe`, 사본을 JS 결과와 비교, stderr 비어 있음). `windows-latest` CI job(PowerShell 5.1, cmd, Node 없는 PATH, 가짜 `.cmd` CLI, MOTW·Restricted 정책 재현, `./workflow`가 `workflow.cmd`로 해석되는지, PowerShell 7에서 `./workflow`, 실제 창). **CI job은 2026-10-17 `3c1520a`부터 통과(MVP_STATUS)** |
| 화면 | 브라우저 E2E(데스크톱·390px, OS·템플릿 주입·담당 1~3·다운로드·압축 해제·`./workflow --dry-run`) |
| 실제 CLI | 사용자 승인 뒤 실제 Claude Code·Codex로 macOS(이 Mac)와 Windows(실제 PC) 각각 확인. 항목은 10절 "실제 CLI 확인". 이 결과만 "실제 CLI 실행" 근거로 셉니다 |
| Windows CI 결과 시점 | `ci.yml`은 push·PR에서만 돌고, 원격에는 main만 두며(AGENT_HANDOFF 3절) main push는 곧 Cloudflare 배포입니다(4절). 그래서 지금 규칙으로는 `windows` job의 첫 결과가 **새 Windows ZIP이 배포되는 push와 동시에** 나옵니다. 2026-10-17 사용자의 "검증·검토 뒤 로컬 main에 병합하고 push" 지시에 따라 **배포와 함께 첫 결과를 받고, 실패하면 바로 고치거나 되돌리는 커밋을 push**합니다(c). 첫 결과: `9f046da`에서 실패 1건(`set [2]` 옆 폴더) → `7d4d508`·`3c1520a`로 고쳐 통과(MVP_STATUS 2026-10-17 절). 병합 전 결과가 필요해지면(임시 브랜치 push, `workflow_dispatch` 뒤 임시 ref 실행) 원격 규칙을 바꾸는 일이므로 사용자에게 먼저 묻습니다 |

## 10. 실제 PC에서만 확인할 수 있는 것

- Windows PowerShell 5.1에서 `./workflow`가 확장자 없는 `workflow`가 아니라 `workflow.cmd`로 해석되는지(CI로 1차 확인)
- PowerShell 7(Windows Terminal 기본 프로필인 경우가 많음)에서 `./workflow`를 실행할 때 `set "PSModulePath="` 뒤 5.1이 기본 모듈을 제대로 읽는지, 담당 창의 PSModulePath에 사용자가 따로 넣은 모듈 폴더가 남는지(CI로 1차 확인)
- 바깥 폴더 경로에 `%이름%`이 있을 때 PowerShell의 `./workflow`가 실제로 실패하는지(추론. README는 cmd의 `workflow`를 안내)
- 탐색기 "압축 풀기"가 한글 폴더 이름(UTF-8 플래그)을 제대로 푸는지
- macOS Archive Utility가 0755를 복원하는지, 격리 속성이 붙은 `workflow`를 Terminal에서 실행할 때 막히지 않는지
- `open -a Terminal`이 권한 창 없이 창을 여는지, Downloads·Documents 아래 폴더에서 Terminal의 파일 접근 권한 창이 뜨는지
- Smart App Control·그룹 정책이 켜진 Windows에서 `-ExecutionPolicy Bypass -File`이 실행되는지
- AppLocker·WDAC로 실제 제한 언어 모드가 걸린 Windows에서 `launch.ps1`과 창 스크립트가 끝까지 도는지(시험은 PowerShell 7에서 언어 모드를 바꿔 흉내 냄)
- Windows 11 기본 터미널이 Windows Terminal일 때 `Start-Process`가 담당마다 창(또는 탭)을 열고 환경변수가 그대로 넘어가는지, 창 제목이 바뀌는지
- 정리 세션에서 Claude Code·Codex가 Ctrl+C를 키로 받아 실행기가 살아남는지, `/exit`·`/quit` 뒤 창들이 열리는지(macOS 2차로 확인, Windows는 남음)
- Windows의 `[ ]` 경로: `workflow.cmd`가 한국어 안내로 멈추는지(CI로 1차 확인), PowerShell 5.1의 바깥 `./workflow`가 그런 경로에서 `workflow.cmd`를 찾는지 자체
- Windows의 UNC 경로(네트워크 공유, 공유로 옮긴 문서 폴더, `\\wsl.localhost\…`): `workflow.cmd`가 한국어 안내로 멈추는지(관리 공유로 CI에서 1차 확인), 네트워크 드라이브로 연결한 경로에서는 그대로 도는지
- macOS 창에서 CLI를 끝내면(`/exit`·`/quit`, 로그인 전이라 시작 실패) 그 창이 사용자의 셸로 프로젝트 폴더에 남는지, 그 셸에서 `exit`하면 Terminal의 "셸이 종료되면" 설정대로 창이 끝나는지(셸이 남는 것은 macOS 2차의 드라이버 창으로 확인, 로그인 전 시작 실패와 `exit` 뒤는 남음)
- macOS에서 npm으로 설치한 CLI(`#!/usr/bin/env node`)가, node가 실행기를 돌린 셸에만 있는 경우(그 세션에서만 `nvm use`)에도 창에서 시작되는지(macOS 2차에서 npm 방식 래퍼가 `.command`의 PATH로 시작하는 것은 확인, nvm만 있는 경우는 남음)
- Claude Code 창의 제목이 `Workflow <X>`로 남는지, Codex 창의 제목이 Codex에 의해 바뀌는지(macOS 2차로 확인: CLI가 보내는 제목 기준으로 Claude Code는 남고 Codex는 바꿈. Terminal 제목 표시줄은 보지 않음)
- 창에서 `Get-ExecutionPolicy -List`의 Process 범위가 `Undefined`인지(실행기의 Bypass가 남지 않음)

### 실제 CLI 확인 (사용자 승인 뒤, OS마다)

예전 체크리스트(FOLLOW_UP의 `node workflow.mjs start` 절)를 대신합니다. 아래는 실제 Claude Code·Codex를 실행해야만 알 수 있어 자동 시험이 대신하지 못합니다. macOS와 Windows에서 각각, 담당 1·2·3명, 설명 빈 경우와 채운 경우, Claude Code·Codex(가능하면 npm 설치와 공식 설치 각각)로 확인하고 [MVP_STATUS](MVP_STATUS.md)에 "실제 CLI 실행" 근거로 따로 적습니다.

1. CLI 버전(`claude --version`, `codex --version`)과 설치 방식, OS 버전을 기록합니다.
2. 처음 여는 폴더에서 각 CLI의 폴더 신뢰·로그인 화면이 뜬 뒤에도 첫 지시가 전달되는지(창과 정리 세션 모두).
3. 각 담당이 자기 문서를 읽고 역할을 **한국어로** 짧게 요약한 뒤 기다리는지. 다음 일을 스스로 시작하지 않는지.
4. 시작 뒤 `git status`(또는 파일 목록)에 새 파일·바뀐 파일이 없는지(`.workflow/runtime/` 제외). 특히 Windows Codex가 도우미 스크립트·임시 읽기 파일·문서 사본을 만들지 않고 인코딩 설정을 바꾸지 않는지.
5. Windows Codex가 `.workflow/runtime/context/<X>.json`을 읽고 한국어를 깨짐 없이 이해하는지. 5~20 KB의 한국어 역할 문서로 Codex가 한 번에 보여 주는 출력 상한(7절)을 기록하고, 출력이 잘렸을 때 남은 줄 범위를 읽기 전용 명령으로 이어 읽어 문서 전체를 받는지(사본은 문서 한 줄이 JSON 한 줄). 잘린 채로 넘어가면 첫 지시나 사본 형식을 고칩니다.
6. 웹에서 고른 모델이 적용되는지(각 CLI의 `/status` 등). 별칭 `sonnet`·`opus`·`haiku`가 설치된 Claude Code에서 그대로 통하는지.
7. 담당 1명·빈 설명: A가 먼저 묻고 `.workflow/PROJECT_CONTEXT.md`를 다시 쓰며 표식을 지우는지.
8. 담당 2~3명·빈 설명: 고른 정리 담당이 현재 터미널에서 묻고 파일을 쓰는지, 종료 뒤 실행기가 "정리되었습니다"로 넘어가는지(Windows Codex는 `apply_patch`로 UTF-8 저장).
9. Windows Codex 창에서 `./workflow context <X>`가 Codex의 셸·샌드박스 안에서 실행되고 사본을 새로 쓰는지.
10. npm 설치의 `claude.cmd`·`codex.cmd`가 cmd를 거쳐 첫 지시를 그대로 받는지(Windows).
11. 창에서 응답 중 Ctrl+C가 응답만 멈추는지, `/exit`·`/quit` 뒤 창이 프로젝트 폴더의 셸로 남는지.
12. 창을 연 채로 `./workflow`를 다시 실행하면 창이 새로 열리고 오류가 없는지.

**macOS 결과 1차(2026-10-17, 이 Mac, MVP_STATUS 같은 날 절의 "1차"):** Claude 앱에 든 Claude Code 2.1.299와 ChatGPT 앱에 든 Codex CLI 0.163.0-alpha.10.2를 PATH에 임시로 연결해 확인했습니다. 담당은 2명(A Claude Code·`sonnet`, B Codex)이고 설명이 채워진 경우와 빈 경우를 봤습니다. 1·2·3·4·8번은 확인했습니다. 6번은 `--model sonnet`이 Sonnet 5.5로 시작한 것을 확인했습니다. 2번에서 한 가지를 발견했습니다. Claude Code의 폴더 신뢰 화면은 기본 선택이 `No, exit`이라 Enter만 누르면 종료됩니다. 실행기는 그 경우 "그대로 열까요? [y/N]"로 안전하게 멈췄고, 정리 세션 안내, 창을 연 뒤의 마지막 안내(Claude Code 담당이 있을 때), README, 화면의 시작 안내와 사용법 대화상자에 `Yes, I trust this folder`를 고르라는 문장을 넣었습니다(`CLAUDE_TRUST_HINT`). 남은 것: Windows 전부, 담당 1명·3명, 5·7·9·10·11·12번, npm 설치 CLI, Terminal이 꺼진 상태에서 시작해 `env -i` 경로로 Terminal이 새로 뜨는 경우(확인한 실행은 이미 떠 있던 Terminal이었음). 일부는 아래 2차에서 확인했습니다.

**macOS 결과 2차(2026-10-17, 이 Mac, MVP_STATUS 같은 날 절의 "2차"):** 같은 CLI로 실제 모델을 돌렸습니다. 담당 1명은 Claude Code `haiku`·빈 설명, Claude Code 전체 ID `claude-sonnet-5-5`·채운 설명, Codex·빈 설명, Codex·채운 설명이었습니다. 담당 2명은 Terminal이 꺼진 상태에서 시작한 경우(npm 방식 `#!/usr/bin/env node` 래퍼)와 빈 설명에서 Ctrl+C를 본 경우, 3명은 한글·공백 폴더 이름·빈 설명·정리 담당 B=Codex였습니다. 입력은 에이전트가 시험용 pty 드라이버로 넣었습니다. 실제 Terminal.app 창은 Terminal이 꺼진 상태에서 시작한 2명 실행과 표식 확인(가짜 CLI)뿐이고, 나머지 창(담당 1·3명, 2명의 Ctrl+C 확인)은 그 드라이버에서 `.command`를 실행했습니다. 확인한 것: 1번(버전만 기록, macOS 27.0.1, `--version` 출력은 남기지 않음), 2·3·4번, 6번(Claude Code 별칭과 전체 ID, Codex는 기본 모델만), 7번(두 CLI 모두), 8번, 11·12번(드라이버 창), 5번 중 사본 형식과 잘린 출력 이어 읽기(바깥 `exec` 도구의 기본 한도 약 1만 토큰, 이 Mac의 zsh에서). 또 `env -i`로 Terminal이 새로 뜰 때 PATH·HOME·LANG이 정상이고 에이전트 세션 표식이 창의 CLI에 넘어가지 않는 것(표식 28개가 있는 셸에서 실행, 가짜 CLI), npm 방식 래퍼가 `.command`의 PATH로 node를 찾아 창에서 시작되는 것(이 Mac은 로그인 셸에도 Homebrew node가 있어 nvm 경우와 같지는 않음), CLI가 끝난 뒤 창이 프로젝트 폴더의 셸로 남는 것(드라이버 창의 `/exit`·`/quit`, 실제 Terminal은 CLI를 강제로 끝낸 경우), Claude Code가 보내는 창 제목이 `Workflow <X>`로 남는 것도 확인했습니다. 발견: Codex는 창 제목을 바꿉니다(6절). 대기 중에는 Ctrl+C 한 번에 끝나고, 응답 중에는 취소·백그라운드·종료 메뉴를 띄웁니다. 앱에 든 버전은 공용 백그라운드 서버에 붙어, 명령을 그 서버의 환경에서 실행하는 것으로 보입니다(`/quit` 뒤에도 작업이 남을 수 있음). 이 Mac의 서버는 1차 때 표식 약 30개를 가진 채 떠서, Codex 담당이 실행한 명령에는 창의 환경 정리가 닿지 않았을 수 있습니다(확인 뒤 사용자 요청으로 종료함). 위의 "표식이 넘어가지 않음"은 창의 CLI 프로세스 기준입니다. `-c`를 주면 서버 없이 실행합니다. 남은 것: Windows 전부(5번의 PowerShell 부분, 9·10번 포함), 공식·npm 설치본 자체, node가 nvm으로만 있는 경우, 웹에서 고른 Codex 모델, 로그인 전 시작 실패와 로그인 화면 뒤 첫 지시 전달(이미 로그인된 상태였음), 실제 Terminal.app 창에서 담당 1·3명·Ctrl+C·`/exit`·`/quit`, CLI 뒤 남은 셸에서 `exit`했을 때 창이 끝나는지, Claude Code 기본 권한 모드의 쓰기 승인, 담당 2~3명 정리 세션에서 한 항목씩 묻기·요약 확인을 끝까지 따른 경우(담당 1명 창에서는 Codex만 한 항목씩 물음. Claude Code는 여섯 항목을 한 번에 물은 뒤 요약을 확인받음), Archive Utility 더블클릭, Downloads·Documents 폴더의 권한 창, Codex 창 제목·공용 서버 처리(사용자 결정).
