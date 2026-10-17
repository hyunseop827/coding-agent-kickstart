# 에이전트 인계 — 2026-10-16 기준

> **2026-10-17 변경(main 반영·배포 완료):** 브랜치 `feature/mvp1-no-node-start`(main 병합 `9f046da`, CI 첫 결과 반영 `7d4d508`·`3c1520a`)에서 1단계를 [1단계 설계](STAGE1_DESIGN.md)(Node 없는 시작, 담당 1~3명, OS별 ZIP)로 바꿨습니다. `/`는 새 1단계 화면(`web/index.html` + `web/stage1-*.mjs`)이고, ZIP에는 `.mjs`가 없으며 압축을 푼 폴더에서 `./workflow`(cmd는 `workflow`)로 시작합니다. 예전 생성기는 `web/stage2-builder.html`로 보관합니다(공개 배포 제외). 2026-10-17부터 배포 주소는 이 흐름입니다. 아래 1~6절의 `node workflow.mjs start` 이야기는 그 전(2026-10-16까지)의 1단계이며, 지금은 보관한 2단계 생성기와 그 ZIP에만 해당합니다.

로컬에서 이어서 작업할 에이전트가 **가장 먼저** 읽는 문서입니다. 상세 근거는 [MVP_STATUS.md](MVP_STATUS.md)(검증 기록), [FOLLOW_UP.md](FOLLOW_UP.md)(남은 일), [DEPLOYMENT.md](DEPLOYMENT.md)(배포)에 있습니다. 2026-10-14 이전의 긴 인계 문서는 [archive/AGENT_WORKFLOW_PROJECT_HANDOFF.md](archive/AGENT_WORKFLOW_PROJECT_HANDOFF.md)에 이력으로 보관합니다.

## 1. 제품과 단계

"Workflow Studio(가제)"는 AI 코딩(바이브 코딩)용 **Spring Initializr 같은 설정 사이트**입니다. 웹에서 개발 OS·프로젝트·작업 방식(템플릿/직접 작성)과 담당 1~3명(Claude Code / Codex CLI)의 역할·모델을 정해 ZIP을 받고, 압축을 푼 폴더에서 `./workflow`로 담당마다 창을 열어 각 CLI가 자기 문서를 읽고 시작합니다(2026-10-17부터, [1단계 설계](STAGE1_DESIGN.md)). 그 전에는 ZIP을 프로젝트 폴더에 풀어 `node workflow.mjs start`로 시작했습니다(지금은 보관한 2단계 생성기의 ZIP).

| 단계 | 범위 | 상태 |
| --- | --- | --- |
| **1단계(1차 MVP)** | 웹(개발 OS, 담당 1~3명) → OS별 ZIP → `./workflow`(담당별 새 창에서 공식 CLI를 대화형으로 열고 첫 지시로 문서 읽기). 사용자 PC에는 CLI만 필요 | 배포 중: <https://ai-workflow-studio.hs827.workers.dev/>(2026-10-17 교체, 공개 파일이 main과 바이트 일치). GitHub CI `test`·`e2e`·`windows` 통과. 실제 PC·실제 CLI 검증 남음 |
| 2단계 | 템플릿(프리셋) 확정 → 그에 맞춘 자동 인계, 작업 현황(대시보드)·웹 기록 | 코드는 보관, 1단계 화면·ZIP에서 꺼 둠 |
| 3단계 | 웹에서 프롬프트 입력(원격 제어) | 미구현 |

사용자 결정: 프리셋 내용은 **사용자가 다른 PC에서 작성한 것을 나중에 가져옴**(임의로 채우지 말 것). 자동 인계는 템플릿에 따라 흐름·권한이 달라지므로 2단계에서 다룸(후보: 단계마다 새 프롬프트 — `claude -p`/`codex exec`). 로고·파비콘·제품명은 미정(임의로 만들지 말 것).

## 2. 저장소 구조

```text
web/        1단계 화면(index.html, stage1-*.mjs) + 보관한 2단계 생성기(stage2-builder.html, app.mjs, *-template.mjs)
  features.mjs   2단계 스위치: WEB_RECORDS_AVAILABLE=false, AUTO_HANDOFF_AVAILABLE=false
server/     2단계 작업 현황 서버(보관용, 배포 안 함): portable-worker, serve-portable, D1 마이그레이션
scripts/    export-static.mjs(빌드 → dist/, dist/_headers 생성), site-headers.mjs(보안 헤더 정의)
tests/      루트 단위 시험(node --test, 의존성 0)
e2e/        브라우저 E2E(별도 package, playwright 1.56.1·axe-core 4.13.0 정확히 고정)
docs/       상태·후속·배포 문서, archive/
wrangler.jsonc   정적 자산 전용 Worker `ai-workflow-studio`, assets ./dist
.node-version    22
```

루트 `package.json`은 **의존성 0**을 유지합니다(Cloudflare 빌드를 가볍게). 테스트는 Node 내장 모듈만 씁니다.

## 3. 작업 규칙 (사용자 확정)

- **Git 작성자:** 모든 커밋의 작성자·커미터는 `hyunseop <gustjq2580@gmail.com>`. 클론한 폴더에서 먼저 `git config user.name "hyunseop"`, `git config user.email "gustjq2580@gmail.com"`. 서명하지 않음.
- **커밋 메시지:** 한국어 + 접두어(`[feature]`, `[fix]`, `[docs]`, `[ci]`, `[chore]`, `[refactor]`, 병합은 `[merge]`). **`Co-Authored-By`, 세션 링크, AI·모델 이름 등 AI 관련 문구를 넣지 않음.**
- **브랜치:** 원격에는 `main`만 둡니다. 기능은 **로컬 브랜치**에서 개발하고(원격에 올리지 않음), 브랜치 안에서 **반박형 검토**(별도 검토 담당이 문제를 찾고, 작업 담당이 고치거나 근거로 반박)를 충분히 한 뒤 **로컬 main에 `--no-ff` 병합**하고 `git push origin main`.
- **병합 전 필수 확인:** `npm test`(전부 통과)와 `npm run test:e2e`(전부 통과). 자세한 규칙은 [README의 main 병합 전 확인](../README.md#main-병합-전-확인-작업-규칙).
- **문서 관례:** 근거를 구분해 적음(자동 시험 / 브라우저 확인 / 실제 모델·CLI 실행). 과거 수치를 현재 검증으로 재사용하지 않음. 사용자 보고 문제를 테스트 통과만으로 해결 처리하지 않음.
- 클라우드 세션과 로컬 세션이 **동시에 main에 push하지 않도록** 작업 전에 `git pull`.

## 4. 배포

- **main push → 자동 배포.** Cloudflare Workers Builds(GitHub 연동)가 `npm test && npm run build` → `npx wrangler@4 deploy`. 테스트가 실패하면 배포되지 않고 이전 버전이 유지됩니다. 반영까지 보통 2~7분.
- 대시보드 설정(Worker `ai-workflow-studio` → Settings → Builds): Build `npm test && npm run build`, Deploy `npx wrangler@4 deploy`, Non-production(Preview) `npx wrangler@4 versions upload`, Root `/`, 변수 `NODE_VERSION=22`. 토큰·DB·비밀값 없음.
- **GitHub CI**(`.github/workflows/ci.yml`): 모든 push에서 `test` job(npm test + 빌드), `e2e` job(브라우저 E2E), `windows` job(`windows-latest`에서 `node --test "tests/stage1-*.test.mjs"`: cmd·Windows PowerShell 5.1·실제 창. 2026-10-17 추가, `3c1520a`부터 통과). 배포(CD) 단계 없음. 원격에는 main만 두므로 `windows` job의 첫 결과는 새 Windows ZIP이 배포되는 main push와 함께 나옵니다(아래 6절 2번).
- **E2E는 Cloudflare 배포를 막지 않습니다**(빌드 이미지에 브라우저 실행 라이브러리 없음). 그래서 병합 전 로컬 E2E가 규칙입니다. 실제로 막을지는 사용자 결정 대기([DEPLOYMENT.md](DEPLOYMENT.md#배포를-막는-시험의-범위)).
- 예전 배포(Pages·Worker·D1 `workflow-studio-personal`, OpenAI Sites)는 사용자가 삭제함. 저장소에서 다시 배포할 수 없음.

## 5. 지금까지 한 일 (2026-10-15, 모두 main 반영·배포 확인)

이 표는 예전 1단계(`node workflow.mjs start`)의 이력입니다. 2026-10-17의 1단계 교체는 맨 위 변경 안내와 [1단계 설계](STAGE1_DESIGN.md)를 보세요.

| main 병합 | 내용 | 핵심 수정·결정 |
| --- | --- | --- |
| `26d6a9b` | 작업 현황(대시보드) 시험용 기록 점검 + 테스트 전용 CI | 표시 오류 4개 수정, **웹 기록 실패 메시지에 로컬 절대경로가 서버로 가던 문제** 수정(상대경로로). 사용자 보고 "작업 현황이 잘 안 됨"은 미해결(가장 유력한 원인: 웹 기록이 기본 OFF) |
| `e4bd504` | ① 구조 정리 | `mvp/` 평탄화, 예전 Sites/Next 경로 112개 삭제, `wrangler.jsonc`·의존성 0 lock·`.node-version`, 기존 클론의 `mvp/` 잔여 비밀 파일이 Git에 잡히지 않게 `.gitignore`에 `/mvp/` |
| `b411759` | ② 1차 MVP 화면 정리 | 작업 현황 메뉴·웹 기록 옵션 숨김(`WEB_RECORDS_AVAILABLE`), ZIP은 기록 강제 OFF, 문서 1·2·3단계 기준, CI 액션 v7 |
| `c0404cb` | ③ 자동 인계 2단계 이동 | `AUTO_HANDOFF_AVAILABLE`로 숨김, ZIP·미리보기는 OFF, **구성 백업에는 원래 단계 설정 보존**. 조사: OFF여도 start가 Claude 버전 고정(2.1.296/2.1.299)에 막힘 |
| `128388a` | ④ start 단순화(A안) | 자동 인계 OFF면 `web/simple-start-template.mjs` 단순 경로(Windows: wt → PowerShell `-EncodedCommand` → Node 도우미 → `spawn(shell:false)`, macOS: `.command` + osascript). 버전 고정·hook·app-server·자동 종료·잠금 없음. ON이면 기존 native 경로 그대로. 검토 수정: **PowerShell이 스마트 따옴표(’)도 작은따옴표로 읽어 Node 경로로 주입 가능** → 스크립트에 경로를 넣지 않고 base64로만 전달. **npm 설치 Claude Code(`bin/claude.exe`)를 못 찾던 문제** 수정. doctor는 버전 INFO, 경고 시 "passed with N warning(s)" |
| `9263861` | ⑤ 1단계 ZIP 문구 전수 정리 | `isStageOnePackage`일 때만 1단계 문구. 도움말은 doctor·context·start만, run·resume·status·sync·connect는 안내만(파일 생성 없음). **2단계 ZIP은 바이트 불변**(`tests/mvp1-zip-text.test.mjs`의 `STAGE_TWO_DIGESTS`로 고정) |
| `b6ebee5` | ⑥ 브라우저 E2E + CI | `e2e/` 분리 패키지, 데스크톱·390px, 숨김·`#records`·ZIP 다운로드→압축 해제→`start --dry-run` simple 등. GitHub Actions 첫 실행 통과 |
| `db6c66c` | ⑦ 보안 헤더·접근성·사용성 | `dist/_headers`(빌드 때 생성, `web/`에 두면 거부): 엄격한 CSP(`default-src 'none'`, 인라인 스크립트·스타일 금지), nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP·CORP. HSTS 미적용(근거는 DEPLOYMENT). 파비콘 404를 `data:` 빈 아이콘으로. axe 위반 0, 누락 안내 순서·다운로드 후 안내·낭독 반복 방지 |
| `8bef898` | 반영·배포 현황 문서 | MVP_STATUS 맨 위 표 |

배포 주소에서 직접 확인: 보안 헤더 7종, 콘솔 오류·CSP 위반 0, 데스크톱·390px ZIP 다운로드 성공, 받은 ZIP의 `start --dry-run`이 `simple`. 시험 수치: 루트 421개 중 416 통과·5 skip(Windows 전용·pwsh 없음)·실패 0, E2E 18/18.

## 6. 남은 일 (우선순위)

2026-10-17 새 1단계(main 반영·배포 완료) 기준입니다. 반박형 검토 2회, main 병합(`9f046da`), CI 첫 결과로 드러난 문제 수정(`7d4d508`·`3c1520a`)까지 끝났고, GitHub CI `test`·`e2e`·`windows`가 모두 통과했습니다([MVP_STATUS](MVP_STATUS.md) 맨 위 절).

1. **실제 PC·실제 CLI 검증(사용자 승인 뒤. 1차는 사용자가, 2차는 사용자 요청으로 에이전트가 수행. 에이전트는 결과로 수정):** macOS는 2026-10-17에 두 번 확인했습니다(MVP_STATUS의 1차·2차). 1차는 담당 2명(설명 채움·빈 경우)이고, 2차는 담당 1·2·3명, Terminal이 꺼진 상태에서 시작, npm 방식 CLI, Ctrl+C·재실행, Windows Codex 사본 읽기(이 Mac의 zsh에서)입니다. 2차에서 남은 macOS 항목과 사용자 결정(Codex 창 제목, 앱에 든 Codex의 공용 백그라운드 서버)은 설계 10절의 "macOS 결과 2차"에 있습니다. 2차에서 쓴 pty 드라이버·스텁은 저장소 밖(세션 임시 폴더)에 있어 다시 쓰려면 새로 만들어야 합니다. 남은 것: macOS는 설계 10절 "macOS 결과 2차"의 "남은 것"이고, Windows는 10절의 OS 확인 항목과 "실제 CLI 확인" 전부(Claude Code·Codex, 담당 1~3명, 빈 설명과 채운 설명)입니다. 이 Mac의 PATH에는 공식 `claude`·`codex`가 없습니다. 2차 확인 중 Claude Code 자동 업데이트가 만든 `~/.local/bin/claude`(2.1.302)는 사용자 요청으로 지웠습니다(MVP_STATUS 2차의 참고). 앱 안의 CLI를 앱 밖에서 다시 실행하면 또 생길 수 있으니, 다음 확인 때는 실제로 쓰인 판을 `--version`으로 기록합니다. 실제 모델 호출은 사용자 승인 뒤에만 합니다. 결과는 "실제 CLI 실행" 근거로 따로 기록합니다.
2. **Windows 실제 PC:** CI가 Windows PowerShell 5.1·cmd·실제 `Start-Process` 창을 확인했지만, 기본 터미널(Windows Terminal) 창 모양, Smart App Control·그룹 정책, 탐색기 "압축 풀기"의 한글 폴더 이름은 실제 PC에서만 확인할 수 있습니다(설계 10절).
3. **사용자 결정 대기(예전부터):** E2E로 배포를 실제로 막을지, ⑦ 디자인 제안, 템플릿(사용자가 가져옴). 템플릿은 `web/stage1-templates.mjs`의 `STAGE1_TEMPLATES`에 넣고 `validateTemplates`가 `npm test`에서 검사합니다. 새로 생긴 결정(Codex 창 제목의 `-c` 설정, 앱에 든 Codex의 공용 백그라운드 서버)은 1번과 설계 10절 "macOS 결과 2차"에 있습니다.
4. **병합 규칙 그대로:** 기능 브랜치에서 작업 → `npm test`(Mac에서는 `WORKFLOW_TEST_PWSH=<pwsh 7 경로> npm test`도)와 `npm run test:e2e` 통과 → 반박형 검토 → `--no-ff` 병합 → push 뒤 CI(`windows` 포함)와 배포 확인.
5. **CI 비용 참고:** `windows` job은 모든 push에서 돕니다(비공개 저장소라 Linux보다 분 단위 비용이 큼). 줄이려면 경로 조건이나 수동 실행으로 바꿀 수 있습니다(사용자 결정).
6. **2단계:** 아래 예전 목록의 4번과 같습니다.

예전 1단계(`node workflow.mjs start`, 지금은 보관한 2단계 생성기의 ZIP) 기준 목록은 이력으로 남깁니다. 1번의 doctor·`start --dry-run`·`context` 승인 확인과 3번의 "1단계 ZIP에서 2단계 모듈 제외"는 새 1단계 ZIP에 `.mjs`가 없어 해당하지 않습니다.

1. **실제 PC 검증(사용자 수행, 에이전트는 결과로 수정):** 맥 먼저(한 번도 실기 없음, 첫 실행 Terminal 자동화 권한 창 확인), 그다음 Windows. 체크리스트: [FOLLOW_UP.md](FOLLOW_UP.md#실제-pc에서-zip--start-검증--미완료). 확인 포인트: doctor(버전 INFO·인증 PASS), `start --dry-run`(simple), 새 창 두 개, 첫 프롬프트 → `context` 승인 → A 요약·질문 / B 대기, Ctrl+C 동작, npm 설치 CLI 인식.
2. **사용자 결정 대기:** E2E로 배포를 실제로 막을지(PR 필수 검사 등 — 지금 흐름이 바뀜), ⑦ 디자인 제안(모바일 토스트가 문구를 가림, 작은 글자 등, FOLLOW_UP ⑦ 절), 프리셋(사용자가 가져옴).
3. **1단계 후속(검증 뒤):** 1단계 ZIP에서 2단계 모듈 제외(약 230KB) — 사용자가 "PC 검증 뒤"로 정함.
4. **2단계:** 프리셋 확정 → 자동 인계(새 프롬프트 방식 후보), 작업 현황·웹 기록(사용자 보고 미해결, `run_failed`의 stderr·fs 오류 원문에 로컬 경로가 섞일 수 있는 문제, 실행되지 않은 단계가 웹에 실패로 보이는 문제), `web/`의 예전 Sites 연결 코드·`server/drizzle` 정리.

## 7. 함정·주의

- **2단계 ZIP 바이트를 바꾸지 말 것:** launcher·doctor·package 공통 코드를 고치면 `STAGE_TWO_DIGESTS` 시험이 실패합니다. 의도한 2단계 변경일 때만 갱신.
- **native 모듈(`native-*`, `terminal-lifecycle`, `handoff-*`, reporter 계열)은 2단계 보관용**이라 1단계 작업에서 건드리지 않습니다.
- **Windows 인용(새 1단계):** sh·cmd·ps1 원문에는 검증된 토큰과 고정 ASCII만 넣고 사용자가 쓴 글은 절대 넣지 않습니다(`menu.txt` 같은 데이터 파일로만). 창에 넘길 경로·CLI·모델·첫 지시는 `WORKFLOW_STUDIO_*` 환경변수로, 창 스크립트는 고정 `-EncodedCommand`로 넘깁니다(PowerShell은 ‘ ’ ‚ ‛도 작은따옴표로 읽음). 새 1단계는 wt.exe를 쓰지 않습니다. 예전 2단계 ZIP의 함정(wt.exe는 `;`를 명령 구분자로 씀, base64 전달)은 그 코드에만 해당합니다.
- **Windows PowerShell 5.1의 경로 와일드카드:** `-File`·`./script` 경로와 `Start-Process -WorkingDirectory`를 와일드카드 패턴으로 먼저 풉니다. 그래서 프로젝트 이름에 `[ ]`·백틱을 받지 않고, `workflow.cmd`는 경로에 `[ ]`가 있으면 PowerShell을 부르기 전에 멈춥니다. PowerShell 7은 리터럴 경로를 먼저 보므로 pwsh 시험으로는 드러나지 않습니다.
- **macOS 창(`.command`):** Terminal은 `.command`를 새 로그인 셸에 `<파일> ; exit;`로 입력해 실행하고, 창 환경은 `./workflow`를 돌린 셸의 환경이 아닙니다. 그래서 CLI를 `exec`하지 않고 자식으로 돌린 뒤 `exec "${SHELL:-/bin/sh}" -i`로 프로젝트 폴더의 셸을 남기고, 실행기의 PATH를 `.command`에 씁니다(npm 설치 CLI의 `#!/usr/bin/env node`). 자세한 이유는 [1단계 설계](STAGE1_DESIGN.md) 6절.
- **Windows UNC 경로:** cmd는 `\\server\share`·`\\wsl.localhost\…`를 현재 폴더로 쓰지 못하므로 `workflow.cmd`는 그런 경로에서 안내 후 멈춥니다. `pushd`로 바꾸지 마세요(임시 드라이브를 지우면 열린 창의 폴더가 사라지고, 두면 연결이 쌓임. 설계 7절).
- **Windows Codex 사본:** 이스케이프한 사본은 문서보다 몇 배 크고 Codex는 긴 출력의 가운데를 자르므로, 문서 한 줄을 JSON 한 줄(`lines`)로 두어 줄 범위로 이어 읽게 합니다. 한 줄짜리 `content`로 되돌리지 마세요(설계 7절).
- **실행 정책:** `powershell.exe -ExecutionPolicy Bypass`는 `PSExecutionPolicyPreference`로 자식에게 물려지므로 `launch.ps1`은 CLI·창을 열기 전에 지웁니다. 창에는 `-ExecutionPolicy`를 주지 않습니다.
- **CSP:** 인라인 `<script>`, `style=""` 속성, 외부 출처를 추가하면 E2E·단위 시험이 실패합니다.
- **`_headers`는 `scripts/site-headers.mjs`에서 정의**하고 export가 생성합니다. `web/`에 두지 말 것(2단계 서버가 web/을 그대로 서빙).
- **E2E 로컬 실행:** `npm ci --prefix e2e` 후 `npx --prefix e2e playwright install --only-shell chromium`(최초 1회, 고정 버전 1.56.1 기준) → `npm run test:e2e`. 자세한 내용은 README의 개발 절.
- **스위치를 켤 때(2단계):** `web/features.mjs` 두 값과 함께 `isStageOnePackage` 문구·`tests/mvp1-scope.test.mjs`·`tests/mvp1-zip-text.test.mjs`를 같이 고칩니다.
- 실제 Claude/Codex로 모델을 호출하는 실행은 사용자 승인 없이 하지 않습니다.
