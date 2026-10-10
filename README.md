# Workflow Studio MVP

웹에서 프로젝트와 작업 방식, A/B 각각의 역할·지침·공식 CLI를 설정하고 ZIP으로 내려받습니다. 프로젝트에서 `node workflow.mjs start` 한 명령으로 시작합니다. 현재 0.3은 실제 CLI 창 연결과 웹 기록 저장을 통합 중입니다. 완료 여부와 실제 시험 근거는 [MVP_STATUS.md](MVP_STATUS.md)를 따릅니다.

## 사용자 흐름

1. 프로젝트 이름·컨텍스트·공통 작업 지침을 입력합니다.
2. 작업 방식마다 A/B의 역할·개별 지침·CLI를 독립적으로 선택합니다. 기본 대화 담당은 A/B 중 선택하고, 단독 작업도 구성할 수 있습니다.
3. 자동 인계 탭에서 단계 담당·완료 조건·완료/수정 분기·실행 상한을 정합니다.
4. 웹에서 ZIP을 내려받아 실제 프로젝트 폴더에 압축을 풉니다. 기존 `.workflow/`와 `workflow.mjs`가 있으면 먼저 비교·백업합니다.
5. Node.js 20 이상과 선택한 공식 CLI 설치·로그인을 준비합니다. Windows에서는 Windows Terminal(`wt.exe`)이 필요합니다. 실제 파일 작업·독립 검증 시험은 공식 Codex **0.163.0-alpha.5**로 수행했습니다. 0.162.1은 이 PC의 sandbox 오류로 실패했으므로 같은 결과를 보증하지 않습니다.
6. `node workflow.mjs start`를 실행합니다. 두 담당의 CLI가 문서와 기존 상태를 읽고 사용자의 요청을 기다립니다. 시작만으로 구현·테스트·리뷰를 실행하지 않습니다.
7. 기본 대화 담당에게 자연어로 작업을 요청합니다. 요청별 실행기가 설정된 단계와 분기에 따라 자동 인계합니다.
8. 각 CLI 창과 웹의 작업 기록에서 실제 진행·인계·질문·결과를 확인합니다. 질문에는 요청한 CLI에서 답변하고 같은 실행을 이어갑니다.

Codex 작업은 처음 시작한 공식 CLI 대화에 연결합니다. Claude의 별도 작업 세션 실행 경로는 유지하지만 초기 창에 실제 작업을 표시하는 연결은 미완료입니다. Windows + Codex 두 담당 구성을 우선 검증하고 있습니다.

## 웹 기록과 인증

설정은 브라우저 localStorage에 저장하고 JSON 백업·복원을 제공합니다. ZIP 다운로드 시 로그인한 사용자의 프로젝트 기록 공간을 생성합니다. 실행 기록은 서버의 D1에 사용자별로 보존하며 웹을 새로고침해도 남습니다.

CLI 기록 전송은 Sites가 제공하는 관리형 MCP 연결을 사용합니다. 처음 사용할 때 Codex의 Plugins → Personal → Created by you에서 Workflow Studio를 Install/Connect 해야 합니다. 웹 배포와 MCP 연결 성공은 별도 검증 대상입니다. ZIP에는 토큰이나 서비스 비밀키를 넣지 않습니다.

전송 대상은 공개 진행 메시지와 인계·질문·답변·결과·검증 근거입니다. 비공개 내부 추론은 포함하지 않습니다. 미전송 기록은 프로젝트 안에 보존하고 전송 실패를 명시합니다. 인증되지 않거나 다른 사용자의 프로젝트인 요청은 거부합니다.

별도 설치할 로컬 연결 앱이나 자체 상주 중계 서버는 없습니다. ZIP의 실행기는 요청을 처리하는 동안 동작하고, Codex의 공식 app-server는 공식 CLI 세션을 담당합니다. 공식 프로세스의 수명과 OS별 실제 검증 범위는 검증 기록을 확인하세요. 웹에서 새 명령을 내리는 원격 제어는 이번 MVP 범위가 아닙니다.

## 요청 실행과 복구

일반 사용자는 시작 후 CLI에 요청하면 됩니다. 생성 지침은 아래 명령을 CLI가 호출하도록 안내합니다.

```sh
node workflow.mjs run --request-file .workflow/requests/task.md --detach
node workflow.mjs status
node workflow.mjs resume RUN_ID --answer-file .workflow/requests/answer.md --detach
node workflow.mjs resume RUN_ID --retry --detach
```

대화형 CLI 안에서 실행할 때는 `--detach`로 시작 확인과 실행 ID를 받은 뒤 현재 대화 턴을 끝내야 합니다. 그 다음 같은 담당 대화가 실제 단계를 받을 수 있습니다. 사용자에게 매번 명령 실행이나 프롬프트 전달을 맡기지 않습니다.

Windows에서 CLI의 격리된 셸은 공식 Codex의 로컬 제어 소켓 접근을 거부할 수 있습니다. 생성 지침은 `run`·`resume` 실행기 명령에 한정해 **CLI의 공식 승인 요청**을 사용하도록 안내합니다. 사용자가 승인하거나 기존 허용 규칙이 적용되어야 실행합니다. 승인이 불가능하거나 거부되면 중단하며, 소켓 ACL·sandbox 설정을 바꾸지 않습니다. 각 단계의 파일 작업은 기존 `configured` 권한을 유지합니다. 실제 승인 후 전체 동작은 현재 수용 시험 대상입니다.

재시도는 실패 원인을 확인하고 사용자가 요청한 경우에만 합니다. 실행 상한은 재개해도 초기화하지 않습니다. 프로젝트 잠금으로 중복 실행을 막고, 이전 작업 종료를 확인할 수 없으면 잠금을 유지합니다. `.workflow/runs/<RUN_ID>/state.json`에 원래 설정·문서 스냅샷과 단계 결과가 남습니다.

공식 CLI의 로그인·승인·보호 정책을 유지합니다. native Codex의 `configured`는 기존 정책을 따릅니다. alpha.5에는 실험적인 설정 변경 API가 있지만 같은 대화의 권한을 자동 단계 후 안전하게 복원하는 경로를 아직 검증하지 않았으므로 native Codex `project` 모드는 현재 명시적으로 거부합니다. 권한 실패를 우회하거나 완료로 처리하지 않습니다.

## 개발과 검증

개발 서버는 Node.js 22.13 이상과 npm 의존성이 필요합니다. ZIP 사용자의 런타임 조건과 개발 서버 조건은 다릅니다.

```sh
npm ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_confused_havok.sql
npm run dev
npm test
```

로컬 주소는 `http://127.0.0.1:5173`입니다. 기록 접근 시 로그인 안내를 누르면 공식 starter의 로컬 시험 계정으로 연결됩니다. 이 로컬 인증 시험을 배포 사이트의 실제 OAuth 검증으로 보고하지 않습니다.

Sites 배포는 공식 source/build/package 도구로 수행합니다. `dist/`는 빌드 결과이며 직접 편집하지 않습니다. 배포 시 D1 마이그레이션을 적용합니다. 기존 사이트 주소와 소유자 전용 접근 범위를 유지합니다.

## 소스 구조

- `public/index.html`, `style.css`, `app.mjs`: 설정 화면
- `public/records.mjs`: 프로젝트·실행 선택과 서버 기록 조회
- `public/package.mjs`: 구성 검증, 문서와 ZIP 생성
- `public/launcher-template.mjs`: 공식 CLI 시작 스크립트
- `public/native-codex-template.mjs`: 공식 Codex native 대화 연결
- `public/handoff-model.mjs`, `handoff-runtime.mjs`: 실행 그래프, 인계·질문·재개·잠금
- `app/api/[...path]/route.ts`, `app/mcp/route.ts`: 웹 API와 관리형 MCP
- `lib/workflow-store.mjs`, `db/schema.ts`, `drizzle/`: 사용자별 기록과 마이그레이션
- `tests/`: 자동 테스트. 실제 공식 CLI 및 화면 시험과 구분합니다.

개발용 웹 서버는 사용자의 로컬 연결 프로그램이 아닙니다. 사용자는 배포된 웹에서 받은 ZIP을 자신의 프로젝트에서 실행합니다.
