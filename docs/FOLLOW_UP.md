# 후행 작업 기록

> **2026-10-17:** 1단계를 [1단계 설계](STAGE1_DESIGN.md)(Node 없는 `./workflow` 시작, 담당 1~3명, OS별 ZIP)로 바꿨습니다(브랜치 `feature/mvp1-no-node-start`, main 병합과 함께 배포가 바뀜). 아래의 `node workflow.mjs` 절차와 체크리스트는 예전 1단계(지금은 보관한 2단계 생성기의 ZIP) 기준입니다. 새 1단계의 실제 PC 확인 항목은 설계 문서 10절(OS·실행기 항목과 "실제 CLI 확인")에 있습니다.

2026-10-15 1·2·3단계 기준으로 다시 정리했습니다. 2026-10-14(직접 통신 리뷰 전 수정 요청)와 2026-10-15(작업 현황 시험용 기록 점검)의 기록은 줄이지 않고 해당 단계 아래로 옮겼습니다. 같은 날 사용자 결정에 따라 프리셋 내용은 보류하고 자동 인계를 2단계로 옮겼습니다(③, 아래 2단계 절). 이어서 1단계 `start`를 단순 경로로 바꾸는 A안을 구현했고(④), 1단계 ZIP에서 사용자가 보는 문구를 전수 점검해 정리했고(⑤), 화면 확인을 브라우저 E2E 시험과 GitHub Actions job으로 옮겼고(⑥), 사이트 보안 헤더·접근성 검사·작은 사용성 수정을 더했습니다(⑦). 모두 아래 1단계 절에 있습니다.

| 단계 | 범위 | 상태 |
| --- | --- | --- |
| 1단계 (1차 MVP) | 웹 생성기 → ZIP 다운로드 → `node workflow.mjs start`가 담당별 새 창에서 공식 CLI를 열고 첫 지시로 프로젝트 문서를 읽힘 | ①~⑦ main 반영·배포 완료(2026-10-15). 남은 일: 실제 PC 검증, 배포 차단 방식 결정, 디자인 제안 검토 |
| 2단계 | 템플릿(프리셋) 확정 → 그에 맞춘 자동 인계, 작업 현황(대시보드)·웹 기록 | 프리셋 보류. 자동 인계·작업 현황·웹 기록은 코드 보관, 1단계 화면에서 숨김 |
| 3단계 | 웹에서 프롬프트 입력(원격 제어) | 미구현 |

## 1단계 — 남은 일

### `start` 단순화(A안) — 결정·구현 완료(④, 2026-10-15), 실제 PC 검증 남음

사용자가 A안(1단계 start를 “새 터미널에서 공식 CLI를 첫 프롬프트와 함께 실행”하는 단순 경로로 바꿈)을 승인했고, 세부는 조율 기본값으로 정했습니다. 브랜치 `feature/mvp1-simple-start`(main `c0404cb`에서 시작), 로컬 커밋까지입니다. 검증 수치는 [MVP_STATUS.md](MVP_STATUS.md)의 ④에 있습니다.

- **분기:** 작업 방식의 자동 인계(`handoff.enabled`)가 꺼져 있으면 단순 경로, 켜져 있으면 기존 native 경로를 그대로 씁니다(native 코드와 그 시험은 바꾸지 않음). 1단계 ZIP은 `configurationForDownload`가 자동 인계를 항상 끄므로 1단계 사용자는 언제나 단순 경로입니다. 2단계 모듈(native·handoff·terminal-lifecycle·reporter)은 ZIP에 계속 들어 있지만 단순 경로에서는 쓰지 않습니다.
- **단순 경로:** ZIP의 `.workflow/lib/simple-start.mjs`(원본 `web/simple-start-template.mjs`)가 담당마다 새 창을 엽니다. Windows는 `wt.exe -w new new-tab --title "Workflow A"` → PowerShell → Node 실행 도우미, macOS는 `.workflow/runtime/start/<실행 ID>/<A|B>.command`(0700) → Terminal `do script`입니다. 도우미가 공식 CLI를 셸 없이 `claude|codex [--model ID] <첫 프롬프트>`로 대화형 실행하고 종료 코드를 그대로 돌려줍니다. 첫 프롬프트는 이전과 같이 `node workflow.mjs context --agent X --workflow ID` 실행을 지시합니다.
- **쓰지 않는 것:** Claude 허용 버전(2.1.296·2.1.299) 확인, hook·`--session-id`·`--settings`, Codex app-server·`--remote … resume`, 자동 종료용 터미널 host, `.workflow/start.lock`, 세션 기록. 그래서 start를 다시 실행하면 창이 더 열리고 기존 창은 확인하거나 닫지 않습니다(README·실행 안내에 명시).
- **안전:** 창 데이터(담당·CLI·프로젝트 경로·실행 파일·인자·첫 프롬프트)는 base64 JSON 인자 하나로 넘기고, 모든 창의 데이터를 먼저 검증한 뒤 엽니다. 첫 프롬프트는 어느 OS에서도 셸·스크립트 원문이 되지 않습니다. Windows: wt.exe 인자와 PowerShell 스크립트에는 고정 문구와 base64만 들어갑니다. Node 실행 파일 경로도 base64로 넘깁니다(검토 B1 반영. 처음 구현은 Node 경로를 작은따옴표로 인용했는데, PowerShell은 ‘ ’ ‚ ‛도 작은따옴표로 읽어 `O’Brien` 같은 경로가 깨지고 조작된 경로로 명령이 주입될 수 있었습니다). macOS: `.command` 파일에는 프로젝트·Node 경로가 POSIX 셸 작은따옴표 인용으로(`cd -- '…'`, `exec '…'`) 들어가고 창 데이터는 base64입니다. AppleScript에는 인용·이스케이프한 `.command` 경로만 들어갑니다. 도우미는 `CLAUDECODE`·`CODEX_*` 등 부모 CLI 세션 변수를 지우고, Ctrl+C(SIGINT·SIGBREAK)는 무시해 CLI가 처리하게 합니다. CLI를 못 찾으면 창을 열기 전에 native 허용 버전 문구 없이 `doctor` 안내로 멈춥니다. Linux는 이전처럼 거부합니다(`--dry-run`은 동작).
- **dry-run:** `startMode`(`simple`/`native`)를 표시합니다. simple은 창 방식과 담당별 최종 CLI 인자(`args`)·첫 프롬프트(모델 문장 포함)를 보여 주고 CLI 경로를 찾거나 파일을 쓰지 않습니다. native 출력은 main과 같고 `startMode`만 더했습니다.
- **doctor:** 단순 모드에서 CLI 버전은 참고 정보(INFO, 못 읽으면 WARNING)이고 인증은 항상 확인합니다(로그인 없음 FAIL, 확인 불가 WARNING, 로그인 PASS). CLI는 start와 같은 방법으로 찾습니다. 저장 세션 검사·Codex 실기 범위 안내는 생략하고, 저장된 editMode `project`는 자동 인계 전용이라 INFO입니다. WARNING이 남으면 종료 코드는 0이지만 요약이 “passed with N warning(s) / 준비 확인 통과, 경고 N개”로 바뀌고, 범례와 ZIP 안내는 “0 = 실패 항목 없음(경고 가능), 1 = 실패 항목 있음”입니다(검토 R2 반영). native 모드 검사는 그대로입니다.
- **화면:** 담당별 “파일 수정 권한”은 자동 작업 전용이라 `AUTO_HANDOFF_AVAILABLE`이 꺼져 있으면 숨깁니다(접힘 제목 “모델 설정”). 저장 구성·ZIP·구성 백업의 값은 그대로입니다. 사용법 대화상자의 start 설명을 새 창 흐름으로 고쳤습니다.
- **ZIP 문서:** 모든 작업 방식의 자동 인계가 꺼진 ZIP은 README-workflow.md를 단순 시작 기준으로 따로 만듭니다(허용 버전·native 연결·자동 종료·run 절차 없음). 자동 인계가 꺼진 WORKFLOW.md에는 `$finish`/`$pause`와 숨긴 편집기를 가리키는 “웹에서 둘을 함께 확인” 문장이 없습니다(검토 R4 반영). 자동 인계가 꺼진 START 문서에는 “다른 담당의 작업이 필요하면 다른 CLI를 직접 실행하지 말고, 사용자에게 그 담당의 창에 요청하도록 알린다”를 넣었습니다. `workflow.mjs --help`의 `--detach` 안내는 자동 인계를 켠 경우로 한정했습니다.
- **남은 위험(판단, 실기 전):**
  1. Ctrl+C: 도우미는 무시하지만 Windows PowerShell 5.1이 실행 중인 네이티브 명령을 계속 기다리는지는 실제 창에서 확인해야 합니다(아래 7번). 대화형 CLI는 보통 Ctrl+C를 키 입력으로 받으므로 영향이 작을 것으로 봅니다.
  2. CLI 찾기: 단순 시작은 PATH의 `claude(.exe)` → Windows npm 설치(`claude.cmd` 옆 `node_modules/@anthropic-ai/claude-code/bin/claude.exe`, 그다음 이전 패키지의 `cli.js`) → 공식 설치 도구(`~/.local/bin`) 순으로 찾고(검토 R1 반영, native 모듈은 그대로), Codex는 기존 방식(`codex.cmd` → 패키지 실행 파일 또는 `bin/codex.js`)을 씁니다. `.cmd`만 있고 실제 실행 파일을 못 찾으면 그 사실을 그대로 안내합니다. 이 배치들은 Linux에서 모사한 시험이며, 실기 근거는 이전 native 경로의 공식 설치 경로뿐입니다. Codex 데스크톱 앱 전용 CLI는 PATH에 없을 수 있습니다.
  3. CLI 안에서 쓰는 셸의 PATH에 node가 없으면 첫 지시의 `context`가 실패합니다(이전 경로와 같은 조건).
  4. macOS 실기 미검증, 첫 실행 때 Terminal 자동화 권한 창이 뜰 수 있습니다. CI는 wt·osascript를 실제로 실행하지 못합니다. Claude 모델 메뉴의 고정 목록(sonnet·opus·haiku)이 설치된 CLI의 별칭과 다를 수 있습니다(직접 입력 가능).
  5. 2단계에서 자동 인계를 켠 방식과 끈 방식을 한 ZIP에서 섞어 쓰면 단순 경로는 열린 native 창을 검사하지 않습니다. 2단계 설계에서 정합니다.

### 실제 PC에서 ZIP → start 검증 — 미완료

새 배포 주소(<https://ai-workflow-studio.hs827.workers.dev/>)에 ④가 반영된 뒤 받은 ZIP으로 Windows를 먼저 확인하고 macOS는 별도로 합니다. 2026-10-14 Windows 네 조합 실기([MVP_STATUS.md](MVP_STATUS.md))는 이전 native 패키지의 근거이며 단순 시작의 근거가 아닙니다. 결과는 자동 시험·브라우저 확인과 구분해 “실제 CLI 실행” 근거로 기록합니다.

Windows 체크리스트(사용자 수행):

1. `node -v`(20 이상), `where.exe wt claude codex`, `claude --version`, `codex --version`을 기록한다.
2. A=Claude, B=Codex, 기본 담당 A, 프로젝트 컨텍스트를 비운 구성의 ZIP을 공백·한글이 든 경로(예: `C:\Users\<사용자>\작업 폴더\test-proj`)에 푼다.
3. `node workflow.mjs doctor`: `claude.version`·`codex.version`이 INFO(버전 표시), 인증 PASS, terminal PASS, 종료 코드 0. 요약 줄에 “경고”가 있으면 WARNING 항목을 기록한다. npm으로 설치한 CLI라면 `claude.command`가 PASS인지도 본다.
4. `node workflow.mjs start --dry-run`: `"startMode": "simple"`, 각 `args`에 `--session-id`·`--settings`·`--remote`가 없다.
5. `node workflow.mjs start` → 모델 메뉴에서 Enter 두 번 → “Workflow A”·“Workflow B” 새 창 → 각 CLI의 신뢰 확인 뒤 첫 프롬프트가 들어가고, `node workflow.mjs context …` 실행 승인을 묻는다. 승인하면 A는 문서를 요약하고 빠진 프로젝트 설명을 묻고, B는 요약 후 대기한다.
6. `git status`에 ZIP 외 변화가 없고, `.workflow\runtime`·`.workflow\start.lock`이 없으며, 작업 관리자에 `codex app-server`가 없다.
7. 각 창에서 응답 중 Ctrl+C를 한 번 눌러 응답만 멈추고 창이 유지되는지, `/exit`로 종료되는지 확인한다(Claude·Codex 각각).
8. 창을 연 채로 start를 다시 실행하면 창이 두 개 더 열리고 오류가 없다.
9. `node workflow.mjs start --model-a sonnet --model-b <Codex 모델 ID> --no-model-prompt` 후 각 CLI의 상태 표시(`/status` 등)에서 모델을 확인한다.
10. B만 쓰는 작업 방식으로 start하면 창이 하나만 열린다.
11. PATH에서 codex를 뺀 터미널에서 start하면 창이 열리기 전에 버전 문구 없는 오류(doctor 안내)로 멈춘다.
12. `node workflow.mjs --help`와 `node workflow.mjs sync`가 1단계 안내(영어·한국어 두 줄)를 깨짐 없이 보여 준다(⑤).
13. 위 결과를 “실제 CLI 실행” 근거로 구분해 [MVP_STATUS.md](MVP_STATUS.md)에 기록한다.

macOS는 나중에 같은 절차로 확인하고, 첫 실행 때 Terminal 자동화 권한 창이 뜨는지와 `.workflow/runtime/start/`의 `.command` 파일을 함께 본다.

### 1단계 ZIP 사용자 문구 전수 정리 — 완료(⑤, 2026-10-15)

브랜치 `feature/mvp1-zip-docs`(main `128388a`에서 시작), 로컬 커밋까지입니다. 대표 1단계 구성 3종(A/B 둘, 한 명만, 기본 담당 B)의 ZIP에서 모든 문서와 `workflow.mjs`의 도움말·명령 출력·오류를 모아 분류했고, 1단계 화면·동작에 없는 기능을 현재 기능처럼 안내하거나 숨긴 화면(단계 편집기·웹 기록 선택·작업 현황)을 가리키는 문구만 바꿨습니다. 검증 수치는 [MVP_STATUS.md](MVP_STATUS.md)의 ⑤에 있습니다.

- **범위:** `web/package.mjs`의 `isStageOnePackage`(모든 작업 방식의 자동 인계가 꺼지고 웹 기록이 켜져 있지 않음)가 참인 ZIP만 바뀝니다. 1단계 화면은 항상 이 ZIP을 받습니다. 그 밖의 구성(2단계)은 문서·`workflow.mjs`·`doctor.mjs`까지 main과 바이트가 같고, `tests/mvp1-zip-text.test.mjs`가 대표 2단계 구성 6종의 생성 결과를 main 값으로 고정합니다.
- **workflow.mjs:** 도움말은 `doctor`·`context`·`start`와 모델 옵션만 보이고, `run`·`resume`·`status`·`sync`·`connect`는 2단계 전용이라 이 ZIP에서 쓰지 않는다고 영어·한국어 한 줄씩 알립니다(`--detach`·`--request-file`·연결 옵션 안내 없음). 이 다섯 명령은 실행기·outbox·로그·연결 파일 없이 “이 ZIP은 1단계 구성이라 자동 인계·웹 기록을 쓰지 않으므로 … 할 일은 각 담당의 창에 직접 요청하세요.” 형태의 두 줄 안내만 냅니다. 종료 코드는 이전 의미를 지켰습니다. `status`·`sync`만 실행하면 보여 주거나 보낼 것이 없는 성공(0, 표준 출력)이고, 실행 ID나 옵션을 준 `status`·`sync`와 `run`·`resume`·`connect`는 요청한 일을 하지 않았으므로 실패(1, 표준 오류)입니다. 전에도 같은 종료 코드였지만 출력이 `[]`, 절대경로가 든 ENOENT 원문, “Automatic handoff is disabled for this workflow.”, “웹 기록을 선택한 ZIP을 받아 연결하라”는 sync 안내, “Enable web reporting before connecting.”이었고, `run --detach`·`resume --detach`는 분리 실행기를 띄워 `.workflow/runtime/detached/`에 로그 파일을 남겼습니다.
- **doctor:** “explicit stage graph”, “for start and run”, “Automatic handoff is off for this workflow.”, “Web records are off.” 대신 단계 그래프를 빼고 `start`만 말하며, 자동 인계·웹 기록은 이 ZIP에서 쓰지 않는 2단계 기능이라고 표시합니다. 검사 ID·코드·상태는 그대로입니다.
- **README-workflow.md:** “웹 작업 기록” 절(“웹 기록은 선택하지 않았습니다 …”)을 “2단계 예정 기능” 한 문단(자동 인계·작업 현황은 2단계 예정이라 쓰지 않음, 웹 로그인·기록 서버·연결 키 불필요, 2단계 명령은 안내만 출력)으로 바꾸고, 웹에서 불러오는 v1 구성의 변환 문장을 뺐습니다.
- **WORKFLOW.md:** 쓰지 않는 단계 설정값(시작 단계·최대 단계 실행 횟수·단계 제한 시간)과 “실행 단계가 설정되지 않았습니다”, run 스냅샷·resume 설명 대신 “자동 인계는 2단계 예정 기능이라 이 ZIP에서는 쓰지 않습니다”와 “각 담당은 새 작업을 받을 때 .workflow/PROJECT_CONTEXT.md를 다시 읽습니다”를 씁니다.
- **START-A/B.md·A/B.md:** 준비 3번의 `.workflow/runs/`·“이 실행기의 기록”과 기본 담당 6번의 “새 run 전 문맥을 실행기가 모든 담당의 단계에 전달”을 1단계 흐름으로 바꿨습니다. A/B.md의 “자동 작업의 파일 수정 권한” 표시는 “파일 수정·명령 실행 권한: 각 CLI의 기존 설정과 승인 절차를 따릅니다.”로 바꿨습니다(`project.json`의 저장값은 그대로).
- **해결로 옮긴 항목:** 아래 2단계 절에 있던 “기록 OFF ZIP의 `sync` 안내 — 검토”. 1단계 ZIP은 위 안내로 바뀌었고, 자동 인계나 웹 기록이 켜진 2단계 ZIP의 문구는 그대로입니다(2단계 화면에는 그 선택이 있음).
- **그대로 둔 것(판단):** 에이전트에게 주는 금지 문구(“run/resume 호출은 하지 마세요”, “run 명령을 호출하지 마세요”)는 가드라서 유지했습니다. 영어로만 나오지만 1단계 동작에 맞는 안내(Linux에서 start 거부, CLI·Windows Terminal을 못 찾음, 창 도우미 오류, 모델 선택 취소, context 오류, doctor 개별 검사)는 바꾸지 않았습니다. 그중 `simple-start.mjs`의 문구는 2단계 ZIP과 같은 파일이라 바꾸면 2단계 ZIP도 달라집니다. 첫 프롬프트의 “Do not switch models during startup or workflow stages”, START 기본 담당 5번의 “구성 해시는 그대로 유지합니다”도 그대로입니다. 1단계 `workflow.mjs` 소스에는 실행되지 않는 2단계 분기(옛 sync 문구, native 경로의 “Configure its stages in the web builder”)가 남아 있습니다.
- **2단계에서 함께 고칠 것:** 스위치를 켠 뒤에도 모든 방식이 꺼지고 웹 기록이 없는 구성은 `isStageOnePackage`에 따라 “2단계 예정 기능” 문구를 받습니다. `AUTO_HANDOFF_AVAILABLE`·`WEB_RECORDS_AVAILABLE`을 켤 때 이 판별과 문구, `tests/mvp1-zip-text.test.mjs`를 같이 고칩니다. 2단계 ZIP 고정값(같은 시험의 `STAGE_TWO_DIGESTS`)은 의도한 2단계 변경 때만 갱신합니다.

### 브라우저 E2E·GitHub CI 연동 — 완료(⑥, 2026-10-15), 배포 차단 방식 결정 남음

2026-10-15 main 병합(`b6ebee5`) 뒤 GitHub Actions에서 `test`·`e2e` job이 처음 실제로 실행되어 모두 통과했습니다(브라우저 설치 약 18초, E2E 10개 약 8초). 남은 것은 아래 배포 차단 방식 결정입니다.

브랜치 `feature/ci-e2e`(main `9263861`에서 시작), 로컬 커밋까지입니다. 시험 목록·수치·회귀 주입 결과는 [MVP_STATUS.md](MVP_STATUS.md)의 ⑥에, 배포 차단 범위와 근거는 [배포 가이드](DEPLOYMENT.md#배포를-막는-시험의-범위)에 있습니다.

- **한 일:** `e2e/` 별도 패키지(Playwright 1.56.1 정확한 버전 고정, `node --test`)에 데스크톱 1440px·모바일 390px 각 5개, 모두 10개의 브라우저 E2E를 두고 루트 `npm run test:e2e`로 실행합니다. 루트 의존성은 0 그대로이고 루트 `npm test`(= Cloudflare 빌드)에는 넣지 않았습니다. GitHub Actions에 `test` 뒤에 도는 job `e2e`를 더했고 실패하면 스크린샷·페이지 기록을 artifact로 올립니다.
- **작업 규칙(새로 둠):** Cloudflare 빌드는 브라우저 E2E를 실행하지 않으므로, main에 병합·push하기 전에 로컬에서 `npm test`와 `npm run test:e2e`가 모두 통과해야 합니다([README](../README.md#main-병합-전-확인-작업-규칙)). push 뒤 GitHub Actions `e2e`가 실패하면 이미 배포된 뒤이므로 수정 또는 되돌림 커밋을 바로 push합니다.
- **남은 일:**
  1. push 뒤 GitHub Actions에서 두 job의 첫 실행 확인: `e2e` job의 `playwright install --with-deps --only-shell chromium`(apt·다운로드) 소요 시간과 성공, 시험 10/10, 실패 시 artifact 업로드(일부러 실패시키는 확인은 별도 브랜치에서).
  2. **배포 차단 방식 결정(사용자):** 지금은 규칙으로만 지킵니다. E2E가 배포를 실제로 막게 하려면 (가) GitHub 브랜치 보호로 main 직접 push를 막고 PR 필수 검사(`test`·`e2e`)를 통과해야 병합되게 하거나(지금의 “로컬 병합 뒤 main push” 흐름이 PR 흐름으로 바뀜), (나) Workers Builds 자동 배포 대신 GitHub Actions `e2e` 성공 뒤 Deploy Hook으로 빌드를 시작해야 합니다(저장소 비밀값과 대시보드 변경 필요, Workers Builds 문서에서 main 자동 빌드만 끄는 설정은 찾지 못함). Cloudflare 빌드 명령에 E2E를 넣는 방식은 권하지 않습니다(배포 가이드의 근거 4가지).
  3. Windows·macOS에서 로컬 E2E 실행 미확인(Linux 컨테이너에서만 실행).
  4. CI 캐시 없음: 느리면 `~/.cache/ms-playwright`를 Playwright 버전 키로 캐시하는 방안을 검토합니다(`--with-deps`의 apt 설치는 캐시되지 않음).
  5. E2E가 다루지 않는 화면 동작: 구성 백업·정상 구성 불러오기, 지침 파일 불러오기, 작업 방식 추가·복제·삭제, 시작 명령 복사. 이 중 백업·불러오기는 `tests/mvp1-scope.test.mjs`가 가짜 DOM으로 확인합니다. 필요하면 E2E에 더합니다. (“내용 보기” 미리보기, 검증 오류 표시, JSON이 아닌 구성 불러오기는 ⑦에서 E2E에 들어갔습니다.)
  6. Playwright를 올릴 때는 `e2e/package.json`·`e2e/package-lock.json`을 함께 바꾸고, 이 작업 환경처럼 미리 설치된 브라우저를 쓰는 곳은 그 revision(현재 1194)과 맞는지 확인합니다.

### 사이트 보안 헤더·접근성·작은 사용성 — 완료(⑦, 2026-10-15), 디자인 제안 남음

2026-10-15 main 병합(`db6c66c`)과 자동 배포 뒤 배포 주소에서 응답 헤더 7종 적용과 `/_headers` 404를 확인했고, 실제 Chromium으로 열어 데스크톱·390px에서 콘솔 오류·CSP 위반 0, ZIP 다운로드 성공을 확인했습니다([MVP_STATUS.md](MVP_STATUS.md)의 반영·배포 현황). 남은 것은 아래 디자인 제안입니다.

브랜치 `feature/site-hardening`(main `b6ebee5`에서 시작), 로컬 커밋까지입니다. 내용·수치·회귀 주입은 [MVP_STATUS.md](MVP_STATUS.md)의 ⑦에, 헤더 값·근거와 배포 전 응답 기록은 [배포 가이드](DEPLOYMENT.md#보안-헤더)에 있습니다.

- **한 일:** `npm run build`가 `dist/_headers`(CSP·`nosniff`·`X-Frame-Options`·`Referrer-Policy`·`Permissions-Policy`·COOP·CORP, HSTS 없음)를 만들고, E2E 임시 서버가 같은 헤더로 띄워 CSP 위반·헤더 경고가 있으면 실패합니다. 빈 `data:` 아이콘으로 `/favicon.ico` 404를 없앴고(이미지 없음) 메타를 정리했습니다. e2e 패키지에 axe-core 4.13.0을 고정해 두 화면 × 5개 상태에서 위반 0을 확인하고, 위반 1종과 판정 보류 1종을 라벨·역할 수준에서 고쳤습니다. 입력 누락 안내 순서, 다운로드 뒤 포커스·안내, 화면 낭독기 반복 안내, 영문 JSON 오류, 빈 프리셋 안내를 고쳤습니다.
- **남은 일:**
  1. **배포 후 헤더 확인(사용자·조율):** main 병합·배포 뒤 [배포 가이드의 확인 명령](DEPLOYMENT.md#보안-헤더)으로 `/`·`/app.mjs`에 7개 헤더가 값까지 있고 `/_headers`가 404인지, 브라우저 콘솔에 CSP 오류가 없는지 봅니다. 로컬 `wrangler dev`(Miniflare)에서는 확인했지만 실제 배포 응답은 아직입니다.
  2. 실제 브라우저(Windows·macOS의 Chrome·Edge·Safari·Firefox)와 실제 화면 낭독기(NVDA·VoiceOver)로는 확인하지 않았습니다. 특히 Safari·Firefox의 빈 `data:` 아이콘 처리와 CSP 동작은 Chromium으로만 확인했습니다.
  3. axe-core가 이름으로 인정하는 placeholder 때문에 입력의 label이 빠져도 axe 시험이 잡지 못하는 경우가 있습니다(회귀 주입으로 확인). 지금 모든 입력에는 label 또는 `aria-label`이 있습니다.
  4. 2단계에서 정적 사이트의 `WEB_RECORDS_AVAILABLE`을 켜면 `scripts/site-headers.mjs`의 `connect-src`를 `'self'`로 바꿉니다. 사용자 도메인을 붙이면 그 도메인의 HSTS를 Cloudflare 영역 설정에서 정합니다.
- **제안 — 화면 구성·디자인 변경이라 이번에 고치지 않음(사용자 결정 필요):**
  1. **안내 토스트 너비(모바일):** 토스트가 `left:50%`와 `translateX(-50%)`로 놓여 390px에서 화면 폭의 절반쯤(약 195px)으로 줄어 다운로드 안내가 4~5줄로 꺾이고 아래의 “Node.js 20+ …” 문구를 가립니다. 화면 폭에 맞춰 넓히는 CSS 수정을 제안합니다.
  2. **다운로드 뒤 다음 단계:** 지금은 8초 토스트와 오른쪽 “ZIP을 프로젝트 폴더에 풀고 …” 패널로 안내합니다. 다운로드 직후 남아 있는 다음 단계 영역(압축 풀기 → `node workflow.mjs doctor` 선택 → `start`)을 두는 방안을 제안합니다(새 영역이라 디자인 결정).
  3. **입력 누락 목록의 위치·순서:** 목록이 오른쪽 내보내기 패널(모바일은 긴 양식 아래)에만 있고, 순서가 화면 순서와 다릅니다(프로젝트 이름이 먼저). 포커스는 ⑦에서 화면 순서로 바꿨습니다. 각 입력 아래에 그 칸의 안내를 보이는 방식(인라인 오류)과 목록 순서 정렬을 제안합니다.
  4. **작은 글자:** 보조 문구·파일 트리·상태 표시가 9~11px입니다. 대비는 AA를 넘지만(최저 5.2:1) 모바일에서 읽기 어렵습니다. 최소 12px 안팎으로 키우는 것을 제안합니다(글꼴 크기 체계 변경).
  5. **“작업 순서와 인계 조건” 이름:** 1단계에는 자동 인계가 없는데 WORKFLOW.md 입력 칸 이름(`index.html`)과 누락 안내(`web/package.mjs`의 `validateConfig`)에 “인계”가 남아 있고, 같은 영역의 접힘 제목은 “작업 순서와 완료 조건”이라 이름이 다릅니다. 하나로 맞출지 정합니다(누락 안내는 ZIP 생성 코드의 문구라 이번에 바꾸지 않음).
  6. **제품명·로고 확정 뒤:** 실제 파비콘·`apple-touch-icon`과 공유용 메타(`og:title`·`og:description`·`og:image`)를 더합니다. 이미지가 생기면 CSP의 `img-src`에 `'self'`를 더합니다.
  7. **추가 보안 강화(선택):** 페이지에 HTML 문자열 주입 지점이 없으므로(`innerHTML` 등 미사용) CSP `require-trusted-types-for 'script'`를 더할 수 있습니다. Chromium 계열에서만 적용되고, 2단계 코드를 켤 때 다시 확인해야 합니다. CSP 위반 보고(`report-to`)는 받을 서버가 없어 넣지 않았습니다.
  8. 숨겨진 2단계 로그인 양식(`#web-login-form`)에 사용자 이름 칸이 없어 Chromium이 verbose 안내를 남깁니다(오류 아님). 2단계에서 로그인 화면을 다시 볼 때 정리합니다.

### (이력) `start`가 문서를 넣는 방식과 1단계 위험 — ③ 조사

④ 이전(③, 코드 변경 없음)의 조사입니다. 아래 native 경로는 ④ 이후 자동 인계가 켜진 작업 방식(2단계)에서만 쓰입니다. 위험 평가 끝의 “결정 필요”는 ④에서 A안으로 결정했습니다.

근거 구분: 생성 코드 읽기와 이 Linux 컨테이너의 자동 확인입니다. Windows·macOS에서 실제 CLI 창을 열지 않았고 실제 모델 실행도 없습니다. 줄 번호는 ZIP 템플릿 원본(`web/*-template.mjs`) 기준입니다.

자동 인계 OFF에서도 `node workflow.mjs start`는 자동 인계를 위해 만든 native 연결 경로를 그대로 씁니다. start 실행 경로가 자동 인계 사용 여부로 갈리는 곳은 마지막 안내 문구(`launcher-template.mjs` 153행)뿐입니다.

| 단계 | 하는 일 | 코드 |
| --- | --- | --- |
| 문서 전달 | 각 CLI를 실행할 때 첫 프롬프트를 **실행 인자**로 넘긴다. 내용은 “`node workflow.mjs context --agent X --workflow ID`를 실행해 START 문서의 준비 지시를 따르라”이며, CLI가 이 읽기 전용 명령으로 START·프로젝트·작업 방식·공통·자기 지침을 받는다. 다른 창에 키 입력을 넣지 않는다. | `launcher-template.mjs` 47–49행, `doctor-template.mjs` `readAgentContext` 114행 |
| Claude | 시작 전 `claude --version`이 허용 목록(2.1.296·2.1.299)에 없으면 거부한다. 통과하면 `.workflow/runtime/claude/`에 세션 설명 파일과 hook 12종 설정을 만들고(UserPromptSubmit·PreToolUse hook은 실패 시 차단으로 설정), Windows에서는 그 폴더 권한을 PowerShell로 바꾼 뒤 `claude --session-id <새 ID> --settings <hook 설정> [--model] <첫 프롬프트>`로 실행한다. SessionStart hook이 공식 세션 inbox 정보를 기록한다. | `native-claude-template.mjs` 허용 목록 27행, `verifyClaudeVersion` 79–85행, `prepareClaudeLaunch` 86–113행 |
| Codex | 프로젝트 전용 공식 `codex app-server --listen unix://…`를 분리 실행해 start가 끝난 뒤에도 남겨 두고, `codex app-server proxy`로 JSON-RPC `thread/start`·`thread/name/set`을 호출한 뒤 창에서 `codex [--model] --remote unix://… resume <threadId> <첫 프롬프트>`로 실행한다. | `native-codex-template.mjs` `startProjectAppServer` 157–182행, `prepareSessions` 202–221행, `launcher-template.mjs` 106–110행 |
| 창 | Windows: `wt.exe` 새 탭 → PowerShell → `terminal-lifecycle.mjs host`가 CLI를 자식 프로세스로 띄우고 이름 있는 파이프로 상태·종료 요청을 받는다. macOS: `osascript`로 Terminal 탭을 연다. Linux는 거부한다(`--dry-run`은 동작). | `launcher-template.mjs` 57·92–146행, `terminal-lifecycle-template.mjs` 28–36·120–172행 |
| 기록·잠금 | `.workflow/start.lock`, `.workflow/runtime/`의 세션 연결 기록. 이전 창의 PID가 살아 있으면 새 start를 거부한다. | `native-codex-template.mjs` `acquireStartupLock` 184행, `doctor-template.mjs` `assertNoActiveStartupBindings` 197행 |

1단계(“명령어로 문서를 각 CLI에 넣기”)에 필요한 것은 창을 열어 첫 프롬프트를 넘기는 데까지입니다. 그런데 OFF에서도 Claude 버전 고정·hook·세션 inbox 준비, Codex app-server 상주와 원격 resume, 자동 종료용 터미널 host, 세션 연결 기록과 그에 따른 시작 거부가 함께 쓰입니다. 단계 전달과 완료 알림·자동 종료(`closeCompletedTerminals`) 어댑터(`handoff-runtime.mjs` 214–222행)는 `run`/`resume` 안에서만 쓰이고, OFF에서는 `run`이 342행에서 거부되므로 실행되지 않습니다.

위험 평가:

- **Claude 버전 고정 — 높음.** Claude가 포함된 작업 방식은 자동 인계 OFF여도 Claude Code 2.1.296·2.1.299가 아니면 창을 열기 전에 start가 실패합니다. 이 컨테이너에 설치된 Claude Code 2.1.300으로 확인했습니다: 생성 ZIP(자동 인계 OFF)의 `prepareClaudeLaunch`를 start와 같은 인자로 호출하면 `CLAUDE_VERSION_UNSUPPORTED`로 거부되고(`claude --version`만 실행, 파일 생성 없음), `doctor`도 `claude.version`을 FAIL로 표시합니다. 두 버전이 아닌 Claude Code를 쓰는 사용자는 모두 여기서 막히며, Claude Code는 갱신이 잦아 이 범위를 쉽게 벗어난다고 봅니다(판단).
- **Claude hook — 중간(코드 판단, 실기 미확인).** OFF에서도 프롬프트·도구 사용마다 hook이 Node 프로세스를 띄우고, UserPromptSubmit·PreToolUse hook은 실패하면 차단하도록 설정됩니다. 프로젝트 폴더 이동, `.workflow/runtime` 삭제, Node 경로 변경 뒤 그 세션을 이어 쓰면 입력이나 도구 사용이 막힐 수 있습니다.
- **Codex app-server 상주·버전 — 중간.** start가 끝나도 프로젝트 app-server가 남고 제품이 닫지 않습니다. `app-server --listen`·`proxy --sock`·`--remote`를 지원하는 버전이 필요합니다. start는 Codex 버전을 고정하지 않지만 doctor는 0.162.1 미만(시험한 앱 빌드 0.162.0-alpha.17.2 제외)을 FAIL로 표시합니다.
- **시작 잠금·세션 기록 — 낮음~중간.** 비정상 종료로 남은 `start.lock`이나 PID 재사용 때문에 새 start가 거부될 수 있고, 이때는 사용자가 직접 정리해야 합니다.

결정 필요: 1단계 start를 “새 터미널에서 공식 CLI를 첫 프롬프트 인자로 실행”하는 단순 경로(버전 고정·hook·app-server·host 없음)로 바꿀지, 지금 경로를 유지하고 허용 버전만 갱신할지 정합니다. 2단계 자동 인계를 아래 “단계마다 새 프롬프트” 방식으로 가면 native 연결이 자동 인계에도 필요 없어지므로 함께 정하는 것이 자연스럽습니다. 실행기 재작성은 ③ 범위가 아니어서 바꾸지 않았습니다.

### ZIP 안 자동 인계 안내 문구 — ④·⑤에서 정리

남은 문구는 ⑤에서 전수 점검해 정리했습니다(위 절). 아래는 ④ 당시 기록입니다. ④에서 아래 세 곳을 정리했습니다. 1단계 README-workflow.md는 단순 시작판으로 따로 만들어 “단계를 명시적으로 설정하세요” 문장과 “요청과 자동 인계”·자동 종료 설명이 빠졌습니다. START 문서의 마지막 문장은 위 “ZIP 문서” 항목의 문구로 바꿨습니다. start 마지막 출력은 자동 인계가 꺼진 방식이 이제 단순 경로를 타므로 1단계 안내 세 줄로 대체됐습니다(native 경로의 그 문자열은 코드를 바꾸지 않아 남아 있지만 자동 인계가 켜진 경우에만 실행되므로 출력되지 않습니다). 기록 OFF ZIP의 `sync` 안내는 2단계 항목 그대로였습니다(⑤에서 정리). 아래는 ③ 당시 기록입니다.

#### (이력) ③ 검토 — 바꾸지 않음

자동 인계 OFF ZIP은 에이전트에게 `run --detach` 같은 인계 절차를 지시하지 않습니다. START-A/B.md는 “이 작업 방식은 자동 인계가 꺼져 있습니다 … run 명령을 호출하지 마세요”이고, WORKFLOW.md는 “사용: 아니오 … 실행 단계가 설정되지 않았습니다”입니다. `--detach`는 `workflow.mjs`의 `--help` 출력과 실행기(`.workflow/lib/handoff.mjs`)에만 있습니다. 다만 1단계 화면에 없는 단계 편집기를 가리키는 문장이 세 곳 남아 있습니다.

- `README-workflow.md` “요청과 자동 인계” 절 끝: “자동 실행하려면 웹에서 단계를 명시적으로 설정하세요.”(`web/package.mjs` `packageReadme`)
- `START-A/B.md`: “웹에서 실행 단계를 설정한 뒤 새 구성으로 시작할 수 있습니다.”(`web/package.mjs` `handoffInstructions`)
- start 마지막 출력: “Automatic handoff is off for this workflow. Configure its stages in the web builder to enable it.”(`web/launcher-template.mjs` 153행)

`README-workflow.md`의 “요청과 자동 인계”·자동 종료 설명도 “자동 인계가 활성화된 방식에서는” 조건으로 쓰여 있지만 1단계 ZIP에는 해당하지 않는 내용입니다. 고치면 모든 ZIP의 내용이 바뀌므로 ②의 `sync` 안내와 같이 이번에는 그대로 두고, 위 start 경로를 정할 때 함께 정리합니다.

## 2단계 — 템플릿 확정 → 자동 인계, 작업 현황·웹 기록

순서: 템플릿(프리셋)을 먼저 확정하고, 그 템플릿에 맞춰 자동 인계를 다시 설계한 뒤 작업 현황·웹 기록을 붙입니다.

### 프리셋(템플릿) 구성 — 보류(2026-10-15 사용자 결정)

2026-10-15 사용자가 프리셋 내용은 일단 보류하기로 했습니다. 아래 기준은 재개할 때 씁니다(1단계 남은 일에서 옮김).

- 현재 UI의 프리셋 목록은 비어 있다. 직접 작성을 기본으로 제공하며 예시 프리셋을 자동으로 채우지 않는다.
- 사용자가 재사용할 실제 작업 방식, 파일별 설명, 공통·개별 지침과 단계·완료 조건을 후행 작업에서 정한다.
- 각 프리셋의 역할·CLI·시작 담당을 독립적으로 선택할 수 있어야 하며 선택한 문서·단계와 ZIP이 일치해야 한다.
- 확인 기준: 프리셋 선택 → 프로젝트 설정 → 지침 수정 → 트리·파일 미리보기 → 다운로드 흐름을 실제 브라우저에서 검증한다.
- 기존 브라우저에 저장된 방식은 사용자 구성으로 보존한다. 과거 내부 시험의 예시 데이터를 새로운 프리셋 제공 완료로 간주하지 않는다.

### 자동 인계 — 2단계로 이동(2026-10-15 사용자 결정, ③)

- **이유:** 자동 인계는 템플릿에 따라 흐름·반복·질문 지점·담당별 권한이 달라지므로 템플릿을 확정한 뒤 2단계에서 다룹니다.
- **화면:** `web/features.mjs`의 `AUTO_HANDOFF_AVAILABLE`(`false`) 한 곳에서 끕니다. 세부 실행 설정의 자동 인계 영역(체크박스·단계 편집기·요약)과 WORKFLOW.md 입력의 자동 인계 안내를 숨겼고, 사용법 대화상자와 v1 변환 안내 문구를 1단계 기준으로 고쳤습니다. 처음 대화할 담당과 담당별 모델 설정은 그대로 보입니다. 담당별 파일 수정 권한(자동 작업 전용)은 ④부터 같은 스위치로 숨깁니다.
- **ZIP·미리보기:** 모든 작업 방식의 자동 인계를 기본 꺼짐 값(`createDisabledHandoff()`)으로 바꿔 만듭니다(`web/export-config.mjs`의 `configurationForDownload`). 브라우저 저장 구성이나 불러온 JSON에서 켜져 있어도 같고, 숨긴 단계 설정에 오류가 있어도 다운로드를 막지 않습니다. 1단계 화면에서 만드는 꺼짐 구성(단계 없음)의 ZIP은 그대로입니다. 예전에 단계를 만든 뒤 끈 구성은 숨은 단계 목록이 ZIP의 `project.json`·`WORKFLOW.md`에서 빠집니다.
- **보존:** 브라우저 저장 구성은 다시 쓰지 않고, 구성 백업(`configurationForBackup`)에는 사용자의 원래 자동 인계 설정(단계 그래프 포함)을 그대로 남깁니다. 사용자가 작성한 작업 내용이며 민감 정보가 아니기 때문입니다. 웹 기록 설정(삭제하기로 한 예전 기록 서버를 가리키는 연결 정보)은 ②에서 구성 백업에도 넣지 않기로 했으므로 처리가 다릅니다. 이 화면에서 만든 백업을 다시 불러와도 단계 그래프는 남습니다(웹 기록 정보는 지워짐).
- **코드 보관:** 단계 편집기(`web/app.mjs`의 `renderHandoff` 등), `web/handoff-model.mjs`, ZIP의 `run`/`resume` 실행기(`web/handoff-runtime.mjs`), native 연결·자동 종료 템플릿과 그 시험(`tests/handoff-*`, `provider-pairs`, `native-*`, `window-pairs`, `terminal-lifecycle` 등)은 그대로입니다.
- **되살리는 방법:** `AUTO_HANDOFF_AVAILABLE`을 `true`로 바꾸면 편집기·요약·WORKFLOW.md 입력 안내·담당별 파일 수정 권한이 다시 보이고 ZIP에 저장된 자동 인계 설정이 그대로 들어갑니다. 사용법 대화상자의 “자동 인계가 필요하면 세부 실행 설정에서 단계를 추가하세요” 문장과 1단계 동작을 고정하는 `tests/mvp1-scope.test.mjs`도 같이 고칩니다. 모든 방식이 꺼진 ZIP의 “2단계 예정 기능” 문구(`isStageOnePackage`, ⑤)와 `tests/mvp1-zip-text.test.mjs`도 함께 봅니다. 단, 아래 방식 결정에 따라 실행기 자체가 바뀔 수 있습니다.
- **start 경로(④):** native 시작(Claude 버전 확인·hook·세션 inbox, Codex app-server·원격 resume, 자동 종료용 터미널 host, 시작 잠금·세션 기록)은 이제 자동 인계가 켜진 작업 방식에서만 씁니다. 자동 인계가 꺼진 방식은 2단계에서도 단순 시작을 씁니다. 2단계에서 정할 것: 켠 방식과 끈 방식을 한 ZIP에서 섞어 쓸 때 단순 시작이 열린 native 창을 검사하지 않는 문제, 1단계 ZIP에서 2단계 모듈(`native-*`·`handoff`·`terminal-lifecycle`·`reporter` 등)을 뺄지(지금은 포함). 아래 “단계마다 새 프롬프트” 방식으로 가면 native 시작 분기 자체를 삭제할 수 있습니다.
- 2026-10-14 Windows 네 조합 실기의 인계·질문·재개·완료 근거는 지금 경로(native 연결)의 이력으로 남깁니다. macOS 실기와 단계 중 창 소실 감시는 남아 있습니다.

#### 구현 방식 후보: 단계마다 새 프롬프트(공식 비대화형 실행) — 검토 중

단계마다 공식 비대화형 실행(`claude -p` / `codex exec`)으로 새 프롬프트를 시작하고, 실행기가 문서·이전 단계 결과·요청을 매번 넘기는 방식입니다.

- 장점: 공식 기능만 쓰므로 지금의 열린 창 연결(Codex app-server·원격 resume, Claude 세션 inbox·hook·버전 고정)보다 안정적이고 단순할 것으로 봅니다(판단이며 시험 전입니다).
- 단점:
  - 작업이 열어 둔 CLI 창이 아니라 실행기 터미널 로그로 보입니다.
  - 단계마다 새 대화라서 실행기가 문서·이전 결과·요청을 매번 전달해야 합니다.
  - 중간 질문은 단계를 ‘질문’으로 끝내고 답을 받은 뒤 새 프롬프트로 재개합니다.
  - 실행 중 승인 버튼을 누를 수 없으므로 허용 범위를 미리 정해야 합니다.
- 이력: 0.2는 `claude -p` 별도 작업 세션 방식이었고, ‘처음 연 창에서 작업이 보여야 한다’는 요구로 0.3 native 방식으로 바뀌었습니다([보관 인계 문서](archive/AGENT_WORKFLOW_PROJECT_HANDOFF.md)의 1절 목표, 6.3절, 11절 6번).
- 결정 필요:
  1. 작업 표시 위치: 작업이 열린 CLI 창이 아니라 실행기 로그로 보이는 것을 받아들일지(위 이력의 요구와 충돌합니다).
  2. 허용 범위 기본값: 읽기 전용 / 프로젝트 안 파일 수정 / 명령 실행·네트워크 중 무엇을 기본으로 할지, 템플릿·담당별로 다르게 둘지.
  3. 질문 뒤 재개할 때 이전 대화 맥락을 어디까지 다시 넘길지.
- 1단계 start와의 관계: 1단계 start는 ④에서 단순 경로로 바꿨습니다. 이 방식이면 native 연결이 자동 인계에도 필요 없어지므로 launcher의 native 시작 분기와 관련 모듈을 함께 정리할 수 있습니다.

### 작업 현황·웹 기록 — 코드 보관, 화면 숨김

되살리는 방법: `web/features.mjs`의 `WEB_RECORDS_AVAILABLE`을 `true`로 바꾸면 상단 작업 현황 메뉴·웹 기록 옵션·`#records` 진입과 ZIP의 기록 설정 포함(사용자가 고른 경우)이 함께 돌아온다. 1단계 동작을 고정하는 `tests/mvp1-scope.test.mjs`와, 웹 기록이 없는 ZIP을 1단계 문구로 만드는 `isStageOnePackage`(⑤)·`tests/mvp1-zip-text.test.mjs`도 같이 고친다. 기록 서버 배포 절차는 [배포 가이드](DEPLOYMENT.md)의 “2단계 예정” 절에 있다. 예전 개인 배포(Pages·Worker·D1)는 삭제하기로 했으므로 새로 배포해야 한다.

2단계로 옮긴 일:

- **작업 현황 사용자 보고 — 미해결.** 아래 기록 참고. 화면에서 숨긴 것은 해결이 아니다.
- **`run_failed` 원문의 경로·민감 출력 가리기 — 미수정.** 단계 CLI가 실패하면 stderr 끝부분(최대 1,500자)이 `run_failed` 메시지로 웹에 전송된다(`web/handoff-runtime.mjs`의 `CLI failed with exit code` 처리).
- **`stage_started` 표시 — 미수정.** 단계 사이에서 전송이 끊긴 뒤 `sync`하면 실제로 실행되지 않은 단계가 웹에 시작·실패로 보인다. 실행기 이벤트 의미를 바꿔야 하므로 실제 CLI 검증과 함께 정한다.
- **예전 Sites 연결 코드 정리 — 미착수.** `web/records.mjs`의 managed Site 앱 ID와 `web/web-connection.mjs`의 Sites 판별, ZIP 템플릿 `web/mcp-oauth-template.mjs`와 reporter의 `managed-mcp`·`oauth-mcp` 경로, 생성 README의 MCP·테스트용 Sites 안내, `server/drizzle/`(예전 Sites D1 마이그레이션. `tests/dashboard-store.test.mjs`가 `server/portable-migrations/0002_dashboard.sql`과 내용이 같은지 확인함). 기록 OFF ZIP에도 `.workflow/lib/mcp-oauth.mjs`·`https-reporter.mjs`·`reporter.mjs`가 들어 있으므로, 지우거나 줄이면 1단계 ZIP 내용도 바뀐다. 정리 범위는 2단계에서 정한다.

### 작업 현황 동작 점검 — 사용자 보고, 미해결

- 사용자 관찰: “작업 현황은 현재 잘 되지 않는 것 같습니다.”
- 정확한 재현 조건과 원인은 아직 확인하지 않았다. 2026-10-14 UI 수정에서는 점검 예정 표시와 후행 기록만 반영했고, 2026-10-15 1차 MVP 정리에서 작업 현황 메뉴를 화면에서 숨겼다. 숨긴 것은 해결이 아니다.
- 과거 자동 시험·배포 시험이 통과했다는 사실로 이번 사용자 보고를 해결 처리하지 않는다.
- 후행 확인: 실제 사용 주소와 ZIP의 기록 설정, 로그인 상태, 프로젝트 연결, 로컬 실행 ID와 웹 실행 ID, 기록 전송 실패·재전송, 갱신·질문 대기·완료·읽음 보존을 같은 실행 기준으로 대조한다.
- 정적 생성기와 기록 서버가 있는 주소를 구분하고, 화면 갱신 문제와 실제 기록 전송 문제를 각각 확인한다.
- 확인 기준: 실제 프로젝트에서 시작 → 진행 → 질문/답변 → 완료가 해당 실행에 나타나고 새로고침 후에도 유지된다. 전송·연결 실패를 완료로 표시하지 않으며 완료 알림이 중복되지 않는다.
- 직접 통신 리뷰와 연결해 확인하되 주입 시험·실제 모델 실행·브라우저 표시의 근거를 구분한다.

#### 2026-10-15 시험용 기록 점검 — 사용자 보고는 여전히 미해결

근거 구분: **주입·시험용 기록과 로컬 브라우저 확인**입니다. 클라우드 컨테이너 안에서 `npm run start:portable`(구조 정리 전 이름, 현재 `npm run serve:records`)로 띄운 일반 기록 서버(시험용 관리자 암호·임시 SQLite)만 사용했고 실제 배포 주소(Pages·Workers)와 원격 D1에는 요청하지 않았습니다. 브라우저에서 받은 실제 ZIP의 `workflow.mjs connect`·`sync`와 `.workflow/lib/handoff.mjs`·`reporter.mjs`·`https-reporter.mjs`를 그대로 쓰되, Claude/Codex 대신 단계 결과를 돌려주는 주입 어댑터로 실행했습니다. 실제 모델 실행은 없습니다. 상세 근거는 `artifacts/records-fixture-check-20261015/`(Git 제외)에 있습니다.

확인한 것 (Chromium headless, 데스크톱 1366px·모바일 390px):

- 기록 OFF: 생성기 API 요청 0, ZIP의 `project.json`에 기록 설정 없음. 같은 실행기 경로로 실행을 끝내도 서버 이벤트 0·outbox 미생성.
- 기록 ON: 로그인 전 다운로드는 로그인 안내와 함께 거절. 로그인 후 ZIP에 HTTPS 기록 주소·프로젝트 ID가 들어가고, 작업 현황의 CLI 연결에서 키 발급·파일 저장 → `node workflow.mjs connect --token-file` 성공.
- 연결 전 실행: 첫 `run_started`가 저장되지 않아 단계 시작 전에 실패하고 이벤트 2개를 outbox에 보존. 연결 후 `sync`로 같은 실패 실행이 웹에 기록됨.
- 시작 → 진행 → 질문: 수동 새로고침 없이 진행 중 10초 간격(측정 10005~10007ms)으로 갱신되고, 단계 해제 6.8초 뒤 질문·담당 B·시도 2회 표시.
- 답변 → 같은 실행 재개 → 완료: 일시정지 상태의 30초 주기로 30.4초 뒤 완료 표시, 완료 알림은 목록 60초 주기로 59.5초 뒤 표시. 읽음 표시 후 새로고침해도 유지.
- 전송 실패: 실행 도중 서버를 멈추면 웹은 완료를 표시하지 않고 `진행 중`으로 남음. 서버 재시작 후 화면은 2초 안에 회복되고, `sync`로 늦게 도착한 완료가 8.8초 뒤 표시되며 알림은 1개만 생성.
- 같은 UUID 재전송(ACK 유실 재현: 전송 전 outbox 복원 후 `sync`): 새 이벤트 0, 진행 요약 불변, 알림 추가 없음.
- 여러 실행·`hasMore`: 한 실행의 이벤트 1,308개(7페이지)를 3페이지 단위와 1초 대기로 4.2초 안에 모두 표시.
- 숨김 탭 25초 동안 요청 0, 다시 보이면 즉시 갱신. 세션 삭제(401) 후 8.5초 안에 로그인 안내, 이후 자동·수동 요청 0, 재로그인 즉시 재개, 로그아웃 후 로그인 전 화면.
- 390px 모바일: 로그인 전·질문·완료·생성기 화면 가로 넘침 없음. 로그인 상태 정상 흐름의 콘솔 오류 0. 로그인 전 401·오답 암호·서버 중단을 의도한 확인에서는 브라우저 네트워크 로그만 남음.

발견·수정 (회귀 시험 `tests/dashboard-regressions.test.mjs`, 각 시험이 수정 전 코드에서 실패함을 확인):

1. 잘못된 관리자 암호 입력 시 로그인 창이 “상단의 웹 기록 로그인을 누른 뒤 다시 시도해주세요.”로 안내 → “서버 관리자 암호가 맞지 않아요. 다시 확인해주세요.”
2. 기록 서버에 연결할 수 없을 때 상태 줄에 브라우저 영문 오류 `Failed to fetch` 표시 → 한국어 연결 안내. 의도된 한국어 대체 문구가 쓰이지 않던 문제입니다. 공용 요청 함수는 “연결 상태를 확인한 뒤 다시 시도해주세요.”로 안내하고, 스스로 재시도하는 대시보드 자동 갱신에서만 “연결이 돌아오면 자동으로 다시 시도합니다.”를 붙입니다(로그인 창·연결 키 창·기록 ON 다운로드에는 자동 재시도가 없음).
3. 질문·완료가 본문에 표시된 뒤에도 실행 선택 목록의 라벨이 최대 60초 동안 이전 상태(예: `진행 중`)로 남던 불일치.
4. 기록 OFF ZIP에서 `node workflow.mjs sync`가 “Pending web events synchronized”라고 출력 → 기록이 꺼져 있어 아무것도 보내지 않았다고 안내.
5. 웹 기록 전송이 실패하면 전송 모듈의 오류 문구에 로컬 outbox **절대경로**가 들어가고, 이 문구가 `run_failed` 메시지로 서버에 저장되던 문제. 단계 사이 단절뿐 아니라 기록 ON ZIP을 `connect` 전에 실행한 뒤 `connect`·`sync`하는 일반 흐름에서도 재현됐습니다(검증 담당 재현 포함). 이제 메시지는 프로젝트 기준 `.workflow/reporting/outbox.json`을 쓰고 절대경로는 로컬 전용 `error.outboxPath`에만 남깁니다. 로컬 CLI 출력도 프로젝트 폴더 기준 경로로 파일 위치를 안내합니다. 근거는 시험용 기록(로컬 서버에 저장된 이벤트·대시보드 요약에서 절대경로 미검출)입니다.

4·5번으로 생성 ZIP의 `workflow.mjs`와 `.workflow/lib/reporter.mjs`가 바뀌었으므로 2026-10-14 ZIP 바이트 대조 근거는 이전 소스의 이력입니다.

수정은 로컬 커밋까지이며 배포 주소에는 반영하지 않았습니다.

발견했지만 수정하지 않은 것 (제품·설계 결정 필요):

- 단계 사이에서 전송이 끊기면 다음 단계의 `stage_started`가 outbox에 남습니다. 나중에 `sync`하면 실제로 실행되지 않은 B 단계가 웹에 “review · 담당 B · 단계 실패, 시도 2회”로 보입니다(로컬 시도는 1회). 실행기의 이벤트 의미를 바꿔야 하므로 실제 CLI 검증과 함께 결정합니다(보류).
- 단계의 CLI가 실패하면 실행기가 CLI stderr 끝부분(최대 1,500자)을 오류에 넣고, 이 오류가 `run_failed` 메시지로 웹에 전송됩니다(`web/handoff-runtime.mjs`의 `CLI failed with exit code` 처리). 경로나 민감한 출력이 섞일 수 있는 기존 공개 범위 문제이며 이번에는 수정하지 않은 별도 후속 과제입니다.
- 이미 어떤 실행을 보고 있으면 새 실행은 최대 60초 뒤 목록에만 추가되고 본문은 이전 실행에 머뭅니다. 기존 시험이 의도한 동작으로 고정하고 있습니다.
- 완료 알림·실행 목록은 60초 주기라 완료 표시와 알림 사이에 최대 약 1분 차이가 납니다.
- 새 기기(브라우저 구성 없음)에서는 가장 최근 생성·이름 변경된 프로젝트가 기본 선택되어 실행이 없는 프로젝트가 먼저 보일 수 있습니다.

“잘 되지 않는다”의 원인 후보 (이번 시험용 기록 점검에서 동작을 확인했으나 사용자 환경과는 대조하지 않음):

- 기본 생성기는 웹 기록 OFF이고 선택 항목이 “웹 기록 연결 · 점검 예정” 접힘 영역 안에 있습니다. OFF로 받은 ZIP은 어떤 기록도 보내지 않으므로 작업 현황이 비어 있거나 이전 시험 기록만 보입니다.
- 기록 ON이어도 웹 로그인 → 다운로드 → CLI 연결 키 발급 → `connect --token-file` 순서가 필요하고, 연결 전 실행은 단계 시작 전에 실패합니다.
- 새 실행으로 자동 전환하지 않음, 60초 목록 주기, 새 기기의 기본 프로젝트 선택 때문에 진행 중인 작업이 보이지 않는 것처럼 느낄 수 있습니다.
- 2026-10-14 원격 개발 검증의 `배포 연결 확인 · 개발 검증` 프로젝트·미읽음 시험 알림이 실제 D1에 남아 있다면 새 기기에서 먼저 보일 수 있습니다. 이번에는 실제 D1을 조회하지 않았으므로 가설입니다.
- 잘못된 암호·연결 실패 때 안내가 부정확했던 점(이번 수정 1·2번).

여전히 미확인: 실제 Claude/Codex 실행과 사용자 PC의 ① 전송 구간(Windows 경로·네트워크·`--detach` 하위 실행기의 실제 전송), 실제 배포 주소와 원격 D1의 기록·사용 한도, 사용자가 실제로 받은 ZIP의 기록 설정과 연결 상태, headless가 아닌 실제 브라우저와 실제 모바일 기기, 수정본의 배포. 이 점검으로 사용자 보고를 해결 처리하지 않습니다.

## 3단계 — 웹에서 프롬프트 입력(원격 제어) — 미구현

- 웹에서 로컬 CLI로 후속 프롬프트·답변을 보내는 기능. 현재 코드는 브라우저를 통해 사용자 컴퓨터의 CLI를 원격 실행하지 않는다.
- 새 CLI 작업에는 해당 CLI가 있는 컴퓨터가 켜져 있어야 하며, 2단계 기록 서버의 소유자 인증 위에서 명령 전달·승인·취소를 설계해야 한다.
- 브라우저를 닫았을 때 휴대폰으로 보내는 Web Push도 구현하지 않았다(브라우저 권한, Service Worker, 구독 보관·폐기, 발송 재시도 필요).

## 화면 기준 (2026-10-14 반영, 2026-10-15 갱신)

- 작업 방식 → 프로젝트 설정 → 작업 방식 지침의 단일 폼. 파일별 한 줄 설명과 접기·펼치기 입력.
- 프로젝트 이름·컨텍스트 입력, 실제 생성 파일의 오른쪽 트리와 ZIP 내용 보기.
- 로고 제거, Workflow Studio 가제 표기, JetBrains Mono NL Nerd Font Mono와 어두운 터미널 색상. 파비콘은 ⑦부터 빈 `data:` 아이콘(이미지 아님, 브라우저의 자동 `/favicon.ico` 요청만 막음).
- 새 구성과 새 작업 방식은 빈 지침으로 시작. 기존 사용자 저장 구성은 보존.
- 세부 실행·모델 설정은 접힌 영역에 유지. 웹 기록 연결 옵션과 상단의 작업 현황 메뉴는 2026-10-15부터 1단계 화면에서 숨김(`web/features.mjs`).
- 세부 실행 설정의 자동 인계 영역도 2026-10-15(③)부터 숨김. 세부 실행 설정에는 처음 대화할 담당만 보임. ④부터 담당별 파일 수정 권한(자동 작업 전용)도 숨기고 접힘 영역은 “모델 설정”(기본 모델만)으로 표시. 저장값은 유지(`web/features.mjs`의 `AUTO_HANDOFF_AVAILABLE`).

최종 제품명과 로고는 정하지 않았다. 새 로고나 프리셋을 임의로 채우지 않는다.
