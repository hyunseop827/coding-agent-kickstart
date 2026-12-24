# Coding Agent Kickstart — 에이전트 작업 규칙

이 저장소에서 일하는 AI 에이전트가 **가장 먼저** 읽는 문서입니다. 다른 문서와 규칙이 다르면 이 문서가 우선합니다.

## 1. 제품

- **한 문장:** 웹에서 작업 방식을 고르고 담당(AI 코딩 에이전트)마다 기본 작업 지침을 정하면, 받은 ZIP에서 명령 하나로 담당들이 바로 일을 시작하게 하는 도구. 사용자 간섭 없이 담당끼리 끝까지 일을 처리하게 하는 최종 목표(2단계)는 보류다.
- **사용자:** 지금은 저장소 주인 혼자 쓴다. **지금 목표는 공개다(2026-12-23 사용자 결정):** 처음 온 사람이 혼자 쓸 수 있게 고친 뒤 사이트 주소를 알린다. 사이트와 저장소는 이미 열려 있다(저장소는 2026-12-24에 사용자가 공개로 바꿈). 할 일과 순서는 `docs/MVP_STATUS.md` "이어서 하기".
- **이름:** Coding Agent Kickstart(2026-12-24 사용자 결정). 띄어 쓸 수 없는 곳(주소, Worker, 저장소, 코드 속 이름)에는 `coding-agent-kickstart`를 쓴다.
- **배포 주소:** <https://coding-agent-kickstart.hs827.workers.dev/>

## 2. 단계

| 단계 | 내용 | 상태 |
| --- | --- | --- |
| 1 | 웹 설정 → OS별 ZIP → `./workflow`가 담당별 창을 열고 각 담당이 자기 문서를 읽고 대기. 담당 사이 전달은 사용자가 함 | 완료(2026-10-26) |
| 2 | 담당끼리 자동 연계(사용자 간섭 없이 끝까지). 방식은 설계 전 | 보류 |
| 3 | 대시보드(작업 진행률, 현재 진행 과정) | 보류 |
| 4 | 웹에서 원격으로 지시 | 보류 |

- **보류(2026-12-22 사용자 결정):** `docs/MVP_STATUS.md` "보류"에 적은 것(2~4단계 등)은 사용자가 다시 꺼낼 때까지 설계도 구현도 하지 않는다. 지금은 공개 준비와 1단계의 불편한 것만 한다. 이유: 1단계만으로 쓸 수 있다.
- **1단계 완료 기준:** `docs/MVP_STATUS.md`의 "남은 일"을 모두 마친 상태(macOS 실제 PC 확인과 템플릿 포함). Windows 실제 PC 확인은 공개 전에 한다(`docs/MVP_STATUS.md` "사용자가 할 확인", 사용자 결정. 이유: 지금은 Windows를 자주 쓰지 않음).
- **담당 수:** 1~4명(A~D). 역할 이름은 정해져 있지 않다(예: 기획·설계·구현·리뷰).
- **지원 CLI:** Claude Code, Codex. 다른 CLI는 나중에 검토.
- **개발 OS:** macOS, Windows, Linux. Linux는 2026-12-22에 더했고(사용자 결정) 실제 PC 확인은 남아 있다(`docs/MVP_STATUS.md` "사용자가 할 확인").

## 3. 바꾸지 않는 원칙

1. 사용자 PC에는 쓰려는 CLI의 설치·로그인 말고는 아무것도 요구하지 않는다(Node.js 같은 런타임 포함. 템플릿은 Git 저장소에서 일하므로 Git도 쓴다). CLI를 npm으로 설치했다면 그 CLI가 쓰는 node는 그대로 쓴다. 2단계 이후에도 같다.
2. 웹은 정적 사이트다. 페이지는 밖으로 요청을 보내지 않고(같은 출처의 정적 파일만 읽음), ZIP은 브라우저 안에서 만든다. 엄격한 CSP를 지킨다(인라인 스크립트·`style` 속성·외부 출처 금지). 3·4단계에서 바꿀지는 그 단계 설계 때 사용자가 정한다.
3. 실행기 원문(sh·cmd·ps1)에 사용자가 쓴 글을 넣지 않는다. 사용자 글은 데이터 파일로만 넘긴다.
4. 루트 `package.json`의 의존성은 0이다. 이유: Cloudflare 빌드가 설치 없이 돈다. 바꾸려면 사용자가 따로 명시해 승인해야 하며, "전부 허용"에는 들어가지 않는다.

## 4. 작업 규칙

### Git

- 작성자·커미터: `hyunseop <gustjq2580@gmail.com>`. 서명하지 않는다.
- 커밋 메시지: 한국어 + 접두어 `[feature]` `[fix]` `[docs]` `[ci]` `[chore]` `[refactor]`, 병합은 `[merge]`.
- 커밋 메시지·파일에 `Co-Authored-By`, 세션 링크, AI·모델 이름을 넣지 않는다.
- **문서만** 바꿀 때(`AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/` 안의 파일): main에서 바로 커밋한다.
- **그 밖의 파일**을 바꿀 때(화면 문구 포함): 로컬 브랜치에서 작업 → 확인 → 로컬 main에 `--no-ff` 병합.
- 원격에는 main만 둔다. 원격 브랜치는 만들지 않는다. 병합한 로컬 브랜치는 지운다(이유: 남은 브랜치가 곧 끝나지 않은 일로 보이게).
- **push는 사용자가 한다.** 에이전트는 로컬 main 커밋까지만 한다. 예외는 아래 "전부 허용".
- 작업을 시작할 때(새 세션도) `docs/MVP_STATUS.md` "이어서 하기"를 읽고, `git fetch` 뒤 로컬 main과 `origin/main`을 비교한다.
  - 로컬이 뒤처짐: `git pull --ff-only`로 맞추고 계속한다.
  - 로컬이 앞섬(push 안 한 커밋): 그대로 두고 계속한다. 보고에 "push 대기 커밋 N개"를 적는다.
  - 갈라졌거나 커밋 안 된 남의 변경이 있음: 손대지 않고 묻는다.
- 같은 때 `gh run list --branch main --limit 1`로 마지막 push의 CI 실행을 본다(실행 하나에 `changes`·`test`·`e2e`·`windows`·`linux` job이 다 들어 있다. 실패면 `gh run view <ID>`로 어느 job인지 본다. 문서(`docs/`·Markdown)만 바뀐 push는 `windows`·`linux`가 건너뛰어지므로, 그때는 둘이 실제로 돈 가장 최근 실행도 본다). 실패했으면 그 수정부터 한다. 이유: E2E와 Windows·Linux 터미널 시험은 배포를 막지 못한다.
- `git fetch`에서 `origin/main`이 새로 바뀌었으면(사용자가 push함) `docs/DEPLOYMENT.md`의 "배포 뒤 확인"도 한다.
- main push는 곧 배포다(Cloudflare가 `npm test && npm run build`를 통과하면 배포).

### 변경 크기별 확인

| 변경 | 확인 |
| --- | --- |
| 문서만 | `npm test` |
| 코드(화면 문구 포함) | `npm test` + `npm run test:e2e` + 검토 1회 |
| 실행기·ZIP·빌드·CI | `npm test` + `npm run test:e2e` + 반박형 검토 + 가능하면 실제 실행 확인 |

- **실행기·ZIP:** `web/stage1-launcher-*.mjs`, `stage1-zip.mjs`, `stage1-package.mjs`, `stage1-documents.mjs`, `stage1-prompts.mjs`. **빌드·CI:** `scripts/`, `.github/workflows/`, `wrangler.jsonc`, `.node-version`.
- **검토 1회:** 작업하지 않은 별도 검토 에이전트 1명이 diff를 읽고 문제를 적는다. 작업한 에이전트는 지적마다 고치거나 근거로 반박한다.
- **반박형 검토:** 같은 방식을 관점이 다른 검토 에이전트 2~3명(예: 정확성, macOS·Linux, Windows)으로 하고, 모든 지적이 고쳐졌거나 검토 에이전트가 반박을 받아들일 때까지 되풀이한다. 여러 에이전트를 쓰는 검토는 이 줄에서만 쓴다.
- Windows 실행기를 바꿨으면 pwsh 7이 있을 때 `WORKFLOW_TEST_PWSH=<pwsh 7 경로> npm test`도 돌린다. 없으면 보고에 "pwsh 시험 건너뜀"을 적는다. 이유: pwsh가 없으면 `launch.ps1` 동작 시험이 건너뛰어지고도 통과한다. pwsh 결과도 Windows PowerShell 5.1 근거는 아니다(5.1은 `windows` CI만 봄).

### 승인

- **사용자가 정한다(에이전트가 만들지 않음):** 제품명·로고·파비콘·템플릿 내용.
- **승인 없이 하지 않는다:** push, 배포 설정 변경(Cloudflare 대시보드 설정, `wrangler.jsonc`·`.node-version`의 값. 주석만 고치는 것은 승인이 필요 없다), `e2e/` 의존성 추가·버전 변경, PC에 소프트웨어 설치, CLI 로그인.
- **묻지 않고 해도 된다:** 저장소 주인의 PC에서 설계 10절 확인을 위해 실제 Claude Code·Codex를 실행하는 것(모델 호출 포함).
- **전부 허용:** 사용자가 자리를 비운다며 승인 항목 전부를 명시적으로 허용하면(예: "전부 허용"), 그 요청으로 맡긴 작업이 끝날 때까지 위 승인 항목(push 포함)을 진행하고 끝난 뒤 보고한다. 다음 작업이나 새 세션으로 이어지지 않는다.
- **묻는 기준:** 사용자 결정이 꼭 필요할 때만 묻는다. 그 밖에는 추천안으로 진행하고 보고한다. `docs/MVP_STATUS.md` "결정 대기"·"보류"의 항목은 사용자가 정하거나 다시 꺼낼 때까지 지금 동작을 바꾸지 않는다.

### 보고

- 쉬운 한국어로, 결론 한 줄 → 표 → 남은 것 순서로 쓴다.
- 근거의 종류를 한 단어로 붙인다: 자동 시험 / CI / 실제 CLI / 추론.
- 이번에 실행한 결과만 근거로 쓴다. 문서에 적힌 예전 수치를 다시 쓰지 않는다.
- 사용자가 보고한 문제는 시험 통과만으로 해결됐다고 하지 않는다. 그 경우를 재현해 확인하거나 미확인으로 보고한다.
- 에이전트가 이 Mac에서 할 수 없는 확인(Windows·Linux PC, 사람이 화면을 보고 답하거나 눌러야 하는 것)은 그 확인이 생길 때 `docs/MVP_STATUS.md` "사용자가 할 확인"에 따로 적고, 이 Mac에서 할 수 있는 확인은 에이전트가 다 한다(사용자 결정). 이유: 사용자 몫이 다른 항목에 묻히지 않게.

## 5. 문서

| 문서 | 담는 것 |
| --- | --- |
| `AGENTS.md` | 제품·단계·원칙·작업 규칙(이 문서) |
| `CLAUDE.md` | `AGENTS.md`를 불러오는 한 줄 |
| `README.md` | 사람을 위한 소개(그림·템플릿·시나리오), 문의와 사용 조건, 개발 명령 |
| `LICENSE` | 사용 조건(글의 원본은 `web/stage1-documents.mjs`의 `USE_TERMS`, 시험이 비교함) |
| `docs/STAGE1_DESIGN.md` | 1단계 요구사항, 구현 규칙, 실제 확인 항목 |
| `docs/SCENARIOS.md` | 1단계 사용 시나리오와 확인 기준 |
| `docs/MVP_STATUS.md` | 이어서 하기, 현재 상태, 남은 일, 사용자가 할 확인, 공개 전에 할 일, 보류, 결정 대기, 최근 기록 |
| `docs/VERIFICATION.md` | 실제 PC·실제 CLI로 확인한 결과(설계 10절 번호)와 조건, 알려진 시험 흔들림 |
| `docs/UI_THEME.md` | 화면 색 토큰·장식·테마 전환·글꼴 규칙과 대비 값 |
| `docs/DEPLOYMENT.md` | 배포 방법과 보안 헤더 |
| `docs/images/` | README 그림. `tools/readme/pictures.mjs`가 만들므로 손으로 고치지 않는다. 화면이 바뀌면 다시 만들고, 템플릿의 일하는 순서나 사용 조건이 바뀌면 `tools/readme/scenes.mjs`의 `TEMPLATES`·`TERMS`부터 고친 뒤 다시 만든다 |
| `docs/mockups/` | UI 시안(참고용 HTML, 사이트에 들어가지 않음. 폴더마다 `index.html`에 날짜와 사용자 선택. 이름을 정하기 전의 그림이라 옛 가제가 보임) |

- 한 사실은 한 문서에만 적고, 다른 문서에서는 링크만 건다. 예외(겹쳐도 되며, 바꿀 때 짝을 함께 고친다): `README.md`의 소개·주소·명령·문서 목록 ↔ 이 문서 1·5·7절, `README.md`의 템플릿·시나리오·지원 환경 ↔ `web/stage1-templates.mjs`·시나리오 문서·MVP_STATUS "현재 상태", 이 문서 8절 ↔ 설계 6·7절.
- 지금 규칙만 적는다. 지난 이력·옛 설계는 남기지 않는다(git 기록으로 충분).
- 규칙의 이유는 한 줄로 적는다.
- main에 커밋 하나(코드는 병합 하나)를 넣을 때마다 `docs/MVP_STATUS.md`의 "이어서 하기"·"현재 상태"·"남은 일"을 고치고, "최근 기록" 맨 위에 `- YYYY-MM-DD [접두어] 한 줄 요약`을 더한다. `[접두어]`는 그 작업의 커밋 접두어다(병합이면 `[merge]`가 아니라 브랜치 작업의 접두어). 코드 작업이면 그 브랜치 안에서 고쳐 함께 병합한다.
- "최근 기록"은 최신 200건(한 줄에 한 건)까지만 둔다. 넘으면 가장 오래된 줄부터 지운다.
- 이 문서는 150줄 이하로 유지한다.

## 6. 저장소 지도

```text
web/index.html, web/style.css, web/theme.js, web/fonts/, web/stage1-*.mjs   1단계(지금 제품). web/에는 이것만 둔다
scripts/                     빌드(export-static.mjs → dist/), 보안 헤더(site-headers.mjs)
tests/                       단위 시험(Node 내장 모듈만)
e2e/                         브라우저 E2E(별도 패키지, Playwright·axe-core 버전 고정)
tools/real-cli/              실제 CLI 템플릿 확인 하네스(모델을 부름. 시험에는 resume-chain.mjs·usage.mjs만 들어감)
tools/fonts/                 번들 글꼴 만들기(원본 TTF에서 쓰는 아이콘만 남긴 WOFF2)
tools/readme/                README 그림 만들기(배너, 템플릿, 화면 사진, 움직이는 데모)
.github/workflows/ci.yml     CI: changes, test, e2e, windows, linux
wrangler.jsonc               Cloudflare 정적 자산 배포 설정
```


## 7. 명령

```sh
npm test            # 단위 시험
npm run build       # web/ → dist/
npm run test:e2e    # 빌드 후 브라우저 E2E
```

- E2E 처음 한 번, 그리고 `e2e/package-lock.json`이 바뀐 뒤 다시: `npm ci --prefix e2e` 다음 `npx --prefix e2e playwright install --only-shell chromium`. 이유: 설치가 옛 버전이면 E2E가 옛 버전으로 돌고도 통과한다.

## 8. 꼭 알아야 할 함정

- **E2E는 배포를 막지 않는다.** Cloudflare 빌드에서 도는 시험은 `npm test`뿐이다. 그래서 코드 병합 전 로컬 E2E가 규칙이다.
- **Windows PowerShell 5.1은 경로를 와일드카드로 푼다.** 그래서 폴더 이름에 `[ ]`·백틱을 받지 않고, `workflow.cmd`는 경로에 `[ ]`가 있으면 멈춘다.
- **PowerShell은 `‘ ’`도 작은따옴표로 읽는다.** 그래서 경로·사용자 값은 환경변수로만 넘기고, 창 스크립트는 고정 `-EncodedCommand`로 연다.
- **macOS 담당 창(Terminal·Ghostty)은 `./workflow`의 환경이 아니라 그 앱이 처음 뜰 때의 환경을 받는다.** 그래서 `.command`에 실행기의 PATH를 쓰고, `./workflow`가 Terminal을 처음 띄울 때 에이전트 세션 환경이 모든 창에 넘어가지 않게 `open`은 `env -i PATH=…`로 실행한다.
- **Ghostty 1.3.1은 연 파일 경로의 ASCII 밖 글자(한글 등)를 깨뜨려 실행하지 못한다.** 그래서 그런 폴더에서는 Ghostty에서 실행해도 Terminal로 연다.
- **Linux 터미널 앱은 명령줄의 글자를 바꾸기도 한다(konsole·qterminal·ptyxis의 `$`).** 그래서 그 앱들에는 창 파일의 경로를 변수로 넘긴다. 여는 방법을 진짜 앱으로 보는 것은 CI `linux` job(push 뒤)뿐이다.
- **실행기 시험은 가짜 CLI를 쓴다.** 실제 CLI 동작은 설계 10절의 실제 확인으로만 안다.
- 자세한 규칙과 이유는 `docs/STAGE1_DESIGN.md` 6·7절.
