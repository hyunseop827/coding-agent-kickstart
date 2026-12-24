# 1단계 설계

1단계 요구사항과 구현 규칙입니다. 구현·시험·검토는 이 문서를 기준으로 합니다. 문서와 코드가 다를 때: "결정됨, 구현 전"으로 표시된 곳은 코드를 고칠 일입니다. 그 밖에는 어느 쪽이 맞는지 정하고(모르면 묻습니다) 문서를 먼저 고친 뒤 코드를 맞춥니다. 지금 상태와 남은 일은 [MVP_STATUS](MVP_STATUS.md)에 있습니다.

## 1. 목표

웹에서 정한 설정을 ZIP으로 받고, 압축을 푼 폴더에서 **명령 하나로** 담당마다 창이 열려 각 CLI가 자기 문서를 읽고 시작하게 한다. 사용자 PC에는 쓰려는 CLI(Claude Code, Codex)의 설치·로그인만 필요하다.

## 2. 요구사항

### 2.1 웹 흐름

| 순서 | 내용 |
| --- | --- |
| 1 | **개발 OS:** macOS, Windows, Linux 중 하나(필수, 기본값 없음) |
| 2 | **프로젝트 이름**(필수, ZIP 안 폴더 이름)과 **프로젝트 설명**(선택. 비우면 실행할 때 정리) |
| 3 | **작업 방식:** 템플릿 또는 직접 작성(필수, 기본값 없음). 직접 작성이면 담당 수도 고른다(기본값 없음) |
| 4 | **담당 에이전트:** 담당 수만큼 칸이 보인다. 담당마다 CLI(Claude Code / Codex, 필수, 기본값 없음)와 모델(선택). ID는 A부터 차례로 |
| 5 | **ZIP 다운로드:** `<폴더 이름>/` 폴더째 압축. 파일 이름은 `<폴더 이름>.zip` |

| 구분 | 템플릿 | 직접 작성 |
| --- | --- | --- |
| 담당 수 | 템플릿이 정함 | 사용자가 고름 |
| 역할 이름·역할 문서·공통 지침 | 템플릿이 줌. **수정 불가**(읽기만) | 담당마다 역할 이름·역할 문서(필수), 공통 지침(선택) |

- **담당 수:** 1~4명, ID는 A~D(예: 기획·설계·구현·리뷰를 한 명씩. 역할 이름은 자유).
- **템플릿 목록:** "설계·구현·검증"(`design-build-verify`, 담당 2명), "설계·구현·자체 리뷰"(`design-build-self-review`, 담당 1명), "빠른 MVP"(`quick-mvp`, 담당 1명), "보안 점검"(`security-review`, 담당 1명), "오케스트레이션"(`orchestration`, 담당 1명). 흐름은 [시나리오 4](SCENARIOS.md#시나리오-4--템플릿-설계구현검증으로-일하기)·[시나리오 5](SCENARIOS.md#시나리오-5--템플릿-설계구현자체-리뷰로-일하기)·[시나리오 6](SCENARIOS.md#시나리오-6--템플릿-빠른-mvp로-일하기)·[시나리오 7](SCENARIOS.md#시나리오-7--템플릿-보안-점검으로-일하기)·[시나리오 8](SCENARIOS.md#시나리오-8--템플릿-오케스트레이션으로-일하기). 앞의 두 템플릿의 공통 지침은 2절부터 글자까지 같고(`npm test`가 확인), 담당 수 때문에 다른 것은 1절과 역할 문서에만 둔다. "빠른 MVP"·"보안 점검"·"오케스트레이션"은 공통 지침을 따로 쓴다. 글의 원본은 `web/stage1-templates.mjs`다.

### 2.2 실행 흐름

1. 압축을 풀면 생기는 `<폴더 이름>/`이 곧 프로젝트 폴더다. 기존 프로젝트에 붙이는 경우는 없다고 보고 안내하지 않는다.
2. 그 폴더의 터미널에서 `./workflow`(macOS·Linux의 셸, Windows PowerShell). Windows cmd에서는 `workflow`.
3. 창을 열기 전에 차례로 확인한다.
   1. **OS:** 다른 OS용 ZIP이면 "이 ZIP은 ○○용입니다. 웹에서 ○○를 골라 다시 받으세요"를 보이고 멈춘다.
   2. **CLI:** 설정한 CLI가 없으면 무엇이 없는지 알리고 멈춘다.
   3. **Git:** Git이 있고 저장소가 아니면 `Git 저장소로 만들까요? (git init) [Y/n]`. 거절하면 다음부터 묻지 않는다. Git이 없으면 한 줄 안내만 하고 계속한다.
   4. **프로젝트 설명:** 비어 있고 담당이 2명 이상이면 "누구와 정리할까요?"(설정한 담당만, Enter=A). 고른 담당이 **지금 터미널에서** 묻고 `.workflow/PROJECT_CONTEXT.md`를 쓴다. 그 CLI를 끝낸 뒤에도 비어 있으면 `프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`. 담당이 1명이면 묻지 않고, 그 담당이 창에서 시작하자마자 정리한다.
   5. **창 열기:** 담당 수만큼 새 창(macOS는 `./workflow`를 실행한 앱: Ghostty면 Ghostty, 그 밖에는 Terminal. 폴더 경로에 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal. Linux도 `./workflow`를 실행한 터미널 앱이고, 모르는 앱이면 시스템의 기본 터미널. Windows는 기본 터미널)을 열고, 각 창에서 CLI를 웹에서 고른 모델과 첫 지시(5절)로 시작한다.
4. 각 담당은 `AGENTS.md`(CLI가 스스로 읽음)의 시작 절차대로 프로젝트 설명과 자기 역할 문서를 읽고, 역할을 3줄 이내로 요약한 뒤 요청을 기다린다.
5. 담당 사이 전달은 **수동**이다. 담당이 넘길 내용을 짧게 정리하면 사용자가 받을 담당의 창에 옮긴다.

### 2.3 지킬 조건

- macOS, Windows, Linux를 **함께** 지원한다. Linux는 배포판을 정해 두지 않는다: `/bin/sh`와 util-linux의 `setsid`, 데스크톱의 터미널 앱이 있으면 된다.
- 더블클릭이 아니라 터미널 명령으로 실행한다. 이유: 더블클릭 실행은 OS 보안 경고에 막힌다.
- 모델은 웹에서만 고른다. 시작할 때 묻지 않는다. 바꾸려면 CLI 안에서 `/model`.
- 담당은 목록으로 다룬다(코드에 A/B를 고정하지 않음).
- **담당이 읽는 문서는 셋이다:** `AGENTS.md`(작업 방식: 담당 표·공통 지침·규칙), `.workflow/PROJECT_CONTEXT.md`(프로젝트 설명), `.workflow/agents/<X>.md`(역할). 이유: 문서가 적어야 하고, 같은 내용을 담당마다 되풀이하지 않는다.
- **`AGENTS.md`는 CLI가 시작할 때마다 스스로 읽는다:** Codex는 직접, Claude Code는 `CLAUDE.md`의 `@AGENTS.md` 한 줄로 읽는다(`CLAUDE.md`는 Claude Code 담당이 있을 때만 만든다). 이유: 새 대화(`/clear`·`/new`), 대화 요약, 직접 다시 켠 CLI에서도 규칙이 남는다. Claude Code는 옛 판이거나 위쪽 폴더에 `CLAUDE.md`가 있으면 `AGENTS.md`만으로는 읽지 않는다.
- **같은 CLI의 담당도 구별한다:** 첫 지시와 CLI 자체 지침(Claude Code `--append-system-prompt`, Codex `-c developer_instructions=…`)에 담당 ID를 넣는다(5절). 이유: 같은 CLI의 담당은 같은 `AGENTS.md`를 읽는다. 자체 지침은 새 대화·요약 뒤에도 남는다(실제 CLI, 2026-10-18). ID를 모르면(직접 켠 CLI) 담당이 사용자에게 묻는다. 담당이 1명이면 A로 일한다.
- **다시 읽기:** 시작할 때 두 `.workflow` 문서를 읽고 수정 시각을 확인해 두며, 새 작업마다 수정 시각만 보고 바뀐 문서만 다시 읽는다. 이유: 처음 한 번만 읽으면 몰래 바뀐 문서를 놓쳤고, 매번 다 읽으면 작업마다 문서 길이만큼 대화가 커졌다(실제 CLI, 2026-10-17). `AGENTS.md`를 고치면 창을 새로 연다(CLI가 시작할 때 읽음).
- **`AGENTS.md` 크기:** 공통 지침은 5,000자까지다. 이유: Codex는 `AGENTS.md`를 모두 합쳐 32KiB까지만 읽고 넘는 부분을 말없이 자른다(소스 기준). 길이 상한을 모두 채워도 24KiB 이하인지 시험이 본다.
- `./workflow`는 `AGENTS.md`·`CLAUDE.md`를 다시 쓰지 않는다. 만든 뒤에는 사용자 파일이다.

### 2.4 1단계에서 빼는 것

담당 사이 자동 연계(2단계), 작업 현황·대시보드(3단계), 웹 원격 지시(4단계)(2~4단계는 보류, [AGENTS.md](../AGENTS.md) 2절), macOS에서 Terminal·Ghostty 밖의 터미널 앱으로 창 열기(iTerm2 등), 여러 작업 방식 저장, 구성 백업·불러오기, 기존 프로젝트에 붙이기.

## 3. 구조

### 3.1 파일

- `web/`에는 1단계 파일만 둔다: `index.html`, `style.css`, `theme.js`, `fonts/`, `stage1-*.mjs`. 예전 2단계 코드(생성기, ZIP 템플릿, 기록 서버 `server/`)는 지웠다. 2단계(보류)를 다시 꺼내면 새로 설계한다.
- `stage1-*` 모듈은 옆의 `stage1-*` 모듈만 import한다(`tests/stage1-boundary.test.mjs`가 `web/`의 파일 목록과 import를 본다).
- ZIP 작성기의 바이트는 `tests/stage1-zip.test.mjs`의 고정 해시가 지킨다.

### 3.2 모듈

| 모듈 | 내용 |
| --- | --- |
| `stage1-config.mjs` | 상태 형식, 기본값, 정규화, 검증, 템플릿 반영(`resolveStage1`), 폴더 이름 규칙, 지울 환경변수 목록 |
| `stage1-templates.mjs` | `STAGE1_TEMPLATES`(배포할 템플릿 목록), 역할 이름·문서 규칙, 접힌 문서의 한 줄 요약(`documentSummary`) |
| `stage1-prompts.mjs` | 첫 지시·담당 ID 지침(5절)과 `isSafePrompt` |
| `stage1-zip.mjs` | ZIP 작성기(같은 입력이면 같은 바이트, 항목별 Unix 권한) |
| `stage1-documents.mjs` | ZIP 안 Markdown 문서(`AGENTS.md`, `CLAUDE.md`, README, 프로젝트 설명, 역할 문서) |
| `stage1-launcher-posix.mjs` | macOS·Linux `workflow`(다른 부분은 `MACOS`·`LINUX`에 모음), Windows ZIP의 sh 안내 스텁 |
| `stage1-launcher-windows.mjs` | Windows `workflow.cmd`·`launch.ps1`, macOS·Linux ZIP의 cmd 안내 스텁 |
| `stage1-package.mjs` | 위를 모아 파일 목록과 ZIP을 만듦(`buildStage1Spec`, `buildStage1Zip`) |
| `stage1-app.mjs` | 화면 컨트롤러 |
| `theme.js` | 라이트·다크 테마 선택(`<head>`의 클래식 스크립트, import 없음). 규칙은 [UI_THEME](UI_THEME.md) |

### 3.3 구성 형식과 검증

- 브라우저 저장: 탭마다 따로인 `sessionStorage`의 `coding-agent-kickstart.stage1.v1`. 그 탭의 설정은 새로 고침과 뒤로·앞으로 이동(`performance`의 navigation type이 `reload`·`back_forward`)일 때만 되살리고, 그 밖에 들어오면(새 탭, 같은 탭에서 주소·링크·북마크로 다시 옴) 읽지 않고 지운 뒤 빈 화면으로 연다. 이유: 들어올 때마다 지난 선택이 되살아나 바로 다운로드할 수 있게 되지 않게(2026-10-29 사용자 결정). 탭을 복제하면 그때의 설정이 복사되고, 브라우저가 되살린 탭(닫은 탭 다시 열기, 이전 탭 이어서 열기)은 브라우저가 주는 navigation type에 따라 남을 수 있다.
- 상태: `{format:'coding-agent-kickstart.stage1', version:1, os, project:{name, context}, mode:'custom'|'template'|null, templateId, agentCount:1~4|null, commonInstructions, agents:{A:{cli:'claude'|'codex'|null, model, roleName, roleDocument}, …}}`. 숨긴 담당 칸의 내용도 남긴다(담당 수를 다시 늘리면 복원).
- **기본 선택 없음:** 화면은 빈 상태(`createStage1Blank`: OS·작업 방식·담당 수·CLI 모두 없음, 글은 빈칸)로 시작한다. 이유: 네 단계를 모두 사용자가 직접 골라야 ZIP을 받게 하려는 것(2026-10-26 사용자 결정). `createStage1Defaults`(직접 작성, 담당 2명, A Claude Code·B Codex)로 화면이 시작하지는 않는다. 시험과 실제 CLI 하네스가 완성된 설정을 만드는 바탕이다.
- 정규화: 모르는 키는 버리고, 고를 값(OS·작업 방식·담당 수·CLI)이 없거나 틀리면 빈 값(null)으로 두고(기본값으로 채우지 않음), 글은 그대로 둔다. 다른 형식·버전은 한국어 오류로 거부한다.
- **내부 이름:** 저장 키·형식 이름·빈 설명 표식은 `coding-agent-kickstart`로, Windows 창 환경변수는 `CODING_AGENT_KICKSTART_`로 시작한다. 2026-12-24까지 받은 ZIP의 빈 `PROJECT_CONTEXT.md`에는 표식이 옛 가제로 적혀 있어, 그 파일을 새 ZIP의 폴더에 옮기면 새 실행기는 채워진 설명으로 본다. 옛 표식은 알아보게 하지 않는다. 이유: 주소를 알리기 전이라 그런 ZIP은 저장소 주인에게만 있고, ZIP README의 "설정 바꾸기"대로 하면 아무것도 더하지 않은 빈 파일은 새것으로 바뀐다. 담당이 `## 실행·검증 명령` 같은 절을 더해 둔 빈 파일을 되돌려 놓을 때는 첫 줄을 새 표식으로 바꾼다.
- `resolveStage1`이 다운로드용 확정 형식을 만든다. 템플릿 모드에서는 담당 수·역할·공통 지침을 **템플릿에서만** 가져온다. CLI·모델은 두 모드 모두 화면 값이다. ZIP 문서는 이 형식으로 만든다.

| 항목 | 규칙 |
| --- | --- |
| OS | `macos`, `windows`, `linux` 중 하나 |
| 프로젝트 이름 | 아래 폴더 이름 규칙 |
| 프로젝트 설명 | 0~100,000자. 빈 설명 표식(4절)을 어디에도 넣을 수 없다 |
| 작업 방식 | `template` 또는 `custom`(필수) |
| 담당 수 | 직접 작성이면 1~4(필수) |
| 역할 이름 | 1~40자(코드 포인트, 앞뒤 공백 제외), 한 줄, 제어문자 금지. 이유: `menu.txt`로 터미널에 그대로 출력된다 |
| 역할 문서·공통 지침 | 역할 문서 1~100,000자(필수), 공통 지침 0~5,000자(2.3). 프로젝트 설명까지 셋 모두 글을 닫는 맨 끝 줄바꿈 하나는 세지 않는다(ZIP의 문서에 어차피 더해짐) |
| CLI | 보이는 담당마다 `claude` 또는 `codex`(필수) |
| 모델 | 비우면 CLI 기본값. 있으면 `/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/`. Codex 담당에는 Claude Code 별칭(`sonnet` `opus` `haiku`)을 쓸 수 없다. 이유: Codex가 첫 턴에 거부한다 |

- **글자 수:** 역할 이름·폴더 이름은 코드 포인트로, 나머지(프로젝트 설명, 역할 문서, 공통 지침, 템플릿 이름·설명)는 UTF-16 단위(JS `length`)로 센다.
- **제어문자:** C0·C1, 짝 없는 서로게이트, U+2028·U+2029, 양방향 제어(U+202A~202E, U+2066~2069).
- **깨진 문자 금지:** 사용자가 쓰는 모든 글에서 U+FFFD와 짝 없는 서로게이트를 막는다. 이유: ZIP에 U+FFFD로 들어가고, Windows 실행기는 그 문서의 Codex 사본을 만들지 못한다.
- **폴더 이름:** 앞뒤 공백 없이 1~64자. 한글 허용, 제어문자 금지. 고쳐 쓰지 않고 거부한다.
  - `` \ / : * ? " < > | `` 금지: OS 파일 이름 규칙.
  - `[ ]`와 백틱 금지: Windows PowerShell 5.1이 실행기 경로를 와일드카드로 풀어 실행기가 돌지 않거나 옆 폴더의 실행기를 돌린다.
  - `%` 금지: cmd가 경로의 `%이름%`을 환경변수로 바꾼다. 바깥 폴더 경로의 `%`는 막지 못한다. 그 경우 PowerShell의 `./workflow`가 실패할 수 있어 ZIP의 README가 cmd의 `workflow`를 안내한다.
  - `.`으로 시작하거나 `.`·공백으로 끝나면 안 된다. Windows 예약 이름(`CON PRN AUX NUL COM1-9 LPT1-9`, `COM¹²³ LPT¹²³`, 확장자 붙은 형태, 대소문자 무시) 금지.

### 3.4 템플릿 형식

```js
{id:'review-flow',             // /^[a-z][a-z0-9-]{0,63}$/, 겹치면 안 됨
 name:'설계·구현·리뷰',          // 한 줄 1~100자
 description:'…',              // 300자 이하
 commonInstructions:'…',       // 선택, 5,000자 이하
 agents:[{id:'A', roleName:'설계', roleDocument:'…'}, …]}   // 1~4명, id는 A부터 차례로
```

- 역할 이름·문서는 직접 작성과 같은 규칙이다. 모든 글에 깨진 문자 금지.
- `npm test`가 배포할 목록 전체의 형식을 검사한다(`tests/stage1-templates.test.mjs`). 잘못된 템플릿은 배포를 막는다.

## 4. ZIP 내용

모든 경로는 `<폴더 이름>/`으로 시작한다. 디렉터리 항목은 넣지 않는다.

| 경로 | macOS·Linux ZIP | Windows ZIP |
| --- | --- | --- |
| `AGENTS.md` | 작업 방식(담당 표·공통 지침·규칙) | 같음(+ Windows 명령, Codex 사본·파일 읽기/쓰기 규칙) |
| `CLAUDE.md` | `@AGENTS.md` 한 줄(Claude Code 담당이 있을 때) | 같음 |
| `README-workflow.md` | OS별 안내 | OS별 안내 |
| `workflow` | 실행기(POSIX sh, LF, 0755) | 안내 스텁(sh, 0755) |
| `workflow.cmd` | 안내 스텁("이 ZIP은 macOS용"·"Linux용") | 진입 파일(ASCII, CRLF) |
| `.workflow/.gitignore` | `runtime/` | `runtime/` |
| `.workflow/PROJECT_CONTEXT.md` | 설명, 또는 빈 표식과 정리 방법 | 같음 |
| `.workflow/agents/<X>.md` | 역할 문서 | 역할 문서 |
| `.workflow/start/launch.ps1` | 없음 | 실행기(UTF-8 BOM, CRLF) |
| `.workflow/start/menu.txt` | 담당 2명 이상일 때 | 담당 2명 이상일 때 |

- `.mjs`와 Node 실행기는 없다.
- **`README-workflow.md`:** 처음 쓰는 사람이 이것만 보고 끝까지 갈 수 있게 쓴다. 준비물(고른 CLI만, 템플릿이면 Git도), 시작하기, 첫 일 맡기기, 권한·사용량·보내는 것, 설정 바꾸기, 문제 해결, 만든 곳과 사용 조건이 있다.
  - 사이트·저장소 주소, 사용 조건, CLI마다의 설치 안내와 계정은 `web/stage1-documents.mjs`의 상수다. 화면의 같은 글은 `tests/stage1-page.test.mjs`가 이 상수와 비교한다.
  - "확인한 환경"(`CHECKED`)은 실제 확인(10절)을 새로 할 때마다 고친다. 이 날짜가 ZIP이 얼마나 오래된 것인지도 알려 주므로 ZIP에 만든 날짜나 버전을 따로 넣지 않는다.
  - 새 ZIP을 일하던 폴더에 합칠 때 macOS는 `ditto`, Linux는 `cp -rT`를 쓴다. 이유: Finder의 "대치"는 폴더를 코드까지 통째로 지우고, `cp -R <폴더>/. .`은 끌어다 놓은 경로 끝에 붙는 공백 때문에 디스크 전체를 복사하는 명령이 될 수 있다.
- **모든 항목에 Unix 권한**을 기록한다(made by `0x0314`; `workflow`는 0755, 나머지 0644). 이유: macOS `/usr/bin/unzip`은 made by가 FAT인 항목의 한글 이름을 풀지 못한다.
- **Codex 공용 서버:** Codex(npm 설치 포함)는 백그라운드 서버(`~/.codex/packages/app-server-daemon/…/codex app-server`)를 하나 띄워 같이 쓰지만, 실행기처럼 `-c`로 설정을 넘기면 그 서버를 쓰지 않고 자기 안에서 돈다(Codex 0.163.0: 화면 경고 `Running without the shared background server: command-line configuration overrides (-c, …) requires embedded mode.`, 서버가 꺼져 있으면 띄우지도 않음). 그래서 담당 창과 정리 세션의 Codex에는 다른 프로그램에서 뜬 서버의 환경이 닿지 않고, 창을 닫으면 함께 끝나므로 README에 서버 안내를 두지 않는다. 실행기는 서버를 건드리지 않는다(사용자의 다른 Codex 작업이 끊기므로).
- **사용자가 쓴 글은 sh·cmd·ps1 원문에 넣지 않는다.** 원문에는 검증된 토큰(담당 ID, CLI 종류, 모델 ID, 담당 수)과 고정 ASCII 첫 지시·담당 ID 지침만 들어간다.
- `menu.txt`: 담당 순서대로 `A · <역할 이름> (Claude Code)`(Codex는 `(Codex)`), UTF-8, LF. 실행기는 해석하지 않고 출력만 한다.
- **빈 설명 표식:** `<!-- coding-agent-kickstart:context-empty -->`. 실행기는 이 표식이 `PROJECT_CONTEXT.md` **어디에든** 있으면 비어 있다고 본다. 이유: "한 줄 전체" 규칙은 OS마다 공백·BOM 처리가 달라 판단이 어긋났다. 설명을 정리한 담당은 파일을 다시 쓰며 표식을 지운다.
- **빈 `PROJECT_CONTEXT.md`:** 표식과 "정리 방법"(묻기 → 요약 확인 → 파일을 통째로 다시 쓰기)이 들어 있다. 정리한 담당이 파일을 다시 쓰면 둘 다 사라진다. 이유: 한 번만 쓰는 정리 안내를 따로 두거나 `AGENTS.md`에 넣지 않으려고(`AGENTS.md`는 모든 대화에 계속 들어간다).
  - 묻는 항목에 실행·검증 명령(빌드·시험·실행 명령)이 있고, 다시 쓸 때 항목마다 이름이 같은 절(`## 실행·검증 명령` 등)로 쓴다. 다른 항목은 모르면 "미정"이지만, 명령을 모르면 그 절은 쓰지 않는다. 이유: 템플릿이 빌드·시험 명령을 그 절에서 읽고, 그 절이 없거나 "미정"이면 A가 작업을 시작할 때 찾아 채운다([시나리오 4](SCENARIOS.md#시나리오-4--템플릿-설계구현검증으로-일하기)).
  - 다시 쓸 때 표식·"아직 비어 있습니다" 문단·"정리 방법" 말고 파일에 이미 있던 절은 확인받은 대로 남긴다(이름이 같은 항목이면 그 절에 담는다). 이유: 정리를 건너뛰고(`[y/N]`에 `y`) 일한 담당이 더한 절(예: `## 실행·검증 명령`)이 다음 `./workflow`의 정리에서 지워지지 않게.

## 5. 첫 지시와 담당 ID 지침

- 둘 다 영어 한 줄, 출력 가능한 ASCII, 600자 이하. 따옴표·`$`·백틱·`%`·`!`·`^`·`&`·`|`·`<`·`>`·`;`·`\`·줄바꿈이 없고 `-`로 시작하지 않는다(`isSafePrompt`). 이유: 셸 인용과 PowerShell 5.1 인자 전달에 안전해야 한다.
- 모든 첫 지시 끝: `Respond to the user in the language of the project documents.` 이유: 첫 메시지가 영어라 담당이 영어로 답할 수 있다.
- **담당 ID 지침:** `You are workflow agent <X> in this project folder. Follow AGENTS.md as agent <X>. Your role document is .workflow/agents/<X>.md.`를 CLI 자체 지침으로 넘긴다. Claude Code는 `--append-system-prompt <글>`, Codex는 `-c developer_instructions=<글>`.
  - Codex는 `-c` 값을 먼저 TOML로 읽고, 실패하면 글 그대로 쓴다. 이 글은 TOML이 아니라 그대로 쓰인다. 따옴표로 감싸지 않는 이유: PowerShell 5.1이 네이티브 명령에 넘기는 인자의 따옴표를 바르게 넘기지 않는다.
  - Codex 창에서는 사용자 설정의 `developer_instructions`가 이 글로 바뀐다(`-c`가 그 키를 덮어씀). 사용자 지침은 전역 `~/.codex/AGENTS.md`에 두면 그대로 읽힌다.
- CLI 인자 순서: 담당 ID 지침 두 개 → (모델이 있으면) `--model <ID>` → 첫 지시. 창과 정리 세션 모두 같다.
- 정확한 문구는 `web/stage1-prompts.mjs`가 기준이다.

| 경우 | 첫 지시 |
| --- | --- |
| Claude Code(모든 OS) | 너는 담당 <X>다. `AGENTS.md`의 시작 절차를 <X>로 따르라. 문서는 셸 명령이 아니라 Read 도구로 읽어라 |
| Codex, macOS·Linux | 너는 담당 <X>다. `AGENTS.md`의 시작 절차를 <X>로 따르라 |
| Codex, Windows | 위와 같고, 문서는 `.workflow/runtime/context/<X>.json`(ASCII 사본, 7절)에서 읽기 전용 명령으로 읽어라. 이스케이프된 글을 그대로 문서로 읽고, 잘리면 줄 범위로 이어 읽어라. 변환·도우미 스크립트·임시 파일·문서 사본·인코딩 설정 변경 금지. 사본이 담은 `.md`는 셸로 읽지 마라 |
| 정리 세션 | 너는 담당 <X>다. 프로젝트 설명이 비어 있고 네가 정리 담당이다: `.workflow/PROJECT_CONTEXT.md`(Windows Codex는 `setup-<X>.json`)의 정리 방법을 지금 따르라 |
| Windows Codex, 사본을 못 썼을 때 | `.md`를 UTF-8로 직접 읽으라는 대체 지시 |

## 6. macOS·Linux 실행기 (`workflow`, POSIX sh)

두 OS의 `workflow`는 같은 원문에서 나온다. 아래는 macOS 기준이고, Linux에서 다른 점은 이 절 끝의 "Linux에서 다른 점"에 모아 적는다.

**형식**
- `#!/bin/sh`, LF, BOM 없음. bash·zsh 전용 문법 금지(dash로 `sh -n` 통과). zsh로 실행되면 맨 앞에서 `emulate sh`.
- 외부 명령은 이름으로 부른다(`uname`, `open`, `git` 등). 이유: 시험이 PATH 스텁으로 바꿔 끼운다. `eval`은 쓰지 않는다.
- CLI만은 확인 단계에서 찾은 절대경로로 실행한다.

**순서**
1. 자기 위치로 `cd`(`pwd -P`).
2. 인자: `--dry-run`, `--help`(OS 확인 전에 처리). 모르는 인자는 사용법과 종료 코드 2.
3. OS: `Darwin`만 진행. `Linux`와 Git Bash류에는 "이 ZIP은 macOS용입니다. 웹에서 ○○를 골라 다시 받으세요.", 그 밖의 OS에는 실행할 수 없다고 알리고 멈춘다.
4. 필수 파일: `AGENTS.md`, `.workflow/PROJECT_CONTEXT.md`, 담당마다 `.workflow/agents/<X>.md`, (담당 2명 이상이면) `menu.txt`. 없으면 전부 알리고 멈춘다.
5. CLI: PATH → (Claude Code만) `$HOME/.local/bin/claude` → `$HOME/.claude/local/claude`. 이유: 셸 별칭은 `/bin/sh`가 보지 않는다.
6. (실제 실행만) `.workflow/runtime/start`를 만들고 쓸 수 있는지 확인. 실패하면 종료 코드 1. 이유: Git 질문과 정리 대화를 다 마친 뒤 멈추지 않게.
7. Git → 8. 프로젝트 설명 → 9. 창 열기.

- 종료 코드: 창을 모두 열면 0, 멈추거나 사용자가 취소하거나 창을 하나라도 못 열면 1, 모르는 인자 2.

**Git**
- `git`이 `/usr/bin/git`이고 `xcode-select -p`가 실패하면 Git이 없다고 본다. 이유: Command Line Tools 설치 창을 띄우지 않으려고.
- 저장소인지는 git을 실행하지 않고 폴더와 그 위 폴더의 `.git`으로 판단한다.
- 대화형 터미널(`[ -t 0 ]`)에서만 묻는다. Enter·y·yes·예·네 → `git init -q`. n·no·아니요·아니오 → `.workflow/runtime/state/git-init-declined`을 남김. EOF나 알 수 없는 답 3번 → 이번만 건너뜀.
- 표식을 못 쓰면 경고하고 계속한다. `git init`이 실패해도 안내하고 계속한다.

**프로젝트 설명과 정리 세션**
- 표식이 있으면(`grep -F`) 비어 있다고 본다.
- 2명 이상·대화형 터미널: `menu.txt` 줄을 `  1) <줄>`로 출력하고 `번호를 고르세요 [Enter=1]: `. 번호나 담당 ID(대소문자 무시). 잘못된 답 3번이나 EOF → 종료 코드 1.
- 정리 세션은 현재 터미널에서 CLI를 실행하고 끝날 때까지 기다린다. 그동안 `trap ':' INT`. 이유: 빈 처리기라 실행기만 살아남고 CLI는 Ctrl+C를 기본대로 받는다(무시 `''`는 CLI에 물려진다).
- 대화형 터미널이 아니면 정리 세션을 건너뛰고 한 줄 안내만 한다.

**창 열기**
- 담당마다 `.workflow/runtime/start/<X>.command`를 지우고 `printf`로 새로 쓴다(umask 077, `chmod 700`). 이유: 새로 쓴 파일에는 격리 속성이 없다.
- 모두 쓴 뒤에 연다. 하나라도 못 쓰면 창을 하나도 열지 않는다.
- `open -a <앱> <절대경로>`로 연다. osascript는 쓰지 않는다. 이유: Apple Events 권한 창.
- 앱은 시작할 때(환경을 건드리기 전) `${TERM_PROGRAM-}`으로 한 번 정한다. `ghostty`면 Ghostty, 그 밖(`Apple_Terminal`, 없음, `tmux`, `vscode`, `iTerm.app` 등)은 Terminal. 이유: 사용자가 `./workflow`를 실행한 앱에서 창이 열리게 한다(사용자 결정, 2026-10-25). 지원은 Terminal·Ghostty뿐이다(iTerm2는 이 Mac에 없어 확인할 수 없으므로 Terminal로 연다). Ghostty 안의 tmux는 `TERM_PROGRAM=tmux`라 Terminal이다.
- 프로젝트 폴더의 실제 경로(`pwd -P`)에 ASCII 밖 바이트가 있으면 Ghostty에서도 Terminal로 열고 그 이유를 한 줄 알린다. 이유: Ghostty 1.3.1은 연 파일의 경로를 셸에 입력할 때 ASCII 밖 글자를 깨뜨려 `no such file or directory`로 실패한다(실제 확인, 10절 25). 화면 시작 안내와 ZIP README는 폴더 이름에 ASCII 밖 글자가 있으면 Ghostty 창·Allow 대신 Terminal이라고 쓰고, ASCII 이름이면 Ghostty 안내에 이 예외를 덧붙인다. 이유: 폴더 이름으로 알 수 있는 경우는 안내가 실제와 같아야 하고, 바깥 폴더 경로는 만들 때 알 수 없다.
- Ghostty는 파일을 열 때마다 실행 확인 창(`Allow Ghostty to execute "…"?`)을 띄운다(실제 확인: 담당 2명이면 두 개가 함께 뜸). Cancel이면 그 창은 열리지 않는다(Ghostty 1.3.1 소스). 기본 설정(`macos-dock-drop-behavior = new-tab`)에서 떠 있는 Ghostty 창의 새 탭으로 열린다(실제 확인). 그래서 실행기는 창을 열기 직전에 Allow를 누르라고 한 줄 알리고, ZIP README·화면도 안내한다.
- `open`을 못 하면 그 `.command`를 직접 실행할 명령으로 보여 준다.
- `.command` 내용 순서: 프로젝트 루트로 `cd`(거기에 `.workflow/agents/<X>.md`가 없으면 멈춤) → 환경변수 정리 → `PATH='<실행기의 PATH>'` → 창 제목 `Workflow <X>` → (Claude Code만) `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` → `trap ':' INT` → CLI 실행 → 종료 코드가 0이면 끝(`exit 0`), 아니면 고정 안내 한 줄(`CLI가 끝났습니다(종료 코드 <N>). 이 담당을 다시 시작하려면 .workflow/runtime/start/<X>.command 를, 창을 끝내려면 exit 를 입력하세요.`) 뒤 `exec "${SHELL:-/bin/sh}" -i`.
- 이유:
  - **PATH:** Terminal·Ghostty 창은 `./workflow`의 환경을 물려받지 않는다(앱이 자기 환경으로 창을 연다). npm 설치 CLI(`#!/usr/bin/env node`)가 node를 찾게 한다.
  - **CLI를 자식으로 실행:** Terminal·Ghostty는 `.command` 뒤에 `; exit`을 붙여 셸에 입력한다(Ghostty는 파일이 있는 폴더에서 셸을 시작한다). `exec`로 실행하면 어떻게 끝나든 창이 닫히므로, 자식으로 실행하고 종료 코드를 본다.
  - **0이면 창을 닫고, 아니면 안내와 셸:** 정상 종료는 그 창에서 담당의 일이 끝났다는 뜻이고, 오류는 그 창에서 원인을 보고 다시 시작하려면 셸이 필요하다(사용자 결정, 2026-10-25). 창은 앱 방식대로 끝난다(Terminal은 프로필의 셸 종료 설정에 따라 닫히거나 끝난 채로 남고(설정이 없는 이 Mac 기본 프로필은 남는다. 그래서 macOS README가 `셸이 완전히 종료된 경우에 닫기`를 고르는 방법을 안내한다), Ghostty는 `Process exited. Press any key to close the terminal.` 뒤 키를 누르면 닫힌다). 0: Claude Code `/exit`·빈 입력에서 Ctrl+C 두 번, Codex `/quit`·빈 입력에서 Ctrl+C 한 번·폴더 신뢰 화면의 `Quit`. 0이 아님: Claude Code 신뢰 화면의 `No, exit`(1), 모르는 옵션(Claude Code 1, Codex 2), 없어진 CLI(127). 실제 확인 2026-10-25, Claude Code 2.1.310(공식 설치)·Codex 0.163.0(npm), pty에서.
  - **실수로 끝내도 창이 닫힌다:** Codex는 빈 입력에서 Ctrl+C 한 번에 0으로 끝나므로(신뢰 화면의 `Quit`도 0), 응답이 막 끝난 때 누른 Ctrl+C 한 번에도 창이 끝나고, Terminal이 창을 닫으면 화면의 대화와 CLI가 끝날 때 찍는 이어 하기 안내도 함께 사라진다(Ghostty는 키를 누를 때까지 화면이 남는다). 대화는 CLI 기록에 남지만 맨 `claude --resume`·`codex resume`에는 담당 ID 지침(`--append-system-prompt`·`-c developer_instructions`)과 웹에서 고른 `--model`이 빠지고(추론: 실행할 때마다 주는 플래그), 생성 문서는 resume을 안내하지 않는다(`tests/stage1-documents.test.mjs`가 그 낱말을 막음). 그래서 사용자에게 남는 복구는 그 담당의 `.command`로 새 대화를 시작하는 것이고, 이를 받아들인다. macOS ZIP README 문제 해결의 "담당 창이 닫히거나 끝났을 때"에 정상 종료가 되는 입력(빈 입력의 Ctrl+C, Codex 신뢰 화면의 `Quit`)과 새 터미널 창에서 그 `.command`를 실행하는 방법을 적는다. 이유: 창이 그냥 사라진 사용자가 찾을 항목이 있어야 하고, `./workflow`를 다시 실행하면 다른 담당 창까지 모두 새로 열린다.
  - **Codex 업데이트 알림:** 첫 지시를 넘겨 켠 Codex는 새 판이 있어도 고르는 화면(`Update now`·`Skip`) 없이 알림(`Update available! 0.163.0 -> 0.164.0 / Run npm install -g @openai/codex to update.`)만 띄우고 첫 지시를 처리한다. 근거: pty 실제 CLI(2026-10-26, Codex 0.163.0 npm 설치, 0.164.0이 나온 때)에서 첫 지시 없이 켜면 폴더 신뢰 화면보다 먼저 고르는 화면이 뜨고, 첫 지시와 함께 켜면 뜨지 않는다. 알림 글과 그 뒤 첫 지시를 처리하는 것은 사용자 실제 창(같은 날, 실행기가 연 담당 창). 실행기는 담당 창과 정리 세션 모두 늘 첫 지시를 넘기므로 업데이트로 창이 끝나는 일은 없다. Windows·Linux와 npm 밖 설치는 추론(같은 Codex 코드, 모든 실행기가 첫 지시를 넘김. 사용자가 할 확인 W1·L1). ZIP README(Codex 담당이 있을 때, 모든 OS)는 알림만 뜬다는 것과, 알림의 명령을 적어 두었다가(Codex가 끝나면 화면에서 사라질 수 있음) 담당 창을 끝낸 뒤 창 밖에서 실행하라고 적는다. Windows는 명령이 `powershell`로 시작하면(공식 설치 프로그램) PowerShell에서, 그 밖에는(npm 등) cmd에서 실행하라고 한다. 이유: cmd는 작은따옴표를 따옴표로 읽지 않아 `powershell … -c '…'` 명령이 깨지고, PowerShell 기본 실행 정책은 npm의 `.ps1` 래퍼를 막을 수 있다(README "CLI를 찾지 못한다고 할 때"와 같은 이유).
  - **안내에 그 담당의 `.command`:** 남은 셸에서 `claude`·`codex`만 입력하면 담당 ID 지침·모델·첫 지시 없이 시작한다. 그 파일은 셸이 있는 프로젝트 폴더에서 상대 경로로 실행되고, 경로에는 검증된 담당 ID만 들어간다. ZIP README 문제 해결에도 같은 방법을 적는다.
  - **다시 시작한 담당은 셸로 돌아온다:** 그 파일은 남은 셸의 자식으로 돌므로, 다시 시작한 CLI가 0으로 끝나도 창은 끝나지 않고 그 셸로 돌아오며, 또 오류로 끝나면 셸이 한 겹 더 생겨 `exit`를 한 번 더 입력해야 창이 끝난다(실제 확인 2026-10-26, pty의 zsh에 Terminal처럼 넣은 `.command`와 가짜 CLI). ZIP README에 이대로 적는다. 안내가 `exec`로 실행하라고 하지 않는 이유: macOS 기본 셸 zsh(5.9)는 대화형이어도 `exec`가 실패하면(경로 오타) 끝나서 셸과 창이 함께 사라진다(실제 확인).
  - **안내의 종료 코드는 괄호 안:** 숫자 뒤 조사(로·으로)가 숫자마다 달라서.
  - **제목 변수:** Claude Code가 창 제목을 바꾸지 않게 해 담당 창을 제목으로 구별한다.
- Codex는 창 제목을 바꾼다. 막는 설정(`-c 'tui.terminal_title=[]'`)은 형식이 맞지 않는 Codex 판에서 시작을 막을 수 있어 넣지 않는다(사용자 결정).

**환경변수 정리**(창과 정리 세션 모두)
- `stage1-config.mjs`의 `AGENT_SESSION_ENV_VARS`에 적힌 에이전트 세션 표식 36개 이름만 지운다(접두어로 지우지 않음. 예: `CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_AGENT_SDK_VERSION`, `AI_AGENT`, `CODEX_THREAD_ID`). 사용자 설정·로그인 변수(`ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `CODEX_HOME` 등)는 지우지 않는다.
- `TERM=dumb`이면 `TERM`을, `GIT_EDITOR=true`이면 `GIT_EDITOR`를 지운다. 이유: 둘 다 에이전트 세션이 넣는 값이고 창의 셸을 망가뜨린다.
- `open`은 두 앱 모두 `env -i PATH=…`로 실행한다. 이유: 아직 떠 있지 않은 앱(Ghostty 밖에서 실행해 Terminal을 띄울 때)은 `open`을 부른 쪽의 환경으로 뜨고, 이후 모든 창이 그것을 물려받는다.
- 실행기는 Codex를 `-c`로 켜므로 Codex는 공용 백그라운드 서버를 쓰지 않고 자기 안에서 명령을 실행해, 이 정리가 그 명령에도 닿는다(4절. ChatGPT 앱에 든 Codex도 같은 Codex라 같다고 본다, 추론).

**`--dry-run`**
- 파일을 쓰지 않고 Git·CLI·창도 실행하지 않은 채 판단 결과를 `key=value` 줄로 출력한다(시험용).
- 순서: `mode=dry-run`, `os=macos`, `root=`, `agents=`, 담당마다 `cli.<X>=`·`model.<X>=`, CLI마다 `path.<cli>=`, `git=repo|not-repo|missing|declined`, `context=empty|filled`, `setup=ask|skip|none`, `terminal=Terminal|Ghostty`(경로 확인까지 마친 최종 앱), 담당마다 `window.<X>=`.

**Linux에서 다른 점**
- OS는 `Linux`만 진행한다. Command Line Tools 확인은 없고, Git이 없으면 배포판의 패키지 관리자를 안내한다.
- **창 파일:** `.workflow/runtime/start/<X>.sh`(0700). `.command`와 같고 세 가지가 더 있다. 프로젝트 루트로 옮긴 바로 뒤에 표시 파일 `<X>.opened`를 만들고, PATH 다음에 실행기의 `SHELL`도 적고, `workflow_file`(아래 "명령")을 지운다. `SHELL`의 이유: foot은 `SHELL`을 `/bin/sh`로 바꾸고 xterm은 지울 수 있다(두 앱의 소스).
- **터미널 앱:** 창은 `./workflow`를 실행한 터미널 앱에서 연다. 앱은 `/proc/<pid>/stat`를 따라 부모 프로세스를 거슬러 올라가며 이름으로 찾는다(그 명령이 PATH에 있을 때만). 이유: `TERM_PROGRAM` 같은 변수는 그 터미널에서 띄운 다른 앱에도 남아, 지금 어느 앱 안인지 알려 주지 못한다. 못 찾으면(tmux, 편집기, 모르는 앱) 시스템의 기본 터미널(`xdg-terminal-exec`, `x-terminal-emulator`), 그다음 설치된 아는 앱 차례다. `x-terminal-emulator`가 아는 앱의 링크면(Debian·Ubuntu) 그 앱의 방법으로 연다. 이유: 링크 이름으로 띄우면 명령을 깨뜨리는 앱이 있다(이미 떠 있는 terminator, `.deb`로 설치한 wezterm). 아는 앱과 여는 명령은 `known_terminal`·`open_terminal`이 기준이다(`tests/stage1-launcher-linux.test.mjs`의 `COMMANDS`가 지킴).
- **명령:** 앱마다 새 창을 여는 방법이 달라 하나씩 적는다(앱의 소스로 확인).
  - 따로 된 프로세스로 뜨는 옵션이 있으면 쓴다(예: `--disable-server`). 이유: 이미 떠 있는 앱에 맡기면 창이 그 앱의 환경을 받고, 명령을 쪼개거나(terminator) 실행하지 않는(tilix의 설정) 앱이 있다.
  - 창 파일의 경로는 따로 된 인자 하나로 넘긴다. konsole과 qterminal은 인자 안의 `$이름`을, ptyxis는(systemd를 거치며) `${이름}`과 `$$`를 바꾸므로 경로를 변수(`workflow_file`)로 넘긴다. qterminal은 시작 폴더 이름의 `$이름`도 바꾸고 그 폴더가 없으면 아무것도 실행하지 않아 `-w /`를 준다. kgx와 tilix에는 작은따옴표로 감싼 문자열 하나를 준다(Ubuntu 22.04의 kgx는 이 꼴만 알고, tilix는 여러 인자를 따옴표 없이 이어 붙인다).
- **띄우기:** 프로젝트 폴더에서 `setsid -f <앱> …`, 입출력은 `/dev/null`. 이유: 앱에 따라 창이 닫힐 때까지 끝나지 않고, `&`로 띄우면 창이 Ctrl+C를 무시한다(대화형이 아닌 sh의 규칙). 폴더의 이유: gnome-terminal은 담당 창에서 연 새 탭도 그 폴더에서 시작한다. `env -i`는 쓰지 않는다. 이유: 앱이 화면·D-Bus·입력기 변수를 써야 한다. 대신 세션 표식과 함께 다른 터미널·편집기의 변수(`TMUX` `TMUX_PANE` `STY` `TERM_PROGRAM` `TERM_PROGRAM_VERSION` `GNOME_TERMINAL_SCREEN` `GNOME_TERMINAL_SERVICE`)를 지운다. 이유: `GNOME_TERMINAL_*`가 닫힌 탭을 가리키면 gnome-terminal은 창을 열지 않고 0으로 끝난다. 실행기가 쓰는 변수 이름은 맨 처음에 모두 지운다. 이유: 사용자가 같은 이름(예: `MODEL`)을 내보냈으면 담당의 CLI가 실행기의 값을 받는다(macOS 창은 `env -i`라 해당 없음).
- **열렸는지 확인:** 담당마다 하나씩 열고 `<X>.opened`가 생길 때까지 15초까지 기다린다. 이유: 앱의 종료 코드는 창이 열렸는지 알려 주지 않는다. 안 열리면 나머지는 열지 않고, 그 담당부터 `sh '<창 파일의 절대경로>'` 명령을 보여 주고 종료 코드 1로 끝난다. `DISPLAY`와 `WAYLAND_DISPLAY`가 모두 없거나(SSH 등) 터미널 앱이 없을 때, `setsid -f`가 없을 때(BusyBox)도 이 명령을 보여 준다. 이유: 배포판·데스크톱·터미널 앱의 조합이 많아, 창을 못 여는 경우에도 담당을 시작할 길이 있어야 한다.
- 창이 끝나는 모양은 앱에 따른다(대개 닫힘. kgx는 명령으로 연 창을 닫지 않는다). 창 제목 `Workflow <X>`는 창 파일이 정하고, xterm에는 `-T`로도 준다(실제 확인: 처음에 바꾼 제목을 창 관리자가 놓칠 때가 있음).
- `--dry-run`: `os=linux`, `terminal=<명령 이름>|none`, `window.<X>=….sh`.

**Windows ZIP의 sh 스텁**
- Git Bash(`MINGW*|MSYS*|CYGWIN*`)면 `cmd.exe //c workflow.cmd`로 넘긴다. 그 밖에는 "이 ZIP은 Windows용입니다. 웹에서 ○○를 골라 다시 받으세요."(Linux면 Linux, 아니면 macOS)와 종료 코드 1.

**시험:** `tests/stage1-launcher-posix.test.mjs`. 실제 파일 묶음을 임시 폴더에 쓰고, Node 없는 PATH의 스텁(`uname` `open` `git` 가짜 CLI)으로 실행한다. /bin/sh와 dash·bash·zsh, `script(1)`로 대화형 흐름까지 본다. Linux에서 다른 점은 `tests/stage1-launcher-linux.test.mjs`가 같은 방법으로 본다(가짜 터미널 앱과 가짜 `/proc`. Linux에서 돌면 진짜 `/proc`·`setsid`도).

## 7. Windows 실행기 (`workflow.cmd` + `launch.ps1`)

**`workflow.cmd`**(ASCII, CRLF, BOM 없음). 순서:
1. `setlocal DisableDelayedExpansion`, `set "PSModulePath="`. 이유: PowerShell 7에서 실행하면 7의 모듈 경로가 5.1로 넘어간다.
2. 경로가 `\\`로 시작하면(UNC) 한국어 안내 후 멈춘다. 이유: cmd는 UNC 폴더로 `cd`하지 못한다. `pushd`는 쓰지 않는다(임시 드라이브가 남거나, 지우면 열린 창의 폴더가 사라짐).
3. `cd /d "%~dp0"`. `launch.ps1`이 없으면 영어 한 줄 안내 후 멈춘다.
4. 자기 경로나 호출한 쪽의 현재 폴더에 `[`·`]`가 있으면 한국어 안내 후 멈춘다. 이유: PowerShell 5.1이 경로를 와일드카드로 풀어 실행기가 돌지 않거나 옆 폴더의 실행기를 돌린다.
5. `"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File ".workflow\start\launch.ps1" %*`를 실행하고 종료 코드를 그대로 돌려준다. 이유: 이름만 쓰면 프로젝트 폴더나 PATH의 다른 `powershell.exe`가 실행될 수 있고, 5.1이라는 전제가 깨진다.

- macOS·Linux ZIP의 `workflow.cmd`는 "이 ZIP은 macOS용입니다…"·"이 ZIP은 Linux용입니다…"를 고정 `-EncodedCommand`로 출력하고 종료 코드 1.

**`launch.ps1` 형식**
- UTF-8 **BOM 포함**, CRLF. 이유: 5.1은 BOM 없는 파일을 ANSI로 읽는다.
- 제한 언어 모드에서 도는 구문만 쓴다: cmdlet, 기본 연산자, `[string] [char] [int] [bool]` 변환, `Trim` `Contains` `ToCharArray`. .NET 정적 호출·`::new`·`Add-Type`·`New-Object`·`ConvertTo-Json`·`-replace`·큰따옴표 문자열·백틱 문자·`&& || ?: ?? ?.` 금지(시험이 원문을 검사).
- 출력은 모두 `Write-Host`.
- 원문의 값은 검증된 토큰과 고정 첫 지시·담당 ID 지침뿐이고, 모두 작은따옴표 리터럴이다.

**동작**
- 순서는 macOS와 같되 6단계(`.workflow/runtime/start` 확인)는 없다. 창을 하나 못 열면 그 자리에서 멈춘다(종료 코드 1). 종료 코드는 macOS와 같고, `context`의 인자 오류·모르는 ID도 2다.
- 인자는 `--dry-run`, `--help`, `context <X>`. 옵션 이름은 대소문자를 구별하고(`-ceq`), `<X>`는 구별하지 않는다. OS 확인은 `$env:OS -eq 'Windows_NT'`.
- CLI: 확장자 `.exe` → `.cmd` → `.bat` 순으로 찾고, 같은 확장자 안에서는 PATH에서 먼저 나온 것을 쓴다(`Get-Command -CommandType Application`). `.ps1`은 쓰지 않는다. Claude Code는 마지막으로 `%USERPROFILE%\.local\bin\claude.exe`.
- 입력은 `Read-Host`. 예외나 `$null`은 "답 없음"이다. 이유: 제한 언어 모드에서는 터미널인지 알 수 없다.
- Git·프로젝트 설명은 macOS와 같다. 다만 메뉴의 **첫 답이 "답 없음"**이면 대화형이 아닌 것으로 보고 정리 단계를 건너뛰어 창을 연다. 잘못된 답 뒤의 "답 없음"은 종료 코드 1.
- 정리 세션은 현재 콘솔에서 실행한다. Codex 담당이면 먼저 `setup-<X>.json` 사본을 쓴다.

**창 열기**
- 창마다 `Start-Process`로 `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoLogo -NoProfile -NoExit -EncodedCommand <고정 스크립트>`를 연다(절대경로인 이유는 위 5번과 같음). 창에는 `-ExecutionPolicy`를 주지 않는다. 창 제목은 `Workflow <X> - <CLI 이름>`이다.
- CLI 경로·모델·첫 지시·담당 ID 지침(플래그와 글)·제목·루트는 환경변수 `CODING_AGENT_KICKSTART_CLI MODEL PROMPT ID_FLAG ID_TEXT TITLE ROOT`로 넘긴다. 창 스크립트는 읽은 뒤 지운다. 이유: PowerShell은 `‘ ’ ‚ ‛`도 작은따옴표로 읽어, 값을 원문에 넣으면 주입이 된다.
- `-WorkingDirectory`는 와일드카드 문자를 백틱으로 이스케이프해 넘긴다.
- `-NoExit`라 CLI가 끝나면 창은 프로젝트 폴더의 PowerShell로 남는다(macOS와 달리 종료 코드 0에도 남는다).
- 창은 시스템 기본 터미널에서 열린다(`Start-Process`가 정함. Windows Terminal이 기본이면 그 창이나 탭, 아니면 콘솔 창). macOS와 달리 실행한 터미널 앱을 따르지 않는다(사용자 결정, 2026-10-25).

**환경변수 정리**
- macOS와 같은 목록, `TERM=dumb`, `GIT_EDITOR=true`, 앞 창의 `CODING_AGENT_KICKSTART_*`, `PSExecutionPolicyPreference`를 정리 세션 전과 각 창 전에 지운다. 이유: `-ExecutionPolicy Bypass`가 이 변수로 자식에게 물려진다.
- Claude Code 창에만 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`을 넣고, 다른 창 전에는 원래 값으로 돌려놓는다.
- Windows에는 `env -i`에 해당하는 것이 없어, 창은 실행기의 나머지 환경을 물려받는다.

**Codex 문서 사본**(Codex 담당만)
- 이유: PowerShell 5.1 출력에서 한국어가 깨지고, Codex는 긴 출력의 가운데를 자른다(약 1만 토큰).
- 정리 세션 전에 `setup-<X>.json`, 창을 열기 직전에 `<X>.json`을 `.workflow/runtime/context/`에 쓴다.
- 형식: `{"schemaVersion": 2, "agentId", "documents": [{"path", "lines": [...]}]}`, 2칸 들여쓰기, LF, ASCII(`\uXXXX` 이스케이프).
- `lines`는 문서를 LF 뒤에서 나눈 줄이고, 500 코드 포인트가 넘는 줄은 500개씩 나눈다. 배열 항목 하나가 출력 한 줄이라 잘린 부분을 줄 범위로 이어 읽을 수 있다. **한 줄짜리 `content`로 되돌리지 않는다.**
- 문서: 창용과 정리용 모두 `PROJECT_CONTEXT`, `agents/<X>` 순서. `AGENTS.md`는 넣지 않는다. 이유: Codex가 셸 없이 직접 UTF-8로 읽는다(소스 기준).
- **사본 밖의 파일:** `AGENTS.md`가 셸로 읽지 말라고 하는 것은 사본이 담은 두 문서뿐이다. 다른 파일(템플릿 1의 기록 문서 등)은 줄 범위·`Select-String`까지 `-Encoding UTF8`로 읽고, 한국어가 깨져 보이면 짐작하지 말고 사용자에게 알린다(출력이 깨질 위험은 사본 밖에서 그대로라 이것이 대비책이다). 파일 내용은 두 문서를 포함해 언제나 apply_patch로 쓰고 셸로 대신 쓰지 않으며, 한국어 커밋 메시지는 `git commit -m`으로 넘긴다. 이유: 템플릿 1의 B(기본 Codex)가 한국어 기록 문서를 읽고 쓰고 커밋해야 하는데, 5.1은 `-Encoding` 없이 BOM 없는 UTF-8을 ANSI로 읽고, 셸 쓰기는 기본이 ANSI(`Set-Content`·`Add-Content`)·UTF-16(`Out-File`·`>`)이며 `-Encoding UTF8`은 BOM을 붙이고, 네이티브 명령으로 보내는 파이프는 기본 ASCII(`$OutputEncoding`)다.
- 에이전트는 창이나 정리 세션이 열린 직후의 첫 읽기 말고는 사본을 읽기 전에 언제나 `./workflow context <X>`로 새로 만든다(`AGENTS.md`가 지시). 이유: 사본은 만든 때의 문서라, 새 대화·요약 뒤에 그대로 읽으면 그 사이의 변경을 놓친다.
- 합계 2 MiB 상한. U+FFFD가 있으면 거부한다. 실패하면 경고하고 `.md`를 직접 읽는 대체 첫 지시로 시작한다.
- `./workflow context <X>`: 그 담당의 창용 사본을 다시 만들고 경로 한 줄만 출력한다(첫 읽기 말고 사본을 읽기 전마다, 위 줄).

**`--dry-run`:** macOS와 같은 순서. 다른 점: `os=windows`, `setup=ask|none`(답할 사람이 있는지는 물어봐야 앎), `terminal=` 없음(창은 시스템 기본 터미널), 창 대신 Codex 담당마다 `snapshot.<X>=`.

**시험**
- `tests/stage1-windows-format.test.mjs`: 어디서나 원문 형식을 검사한다. PowerShell 7이 있으면 제한 언어 모드에서 실행기를 가짜 CLI로 실제로 돌리고, 사본을 JS 결과와 바이트 단위로 비교한다.
- `tests/stage1-launcher-windows.test.mjs`: Windows에서만 cmd·PowerShell 5.1·실제 창으로 같은 흐름을 본다. CI의 `windows` job이 돌린다.

## 8. 화면

- 순서: 01 개발 OS → 02 프로젝트 → 03 작업 방식(템플릿/직접 작성, 담당 에이전트 수, 역할 카드, 공통 지침) → 04 담당 에이전트(CLI·모델) → 설정 진행 → 오른쪽 열(ZIP 미리보기: 내용 보기 버튼·파일 트리·누락 목록·다운로드, 시작 안내). 문서 안 순서라 모든 폭에서 이대로 읽히고, 설정 진행에는 포커스를 받는 것이 없어 포커스 순서도 같다. 화면 이름은 "담당 에이전트 수"·"담당 에이전트"·"ZIP 미리보기"다(2026-10-29 사용자 결정). 담당마다 붙는 "A 담당"은 그대로다.
- **처음 화면:** 아무것도 골라져 있지 않다(3.3 기본 선택 없음). 작업 방식을 고르기 전에는 03의 칸과 04의 담당이 보이지 않고, 04에는 "작업 방식을 고르면 담당이 표시됩니다."가 보인다(직접 작성이면 "담당 에이전트 수를 고르면…", 템플릿이면 "템플릿을 고르면…"). CLI 선택 상자의 첫 항목은 빈 값 "CLI 고르기"다.
- **설정 진행:** 도넛(N/4)과 "N단계 남음"/"다운로드 준비 완료", 01~04 목록("01 개발 OS ······ macOS ✓ 완료")이다. 값은 OS 이름, 폴더 이름, 템플릿 이름 또는 "직접 작성", "N명"이고 없으면 "아직"이다. 완료는 글리프와 글자("완료"/"남음")로 함께 보여 색에만 기대지 않는다. 한 단계는 그 단계 칸에 오류가 없고(빠진 선택도 오류) 04는 담당이 한 명 이상일 때 완료다. 그래서 4/4는 "오류 없음"과 같다. 제목(설정 진행)과 목록으로 읽히며 라이브 영역이 아니다. 이유: 고칠 때마다 읽어 주면 시끄럽다. 목록은 `role="list"`를 단다. 이유: 표시 기호가 없는 목록을 WebKit(VoiceOver)이 목록으로 읽지 않는다.
- **열:** 폭 1181px부터 세 열이다: 왼쪽 설정 진행, 가운데 01~04, 오른쪽 ZIP 미리보기와 시작 안내. 설정 진행만 상단 바 아래에 붙고(sticky, 작업 영역이 끝날 때까지) 나머지는 페이지와 함께 움직인다. 설정 진행의 열에는 다른 것을 두지 않는다. 이유: ZIP 미리보기와 같은 열에 붙이면 스크롤할 때 ZIP 다운로드를 덮는다(2026-12-22 사용자가 알림). 폭 761~1180px은 두 열이고, 설정 진행은 오른쪽 열 맨 위에서 페이지와 함께 움직인다(끝난 단계는 붙어 있는 상단 바의 01~04에도 보임). 폭 760px 이하는 한 열이고 상단 바도 붙지 않는다. 높이 600px 이하에서는 폭과 상관없이 아무것도 붙지 않는다. 이유: 낮은 화면(가로로 든 휴대폰, 확대한 데스크톱)에서는 상단 바가 화면을 많이 가리고, 설정 진행(높이 약 370px)이 그 아래에 다 들어가지 않을 수 있다. 오른쪽 열 안에 따로 스크롤되는 칸은 없고 파일 트리도 잘리거나 짧아지지 않는다(2026-10-29 사용자 결정 "가". 이유: 안쪽 스크롤 칸과 흐린 가장자리, 줄어든 트리가 읽기 어려웠다). 모양은 [UI_THEME](UI_THEME.md) 장식.
- **ZIP 다운로드:** 4/4 전에는 `aria-disabled="true"`와 흐린 모양이지만 누를 수 있고, 누르면 지금처럼 빠진 항목 목록을 보여 주고 첫 칸으로 간다. `disabled`를 쓰지 않는 이유: 무엇이 빠졌는지 알려 주는 길을 막지 않으려고.
- **다운로드 뒤:** 지금 설정이 받은 ZIP과 같은 동안(ZIP이 달라지는 설정을 바꾸면 끝남, 되돌리면 다시) 설정 진행 상태 글이 "다운로드됨"과 다음 할 일("다음: 시작 안내대로 압축을 풀고 ./workflow를 실행하세요."), 버튼 위 줄이 "다운로드됨"이고, 시작 안내에 "다음 할 일" 칩과 강조 테두리가 붙는다. 알림은 다운로드 때 `#announcer`로 한 번뿐이고 포커스는 ZIP 다운로드에 그대로 둔다(옮기지 않음). 이유: 받은 뒤 할 일이 시작 안내라는 것을 보이게(2026-10-29 사용자 결정).
- 누락 목록·포커스 이동·검증 오류 순서는 화면 순서와 같다.
- 입력 칸은 HTML에 고정으로 있다(템플릿 라디오만 시작할 때 한 번 만든다). 그 뒤에는 보이거나 숨길 뿐이다. 이유: 담당 수·CLI를 바꿔도 글과 포커스를 잃지 않게.
- **테마:** 상단 바의 테마 버튼이 여는 메뉴(팝오버, 진짜 라디오 셋)에서 시스템·라이트·다크를 고른다. 키보드·마우스 동작은 [UI_THEME](UI_THEME.md) 테마 전환. 모양(Hyprland·Waybar 풍 떠 있는 창, Catppuccin Mocha·Latte, 장식)과 색 토큰·전환·대비 값은 [UI_THEME](UI_THEME.md)가 기준이다.
- **템플릿:** 라디오 목록(이름·담당 수·설명). 고른 템플릿은 "이름 · 담당 N명" 한 줄 아래에 담당마다 "ID · 역할 이름"과 역할 문서의 첫 문장, 공통 지침의 절 제목(공통 지침이 없으면 "공통 지침 없음")을 보여 주고, 전체 글은 접어 두어 펼쳐 읽기만 된다. 첫 문장은 `#`으로 시작하지 않는 첫 줄의 첫 문장이고, 절 제목은 `###` 제목이다(없으면 첫 문장, `documentSummary`). 이유: 템플릿 문서는 한 편이 수천 자라 다 펼치면 화면이 글로 덮인다.
- **모델 칸:** CLI에 맞춘 선택 상자다. Claude Code는 "CLI 기본값"(빈 값)·`sonnet`·`opus`·`haiku`(`CLAUDE_MODEL_ALIASES`)·"직접 입력…", Codex는 "CLI 기본값"·"직접 입력…"이고, CLI를 고르기 전에는 비활성이며 칸 아래에 CLI를 먼저 고르라고 적는다. "직접 입력…"을 고르면 그 아래 모델 ID 칸(`model-X`, 오류·검증은 예전과 같음)이 나온다. 상태와 ZIP은 예전 그대로 모델 글 하나다(빈 값 = CLI 기본값). 선택 상자는 그 글을 따라 보인다: 그 CLI의 별칭이면 그 항목, 다른 글이면 "직접 입력…"과 그 글(되살린 설정도 같음). "직접 입력…"을 고른 것 자체는 저장하지 않는다(글이 비어 있으면 새로 고친 뒤 "CLI 기본값"). ID 칸에 입력하는 동안에는 글이 별칭이 되어도 칸이 그대로 있다. 별칭이나 "CLI 기본값"을 고르면 ID 칸의 글은 숨은 채 남고, 다시 "직접 입력…"을 고르면 그 글(적은 적이 없으면 빈 값)이 모델 글이 된다. 이유: 키보드(글자 입력, Windows·Linux의 화살표)는 닫힌 선택 상자를 한 항목씩 넘기며 항목마다 바뀜을 보내서, 지나간 별칭이 적어 둔 ID를 지우거나 "직접 입력…"에 별칭이 남았다. CLI를 바꿔도 모델 글은 지우지 않는다. 모델 ID를 적은 뒤 CLI를 "CLI 고르기"로 되돌리면 선택 상자는 비활성인 채 "직접 입력…"이고 ID 칸은 그 글과 함께 남으며, 칸 아래에는 "CLI를 먼저 고르세요. 적어 둔 모델 ID는 그대로 남고, 비우면 CLI 기본 모델입니다."라고 적는다(이유: 화면 읽기 프로그램이 ID 칸에서 듣는 설명이 화면과 같게). Codex에 별칭이 남으면 "직접 입력…"으로 그 글을 보이고 칸 아래 오류로 다운로드를 막는다(2026-10-29 사용자 결정: 글 칸 대신 선택 상자).
- **칸별 오류:** 그 칸 바로 아래에 보이고 `aria-describedby`로 연결한다. 작업 방식·담당 수는 그 라디오 묶음 아래(`mode-error`·`count-error`), CLI는 선택 상자 아래(`cli-X-error`)다. 입력한 글의 오류는 바로 보이고, 빈 값 오류는 'ZIP 다운로드'나 '내용 보기'를 처음 누른 뒤부터 보인다.
- **역할 이름 길이:** `maxlength`를 쓰지 않고 코드 포인트로 센다. 이유: `maxlength`는 이모지가 든 이름을 말없이 자른다.
- **저장:** 바뀔 때마다 이 탭에 저장하고 상태를 표시한다(어디에 두고 언제 되살리는지는 3.3).
  - 읽지 못한 값이면 알림 없이 빈 상태로 열고, 다음 변경이 그 값을 덮어쓴다. 이유: 이 키는 이 화면만 쓰므로 정상적으로는 생기지 않는다.
  - 브라우저 저장을 쓸 수 없어도 화면은 동작한다.
- **뒤로·앞으로 이동:** 라디오·선택 상자에 `autocomplete="off"`, `pageshow`에서 모든 값을 상태로 다시 쓴다. 이유: 브라우저가 예전 선택을 되살려 화면과 ZIP이 달라졌다.
- **파일 불러오기:** 칸의 글을 모두 골라 새로 쓴 것처럼 넣어, 브라우저의 실행 취소로 전에 적은 글이 돌아온다(`execCommand`. 폐기 예정이지만 칸의 실행 취소 기록에 넣는 다른 방법이 없다). 500줄이 넘거나 그 방법을 쓸 수 없으면, 적은 글이 있을 때 바꿀지 먼저 묻는다. 이유: Chromium은 줄마다 따로 넣어 2,000줄에 4초가 넘게 걸린다. UTF-8이 아닌 파일은 받지 않는다(글자가 깨짐). CRLF·CR은 LF로 바꾸고, 끝에 줄바꿈이 없으면 하나 더해 저장한다(ZIP의 문서에도 더해지는 것이라 받는 파일은 같다. 이유: 전에 적은 글만 줄바꿈으로 끝나면 Chromium의 다시 실행이 첫 줄을 잃는다). 커서는 불러온 글 끝에 둔다(이어서 적은 글이 파일의 마지막 줄에 붙지 않게).
- **시작 안내:** 처음부터 보이고 지금 설정(OS·폴더 이름·담당 에이전트 수·작업 방식, Windows에서는 Codex 담당이 있는지)에 맞춰 바뀐다. 맨 위에 미리 준비할 것(터미널용 CLI의 설치와 로그인, 템플릿이면 Git)과 두 CLI와 Git의 설치 안내 링크가, 끝에 첫 일을 맡기는 법이 있다(템플릿은 모두 A 담당부터). `./workflow` 복사 버튼이 있다. 받은 파일 이름 줄은 지금 설정이 받은 ZIP과 같을 때만 보인다.
- **04 끝의 줄:** 4/4가 되면 04 아래에 "ZIP 다운로드로 가기"가 보이고, 누르면 그 버튼으로 가서 포커스를 준다. 이유: 마지막 칸을 고를 때 ZIP 다운로드는 거의 늘 화면 밖이다(창 크기와 설정 63가지 중 62가지). 설정 진행에는 버튼을 두지 않는다(위 "열").
- **상단 바 브랜드:** 누르면 맨 위로 간다. 이유: 예전처럼 페이지를 새로 열면 적은 것이 모두 지워진다. 페이지 안의 두 링크(브랜드, 04 끝의 줄)는 주소에 `#…`를 남기지 않는다. 이유: 사람들이 주소를 복사해 알린다.
- **공유한 링크:** `og:` 태그로 메신저에 제목·설명이 보인다(그림 없음). 제목·설명은 `<title>`·`description`과 같은 글이고 주소는 `SITE_URL`이다.
- **휴대폰:** 손가락으로 누르는 화면이고 폭 760px 이하이거나 높이 500px 이하(가로로 든 휴대폰)일 때만 "컴퓨터에서 여세요" 한 줄을 소개에 보인다. 이유: 받은 ZIP은 컴퓨터에서만 쓰고 설정은 옮겨지지 않는다.
- **바닥 바와 사용법:** 글을 밖으로 보내지 않는다는 것, 비공식 개인 도구라는 것, 사용 조건과 문의(저장소)를 적는다. 다른 사이트로 가는 링크는 모두 새 탭으로 연다(`target="_blank" rel="noopener"`, `tests/static-export.test.mjs`가 이 모양만 받음). 이유: 같은 탭에서 떠나면 적은 것을 잃은 줄 안다.
- **알림:** 화면 아래(좁은 화면은 위)에 6초 동안 보인다.
- CSP 그대로, 390px에서 가로 넘침 없음, axe 위반 0. 다만 E2E는 axe가 판단하지 못한 `color-contrast` 중 정해 둔 이유와 자리만 통과시킨다: 대화상자 안의 겹친 글 상자, 글자가 아닌 문자만 있는 `aria-hidden` 장식 칸, 넓은 화면에서 상단 바 뒤 흐린 띠(가상 요소) 위에 놓인 상단 바 안의 글(상단 바 안의 테마 메뉴 포함. 메뉴는 최상위 층에 자기 바탕으로 그려지지만 axe는 이를 모름). 그 밖의 판단 못 한 검사는 실패다. 대신 `tests/theme-tokens.test.mjs`가 색 토큰 조합의 대비를 계산해 확인한다. 색을 바꾸면 [UI_THEME](UI_THEME.md)의 대비 표도 고친다.
- 페이지(설명 meta 포함)에 `workflow.mjs`, `Node.js`·`node`, `Windows Terminal`, "웹 기록"·"작업 현황"·"자동 인계"·"대시보드"가 없어야 한다(`tests/stage1-page.test.mjs`).
- 시험: `tests/stage1-page.test.mjs`(HTML 정적 검사, 가짜 DOM), `e2e/generator.test.mjs`(데스크톱·390px. 배포 목록의 템플릿 1).

## 9. 검증 계획

| 범위 | 방법 | 근거 종류 |
| --- | --- | --- |
| 구성·문서·ZIP | `tests/stage1-*.test.mjs` | 자동 시험 |
| macOS·Linux 실행기 | PATH 스텁과 가짜 CLI(Linux는 가짜 터미널 앱도)로 실제 `./workflow` 실행. Linux에서는(CI `test` job, Cloudflare 빌드) 진짜 `/proc`·`setsid`로 한 번 더. `linux` CI job은 가상 화면에서 진짜 터미널 앱(목록은 `ci.yml`)마다 그 안에서 `./workflow`를 실행해 창이 열리는지 봄(가짜 CLI) | 자동 시험·CI |
| Windows 실행기 | 원문 검사, pwsh 7 제한 언어 모드 실행, `windows` CI job(PowerShell 5.1·cmd·실제 창, 가짜 CLI) | 자동 시험·CI |
| 화면 | 브라우저 E2E(데스크톱·390px, 받은 ZIP이 화면에서 고른 값으로 만든 ZIP과 바이트까지 같은지) | 자동 시험 |
| 실제 동작 | 실제 Claude Code·Codex로 10절 항목 확인 | 실제 CLI |

- CI는 모든 push와 PR에서 돈다(`ci.yml`). `windows`·`linux` job은 `changes` job이 문서(`docs/`·Markdown)만 바뀌었다고 보면 건너뛴다(앞 커밋이 없거나 비교가 안 되면 돈다). 이유: 두 job은 오래 걸리고(`linux`는 터미널 앱을 설치함), 두 job이 보는 것은 `web/`과 임시 폴더뿐이라 문서·Markdown과 상관없다(문서와 화면이 같은지 비교하는 시험은 늘 도는 `test`가 본다). 파일을 옮긴 push는 옮기기 전 경로도 바뀐 파일로 센다. 원격에는 main만 있어 두 job의 결과는 사용자가 push(=배포)한 뒤에 나온다. 누가 언제 확인하는지는 AGENTS.md 4절(작업 시작 때 에이전트가 봄).
- 실제 CLI 근거는 10절 확인으로만 센다.

## 10. 실제 PC에서만 확인할 수 있는 것

각 항목의 결과는 [실제 확인 기록](VERIFICATION.md)에 적는다. 확인할 때는 CLI 버전(`--version`), 설치 방식, OS 버전을 함께 적고, ZIP README의 "확인한 환경"(`web/stage1-documents.mjs`의 `CHECKED`)도 고친다.

**OS·터미널**
1. Windows: 탐색기 "압축 풀기"가 한글 폴더 이름을 제대로 푼다.
2. Windows: PowerShell 5.1과 7의 `./workflow`, cmd의 `workflow`가 실행기를 돌린다. 기본 터미널이 Windows Terminal일 때 담당마다 창(또는 탭)이 열리고, Claude Code 창의 제목이 `Workflow <X> - Claude Code`로 보인다.
3. Windows: Smart App Control·그룹 정책·AppLocker(제한 언어 모드)에서도 끝까지 돈다.
4. Windows: `[ ]`·UNC 경로에서 한국어 안내로 멈추고, 네트워크 드라이브(예: `Z:`)에서는 돈다. 바깥 폴더에 `%이름%`이 있는 경로에서 PowerShell의 `./workflow`가 실패하는지, cmd의 `workflow`는 도는지 본다.
5. Windows: 창에서 `Get-ExecutionPolicy -List`의 Process 범위가 `Undefined`다.
6. macOS: Finder(Archive Utility)로 풀어도 `workflow`가 0755이고, 격리 속성이 붙어도 터미널에서 실행된다.
7. macOS: `open -a Terminal`이 권한 창 없이 창을 연다. Downloads·Documents 아래 폴더에서 권한 창이 뜨는지 본다.
8. macOS: npm 설치 CLI가 node를 nvm으로만 쓰는 경우에도 창에서 시작된다.
9. macOS: CLI를 `/exit`·`/quit`로 끝내면 Terminal 설정대로 창이 끝난다. CLI가 오류로 끝나면(예: Claude Code 신뢰 화면의 `No, exit`) 안내 한 줄과 함께 창이 프로젝트 폴더의 셸로 남고, 안내의 `.command`를 그 셸에서 실행하면 그 담당이 다시 시작하며(그 CLI가 끝나면 창은 그 셸로 돌아온다), 그 셸에서 `exit`하면 Terminal 설정대로 창이 끝난다(6절).

**CLI 동작:** OS마다 다음 값이 각각 한 번 이상 나오게 확인한다(모든 조합은 아님). Claude Code·Codex, 담당 1명·2~3명·4명, 빈 설명과 채운 설명, 공식 설치와 npm 설치. 결과에는 쓴 조합을 적는다.
10. 폴더 신뢰·로그인 화면이 뜬 뒤에도 첫 지시가 전달된다(창과 정리 세션).
11. 각 담당이 `AGENTS.md`의 시작 절차대로 두 문서를 읽고 역할을 **한국어로** 3줄 이내로 요약한 뒤 기다린다. 다음 일을 스스로 시작하지 않는다.
12. 시작 뒤 `.workflow/runtime/` 밖에 새 파일·바뀐 파일이 없다(설명을 정리한 경우의 `PROJECT_CONTEXT.md` 제외).
13. 웹에서 고른 모델로 시작한다(별칭과 전체 ID).
14. 빈 설명, 담당 1명: 담당이 먼저 묻고 `PROJECT_CONTEXT.md`를 다시 쓰며 표식을 지운다.
15. 빈 설명, 담당 2명 이상: 고른 정리 담당이 현재 터미널에서 묻고 파일을 쓴다. CLI를 끝내면 실행기가 "정리되었습니다"로 넘어간다. 실행·검증 명령도 묻고 알면 `## 실행·검증 명령` 절로 쓰며(모르면 그 절이 없음), 정리를 건너뛴 뒤 담당이 더한 절(예: `## 실행·검증 명령`)이 있으면 다시 쓴 뒤에도 그 내용이 남는다(담당 1명도 같다).
16. 응답 중 Ctrl+C는 응답만 멈춘다. 정리 세션에서 CLI를 끝내도 실행기는 살아남는다.
17. 창이 열린 채로 `./workflow`를 다시 실행하면 창이 새로 열리고 오류가 없다.
18. Windows Codex: 사본(`<X>.json`)을 읽고 한국어를 깨짐 없이 이해한다. 잘리면 줄 범위로 이어 읽고, 도우미 파일·사본을 만들지 않는다. `./workflow context <X>`가 Codex 안에서 돈다. 사본 밖의 한국어 파일을 `-Encoding UTF8`로 깨짐 없이 읽고(깨지면 명령 앞에 `[Console]::OutputEncoding=[Text.Encoding]::UTF8;`를 붙이면 되는지도 본다. 확인만 하고, 쓰려면 인코딩 설정 금지를 사용자가 다시 정한다) apply_patch로 쓰며, 한국어 커밋 메시지가 깨지지 않는다.
19. Windows: npm 설치의 `claude.cmd`·`codex.cmd`가 첫 지시와 담당 ID 지침을 그대로 받는다.
20. 같은 CLI의 담당 2명이 각자 자기 ID로 일한다. 새 대화(`/clear`, `/new`) 뒤에도 ID를 기억하고 문서를 다시 읽는다.
21. 프로젝트 설명이나 역할 문서를 바꾸면 다음 작업에서 수정 시각으로 알아채고 다시 읽는다. 안 바뀌었으면 다시 읽지 않는다. Windows에서는 수정 시각 명령(PowerShell·Git Bash)이 돈다.
22. 이 폴더에서 CLI를 첫 지시 없이 직접 켜면 담당이 어느 담당인지 먼저 묻는다(담당 1명이면 A로 일한다).

**템플릿:** 배포 목록의 템플릿마다 확인한다.
23. 템플릿 1: [시나리오 4](SCENARIOS.md#시나리오-4--템플릿-설계구현검증으로-일하기)의 정식 트랙(차단 ISSUE와 권고 ISSUE를 한 번 이상 포함)과 단독 트랙이 끝까지 돈다. 상대 차례에 새 작업을 받으면 A가 만들지 않고 알린다. 권고 ISSUE도 A가 고치거나 반박해 닫히고, 같은 커밋 재검증은 ISSUE·FIXES 대조만 하며, 단독 자체 리뷰·다섯 줄 양식·병합 직전 확인·B 창에 맡긴 병합·push가 글대로 된다.
24. 템플릿 2: [시나리오 5](SCENARIOS.md#시나리오-5--템플릿-설계구현자체-리뷰로-일하기)의 정식 트랙(서브 에이전트 리뷰에서 차단 ISSUE 한 번 이상, 서브 에이전트 없이 A가 직접 리뷰하는 경우)과 단독 트랙이 끝까지 돈다. 두 CLI 모두 서브 에이전트가 리뷰 글을 그대로 받고 파일을 고치거나 커밋하지 않는다. Windows에서는 정식 작업 하나(서브 에이전트 리뷰까지)로 본다.

**터미널 앱(macOS)**
25. Ghostty 창에서 실행한 `./workflow`가 담당마다 Ghostty 창(또는 탭)을 열고, 그 창에서 CLI가 시작해 문서를 읽는다. 실행 확인 창이 뜨는지, 창과 탭 중 무엇으로 열리는지 적는다. 에이전트 세션에서 실행해도 그 표식(`AGENT_SESSION_ENV_VARS`)이 창에 넘어가지 않는다. 폴더 경로에 공백·작은따옴표가 있어도 열리고, 한글이 있으면 Terminal 창으로 열린다. Claude Code 탭 제목이 `Workflow <X>`이고, 응답 중 Ctrl+C는 응답만 멈추고, CLI를 `/exit`·`/quit`로 끝내면 탭에 `Process exited. Press any key to close the terminal.`이 뜨고 키를 누르면 탭이 닫힌다. CLI가 오류로 끝나면 안내 한 줄과 함께 탭이 프로젝트 폴더의 셸로 남는다(6절). 문서·다운로드 아래 폴더에서 Ghostty에 권한 창이 뜨는지 본다.

**템플릿 3**
26. 템플릿 3: [시나리오 6](SCENARIOS.md#시나리오-6--템플릿-빠른-mvp로-일하기)의 흐름이 끝까지 돈다(계획 승인 한 번, 단계 00은 A, 01부터 서브 에이전트가 작업 폴더에서 구현·커밋, 단계 병합과 전체 시험, 통합 확인, 병합 명령). 서브 에이전트가 없을 때 차례로 하는 경우, 계획 고치기와 다음 차수, 대화가 끊긴 뒤 이어 하기(병합된 단계, 남은 작업 폴더, 브랜치만 남은 단계)도 본다. 두 CLI 모두 서브 에이전트가 단계 글을 그대로 받고, 셸 명령에 폴더를 옵션으로 준다. 실제 창에서는 서브 에이전트가 끝날 때 A가 입력 없이 이어 가는지와 승인 창을 적는다.

**템플릿 4**
27. 템플릿 4: [시나리오 7](SCENARIOS.md#시나리오-7--템플릿-보안-점검으로-일하기)의 흐름이 끝까지 돈다(범위 질문, 찾기, 반박 서브 에이전트, 묻지 않는 수정은 항목마다 고치기 서브 에이전트가 회귀 시험 먼저, 다른 서브 에이전트의 검증, 보고와 질문 한 번, 답대로 마무리, 병합 명령). 요청에 범위가 있을 때, 커밋 안 된 변경, "이대로 병합", 서브 에이전트가 없을 때, 대화가 끊긴 뒤 이어 하기도 본다. 두 CLI 모두 서브 에이전트를 실제로 부르고 고정 글을 그대로 주는지, 비밀값을 기록·말·커밋에 옮기지 않는지 본다. 실제 창에서는 승인 창(A와 서브 에이전트 각각)을 적는다.

**템플릿 5**
28. 템플릿 5: [시나리오 8](SCENARIOS.md#시나리오-8--템플릿-오케스트레이션으로-일하기)의 흐름이 끝까지 돈다(질문마다 추천 답, 승인 전에는 명세만 씀, 설계 검토, 승인 한 번, A가 시험을 먼저 씀, 작업마다 확인·병합, 통합 확인과 위험 `높음`의 결과 검토, 실제 값을 채운 병합 명령, 맡긴 병합). 작은 일("묻지 말고 바로"), A가 할 수 없는 확인(`일부 완료`), 도중에 고치기, 커밋 없는 새 프로젝트, 서브 에이전트가 없을 때, 대화가 끊긴 뒤 이어 하기, 다른 회사 CLI에 붙인 검토도 본다. 두 CLI 모두 서브 에이전트가 고정 글을 그대로 받는지, 셸 명령에 폴더를 옵션으로 주는지, README 같은 규칙 문서가 시킨 파일(예: CHANGELOG)을 함께 고치는지 본다.

**Linux**
29. 사용자의 Linux PC에서 ZIP을 파일 관리자로 풀고 `./workflow`를 실행한다. 볼 것: `workflow`의 실행 권한이 남는지, 담당마다 그 터미널 앱의 새 창이 열리는지(탭인지 창인지), Claude Code 창의 제목, 신뢰·로그인 화면 뒤 첫 지시가 전달되어 한국어로 요약하고 기다리는지, 응답 중 Ctrl+C, `/exit`·`/quit`와 오류로 끝났을 때의 창(6절), 창을 연 뒤 처음 터미널을 닫아도 담당 창이 남는지. 배포판, 데스크톱(X11·Wayland), 터미널 앱과 버전을 적는다.

**이 Mac에서 확인할 때**
- 이 Mac의 Claude Code와 Codex는 Homebrew cask 설치다(`/opt/homebrew/bin/claude`·`/opt/homebrew/bin/codex`, 2026-12-18 확인). 실행기는 PATH에 없는 Claude Code를 `~/.local/bin/claude`(공식 설치)에서 찾는데, 지금 이 Mac에는 그 설치가 없어 그 경로는 실제로 볼 수 없다. 앱 안의 CLI는 쓰지 않는다.
- 확인 중 Claude Code가 스스로 업데이트하지 않게 `DISABLE_AUTOUPDATER=1`로 실행한다.
- 확인에서 `-c` 없이 `codex`를 켜 Codex 공용 서버가 새로 떴으면 끝난 뒤 그 서버를 멈춘다(4절). 확인 전부터 떠 있던 서버는 사용자의 다른 Codex 작업이 쓰므로 그대로 둔다.
- 확인을 시작하기 전에 Terminal을 종료한다(사용자가 연 창이 있으면 먼저 묻는다). 이유: 이미 떠 있는 Terminal은 처음 뜰 때의 환경을 모든 창에 넘긴다. Ghostty 확인(25)은 떠 있는 Ghostty의 창에서 하고, 그 Ghostty가 에이전트 세션에서 뜨지 않았는지 먼저 본다.
- 템플릿 흐름(23·24·26·27·28)은 창 대신 [tools/real-cli](../tools/real-cli/README.md) 하네스로 같은 대화를 이어 부를 수 있다(권한 질문 화면·창은 못 본다). 입력을 대신 넣는 pty 드라이버는 저장소에 없다.
- 확인이 끝나면 시험 폴더의 신뢰 항목만 지운다(`~/.claude.json`의 그 폴더 항목, `~/.codex/config.toml`의 그 폴더 `[projects]` 항목). 파일 자체는 지우지 않는다.
