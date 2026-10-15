# Workflow Studio (가제)

웹 생성기에서 작업 방식·A/B 에이전트(Claude/Codex CLI)·지침·프로젝트 컨텍스트를 설정해 ZIP을 받고, 프로젝트 폴더에 푼 뒤 `node workflow.mjs start`로 각 CLI에 문서를 넣어 작업을 시작하는 도구입니다.

## 1차 MVP 범위

- **포함:** 웹 생성기(정적 페이지) → 설정·문서 ZIP 다운로드 → ZIP 안의 실행 명령(`node workflow.mjs start`). 로그인·서버·DB가 필요 없습니다.
- **2단계로 미룸:** 작업 현황(대시보드)과 웹 기록 서버. 코드는 `server/`에 보관하며 1차 배포에는 포함하지 않습니다.

## 구조

```
web/             웹 생성기 화면과 ZIP 템플릿(정적 자산 원본)
scripts/         빌드 스크립트 — export-static.mjs: web/ → dist/
tests/           node:test 테스트
server/          2단계 보관용 웹 기록 서버(Node+SQLite, Workers+D1)
docs/            상태·후속 작업·배포·시나리오 문서, archive/에 이전 인계 문서
wrangler.jsonc   Cloudflare Workers 정적 자산 배포 설정(dist/)
dist/            빌드 결과(Git 제외)
```

## 개발 명령

Node.js 22.13 이상이 필요합니다. 테스트와 빌드는 Node 내장 모듈만 사용하므로 의존성 설치가 필요 없습니다.

```sh
npm test         # 전체 테스트
npm run build    # web/ → dist/ 정적 export
```

2단계 기록 서버를 로컬에서 띄울 때(기본 `http://127.0.0.1:4173`):

```sh
WORKFLOW_ADMIN_SECRET='<32자 이상 임의 값>' npm run serve:records
```

```powershell
$env:WORKFLOW_ADMIN_SECRET = '<32자 이상 임의 값>'; npm run serve:records
```

### 기존 클론 이전

정리 전(`mvp/` 아래) 구조로 쓰던 클론은 `mvp/.portable` → `.portable`, `mvp/artifacts` → `artifacts`로 옮긴 뒤 `mvp/`를 삭제하세요. `mvp/`는 `.gitignore`로 제외되어 남아 있어도 커밋되지 않습니다.

## 배포

Cloudflare Workers Builds(GitHub 연동)가 main push 시 `dist/`를 Worker `ai-workflow-studio`의 정적 자산으로 배포합니다.

| 항목 | 값 |
| --- | --- |
| Build command | `npm test && npm run build` |
| Deploy command | `npx wrangler@4 deploy` |
| Non-production branch deploy command (화면에 따라 Preview command) | `npx wrangler@4 versions upload` |
| Root directory | `/` (저장소 최상위) |
| Node.js 버전 | 최상위 `.node-version`(`22`) |

Wrangler는 의존성으로 설치하지 않고 `npx`로 메이저 버전 4를 고정해 실행합니다. GitHub Actions CI(`.github/workflows/ci.yml`)는 테스트와 빌드만 확인하며 배포하지 않습니다.

## 문서

- [MVP 상태·검증 기록](docs/MVP_STATUS.md)
- [후행 작업](docs/FOLLOW_UP.md)
- [배포 가이드](docs/DEPLOYMENT.md)
- [사용 시나리오](docs/SCENARIOS.md)
- 보관: [프로젝트 인계 문서](docs/archive/AGENT_WORKFLOW_PROJECT_HANDOFF.md), [이전 개발·실행 가이드](docs/archive/MVP_README.md), [이전 저장소 README](docs/archive/ROOT_README.md)

로컬 검증 근거 폴더 `artifacts/`는 Git에 포함되지 않으므로 문서의 근거 링크 일부는 clone만으로 열리지 않습니다.
