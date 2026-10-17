# Workflow Studio MVP 검증 기록

맨 위 절이 최신입니다. 그 아래 절은 당시 구조·배포 기준의 **이력**이며 내용을 그대로 보존합니다. 이력에 나오는 예전 Pages·Worker·D1(`workflow-studio-personal`)·테스트용 Sites 배포는 2026-10-15에 사용자가 삭제하기로 결정했습니다([배포 가이드](DEPLOYMENT.md)의 이력 절).

## 2026-10-17 — 1단계 교체: Node 없는 `./workflow` 시작 (main 반영·배포 완료)

브랜치 `feature/mvp1-no-node-start`에서 1단계를 [1단계 설계](STAGE1_DESIGN.md)대로 바꿨습니다. `/`는 새 1단계 화면(개발 OS, 담당 1~3명, 템플릿/직접 작성)이고, ZIP에는 `.mjs`가 없으며 압축을 푼 폴더에서 `./workflow`(cmd는 `workflow`)로 시작합니다. 예전 생성기는 `web/stage2-builder.html`로 보관하고 공개 배포에서 뺐습니다. **이 브랜치를 main에 병합하면 배포되는 흐름이 바뀌므로**, 아래 2026-10-15 절의 `node workflow.mjs start` 흐름은 그때부터 이력(보관한 2단계 생성기의 ZIP)입니다.

- 자동 시험(이 Mac, 2026-10-17, 화면 검토 지적 반영 뒤): `npm test` 530개 중 500 통과·30 skip·실패 0, `npm run test:e2e` 24/24, `node --test tests/mvp1-zip-text.test.mjs` 7/7. 이 실행은 pwsh 없이 돌았으므로 30 skip에 `tests/stage1-windows-format.test.mjs`의 PowerShell 7 동작 시험 14개가 모두 들어 있습니다. 즉 이 수치에는 `launch.ps1` 동작 근거가 없습니다(아래 반박형 검토 뒤 기록에서 따로 돌림).
- **반박형 검토 1차 반영 뒤(2026-10-17, 이 Mac, macOS 27.0.1 / Node 22.23.3, `/usr/bin/unzip` 6.00 Apple):** 지적 19개를 고치거나 문서로 정리했습니다(폴더 이름의 `[ ]`·백틱 금지와 `workflow.cmd`의 경로 `[ ]` 확인, 실행기 Bypass(`PSExecutionPolicyPreference`)가 CLI·창으로 퍼지지 않게 함, 1단계 ZIP 모든 항목을 made by Unix로(macOS `unzip`이 한글 폴더를 풀지 못했음), Claude Code 창의 제목 유지, `.workflow/runtime/start` 확인을 Git 앞으로, 다른 탭 덮어쓰기 방지, 불러온 CRLF 정리, Codex에 남은 Claude Code 별칭 오류, Windows 터미널 여는 방법·CLI 신뢰 확인 안내, 첫 지시의 언어 문장과 Windows Codex 읽기 지시 보강, 문서 갱신). 근거 구분: 모두 자동 시험이며 실제 CLI·실제 창·Windows 실행은 없습니다.
  - `npm test`(pwsh 없음): 536개 중 506 통과·30 skip·실패 0. skip: 1단계 Windows 전용 10(`tests/stage1-launcher-windows.test.mjs`), 1단계 pwsh 동작 14, 2단계 6(Windows 전용 3, Windows PowerShell 전용 1, Linux 전용 1, PATH에 pwsh 없음 1).
  - `WORKFLOW_TEST_PWSH=<portable PowerShell 7.6.7> npm test`: 536개 중 520 통과·16 skip·실패 0. `tests/stage1-windows-format.test.mjs`는 21/21(제한 언어 모드 실행, 사본 바이트 비교, stderr 비어 있음). 이것은 PowerShell 7 근거이며 Windows PowerShell 5.1 근거가 아닙니다.
  - `npm run test:e2e` 24/24(빌드 `38 public files`), `tests/mvp1-zip-text.test.mjs` 7/7(2단계 ZIP 바이트 불변).
  - 새 시험이 수정 전 동작을 잡는지 일부러 되돌려 확인: `trap '' INT`, `.command`의 제목 변수 삭제, 폴더 확인을 창 단계로 되돌림, `Clear-SessionEnvironment`를 창 반복 밖으로 옮김, `PSExecutionPolicyPreference` 지우기 삭제, 창의 `-ExecutionPolicy Bypass` 복원, ZIP 항목 권한 기본값 삭제, 불러오기 CRLF 정리 삭제, 다른 탭 확인 삭제 — 각각 해당 시험이 실패했습니다.
  - 건너뛰는 곳: Cloudflare 빌드와 GitHub `test`(ubuntu) job에는 pwsh·`script`가 없을 수 있어 그 시험은 skip될 수 있고, `windows-latest`에서는 POSIX·pwsh-on-POSIX 시험이 skip되고 Windows 전용 시험만 돕니다.
- **반박형 검토 2차 반영 뒤(2026-10-17, 이 Mac):** 지적 4개를 고쳤습니다. (1) macOS 창은 CLI가 끝나면 Terminal이 붙인 `; exit`으로 끝났음 → CLI를 자식으로 돌리고(`trap ':' INT`) 끝나면 `exec "${SHELL:-/bin/sh}" -i`로 프로젝트 폴더의 셸을 남김. (2) 창이 실행기의 PATH를 받지 못해 npm 설치 CLI(`#!/usr/bin/env node`)가 창에서만 실패할 수 있었음 → `.command`에 실행기의 PATH를 씀. (3) `workflow.cmd`가 UNC 경로(네트워크 공유·WSL 폴더)에서 cmd의 영어 오류로만 멈췄음 → `cd` 전에 확인해 한국어 안내와 README 문제 해결 줄. (4) Windows Codex 사본이 문서마다 한 줄이라 Codex가 긴 출력의 가운데를 자르면 되읽을 수 없었음 → 문서 한 줄을 JSON 한 줄(`lines`, 500자 넘는 줄은 나눔)로, 첫 지시·START 문서에 줄 범위 읽기. 근거 구분: 모두 자동 시험이며 실제 Terminal 창·실제 CLI·Windows 실행은 없습니다(UNC 시험은 Windows 전용이라 여기서는 skip).
  - `npm test`(pwsh 없음): 540개 중 509 통과·31 skip·실패 0. `WORKFLOW_TEST_PWSH=<portable PowerShell 7.6.7> npm test`: 540개 중 523 통과·17 skip·실패 0(`tests/stage1-windows-format.test.mjs` 22/22, 긴 한국어 역할 문서 사본의 바이트 비교 포함). `npm run test:e2e` 24/24(빌드 `38 public files`).
  - 새 시험이 수정 전 동작을 잡는지 되돌려 확인: `.command`의 PATH 줄 삭제, `exec` 복원, `trap ':' INT` 삭제 — 각각 해당 시험이 실패했습니다.
- **실제 macOS 창 확인(2026-10-17, 이 Mac, 가짜 CLI):** 웹 모듈로 만든 macOS ZIP(한글·공백 폴더 이름, 담당 1·3명)을 `ditto -x -k`(Archive Utility와 같은 계열)와 `/usr/bin/unzip`으로 풀었습니다. 두 경우 모두 `workflow`가 `-rwxr-xr-x`였습니다. 모든 파일에 `com.apple.quarantine`을 붙인 뒤 셸에서 `./workflow`를 실행해도 막히지 않았습니다. 인자와 위치만 기록하는 가짜 `claude`·`codex`를 PATH 앞에 두고 실행하자 실제 Terminal 창이 담당 수만큼 열렸습니다. 각 창의 CLI는 정확한 인자(A만 `--model sonnet`, 담당별 첫 지시)와 프로젝트 루트 위치를 받았고, 실행기에 넘긴 `CLAUDECODE=1`은 지워졌습니다. 새로 만든 `.command`에는 격리 속성이 없었습니다(`com.apple.provenance`만 있음). CLI가 끝난 뒤 창이 프로젝트 폴더의 셸로 남는 것도 실제 Terminal에서 확인했습니다. `script`로 대화형 터미널을 만들어 Git 질문(y → `git init`), 정리 담당 메뉴(잘못된 입력 재질문, Enter=A, 2번=B), 현재 터미널의 정리 세션, 표식 재확인 뒤 창 열기를 확인했습니다. 근거 구분: 실제 Terminal·실제 압축 해제 도구이고, 실제 CLI·모델 실행은 아닙니다.
- **실제 CLI 확인 — macOS 1차(2026-10-17, 이 Mac, 사용자 승인):** Claude 앱에 든 Claude Code 2.1.299(Claude Max 로그인)와 ChatGPT 앱에 든 Codex CLI 0.163.0-alpha.10.2(ChatGPT 로그인)를 PATH에 임시로 연결했습니다. 이 Mac의 PATH에는 공식 설치본이 없습니다. 웹 모듈로 만든 macOS ZIP(담당 2명: A=Claude Code `--model sonnet`, B=Codex 기본 모델)을 `ditto`로 풀고 격리 속성을 붙인 뒤, 앱의 터미널 패널에서 `./workflow`를 실행했습니다. 창에서의 신뢰 확인과 답변은 사용자가 했습니다. 근거 구분: 실제 CLI·실제 모델 실행입니다.
  - **설명이 채워진 경우:** Git 질문 뒤 Terminal 창 2개가 열렸습니다.
    - A(Sonnet 5.5): Read 도구로 문서 8개를 읽고 "읽기만 했고 파일 수정이나 구현은 하지 않았습니다"라고 한국어로 요약한 뒤 기다렸습니다.
    - B: START-B·PROJECT_CONTEXT·WORKFLOW·B.md를 읽고 루트 문서(AGENTS.md 등)가 없음을 확인한 뒤, 역할(구현, A의 계획을 따름)을 한국어로 요약하고 기다렸습니다.
    - **발견:** A 창에 "Transcript saving is off — inherited CLAUDE_CODE_CHILD_SESSION"이 떴습니다. 이 Terminal 앱은 앞선 가짜 CLI 확인 때 에이전트 세션 안의 셸에서 `open`으로 처음 실행되면서 그 세션의 표식 약 30개(`CLAUDE_CODE_*`, `CLAUDE_AGENT_SDK_*`)를 물려받았고, 이후 모든 창에 넘겼습니다. `open`을 `env -i`(PATH만)로 실행하고, 지우는 표식 목록을 `AGENT_SESSION_ENV_VARS` 36개(`AI_AGENT` 포함, 사용자 설정인 `CLAUDE_CODE_DISABLE_CRON`은 제외)와 `GIT_EDITOR=true`로 넓혀 고쳤습니다(설계 6·7절, 수정 뒤 독립 검토 반영).
  - **설명이 빈 경우(수정 뒤):**
    - Git 질문에 y → `git init`. 메뉴에서 1(A, Claude Code)을 고르자 Claude Code가 현재 터미널에서 시작했습니다.
    - **발견:** Claude Code의 폴더 신뢰 화면은 기본 선택이 `No, exit`이라 Enter만 누르면 종료됩니다. 실행기는 "그대로 열까요? [y/N]" → n → "다시 실행하면 정리할 담당을 다시 고를 수 있습니다"로 안전하게 멈췄습니다. 정리 세션 안내와 창을 연 뒤의 안내(맥·Windows), README, 화면 시작 안내와 사용법 대화상자에 `Yes, I trust this folder`를 고르라는 문장을 넣었습니다.
    - 다시 실행해 신뢰를 고르자 Claude가 질문하고 답을 받아 `.workflow/PROJECT_CONTEXT.md`를 목적·사용자·핵심 기능·기술 스택·제약·현재 상태 절로 다시 썼습니다. 표식은 0개였고 다른 파일은 만들거나 바꾸지 않았습니다(`git status`는 ZIP 파일만 미추적).
    - `/exit` 뒤 "프로젝트 설명: 정리되었습니다"와 함께 창 2개가 열렸고, 두 담당이 새 설명을 읽고 요약한 뒤 기다렸습니다. "Transcript saving is off" 경고는 없었습니다.
    - 새 창의 CLI 프로세스에는 세션 표식이 0개였습니다. Terminal 앱 자체에는 표식이 남아 있었으므로 `.command`의 정리가 동작한 것입니다.
  - 아직: Windows 실제 PC, 담당 1·3명, Windows Codex 사본 읽기, npm 설치 CLI, 창의 Ctrl+C·재실행, Terminal이 꺼진 상태에서 시작하는 경우(설계 10절 "실제 CLI 확인"). 이 Mac의 Terminal은 아직 에이전트 세션 환경으로 떠 있으므로 다음 실제 확인 전에 Terminal을 종료(Cmd+Q)합니다. (일부는 아래 2차에서 확인했고, 2차 전에 Terminal을 종료했습니다.)
- **실제 CLI 확인 — macOS 2차(2026-10-17, 이 Mac, 사용자 요청 "할 수 있는 시험은 직접"):** 1차와 같은 앱 안의 CLI를 썼습니다(Claude Code 2.1.299, Codex CLI 0.163.0-alpha.10.2, Codex 모델은 사용자 설정 기본값 `gpt-6-astra`·effort `ultra`). 신뢰 화면 선택과 답변은 에이전트가 사용자 대신 입력했습니다. 입력은 시험용 pty 드라이버로 넣었습니다. 작은 VT 에뮬레이터라 커서 위치·색 질의에 응답하고, 키는 실제 터미널과 같은 바이트(Enter `\r`, Ctrl+C `0x03`, 화살표)입니다. 드라이버는 입력을 따로 기록하지 않아, 키 입력은 화면 변화와 CLI 기록으로 확인했습니다. ①과 ⑦만 실제 Terminal.app 창입니다. ②~⑤·⑧의 담당 창은 `open` 스텁이 실행기가 쓴 `.command`를 드라이버 안에서 실행한 것입니다. Terminal과 비슷한 방식이고(Terminal은 대화형 로그인 셸에 `<경로> ; exit;`를 입력하고, 스텁은 `zsh -l -c '<경로> ; exit'`), 환경도 Terminal과 비슷하게 줬습니다(HOME·USER·SHELL·TMPDIR·`LANG=ko_KR.UTF-8`·`TERM_PROGRAM=Apple_Terminal`). 각 담당이 읽고 한 일은 CLI 자신의 대화 기록(Claude Code transcript, Codex rollout)으로 확인했습니다. ZIP은 main `05cd17e`의 웹 모듈로 만들어 `ditto`로 풀었습니다(⑥은 Windows ZIP을 Python `zipfile`로). 격리 속성은 ①~④·⑧에만 붙였습니다. 시험 폴더는 모두 세션 임시 폴더(`/private/tmp` 아래)에 있었습니다. ①~⑥ (a)를 확인한 뒤 독립 검증 7개(시나리오마다 반박 시도, 설계 10절 대비 빠진 것 점검)를 돌렸고 틀린 주장은 없었습니다. ②의 Ctrl+C는 드라이버가 입력을 기록하지 않아 그 키였는지는 미확인으로 남았습니다. ⑥ (b)·⑦·⑧과 공용 서버·`-c` 경고는 그 지적을 보고 더 확인한 것이라 따로 검증하지 않았습니다. 이 기록은 검토 2개(정확성·일관성)와 재확인 1개를 거쳤습니다. 근거 구분: 실제 CLI·실제 모델 실행입니다(⑦은 가짜 CLI).
  - **① Terminal이 꺼진 상태에서 시작(담당 2명, 설명 채움, 실제 Terminal.app, npm 방식 CLI):** CLI는 `#!/usr/bin/env node` 셔뱅의 작은 래퍼(실제 바이너리를 실행)였고, node는 래퍼 폴더(Homebrew node에 연결)를 `./workflow`를 실행한 셸의 PATH 앞에 넣어 줬습니다. 실행기의 `env -i PATH=… open`으로 Terminal이 새로 떴습니다. 창 2개의 CLI 환경에는 HOME·USER·LOGNAME·SHELL·TMPDIR·`LANG=ko_KR.UTF-8`·`TERM_PROGRAM=Apple_Terminal`이 정상으로 있었습니다(Terminal·launchd가 채움). 창에서는 `.command`에 쓴 PATH로 래퍼 폴더의 node를 찾았습니다. 다만 이 Mac은 `/etc/paths.d/homebrew` 때문에 로그인 셸 PATH에도 node가 있어, node가 실행기 셸에만 있는 경우(nvm)와 똑같지는 않습니다. A(`--model sonnet` → `claude-sonnet-5-5`)는 Read로만, B(Codex)는 `cat`으로만 문서를 읽었습니다. 둘 다 한국어로 요약한 뒤 기다렸고 파일은 바뀌지 않았습니다. Claude Code 대화 기록도 저장됐습니다. CLI 프로세스를 종료 신호로 끝내자 두 창 모두 프로젝트 폴더의 `zsh -i`로 남았습니다. 첫 시도는 폴더에 남아 있던 예전 ZIP의 `workflow`(수정 전)로 돌아서 세지 않았습니다. 현재 코드로 만든 ZIP으로 덮어쓰고 Terminal을 종료한 뒤 다시 했습니다. 이 실행은 `./workflow`를 깨끗한 셸에서 돌렸으므로 표식이 새는 경우는 ⑦에서 따로 봤습니다.
  - **② 담당 1명(Claude Code `haiku`), 빈 설명, 처음 여는 폴더:** Git 질문(Enter → `git init`) 뒤 메뉴 없이 창 1개가 열렸습니다. 신뢰 화면은 `No, exit`가 선택된 채 떴고, 아래 화살표와 Enter로 `Yes, I trust this folder`를 고르자 첫 지시가 그대로 전달됐습니다. `haiku`는 `claude-haiku-5-5`로 시작했습니다. A가 먼저 목적·사용자·기능 등 여섯 항목을 번호 목록으로 한 번에 묻고, 정리한 요약을 확인받은 뒤 `.workflow/PROJECT_CONTEXT.md`를 다시 쓰고 표식을 지웠습니다(설계 10절 7번). 이 Mac의 Claude Code는 사용자 설정이 auto 모드라 파일 쓰기를 따로 묻지 않았습니다. 기본 설정에서 승인 창이 뜨는 경우는 보지 못했습니다. 긴 응답 중 Ctrl+C는 응답만 멈췄고("Interrupted") CLI는 계속 실행됐습니다. 이때 CLI는 터미널을 raw 모드로 두므로 Ctrl+C는 키로 전달됩니다. 그래서 SIGINT가 생기지 않고 `.command`의 `trap ':' INT`도 쓰이지 않습니다. SIGINT가 왔을 때 창이 살아남는지는 자동 시험이 확인합니다. `/exit` 뒤 창은 사용자의 zsh로 프로젝트 폴더에 남았습니다. CLI가 보낸 창 제목 신호(OSC)는 `Workflow A` 하나뿐이었습니다(드라이버 기록이며 Terminal 제목 표시줄은 보지 않음). ZIP과 비교해 바뀐 파일은 `PROJECT_CONTEXT.md`뿐이었습니다.
  - **③ 담당 1명(Codex), 설명 채움:** Git 질문에 n → 거절 표식이 남았습니다. Git 저장소가 아닌 폴더라 Codex 신뢰 화면은 없었고, 읽기 명령으로 문서를 읽고 한국어로 요약한 뒤 기다렸습니다. **발견:** Codex는 창 제목을 `⠋ <작업 요약> | <폴더 이름>`처럼 바꾸고, 끝날 때는 빈 제목으로 지웁니다(설계 6절). `/quit` 뒤 남은 셸에서 `./workflow`를 다시 실행하자 Git을 다시 묻지 않고 새 창을 열었고, 그 Codex도 정상으로 시작했습니다. 파일은 바뀌지 않았습니다.
  - **④ 담당 3명(폴더 이름 `할일 세팀`, A Claude Code `opus`·B Codex·C Claude Code `sonnet`), 빈 설명:** 메뉴에 `menu.txt` 세 줄이 그대로 나왔고 2번으로 B(Codex)를 골랐습니다. Git 저장소가 된 폴더라 Codex가 자기 신뢰 화면(`Trust and continue`가 기본)을 띄웠고 Enter로 넘어갔습니다. Codex가 질문했고, 시험의 답이 "더 물을 것이 없으면 바로 정리해 주세요"여서 바로 `apply_patch`로 `PROJECT_CONTEXT.md`를 쓰고 표식을 지웠습니다. 그래서 한 항목씩 묻기와 요약 확인은 이 실행에서 보지 못했습니다. `/quit` 뒤 "프로젝트 설명: 정리되었습니다."와 함께 창 3개가 열렸습니다. A·C는 신뢰 화면을 넘긴 뒤 Read로만 읽었고 모델은 `claude-opus-5-5`·`claude-sonnet-5-5`였습니다. B는 읽기 명령만 썼습니다. 세 창이 열린 채로 `./workflow`를 다시 실행하자 질문 없이 창 3개가 새로 열렸고 모두 정상으로 시작했습니다(설계 10절 12번). 바뀐 파일은 `PROJECT_CONTEXT.md`뿐이었습니다.
  - **⑤ 정리 세션의 Ctrl+C와 Codex 창의 Ctrl+C(담당 2명, 빈 설명):** 정리 담당 A(Claude Code)가 질문하는 중 Ctrl+C를 빠르게 두 번 누르자 Claude Code가 끝났습니다. 실행기는 살아남아 `그대로 작업 창을 열까요? [y/N]`를 물었고, Enter(아니요)는 종료 코드 1이며 창과 `.command`는 만들지 않았습니다. 다시 실행해 B(Codex)를 고르자, 대기 중 Ctrl+C 한 번에 Codex가 끝났습니다(Claude Code처럼 두 번 묻지 않음). 같은 질문에 y를 답하자 창 2개가 열렸고, 두 담당 모두 설명이 비어 있으니 `./workflow`를 다시 실행하라고 안내했습니다. Codex 창에서 응답 중 Ctrl+C를 누르면 이 버전은 `1. Cancel task / 2. Run in background / 3. Exit` 메뉴를 띄웁니다. Enter(1번)로 응답만 멈추고 Codex는 남았습니다. 파일은 바뀌지 않았습니다.
  - **⑥ Windows Codex 사본 읽기(이 Mac에서 실제 Codex):** 한국어 역할 문서가 긴 Windows ZIP 두 개를 풀었습니다. `B.json`은 `launch.ps1`과 같은 결과를 내는 JS 대조 함수로 만들었습니다(CI가 `launch.ps1` 출력과 같은지 확인하는 `expectedSnapshot`). 그다음 Windows 창의 첫 지시 그대로 Codex를 시작했습니다. (a) 줄마다 번호가 있는 문서(33.5 KB, `B.json` 74 KB·297줄): `sed -n`으로 줄 범위를 나눠 읽다가 한 번은 Codex가 출력을 잘랐습니다("truncated output (original token count: 12025)". 안쪽 명령은 한도 18000으로 10,379토큰을 다 냈지만, 바깥 `exec` 도구가 기본 한도 1만 토큰으로 12,025토큰 중 2,025토큰을 가운데에서 잘랐음. 다음 호출에서 Codex는 바깥 한도를 15000으로 지정함). Codex는 빠진 줄 범위(210~231행)를 다시 읽었고, 요약에서 문서 끝의 표식 번호(183번)를 맞혔습니다. 다만 줄 번호가 있어 잘린 곳을 찾기 쉬운 문서였습니다. (b) 번호 없는 실제와 비슷한 문서(34 KB, `B.json` 496줄, 30·55·80% 위치와 끝에 확인용 문장): 전체 `cat`이 잘리자 `wc -l`로 줄 수를 보고 약 100줄씩 나눠 끝까지 다시 읽었습니다(이 Codex에서 켜져 있던 다중 에이전트 모드로 하위 에이전트 `startup_read_check`도 일부를 읽음). 요약에 세 문장과 끝의 확인 단어가 모두 들어 있었습니다. 두 경우 모두 도우미 파일·사본은 만들지 않았고 파일은 바뀌지 않았습니다. 시작 비용은 컸습니다((a)는 입력 약 17만 토큰, 그중 12만은 캐시). macOS의 zsh에서 돌린 것이라 Windows PowerShell 5.1에서 같은지는 아닙니다.
  - **⑦ 에이전트 세션 안에서 실행해 Terminal이 새로 뜨는 경우(가짜 CLI):** Terminal이 꺼진 상태에서 에이전트 세션 표식 28개가 있는 셸(이 확인을 한 에이전트 세션)에서 `./workflow`를 실행했습니다. 새로 뜬 Terminal의 셸 4개(창 2개와, 앞서 강제 종료한 Terminal이 복원한 것으로 보이는 빈 창 2개)와 두 창의 CLI 환경에 표식은 0개였습니다. Claude Code 창에만 실행기가 일부러 넣는 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`이 있었습니다. 1차에서 발견한 문제(Terminal이 처음 뜰 때 표식을 물려받음)가 실제 Terminal에서 막힌 것을 확인했습니다.
  - **⑧ 담당 1명의 나머지 조합:** Codex·빈 설명에서는 Codex가 시작하자마자 설명이 비었다고 알리고 목적 → 핵심 기능 → 기술 스택 → 제약 순으로 한 항목씩 물었습니다. 요약을 보여 주고 확인받은 뒤 `apply_patch`로 `PROJECT_CONTEXT.md`를 쓰고 표식을 지웠습니다(설계 10절 7번, Codex). 바뀐 파일은 그것뿐이었습니다. Claude Code·채운 설명은 웹에서 별칭 대신 전체 ID `claude-sonnet-5-5`를 넣었고, 그 모델로 시작해 Read로만 읽고 기다렸습니다. 파일은 바뀌지 않았습니다.
  - **발견(ChatGPT 앱에 든 Codex에서만 생기는 일일 수 있음):** ChatGPT 앱에 든 Codex 0.163.0-alpha는 공용 백그라운드 서버(`codex app-server --managed-daemon`)에 붙어 실행됩니다. 명령은 그 서버 아래에서 실행되는 것으로 보이고(Codex 명령 안에서 `env`로 확인하지는 않음), `/quit`·Ctrl+C로 끝내도 "Any running work continues"라며 작업이 서버에 남을 수 있습니다. 이 Mac의 서버는 1차 확인 때(07:33) 표식이 남아 있던 Terminal에서 처음 떠서 표식 약 30개(`GIT_EDITOR` 포함)를 지금도 갖고 있습니다. 그래서 그 뒤 Codex 명령에는 창의 환경 정리가 닿지 않았을 수 있습니다. `-c` 설정을 하나라도 주면 Codex는 "command-line configuration overrides … requires embedded mode" 경고를 띄우고 서버 없이 실행합니다(설계 6절의 `tui.terminal_title` 결정과 관련).
  - **참고:** 앱 안의 Claude Code를 앱 밖에서 실행하자 Claude Code 자동 업데이트가 `~/.local/share/claude/versions/2.1.302`(1차 확인 때)와 `~/.local/bin/claude` 링크(이번)를 만들었습니다. 실행기는 PATH에 없을 때 `~/.local/bin/claude`도 찾으므로 이 Mac에서는 다음부터 그 설치본이 쓰일 수 있습니다. 시험한 폴더들은 두 CLI의 신뢰 목록(`~/.claude.json`, `~/.codex/config.toml`)에 남았습니다. 확인 뒤 사용자 요청으로 정리했습니다. 표식을 가진 Codex 공용 서버를 종료했고(다음 Codex 실행 때 새로 뜸), `~/.local`의 Claude Code 설치본(`bin/claude`, `share/claude`, `state/claude`)과 두 CLI의 시험 폴더 신뢰 기록(Claude Code 6개, Codex 3개)을 지웠습니다. 두 설정 파일은 지우기 전에 백업했고, 다른 항목은 바뀌지 않았습니다. Codex의 첫 진행 문장은 네 번 영어였습니다(①의 B, ⑤의 정리 세션과 B 창, ⑧의 A. 문서를 읽기 전이며 질문·요약은 한국어). Claude Code는 입력란에 답 예시를 흐리게 미리 채웁니다(예: 폴더 이름을 보고 지은 설명). 시작할 때 "읽기만 한다"는 규칙은 첫 지시와 START 문서로만 지켜집니다. 실행기는 CLI의 권한 모드를 바꾸지 않으므로, auto 모드인 이 Mac에서는 파일 쓰기를 따로 묻지 않았습니다(②).
  - 남은 것(macOS): 공식·npm 설치본 자체(이번은 npm 방식 래퍼), 실제 Terminal.app 창에서 담당 1·3명과 Ctrl+C(이번은 드라이버 창), Claude Code 기본 권한 모드에서의 파일 쓰기 승인, 담당 2~3명 정리 세션에서 한 항목씩 묻기·요약 확인을 끝까지 따른 경우(④는 바로 정리를 요청했고, 담당 1명 창에서는 Codex가 한 항목씩 물음(⑧). Claude Code(②)는 여섯 항목을 한 번에 물은 뒤 요약을 확인받음), node가 nvm으로만 있는 경우, 웹에서 Codex 모델을 직접 고른 경우, 로그인 전이라 CLI가 시작하지 못하는 경우와 로그인 화면 뒤 첫 지시 전달(두 번 모두 이미 로그인된 상태), 실제 Terminal에서 `/exit`·`/quit` 뒤 남은 셸과 그 셸에서 `exit`했을 때 창이 끝나는지, Archive Utility로 더블클릭해 푼 경우, Downloads·Documents 아래 폴더의 권한 창, Codex 창 제목과 공용 서버(사용자 결정). Windows는 전부 남았습니다(설계 10절).
- **Windows CI 시점:** 원격에는 main만 둔다는 규칙과 "병합 뒤 push" 지시에 따라 `windows` job의 첫 결과는 main push(=배포)와 함께 받습니다(설계 9절의 (c)). 실패하면 바로 고치거나 되돌리는 커밋을 push합니다. 실제 Windows PC와 실제 CLI 확인은 아직 없습니다(설계 10절).
- **main 병합 뒤 CI 첫 실행(2026-10-17, GitHub Actions):** 첫 push(`9f046da`)에서 `test`(ubuntu) 1건과 `windows` 1건이 실패했습니다. `test`의 실패는 시험 도구 문제였습니다. Linux의 `script -c`는 명령을 `$SHELL`로 실행하는데, 창 셸 확인용 가짜 셸이 먼저 불렸습니다. Cloudflare 빌드도 같은 `npm test`에서 멈춰 배포되지 않았고, 이전 버전이 유지됐습니다. `windows` job(Windows PowerShell 5.1·cmd·실제 `Start-Process` 창)에서는 1단계 시험 70개가 통과했습니다. 실제 창 열기·정확한 인자·깨끗한 환경, UNC 안내, Restricted 정책과 내려받은 파일(Zone.Identifier) 표시, `./workflow`가 `workflow.cmd`로 해석되는 것이 모두 Windows에서 통과했습니다. 실패한 1건은 `set [2]` 폴더에서 PowerShell이 `./workflow`를 패턴으로 풀어 옆 `set 2` 폴더의 실행기를 실행한 경우입니다. `workflow.cmd`가 호출한 쪽 현재 폴더의 `[ ]`도 확인하게 고쳤습니다(`a95095e`). 두 번째 push(`7d4d508`)에서 `test`·`e2e`가 통과해 새 1단계가 배포됐습니다(`/stage1-app.mjs` 200). `windows`는 같은 경우가 남았는데, PowerShell이 시작할 때부터 옆 폴더에 들어가 있었던 것으로 보여 시험을 두 경우로 나눴습니다(설계 7절). 세 번째 push(`3c1520a`)에서 `test`(540개 중 524 통과·16 skip·실패 0, ubuntu에는 pwsh가 있어 pwsh 시험도 돎), `e2e`, `windows`(1단계 시험 118개 중 71 통과·47 skip·실패 0. skip은 POSIX·pwsh-on-POSIX 시험)가 모두 통과했습니다. Windows 진단: PowerShell이 `[ ]` 폴더에 정확히 있으면(`Set-Location -LiteralPath`) `./workflow`는 4가지 폴더 모두 종료 코드 1로 멈췄습니다. 그런 폴더를 작업 폴더로 받아 시작한 5.1은 `C:\`·System32 또는 옆 `set 2` 폴더에서 시작했습니다. 배포 확인: 공개 파일 36개(`_headers`·`.nojekyll` 제외)가 main 빌드와 바이트 일치, `/stage2-builder.html` 404, 보안 헤더 7종.

## 2026-10-15 — 1차 MVP 정리와 새 배포

1차 MVP 범위는 **웹 생성기(설정 → ZIP 다운로드)와 ZIP 안의 실행 명령** `node workflow.mjs start`입니다. 템플릿(프리셋) 확정과 그에 맞춘 자동 인계, 작업 현황(대시보드)·웹 기록은 2단계, 웹에서 프롬프트 입력(원격 제어)은 3단계로 나눴습니다(자동 인계는 아래 ③에서 2단계로 옮김). 1단계 start는 ④에서 담당별 새 창에 공식 CLI를 여는 단순 경로로 바꿨고, ⑤에서 1단계 ZIP의 사용자 대상 문구를 정리했습니다. ⑥에서 수동으로 하던 화면 확인을 브라우저 E2E 시험과 GitHub Actions job으로 옮겼습니다. ⑦에서 정적 사이트에 보안 헤더를 붙이고 접근성 검사와 작은 사용성 수정을 더했습니다. 단계별 남은 일은 [후행 작업](FOLLOW_UP.md)에 있습니다.

**반영·배포 현황(2026-10-15 마감 시점).** 아래 ②~⑦ 절의 "로컬 커밋까지"는 작업 당시 브랜치 상태이며, 각 단계는 반박형 검토 통과 뒤 로컬 main에 병합 커밋으로 합쳐 `origin/main`에 push했습니다. main push마다 GitHub CI와 Cloudflare Workers Builds 자동 배포가 돌았습니다.

| 단계 | main 병합 커밋 | GitHub CI | 배포 확인(배포 주소 직접 조회) |
| --- | --- | --- | --- |
| ① 구조 정리 | `e4bd504` | 통과 | 사용자 확인 |
| ② 1차 MVP 화면 정리 | `b411759` | 통과(액션 v7, Node 20 경고 없음) | 사용자 확인 |
| ③ 자동 인계 2단계 이동 | `c0404cb` | 통과 | 공개 파일이 main과 바이트 일치 |
| ④ start 단순화 | `128388a` | 통과 | 공개 파일이 main과 바이트 일치 |
| ⑤ 1단계 ZIP 문구 | `9263861` | 통과 | 공개 파일이 main과 바이트 일치 |
| ⑥ 브라우저 E2E·CI | `b6ebee5` | `test`·`e2e` job 모두 통과(GitHub Actions 첫 실제 실행) | 해당 없음(시험만 추가) |
| ⑦ 보안 헤더·접근성 | `db6c66c` | 통과 | 응답 헤더 7종 적용, `/_headers` 404. 배포 주소를 실제 Chromium으로 열어 데스크톱·390px에서 콘솔 오류·CSP 위반 0, 작업 현황 메뉴 숨김, 가로 넘침 없음, ZIP 다운로드 성공(자동 인계 OFF·`reporting` 없음), 받은 ZIP의 `start --dry-run`이 `simple` |

배포 주소 조회는 이 환경의 네트워크 허용 목록에 배포 주소가 추가된 뒤(③ 이후)부터 가능했습니다. 실제 PC에서의 ZIP → `start` 실행은 아직 하지 않았습니다([후행 작업](FOLLOW_UP.md#실제-pc에서-zip--start-검증--미완료)).

**① 구조 정리** (main `e4bd504`): 예전 Sites·Next 테스트 배포 경로와 미사용 의존성을 삭제하고, `mvp/` 아래 코드를 저장소 최상위 `web/`·`server/`·`scripts/`·`tests/`·`docs/`로 옮겼습니다. Workers 정적 자산 배포 설정 `wrangler.jsonc`, 의존성 0의 `package-lock.json`, `.node-version`(`22`)을 추가하고 Wrangler는 `npx wrangler@4`로 고정했습니다.

**② 1차 MVP 화면 정리** (브랜치 `feature/mvp1-cleanup`, 로컬 커밋까지):

- 생성기 상단의 화면 선택 메뉴(작업 현황 · 점검 예정)와 세부의 “웹 기록 연결” 옵션을 숨겼습니다. 웹 기록 로그인·CLI 연결 키 진입점도 보이지 않습니다. 코드는 지우지 않았고 `web/features.mjs`의 `WEB_RECORDS_AVAILABLE`(`false`) 한 곳에서 켜고 끕니다.
- `#records`로 직접 들어오면 생성기를 그대로 보여 주고 주소에서 `#records`를 지웁니다. 기록 서버 요청은 하지 않습니다.
- 브라우저에 예전 웹 기록 선택이나 기록 ON 구성이 저장되어 있거나 기록 ON JSON 백업을 불러와도 ZIP·미리보기·구성 백업에는 기록 설정을 넣지 않습니다. 저장된 구성 자체는 다시 쓰지 않으므로 작업 방식·지침·CLI·모델과 2단계용 기록 정보가 그대로 남습니다. 예외로, 이 화면에서 만든 구성 백업(기록 정보 없음)을 다시 불러오면 브라우저에 저장된 2단계 기록 정보는 지워집니다. 그 정보는 삭제하기로 한 예전 배포 주소를 가리키므로 2단계 새 서버에서는 다시 연결해야 합니다.
- ZIP 안 문서는 바꾸지 않았습니다. `README-workflow.md`의 “웹 작업 기록” 절은 기록 OFF일 때 “웹 기록은 선택하지 않았습니다 … 로컬 CLI에서 사용할 수 있습니다”로 출력되는 선택 기능 설명입니다.
- CI의 `actions/checkout`·`actions/setup-node`를 node24 런타임인 v7로 올렸습니다(Node 20 지원 종료 경고 대응). GitHub Actions에서의 실제 실행은 push 전이라 확인하지 않았습니다.
- README·배포 가이드·후행 작업을 1·2·3단계 기준으로 다시 정리했습니다.

**새 배포 첫 성공:** Cloudflare Workers Builds(GitHub 연동)가 main push 시 `npm test && npm run build` → `npx wrangler@4 deploy`로 Worker `ai-workflow-studio`에 정적 자산만 배포합니다. 주소는 <https://ai-workflow-studio.hs827.workers.dev/>입니다. 첫 배포 성공과 주소는 **사용자가 브라우저로 확인**했습니다. 이 작업 환경은 프록시 때문에 배포 주소에 접속할 수 없어 직접 확인하지 않았습니다. 첫 배포는 ② 이전의 main이므로 ②의 화면 정리는 main에 병합·push된 뒤에 반영됩니다.

**② 시험 수치** (② 브랜치, Linux 컨테이너, Node 22.22.0). 근거 구분: 자동 시험과 로컬 브라우저 확인이며, **실제 모델 실행과 배포 주소 접속은 하지 않았습니다.**

- 자동 시험: `npm test` **379개 중 376 통과·3 skip(Windows 전용)·실패 0**. 새 시험 `tests/mvp1-scope.test.mjs` 5개 중 4개가 수정 전 코드에서 실패함을 확인했습니다(나머지 1개는 일반 구성의 회귀 확인용).
- `npm ci` 종료 코드 0, `npm run build` 공개 자산 27개(`web/features.mjs` 추가로 26 → 27), `npx wrangler@4 deploy --dry-run` 종료 코드 0. 깨끗한 복제본을 임시 일반 사용자와 최소 환경변수로 실행해도 같은 시험 수치와 빌드 결과였습니다.
- 로컬 브라우저(Chromium headless, `dist/`를 로컬 정적 서버로 제공): 데스크톱 1440px·모바일 390px에서 메뉴·옵션·로그인 숨김, `#records` 직접 진입 시 생성기 유지와 주소 정리, 기록 ON 구성과 선택을 `localStorage`에 넣은 뒤 받은 ZIP에 기록 설정 없음, 화면에서 입력한 일반 구성 ZIP 다운로드, 가로 넘침 없음, 콘솔 오류 0, `/api` 요청 0.
- 기록 OFF ZIP 대조: 기본 구성·기록 ON 저장 구성·화면 입력 구성 2개에서 main(`e4bd504`)과 이 브랜치의 생성 결과가 파일별 SHA-256과 ZIP 전체 SHA-256까지 같고, 브라우저에서 받은 ZIP 3개도 main 생성 결과와 같습니다.
- 2단계 서버: `npm run serve:records`(시험용 암호·임시 DB)로 `/` 200, 비로그인 `/api/projects` 401. 스위치가 꺼져 있어 이 서버의 화면에도 작업 현황 메뉴는 숨겨집니다.

**③ 자동 인계를 2단계로 이동** (브랜치 `feature/mvp1-handoff-stage2`, main `b411759`에서 시작, 로컬 커밋까지): 사용자가 프리셋 내용은 일단 보류하고, 템플릿에 따라 흐름·반복·질문 지점·담당별 권한이 달라지는 자동 인계는 템플릿 확정 후 2단계에서 다루기로 했습니다.

- `web/features.mjs`에 `AUTO_HANDOFF_AVAILABLE`(`false`)를 추가했습니다. 세부 실행 설정의 자동 인계 영역(체크박스·단계 편집기·요약)과 WORKFLOW.md 입력의 자동 인계 안내를 숨기고, 사용법 대화상자·v1 변환 안내 문구를 1단계 기준으로 고쳤습니다. 처음 대화할 담당과 담당별 모델·파일 수정 권한은 그대로 보입니다.
- ZIP·미리보기는 모든 작업 방식의 자동 인계를 기본 꺼짐 값으로 만듭니다. 브라우저 저장 구성이나 불러온 JSON에서 켜져 있어도 같고, 숨긴 단계 설정의 오류가 다운로드를 막지 않습니다.
- 브라우저 저장 구성은 다시 쓰지 않고, 구성 백업에는 원래 자동 인계 설정(단계 그래프 포함)을 남깁니다. 작성한 작업 내용이며 민감 정보가 아니기 때문이며, ②에서 구성 백업에도 넣지 않기로 한 웹 기록 설정(기록 서버 연결 정보)과 처리가 다릅니다.
- 편집기 코드와 ZIP의 `run`/`resume` 실행기·native 연결·자동 종료 코드와 시험은 보관합니다. ZIP 실행기와 문서는 바꾸지 않았습니다.
- `start` 조사(코드 변경 없음): 자동 인계 OFF에서도 start는 native 연결 경로(Claude 버전 고정·hook·세션 inbox, Codex app-server·원격 resume, 자동 종료용 터미널 host)를 그대로 씁니다. 특히 Claude가 포함된 구성은 Claude Code 2.1.296·2.1.299가 아니면 창을 열기 전에 거부됩니다(이 컨테이너의 2.1.300으로 생성 ZIP의 `prepareClaudeLaunch`가 `CLAUDE_VERSION_UNSUPPORTED`를 내는 것을 확인). 상세와 결정할 일은 [후행 작업](FOLLOW_UP.md)의 1단계 절에 있습니다.

**③ 시험 수치** (Linux 컨테이너, Node 22.22.0). 근거 구분: 자동 시험, 로컬 브라우저 확인, 생성 ZIP의 dry-run이며 **실제 모델 실행·실제 CLI 창 열기·배포 주소 접속은 하지 않았습니다.**

- 자동 시험: `npm ci` 종료 코드 0, `npm test` **384개 중 381 통과·3 skip(Windows 전용)·실패 0**(② 대비 시험 5개 추가). `tests/mvp1-scope.test.mjs`에 추가한 5개 중 4개가 수정 전 코드에서 실패함을 확인했습니다(나머지 1개는 모델·권한 설정 표시의 회귀 확인용). `tests/package.test.mjs`의 기존 시험 1개는 ZIP 기대값을 자동 인계 OFF로 바꿔 수정 전 코드에서 실패합니다. 기존 인계 런타임 시험(handoff-*, provider-pairs, native-*, window-pairs, terminal-lifecycle 등)은 그대로 통과합니다.
- `npm run build` 공개 자산 27개(변화 없음), `npx wrangler@4 deploy --dry-run` 종료 코드 0. 깨끗한 복제본을 임시 일반 사용자와 최소 환경변수(`env -i`, PATH만)로 실행해도 같은 시험 수치와 빌드 결과였습니다.
- 로컬 브라우저(Chromium headless, `dist/`를 로컬 정적 서버로 제공, 데스크톱 1440px·모바일 390px): 자동 인계 영역·요약 숨김, 처음 대화할 담당·CLI·모델·파일 수정 권한 표시, 사용법에 자동 인계 문구 없음. 자동 인계 ON(웹 기록 포함) 구성을 `localStorage`에 넣고 받은 ZIP은 모든 작업 방식이 자동 인계 OFF이고 생성 결과와 SHA-256이 같으며, 저장 구성은 그대로이고 구성 백업에는 원래 단계 그래프가 남고 웹 기록은 없었습니다. 자동 인계 ON JSON을 불러온 뒤의 미리보기·ZIP도 OFF, 백업은 원래 설정 유지. 가로 넘침 없음, 콘솔 오류 0, `/api` 요청 0(브라우저·서버 로그 모두).
- ZIP 대조(main `b411759`과 이 브랜치의 생성 결과, 파일별 SHA-256): 자동 인계가 꺼진 구성 3종(빈 작성 화면 구성, 사용자 구성, 사용자 구성+예전 웹 기록)은 ZIP 전체까지 main과 같습니다. 자동 인계가 켜진 구성 2종(기본 예시 구성, 사용자 구성+웹 기록)은 main에서 같은 구성의 자동 인계를 기본 꺼짐으로 바꾼 생성 결과와 ZIP 전체가 같고, main 원래 결과와는 `project.json`과 작업 방식별 `WORKFLOW.md`·`START-A/B.md` 7개 파일만 다릅니다(`enabled`만 끈 결과와 비교하면 `project.json`·`WORKFLOW.md` 3개). 예전에 단계를 만든 뒤 끈 구성은 숨은 단계 목록이 빠져 `project.json`·`WORKFLOW.md` 3개가 main과 다릅니다.
- 생성 ZIP(자동 인계 OFF 구성과 ON이던 구성)을 풀어 `node workflow.mjs start --dry-run` 종료 코드 0, A/B 각각 첫 프롬프트 1개(`context` 명령 안내)의 계획을 확인했고 `context --agent A|B`도 종료 코드 0입니다. START-A/B.md·README-workflow.md에 `run --request-file`·`--detach` 지시는 없습니다. `doctor`는 이 Linux 컨테이너에서 종료 코드 1(OS·터미널 미지원, Codex 없음, Claude Code 2.1.300 버전 FAIL)이며 설정·문서는 PASS, 자동 인계는 `HANDOFF_DISABLED` 안내였습니다.

**④ 1단계 `start` 단순화(A안)** (브랜치 `feature/mvp1-simple-start`, main `c0404cb`에서 시작, 로컬 커밋까지): ③ 조사의 결정 사항으로 사용자가 A안을 승인했습니다. 작업 방식의 자동 인계가 꺼져 있으면(1단계 ZIP은 항상) `start`가 담당마다 새 창(Windows Terminal 새 창 / macOS Terminal)을 열고 공식 CLI(`claude`·`codex`)를 `[--model ID] <첫 프롬프트>`로 대화형 실행합니다. 첫 프롬프트는 이전과 같은 `context` 명령 지시입니다. Claude 허용 버전(2.1.296·2.1.299) 확인·hook·`--session-id`, Codex app-server·원격 resume, 자동 종료용 터미널 host, 시작 잠금, 세션 기록은 쓰지 않습니다. 자동 인계가 켜진 방식(2단계)은 기존 native 경로를 그대로 씁니다. doctor는 단순 모드에서 CLI 버전을 참고 정보로만 표시하고, 화면은 자동 작업 전용인 파일 수정 권한 설정을 숨기며, ZIP 안내 문서는 1단계 흐름으로 정리했습니다. 설계·남은 위험·실제 PC 체크리스트는 [후행 작업](FOLLOW_UP.md)의 1단계 절에 있습니다.

**④ 시험 수치** (Linux 컨테이너, Node 22.22.0). 근거 구분: 자동 시험, 생성 ZIP의 dry-run·실행 도우미 실행, 로컬 브라우저 확인입니다. **실제 모델 실행, 실제 Windows·macOS 창 열기, 배포 주소 접속은 하지 않았습니다.** 컨테이너에 설치된 Claude Code 2.1.300에는 `--version`·`auth status`만 실행했습니다.

- 자동 시험: `npm ci` 종료 코드 0, `npm test` **406개 중 402 통과·4 skip·실패 0**(③ 대비 22개 추가: 새 `tests/simple-start.test.mjs` 14개, `doctor` 4개, `mvp1-scope` 2개, `package` 2개). skip 4개는 Windows 전용입니다(기존 3개 + PowerShell `-EncodedCommand` → 도우미 → CLI 인자 확인 1개). 새 시험 중 Linux에서 실행되는 21개는 main(`c0404cb`) 코드에서 모두 실패했습니다(기능 없음 포함). 도우미의 Ctrl+C 무시나 CLI 세션 환경변수 제거를 지우면 해당 시험이 실패하는 것도 확인했습니다. 기존 시험 1개(모델·권한 설정 표시)는 파일 수정 권한 기대를 빼고 “모델 설정 표시”로 바꿨습니다.
- `npm run build` 공개 자산 28개(`web/simple-start-template.mjs` 추가로 27 → 28), `npx wrangler@4 deploy --dry-run` 종료 코드 0. 깨끗한 복제본을 임시 일반 사용자와 최소 환경(`env -i`, HOME·PATH만)으로 실행해도 `npm ci` 0, 같은 시험 수치, 빌드 28개였습니다(사용자는 확인 후 삭제).
- 생성 ZIP 실행(브라우저에서 받은 ZIP, 28개 파일, 패키지 코드 결과와 28/28 동일, SHA-256 `f21174754275d703b33a0e504e190f32bc1ad1a591be5b8b90a96e280a1cd52b`)을 공백·한글·작은따옴표가 든 경로에 풀어 확인했습니다.
  - `start --dry-run --model-a sonnet-x --model-b default --no-model-prompt`: 종료 코드 0, `startMode: "simple"`, A는 `--model sonnet-x` + 첫 프롬프트, B는 첫 프롬프트만, `--session-id`·`--settings`·`--remote`·`resume` 없음, `bindingChecks` 없음.
  - Linux에서 `start`(비 dry-run): 종료 코드 1, 지원 OS 안내. dry-run·start·doctor 전후 28개 파일의 SHA-256·수정 시각이 같고 `.workflow/runtime`·`start.lock`이 생기지 않았습니다.
  - `doctor --json`(실제 Claude Code 2.1.300): `startMode: "simple"`, `claude.version` INFO 2.1.300, `claude.auth` PASS, 버전 FAIL 없음. Codex 미설치로 `codex.command` FAIL, Linux라 OS·터미널 FAIL → 종료 코드 1(그대로 보고).
  - 실행 도우미 `node .workflow/lib/simple-start.mjs window <base64>`에 실제 Claude Code와 `--version` 인자를 넣어 `2.1.300 (Claude Code)`, 종료 코드 0을 확인했습니다(모델 호출 없음).
- 자동 인계가 켜진 구성 4종 × dry-run 2종(기본, `--workflow design-build` + 모델 옵션): main과 출력이 같고 `startMode: "native"`만 더해졌습니다. 2단계 ZIP의 native·handoff·reporter 계열 모듈 9개는 main과 바이트가 같고, 그 템플릿과 시험 파일의 diff는 0줄입니다.
- ZIP 대조(main과 이 브랜치의 1단계 ZIP, 구성 4종: 기본·사용자·B 단독·Codex 쌍): 파일 27 → 28개. 18개는 같고 9개(`README-workflow.md`, `workflow.mjs`, `.workflow/lib/doctor.mjs`, 작업 방식별 `WORKFLOW.md`·`START-A.md`·`START-B.md`)가 바뀌었으며 `.workflow/lib/simple-start.mjs`가 추가됐습니다. 삭제된 파일은 없습니다.
- 로컬 브라우저(Chromium headless, `dist/`를 로컬 정적 서버로 제공, 데스크톱 1440px·모바일 390px): 담당별 파일 수정 권한 선택 0개, 접힘 제목 “모델 설정”, 기본 모델·CLI·맡을 일·처음 대화할 담당 표시, 자동 인계 영역 숨김, 사용법에 새 창 흐름 표시. 저장 구성의 editMode `project`는 브라우저 저장값과 ZIP에 그대로 남았습니다. 가로 넘침 없음, 앱 콘솔 오류 0(데스크톱 첫 로드의 Chromium 자동 `/favicon.ico` 요청 404 1건은 시험 서버에 파일이 없어서이며 main도 favicon을 두지 않음), `/api` 요청 0(브라우저·서버 로그 모두).

**④ 검토 반영** (같은 브랜치의 새 커밋, 반박형 검토 FAIL 1건·권장 4건). 근거 구분: 자동 시험과 이 Linux 컨테이너에서 PowerShell 7.4.6(`pwsh`, 검토 담당이 받은 바이너리)으로 실행한 `-EncodedCommand` 사슬입니다. Windows PowerShell 5.1과 실제 Windows Terminal 창은 아직 실행하지 않았습니다.

- **B1(차단):** 창 스크립트가 Node 실행 파일 경로를 PowerShell 작은따옴표로 인용해 넣었는데, PowerShell은 ‘ ’ ‚ ‛도 작은따옴표로 읽습니다. 수정 전 코드에서 Node 경로 `…/O’Brien/node`는 구문 오류(종료 1)였고, `/usr/bin/true’;Set-Content -LiteralPath injected.txt -Value pwned;& ’…/node` 형태의 경로는 프로젝트 폴더에 `injected.txt`(내용 `pwned`)를 만들었습니다(재현함). 이제 Node 경로도 base64 데이터로 넘겨 `& $n`으로 실행하므로 PowerShell 스크립트는 고정 문구와 base64 두 개뿐입니다. 같은 사례에서 `O’Brien` 경로는 정상 실행(가짜 CLI 인자·작업 폴더 일치)되고 주입 형태의 경로는 하나의 (없는) 실행 파일 이름으로만 취급되어 파일이 생기지 않습니다. 검토 담당의 하네스로 ‘’“”·`$`·백틱·`;&|` 등이 든 프로젝트 경로에서 Windows 사슬(pwsh)과 macOS `.command`(bash·dash), do script 문장 모두 통과했습니다.
- **R1:** 단순 시작에 자체 CLI 찾기를 두었습니다(native 모듈은 그대로). Claude는 PATH의 `claude(.exe)` → `claude.cmd` 옆 `node_modules/@anthropic-ai/claude-code/bin/claude.exe` → 이전 패키지의 `cli.js` → 공식 설치 도구 `~/.local/bin` 순입니다. Codex는 기존 찾기(`codex.cmd` → 패키지 실행 파일 또는 `bin/codex.js`)를 그대로 쓰는 것을 코드로 확인했습니다. `.cmd`만 있으면 “PATH에서 `claude.cmd`만 찾았고 실제 실행 파일을 찾지 못했다”고 안내합니다. doctor 단순 모드도 같은 찾기를 씁니다. Windows 배치는 Linux에서 파일 배치로 모사해 시험했습니다.
- **R2:** doctor는 WARNING이 남으면 요약을 “preparation checks passed with N warning(s) / 준비 확인 통과, 경고 N개”로 바꾸고, 범례를 “0 실패 항목 없음(경고 가능), 1 실패 항목 있음”으로 고쳤습니다. ZIP 안내 문장도 같게 맞췄습니다. 결정 5(확인 불가 = WARNING)는 유지합니다.
- **R3:** 안전 설명을 실제에 맞췄습니다. Windows는 이제 스크립트 원문에 경로가 없고, macOS는 `.command` 파일에 프로젝트·Node 경로가 POSIX 셸 인용으로 들어가며 AppleScript에는 인용한 `.command` 경로만 들어갑니다. 앞선 ④ 첫 커밋 메시지의 “PowerShell·AppleScript 원문에 경로·프롬프트 없음”은 당시 Node 경로와 macOS 경로에 대해 정확하지 않았습니다(커밋은 다시 쓰지 않음).
- **R4:** 자동 인계가 꺼진 WORKFLOW.md에서 `$finish`/`$pause` 설명과 숨긴 편집기를 가리키는 “웹에서 둘을 함께 확인하세요” 문장을 뺐습니다(자동 인계를 켠 문서는 그대로).
- 수치: `npm test` **411개 중 406 통과·5 skip·실패 0**(검토 전 406개 대비 5개 추가). skip은 Windows 전용 4개와, PATH에 `pwsh`가 없을 때의 PowerShell 사슬 시험 1개입니다. `pwsh`를 PATH에 넣으면 407 통과·4 skip입니다. 새로 추가하거나 기대값을 바꾼 시험 10개(simple-start 5, doctor 4, package 1)는 수정 전 코드에서 모두 실패했습니다(PowerShell 사슬 시험 포함). `npm run build` 28개, `wrangler@4 deploy --dry-run` 종료 코드 0. 1단계 ZIP의 main 대비 변경 파일 목록은 위와 같습니다(18개 동일·9개 변경·`simple-start.mjs` 추가). 자동 인계가 켜진 구성의 dry-run은 main과 같고 `startMode`만 더해졌습니다. 공백·한글·‘’·`$`·`;&`가 든 경로에서 생성 ZIP의 `doctor`(실제 Claude Code 2.1.300: 버전 INFO·인증 PASS)와 `start --dry-run` 뒤 28개 파일은 바뀌지 않았습니다.

**⑤ 1단계 ZIP 사용자 문구 정리** (브랜치 `feature/mvp1-zip-docs`, main `128388a`에서 시작, 로컬 커밋까지): 대표 1단계 구성 3종(A/B 둘, 한 명만, 기본 담당 B)의 ZIP에서 모든 문서와 `workflow.mjs` 도움말·명령 출력·오류를 모아 분류하고, 2단계 기능을 현재 기능처럼 안내하거나 숨긴 화면(단계 편집기·웹 기록 선택·작업 현황)을 가리키는 문구를 고쳤습니다. 1단계 ZIP의 `run`·`resume`·`status`·`sync`·`connect`는 파일을 만들지 않고 영어·한국어 두 줄 안내만 출력하며 종료 코드는 이전 의미(`status`·`sync` 단독 0, 나머지 1)를 지킵니다. 도움말은 1단계 명령만 보이고, doctor·README-workflow.md·WORKFLOW.md·START·A/B.md는 자동 인계·웹 기록을 2단계 예정 기능으로만 적습니다. 자동 인계나 웹 기록이 켜진 2단계 구성의 ZIP은 바꾸지 않았습니다. 바꾼 문구·그대로 둔 문구와 판단은 [후행 작업](FOLLOW_UP.md)의 1단계 절에 있습니다.

**⑤ 시험 수치** (Linux 컨테이너, Node 22.22.0). 근거 구분: 자동 시험, 생성 ZIP의 명령 실행과 파일 대조입니다. **실제 모델 실행, Windows·macOS 창 열기, 배포 주소 접속은 하지 않았습니다.** 컨테이너의 Claude Code 2.1.300에는 doctor가 요청하는 `--version`·`auth status`만 실행됐습니다.

- 자동 시험: `npm ci` 종료 코드 0, `npm test` **418개 중 413 통과·5 skip·실패 0**(④ 411개 대비 새 `tests/mvp1-zip-text.test.mjs` 7개 추가, skip은 ④와 같은 Windows 전용·`pwsh` 없음). 새 시험 7개 중 6개는 main 코드에서 실패했고, 나머지 1개는 2단계 ZIP 불변 시험이라 main에서 통과하는 것이 맞습니다. 1단계 문서 문구를 고정하던 기존 시험 7개(`mvp1-scope` 6, `package` 1)는 기대값을 새 문구로 바꿨고, 문서 수정 전 코드에서 실패함을 확인했습니다.
- `npm run build` 공개 자산 28개(변화 없음), `npx wrangler@4 deploy --dry-run` 종료 코드 0. 깨끗한 복제본을 임시 일반 사용자와 최소 환경(`env -i`, HOME·PATH만)으로 실행해도 `npm ci` 0, 같은 시험 수치, 빌드 28개였습니다(사용자는 확인 후 삭제).
- ZIP 대조(main과 이 브랜치의 생성 결과, 파일별·ZIP 전체 SHA-256): 2단계 구성 6종(자동 인계 ON, ON+HTTPS 기록, OFF+HTTPS 기록, OFF+MCP 기록, ON·OFF 혼합, B 단독 ON)은 모든 파일과 ZIP 전체가 같습니다. 1단계 구성 3종은 파일 수가 같고 추가·삭제가 없으며, `README-workflow.md`·`workflow.mjs`·`.workflow/lib/doctor.mjs`와 작업 방식별 `WORKFLOW.md`·`A.md`·`B.md`·`START-A.md`·`START-B.md`만 바뀌었습니다(작업 방식 2개 구성 28개 중 13개, 1개 구성 22개 중 8개). `COMMON.md`·`PROJECT_CONTEXT.md`·`project.json`·`.gitignore`와 `.workflow/lib/`의 나머지 모듈 10개는 같습니다.
- 1단계 ZIP 3종을 공백·한글·작은따옴표가 든 경로에 풀어 도움말 5종, `start --dry-run`(다른 방식 포함), `start`, `doctor`·`doctor --json`·잘못된 옵션, `context --agent A|B`, `status`·`sync`(실행 ID·옵션 포함), `connect` 3종, `run` 3종(`--dry-run`·`--detach` 포함), `resume` 3종, 알 수 없는 명령을 실행했습니다(구성당 28~29개). 실행 뒤 파일 해시·수정 시각이 모두 같고 새 파일이 없습니다(main은 `run --detach`·`resume --detach`가 `.workflow/runtime/detached/`에 로그 2개를 만듦). 2단계 ZIP 2종에서 안전한 명령 18개(도움말·dry-run·doctor·context·status·sync)의 출력과 종료 코드는 main과 같습니다.

**⑥ 브라우저 E2E와 GitHub CI 연동** (브랜치 `feature/ci-e2e`, main `9263861`에서 시작, 로컬 커밋까지): ②~⑤에서 에이전트가 전역 Playwright로 그때그때 확인하던 화면 동작을 저장소의 자동 시험으로 옮겼습니다. 제품 코드(`web/`·`scripts/`·`server/`)와 루트 시험은 바꾸지 않았습니다. 역할 분담: E2E는 "브라우저에서 받은 ZIP = 패키지 코드 출력"이라는 연결과 구조적 단언(`reporting` 없음, 자동 인계 꺼짐, 입력값 반영, 받은 ZIP의 `start --dry-run`이 simple)을 확인하고, ZIP 문서 문구 자체의 정확성은 루트 단위 시험(`tests/mvp1-zip-text.test.mjs`의 `STAGE_TWO_DIGESTS` 등)이 확인합니다. E2E의 기대값도 같은 패키지 코드로 만들기 때문에 문구만 바뀐 회귀는 E2E가 아니라 단위 시험이 잡습니다.

- **분리된 E2E 패키지 `e2e/`:** 루트 `package.json`의 의존성 0(Cloudflare 빌드가 가벼운 조건)을 지키려고 Playwright는 `e2e/package.json`의 devDependency로만 두고 정확한 버전 1.56.1(Chromium 141.0.7390.37, revision 1194)을 `e2e/package-lock.json`으로 고정했습니다. 이 버전은 설치 스크립트가 없어 `npm ci --prefix e2e`가 브라우저를 받지 않습니다. 루트에는 `npm run test:e2e`(빌드 → `npm --prefix e2e test`) 스크립트만 더했고 루트 `npm test`(= Cloudflare 빌드)에는 넣지 않았습니다.
- **시험(`e2e/generator.test.mjs`, `node --test`):** `dist/`를 Node 내장 `http`의 임시 정적 서버(127.0.0.1 무작위 포트, 모든 요청 경로 기록)로 띄우고 headless Chromium 데스크톱 1440px·모바일 390px(모바일 에뮬레이션)에서 각 5개, 모두 10개입니다. 시험마다 새 브라우저 문맥(빈 `localStorage`)을 씁니다.
  1. 로드: 생성기 표시, 2단계 영역 11곳(작업 현황 메뉴·웹 기록 로그인·웹 기록 옵션·작업 현황 패널·자동 인계 영역·요약·안내 등)과 파일 수정 권한 선택 숨김, 모든 `details`를 연 뒤에도 같고 접힘 제목은 “모델 설정”, 가로 넘침 없음.
  2. `#records` 직접 진입: 생성기 유지, 주소에서 해시 제거, 새로고침 뒤에도 같음.
  3. 사용법 대화상자: 열림, `node workflow.mjs start` 안내, 작업 현황·웹 기록·자동 인계·대시보드 문구 없음, 닫기 버튼과 Esc로 닫힘.
  4. 입력 흐름: 작업 방식 이름·프로젝트 이름·컨텍스트·작업 순서·A/B 맡을 일과 지침 입력, A를 Codex·B를 Claude로 바꾸고 처음 대화할 담당을 B로 변경 → “다운로드 준비 완료” → ZIP 다운로드. 받은 ZIP을 중앙 디렉터리·CRC-32까지 검사해 읽고, 파일 목록과 모든 내용이 브라우저 저장 구성으로 패키지 코드가 만든 결과(1단계 다운로드 규칙)와 같은지, `project.json`에 `reporting`이 없고 모든 작업 방식의 자동 인계가 기본 꺼짐인지, 입력값이 들어갔는지 확인합니다. ZIP을 공백·한글이 든 임시 경로에 풀어 `node workflow.mjs start --dry-run`이 종료 코드 0, `startMode: "simple"`, `bindingChecks` 없음, A=codex·B=claude, 기본 담당 B, 첫 프롬프트에 `context --agent` 지시임을 확인합니다. 새로고침 뒤 모든 입력·CLI·처음 대화할 담당이 그대로입니다.
  5. 자동 인계 ON·웹 기록 ON 저장 구성(+예전 웹 기록 선택값)을 `localStorage`에 넣고 새로고침: 2단계 영역은 계속 숨김, 받은 ZIP은 1단계(위와 같은 검사), 두 작업 방식 모두 `start --dry-run`이 simple, 다운로드 뒤에도 브라우저 저장 구성의 웹 기록·자동 인계 설정은 그대로입니다.
  - 모든 시험 끝에 콘솔 오류·잡히지 않은 오류 0, 실패 요청·400 이상 응답 0(Chromium이 스스로 요청하는 `/favicon.ico` 404만 예외), `/api` 요청 0, 다른 출처 요청 0을 확인하고, 마지막에 정적 서버 로그에서도 `/api` 요청 0을 확인합니다. 실패하면 `e2e/test-results/`에 전체 화면 스크린샷과 콘솔·요청 기록 JSON을 남깁니다.
  - 가로 넘침은 설정한 화면 너비와 비교합니다. 처음에는 `window.innerWidth`와 비교했는데, 모바일 에뮬레이션에서는 내용이 넘치면 Chromium이 `innerWidth`를 넓혀(390 → 501) 회귀를 놓치는 것을 회귀 주입으로 발견해 고쳤습니다.
- **GitHub Actions:** `.github/workflows/ci.yml`에 job `e2e`(`needs: test`, 제한 20분)를 더했습니다. checkout v7(`persist-credentials: false`) → setup-node v7(`.node-version`) → `npm run build` → `npm ci --prefix e2e` → `npx --prefix e2e playwright install --with-deps --only-shell chromium` → `npm --prefix e2e test` → 실패 시 `actions/upload-artifact@v7`로 `e2e/test-results/`를 14일 보관. 권한은 `contents: read` 그대로이고 비밀값·배포가 없습니다. 브라우저·npm 캐시는 넣지 않았습니다.
- **Cloudflare 배포 차단:** E2E는 Cloudflare 빌드에 넣지 않았습니다. 빌드 이미지에 headless Chromium이 링크하는 라이브러리 일부가 없을 가능성이 높고 apt 사용 가능 여부가 문서에 없으며, 브라우저 폴더는 빌드 캐시 대상이 아니기 때문입니다. 대신 main 병합 전 로컬 `npm run test:e2e`를 [README의 작업 규칙](../README.md#main-병합-전-확인-작업-규칙)으로 두었습니다. 근거와 E2E가 배포를 실제로 막게 하는 선택지는 [배포 가이드](DEPLOYMENT.md#배포를-막는-시험의-범위)에 있습니다.

**⑥ 시험 수치** (Linux 컨테이너, Node 22.22.0, npm 10.9.4, Playwright 1.56.1, 컨테이너에 미리 설치된 Chromium headless shell revision 1194를 `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`로 사용 — `playwright install`은 실행하지 않음). 근거 구분: 자동 시험, 로컬 headless 브라우저 자동 시험, 생성 ZIP의 dry-run입니다. **실제 모델 실행, GitHub Actions에서의 실제 실행, Cloudflare 빌드, 배포 주소 접속은 하지 않았습니다.**

- 루트: `npm ci` 종료 코드 0(의존성 0 그대로), `npm test` **418개 중 413 통과·5 skip·실패 0**(⑤와 같음, 루트 시험 변경 없음), `npm run build` 공개 자산 28개(변화 없음, `dist/`가 main 생성 결과와 같음), `npx wrangler@4 deploy --dry-run` 종료 코드 0(wrangler 4.151.0, 자산 디렉터리 29개 항목을 읽음 — main 생성 결과도 29개).
- E2E: `npm ci --prefix e2e` 종료 코드 0(playwright·playwright-core 2개, 브라우저 다운로드 없음), `npm run test:e2e` **10개 중 10 통과**, 약 6초. `npm --prefix e2e test`를 5번 반복해도 모두 10/10(5.7~6.2초).
- 회귀 주입(제품 코드를 잠시 고쳐 `npm run test:e2e` 실행 → 되돌림, 최종 시험 기준). 모두 해당 시험이 실패했고 되돌린 뒤 `web/` diff는 0입니다.

  | 주입한 회귀 | 실패한 시험(10개 중) | 첫 실패 메시지 |
  | --- | --- | --- |
  | 웹 기록 옵션 숨김 해제(`index.html`) | 6(두 화면 × 로드·`#records`·저장 구성) | `#records-option must stay hidden` |
  | ZIP에 `reporting` 유지(`export-config.mjs`) | 2(두 화면 × 저장 구성) | `project.json carries no web-records settings` |
  | ZIP에 자동 인계 유지(`export-config.mjs`) | 2(같음) | `build-review: automatic handoff off` |
  | `#records` 해시 유지(`app.mjs`) | 2 | `the #records hash is removed` |
  | 시작 시 `/api/projects` 요청(`app.mjs`) | 10, 그리고 서버 로그 확인 1 | `/api requests` |
  | 시작 시 `console.error`(`app.mjs`) | 10 | `console errors` |
  | 500px 이하에서 내보내기 패널 최소 너비 480px(`style.css`) | 모바일 3, 데스크톱 0 | `horizontal overflow beyond 390px`(사용법 시험은 버튼 클릭 시간 초과) |
  | 브라우저 저장 키 변경(`app.mjs`) | 2(입력 흐름) | `the page saved the configuration in this browser` |
  | 사용법에 “웹 기록” 문구(`index.html`) | 2 | 금지 문구 정규식 일치 |
  | CLI 선택 무시(`app.mjs`) | 2(입력 흐름) | ZIP의 담당별 CLI 불일치 |
  | `AUTO_HANDOFF_AVAILABLE = true`(`features.mjs`) | 6 | `#handoff-summary must stay hidden` |

  ZIP 파일 목록·내용 비교는 기대값도 같은 `configurationForDownload`로 만들기 때문에 `reporting`·자동 인계 유출을 혼자서는 잡지 못합니다. 이 둘은 별도 단언(`reporting` 없음, 자동 인계 기본 꺼짐)이 잡는 것을 확인했습니다.
- 깨끗한 복제본(이 브랜치 HEAD)을 임시 일반 사용자와 최소 환경(`env -i`, HOME·PATH만)으로 실행: 루트 `npm ci` 0, `npm test` 418개 중 413 통과·5 skip·실패 0, `npm run build` 28개로 위와 같고, 루트 `npm ci`는 `e2e/node_modules`를 만들지 않았습니다(Cloudflare 빌드와 같은 조건에서 E2E 추가의 영향 없음). 같은 사용자로 `npm ci --prefix e2e`(이 작업 환경의 프록시 CA·주소만 추가 지정) 0, `npm run test:e2e` 10/10, 실행 뒤 `git status` 깨끗함. `dist/` 없이 E2E만 실행하면 10개 모두 cancelled·종료 코드 1이고 “`npm run build`를 먼저 실행하라”는 안내가 나옵니다. 임시 사용자는 확인 뒤 삭제했습니다.
- CI: YAML 파싱 확인(Python `yaml.safe_load`). 액션 태그와 입력은 공식 저장소에서 확인했습니다 — `actions/checkout` v7(`3d3c42e`, node24, `persist-credentials`), `actions/setup-node` v7(`949feb2`, node24, `node-version-file`), `actions/upload-artifact` v7 = v7.0.2(`cf430e0`, 2026-10-07, node24, 입력 `name`·`path`·`if-no-files-found`·`retention-days`; v8 태그 없음). `npx --prefix e2e playwright install --dry-run --only-shell chromium`은 headless shell과 ffmpeg만 받는 것으로 표시했습니다. ubuntu-latest에서의 apt 설치·다운로드 시간과 실패 시 업로드는 push 전이라 확인하지 않았습니다.

**⑦ 사이트 보안 헤더·접근성 점검·작은 사용성 수정** (브랜치 `feature/site-hardening`, main `b6ebee5`에서 시작, 로컬 커밋까지): 배포 사이트에 보안 헤더가 하나도 없던 것을 정적 자산 규칙 파일로 붙이고, E2E가 그 헤더 아래에서 돌며 CSP 위반과 axe-core 접근성 위반을 잡게 했습니다. 처음 온 사용자 흐름을 브라우저로 따라가 작은 사용성 문제를 고쳤습니다. 사용자 결정에 따라 화면 구성·색·글꼴은 바꾸지 않았고(디자인 제안은 [후행 작업](FOLLOW_UP.md)), 로고·파비콘 이미지는 만들지 않았으며, 프리셋 내용은 건드리지 않았습니다.

- **보안 헤더:** `npm run build`가 `scripts/site-headers.mjs`의 값으로 `dist/_headers`(`/*` 규칙 하나)를 만듭니다. CSP는 `default-src 'none'`에서 시작해 페이지가 쓰는 같은 출처 스크립트·CSS·글꼴과 빈 `data:` 아이콘만 열고, `connect-src`·`object-src`·`base-uri`·`form-action`·`frame-ancestors`는 `'none'`입니다. 그 밖에 `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, 기기 기능 12개를 끄는 `Permissions-Policy`, COOP·CORP `same-origin`. HSTS는 넣지 않았습니다(`.dev` TLD가 HSTS preload됨, 사용자 도메인은 그쪽 설정에서). 값·근거·배포 뒤 확인법은 [배포 가이드](DEPLOYMENT.md#보안-헤더)에 있습니다. `_headers`는 2단계 기록 서버가 `web/`을 그대로 제공하기 때문에 `web/`이 아닌 export에서 만들고, `web/`의 `_headers`·`_redirects`·`_routes.json`은 export가 거부합니다.
- **E2E 반영:** 임시 서버가 `dist/_headers`를 읽어 같은 헤더를 모든 응답(404 포함)에 붙이고 `_headers` 자체는 404로 둡니다(로컬 `wrangler dev`와 같은 동작). 모든 시험이 `securitypolicyviolation` 이벤트와 헤더 관련 콘솔 경고 0을 확인합니다. 시험 추가: 문서·모듈·CSS·글꼴 응답에 `_headers` 값이 그대로 있는지, 다른 출처(포트가 다른 로컬 서버)의 iframe에 페이지가 뜨지 않는지(`chrome-error://`, 콘솔에 `frame-ancestors 'none'`).
- **메타·파비콘:** `<link rel="icon" href="data:,">`로 브라우저의 자동 `/favicon.ico` 요청을 막았습니다(이미지 없음). `color-scheme: dark` 메타를 더하고 description을 1단계 동작(작업 방식·지침 → ZIP → `node workflow.mjs start`, 로그인·서버 없음)과 가제 표기로 고쳤습니다. `lang`(ko)·viewport·title·theme-color(`#111514`, 배경색과 같음)는 그대로입니다.
- **접근성(axe-core 4.13.0, 데스크톱·390px × 첫 화면·모든 접힘 영역 펼침·사용법 대화상자·입력 누락 목록·파일 미리보기 대화상자):**
  - 수정 전: 위반 1종 — 미리보기 대화상자의 스크롤되는 파일 내용에 키보드로 갈 수 없음(`scrollable-region-focusable`, serious, 두 화면). 판정 보류 — `#file-tree`의 역할 없는 `div`에 `aria-label`(`aria-prohibited-attr`, 모든 상태), 겹친 글자의 `color-contrast`.
  - 고친 것: 미리보기 내용 영역에 `tabindex="0"`·`role="region"`·파일 경로를 이름으로(`aria-labelledby`)와 기존 강조색 포커스 선, `#file-tree`에 `role="group"`, 사용법·미리보기 `<dialog>`에 제목으로 이름, 선택한 미리보기 파일에 `aria-current`.
  - 수정 후: 10개 상태 모두 위반 0. 판정 보류는 `color-contrast`만 남습니다(데스크톱: 접힘 영역 펼침 3·사용법 2·미리보기 2개 노드, 390px: 사용법 5·미리보기 2개 노드). axe가 밝힌 이유는 “다른 요소와 일부 겹쳐 배경색을 정할 수 없음”이며, 디자인 색 조합을 계산하면 모두 WCAG AA(4.5:1) 이상입니다: 보조 글자 `#98a79e`/배경 `#111514` 7.32, /패널·대화상자 `#171c1a` 6.86, /입력 `#131816` 7.14, placeholder `#7e8e83`/입력 5.20, 본문 `#e1e8e3`/배경 14.77, 강조 `#a9d4b5`/배경 11.19, 주 버튼 글자 `#142019`/`#a9d4b5` 10.21, 오류 `#f0ad9f`/`#2b201c` 8.43. 그래서 색 대비 예외는 두지 않았고, E2E는 `color-contrast` 판정 보류만 허용하고 진단 출력으로 남깁니다(다른 판정 보류는 실패).
  - 키보드: 첫 Tab이 건너뛰기 링크, Enter로 설정 영역에 포커스, 사용법 대화상자는 열면 닫기 버튼, Esc로 닫으면 사용법 버튼으로 포커스가 돌아옵니다(E2E로 고정).
- **사용성(처음 온 사용자 흐름: 작업 방식 이름 → 프로젝트 이름·컨텍스트 → 지침 → ZIP, 두 화면에서 직접 따라감):**
  - 빈 칸이 있는 채 ZIP 다운로드를 누르면 02 프로젝트 이름으로 먼저 갔다가 다시 01로 올라가던 이동을 화면 순서(01 작업 방식 이름 → 02 프로젝트 이름 → 03 작업 순서 → A·B)로 바꿨습니다. 접힌 파일 영역은 이전처럼 열어 줍니다.
  - 입력을 다 하기 전 “내용 보기”가 이유 없이 비활성이던 것을, 누르면 ZIP 다운로드처럼 빠진 항목을 보여 주고 첫 빈 칸으로 가게 했습니다(미리보기용 ZIP 생성은 입력이 다 차야 가능).
  - 키보드로 ZIP 다운로드를 누르면 버튼이 잠시 비활성화되며 포커스가 페이지 처음으로 사라지던 문제를 고쳤습니다(다운로드 뒤 버튼으로 복귀).
  - 다운로드 뒤 안내를 “ZIP을 내려받았어요. 프로젝트 폴더에 풀고, 그 폴더의 터미널에서 node workflow.mjs start를 실행하세요.”(8초)로, 실행 안내 제목을 “ZIP을 프로젝트 폴더에 풀고, 그 폴더에서 실행하세요.”로 바꿨습니다.
  - 입력할 때마다 화면 낭독기가 같은 안내를 반복하지 않게 했습니다. 입력 누락 안내는 화면에 보이는 목록(입력에 따라 바로 갱신, 낭독 영역 아님)과 화면 낭독기용 숨은 알림 영역(`#validation-alert`, `role="alert"`)으로 나눠, 알림 영역은 ZIP 다운로드·내용 보기를 누를 때만 씁니다. 같은 누락 상태에서 다시 눌러도 다시 알립니다. 측정: 안내가 보이는 상태에서 작업 방식 이름·프로젝트 이름·컨텍스트에 각각 6글자를 입력하는 동안 알림 영역 변경 0회, 버튼을 누를 때마다 1회. 저장 상태(`role="status"`)는 글자가 바뀔 때만 다시 씁니다. (검토 R1 반영: 처음 수정은 목록 자체를 알림 영역으로 두고 글자가 바뀔 때만 다시 썼는데, 안내 문구에 작업 방식 이름이 들어 있어 이름 6글자 입력에 알림 영역이 매번 다시 쓰였고(변경 기록 12건), 같은 상태에서 버튼을 다시 누르면 알리지 않았습니다. E2E 단언 두 개가 그 코드에서 실패함을 확인했습니다.)
  - 구성 불러오기에서 JSON이 아니면 브라우저 영문 오류(`Unexpected token …`) 대신 “JSON 형식이 아닙니다. 구성 백업으로 저장한 .json 파일을 선택해주세요.”, 프리셋 빈 상태에 “직접 작성을 선택해 작업 방식을 만드세요.”, 이름 없는 작업 방식의 삭제 확인 문구를 보완했습니다.
  - 고치지 않고 제안으로 남긴 것(레이아웃·글꼴 크기 등)은 [후행 작업](FOLLOW_UP.md)의 ⑦ 절에 있습니다.

**⑦ 시험 수치** (Linux 컨테이너, Node 22.22.0, npm 10.9.4, Playwright 1.56.1·컨테이너에 미리 설치된 Chromium headless shell 141 revision 1194(`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`, `playwright install` 실행 안 함), axe-core 4.13.0, wrangler 4.151.0). 근거 구분: 자동 시험, 로컬 headless 브라우저(자동 시험과 full Chromium 141 수동 확인), wrangler `--dry-run`과 로컬 `wrangler dev`(Miniflare), 배포 주소 읽기 요청(GET·HEAD)입니다. **배포·업로드, 실제 모델 실행, GitHub Actions 실행, Windows·macOS 브라우저, 실제 화면 낭독기 확인은 하지 않았습니다.** 헤더의 실제 배포 응답은 병합·배포 뒤 확인할 일입니다([배포 가이드](DEPLOYMENT.md#보안-헤더)).

- 루트: `npm ci` 종료 코드 0(의존성 0 그대로), `npm test` **421개 중 416 통과·5 skip·실패 0**(⑥ 418개 대비 `tests/static-export.test.mjs`에 3개 추가: `web/`의 규칙 파일 거부, `_headers` 값·한도, `index.html`·CSS가 CSP 안에 있는지). 커밋마다 루트 시험 통과(메타·파비콘 418/413, 이후 421/416, skip 5). `npm run build` 공개 파일 29개(`_headers` 추가로 28 → 29). `npx wrangler@4 deploy --dry-run` 종료 코드 0, debug 기록에서 자산 디렉터리 30개 항목(파일 29·`fonts` 폴더)을 읽고 `Ignoring asset: _headers`. 헤더 값을 느슨하게 바꾸면(`font-src 'self' https:`) 루트 단위 시험 1개가 실패해 Cloudflare 빌드도 막힙니다.
- E2E: `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --prefix e2e` 종료 코드 0(axe-core·playwright·playwright-core 3개), `npm run test:e2e` **18개 중 18 통과**, 약 12초(⑥ 10개에 두 화면 × 접근성·입력 누락 안내·빈 프리셋과 깨진 백업 3개, 헤더 2개 추가). 3번 반복해도 18/18(11.4~12.0초). 커밋마다 E2E 통과(10 → 12 → 14 → 18).
- 새 시험이 수정 전 화면에서 실패하는지: `web/`만 `b6ebee5`로 되돌리고 같은 시험을 돌리면 18개 중 10개가 실패했습니다(두 화면 × 메타·아이콘, 대화상자 이름·키보드, axe, 입력 누락 안내, 빈 프리셋·깨진 백업). 헤더 시험 2개와 기존 시험 6개는 통과했습니다(페이지가 원래 CSP를 어기지 않음).
- 회귀 주입(잠시 고쳐 `npm run test:e2e` → 되돌림, 되돌린 뒤 `git diff` 해시가 주입 전과 같음):

  | 주입한 회귀 | 실패한 시험(18개 중) | 첫 실패 메시지 |
  | --- | --- | --- |
  | `index.html`에 인라인 `<script>` 추가 | 17(iframe 차단 시험 외 전부) | `Content-Security-Policy violations` — `script-src-elem`, `blocked: 'inline'` |
  | CSP를 `font-src 'none'`으로 좁힘(`site-headers.mjs`) | 17 | `failed requests or error responses`(글꼴 요청 CSP 차단), 헤더 시험은 `…Regular.ttf was loaded` |
  | `Permissions-Policy`에 `bluetooth` 추가 | 17 | `console messages about the response headers` — `Unrecognized feature: 'bluetooth'` |
  | 처음 대화할 담당 `select`의 label 제거 | 2(두 화면의 axe 시험) | `every section open: axe-core 4.13.0 violations` — `select-name`(critical) |
  | 미리보기 내용 영역의 `tabindex`·`role` 제거 | 2 | `file preview dialog: axe-core 4.13.0 violations` — `scrollable-region-focusable`(serious) |
  | `#file-tree`의 `role="group"` 제거 | 2 | `first view: axe-core 4.13.0 checks left undecided` — `aria-prohibited-attr` |
  | 프로젝트 이름 입력의 label 제거 | **0(잡지 못함)** | axe-core의 `label` 규칙은 placeholder(“예: my-project”)도 이름으로 인정합니다. 위 `select` 주입으로 label 회귀 검출을 확인했습니다. |

- 파비콘: E2E의 headless shell은 스스로 `/favicon.ico`를 요청하지 않아, 같은 Chromium 141의 full 브라우저(new headless, `channel: 'chromium'`)로 따로 확인했습니다. 아이콘 링크가 없는 페이지는 데스크톱 첫 로드에 `/favicon.ico` 404와 콘솔 오류가 나고, `data:,` 아이콘이 있으면 요청이 없습니다. 이 CSP에서 `img-src data:`가 없으면 빈 아이콘도 CSP 위반으로 막힙니다(Chromium 콘솔 오류 확인). 빌드한 `dist/`를 full 브라우저로 열면 두 화면에서 `/favicon.ico` 요청 0, CSP 위반 0, 실패 요청 0이었습니다(숨겨진 2단계 로그인 양식에 대한 Chromium verbose 안내 1건만 있음, 오류 아님).
- 배포 주소(읽기만): 2026-10-15 22:46 UTC에 `/`·`/app.mjs`·`/style.css`·`/fonts/OFL.txt`·`/index.html`·`/_headers`·`/favicon.ico`·없는 경로의 응답 헤더를 기록했습니다. 보안 헤더는 없었고, 배포된 `/` 본문은 그때의 `web/index.html`과 같았습니다(기록은 [배포 가이드](DEPLOYMENT.md#보안-헤더)).
- 깨끗한 복제본(코드 마지막 커밋 `ff86b99`)을 임시 일반 사용자와 최소 환경(`env -i`, HOME·PATH만)으로 실행: 루트 `npm ci` 0(의존성 0, `e2e/node_modules` 만들지 않음), `npm test` 421개 중 416 통과·5 skip·실패 0, `npm run build` 29개. 같은 사용자로 `npm ci --prefix e2e`(이 작업 환경의 프록시 CA만 추가 지정) 0, `npm run test:e2e` 18/18(11.5초), 실행 뒤 `git status` 깨끗함. 임시 사용자는 확인 뒤 삭제했습니다.
- 문서 상대 링크(추적되는 `.md` 전체) 265개: 제목 앵커는 모두 있고, 깨진 링크는 Git 제외 폴더 `artifacts/`의 근거 177개(main과 같음)와 archive의 기존 1개(`../../../agent-workflow-template/README.md`)뿐입니다.

## 2026-10-15 — (이력) 작업 현황 시험용 기록 점검·테스트 전용 CI — 구조 정리 전

사용자 보고 “작업 현황은 현재 잘 되지 않는 것 같습니다”에 대해 클라우드 컨테이너 안의 일반 기록 서버(`npm run start:portable`, 시험용 암호·임시 SQLite)로 ② 저장과 ③ `#records` 표시, 그리고 실제 ZIP에 들어가는 ① 전송 모듈 코드를 점검했습니다. 브라우저에서 받은 ZIP의 실행기·전송 모듈을 사용하되 단계 실행은 주입 어댑터가 대신했으며 **실제 모델 실행·실제 배포 주소·원격 D1 요청은 없습니다.** 시작→진행→질문→답변→완료, 읽음 보존, 전송 실패 후 `sync`, 같은 UUID 재전송, 늦은 완료, 여러 실행, `hasMore` 1,308개 이벤트, 숨김 탭·401·로그아웃, 390px 모바일을 확인했습니다. 시나리오별 결과와 원인 후보·미확인 범위는 [후행 작업 기록](FOLLOW_UP.md)에 있으며 **사용자 보고는 미해결로 유지합니다.**

표시 오류 네 가지를 최소 범위로 수정하고 회귀 시험 4개를 추가했습니다: 잘못된 관리자 암호 안내, 연결 실패 시 영문 `Failed to fetch` 표시, 실행 선택 목록 라벨의 최대 60초 상태 불일치, 기록 OFF ZIP의 `sync`가 동기화했다고 출력하던 문제.

독립 검증에서 공개 범위 문제를 하나 더 찾아 같은 날 추가 수정했습니다. 웹 기록 전송이 실패하면 오류 문구에 로컬 outbox 절대경로가 들어가고 `run_failed` 메시지로 서버에 저장됐습니다. 기록 ON ZIP을 `connect` 전에 실행한 뒤 `connect`·`sync`하는 일반 흐름에서도 재현됐습니다. 이제 메시지에는 프로젝트 기준 `.workflow/reporting/outbox.json`만 쓰고 절대경로는 로컬 전용 필드에 둡니다. 이 흐름과 단계 사이 단절 뒤 `sync`에서 서버 이벤트·대시보드 요약에 절대경로가 없음을 확인하는 회귀 시험을 추가했습니다(수정 전 코드에서 실패 확인). 연결 실패 문구는 공용 요청에서는 “연결 상태를 확인한 뒤 다시 시도”로, 스스로 재시도하는 대시보드 자동 갱신에서만 “자동으로 다시 시도”로 구분했습니다. 이 수정들로 생성 ZIP의 `workflow.mjs`와 `.workflow/lib/reporter.mjs`가 바뀌었으므로 2026-10-14 ZIP 바이트 대조는 이전 소스의 근거입니다. 단계 실패 시 CLI stderr 끝부분이 `run_failed`로 전송되는 기존 공개 범위 문제는 별도 후속 과제로 [후행 작업 기록](FOLLOW_UP.md)에 남겼습니다. 수정본은 로컬 커밋까지이며 Pages·Worker에 배포하지 않았습니다. 단계 사이 전송 단절 뒤 실행되지 않은 단계가 웹에 시작으로 보이는 문제와 새 실행 자동 전환·알림 주기·새 기기 기본 프로젝트는 설계 결정이 필요해 수정하지 않았습니다.

테스트 전용 CI `.github/workflows/ci.yml`을 추가했습니다. 모든 브랜치 push와 pull request에서 `ubuntu-latest`·Node 22.x로 `mvp/`의 `npm test`와 `node scripts/export-static.mjs`를 실행합니다. 시험과 정적 export가 Node 내장 모듈만 사용하므로 `npm ci`는 넣지 않았고, 배포 단계·비밀값·Cloudflare/wrangler가 없으며 권한은 `contents: read`입니다. GitHub Actions에서의 실제 실행은 push 전이라 아직 확인하지 않았습니다.

전체 시험(Linux 컨테이너, Node 22.22.0): 수정 전 **369개 중 366 통과·3 skip·실패 0**, 첫 수정 후 373개 중 370 통과, 추가 수정 후 최종 **374개 중 371 통과·3 skip·실패 0**입니다. skip 3개는 Windows 전용 시험입니다. 첫 수정 커밋 상태의 깨끗한 복제본에서도 같은 명령으로 당시 수치(373개 중 370 통과)와 정적 export 26개 파일을 확인했습니다. 저장소 ESLint·TypeScript 검사는 의존성을 설치하지 않아 이번에 실행하지 않았습니다. 아래 364/364(Windows)는 이전 버전의 이력입니다.

## 2026-10-14 — 최신 UI 게시 및 짧은 배포 주소

기본 주소를 **[workflow-studio-personal.pages.dev](https://workflow-studio-personal.pages.dev/)**로 제공했습니다. Pages production 배포 ID는 `4bb07763-56fd-4581-8032-6edcfc2230b8`이며, 기존 Worker도 `262672e7-1782-4a55-b3ad-a870851f0e94`로 업데이트했습니다. 기존 D1·소유자 접속 암호를 재사용하며 DB 초기화나 이전 ZIP의 목적지 변경은 하지 않았습니다.

[Pages 검증](../artifacts/ui-deployment-20261014/pages-proof.json): 공개 자산 25개 바이트 일치, 기존 암호 로그인 성공, 기존 Worker와 동일 프로젝트 기록 조회, 비로그인 API 401, 비밀·서버 소스 미노출, 실제 원격 브라우저 ZIP 21개 파일의 전체 내용 일치. [Worker 검증](../artifacts/ui-deployment-20261014/worker-proof.json)도 공개 자산 25개 일치와 접근 제한을 확인했습니다.

이 검증은 UI·배포·주소·기존 인증 및 DB 연결 확인입니다. 실제 CLI/모델 작업은 다시 실행하지 않았고 작업 현황 문제 자체는 [후행 작업](FOLLOW_UP.md)으로 유지합니다. 아래의 ‘원격 배포 미수행’은 그 이전 UI 로컬 검증 시점의 이력입니다.

## 2026-10-14 — 직접 통신 리뷰 전 UI 단순화

사용자 요청에 따라 로고와 기존 라이브러리·편집 탭을 없애고 작업 방식 → 프로젝트 설정 → 작업 방식 지침 순서로 재구성했습니다. 직접 작성은 빈 구성으로 시작하며 WORKFLOW.md·COMMON.md·A.md·B.md에 파일별 한 줄 설명과 접기·펼치기 입력을 제공합니다. 오른쪽 트리는 실제 ZIP 파일 정의를 사용합니다. 기존 저장 구성과 CLI·모델·단계 설정은 보존합니다. JetBrains Mono NL Nerd Font Mono를 로컬 자산으로 포함하고 한국어는 시스템 대체 글꼴을 사용합니다.

프리셋은 빈 목록이며 작업 현황은 점검 예정으로 표시합니다. 두 항목은 [후행 작업 기록](FOLLOW_UP.md)의 미완료 사항입니다. 이번 변경은 UI와 생성·저장 흐름의 검증이며 직접 통신·실제 모델 실행·작업 현황 오류 해결의 완료 보고가 아닙니다.

자동 시험: builder-state·package·static-export **31/31 통과, 실패·skip 0**. 빈 초안 복원, 기존 설정 보존, 사용자 문서와 ZIP 경로 일치, 생성 모듈 문법·dry-run, 정적 하위 경로 배포 검증을 포함합니다.

로컬 브라우저: 빈 프리셋의 다운로드 차단, 누락 입력 안내, 직접 작성·CLI 변경 시 모델 초기화·기본 담당 B·2단계 인계 설정, 파일 내용 보기, 새로고침 보존을 확인했습니다. 실제 다운로드 ZIP **21개 파일의 전체 내용이 현재 생성 결과와 일치**하며 데스크톱 2열과 390px 모바일(상세 입력 포함) 가로 넘침 없음, 생성기 콘솔 오류 0을 확인했습니다. `build:static` 결과는 공개 자산 26개입니다. [현재 검증 근거](../artifacts/ui-simplification-20261014/proof.json)는 개발용 로컬 자료이며 실제 CLI 실행이나 원격 배포를 수행하지 않았습니다.

## 2026-10-14 — 개인 대시보드 구현·Cloudflare 게시·검증

개인 한 명이 외부에서도 프로젝트 상태를 조회할 수 있는 선택 대시보드를 구현했습니다. 새 기기에서 `#records`로 독립 진입하여 소유자 암호로 로그인하고 서버 프로젝트·실행을 선택합니다. 현재 단계·담당·시도 수·질문·요약·CLI 완료 통보 상태, 공개 타임라인과 영속 완료 알림을 표시합니다. 완료 알림은 프로젝트·실행별 한 번 생성되고 읽음 상태는 재조회·서버 재시작·동일 이벤트 재전송 뒤에도 보존됩니다. 기본 생성기의 기록 OFF·다운로드 무로그인·API 요청 0은 유지합니다.

실행 상세 조회는 작업 중 10초·완료/대기 30초, 실행 목록·알림 목록 두 요청은 60초 간격입니다. 숨김 화면에서는 멈추고 401은 재로그인까지 중단합니다. `hasMore` 페이지는 제한된 묶음으로 이어 읽으며 중복 조회·오래된 응답과 네트워크 오류 재시도를 제어합니다. 알림함은 열린 페이지에서 확인하는 영속 기록이며 Web Push·OS 알림이 아닙니다. 웹에서 로컬로 후속 프롬프트·답변을 보내는 기능은 이번 범위 밖입니다.

**최종 검증: 전체 364/364 통과, 실패·skip 0, 26.17초**([로그](../artifacts/dashboard-final-tests.log)). TypeScript·변경 파일 ESLint·diff 검사와 정적 export 21개 파일도 통과했습니다. 백엔드 31개 시험과 독립 로컬 workerd D1에서 100개 이벤트 저장·동일 100개 중복 처리·완료 알림 한 번·읽음 후 마이그레이션 재적용 보존을 확인했습니다. 기존 DB의 완료 후 늦은 이벤트가 담당·요약을 덮는 문제와 이미 답한 질문이 다시 나타나는 문제를 수정한 뒤 신규 처리/기존 DB 변환 결과 일치를 재검증했습니다. 실제 로컬 브라우저에서 새 `#records` 로그인→질문→완료·읽음→새로고침을 확인했고 390px 모바일 가로 넘침 없음·콘솔 오류 0이었습니다. 중간 전체 350개는 UI 회귀 추가 전 이력이며 최종 수치와 구분합니다.

**최신 브라우저 ZIP:** [대조 근거](../artifacts/dashboard-final-zip-proof.json)는 `2026-10-14T05:30:09.192Z`에 실제로 받은 `Dashboard final release-workflow.zip`의 27개 파일이 현재 생성 결과와 바이트 단위로 일치하고 11개 모듈 문법·시작 dry-run을 통과했음을 기록합니다. SHA256은 `cb09cf25d37806245bcad41064b63a2fed128672d56d822eab55963b517c6e8c`이고 웹 기록은 OFF입니다. 마지막 보완은 HTTPS 재전송 묶음을 40개로 제한해 무료 서버의 인증·장부 처리 여유를 두는 변경이며 MCP/API 최대 100개는 유지합니다. 100개 대기 기록의 40/40/20 전송과 ACK 유실 후 같은 UUID 재전송을 검증했습니다. 직전 기본 생성기 두 다운로드도 서로 같은 SHA였으며 [요청 근거](../artifacts/dashboard-builder-api-proof.json)의 정적 HTTP 요청 20개·API 요청 0을 확인했습니다. 정적 export 파일 수 21개와 이 요청 수는 다른 측정입니다. 이번 ZIP의 실제 모델 재실행은 하지 않았습니다. 아래 네 조합·자동 종료의 실제 CLI 수용은 각각 이전 패키지의 근거이며 새 대시보드와 원격 AI 전체 흐름의 완료로 확대하지 않습니다.

**Cloudflare 게시 완료:** 사용자의 새 공식 OAuth 승인을 받은 뒤 [개인 대시보드](https://workflow-studio-personal.hansung-ersync.workers.dev/#records)를 게시했습니다. Worker `workflow-studio-personal`의 버전은 `a0ad8cbf-f5f9-477d-89f0-5a13297fd05b`이며 D1 `workflow-studio-personal`에 마이그레이션 `0001`·`0002`를 원격 적용했습니다. 실제 원격 브라우저의 소유자 암호 로그인도 확인했습니다. 앞선 미인증·첫 OAuth 승인 대기 만료는 해결된 준비 이력입니다. 소유자 비밀과 전용 배포 설정은 로컬 ignored 파일에만 보관하며 문서·ZIP에 넣지 않습니다. 기본 배포 템플릿의 placeholder와 다른 리소스는 유지했습니다.

**원격 브라우저 다운로드:** [대조 근거](../artifacts/dashboard-remote-zip-proof.json)의 검증 시각은 `2026-10-14T05:37:57.360Z`입니다. 게시된 기본 생성기에서 기록 OFF, 프로젝트 `Dashboard final remote`, A=Claude/B=Codex로 받은 ZIP 27개 파일이 현재 생성 결과와 바이트가 일치하고 11개 모듈 문법·시작 dry-run을 통과했습니다. SHA256은 `0244ec4a876304f71bf174d4a1abb536c4c6333bfbfee41980af19ad7dfd051d`입니다. 로컬 다운로드와 프로젝트 설정이 다른 별도 ZIP이며 이 원격 ZIP으로 실제 모델 작업을 재실행하지 않았습니다.

**원격 기록·알림 수용 완료:** [원격 proof](../artifacts/remote-dashboard-acceptance-proof.json)는 `2026-10-14T05:40:40.088Z`에 통과했습니다. 실제 ZIP의 HTTPS 연결·전송 모듈을 사용하여 `배포 연결 확인 · 개발 검증` 프로젝트 한 개에서 실행 `development-connection-mv7ol6lc`의 A/B 질문·답변·완료·`noticeStatus:delivered`를 기록했습니다. 최종 단계·담당·시도 수·질문 해제와 완료 알림 한 번, 읽음 처리 후 동일 이벤트 재전송에도 읽음 보존을 확인했습니다. 별도 실행 `development-load-mv7ol6lc`은 100개 수용·동일 100개 중복 처리를 통과했고 UI 확인용 미읽음 알림 한 개를 남겼습니다. 기록 키로 조회·알림 읽음 변경·다른 프로젝트 쓰기는 거부됐으며 키 폐기 후 403과 로컬 시험 토큰 삭제도 확인했습니다. 모두 `fixtureOnly:true`, `realModelExecution:false`인 개발 시험 기록으로 실제 AI 수행 결과가 아닙니다.

[게시 대조](../artifacts/dashboard-deployment-proof.json)에서 원격 자산 20개의 현재 소스 바이트 일치, 비로그인 프로젝트 조회 401과 비밀 파일 미노출을 확인했습니다. 배포 계정 접근·대시보드 소유자 로그인·선택 CLI 기록 키의 권한은 서로 다른 역할이며 기본 ZIP 생성에는 로그인하지 않습니다.

**남은 범위:** 원격 기록 수용은 완료했지만 장기 운영·D1 실제 사용 한도까지 검증한 것은 아닙니다. Web Push·후속 원격 프롬프트는 미구현이며 macOS 실기와 단계 중 창 소실 감시 구현도 남았습니다. `workflow start` 설치형 짧은 명령은 제안만 있고 현재는 Node.js와 이미 설치·로그인한 선택 공식 CLI를 사용합니다. [배포 가이드](DEPLOYMENT.md)는 배포·접근 제한 절차를 설명합니다.

최종 회귀 중 Windows 임시 OAuth 시험 폴더 정리에서 `ENOTEMPTY`가 한 번 발생했습니다. 시험용 임시 경로를 확인하고 짧은 재시도로 정리하도록 보완한 뒤 전체 364개가 통과했습니다. 제품 인증 동작을 바꾸지는 않았습니다. 당시 로컬 대시보드 QA 서버·브라우저 탭은 종료했고 사용자가 열어둔 기존 탭은 유지했습니다.

## 2026-10-14 — 대시보드 추가 전 자동 종료 검증 이력

현재 소스에 `terminal-lifecycle`와 실행기 연결을 추가했습니다. 이번 실행의 작업 완료·기본 담당 완료 알림 전달·선택 웹 기록 ACK가 모두 확인되어야 종료를 시도합니다. 소유 A/B의 PID·시작 시각·대화·모델·마지막 소유 턴과 idle을 대조하고 5초 동안 재확인한 뒤, 각 창의 host가 자신이 시작한 자식 CLI만 종료합니다. 질문·실패·취소·새 사용자 활동·보고 오류·정리 불확실·기존 host 정보 부재는 창 유지로 처리합니다. `windowClosure`는 작업 완료와 별도 상태로 저장하며 종료 오류가 완료된 결과를 실패로 바꾸지 않습니다.

추가 회귀는 완료 보고 순서와 ACK, 상태·잠금 보존, 네 제공자 조합, PID·모델·소유 턴 변경, 유예 중 활동·취소, host 인증·경로 이탈을 확인합니다. 무해한 Node 자식을 직접 생성해 실제 named pipe에서 거부·종료·자연 종료도 시험했습니다. 최종 전체 시험은 **339/339 통과, 실패·skip 0, 27.0초**입니다([로그](../artifacts/auto-close-full-tests.log)). TypeScript·변경 파일 ESLint·정적 export 20개 파일도 통과했습니다.

Windows Terminal의 `closeOnExit` 프로필에 따라 CLI가 종료돼도 패널이 남을 수 있습니다. macOS의 시작·창 ID와 tty로 소유 탭을 닫는 경로는 구현했지만 실제 macOS GUI·CLI 수용은 미검증이며 단계 실행 중 창 소실 감시는 미구현입니다. 다른 사용자 창이나 별도의 공식 Codex app-server는 제품 자동 종료 대상이 아닙니다. 종료 판정과 실제 GUI 소실을 동일하게 기록하지 않습니다.

**실제 Windows 자동 종료:** Claude A=`haiku` / Codex B=`gpt-6-luna`, 기본 담당 B의 읽기 전용 실행 `mv7n97cl-7cb1c3a8`은 A/B 검증→B 완료 알림 `delivered`·도구 호출 0→5초 유예→양쪽 소유 CLI 종료로 끝났습니다. [실제 proof](../artifacts/auto-close-final-20261014/acceptance-proof.json)는 `2026-10-14T05:06:07.310Z`에 `completed`, `windowClosure:closed`, 양쪽 host exit 0, 소유한 PowerShell/Node/CLI PID 6개 종료, 실행 잠금 해제와 원본 21개 파일 불변을 대조했습니다. 실기 ZIP SHA256은 `3d3bba6b81922c056552f40449e6623792473a275a27e72b5f58c15393267a4d`입니다. GUI 소실은 검사하지 않았고 macOS 실기가 아닙니다. 시험에 사용한 별도 공식 Codex 서버는 이후 식별을 확인해 별도 정리했으며([기록](../artifacts/auto-close-final-20261014/test-server-cleanup.json)) 제품 자동 종료 동작에 포함하지 않습니다.

**당시 실기 후 보강과 소스 ZIP:** Claude 완료 검사에 누적 읽기 16MiB 한도·시간·취소 방어를 추가했습니다. 당시 소스 ZIP은 실기 ZIP과 `.workflow/lib/native-claude.mjs` 한 파일이 달랐습니다. [당시 소스 대조](../artifacts/auto-close-final-20261014/final-source-proof.json)는 21개 해제 파일의 당시 소스 바이트 일치, 11개 모듈 문법 검사, 시작 dry-run 통과를 기록합니다. SHA256은 `a6b606b04c097804f01283770f6afc6c8c5ef24b704f36fce0a7edd9d7ec3ee5`이며 방어 보강은 단위 시험과 당시 339개 회귀로 확인했습니다. 이 보강본의 실제 모델 재실행은 하지 않았으며 현재 대시보드 ZIP의 대조 근거와 구분합니다.

아래 **295/295와 26개 파일 ZIP은 자동 종료 추가 전 모델 선택 버전의 검증 이력**입니다. 이후 생성 패키지가 변경됐으므로 현재 소스·새 ZIP과 일치한다는 근거로 재사용하지 않습니다. 이전 네 조합 8개와 마지막 ZIP 2개의 CLI 및 해당 소유 서버는 식별·idle 확인 후 별도로 정리했습니다([네 조합 정리](../artifacts/model-pairs-cleanup.json), [마지막 정리](../artifacts/model-final-process-cleanup.json)). 마지막 정리의 `windowUIInspected:false`처럼 GUI 소실은 검사하지 않았으며 이 별도 정리는 제품 자동 종료 시험이 아닙니다.

제품 대상은 **이미 필요한 공식 CLI를 설치·로그인한 개인 한 명**입니다. ZIP 실행에는 Node.js도 필요하며 자동 CLI 설치·로그인·전역 기본값 변경은 하지 않습니다. 기본 다운로드는 무로그인이고 일반 기록 서버는 관리자 암호·세션으로 소유자 접근을 제한합니다. 다중 사용자 가입은 범위 밖이며 로컬 전용 무로그인도 아직 설계안입니다. 개인 대시보드의 최신 구현은 이 문서 맨 위를 따르고, Windows·macOS 공통 짧은 명령은 [배포 가이드](DEPLOYMENT.md)의 후속 제안입니다.

## 2026-10-14 — 자동 종료 추가 전 Windows 네 조합 실제 작업 완료

**네 조합 모두 같은 담당별 native 대화에서 실제 파일 작업·독립 확인·질문/답변·같은 실행 재개·완료를 확인했습니다.** 공식 Claude Code **2.1.299**, Codex 앱의 공식 CLI **0.162.0-alpha.17.2**, 웹 기록 OFF의 격리 프로젝트를 사용했습니다. [기계 대조 근거](../artifacts/model-pairs-live-20261014/acceptance-proof.json)와 [최종 대조 로그](../artifacts/model-pairs-final-proof.log)의 강화된 최종 검증 시각은 `2026-10-14T04:24:04.207Z`입니다.

| A / B | 선택 모델 A / B | 기본 담당 | 실행 ID | 결과 |
|---|---|---|---|---|
| Claude / Claude | `sonnet` / `haiku` | B | `mv7lahhq-cf2736d8` | completed |
| Claude / Codex | `sonnet` / `gpt-6-sol` | A | `mv7lk307-866b570a` | completed |
| Codex / Claude | `gpt-6.1-sol` / `haiku` | B | `mv7lk51l-a25d5be2` | completed |
| Codex / Codex | `gpt-6-sol` / `gpt-6-luna` | A | `mv7lk74b-c06a39c7` | completed |

각 실행에서 단계 결과는 `done → needs_input → done`, 답변은 1개이며 질문 후 **같은 run**을 재개했습니다. 질문·완료 알림 두 개는 원래 기본 담당에게 모두 `delivered`, `toolCalls:0`으로 기록됐습니다. 원래 native ID·선택 모델·터미널 PID 유지, 생성 ZIP 원본 20개 파일 불변, 정확한 23바이트 결과 파일과 SHA256, 실행 잠금 해제를 확인했습니다. Codex는 시작 시 모델 관측값도 선택값과 일치했고 Claude는 실행기 관측값을 `null`로 보존하므로 alias 선택을 확정된 실시간 모델명이라고 주장하지 않습니다.

강화된 대조는 실제 메타데이터의 버전, 구성 해시와 전체 실행 스냅샷 해시를 각각 검사하고 실행마다 서로 다른 native turn 5개를 확인했습니다. 검증 당시 8개 담당 세션은 모두 idle이었습니다. 이는 그 시점의 관측이며 이후에도 계속 유휴 상태임을 보장하지 않습니다.

다섯 MVP 기준은 아래 당시 로컬 웹 다운로드 ZIP에서 선택·다운로드→압축 해제→모델 선택과 두 CLI 문서 전달→빈 컨텍스트 질문·저장→설정된 작업 완료까지 연결하여 확인했습니다. 위 네 조합 시험은 제공자·모델·질문/답변 조합의 별도 근거입니다. 이를 실제 원격 배포 주소의 수용 결과로 확대하지 않습니다. 네 조합의 권한 거부·창 종료·통신 장애 전체 변형, macOS 실기, 자동 인계 OFF의 실제 문서 재읽기와 선택 원격 기록은 별도 검증 범위입니다.

**당시 브라우저 다운로드 ZIP 대조:** `Model selection final-workflow.zip`의 26개 파일과 ZIP 전체 바이트가 당시 `buildPackageFiles`·`createZip`의 생성 결과와 일치했습니다. SHA256은 `16c47b4c25292fdb2548c4eab4e3b3406e55807a41474f0af9171b37d6c9ca35`입니다. [무결성 근거](../artifacts/model-final-zip-integrity.json)는 빈 초기 프로젝트 컨텍스트와 웹 기본 모델 A=`gpt-6-sol`, B=`sonnet`도 기록합니다. 로컬 정적 웹에서 받은 해당 버전 ZIP의 검증이며 현재 자동 종료 패키지 대조나 실제 GitHub/Cloudflare 계정 게시 완료를 뜻하지 않습니다.

**모델 선택 버전의 전체 개발 검증: 295/295 통과, 실패·skip 0, 25.2초.** [당시 전체 시험 로그](../artifacts/models-final-full-tests.log)를 직접 대조했고 TypeScript `--noEmit --incremental false`, 변경 파일 ESLint, `git diff --check`도 통과했습니다. 첫 전체 실행의 Windows 임시폴더 정리 `ENOTEMPTY`를 테스트 정리의 제한된 재시도로 보완한 뒤 전체를 다시 통과했습니다. 아래 270/270은 모델 선택 전 결과이며 둘 다 현재 자동 종료 변경의 최종 전체 수치가 아닙니다.

**최종 다운로드 ZIP의 대화형 시작:** 웹 기본 모델 A=`gpt-6-sol`·B=`sonnet`에서 실제 `start` 메뉴로 A=`gpt-6.1-sol`·B=`haiku`를 선택했습니다. 두 담당이 시작 선택과 웹 저장값을 구분했고 기본 담당 A가 빈 컨텍스트의 목적·범위·완료 조건과 기존 상태를 질문했습니다. [실제 질문](../artifacts/model-final-startup-question.json)은 읽은 문서와 선택값 구분을 기록합니다.

**마지막 다운로드 ZIP 시험도 완료했습니다.** [상위 개발 검증 요청](../artifacts/model-final-request-receipt.json)을 받은 A는 기존 내용을 보존하여 [공유 컨텍스트](../artifacts/model-final-zip-20261014/.workflow/PROJECT_CONTEXT.md)와 고유 요청 파일을 저장하고 읽었습니다. 요청에는 위임된 개발 검증 범위이며 새로운 사람의 승인·배포 권한을 뜻하지 않는다고 명시했습니다. 사용자가 이어지는 `run --detach`의 공식 CLI 권한 요청을 직접 승인한 뒤 실제 실행 `mv7mgzka-9206992f`가 생성됐고 A 구현→B 독립 검증→기본 담당 A의 완료 알림까지 끝났습니다. 이전 `waitingOnApproval`은 종료된 이력이며 자동 승인이나 권한 우회는 없었습니다.

[최종 ZIP 수용 proof](../artifacts/model-final-acceptance-proof.json)는 `2026-10-14T04:43:09.467Z`에 다음을 대조했습니다: `completed`, CLI가 직접 시작한 run, 원래 A/B native ID와 선택 모델 유지, 기본 담당의 컨텍스트 저장 및 실제 단계 주입, 생성 원본 26개 중 공유 컨텍스트만 갱신·나머지 25개 불변, A/B의 독립적인 정확한 바이트 확인, A 완료 알림 `delivered`·`toolCalls:0`, 실행 잠금 해제·양쪽 세션 idle. 결과 파일은 UTF-8 BOM 없이 `model-final-zip-verified`와 LF 한 개인 **25바이트**, SHA256은 `b2a558518381fd09d487bdec91e4d729b96fc57dbfa97d39aa9c5f17af86d5e2`입니다. 마지막 로컬 정적 웹 다운로드에서 모델 메뉴·빈 컨텍스트 질문·확정 문서 저장·CLI 자체 실행·완료까지 연결됐으며 실제 원격 게시까지 포함하지 않습니다.

이 마지막 시작에서 A는 보호된 Claude 경로의 재귀 목록 읽기에 `AccessDenied`를 한 번 받았고 보호 설정은 유지했습니다. B는 상위 저장소 Git 상태를 참고했습니다. 시작 지침의 읽기 범위가 모든 도구 호출을 OS 수준으로 제한한다고 보장하지 않으며 이 관찰을 숨기지 않습니다. 남은 실패 조건의 개발 검증은 정상 흐름과 구분하고 사용자 심층 테스트를 중간에 요구하지 않습니다.

## 2026-10-14 — 같은 시작 명령 안의 A/B 모델 선택

### 현재 PC의 일반 터미널 준비 상태

검증은 Codex 앱이 제공하는 Node 실행 환경과 공식 Codex 앱 CLI 경로를 자식 프로세스에 지정해 수행했습니다. Windows의 저장된 사용자·시스템 PATH만으로 별도 조회한 결과 `claude`는 검색되지만 `node`와 `codex`는 검색되지 않았습니다([조회 결과](../artifacts/model-ordinary-terminal-readiness.json)). 일반 터미널에서 곧바로 `node workflow.mjs start`를 사용할 준비까지 완료됐다고 표현하지 않습니다. 이 작업에서 전역 PATH·CLI 기본 권한·계정 설정은 변경하지 않았습니다. 별도 `workflow start` 설치형 명령도 추가하지 않았습니다.

완료한 네 조합의 테스트 CLI 8개와 해당 프로젝트용 Codex 서버 3개는 세션 유휴 상태, 프로세스 시작 시각, 대화 ID와 자식 실행 파일을 확인한 뒤 정리했습니다([정리 기록](../artifacts/model-pairs-cleanup.json)). 마지막 ZIP의 A/B 두 CLI와 소유 서버도 이후 같은 확인을 거쳐 정리했습니다([후속 기록](../artifacts/model-final-process-cleanup.json)). 이전 사용자 창은 건드리지 않았고 GUI 소실 여부는 검사하지 않았습니다.

### 이 검증 이후의 추가 요구

사용자는 짧은 실행 명령의 설치 방식(`.sh`와 PATH 등록 등) 검토와 **완료 보고 후 제품이 A/B 터미널을 자동 종료하는 동작**을 추가로 요청했습니다. 공통 Node CLI 패키지의 명령 등록을 제안했으며 아직 설치·게시하지 않았습니다. 자동 종료의 현재 소스·새 회귀·남은 실제 수용은 이 문서 상단을 따릅니다. 위 295개 시험과 네 조합·당시 ZIP 완료 proof, 별도 시험 프로세스 정리를 자동 종료의 수용 증거로 재사용하지 않습니다.

웹 에이전트별 기본 모델 입력·브라우저 저장·구성 복원·ZIP 반영과 생성 실행기의 모델 선택을 구현했습니다. 모델은 선택 사항이며 빈 값이면 필드를 생략해 기존 설정과 호환합니다. 제공자 CLI를 바꾸면 이전 모델 입력은 초기화합니다. 웹은 모델 ID만 저장하며 계정 사용 가능 여부나 실행 성공을 보장하지 않습니다.

`node workflow.mjs start` 한 명령 안에서 활성 A/B 각각의 모델을 묻습니다. Enter는 유지, `0`은 CLI 기본값, 목록 번호 또는 ID 입력은 새 세션에 적용합니다. 우선순위는 시작 선택 → 웹 저장값 → 공식 CLI 기본값입니다. `--model-a ID`·`--model-b ID`는 해당 담당의 질문을 생략하며 `default`는 웹 저장값도 이번 시작에서 해제합니다. `--no-model-prompt`와 비대화형 실행은 질문 없이 같은 우선순위를 적용하고 `--dry-run`은 조회·세션 시작 없이 계획만 출력합니다.

별도 시작 스크립트·모델 선택기 설치·전역 명령/PATH 등록은 추가하지 않았습니다. `node`는 런타임, `workflow.mjs`는 ZIP에 이미 있는 진입 파일, `start`는 시작 동작입니다. `doctor`·`context`는 같은 진입 파일의 점검·문서 읽기 보조 명령입니다. 시작 선택은 `project.json`과 전역 CLI 기본값을 수정하지 않으며, 담당별 선택을 원래 세션에 전달하고 실행 스냅샷에 보존합니다. 시작 때 관측한 모델과 이후 CLI에서 직접 바꾼 모델을 혼동하지 않으며 직접 모델 변경의 실시간 추적은 제공하지 않습니다.

개발 시험에는 네 페어의 A/B별 모델 전달, 기본값 초기화, 잘못된 옵션 거부, 선택 취소, 구성 불변성, 같은 실행 재개 시 선택 대조가 포함됩니다. 네 페어 실제 작업은 위 현재 proof로 확인했습니다. 아래 270개 시험과 Claude 2.1.296의 실행은 이 모델 선택 추가 전 검증 이력입니다.

## 2026-10-14 — 모델 선택 추가 전 다섯 MVP 기준 수용 이력

다음 내용은 첫 Claude 2.1.296 시험의 당시 판단·실패·보완·270개 시험 기록입니다. 이후 네 조합 검증 여부와 현재 남은 작업은 상단의 최신 기록을 우선합니다.

사용자가 다시 정한 MVP는 **웹에서 작업 방식·에이전트를 선택해 다운로드 → ZIP을 프로젝트 폴더에 해제 → 시작 명령으로 두 CLI에 문서·컨텍스트 전달 → 컨텍스트가 없으면 질문 → 선택한 방식대로 작업**입니다. 이 절의 범위를 이후 판단에 우선합니다. 웹 로그인·기록 서버·원격 요청·원격 답변·기기 동기화는 이 다섯 기준의 필수 조건이 아닙니다. 웹 기록은 선택 기능으로 유지하고, 프로젝트 템플릿·초기 애플리케이션 코드를 새로 만들지 않습니다.

| 사용자 기준 | 현재 구현·확인한 근거 | 아직 필요한 수용 확인 |
|---|---|---|
| 1. 웹에서 작업 방식·에이전트 선택 후 다운로드 | 정적 웹에서 방식·A/B의 역할/CLI·공통/개별 지침·프로젝트 문서를 설정하고 ZIP을 생성합니다. 백엔드 없는 하위 URL의 실제 브라우저에서 Claude/Claude·기본 담당 B 선택, 문서 반영, 다운로드와 API 요청 0회를 확인했습니다. | 최신 변경본의 배포 주소에서 받은 ZIP은 별도 대조 대상입니다. 로컬 웹 검증을 기존 Sites 게시 완료로 기록하지 않습니다. |
| 2. ZIP 압축 해제 후 프로젝트 폴더 진입 | ZIP은 `workflow.mjs`, `README-workflow.md`, `.workflow/`의 설정·문서·실행기를 담습니다. 최신 로컬 웹에서 내려받은 26개 파일을 `artifacts/mvp-five-live-20261014`에 해제하고 생성된 `doctor`의 필수 항목 통과를 확인했습니다. 초기 애플리케이션 소스를 넣지 않습니다. | 같은 이름의 기존 파일과 자동 병합하는 설치기는 없습니다. 기존 프로젝트 문서는 보존해야 합니다. |
| 3. 특정 명령으로 두 CLI에 프로젝트 문서·컨텍스트 전달 | 최신 ZIP의 `node workflow.mjs start`로 Claude A/B를 시작하고 두 `SessionStart`의 실제 PID 일치 및 공식 상태 조회의 양쪽 idle을 확인했습니다. 공개 응답에서 두 담당의 프로젝트·작업 방식·공통/개별 문서 읽기를 확인했습니다. | 두 담당이 UTF-8 읽기 명령 문제를 우회하려 임시 `reader.cjs`를 만들어 읽기 전용 시작 규칙을 위반했습니다. A의 다음 작업 질문도 기본 담당 B의 역할과 겹쳤습니다. 문서 전달은 확인됐으나 시작 전체는 미통과입니다. |
| 4. 프로젝트 컨텍스트가 없으면 에이전트가 질문 | 빈 값·공백·제목/미작성 안내뿐인 컨텍스트를 구분하고 기본 담당만 필요한 빈 부분을 묻도록 보강했습니다. 실제 B의 프로젝트 목적·범위·완료 조건·현재 상태 질문을 확인했고, 사용자가 B에 시험 요청을 입력한 뒤 B가 확정 컨텍스트와 요청 파일을 저장하여 새 run을 시작했습니다. 스냅샷 전달·resume 보존은 개발 회귀도 통과했습니다. | 첫 안내에서 B가 문맥 저장의 재확인을 예고한 부분과 A의 중복 작업 질문은 보완 대상입니다. 자동 인계 OFF의 새 요청 문서 재읽기는 실제 검증이 남았습니다. |
| 5. 이후 선택한 작업 방식에 맞춰 동작 | Claude/Claude 실제 실행 `mv7ie5wb-54e87c47`은 최초 A 결과 파싱 실패를 수정하고 같은 실행을 재시도하여 `completed`로 끝났습니다. 원래 A/B 세션에서 A 작성·B 독립 바이트 검증·기본 담당 B 완료 알림을 확인했습니다. 실패 및 최종 notice 모두 도구 호출 0회였습니다. | 최초 실패 없는 최종 ZIP 전체 흐름, Claude/Codex·Codex/Claude와 현재 Codex/Codex 변경본의 실기 회귀는 별도 확인 대상입니다. 이 한 페어의 완료를 네 페어 전체 완료로 확대하지 않습니다. |

**현재 판정: Claude/Claude의 기본 다섯 흐름은 수정 후 같은 실행의 재시도를 포함하여 실제 완료를 확인했습니다.** 웹 다운로드·ZIP 해제·두 세션의 문서 읽기·B의 질문/컨텍스트 저장·A 작업·B 독립 검증·완료 통지가 이어졌습니다. 최초 시작의 임시 읽기 파일 생성은 별도 미통과 이력이며 읽기 전용 보완 후 재검증 대상입니다. 모든 페어 또는 최종 ZIP의 처음부터 끝까지 무수정 수용을 완료한 것은 아닙니다.

**최종 개발 검증: 전체 270/270 통과, 실패·skip 0**([최종 시험 로그](../artifacts/mvp-five-final-tests.log)). context 명령과 결과 파서 수정을 모두 포함하며 TypeScript 검사·변경 모듈 ESLint·19개 파일 정적 export·`git diff --check`도 통과했습니다. Claude 전용 33/33과 앞선 전체 267/267·261/261은 해당 중간 검증 이력으로 구분합니다.

**Claude 준비 상태:** 사용자가 처음 연결한 것은 Claude 데스크톱 앱이었고, 이후 명시적으로 CLI 설치를 요청했습니다. 공식 설치 도구로 Claude Code **2.1.296**을 `C:\Users\user\.local\bin\claude.exe`에 설치하고 사용자 PATH에 등록했습니다. 사용자가 공식 로그인 흐름을 완료한 뒤 `auth status`의 `loggedIn:true`, `authMethod:claude.ai`를 확인했습니다. 앞선 개발용 바이너리의 `loggedIn:false`와 PATH 누락은 설치 전 진단 이력입니다. 데스크톱 앱 연결, CLI 로그인, 프로젝트 hook 등록, 실제 AI 작업 성공은 별개로 기록합니다.

**진행 중인 실제 시작 시험:** `http://localhost:4190/workflow/`의 브라우저에서 빈 컨텍스트·Claude/Claude·기본 담당 B·웹 기록 OFF를 선택해 26개 파일의 ZIP을 내려받았습니다. `artifacts/mvp-five-live-20261014`에 해제한 실행기의 `doctor` 필수 항목은 모두 통과했고 `start`로 A/B 실제 프로세스가 열렸습니다. 이후 두 `SessionStart`의 실제 PID와 공식 `claude agents --json`의 양쪽 idle을 확인했습니다. [실제 공개 응답](../artifacts/mvp-five-startup-public.json)에서 두 담당의 문서 읽기와 B의 질문을 확인했습니다. 이 파일은 공개 assistant 응답이며 비공개 추론이나 계정 토큰을 증거로 사용하지 않습니다.

**시작 실기 발견과 보완:** 두 담당이 복잡한 UTF-8 shell 읽기를 대신하려 임시 `reader.cjs`를 작성한 것은 읽기 전용 시작 규칙 위반입니다. A는 기본 담당이 아닌데 다음 작업을 요청했고 B는 답변 후 문맥 저장을 다시 확인하겠다고 안내했습니다. 별도 읽기 스크립트가 필요 없도록 `node workflow.mjs context --agent A|B [--workflow ID]`의 읽기 전용 ASCII-safe JSON 출력을 추가했습니다. 생성된 A/B 명령에서 자기 지침과 갱신된 공통 컨텍스트를 확인했고, 원래 A 대화에서도 실제 `context --agent A`를 실행하여 다섯 문서와 프로젝트 내용을 설명했습니다. 해당 진단에서 새 읽기 파일을 만들었다는 보고는 없었습니다. 이는 기존 A의 실제 명령 사용 근거이며, 보완된 최종 ZIP으로 새로운 두 세션의 처음부터 무변경 시작을 재검증한 것은 아닙니다.

**실제 작업 완료 — 수정 및 같은 실행 재시도 포함:** 사용자가 기본 담당 B에 시험 요청을 직접 입력했고 B가 `.workflow/PROJECT_CONTEXT.md`와 요청 파일을 저장하여 `run --detach`를 호출했습니다. 첫 A는 `acceptance.txt`를 작성·읽었지만 일반 문장 뒤 JSON을 붙인 최종 응답이 거부돼 실패했습니다. 파서를 수정한 뒤 같은 실행 `mv7ie5wb-54e87c47`을 재시도하여 `A failed → A completed → B completed`의 총 3회 시도로 완료했습니다. 처음 연 A `59ba94d2-88bd-4f42-a364-a846a673ab33`, B `d022b1c0-abec-4293-99a6-2952173d6f69` 세션을 유지했습니다. B는 파일을 수정하지 않고 UTF-8 24바이트, BOM 없음, LF 1개, 정확한 `workflow-context-shared` 한 줄을 독립 검사했습니다. 기본 담당 B에 최종 notice가 `delivered`, `toolCalls:0`으로 기록됐고 `cleanupRequired:false` 및 잠금 해제를 확인했습니다. [실행 상태](../artifacts/mvp-five-live-20261014/.workflow/runs/mv7ie5wb-54e87c47/state.json)와 [B 검증 결과](../artifacts/mvp-five-live-20261014/.workflow/runs/mv7ie5wb-54e87c47/attempt-003/validated-result.json)를 근거로 합니다. 최초 실패를 삭제하거나 첫 시도부터 통과한 것으로 기록하지 않습니다.

**최종 대조:** [기계 검증 근거](../artifacts/mvp-five-live-proof.json)는 완료 상태, 원래 두 native ID, 정확한 24바이트 파일, 세션 메타데이터/설정 해시와 원래 실행 스냅샷 해시 유지, 잠금 해제, B notice 도구 호출 0, 성공 receipt의 `nativeIdleConfirmed:true`, A/B context 출력의 ASCII·자기 지침·공유 문서를 확인합니다. A/B 창은 idle 상태로 사용자가 이어 쓸 수 있도록 유지했고 임시 정적 시험 서버는 종료했습니다. [웹 안내 화면](../artifacts/mvp-five-guide-ui.png)은 최종 정적 웹의 사용 안내를 보여 주며 CLI 시작 동작 자체의 증거는 아닙니다.

다음 우선순위는 ① 최종 ZIP의 새 두 세션에서 파일 생성 없는 시작·기본 담당 질문 역할 재검증 ② Claude/Codex·Codex/Claude 및 현재 Codex/Codex 변경본의 실기 회귀입니다. Claude/Claude의 재시도 완료·기존 A의 context 명령·최종 270개 시험은 확인된 결과로 유지합니다. 실제 원격 배포·선택 웹 기록은 이 핵심 흐름과 구분하며 사용자 심층 테스트는 기능 완료 후라는 방침을 유지합니다.

## 2026-10-14 — 모델 선택 전 준비 진단·방식 선택·Claude 종료 확인 이력

최신 사용자 요청에 따라 [15개 사용 시나리오](SCENARIOS.md)에 구현, 개발 시험, 과거 실제 AI 수용, 미구현/미검증을 구분했습니다. 로컬 Claude Code의 설치·로그인 준비는 개발 실기를 위한 환경 준비이며, 사용자 심층 테스트는 전체 기능 완료 후 진행한다는 방침을 유지합니다.

이번 추가 구현:

- 생성 ZIP의 `node workflow.mjs doctor [--workflow ID] [--json]`: 설정·문서·Node/OS/터미널·필요 CLI·버전·인증 상태를 읽기 전용으로 확인합니다. 자격증명 원문이나 다른 계정 정보는 출력하지 않습니다. 외부 진단 명령에는 10초/64KiB 한도를 적용합니다. 진단 통과는 실제 모델·승인·전체 인계 성공의 증거가 아닙니다.
- `start --workflow ID [--dry-run]`: 저장된 다른 작업 방식을 지정할 수 있고 원본 기본 설정·구성 해시는 바꾸지 않습니다. 실행 중 세션을 자동 재배정하는 기능은 아닙니다. 웹 사용 가이드에 진단을 추가하고 현재 지원하지 않는 `project` 권한 옵션은 새로 선택하지 못하도록 표시했습니다.
- Claude Stop hook은 완료 후보만 남깁니다. 공식 `claude agents --json`의 정확한 sessionId/PID/cwd/startedAt에 대해 초기 idle → 접수 후 busy → 최신 Stop 후보 후 idle을 확인하고, 잠금 안에서 같은 후보·소유권을 다시 대조한 뒤 완료합니다. 다른 Stop hook이 작업을 계속하거나 사용자가 다른 턴을 입력하면 섣불리 인계하지 않습니다. 조회는 비동기, 5초/1MiB 한도, 최소 500ms 간격, 단조 시계, 취소 가능입니다. 별도 모델 조회나 상주 중계 앱은 추가하지 않았습니다.
- Claude의 소유권/도구 시작 hook은 실패 시 차단합니다. 시작 기록 없는 도구 완료를 거부하고 알림에서 누락된 도구 사용도 계수합니다. 긴 진행의 순번을 단조 증가 값으로 관리하여 10,000개 보관 범위를 넘어서도 후속 전달을 계속하고 누락 범위를 표시합니다.

검증: **전체 250/250 통과, 실패·skip 0**, TypeScript `--noEmit --incremental false`, 변경 모듈 ESLint, `git diff --check`, 정적 export 19개 파일 통과. `artifacts/readiness-full-tests.log`가 이번 최종 전체 시험입니다. 병렬 Stop continuation, 상태 조회 중 소유권 변경, busy 미관측, 조회 실패, StopFailure, 시스템 시계 역행도 자동 회귀에 포함됩니다. 실제 Claude 모델은 사용하지 않았습니다.

실제 생성 실행기의 읽기 전용 smoke(`artifacts/readiness-smoke.json`)는 26개 생성 파일의 내용 불변을 확인했습니다. 이 진단 당시 작업 셸 PATH에는 Claude가 없었고, 개발용 공식 Claude 2.1.296은 `loggedIn:false`였습니다. 당시 PATH의 Codex `0.162.0-alpha.17.2`는 준비 검사의 최소 기준보다 낮아 실패로 표시됐습니다. 이는 이후 사용자가 연결했다고 알린 Claude 환경을 검사한 결과가 아닙니다. 비기본 방식의 start dry-run은 정확한 Codex/Codex 배정과 원래 기본 ID를 보존했습니다. 사용자 CLI 설치·로그인·설정 변경이나 AI 작업은 수행하지 않았습니다.

브라우저: 새 doctor 안내, 프로젝트 문서의 접근성 이름, 미지원 권한 옵션 비활성 표시를 확인했습니다. API 호출은 0회, 콘솔 오류는 없었습니다. 화면은 `artifacts/readiness-guide-ui.png`입니다. 시험용 서버·탭은 종료했습니다. 기존 Sites나 실제 GitHub/Cloudflare 계정으로 이번 변경을 게시하지 않았습니다.

남은 사항: Claude 실세션의 실제 inbox 수신·hook 부모 PID·공식 상태 발행·파일 작업·질문/답변·창 종료를 검증해야 합니다. 너무 빠른 턴에서 busy를 놓치면 보수적으로 완료를 거부할 수 있습니다. Claude 활성 작업의 확실한 취소와 macOS의 Windows와 동일한 창 종료 감시는 여전히 미완료입니다. 과거 웹 원격 요청·답변·유휴 전달·기기 동기화·알림은 선택 확장 범위이며 기본 웹 다운로드의 필수 조건으로 다시 넣지 않습니다.

## 2026-10-14 — 네 가지 조합과 범용 웹 연결의 초기 개발 이력

**같은 날 사용자 정정 반영:** 웹은 작업 방식·프로젝트 설정·에이전트 배정·문서를 내부에서 선택·작성하고 내려받는 정적 생성기입니다. 필수 웹 프로젝트 생성·로그인·CLI 연결을 기본 다운로드에서 제거했습니다. 별도 프로젝트 템플릿이나 초기 코드 구조는 추가하지 않습니다. GitHub Pages용 정적 패키지를 제공하고 웹 기록은 명시적 선택 기능으로 분리했습니다. 아래 일반 웹 서버·키 인증 구현은 선택 기록 기능에만 해당합니다.

개발 검증: `node --test tests/*.test.mjs` **206/206 통과, 실패·skip 0**. `tsc --noEmit`, Sites 빌드, Cloudflare dry-run, 정적 export도 통과했습니다. 백엔드 없는 `/workflow/` 하위 경로의 브라우저에서 문서 파일 선택 → Claude/Claude·기본 담당 B 선택 → ZIP 다운로드를 확인했습니다. 해당 서버의 **API 요청은 0회**였고 실제 다운로드 ZIP은 24개 파일, `reporting` 없음, 선택 문서 보존, `package.json` 등 프로젝트 초기 코드 없음으로 확인했습니다. 로컬 증거는 `artifacts/final-tests.log`, `artifacts/static-ui-requests.json`, `artifacts/static-builder-ui.png`입니다. artifacts는 Git에 포함되지 않습니다.

추가 회귀 검증으로 기존 구성에 웹 연결 정보가 있어도 기본 다운로드에서는 제거하고 설정·문서는 유지하는 것을 확인했습니다. 이 추가 테스트와 관련 정적 패키지 테스트 21/21도 통과했습니다. 검증용 웹 서버는 종료했으며 화면·ZIP 증거는 artifacts에 보존했습니다.

새 배포 파일은 `dist-static/`입니다. 기존 테스트용 Sites의 원격 소스 열기는 TLS 연결 종료 오류로 실패해 **이번 수정은 아직 그 사이트에 게시하지 않았습니다.** private 접근이나 기존 배포는 바꾸지 않았습니다. GitHub/Cloudflare 실계정 게시도 하지 않았습니다.

이번 변경은 **구현·개발 검증 완료 범위와 실제 CLI 검증 대기 범위를 구분**합니다. 아래 2026-10-11 수용 이력은 기존 Codex/Codex에만 적용하며 새 Claude 조합이나 새 PC의 시험 결과로 재사용하지 않습니다. 사용자 심층 테스트는 전체 기능 완료 후에 진행한다는 방침을 유지합니다.

- 공통 실행기는 네 가지 CLI 페어와 A/B 단독 구성, 기본 담당·단계 담당의 독립 선택을 지원합니다. Claude도 별도 `-p` 작업 대신 시작한 공식 대화의 inbox로 전달합니다. 질문은 같은 run과 스냅샷으로 재개하고 결과는 기본 담당에게 전달합니다.
- Claude는 공식 `2.1.296` 패키지 무결성·버전을 확인했습니다. 공식 named pipe 메시지와 nonce·prompt hash·UserPromptSubmit·MessageDisplay·Stop hook receipt를 함께 사용하며 socket close를 완료로 간주하지 않습니다. 실제 도구 거부·중단·미종료 도구·background task가 있으면 다음 단계로 넘어가지 않습니다. 활성 작업 종료를 증명할 수 없을 때 잠금을 유지합니다.
- 단계와 결과 알림에서 두 제공자의 모든 활성 담당 창을 함께 확인합니다. 한쪽 창이 닫히면 현재 작업에 중단을 전달하며 사용자 작업을 임의 종료하지 않습니다. 두 CLI 모두 기존 `configured` 권한만 사용합니다.
- 웹 기록은 관리형 Codex MCP / 독립 OAuth MCP / 일반 HTTPS API로 분리했습니다. 일반 HTTPS는 모든 페어에서 Codex나 외부 OAuth 앱 없이 프로젝트 키로 저장합니다. 첫 ACK 확인, durable outbox, UUID 재전송, 소유권·프로젝트·목적지 검사를 유지합니다.
- 일반 Node HTTP + SQLite와 Cloudflare 로컬 Worker + D1에서 로그인·프로젝트 생성·키 발급·실제 생성 reporter 전송·중복 ACK·기록 조회·키 폐기를 확인했습니다. 브라우저에서 로그인·타임라인·연결 관리 화면도 확인했습니다. 배포 방법은 [DEPLOYMENT.md](DEPLOYMENT.md)입니다.

**남은 실제 검증:** 이 절의 개발 진단 당시 확인한 공식 Claude 바이너리는 `auth status`에서 `loggedIn:false`를 반환했습니다. 이후 사용자는 Claude 연결을 완료했다고 알렸으며 해당 환경의 확인 상태는 위 최신 수용 기준 절을 따릅니다. Claude가 포함된 세 페어의 실제 AI 파일 작업·기존 CLI 화면·권한 거부·질문/답변 종단 시험은 아직 완료하지 않았습니다. Claude의 다른 Stop hook이 응답을 계속하게 하는 설정, macOS도 실기 미검증입니다. 테스트용 private Sites에는 등록 외부 OAuth 앱이 없으므로 Claude/Claude의 해당 Sites 실인증은 차단 상태입니다. Node/Cloudflare 일반 HTTPS 경로는 이 제약과 별개이며 기본 MVP의 완료를 이 선택 Sites 인증에 종속시키지 않습니다.

Cloudflare **실계정 원격 배포는 하지 않았습니다.** 로컬 Worker/D1와 배포 dry-run만 검증했습니다. 전체 기능 완료나 모든 페어의 실제 수용 완료로 표시하지 않습니다. 우선순위는 위 최신 준비 진단·시나리오 인계를 따릅니다. 사용자 심층 테스트를 중간에 요구하지 않습니다.

## 2026-10-11 — 기존 Codex/Codex 수용 이력

최종 갱신: 2026-10-11 · **MVP 0.3 — Windows + 공식 Codex/Codex 실제 수용 완료**

현재 요구와 구현 기준은 아래 0.3 기록입니다. 뒤의 0.2 기록은 당시 배포·실험 근거로 보존하며 현재 실행 구조와 혼동하지 않습니다. 실제 시험 환경은 Windows이며, 사용한 Codex 버전은 시험별로 구분합니다.

현재 정상 실행 **`mv38y5hi-906d56c4`는 완료**됐습니다. 같은 A/B native 대화에서 A 구현 → B 독립 검증·질문 → 사용자 답변 → B 수정 요청 → A 수정 → B 재검증까지 5개 단계 시도와 답변 1개로 이어졌으며, 최종 독립 테스트는 19개 통과로 기록됐습니다. [웹 완료 기록](../artifacts/goal-acceptance/lifecycle-restart-20261011/web-completed.json)은 `completed`, 이벤트 83개·`lastCursor: 87`입니다. **Windows + 공식 Codex `0.163.0-alpha.5` 두 담당의 필수 수용 흐름을 완료했습니다.** 공식 native 중단의 실패 처리·웹 표시와 활성 실행 중 유효 새 run의 중복 거절을 확인했습니다. **두 CLI의 완료 표시는 사용자 첨부 화면으로, 완료와 중단·실패 표시는 사용자의 명시적 답변으로 확인했습니다.** 완료 사진의 실행은 `mv3a1ihk-96789071`이며 main 실행 `mv38y5hi-906d56c4`의 최종 화면을 직접 촬영한 것은 아닙니다. [독립 최종 대조](../artifacts/goal-acceptance/lifecycle-restart-20261011/acceptance-lifecycle-review.json)는 30개 점검을 통과했습니다. 웹 최종 83개 기록·19개 테스트 통과·A 통보는 실제 화면과 새로고침 후 보존까지 확인했습니다.

[최종 요구사항 감사](../artifacts/goal-acceptance/final-requirements-audit.json)에 최초 필수 흐름 1–10, 추가 실기, 구조 제약, 사용법과 최종 사용자 화면 확인을 연결했습니다. 모든 실제 시험 실행은 종료됐으며 필수 확인 대기는 없습니다.

### 정상 작업 흐름에서 확인한 범위

| 요구 | 현재 근거와 범위 |
|---|---|
| 같은 CLI 대화의 작업·수정 인계 | 로컬 실행 상태의 A/B UUID와 PID는 재시작 때 열린 두 대화와 일치합니다. 단계 결과는 `A done → B needs_input → 답변 후 B revise → A done → B done`이며 실행 ID를 바꾸지 않았습니다. |
| 질문·답변·같은 실행 재개 | B의 입력 정책 질문에서 멈추고 답변 1개를 받은 뒤 유한한 primitive number만 허용하고 잘못된 입력을 `TypeError`로 거부하도록 A가 수정했습니다. 최종 B 테스트 기록은 19개 통과·0 실패입니다. |
| 두 창의 실제 작업 표시 | [사용자 확인](../artifacts/goal-acceptance/lifecycle-restart-20261011/user-work-visibility.json)은 현재 실행의 두 CLI에서 구현·검증·질문이 보임을 확인합니다. 자동 screenshot 근거가 아니며, 그 후의 최종 완료·실패 메시지 표시까지 확인한 것은 아닙니다. |
| 웹의 같은 실행 기록 | [실제 MCP 완료 조회](../artifacts/goal-acceptance/lifecycle-restart-20261011/web-completed.json)는 질문·답변·수정 인계·완료 등 83개 이벤트와 cursor 87을 기록합니다. root는 CUA에서 전경 자동 갱신 61개까지 증가를 확인했고, 페이지 새로고침 → 작업 기록 → 같은 완료 실행 선택 후 83개 기록·B 테스트 19개 통과·작업 완료·A 통보를 확인했습니다. [실제 완료 화면](../artifacts/goal-acceptance/lifecycle-restart-20261011/web-completed.jpg)을 저장했습니다. 백그라운드 polling 중단은 코드의 의도된 동작이며 전경 복귀 시 갱신됩니다. |
| 독립 최종 대조 | [30개 확인](../artifacts/goal-acceptance/lifecycle-restart-20261011/acceptance-lifecycle-review.json): 실제 단계별 테스트 3/3/3/19/19 통과, 답변·snapshot hash, 원본 ZIP 75개 파일 불변, 공개 웹 이벤트만 전송, outbox 0, main lock 해제. 실행기 부재는 확인했지만 OS exit code 자체는 이 독립 검사에서 포착하지 않았습니다. |
| 두 창의 완료 표시 | [첨부 화면 검증](../artifacts/goal-acceptance/user-cli-completion-20261011/verification.json)에서 root가 [B 화면](../artifacts/goal-acceptance/user-cli-completion-20261011/cli-b-completed.png)의 실제 파일 읽기·`node --test add.test.mjs`·done·19개 통과/0 실패와 [A 화면](../artifacts/goal-acceptance/user-cli-completion-20261011/cli-a-completed.png)의 실행 `mv3a1ihk-96789071` completed notice·B 19개 통과·한국어 완료 메시지를 직접 확인했습니다. 사진은 유효 중복 시험의 원래 실행 완료이며 main `mv38y5hi-906d56c4`의 최종 사진으로 재사용하지 않습니다. B의 45초 관찰은 정상 종료·중단되지 않음으로 표시되어 실패 화면 증거도 아닙니다. |
| 최초 요청 대화로 결과 전달 | 로컬 상태에 B 질문과 최종 결과의 A native notice가 각각 `delivered`, 도구 호출 0회로 기록됐습니다. 이는 공식 프로토콜 전달 근거이며 최종 화면 픽셀 확인과 구분합니다. |
| 실패·중복 실행 | 아래 별도 실제 시험에서 소유 B 턴의 공식 interrupt 1회에 따른 실패·웹 보존과, 활성 A 작업 중 같은 유효 run 명령의 중복 거절을 확인했습니다. 프로토콜·웹 근거, 완료 첨부 사진, 완료·실패의 명시적 사용자 확인을 각각 구분합니다. |

[최종 화면 확인 기록](../artifacts/goal-acceptance/user-cli-completion-20261011/verification.json)의 질문은 같은 A/B 창에서 정상 19개 테스트 완료와 실패 실행 `mv39x60w-e9d0c89e`의 A 실패 안내·B 중단 표시가 보이는지였습니다. 사용자는 **“완료와 중단·실패 모두 보임”**이라고 답했습니다. 실패의 실제 CLI 표시 근거는 이 명시적 답변이며, 정상 완료 사진으로 실패를 증명하지 않습니다. 이전 user-work-visibility의 구현·검증·질문 범위도 그대로 유지합니다.

첨부 화면에서는 구조화 결과의 raw JSON과 문자열 안의 이스케이프된 줄바꿈이 그대로 보이는 UX도 관찰됐습니다. 완료 전달의 실제 표시 근거와 읽기 편의는 구분하며, 이 관찰만으로 코드 변경·새 실행 범위를 추가하지 않습니다.

### 실제 실패와 중복 실행 검증

- **중단 실패:** [검증 기록](../artifacts/goal-acceptance/failure-interruption-live-1791689924699/verification.json)의 실행 `mv39x60w-e9d0c89e`에서 소유 B 턴 `01a1290b-24cf-76f0-8dde-6c83ef22e0f6`이 공식적으로 진행 중임을 확인한 뒤 interrupt를 정확히 1회 요청했습니다. B와 실행은 실패 처리됐고 기존 A 대화에 notice가 `delivered`·도구 호출 0회로 전달됐습니다. 실행기 종료·run.lock 해제·미전송 이벤트 0·보호 대상 파일과 설정 불변을 확인했습니다. 다른 세션은 중단하지 않았습니다. [독립 재검토](../artifacts/goal-acceptance/failure-interruption-live-1791689924699/independent-review.json)도 로컬 14개·remote 7개를 통과했습니다. B의 완료된 thread 기록에 items가 없어 진행 중 하위 셸 명령의 종료·정리까지 실증한 것은 아닙니다.
- **실패 웹 보존:** [실제 서버 조회](../artifacts/goal-acceptance/failure-interruption-live-1791689924699/remote-read.json)와 root의 [새로고침 후 AX 확인](../artifacts/goal-acceptance/failure-interruption-live-1791689924699/web-failure-after-reload.txt), [실제 화면](../artifacts/goal-acceptance/failure-interruption-live-1791689924699/web-failure.jpg)에서 같은 실행의 `failed`·18개 기록·review interrupted·run_failed·A 통보 상태를 확인했습니다. 이 화면은 브라우저 증거이며 native CLI 화면 확인과 구분합니다.
- **유효한 새 run 중복 거절:** [실제 검증](../artifacts/goal-acceptance/valid-duplicate-live-1791690127528/verification.json)의 `mv3a1ihk-96789071`에서 A native 턴 `inProgress`·실행 상태 `running`·살아 있는 잠금 소유자를 확인한 뒤 같은 유효 `run --request-file … --workflow flow-1f1f7dd6 --detach` 명령을 1회 더 호출했습니다. exit 1·reporting preflight lock 거절, 추가 run 0·native 턴 0을 확인했습니다. 이는 웹 보고가 켜진 실제 CLI 진입의 중복 방지이며 뒤쪽 workflow `run.lock` 경합을 별도로 시험한 것은 아닙니다. 이번 중복 시험의 interrupt는 0회입니다. 원래 A/B 실행은 각각 19개 테스트를 통과하고 정상 완료했으며 A notice 전달·실행기 종료·잠금 해제·outbox 0·기존 실행 상태와 보호 파일 불변을 확인했습니다. [서버 조회](../artifacts/goal-acceptance/valid-duplicate-live-1791690127528/remote-read.json)도 `completed`·cursor 175를 기록합니다. [독립 재검토](../artifacts/goal-acceptance/valid-duplicate-live-1791690127528/independent-review.json)는 로컬 19개·remote 7개를 통과했습니다.
- 앞선 `mv39mlbi-a3a07e99`는 안전한 중단 조건을 만족하지 않아 interrupt 0회로 정상 종료됐으므로 실패 증거가 아닙니다. 그 동안 completed run에 보낸 resume 거절도 본래 유효하지 않은 요청이라 위 유효 run 중복 시험의 대체 근거로 쓰지 않습니다. [완료 직후 잠금 관찰](../artifacts/goal-acceptance/lifecycle-restart-20261011/duplicate-completion-lock.json)의 `attempted: false` 역시 차단 시험이 아닙니다.
- 완료 표시는 첨부 사진으로, 완료·실패의 두 CLI 실제 표시는 위 명시적 사용자 답변으로 확인해 마지막 필수 확인을 마쳤습니다. 실제 권한 거부·timeout·창 닫기·통신 장애의 모든 변형을 확인했다고 일반화하지 않습니다. 이번 필수 실패 사례는 공식 native interrupt로 검증했습니다.

기존 독립 검토의 human confirmation pending은 당시 시점의 기록입니다. 최신 [사용자 완료·실패 확인](../artifacts/goal-acceptance/user-cli-completion-20261011/verification.json)으로 해소됐으며 원래 증거 파일의 역사 기록을 덮어쓰지 않습니다.

### 2026-10-11 재시작과 새 작업 요청 — 당시 이력

- **이전 승인은 종료됐습니다.** 사용자가 기존 `resume mv2rjk5k-2b3400f5 --retry --detach`를 승인한 뒤 정확한 pending 요청 replay를 대조하고 `accept`를 1회만 보냈습니다. [승인 1회 기록](../artifacts/goal-acceptance/one-time-approval.json). 재시도는 [공식 native 명령 결과](../artifacts/goal-acceptance/one-time-approval-native-result.json)에서 exit 1·failed, 해당 턴 완료·thread idle을 확인했고 [실제 실패 로그](../artifacts/goal-native/isolated-1791657741920/.workflow/runtime/detached/1791687205168-989838e1.log)는 `Visible Codex window missing for A. Run the startup command first.`입니다. 이 승인 건은 현재 pending이 아닙니다.
- 이전 wrapper PID가 실제로 없어 같은 원본 ZIP `(2)` 외부 폴더 `C:\Users\hyunseop\Developer\workflow-studio-acceptance-lifecycle-20261011`에서 시작을 1회 다시 수행했습니다. [재시작 기록](../artifacts/goal-acceptance/lifecycle-restart-20261011/startup-evidence.json)의 A는 PID `10772`·thread `01a128e2-406a-7352-8f92-9f993003573a`, B는 PID `42748`·thread `01a128e2-4604-7821-a738-ee7c7b79c430`입니다.
- A의 첫 준비 턴은 `usageLimitExceeded`, B는 완료였습니다. 공식 [계정 상태 조회](../artifacts/goal-acceptance/lifecycle-restart-20261011/account-status.json)의 `ordinaryUsageAllowed: true`를 확인한 뒤 같은 설정으로 A의 문서 읽기를 1회만 재시도해 [완료·idle](../artifacts/goal-acceptance/lifecycle-restart-20261011/startup-retry/turn.json)을 확인했습니다. 계정·모델·권한 설정 변경이나 사용량 제한 우회는 없었습니다.
- 이후 종합 개발 요청을 새 A 대화에 전달했고 같은 A의 작업 턴으로 실행이 이어졌습니다. [사용자의 “두 창 모두 안내가 보임” 확인](../artifacts/goal-acceptance/lifecycle-startup/user-visual-confirmation.json)은 **재시작 전 초기 창**에만 적용됩니다. 새 창은 Sky에서 대상으로 잡히지 않아 픽셀을 확인하지 못했습니다. 이 초기 관찰 당시에는 새 창 표시·실제 구현·자동 인계·질문 재개가 미검증이었습니다. 이후 정상 실행과 사용자 확인 결과는 상단 기록을 따릅니다.
- [2026-10-11T03:06:43Z 읽기 전용 재조회](../artifacts/goal-acceptance/lifecycle-restart-20261011/before-start-approval.json)에서도 A의 새 요청 턴은 `waitingOnApproval`, B는 초기 턴 완료·idle이었습니다. root는 같은 시점에 PID `10772`·`42748`의 생존, 요청 파일·runs·add.mjs 부재를 확인했습니다. 배포 웹 새 탭과 실제 MCP 조회에는 기존 연결 시험 이벤트 2개만 보존됐고 새 개발 이벤트는 없었습니다. 이 조회 당시에는 새 승인 질문에 답이 없었고, 이후 사용자의 1회 승인을 접수했습니다.

- `2026-10-11T03:11:31Z`에 요청 생성·실행 명령이 exit 0으로 완료되어 실행 `mv38y5hi-906d56c4`, detached PID `6788`이 시작됐습니다. [시작 명령 관찰](../artifacts/goal-acceptance/lifecycle-restart-20261011/start-command-approval.json)과 [시작 후 공식 조회](../artifacts/goal-acceptance/lifecycle-restart-20261011/after-start-approval-check.json)에서 기존 A 대화의 작업 턴 `01a128f1-e605-7630-b76d-6af04d5e42cd`를 확인했습니다. 요청 파일의 UTF-8 내용도 원문과 일치했습니다. 이는 실행 시작 확인이며 완료가 아닙니다.
- **이번 시작 명령에 root가 accept를 발행했다고 기록하지 않습니다.** 관찰 도구의 stdin이 닫혀 직접 응답을 보내지 못했고 그 사이 공식 명령이 완료됐습니다. 두 관찰 기록의 `approvalResponsesSent`는 모두 0입니다. [추가 관찰](../artifacts/goal-acceptance/lifecycle-restart-20261011/start-command-approval-once.json)에서도 대상이 이미 완료되어 재전송하지 않았습니다. 이전 실패 실행에서 보낸 accept 1회와 구분합니다.
- [실제 웹 MCP 조회](../artifacts/goal-acceptance/lifecycle-restart-20261011/web-running.json)는 이 실행의 이벤트 10개·`lastCursor: 14`·`running`을 반환했습니다. root는 CUA로 배포 웹에서 같은 실행을 선택해 A build 진행·승인 필요 문구·공개 진행 10개를 확인했고, 페이지를 새로고침한 뒤 작업 기록 탭에 다시 들어가 같은 실행·10개 기록·승인 문구가 보존됨을 확인했습니다. **실제 실행기의 초기 진행 자동 전송·웹 표시·새로고침 후 보존까지 부분 확인**했습니다. 이 초기 조회 당시 B 기록은 없었고 파일 구현·B 인계·질문·답변 재개·완료는 미확인이었습니다. 이후 결과는 상단 정상 작업 기록을 따릅니다. 웹 화면 확인은 root의 CUA 관찰이며 JSON 조회만으로 화면 검증을 대신하지 않습니다.

## 0.3 현재 구현 범위

웹에서 작업 방식과 A/B 역할·개별 지침·CLI를 독립 설정하고 ZIP을 받는 흐름을 유지하면서, **실제로 열린 공식 Codex 대화와 단계 실행을 연결하고 공개 진행·질문·결과를 웹 기록에 보존하는 기능**을 구현했습니다. A/B는 고정 역할이 아니며 단독 작업과 명시적 실행 그래프도 유지합니다.

- 시작 명령은 `node workflow.mjs start`입니다. 각 담당은 문서와 기존 상태를 먼저 읽고, 기본 대화 담당만 다음 할 일을 묻습니다. 시작만으로 구현·테스트·검토를 실행하지 않습니다.
- Codex는 프로젝트용 공식 app-server와 처음 연 A/B native 대화를 연결합니다. CLI 내부에서 `run`·`resume`을 호출할 때는 `--detach`로 실행 ID를 받은 뒤 현재 턴을 끝내야 같은 담당 대화가 작업 단계를 받을 수 있습니다. 키 입력 자동화로 다른 창을 조작하는 방식은 아닙니다.
- Claude의 요청별 별도 작업 세션 경로는 남아 있지만 최초 대화형 창과 실제 단계 실행을 연결하는 기능은 미완료입니다. Windows + Codex 두 담당을 우선 검증합니다.
- 웹 설정은 localStorage와 JSON 백업을 유지합니다. 로그인 후 ZIP 다운로드 시 사용자별 프로젝트 기록 공간을 만들고, 실행 기록은 서버 D1에 보존하는 API·조회 화면·관리형 MCP 경로를 구현했습니다. 배포 사이트의 실제 ZIP과 D1 프로젝트 ID 생성, 공식 broker 연결 및 도구 발견, 별도 연결 시험의 실제 MCP 호출·이벤트 저장·웹 새로고침 후 보존을 확인했습니다. 실제 개발 실행의 질문·답변·수정 인계·완료까지 웹 자동 전송을 확인했습니다. 초기 진행의 새로고침 보존과 전경 자동 갱신도 확인했고 최종 화면·실패 시험의 확인 범위는 상단을 따릅니다.
- ZIP의 실행기는 요청을 처리하는 동안 동작합니다. 별도 설치할 자체 로컬 연결 앱이나 상주 중계 서버는 없으며 공식 Codex app-server는 공식 CLI 세션을 담당합니다. 공식 프로세스의 종료·재연결 수명도 실제 수용 시험에 포함합니다.
- native Codex는 `configured`로 기존 권한을 유지합니다. `project`는 같은 대화의 후속 턴까지 권한을 바꾸며 안전한 단계 후 복원 경로를 확인하지 못했으므로 현재 명시적으로 거부합니다. 조용히 다른 모드로 바꾸거나 승인·sandbox를 우회하지 않습니다.
- 이번 0.3의 웹 기능은 **실행 기록 전송·조회**입니다. 웹에서 새 작업을 내리거나 유휴 CLI를 깨우고 질문에 원격 답변하는 기능은 후속 제품 요구로 남아 있습니다.

## 추가 접근 검증 — 서버 수정 배포·실제 재검증

없는 프로젝트를 실제 MCP로 조회할 때 업무 오류가 `McpServerError: Session terminated`·코드 `32600`으로 표시되는 문제를 수정해 **서버 `f54ffb3`로 배포하고 같은 요청을 실제 재검증했습니다.** 알려진 업무 오류는 HTTP 200의 MCP 도구 결과 `isError: true`로 전달하며 인증·origin 거부는 기존 HTTP 403을 유지합니다. 수정본은 [전체 자동 시험 104/104](../artifacts/goal-acceptance/tests-mcp-errors.txt), 해당 저장소 시험 13개, TypeScript 검사·빌드·독립 코드 검토를 통과했습니다. `664f7560`·100개 시험은 ZIP `(2)`를 받은 이전 서버 배포의 검증 이력입니다.

| 실제 검사 | 결과·한계 |
|---|---|
| 비로그인 읽기 | [익명 GET 증거](../artifacts/goal-acceptance/anonymous-read-check.json)의 3회 요청은 모두 HTTP 401입니다. 기록 JSON·알려진 이벤트 본문은 관측되지 않았습니다. 요청 식별자가 로그인 반환 URL과 script에 포함돼 엄격한 모든 내용의 무노출까지 단정하지 않습니다. 소유자 전용 사이트의 익명 차단 근거이며 다른 로그인 사용자의 소유권 격리 증거는 아닙니다. 응답 원문·토큰·쿠키는 저장하지 않았습니다. |
| 최신 ZIP의 정상 MCP 조회 | [실제 대조 조회](../artifacts/goal-acceptance/latest-mcp-control-read.json)에서 ZIP `(2)`의 기존 A native 연결로 연결 시험 실행 `mcp-connection-check-1791658543270`의 이벤트 2개를 읽었습니다. `isError: false`이며 새 모델 턴·승인 응답·이벤트 쓰기는 없었습니다. 개발 실행기의 자동 보고 성공을 뜻하지 않습니다. |
| 없는 프로젝트 조회 | [오류 재현](../artifacts/goal-acceptance/missing-project-read-check.json)은 생성하지 않은 새 프로젝트 UUID에 대한 인증된 읽기 요청입니다. 기대한 프로젝트 오류 대신 `Session terminated`가 반환됐습니다. 같은 연결의 정상 프로젝트 조회는 위와 같이 성공했으므로 이를 실제 사용자 세션 종료나 정상 NOT_FOUND 처리로 기록하지 않습니다. 다른 사용자의 프로젝트로 시험한 것도 아닙니다. |
| 수정 배포 후 같은 요청 | [실제 재검증](../artifacts/goal-acceptance/missing-project-read-check-after.json)에서 같은 미생성 UUID가 `NOT_FOUND`·`Project was not found.`·구조화 오류 `status: 404`로 반환됐고 `expectedDomainFailure: true`입니다. `Session terminated` 오표시는 사라졌습니다. 여기의 404는 도구 결과 안의 업무 오류 상태이며 MCP HTTP 전송의 세션 종료 응답으로 처리하지 않습니다. |
| 오류 이후 정상 조회 | [배포 후 대조 조회](../artifacts/goal-acceptance/latest-mcp-control-read-after.json)가 같은 기존 연결 시험 이벤트 2개를 `isError: false`로 반환했습니다. 새 모델 턴·승인 응답·이벤트 쓰기 없이 기존 연결로 확인했습니다. |

이 절은 재시작 전 서버 수정·검증 이력입니다. 당시 root가 `664f7560`→`f54ffb3`의 `public/` 차이가 없음을 Git diff exit 0으로 확인했으므로 `workflow-studio-acceptance-lifecycle-20261011`의 원본 ZIP `(2)`와 그때 열린 A/B 창을 그대로 사용했습니다. 그 서버 검증 동안에는 새 CLI를 열거나 기존 승인 대기에 답하지 않았습니다. 이후의 1회 승인 처리·창 재시작·신규 승인 대기는 상단 기록을 따릅니다. 접근 검증과 오류 수정은 실제 개발·자동 웹 보고 전체 E2E를 대신하지 않습니다.

[배포·검증 메타데이터](../artifacts/goal-acceptance/mcp-errors-deployment.json)에 서버 커밋·배포 상태·104개 시험·빌드·ZIP 파일 무변경과 실제 재검증 파일을 연결했습니다. 당시 재검증 후에도 root는 A/B 각 초기 턴 1개 완료·idle 유지 상태를 확인했습니다.

## 0.3에서 확인한 사실

2026-10-11 검증 담당(root)이 다음을 확인했습니다. 자동 시험·로컬 UI·실제 CLI 실험·배포는 서로 다른 증거입니다.

| 항목 | 확인 결과와 범위 |
|---|---|
| 자동 테스트 | 현재 서버 배포 `f54ffb3ac39346b548af2718def43160ad8be07a`에서 [전체 **104/104 통과**](../artifacts/goal-acceptance/tests-mcp-errors.txt), 해당 저장소 시험 13개·TypeScript 검사·빌드 통과. ZIP `(2)` 배포 당시 `664f7560`의 [100개 시험](../artifacts/goal-acceptance/tests-latest.txt)과 앞선 `1774d360`의 91개 시험은 이전 이력입니다. 자동 시험은 실제 AI·TUI 수용 시험의 통과를 뜻하지 않습니다. |
| 로컬 빌드·저장소 | TypeScript 검사, Vite 빌드와 로컬 D1 마이그레이션 성공. 운영 D1 마이그레이션이나 배포 성공의 증거는 아닙니다. |
| 로컬 브라우저 | CUA로 공식 starter의 로컬 로그인 → 실제 ZIP 다운로드 → 사용자 프로젝트 기록 공간 조회를 확인했습니다. 기록 공간에는 아직 실제 실행 이벤트가 없습니다. 로컬 시험 인증을 배포 OAuth 인증 성공으로 보고하지 않습니다. |
| native 실제 파일 작업 | `artifacts/goal-native/isolated-1791657741920`, 실행 `mv2qx7cd-4a425332`가 `completed`로 끝났습니다. 공식 Codex `0.163.0-alpha.5`의 시작 시 A/B native UUID를 각각 그대로 사용했습니다. A가 `add.mjs`와 테스트 파일을 작성하고 실제 테스트 3/3, 자동 인계받은 B가 파일을 독립 검토하고 테스트 재실행 3/3을 통과했습니다. `verification.json`뿐 아니라 각 `native-events.jsonl`의 실제 명령 완료·exit 0·출력을 대조했습니다. 웹 보고는 꺼져 있었으므로 웹 통합 증거는 아닙니다. |
| 초기 native 프로토콜 실험 | `artifacts/goal-native/fixture-1791656632219`는 코드 텍스트 생성과 B 검토까지만 확인한 앞선 부분 증거로 보존합니다. 위 실제 파일 작업 시험과 구분합니다. |
| 배포·배포 브라우저 | 현재 서버는 0.3 커밋 `f54ffb3ac39346b548af2718def43160ad8be07a`, `succeeded`·`has_mcp: true`이며 기존 URL·소유자 전용 접근을 유지했습니다. ZIP `(2)`는 앞선 `664f7560` 배포 웹에서 내려받았고 75개 파일 대조·외부 Git 폴더의 실제 초기 읽기·대기를 확인했습니다. 서버 수정의 `public/` 변경이 없어 기존 ZIP과 창을 유지합니다. 화면 픽셀·자연어 개발·자동 웹 보고 전체 E2E 성공은 아닙니다. |
| 관리형 MCP 도구 발견 | 공식 `plugin/read`·`app/installed` 경로를 확인한 뒤 `site-tools.json`에서 `codex_apps`의 `connected` 상태와 `workflow_studio.workflow_record_events`·`workflow_studio.workflow_get_run` 두 broker 도구를 발견했습니다. 이후 실제 호출 결과는 아래 연결 시험으로 구분합니다. |
| 실제 MCP 저장·웹 보존 | 연결 전용 실행 `mcp-connection-check-1791658543270`에서 공식 native `mcpServer/tool/call`로 `run_started`·`run_completed`를 전송해 각 1건의 ACK를 받았습니다. 실제 조회 도구가 같은 projectId·runId의 두 이벤트와 `completed`를 반환했습니다. root는 CUA로 동일 배포 웹의 두 이벤트 표시 및 새로고침 후 작업 기록 탭에 재진입해 정확한 완료 문구가 남아 있음을 확인했습니다. 이 시험은 AI 개발 작업을 실행하지 않았습니다. |
| 남은 통합 확인 | 이후 실제 ZIP의 정상 작업·질문/답변·수정 재인계·웹 완료·중단 실패·유효 중복 거절까지 확인했습니다. 필수 흐름은 수용 완료했습니다. 완료 사진은 `mv3a1ihk-96789071`, 실패 화면은 `mv39x60w-e9d0c89e`에 대한 명시적 사용자 답변으로 확인했고 범위를 섞지 않습니다. 초기의 별도 파일 작업·MCP 연결 시험과 이후 통합 실기는 구분합니다. |

### ZIP `(2)`의 CLI 보강 — 초기 읽기 확인, 작업 실기 대기

Windows native 실행은 요청을 처리하는 동안에만 A/B의 프로세스 시작 시각과 handle을 감시하도록 보강했습니다. 필요한 창이 사라지면 해당 실행기가 소유한 정확한 턴만 중단하고 숨은 대화에서 작업을 계속하지 않습니다. 종료와 완료가 동시에 발생한 경우 및 감시 helper 종료를 확인하지 못한 경우를 성공으로 처리하지 않도록 했습니다. 이 보강은 ZIP `(2)` 배포 당시 100개 및 현재 104개 자동 시험에 포함되며 실제 CLI 창을 닫는 수용 시험은 아직 하지 않았습니다.

[감시 실기 probe](../artifacts/goal-acceptance/window-monitor/verification.json)는 시험이 소유한 임시 Node 자식의 종료를 **258ms**에 `NATIVE_WINDOW_CLOSED`로 감지했고 자식 exit 0·종료 후 확인 오류를 기록했습니다. root는 helper 정리와 시험 종료도 확인했습니다. 이는 Windows 관찰 기능의 실제 동작 근거이며 공식 Codex 창을 닫았을 때의 전체 중단·복구 성공 근거는 아닙니다. 기존 사용자 창과 승인 대기는 건드리지 않았습니다.

시작 지침의 한국어 문서 읽기·프로젝트 언어 응답 보강은 배포된 ZIP `(2)`에 포함됐습니다. 외부 Git 시험 폴더의 실제 초기 턴에서 A/B 모두 첫 START 문서부터 Node UTF-8/ASCII escape 읽기를 사용하고 한국어로 올바른 역할·상태를 안내했습니다. 실제 PID·프로세스 시작 시각에 대한 native preflight도 성공했습니다. 작업 중 창 종료·질문 재개·자동 인계 실기는 여전히 남아 있습니다. 직전 ZIP `(1)`의 폴더·사용자 창은 덮어쓰거나 종료하지 않았습니다. `artifacts/goal-acceptance/deployed-664f7560`은 상위 MVP Git 저장소 안의 **해시·dry-run 검사 전용 폴더**이며 실제 CLI는 외부 Git 폴더에서만 시작했습니다.

마지막으로 성공이 확인된 주소는 [Workflow Studio](https://workflow-studio-mvp.gustjq2580.chatgpt.site)이며 소유자 전용입니다. **현재 0.3 서버 배포** 커밋은 `f54ffb3ac39346b548af2718def43160ad8be07a`, 배포 ID는 `appgdep_6aca94e8bda08191b7e57ba3cc60f75e`, 버전 ID는 `appgprj_6aca7324a0c081918711b67993502499~appgver_af1f1e7b7a008191a01babad3d00d33b`입니다. root가 `succeeded`·`has_mcp: true`, 갱신 시각 `2026-10-10T19:41:39.831333Z`를 확인했습니다. ZIP `(2)` 배포 당시 커밋 `664f7560fa7398b7feaadafba6d3603b2bcaafce`·배포 `appgdep_6aca914a16008191a41f782fbabead42`, 앞선 `1774d3604b05a88cc8068a5956e0d2fd8067f086`·배포 `appgdep_6aca8e03aa7881919bc395187d84a76e`, `f4f51aa7bea2c55e22eb351cdd8a80cbfc6bb393`·배포 `appgdep_6aca885d17f48191a0dada5a4b9651bd`와 0.2 커밋 `97f047e55cf970912cfc56007b6c0b6373caa1e9`·배포 `appgdep_6aca8003fe3c8191bba5a9182f3c5f94`는 이전 이력으로 보존합니다. **이번 배포 후 문서 정정은 로컬 미커밋 검증 기록**입니다. 제품 소스·배포 아카이브는 `f54ffb3`로 고정하며 이 사후 기록을 다시 배포하기 위한 소스 변경으로 취급하지 않습니다.

앞선 배포 UI에서 받은 파일은 `C:\Users\hyunseop\Downloads\MVP 실제 수용 시험-workflow.zip`입니다. ZIP 설정에 실제 D1 `projectId: 0ba03688-8315-4870-beba-6d906f888a93`가 포함됐고 기본 방식 `flow-1f1f7dd6`에는 A/B 모두 Codex, 서로 구분된 지침이 설정됐습니다. 이 프로젝트에 아래 MCP 연결 시험 기록을 저장했습니다. 이때의 별도 연결 시험 이후 최신 ZIP `(2)`의 실제 개발·자동 보고를 포함한 필수 수용 흐름은 상단 근거로 확인했습니다.

native 파일 작업과 도구 발견 근거: [실행 검증 요약](../artifacts/goal-native/isolated-1791657741920/verification.json), [실행 상태](../artifacts/goal-native/isolated-1791657741920/.workflow/runs/mv2qx7cd-4a425332/state.json), [A 실제 이벤트](../artifacts/goal-native/isolated-1791657741920/.workflow/runs/mv2qx7cd-4a425332/attempt-001/native-events.jsonl), [B 실제 이벤트](../artifacts/goal-native/isolated-1791657741920/.workflow/runs/mv2qx7cd-4a425332/attempt-002/native-events.jsonl), [도구 발견](../artifacts/goal-native/isolated-1791657741920/site-tools.json). 이 시험은 기존 `configured` 권한을 사용했고 관측된 정책은 workspace 쓰기·`on-request`·sandbox 네트워크 비활성입니다. 두 native TUI의 실제 화면 픽셀은 이 시험에서 확인하지 않았습니다.

MCP 왕복 근거: [관리형 MCP 실제 호출 기록](../artifacts/goal-native/isolated-1791657741920/managed-mcp-verification.json). `started`·`completed`·`read` 모두 `isError: false`이며 조회 결과는 `lastCursor: 2`, `hasMore: false`입니다. 이벤트 본문에도 연결 검증 전용이며 개발·테스트·배포 완료를 뜻하지 않는다고 명시했습니다. 웹 새로고침 후 표시 확인은 root의 CUA 검증 결과이며 이 JSON만으로 화면 검증을 대신하지 않습니다.

### 이전 실제 검증과 승인 이력

- 동일한 연결 시험 이벤트 2개를 실제 MCP로 재전송하여 `accepted: 0`, `duplicates: 2`, 행 수·cursor 모두 2로 유지됨을 확인했습니다. 같은 UUID로 내용을 바꾸면 409 CONFLICT이고 원본 기록이 보존됩니다. 근거: `artifacts/goal-native/isolated-1791657741920/managed-mcp-idempotency-verification.json`.
- B의 완료 결과를 A의 기존 native UUID에 추가 모델 턴 한 번으로 전달했고, 도구 호출 없이 한국어 결과 메시지를 반환했습니다. 근거: 같은 폴더의 `primary-notice-verification.json`. 이 프로토콜 결과는 TUI 화면 픽셀 검증을 대신하지 않습니다.
- 실제 A 자연어 요청에서 A가 요청 파일을 쓰고 `run --detach`를 호출한 사실은 확인했습니다. 그러나 격리된 자식 실행기가 공식 private socket에 연결할 때 Windows 오류 10013으로 실패했습니다. 자식은 살아서 실패 상태를 기록했으며, 아직 질문·답변 재개 성공은 아닙니다. 근거: `artifacts/goal-native/question-resume-control/verification.json`.
- 같은 실패 실행 `mv2rjk5k-2b3400f5`의 재시도 승인은 사용자 허용과 정확한 replay 대조 뒤 `accept` 1회로 처리했습니다. 재시도는 A 창 부재 오류로 실패했으며 현재 pending은 아닙니다. [승인 기록](../artifacts/goal-acceptance/one-time-approval.json)과 [실패 로그](../artifacts/goal-native/isolated-1791657741920/.workflow/runtime/detached/1791687205168-989838e1.log)를 따릅니다. 이후 정상 실행과 현재 남은 시험은 상단 최신 기록을 따릅니다.
- 실행 시작 확인 전 실제 native 읽기 연결 검사를 추가했습니다. stage/notice마다 다른 output schema 식별값을 사용하여 활성 사용자 턴에 잘못 섞이지 않도록 합니다. alpha.5 실제 API에서 schema 불일치 요청 거부, 기존 턴 하나만 완료, interrupt 0회를 확인했습니다. 근거: `artifacts/goal-native/schema-collision-1791659343717/verification.json`.

이전 [승인 상태 조회](../artifacts/goal-acceptance/pending-approval-status.json)의 `waitingOnApproval`은 당시 이력입니다. 이후 위 1회 승인과 A 창 부재 실패로 종료됐으며 이후 새 실행의 승인·완료 이력과 구분합니다. 이 과거 승인 이력과 달리 이후 Windows/Codex 필수 수용 결과는 상단에 완료로 기록했습니다.

### 최신 배포 ZIP 수용 시험 — 증거 기록

시험 대상은 같은 원본 ZIP `(2)`입니다. 아래 초기 읽기·화면 확인 행은 재시작 전 증거이며, 현재 PID·대화·완료 상태는 상단의 최신 정상 작업 기록을 우선합니다.

| 항목 | 현재 근거·상태 |
|---|---|
| 다운로드·출처 대조 | 301,929바이트, 75개 파일. SHA256 `16f2b82171da02d6d82611f10a61e8c0e76599c6188bd9b12e3ccf1373feab0b`. [최신 ZIP 출처](../artifacts/goal-acceptance/latest-zip-provenance.json)에서 75개 파일 모두 소스 `664f7560fa7398b7feaadafba6d3603b2bcaafce`와 일치합니다. |
| 해시·dry-run 검사 폴더 | `C:\Users\hyunseop\Developer\web-workflow-dash\mvp\artifacts\goal-acceptance\deployed-664f7560`. 상위 MVP Git 저장소의 문맥이 섞일 수 있어 실제 CLI 작업에는 사용하지 않습니다. 이전 준비 폴더·기존 사용자 창·승인 대기를 변경하지 않았습니다. |
| 구성·dry-run | 기본 방식 `flow-1f1f7dd6`, 기본 담당 A, A/B 모두 Codex, reporting ON 및 같은 프로젝트 ID입니다. [시작 계획](../artifacts/goal-acceptance/latest-zip-start-plan.json)에서 Windows 호출 계획과 새 UTF-8 읽기·프로젝트 언어 지침을 확인했습니다. |
| 외부 Git 준비·실제 시작 | `C:\Users\hyunseop\Developer\workflow-studio-acceptance-lifecycle-20261011`에 별도 Git·격리된 기존 `AGENTS.md`·원본 ZIP을 준비했습니다. [외부 폴더 대조](../artifacts/goal-acceptance/lifecycle-project-provenance.json)는 75개 파일 일치, [시작 증거](../artifacts/goal-acceptance/lifecycle-startup/startup-evidence.json)는 공식 alpha.5의 `ready: true`를 기록합니다. |
| 초기 읽기·대기 | [실제 대화](../artifacts/goal-acceptance/lifecycle-startup/startup-threads.json)와 [검증 요약](../artifacts/goal-acceptance/lifecycle-startup/verification.json)에서 A/B 각 1개 턴 완료·idle을 확인했습니다. 둘 다 처음부터 Node UTF-8/ASCII escape 읽기를 사용하고 한국어로 올바른 역할·상태를 안내했으며 A만 다음 할 일을 묻고 B는 대기했습니다. A의 4개·B의 5개 명령은 모두 읽기·목록·Git 상태 조회, exit 0, 깨진 replacement 문자 0입니다. 시작 후 패키지 75개 해시 변경과 새 루트 개발 파일은 없습니다. |
| native preflight | [연결 검사](../artifacts/goal-acceptance/lifecycle-startup/preflight.json)에서 최신 ZIP의 실제 A/B PID·프로세스 시작 시각 검증을 통과했습니다. 실제 CLI 창 종료나 화면 픽셀 검증은 아닙니다. |
| 두 창의 시작 안내 표시 | **재시작 전 창은 사용자 확인 완료**. [확인 기록](../artifacts/goal-acceptance/lifecycle-startup/user-visual-confirmation.json)은 당시 A/B 준비 안내에만 적용됩니다. 현재 재시작한 창의 픽셀·작업 중 표시를 확인한 증거로 확대하지 않습니다. |
| 실제 작업·승인·작업 중 화면 | 실행 `mv38y5hi-906d56c4`는 질문·답변·수정 재인계 후 5 attempts로 완료됐습니다. 사용자가 두 창의 실제 구현·검증·질문 표시를 확인했습니다. 실제 native 중단 실패·유효 run 중복 거절은 확인했고 완료 CLI 표시는 별도 `mv3a1ihk-96789071` 사진으로, 완료·실패 표시는 명시적 사용자 답변으로 확인했습니다. |

### 직전 ZIP `(1)` 수용 시험 — 보존 근거

시험 대상은 배포 웹에서 내려받은 `C:\Users\hyunseop\Downloads\MVP 실제 수용 시험-workflow (1).zip`입니다. 수정·재생성한 ZIP으로 바꾸지 않고 새 Git 시험 폴더에 원본 그대로 추출했습니다. 이전 실패 실행의 승인 대기와 이 새 시험은 별개입니다.

| 항목 | 현재 근거·상태 |
|---|---|
| 다운로드 원본 | 293,001바이트, ZIP 항목 75개. SHA256 `EBAEA7EAB7AEE19FE79C81AC2042145BC3E3B2DAF864F0879395D251EE9E0F22`. 문서 검토 담당이 원본을 읽어 확인했습니다. |
| 기본 구성 | schema 2, 기본 방식 `flow-1f1f7dd6`, A=계산 함수 작성/B=독립 검증, 둘 다 Codex·`configured`, 기본 담당 A, 자동 인계 ON·2단계. reporting ON 및 `projectId: 0ba03688-8315-4870-beba-6d906f888a93`를 확인했습니다. ZIP에는 다른 작업 방식도 있으므로 기본 방식과 혼동하지 않습니다. |
| 새 Git 시험 폴더·시작 | `C:\Users\hyunseop\Developer\workflow-studio-acceptance-20261011`에 원본을 추출했습니다. [ZIP 대조](../artifacts/goal-acceptance/zip-provenance.json)에서 75개 파일 모두 배포 소스와 SHA256이 일치합니다. [시작 증거](../artifacts/goal-acceptance/startup-evidence.json)는 `ready: true`, 공식 CLI `0.163.0-alpha.5`를 기록합니다. 루트에는 `.git`, `.workflow`, 기존 `AGENTS.md`, `README-workflow.md`, `workflow.mjs`만 있습니다. |
| 초기 읽기·대기 응답 | [시작 대화 기록](../artifacts/goal-acceptance/startup-threads.json)에서 A/B 각각 1개 턴 완료·idle을 확인했습니다. A는 한국어로 실제 문서·배정·기존 상태를 요약하고 다음 할 일을 물었으며 B는 영어로 독립 검증 역할을 요약하고 대기했습니다. 읽기와 상태 확인만 수행했고 파일 작성·테스트 명령은 없었습니다. |
| 중복 시작 방지 | [시작 확인](../artifacts/goal-acceptance/startup-checks.json)에서 다시 시작한 명령은 exit 1과 이미 열린 창을 사용하라는 오류로 끝났고, 기존 세션 파일의 바이트는 바뀌지 않았습니다. 새 작업이나 새 창을 추가한 시험이 아닙니다. |
| 원본 ZIP의 MCP 조회 | [ZIP MCP 읽기](../artifacts/goal-acceptance/zip-mcp-read.json)에서 이 ZIP의 native 함수를 통해 새 A 세션으로 기존 연결 시험 `mcp-connection-check-1791658543270`의 이벤트 2개를 실제 조회했습니다. `isError: false`, `lastCursor: 2`이며 개발 작업 실행이나 실행기의 자동 보고 증거는 아닙니다. |
| 실제 두 창 표시 | 미확인. Sky 창 목록에서 Terminal을 반환하지 않아 직접 화면을 확인하지 못했습니다. 위 초기 안내의 프로토콜 기록이나 PID를 두 창의 렌더링 증거로 취급하지 않습니다. |
| 공식 CLI 승인 | 이 표 작성 당시 이전 실패 실행의 승인이 대기 중이었습니다. 이후 사용자 허용 뒤 1회 처리했지만 A 창 부재로 실패했습니다. 이후 정상 실행과 남은 시험은 상단 최신 기록을 따릅니다. |
| 자연어→A/B 개발·질문 재개·웹 기록 | 미실행. 기존 승인 대기와 혼동하지 않도록 이 새 시험의 자연어 작업 요청은 아직 보내지 않았습니다. 실행 후 새 실행 ID, A/B의 실제 파일·테스트, 같은 실행의 질문/답변/재개, 최종 결과·웹 보존 근거를 추가합니다. 개별 과거 시험을 합쳐 통과로 표시하지 않습니다. |

직전 ZIP `(1)`에서는 두 CLI 모두 PowerShell의 한국어 문서 출력이 깨져 읽기를 반복했고, 다섯 번째에 Node의 UTF-8 읽기와 ASCII escape 출력으로 내용을 회복했습니다. 최신 ZIP `(2)`는 첫 START 문서부터 해당 읽기 방식을 사용해 반복 없이 확인했고 B도 한국어로 안내했습니다. 이 개선 근거는 위 `(2)`의 실제 초기 턴이며 `(1)` 시험에 수정이 포함됐다고 취급하지 않습니다. 문서가 깨졌을 때 읽었다고 가정하거나 같은 파일을 다시 생성해 덮어쓰는 것을 해결로 취급하지 않습니다.

### 사용자가 직접 할 최소 시험

현재 직접 시험의 대상은 **Windows + Codex 두 담당**입니다. Node.js 20 이상, Git, Windows Terminal(`wt.exe`), 로그인된 공식 단독 Codex CLI가 필요합니다. 파일 작업에 성공한 버전은 `0.163.0-alpha.5` prerelease이며, 시작할 터미널이 실제로 선택하는 CLI 경로·버전을 먼저 확인합니다. 데스크톱 내장 실행 파일이나 이전 0.162.1을 같은 환경으로 간주하지 않습니다. 웹과 CLI에서 같은 사용자로 Workflow Studio를 연결해 둡니다.

이 PC의 원본 ZIP `(2)` 실기 폴더 `C:\Users\hyunseop\Developer\workflow-studio-acceptance-lifecycle-20261011`에서는 정상 실행 `mv38y5hi-906d56c4`가 완료됐습니다. **실제 실행 시험은 모두 종료됐으며 마지막 완료·실패 CLI 화면 확인도 사용자 답변으로 마쳤습니다. 이미 검증한 시작이나 요청을 반복하지 않습니다.** `deployed-664f7560`은 해시·dry-run 전용입니다. 아래 시작 예시는 사용자가 새 시험 프로젝트에서 따라 할 절차입니다.

이 PC의 시험용 공식 alpha.5는 전역 PATH에 없습니다. 새 환경을 만들거나 해당 시험 폴더의 A/B 창을 사용자가 닫은 뒤 다시 시작할 때에는 아래처럼 **현재 터미널만** 준비합니다. 지금 열린 최신 A/B 창이 유지된다면 이 시작 예시를 실행하지 않습니다. 시스템·전역 설정을 바꾸지 않으며, 다른 `codex.cmd`가 잡힐 수 있으므로 버전은 명시한 실행 파일로 확인합니다.

```powershell
$workflowCodexDirectory = 'C:\Users\hyunseop\Developer\web-workflow-dash\mvp\artifacts\goal-sandbox\codex-0.163.0-alpha.5'
$workflowNodeDirectory = 'C:\Users\hyunseop\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin'
$env:PATH = "$workflowCodexDirectory;$workflowNodeDirectory;$env:PATH"
& (Join-Path $workflowCodexDirectory 'codex-x86_64-pc-windows-msvc.exe') --version
Set-Location -LiteralPath 'C:\Users\hyunseop\Developer\workflow-studio-acceptance-lifecycle-20261011'
node workflow.mjs start
```

마지막 명령을 한 번 실행했다면 아래 2번의 실제 시작을 반복하지 않고 3번으로 이어갑니다.

1. 검증할 배포의 ZIP을 **다른 Git 저장소 밖의 새 시험 폴더**에 그대로 풀고 그 폴더에서 `git init`을 합니다. 위 외부 폴더가 이미 준비됐다면 덮어쓰거나 다시 추출하지 않고 Git 루트와 원본 ZIP 대조 결과를 확인합니다. 기존 실패 시험 폴더나 진행 중인 프로젝트를 재사용하지 않습니다. `.workflow/project.json`의 기본 방식은 위 표와 일치해야 하며 파일명·SHA256·배포 정보를 기존 `(1)`의 증거와 구분합니다.
2. 같은 터미널에서 `node workflow.mjs start --dry-run`으로 A/B가 모두 Codex인지 확인하고, `node workflow.mjs start`를 한 번 실행합니다. 시작이 실패하면 그 오류를 보존하고 원인을 확인합니다. 반복 시작으로 창을 늘리지 않습니다.
3. 실제 A/B 창을 확인합니다. 둘 다 문서를 읽고 준비 안내를 해야 하며 **A만 다음 할 일을 묻고 B는 대기**해야 합니다. 시작만으로 파일을 만들거나 테스트를 실행하면 이 항목은 실패입니다. 창이 보이지 않으면 그 사실을 기록하며 실행 성공으로 간주하지 않습니다.
4. A에게 다음과 같이 요청합니다: **“이 시험 폴더에 두 수를 더하는 add.mjs와 양수·음수·0의 Node 테스트 3개를 만들어 줘. 설정한 작업 방식대로 B가 실제 파일을 읽고 테스트를 다시 실행해 독립 검증하고, 결과를 웹 작업 기록에 남겨 줘.”** 사용자는 인계 프롬프트를 B로 복사하지 않습니다.
5. CLI가 승인 요청을 표시하면 대상 폴더와 실제 명령·파일 범위를 읽고 사용자가 허용 여부를 결정합니다. 실행기 호출 승인과 각 단계의 파일 쓰기·테스트 승인은 구분합니다. 이전 승인을 다른 범위에 자동 재사용하지 않으며 거부하거나 보류하면 중단·대기로 기록합니다. 전역 권한·sandbox·소켓 ACL 변경은 이 시험 절차에 없습니다.
6. 실행 ID를 보관하고, A의 실제 파일 작성·테스트 3/3 및 B의 별도 테스트 재실행 3/3을 각 창에서 확인합니다. 질문이 오면 질문한 CLI에 답하고 **같은 실행 ID**로 이어지는지 확인합니다. 시작 ACK는 접수 확인이며 완료가 아닙니다.
7. 웹의 작업 기록에서 같은 프로젝트·실행 ID의 인계와 최종 결과를 확인하고 새로고침 후에도 남는지 봅니다. 문제가 생기면 오류·실행 ID를 남깁니다. 상태 확인은 `node workflow.mjs status RUN_ID`로 한 번 할 수 있지만 실패한 실행을 새 run으로 덮거나 상한을 우회하지 않습니다.

위 기본 요청에서 질문이 발생하지 않았다면 **질문·답변 재개는 미시험**으로 남깁니다. A/B 파일 작업과 웹 기록이 성공해도 승인 처리·실제 두 창 표시·질문 재개 중 확인하지 않은 항목은 별도 대기로 기록합니다.

### Windows sandbox 오류의 별도 해결 실험

공식 prerelease **Codex 0.163.0-alpha.5** ZIP을 `artifacts/goal-sandbox` 안에만 풀고 공식 SHA256을 검증했습니다. `elevated` sandbox와 workspace 쓰기 경계를 유지한 직접 probe에서 파일 읽기·쓰기·assert가 성공했고, 실제 `codex exec`가 `sum.mjs`를 수정하고 Node 테스트 **3/3**을 통과했습니다.

0.162.1에서 실행을 막던 `node_repl.exe` runtime ACL 공유 위반은 공식 PR #51822를 포함한 수정판에서 해결됐습니다. 사용자 프로필 디렉터리 ACE 검사에는 비치명적 오류 32 경고가 남아 setup이 계속 진행했으므로 모든 경고가 사라진 것으로 표현하지 않습니다. 전역 설치·사용자 설정·권한 완화·다른 세션 종료는 하지 않았습니다. 공식 CLI 자체의 sandbox helper materialization은 정상 실행 과정에 포함됩니다.

근거: [진단 기록](../artifacts/goal-sandbox/DIAGNOSIS.md), [sandbox probe](../artifacts/goal-sandbox/sandbox-probe-result.json), [실제 Codex 실행](../artifacts/goal-sandbox/exec-probe-result.json). 이 실험은 **prerelease 한 버전의 실행 환경 검증**이며 제품의 native A/B·웹 기록 통합 완료나 모든 안정 버전의 해결을 의미하지 않습니다.

## 0.3 수용 결과와 추가 미검증 범위

1. 정상 실행은 질문·답변·수정 재인계 후 완료됐고 사용자가 두 창의 구현·검증·질문 표시를 확인했습니다. 웹의 최종 완료·실패 표시와 새로고침 후 보존은 확인했으며, 완료 CLI 표시는 별도 유효 중복 시험 실행의 사진으로, 완료·실패의 실제 표시는 명시적 사용자 답변으로 확인했습니다.
2. 실제 개발 실행의 웹 자동 전송·진행 표시와 초기 기록 보존을 확인했습니다. 전송 실패·재시도·중복 이벤트·다른 사용자 접근·잘못된 프로젝트 지정의 개별 검증 범위는 기존 근거와 구분하며 모든 실패·소유권 조건까지 확인했다고 확대하지 않습니다.
3. 실제 다운로드 ZIP의 초기 읽기·대기 → 자연어 요청 → A/B 파일 작업·독립 검증 → 질문·답변·같은 실행 재개 → 수정 재인계 → 완료까지 정상 경로를 확인했습니다. 프로토콜 전달과 사용자 화면 확인의 범위를 합쳐 과장하지 않습니다.
4. 실제 native interrupt 실패와 웹 보고 활성 상태의 유효 run 중복 거절은 확인했습니다. 권한 거부·시간 초과·CLI 창 종료·재접속·통신 장애의 추가 변형과 별도 workflow run.lock 경합은 미검증으로 남깁니다. 종료가 불확실한 작업을 새 실행으로 우회하거나 타 세션을 종료하지 않습니다.
5. B 단독·반대 역할 배정과 Claude 혼합 구성, macOS의 미검증 범위를 별도로 확인합니다. Windows + Codex 결과를 다른 제공자·OS에 일반화하지 않습니다.

구조화 결과의 `evidence`는 CLI가 제시한 근거이며 사실성 인증이 아닙니다. 설정 해시는 변경 감지용이고 악의적 로컬 변조를 막는 격리는 아닙니다. 실행 기록·요청에는 사용자 자료가 포함될 수 있으며, 웹 전송은 의도한 공개 진행·인계·질문·답변·결과로 제한하고 비공개 내부 추론을 포함하지 않습니다. 연결 시험의 실제 전송 성공과 실제 개발 실행기의 자동 전송·실패 복구 검증은 구분합니다.

## 0.2 역사 기록 — 현재 구조로 해석하지 않음

당시 검증일: 2026-10-11 · Windows · Node.js 24.19.0 · 공식 Codex CLI 0.162.1. 다음 내용은 별도 비대화 작업 세션 방식으로 만든 0.2의 구현·시험 결과입니다.

### 당시 구현 범위

웹에서 작업 방식·공통 지침·A/B 각각의 역할·개별 지침·CLI를 독립 설정하고 ZIP을 내려받습니다. 자동 인계 탭에서는 실행할 단계와 담당, 단계 지침·완료 조건, 완료/수정 분기, 첫 단계와 실행 횟수·시간 상한을 정합니다. A/B 역할과 순서는 고정되지 않으며 B 단독도 지원합니다.

프로젝트에서 `node workflow.mjs start`를 실행하면 활성화된 기존 CLI가 각각 열려 문서를 읽고 요청을 기다리도록 안내합니다. 요청을 받은 CLI는 생성된 지침에 따라 요청 파일과 `run` 명령으로 요청별 실행기를 호출합니다. 실행기는 **별도 A/B 작업 세션**을 순차 호출하고 결과를 전달합니다. 질문이면 멈추고, 답변 후 같은 단계부터 새 세션으로 재개합니다. 기존 두 TUI의 동일 대화를 직접 제어하는 구조는 아닙니다.

별도 설치하는 연결 앱·상주 서비스·웹 폴링·MCP 서버는 없습니다. 작업 요청이 처리되는 동안만 실행기가 동작합니다. 공식 CLI 자체의 내부 프로세스·통신은 해당 CLI가 관리합니다.

### 당시 자동 테스트와 웹 검증

- `node --test tests/*.test.mjs`: **39개 통과**. ZIP을 실제 임시 프로젝트로 생성한 뒤 제공자 대체 함수를 주입하여 B→A 및 B 단독, 개별 지침 분리, 질문·답변 후 재개, 원래 설정·문서 스냅샷 보존, 비정상 결과 차단, 수정 반복 상한, 실패의 명시적 재시도, 중복 실행 잠금과 남아 있는 CLI 보호를 확인했습니다. 대체 함수를 쓰는 테스트는 실제 AI 호출 성공의 증거로 취급하지 않습니다.
- v1 원문 보존과 자동 인계 OFF 마이그레이션, v2 명시적 설정 검증, 잘못된 CLI·권한·배정 거부, 생성 런타임 독립 import·실행 계획, Windows .NET ZipFile 한글·이모지 추출을 확인했습니다.
- 로컬 브라우저에서 기존 v1 지침을 보존하고 자동 인계가 꺼진 상태로 옮겨지는 것을 확인했습니다. 예시를 추가해 B 초안 작성→A 독립 확인, 수정 시 B로 돌아가는 흐름을 만들고 역할·개별 지침·기본 담당 B를 따로 설정했습니다.
- 실제 다운로드한 ZIP을 `artifacts/handoff-ui-zip`에 추출했습니다. `start --dry-run`은 A Claude/B Codex와 기본 담당 B를, `run --dry-run`은 B Codex→A Claude 및 수정 분기를 올바르게 보여줬습니다. 이는 혼합 제공자의 **구성 전달 검증**이며 실제 Claude 실행 시험은 아닙니다.
- 미완성 단계를 추가하면 활성 상태에서 다운로드를 차단하고, 자동 인계를 끄면 초안을 보존하면서 다운로드할 수 있음을 확인했습니다. 단계 이름을 바꾸면 연결 메뉴도 즉시 갱신됩니다. 백업·복원 한도는 양쪽 모두 16MB입니다.
- 390px 모바일 화면에서 가로 넘침이 없고 브라우저 콘솔 오류가 없음을 확인했습니다.

### 당시 실제 Codex 시험 결과와 제한

격리된 Git 프로젝트 `artifacts/live-handoff-1791655590859`에서 실행 ID `mv2ph9w7-f2bccbd7`로 실제 공식 Codex를 호출했습니다. 두 담당 모두 명시적으로 `editMode: project`를 선택한 시험 구성이며, 권한을 우회하는 플래그는 사용하지 않았습니다.

1. A가 프로젝트 문서와 자신의 지침을 읽고 `sum.mjs`, `sum.test.mjs`를 생성했습니다. 결과 파일에는 자체 테스트 3개 통과와 변경 파일 근거가 기록됐습니다. 검증 담당(root)이 실제 생성 파일에 `node --test sum.test.mjs`를 별도로 실행해 3개 통과를 확인했습니다.
2. 실행기가 수동 프롬프트 전달 없이 B의 별도 Codex 세션을 호출했습니다. B는 앞선 결과와 요청을 받았지만 실제 파일 확인용 명령이 `helper_unknown_error: setup refresh had errors`로 실패했습니다. `needs_input` 결과를 받아 `paused`로 저장했고 완료로 처리하지 않았습니다.
3. 답변 파일로 같은 실행을 재개한 사실과 누적 3회째 단계 실행을 확인했습니다. 동일 실행 환경 오류가 반복되어 질문 상태로 다시 멈췄습니다. 자동으로 재시도를 계속하거나 다음 단계로 넘어가지 않았습니다.

오류는 B 전용이 아닙니다. A의 셸·패치 도구도 같은 오류가 났고, A는 당시 사용 가능한 MCP `node_repl` 도구로 파일과 테스트를 처리했습니다. Codex sandbox 로그에는 `node_repl.exe` 권한 검증 중 파일 점유 관련 Windows 오류 32와 설정 갱신 실패가 기록되어 있습니다. 점유 프로세스는 확정하지 않았으며 사용자 권한 설정 변경·보호 기능 해제·다른 세션 종료로 해결하지 않았습니다.

따라서 **실제 A 구현, A→B 자동 호출, 질문 중단 및 답변 후 재개는 확인했고, 실제 B 독립 검증 완료까지의 전체 성공은 아직 확인하지 못했습니다.** 또한 처음 열린 대화형 CLI가 사용자의 요청을 받아 실행기를 호출하고 최종 결과를 말하는 전체 대화 흐름은 생성 지침에 구현했지만 이번 시험에서 끝까지 재현하지 않았습니다. 각 CLI의 도구 실행 승인과 네트워크·디렉터리 신뢰 정책에 따라 호출이 멈출 수 있습니다.

### 당시 지원·운영 한계

아래는 0.2 시점의 제한입니다. 웹 기록·MCP 구현과 sandbox 수정판 시험 등 이후 변화는 위 0.3 기록을 우선합니다.

- 실제 AI 시험 환경은 Windows + Codex입니다. Claude Code와 macOS 호출 경로는 구현 및 명령 구성 테스트까지만 확인했습니다. 혼합 제공자, macOS 실제 실행은 추가 검증이 필요합니다.
- 이 PC의 데스크톱 내장 `codex.exe`는 독립 실행 패키지가 아니었습니다. 전역 설치나 사용자 설정을 바꾸지 않고 ignored `artifacts/cli-runtime`에 공식 `@openai/codex@0.162.1`을 설치해 시험 프로세스의 PATH에만 적용했습니다. 일반 사용자는 공식 CLI 설치·로그인과 실행 경로를 준비해야 합니다.
- 최초 MVP에서 Windows 터미널 두 개의 시작과 START-A/START-B 프롬프트 전달을 확인한 기록은 `artifacts/e2e-evidence.json`에 있습니다. 문서 읽기·재시작 현황 요약의 정확성은 별도 실환경 검증 대상입니다.
- 웹 원격 요청·상태 보고, 원격 MCP, 기기 간 동기화, 실행 중 작업 방식 전환은 미구현입니다. 설정 저장은 브라우저 localStorage이며 JSON 백업을 제공합니다.
- 구조화 결과는 필드·상태·전이를 검증합니다. `evidence` 문자열의 사실성을 실행기가 독립적으로 증명하지는 않습니다. 스냅샷 해시는 변경 감지용이며 악의적인 파일 변조를 방지하는 격리 장치가 아닙니다.
- CLI 종료가 불확실하면 잠금을 유지해 추가 실행을 차단합니다. 프로세스·자식 도구 종료를 확인한 뒤 복구해야 합니다. 두 초기 TUI가 같은 파일을 직접 병행 수정하는 행위까지 OS 수준으로 차단하지는 않습니다.
- 요청·답변·실행 기록은 로컬 Git 제외 경로에 남습니다. 제품이 웹으로 업로드하지는 않지만 공식 AI CLI 호출은 해당 계정의 사용량을 소비하고 선택한 제공자에 작업 문맥을 전송합니다.

당시 참고 인터페이스: [Codex 비대화형 실행](https://learn.chatgpt.com/docs/non-interactive-mode), [Claude Code 프로그램 실행](https://code.claude.com/docs/en/headless). 현재 native 연결의 공식 프로토콜·버전과 실제 지원 범위는 0.3 증거를 따릅니다.
