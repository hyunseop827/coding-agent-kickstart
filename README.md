# Workflow Studio (가제)

바이브 코딩용 **Spring Initializr 같은 설정 사이트**입니다. 웹에서 작업 방식, A/B 에이전트(Claude Code·Codex CLI)의 역할과 지침, 프로젝트 컨텍스트를 정하면 내 프로젝트에 풀어 바로 쓸 시작 파일을 ZIP으로 만들어 줍니다. ZIP 안의 `node workflow.mjs start`가 담당별 새 터미널 창에서 공식 CLI를 열고 첫 지시로 프로젝트 문서를 읽힙니다.

**사이트:** <https://ai-workflow-studio.hs827.workers.dev/>

## 1차 MVP 범위와 사용 흐름

1. 사이트에서 작업 방식·프로젝트 설정·지침을 작성합니다. 내용은 이 브라우저에 자동 저장되고 JSON으로 백업·복원할 수 있습니다.
2. **ZIP 다운로드**를 누릅니다. 로그인·서버·DB가 필요 없습니다.
3. 내 프로젝트 폴더에 ZIP을 풉니다. 기존 `.workflow/`나 `workflow.mjs`가 있으면 먼저 백업하고 비교하세요.
4. 프로젝트 폴더에서 실행합니다.

   ```sh
   node workflow.mjs doctor   # 선택: 읽기 전용 준비 진단
   node workflow.mjs start
   ```

   `start`는 사용하는 담당마다 새 터미널 창(Windows는 Windows Terminal 새 창, macOS는 Terminal)을 열어 공식 CLI(`claude`·`codex`)를 대화형으로 실행하고, 첫 프롬프트로 자기 문서를 읽는 명령(`node workflow.mjs context --agent A|B`)을 지시합니다. 특정 CLI 버전을 요구하지 않고 세션 기록·시작 잠금을 만들지 않으며, 이후 할 일은 각 창에 직접 요청합니다. 다시 실행하면 창이 새로 열립니다.

   Node.js 20 이상과 선택한 공식 CLI의 설치·로그인이 필요합니다. Windows는 Windows Terminal도 필요합니다. 자세한 사용법은 ZIP의 `README-workflow.md`에 있습니다.

## 단계 계획

| 단계 | 내용 | 상태 |
| --- | --- | --- |
| 1단계 (1차 MVP) | 웹 생성기 → ZIP 다운로드 → `node workflow.mjs start`가 담당별 새 창에서 공식 CLI를 열고 프로젝트 문서를 읽힘 | 현재 배포 범위(단순 시작의 실제 PC 검증 전) |
| 2단계 | 템플릿(프리셋) 확정 → 그에 맞춘 자동 인계, 작업 현황(대시보드)·웹 기록 | 프리셋 보류. 자동 인계·작업 현황·웹 기록은 코드 보관, 1차 화면에서는 숨김 |
| 3단계 | 웹에서 프롬프트 입력(원격 제어) | 미구현 |

2단계 코드(`web/records.mjs`·`dashboard-state.mjs`·`web-connection.mjs`, ZIP의 기록 전송 템플릿, `server/`)는 지우지 않고 보관합니다. 화면의 작업 현황 메뉴·웹 기록 옵션과 ZIP의 기록 설정은 `web/features.mjs`의 `WEB_RECORDS_AVAILABLE` 한 곳에서 꺼져 있으며, 2단계에서 `true`로 바꾸면 돌아옵니다. 자동 인계(단계 편집기와 ZIP의 `run`/`resume` 실행기)도 같은 파일의 `AUTO_HANDOFF_AVAILABLE`로 꺼져 있습니다. 화면에서 숨기고 ZIP에서는 꺼진 상태로 만들되, 브라우저 저장 구성과 구성 백업에는 사용자의 단계 설정이 남습니다. 같은 스위치로 자동 작업 전용인 담당별 파일 수정 권한 설정도 숨깁니다. ZIP의 `start`는 자동 인계가 켜진 작업 방식에서만 2단계용 native 연결(버전 확인·세션 기록)을 쓰고, 꺼진 방식은 위의 단순 시작을 씁니다. 모든 작업 방식의 자동 인계와 웹 기록이 꺼진 1단계 ZIP의 안내 문서와 `workflow.mjs`는 두 기능을 2단계 예정으로만 적고, 그 명령(`run`·`resume`·`status`·`sync`·`connect`)은 안내만 출력합니다. 남은 일은 [후행 작업](docs/FOLLOW_UP.md)에 단계별로 정리했습니다.

## 구조

```
web/             웹 생성기 화면과 ZIP 템플릿(정적 자산 원본), features.mjs에 단계 스위치
scripts/         빌드 스크립트 — export-static.mjs: web/ → dist/
tests/           node:test 테스트
server/          2단계 보관용 웹 기록 서버(Node+SQLite, Workers+D1)
docs/            상태·후속 작업·배포·시나리오 문서, archive/에 이전 인계 문서
wrangler.jsonc   Cloudflare Workers 정적 자산 배포 설정(dist/)
dist/            빌드 결과(Git 제외)
```

## 개발 명령

Node.js 22.13 이상이 필요합니다(`.node-version`은 `22`). 테스트와 빌드는 Node 내장 모듈만 사용하므로 설치할 의존성이 없습니다.

```sh
npm test                          # 전체 테스트
npm run build                     # web/ → dist/ 정적 export
npx wrangler@4 deploy --dry-run   # 배포 묶음만 확인(업로드하지 않음)
```

Windows PowerShell에서도 같은 명령을 씁니다.

```powershell
npm test
npm run build
```

2단계 기록 서버를 로컬에서 띄울 때(기본 `http://127.0.0.1:4173`). 이 서버도 같은 `web/` 화면을 제공하므로 스위치가 꺼져 있으면 화면에는 생성기만 보이고, 기록 API는 그대로 동작합니다.

```sh
WORKFLOW_ADMIN_SECRET='<32자 이상 임의 값>' npm run serve:records
```

```powershell
$env:WORKFLOW_ADMIN_SECRET = '<32자 이상 임의 값>'; npm run serve:records
```

### 기존 클론 이전

정리 전(`mvp/` 아래) 구조로 쓰던 클론은 `mvp/.portable` → `.portable`, `mvp/artifacts` → `artifacts`로 옮긴 뒤 `mvp/`를 삭제하세요. `mvp/`는 `.gitignore`로 제외되어 남아 있어도 커밋되지 않습니다.

## 배포

Cloudflare Workers Builds(GitHub 연동)가 **main에 push하면 자동으로** 빌드해 `dist/`를 Worker `ai-workflow-studio`의 정적 자산으로 배포합니다. 서버 코드·DB·비밀값은 없습니다. 빌드 명령에 `npm test`가 들어 있어 **테스트가 실패하면 빌드가 실패하고 배포되지 않습니다.**

Cloudflare 대시보드에서 Worker `ai-workflow-studio`의 빌드 설정값:

| 항목 | 값 |
| --- | --- |
| Build command | `npm test && npm run build` |
| Deploy command | `npx wrangler@4 deploy` |
| Non-production branch deploy command (화면에 따라 Preview command) | `npx wrangler@4 versions upload` |
| Root directory | `/` (저장소 최상위) |
| Node.js 버전 | 최상위 `.node-version`(`22`) |

Wrangler는 의존성으로 설치하지 않고 `npx`로 메이저 버전 4를 고정해 실행합니다. GitHub Actions CI(`.github/workflows/ci.yml`)는 테스트와 빌드만 확인하며 배포하지 않습니다. 자세한 내용과 예전 배포 이력은 [배포 가이드](docs/DEPLOYMENT.md)에 있습니다.

## 문서

- [MVP 상태·검증 기록](docs/MVP_STATUS.md)
- [후행 작업(1·2·3단계)](docs/FOLLOW_UP.md)
- [배포 가이드](docs/DEPLOYMENT.md)
- [사용 시나리오](docs/SCENARIOS.md) (2026-10-14 기준)
- 보관: [프로젝트 인계 문서](docs/archive/AGENT_WORKFLOW_PROJECT_HANDOFF.md), [이전 개발·실행 가이드](docs/archive/MVP_README.md), [이전 저장소 README](docs/archive/ROOT_README.md)

로컬 검증 근거 폴더 `artifacts/`는 Git에 포함되지 않으므로 문서의 근거 링크 일부는 clone만으로 열리지 않습니다.
