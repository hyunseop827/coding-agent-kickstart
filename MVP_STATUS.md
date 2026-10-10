# Workflow Studio MVP 검증 기록

최종 갱신: 2026-10-11 · **MVP 0.3 배포·native 파일 작업 확인, 웹 기록 통합 검증 중**

현재 요구와 구현 기준은 아래 0.3 기록입니다. 뒤의 0.2 기록은 당시 배포·실험 근거로 보존하며 현재 실행 구조와 혼동하지 않습니다. 실제 시험 환경은 Windows이며, 사용한 Codex 버전은 시험별로 구분합니다.

## 0.3 현재 구현 범위

웹에서 작업 방식과 A/B 역할·개별 지침·CLI를 독립 설정하고 ZIP을 받는 흐름을 유지하면서, **실제로 열린 공식 Codex 대화와 단계 실행을 연결하고 공개 진행·질문·결과를 웹 기록에 보존하는 기능**을 통합 중입니다. A/B는 고정 역할이 아니며 단독 작업과 명시적 실행 그래프도 유지합니다.

- 시작 명령은 `node workflow.mjs start`입니다. 각 담당은 문서와 기존 상태를 먼저 읽고, 기본 대화 담당만 다음 할 일을 묻습니다. 시작만으로 구현·테스트·검토를 실행하지 않습니다.
- Codex는 프로젝트용 공식 app-server와 처음 연 A/B native 대화를 연결합니다. CLI 내부에서 `run`·`resume`을 호출할 때는 `--detach`로 실행 ID를 받은 뒤 현재 턴을 끝내야 같은 담당 대화가 작업 단계를 받을 수 있습니다. 키 입력 자동화로 다른 창을 조작하는 방식은 아닙니다.
- Claude의 요청별 별도 작업 세션 경로는 남아 있지만 최초 대화형 창과 실제 단계 실행을 연결하는 기능은 미완료입니다. Windows + Codex 두 담당을 우선 검증합니다.
- 웹 설정은 localStorage와 JSON 백업을 유지합니다. 로그인 후 ZIP 다운로드 시 사용자별 프로젝트 기록 공간을 만들고, 실행 기록은 서버 D1에 보존하는 API·조회 화면·관리형 MCP 경로를 구현했습니다. 배포 사이트의 실제 ZIP과 D1 프로젝트 ID 생성, 공식 broker 연결 및 도구 발견, 별도 연결 시험의 실제 MCP 호출·이벤트 저장·웹 새로고침 후 보존을 확인했습니다. 실제 AI 개발 실행기의 자동 보고와 연결한 전체 흐름은 아직 미검증입니다.
- ZIP의 실행기는 요청을 처리하는 동안 동작합니다. 별도 설치할 자체 로컬 연결 앱이나 상주 중계 서버는 없으며 공식 Codex app-server는 공식 CLI 세션을 담당합니다. 공식 프로세스의 종료·재연결 수명도 실제 수용 시험에 포함합니다.
- native Codex는 `configured`로 기존 권한을 유지합니다. `project`는 같은 대화의 후속 턴까지 권한을 바꾸며 안전한 단계 후 복원 경로를 확인하지 못했으므로 현재 명시적으로 거부합니다. 조용히 다른 모드로 바꾸거나 승인·sandbox를 우회하지 않습니다.
- 이번 0.3의 웹 기능은 **실행 기록 전송·조회**입니다. 웹에서 새 작업을 내리거나 유휴 CLI를 깨우고 질문에 원격 답변하는 기능은 후속 제품 요구로 남아 있습니다.

## 추가 접근 검증 — 서버 수정 검사 통과, 배포 대기

아래 `664f7560` 배포·100개 테스트는 **이번 오류 수정 전의 마지막 성공 배포 검증**입니다. 없는 프로젝트를 실제 MCP로 조회하자 업무 오류가 `McpServerError: Session terminated`·코드 `32600`으로 표시되는 문제를 발견했습니다. 서버는 알려진 업무 오류를 HTTP 200의 MCP 도구 결과 `isError: true`로 전달하도록 수정했으며, 인증·origin 거부는 기존 HTTP 403을 유지합니다. 수정본은 [전체 자동 시험 104/104](artifacts/goal-acceptance/tests-mcp-errors.txt), 해당 저장소 시험 13개, TypeScript 검사와 독립 코드 검토를 통과했습니다. 새 빌드·배포 및 실제 같은 요청의 재검증은 아직 확인하지 않았습니다.

| 실제 검사 | 결과·한계 |
|---|---|
| 비로그인 읽기 | [익명 GET 증거](artifacts/goal-acceptance/anonymous-read-check.json)의 3회 요청은 모두 HTTP 401입니다. 기록 JSON·알려진 이벤트 본문은 관측되지 않았습니다. 요청 식별자가 로그인 반환 URL과 script에 포함돼 엄격한 모든 내용의 무노출까지 단정하지 않습니다. 소유자 전용 사이트의 익명 차단 근거이며 다른 로그인 사용자의 소유권 격리 증거는 아닙니다. 응답 원문·토큰·쿠키는 저장하지 않았습니다. |
| 최신 ZIP의 정상 MCP 조회 | [실제 대조 조회](artifacts/goal-acceptance/latest-mcp-control-read.json)에서 ZIP `(2)`의 기존 A native 연결로 연결 시험 실행 `mcp-connection-check-1791658543270`의 이벤트 2개를 읽었습니다. `isError: false`이며 새 모델 턴·승인 응답·이벤트 쓰기는 없었습니다. 개발 실행기의 자동 보고 성공을 뜻하지 않습니다. |
| 없는 프로젝트 조회 | [오류 재현](artifacts/goal-acceptance/missing-project-read-check.json)은 생성하지 않은 새 프로젝트 UUID에 대한 인증된 읽기 요청입니다. 기대한 프로젝트 오류 대신 `Session terminated`가 반환됐습니다. 같은 연결의 정상 프로젝트 조회는 위와 같이 성공했으므로 이를 실제 사용자 세션 종료나 정상 NOT_FOUND 처리로 기록하지 않습니다. 다른 사용자의 프로젝트로 시험한 것도 아닙니다. |

이번 수정 대상은 서버이며 `public/`의 ZIP 생성·실행 파일은 변경하지 않습니다. 따라서 `workflow-studio-acceptance-lifecycle-20261011`의 원본 ZIP `(2)`와 이미 열린 A/B 창을 유지해 같은 연결로 재검증할 수 있습니다. 새 CLI를 열거나 기존 승인 대기에 답하지 않습니다. 새 서버 커밋·배포 정보와 실제 오류 재검증 결과는 확인 후 이 절에 추가합니다.

## 0.3에서 확인한 사실

2026-10-11 검증 담당(root)이 다음을 확인했습니다. 자동 시험·로컬 UI·실제 CLI 실험·배포는 서로 다른 증거입니다.

| 항목 | 확인 결과와 범위 |
|---|---|
| 자동 테스트 | 이번 MCP 오류 수정 전 배포 소스 `664f7560fa7398b7feaadafba6d3603b2bcaafce`에서 전체 **100/100 통과**, TypeScript 검사 통과. 창 감시·종료 경합·helper 정리 관련 회귀 9개를 추가했습니다. [해당 시험 출력](artifacts/goal-acceptance/tests-latest.txt)을 확인했습니다. 직전 배포 소스 `1774d3604b05a88cc8068a5956e0d2fd8067f086`의 결과는 91개 통과였습니다. 현재 서버 수정이나 실제 AI·TUI 수용 시험의 통과를 뜻하지 않습니다. |
| 로컬 빌드·저장소 | TypeScript 검사, Vite 빌드와 로컬 D1 마이그레이션 성공. 운영 D1 마이그레이션이나 배포 성공의 증거는 아닙니다. |
| 로컬 브라우저 | CUA로 공식 starter의 로컬 로그인 → 실제 ZIP 다운로드 → 사용자 프로젝트 기록 공간 조회를 확인했습니다. 기록 공간에는 아직 실제 실행 이벤트가 없습니다. 로컬 시험 인증을 배포 OAuth 인증 성공으로 보고하지 않습니다. |
| native 실제 파일 작업 | `artifacts/goal-native/isolated-1791657741920`, 실행 `mv2qx7cd-4a425332`가 `completed`로 끝났습니다. 공식 Codex `0.163.0-alpha.5`의 시작 시 A/B native UUID를 각각 그대로 사용했습니다. A가 `add.mjs`와 테스트 파일을 작성하고 실제 테스트 3/3, 자동 인계받은 B가 파일을 독립 검토하고 테스트 재실행 3/3을 통과했습니다. `verification.json`뿐 아니라 각 `native-events.jsonl`의 실제 명령 완료·exit 0·출력을 대조했습니다. 웹 보고는 꺼져 있었으므로 웹 통합 증거는 아닙니다. |
| 초기 native 프로토콜 실험 | `artifacts/goal-native/fixture-1791656632219`는 코드 텍스트 생성과 B 검토까지만 확인한 앞선 부분 증거로 보존합니다. 위 실제 파일 작업 시험과 구분합니다. |
| 배포·배포 브라우저 | 최신 확인 배포는 0.3 커밋 `664f7560fa7398b7feaadafba6d3603b2bcaafce`이며 상태 `succeeded`, `has_mcp: true`입니다. 소유자 전용 접근을 유지했습니다. 실제 웹 새로고침 후 ZIP `(2)`를 다운로드했고 75개 파일 모두 배포 소스와 일치했습니다. 새 외부 Git 폴더에서 실제 공식 CLI 초기 읽기·대기를 확인했습니다. 화면 픽셀·자연어 개발·자동 웹 보고까지의 전체 E2E 성공은 아닙니다. |
| 관리형 MCP 도구 발견 | 공식 `plugin/read`·`app/installed` 경로를 확인한 뒤 `site-tools.json`에서 `codex_apps`의 `connected` 상태와 `workflow_studio.workflow_record_events`·`workflow_studio.workflow_get_run` 두 broker 도구를 발견했습니다. 이후 실제 호출 결과는 아래 연결 시험으로 구분합니다. |
| 실제 MCP 저장·웹 보존 | 연결 전용 실행 `mcp-connection-check-1791658543270`에서 공식 native `mcpServer/tool/call`로 `run_started`·`run_completed`를 전송해 각 1건의 ACK를 받았습니다. 실제 조회 도구가 같은 projectId·runId의 두 이벤트와 `completed`를 반환했습니다. root는 CUA로 동일 배포 웹의 두 이벤트 표시 및 새로고침 후 작업 기록 탭에 재진입해 정확한 완료 문구가 남아 있음을 확인했습니다. 이 시험은 AI 개발 작업을 실행하지 않았습니다. |
| 남은 통합 흐름 | **실제 AI 개발 실행기의 자동 보고, 두 창 화면과 질문 재개까지 한 번에 연결한 전체 E2E는 미확인**입니다. 웹 보고를 끈 A/B 파일 작업과 개발하지 않은 MCP 연결 시험을 하나의 E2E로 합치지 않습니다. |

### 최신 배포 보강 — 초기 읽기 확인, 작업 실기 대기

Windows native 실행은 요청을 처리하는 동안에만 A/B의 프로세스 시작 시각과 handle을 감시하도록 보강했습니다. 필요한 창이 사라지면 해당 실행기가 소유한 정확한 턴만 중단하고 숨은 대화에서 작업을 계속하지 않습니다. 종료와 완료가 동시에 발생한 경우 및 감시 helper 종료를 확인하지 못한 경우를 성공으로 처리하지 않도록 했습니다. 이 보강은 위 100개 자동 시험에 포함되며 실제 CLI 창을 닫는 수용 시험은 아직 하지 않았습니다.

[감시 실기 probe](artifacts/goal-acceptance/window-monitor/verification.json)는 시험이 소유한 임시 Node 자식의 종료를 **258ms**에 `NATIVE_WINDOW_CLOSED`로 감지했고 자식 exit 0·종료 후 확인 오류를 기록했습니다. root는 helper 정리와 시험 종료도 확인했습니다. 이는 Windows 관찰 기능의 실제 동작 근거이며 공식 Codex 창을 닫았을 때의 전체 중단·복구 성공 근거는 아닙니다. 기존 사용자 창과 승인 대기는 건드리지 않았습니다.

시작 지침의 한국어 문서 읽기·프로젝트 언어 응답 보강은 배포된 ZIP `(2)`에 포함됐습니다. 외부 Git 시험 폴더의 실제 초기 턴에서 A/B 모두 첫 START 문서부터 Node UTF-8/ASCII escape 읽기를 사용하고 한국어로 올바른 역할·상태를 안내했습니다. 실제 PID·프로세스 시작 시각에 대한 native preflight도 성공했습니다. 작업 중 창 종료·질문 재개·자동 인계 실기는 여전히 남아 있습니다. 직전 ZIP `(1)`의 폴더·사용자 창은 덮어쓰거나 종료하지 않았습니다. `artifacts/goal-acceptance/deployed-664f7560`은 상위 MVP Git 저장소 안의 **해시·dry-run 검사 전용 폴더**이며 실제 CLI는 외부 Git 폴더에서만 시작했습니다.

마지막으로 성공이 확인된 주소는 [Workflow Studio](https://workflow-studio-mvp.gustjq2580.chatgpt.site)이며 소유자 전용입니다. **최신 확인 0.3 배포** 커밋은 `664f7560fa7398b7feaadafba6d3603b2bcaafce`, 배포 ID는 `appgdep_6aca914a16008191a41f782fbabead42`, 버전 ID는 `appgprj_6aca7324a0c081918711b67993502499~appgver_0e4597c0ab888191b22eaf6d25b1d8fe`입니다. root가 `succeeded`·`has_mcp: true`, 갱신 시각 `2026-10-10T19:26:14Z`를 확인했습니다. 직전 0.3 커밋 `1774d3604b05a88cc8068a5956e0d2fd8067f086`·배포 `appgdep_6aca8e03aa7881919bc395187d84a76e`, 앞선 0.3 커밋 `f4f51aa7bea2c55e22eb351cdd8a80cbfc6bb393`·배포 `appgdep_6aca885d17f48191a0dada5a4b9651bd`와 0.2 커밋 `97f047e55cf970912cfc56007b6c0b6373caa1e9`·배포 `appgdep_6aca8003fe3c8191bba5a9182f3c5f94`는 이전 이력으로 보존합니다. 배포 후 추가한 이 검증 기록과 진행 중인 서버 수정은 아직 배포하지 않았습니다. 현재 서비스의 배포 아카이브는 `664f7560`이며 새 서버 배포와 구분합니다.

앞선 배포 UI에서 받은 파일은 `C:\Users\hyunseop\Downloads\MVP 실제 수용 시험-workflow.zip`입니다. ZIP 설정에 실제 D1 `projectId: 0ba03688-8315-4870-beba-6d906f888a93`가 포함됐고 기본 방식 `flow-1f1f7dd6`에는 A/B 모두 Codex, 서로 구분된 지침이 설정됐습니다. 이 프로젝트에 아래 MCP 연결 시험 기록을 저장했습니다. 최신 ZIP `(2)`의 실제 개발·자동 보고 전체 흐름은 후속 확인 대상입니다.

native 파일 작업과 도구 발견 근거: [실행 검증 요약](artifacts/goal-native/isolated-1791657741920/verification.json), [실행 상태](artifacts/goal-native/isolated-1791657741920/.workflow/runs/mv2qx7cd-4a425332/state.json), [A 실제 이벤트](artifacts/goal-native/isolated-1791657741920/.workflow/runs/mv2qx7cd-4a425332/attempt-001/native-events.jsonl), [B 실제 이벤트](artifacts/goal-native/isolated-1791657741920/.workflow/runs/mv2qx7cd-4a425332/attempt-002/native-events.jsonl), [도구 발견](artifacts/goal-native/isolated-1791657741920/site-tools.json). 이 시험은 기존 `configured` 권한을 사용했고 관측된 정책은 workspace 쓰기·`on-request`·sandbox 네트워크 비활성입니다. 두 native TUI의 실제 화면 픽셀은 이 시험에서 확인하지 않았습니다.

MCP 왕복 근거: [관리형 MCP 실제 호출 기록](artifacts/goal-native/isolated-1791657741920/managed-mcp-verification.json). `started`·`completed`·`read` 모두 `isError: false`이며 조회 결과는 `lastCursor: 2`, `hasMore: false`입니다. 이벤트 본문에도 연결 검증 전용이며 개발·테스트·배포 완료를 뜻하지 않는다고 명시했습니다. 웹 새로고침 후 표시 확인은 root의 CUA 검증 결과이며 이 JSON만으로 화면 검증을 대신하지 않습니다.

### 추가 실제 검증과 현재 승인 대기

- 동일한 연결 시험 이벤트 2개를 실제 MCP로 재전송하여 `accepted: 0`, `duplicates: 2`, 행 수·cursor 모두 2로 유지됨을 확인했습니다. 같은 UUID로 내용을 바꾸면 409 CONFLICT이고 원본 기록이 보존됩니다. 근거: `artifacts/goal-native/isolated-1791657741920/managed-mcp-idempotency-verification.json`.
- B의 완료 결과를 A의 기존 native UUID에 추가 모델 턴 한 번으로 전달했고, 도구 호출 없이 한국어 결과 메시지를 반환했습니다. 근거: 같은 폴더의 `primary-notice-verification.json`. 이 프로토콜 결과는 TUI 화면 픽셀 검증을 대신하지 않습니다.
- 실제 A 자연어 요청에서 A가 요청 파일을 쓰고 `run --detach`를 호출한 사실은 확인했습니다. 그러나 격리된 자식 실행기가 공식 private socket에 연결할 때 Windows 오류 10013으로 실패했습니다. 자식은 살아서 실패 상태를 기록했으며, 아직 질문·답변 재개 성공은 아닙니다. 근거: `artifacts/goal-native/question-resume-control/verification.json`.
- 같은 실패 실행 `mv2rjk5k-2b3400f5`를 정상 `on-request` 승인 절차로 재시도하는 단일 명령이 공식 Codex 승인 대기 중입니다. 사용자 승인 전 응답하지 않았고 ACL·sandbox·승인 정책을 바꾸지 않았습니다. 관련 증거: `retry-approval-verification.json`. 생성 지침에는 실행기 명령의 공식 승인 요청과 거부 시 중단을 명시했습니다.
- 실행 시작 확인 전 실제 native 읽기 연결 검사를 추가했습니다. stage/notice마다 다른 output schema 식별값을 사용하여 활성 사용자 턴에 잘못 섞이지 않도록 합니다. alpha.5 실제 API에서 schema 불일치 요청 거부, 기존 턴 하나만 완료, interrupt 0회를 확인했습니다. 근거: `artifacts/goal-native/schema-collision-1791659343717/verification.json`.

배포 후 `2026-10-10T19:26:17Z`의 [승인 상태 조회](artifacts/goal-acceptance/pending-approval-status.json)에서도 기존 native 턴은 `waitingOnApproval`, 기존 실패 실행의 시도 수는 1로 유지됐습니다. 읽기 조회만 했으며 승인 응답·재시도·새 턴을 보내지 않았습니다. 최신 다운로드 ZIP의 전체 실제 수용 시험은 아직 통과하지 않았습니다. 위 개별 검증·모의 회귀·승인 대기를 통합 완료로 취급하지 않습니다.

### 최신 배포 ZIP 수용 시험 — 증거 기록

최신 시험 대상은 `C:\Users\hyunseop\Downloads\MVP 실제 수용 시험-workflow (2).zip`입니다. 아래 이전 `(1)` 시험 결과와 분리합니다.

| 항목 | 현재 근거·상태 |
|---|---|
| 다운로드·출처 대조 | 301,929바이트, 75개 파일. SHA256 `16f2b82171da02d6d82611f10a61e8c0e76599c6188bd9b12e3ccf1373feab0b`. [최신 ZIP 출처](artifacts/goal-acceptance/latest-zip-provenance.json)에서 75개 파일 모두 소스 `664f7560fa7398b7feaadafba6d3603b2bcaafce`와 일치합니다. |
| 해시·dry-run 검사 폴더 | `C:\Users\hyunseop\Developer\web-workflow-dash\mvp\artifacts\goal-acceptance\deployed-664f7560`. 상위 MVP Git 저장소의 문맥이 섞일 수 있어 실제 CLI 작업에는 사용하지 않습니다. 이전 준비 폴더·기존 사용자 창·승인 대기를 변경하지 않았습니다. |
| 구성·dry-run | 기본 방식 `flow-1f1f7dd6`, 기본 담당 A, A/B 모두 Codex, reporting ON 및 같은 프로젝트 ID입니다. [시작 계획](artifacts/goal-acceptance/latest-zip-start-plan.json)에서 Windows 호출 계획과 새 UTF-8 읽기·프로젝트 언어 지침을 확인했습니다. |
| 외부 Git 준비·실제 시작 | `C:\Users\hyunseop\Developer\workflow-studio-acceptance-lifecycle-20261011`에 별도 Git·격리된 기존 `AGENTS.md`·원본 ZIP을 준비했습니다. [외부 폴더 대조](artifacts/goal-acceptance/lifecycle-project-provenance.json)는 75개 파일 일치, [시작 증거](artifacts/goal-acceptance/lifecycle-startup/startup-evidence.json)는 공식 alpha.5의 `ready: true`를 기록합니다. |
| 초기 읽기·대기 | [실제 대화](artifacts/goal-acceptance/lifecycle-startup/startup-threads.json)와 [검증 요약](artifacts/goal-acceptance/lifecycle-startup/verification.json)에서 A/B 각 1개 턴 완료·idle을 확인했습니다. 둘 다 처음부터 Node UTF-8/ASCII escape 읽기를 사용하고 한국어로 올바른 역할·상태를 안내했으며 A만 다음 할 일을 묻고 B는 대기했습니다. A의 4개·B의 5개 명령은 모두 읽기·목록·Git 상태 조회, exit 0, 깨진 replacement 문자 0입니다. 시작 후 패키지 75개 해시 변경과 새 루트 개발 파일은 없습니다. |
| native preflight | [연결 검사](artifacts/goal-acceptance/lifecycle-startup/preflight.json)에서 최신 ZIP의 실제 A/B PID·프로세스 시작 시각 검증을 통과했습니다. 실제 CLI 창 종료나 화면 픽셀 검증은 아닙니다. |
| 실제 작업·승인·화면 | **미실행·미확인**. 자연어 개발 요청·승인 응답·작업 실행은 보내지 않았습니다. 실제 두 창 화면, 개발·독립 검증·질문 재개·자동 웹 보고 전체 흐름은 아직 확인되지 않았습니다. |

### 직전 ZIP `(1)` 수용 시험 — 보존 근거

시험 대상은 배포 웹에서 내려받은 `C:\Users\hyunseop\Downloads\MVP 실제 수용 시험-workflow (1).zip`입니다. 수정·재생성한 ZIP으로 바꾸지 않고 새 Git 시험 폴더에 원본 그대로 추출했습니다. 이전 실패 실행의 승인 대기와 이 새 시험은 별개입니다.

| 항목 | 현재 근거·상태 |
|---|---|
| 다운로드 원본 | 293,001바이트, ZIP 항목 75개. SHA256 `EBAEA7EAB7AEE19FE79C81AC2042145BC3E3B2DAF864F0879395D251EE9E0F22`. 문서 검토 담당이 원본을 읽어 확인했습니다. |
| 기본 구성 | schema 2, 기본 방식 `flow-1f1f7dd6`, A=계산 함수 작성/B=독립 검증, 둘 다 Codex·`configured`, 기본 담당 A, 자동 인계 ON·2단계. reporting ON 및 `projectId: 0ba03688-8315-4870-beba-6d906f888a93`를 확인했습니다. ZIP에는 다른 작업 방식도 있으므로 기본 방식과 혼동하지 않습니다. |
| 새 Git 시험 폴더·시작 | `C:\Users\hyunseop\Developer\workflow-studio-acceptance-20261011`에 원본을 추출했습니다. [ZIP 대조](artifacts/goal-acceptance/zip-provenance.json)에서 75개 파일 모두 배포 소스와 SHA256이 일치합니다. [시작 증거](artifacts/goal-acceptance/startup-evidence.json)는 `ready: true`, 공식 CLI `0.163.0-alpha.5`를 기록합니다. 루트에는 `.git`, `.workflow`, 기존 `AGENTS.md`, `README-workflow.md`, `workflow.mjs`만 있습니다. |
| 초기 읽기·대기 응답 | [시작 대화 기록](artifacts/goal-acceptance/startup-threads.json)에서 A/B 각각 1개 턴 완료·idle을 확인했습니다. A는 한국어로 실제 문서·배정·기존 상태를 요약하고 다음 할 일을 물었으며 B는 영어로 독립 검증 역할을 요약하고 대기했습니다. 읽기와 상태 확인만 수행했고 파일 작성·테스트 명령은 없었습니다. |
| 중복 시작 방지 | [시작 확인](artifacts/goal-acceptance/startup-checks.json)에서 다시 시작한 명령은 exit 1과 이미 열린 창을 사용하라는 오류로 끝났고, 기존 세션 파일의 바이트는 바뀌지 않았습니다. 새 작업이나 새 창을 추가한 시험이 아닙니다. |
| 원본 ZIP의 MCP 조회 | [ZIP MCP 읽기](artifacts/goal-acceptance/zip-mcp-read.json)에서 이 ZIP의 native 함수를 통해 새 A 세션으로 기존 연결 시험 `mcp-connection-check-1791658543270`의 이벤트 2개를 실제 조회했습니다. `isError: false`, `lastCursor: 2`이며 개발 작업 실행이나 실행기의 자동 보고 증거는 아닙니다. |
| 실제 두 창 표시 | 미확인. Sky 창 목록에서 Terminal을 반환하지 않아 직접 화면을 확인하지 못했습니다. 위 초기 안내의 프로토콜 기록이나 PID를 두 창의 렌더링 증거로 취급하지 않습니다. |
| 공식 CLI 승인 | 이전 실패 실행 `mv2rjk5k-2b3400f5`의 정확한 재시도 명령은 사용자 승인 응답 대기입니다. 새 시험의 요청과 승인 상태는 별도로 기록합니다. 승인 응답을 에이전트가 대신하지 않았습니다. |
| 자연어→A/B 개발·질문 재개·웹 기록 | 미실행. 기존 승인 대기와 혼동하지 않도록 이 새 시험의 자연어 작업 요청은 아직 보내지 않았습니다. 실행 후 새 실행 ID, A/B의 실제 파일·테스트, 같은 실행의 질문/답변/재개, 최종 결과·웹 보존 근거를 추가합니다. 개별 과거 시험을 합쳐 통과로 표시하지 않습니다. |

직전 ZIP `(1)`에서는 두 CLI 모두 PowerShell의 한국어 문서 출력이 깨져 읽기를 반복했고, 다섯 번째에 Node의 UTF-8 읽기와 ASCII escape 출력으로 내용을 회복했습니다. 최신 ZIP `(2)`는 첫 START 문서부터 해당 읽기 방식을 사용해 반복 없이 확인했고 B도 한국어로 안내했습니다. 이 개선 근거는 위 `(2)`의 실제 초기 턴이며 `(1)` 시험에 수정이 포함됐다고 취급하지 않습니다. 문서가 깨졌을 때 읽었다고 가정하거나 같은 파일을 다시 생성해 덮어쓰는 것을 해결로 취급하지 않습니다.

### 사용자가 직접 할 최소 시험

현재 직접 시험의 대상은 **Windows + Codex 두 담당**입니다. Node.js 20 이상, Git, Windows Terminal(`wt.exe`), 로그인된 공식 단독 Codex CLI가 필요합니다. 파일 작업에 성공한 버전은 `0.163.0-alpha.5` prerelease이며, 시작할 터미널이 실제로 선택하는 CLI 경로·버전을 먼저 확인합니다. 데스크톱 내장 실행 파일이나 이전 0.162.1을 같은 환경으로 간주하지 않습니다. 웹과 CLI에서 같은 사용자로 Workflow Studio를 연결해 둡니다.

이 PC의 최신 ZIP `(2)` 실기 폴더 **`C:\Users\hyunseop\Developer\workflow-studio-acceptance-lifecycle-20261011`**는 준비됐고 A/B 초기 대화도 이미 시작되어 요청을 기다립니다. **시작 명령을 반복하지 말고 아래 3번 화면 확인부터** 이어갑니다. `deployed-664f7560`은 MVP Git 저장소 아래의 해시·dry-run 검사 전용 폴더이므로 실제 CLI를 시작하지 않습니다. 직전 `workflow-studio-acceptance-20261011`의 창과 기존 승인 대기 창은 별개로 보존했습니다. 최신 창인지 프로젝트 경로로 구분합니다. 아래 1–2번과 명령 예시는 새 환경을 준비할 때만 사용합니다.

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
5. CLI가 승인 요청을 표시하면 대상 폴더와 해당 `run` 또는 `resume` 명령을 읽고 사용자가 허용 여부를 결정합니다. 기존 실패 시험의 승인창과 혼동하지 않습니다. 승인을 거부하거나 보류하면 중단·대기로 기록합니다. 전역 권한·sandbox·소켓 ACL 변경은 이 시험 절차에 없습니다.
6. 실행 ID를 보관하고, A의 실제 파일 작성·테스트 3/3 및 B의 별도 테스트 재실행 3/3을 각 창에서 확인합니다. 질문이 오면 질문한 CLI에 답하고 **같은 실행 ID**로 이어지는지 확인합니다. 시작 ACK는 접수 확인이며 완료가 아닙니다.
7. 웹의 작업 기록에서 같은 프로젝트·실행 ID의 인계와 최종 결과를 확인하고 새로고침 후에도 남는지 봅니다. 문제가 생기면 오류·실행 ID를 남깁니다. 상태 확인은 `node workflow.mjs status RUN_ID`로 한 번 할 수 있지만 실패한 실행을 새 run으로 덮거나 상한을 우회하지 않습니다.

위 기본 요청에서 질문이 발생하지 않았다면 **질문·답변 재개는 미시험**으로 남깁니다. A/B 파일 작업과 웹 기록이 성공해도 승인 처리·실제 두 창 표시·질문 재개 중 확인하지 않은 항목은 별도 대기로 기록합니다.

### Windows sandbox 오류의 별도 해결 실험

공식 prerelease **Codex 0.163.0-alpha.5** ZIP을 `artifacts/goal-sandbox` 안에만 풀고 공식 SHA256을 검증했습니다. `elevated` sandbox와 workspace 쓰기 경계를 유지한 직접 probe에서 파일 읽기·쓰기·assert가 성공했고, 실제 `codex exec`가 `sum.mjs`를 수정하고 Node 테스트 **3/3**을 통과했습니다.

0.162.1에서 실행을 막던 `node_repl.exe` runtime ACL 공유 위반은 공식 PR #51822를 포함한 수정판에서 해결됐습니다. 사용자 프로필 디렉터리 ACE 검사에는 비치명적 오류 32 경고가 남아 setup이 계속 진행했으므로 모든 경고가 사라진 것으로 표현하지 않습니다. 전역 설치·사용자 설정·권한 완화·다른 세션 종료는 하지 않았습니다. 공식 CLI 자체의 sandbox helper materialization은 정상 실행 과정에 포함됩니다.

근거: [진단 기록](artifacts/goal-sandbox/DIAGNOSIS.md), [sandbox probe](artifacts/goal-sandbox/sandbox-probe-result.json), [실제 Codex 실행](artifacts/goal-sandbox/exec-probe-result.json). 이 실험은 **prerelease 한 버전의 실행 환경 검증**이며 제품의 native A/B·웹 기록 통합 완료나 모든 안정 버전의 해결을 의미하지 않습니다.

## 0.3의 남은 수용 시험

1. 성공 배포 `664f7560fa7398b7feaadafba6d3603b2bcaafce`의 ZIP `(2)`는 75개 파일 대조·dry-run과 외부 Git 폴더 `workflow-studio-acceptance-lifecycle-20261011`의 실제 초기 읽기·대기·native preflight까지 확인했습니다. 같은 최신 창의 화면과 후속 실제 작업 흐름을 이어서 검증합니다. 직전 ZIP `(1)`과 혼동하지 않으며 소스·테스트·배포·ZIP의 연결 및 소유자 전용 접근 범위를 유지합니다.
2. 연결 시험에서 확인한 MCP 저장·웹 보존 경로를 실제 개발 실행기의 자동 보고와 연결합니다. 전송 실패·재시도·중복 이벤트·다른 사용자 접근·잘못된 프로젝트 지정도 확인합니다. 하나의 정상 연결 시험으로 모든 실패·소유권 조건까지 검증했다고 보고하지 않습니다.
3. 실제 다운로드 ZIP으로 두 native Codex 창을 열고 초기 읽기·대기 → 자연어 요청 → A/B 실제 파일 작업·독립 검증 → 질문·답변·같은 실행 재개 → 최종 결과·웹 기록까지 연결합니다. 이미 확인한 같은 native UUID의 A/B 파일 작업에 화면·사용자 입력·웹 보고를 더해 검증하며, 프로토콜 응답과 PID 생존만으로 화면 표시를 검증했다고 주장하지 않습니다.
4. 권한 거부·취소·시간 초과·CLI 종료·중복 시작/실행·재접속·전송 실패를 실제 조건에서 시험합니다. 종료가 불확실한 작업을 새 실행으로 우회하거나 타 세션을 종료하지 않습니다.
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
