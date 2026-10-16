# Workflow Studio (가제)

바이브 코딩용 **Spring Initializr 같은 설정 사이트**입니다. 웹에서 개발 OS(macOS·Windows), 프로젝트, 작업 방식(템플릿 또는 직접 작성)과 담당 1~3명(Claude Code·Codex CLI)의 역할·모델을 정하면 프로젝트 폴더를 ZIP으로 만들어 줍니다. 압축을 푼 폴더의 터미널에서 `./workflow` 하나로 담당마다 새 창이 열리고, 각 CLI가 첫 지시에 따라 자기 문서를 읽고 시작합니다. 사용자 PC에는 쓰려는 CLI의 설치·로그인만 있으면 됩니다.

**사이트:** <https://ai-workflow-studio.hs827.workers.dev/>

## 1차 MVP 범위와 사용 흐름

2026-10-17부터 1단계 화면과 ZIP은 [1단계 설계](docs/STAGE1_DESIGN.md)를 따릅니다(브랜치 `feature/mvp1-no-node-start`. main 병합과 함께 배포가 바뀜).

1. 사이트에서 **개발 OS**(macOS 또는 Windows. Linux는 준비 중)를 고르고, **프로젝트 이름**(압축을 풀면 생기는 폴더 이름)과 설명(선택. 비우면 처음 실행할 때 담당과 함께 정리)을 적습니다.
2. **작업 방식**을 정합니다. 템플릿을 고르거나(아직 등록된 템플릿 없음) 직접 작성에서 담당 수(1~3명)와 담당마다 역할 이름·역할 문서, 공통 지침(선택)을 적습니다. **담당 설정**에서 담당마다 CLI(Claude Code·Codex)와 모델(선택)을 고릅니다. 설정은 이 브라우저에 자동 저장됩니다.
3. **ZIP 다운로드**를 누릅니다. 로그인·서버·DB가 필요 없습니다. ZIP에는 `<프로젝트 이름>/` 폴더가 통째로 들어 있고, 고른 OS에서만 실행됩니다.
4. 압축을 풀고 그 폴더의 터미널에서 실행합니다.

   ```sh
   ./workflow
   ```

   Windows의 cmd(명령 프롬프트)에서는 `workflow`입니다. 실행기는 OS와 CLI 설치를 확인하고, Git 저장소로 만들지(`git init`)와, 프로젝트 설명이 비어 있으면 누구와 정리할지 물은 뒤 담당 수만큼 새 창(macOS는 Terminal, Windows는 기본 터미널)을 열어 각 CLI를 웹에서 고른 모델과 첫 지시로 시작합니다. 각 담당은 자기 문서를 읽고 요청을 기다립니다. 담당끼리 넘길 내용은 사용자가 그 창에 옮깁니다. 모델은 CLI 안에서 `/model`로 바꿉니다.

   설정한 CLI의 설치와 로그인만 미리 해 두면 됩니다. 자세한 사용법은 ZIP의 `README-workflow.md`에 있습니다.

## 단계 계획

| 단계 | 내용 | 상태 |
| --- | --- | --- |
| 1단계 (1차 MVP) | 웹(개발 OS, 담당 1~3명의 역할·CLI·모델) → ZIP 다운로드 → 압축을 푼 폴더에서 `./workflow`(cmd는 `workflow`)가 담당별 새 창에서 공식 CLI를 열고 자기 문서를 읽힘. 사용자 PC에는 CLI만 필요 | 2026-10-17 이 구성으로 교체해 main 반영·배포(`9f046da` 이후). GitHub CI `test`·`e2e`·`windows` 통과(`3c1520a`). 실제 PC·실제 CLI 검증 전([설계 10절](docs/STAGE1_DESIGN.md#10-실제-pc에서만-확인할-수-있는-것)) |
| 2단계 | 템플릿(프리셋) 확정 → 그에 맞춘 자동 인계, 작업 현황(대시보드)·웹 기록 | 프리셋 보류. 자동 인계·작업 현황·웹 기록은 코드 보관, 1차 화면에서는 숨김 |
| 3단계 | 웹에서 프롬프트 입력(원격 제어) | 미구현 |

예전 생성기 화면은 `web/stage2-builder.html`(+ `app.mjs`)로 바이트 그대로 옮겨 보관합니다. 공개 배포(`dist/`)에는 없고 2단계 기록 서버에서만 열립니다. 이 문단의 스위치와 `workflow.mjs` 이야기는 그 보관 화면과 그 ZIP에 대한 것입니다. 2단계 코드(`web/records.mjs`·`dashboard-state.mjs`·`web-connection.mjs`, ZIP의 기록 전송 템플릿, `server/`)는 지우지 않고 보관합니다. 화면의 작업 현황 메뉴·웹 기록 옵션과 ZIP의 기록 설정은 `web/features.mjs`의 `WEB_RECORDS_AVAILABLE` 한 곳에서 꺼져 있으며, 2단계에서 `true`로 바꾸면 돌아옵니다. 자동 인계(단계 편집기와 ZIP의 `run`/`resume` 실행기)도 같은 파일의 `AUTO_HANDOFF_AVAILABLE`로 꺼져 있습니다. 화면에서 숨기고 ZIP에서는 꺼진 상태로 만들되, 브라우저 저장 구성과 구성 백업에는 사용자의 단계 설정이 남습니다. 같은 스위치로 자동 작업 전용인 담당별 파일 수정 권한 설정도 숨깁니다. ZIP의 `start`는 자동 인계가 켜진 작업 방식에서만 2단계용 native 연결(버전 확인·세션 기록)을 쓰고, 꺼진 방식은 위의 단순 시작을 씁니다. 모든 작업 방식의 자동 인계와 웹 기록이 꺼진 1단계 ZIP의 안내 문서와 `workflow.mjs`는 두 기능을 2단계 예정으로만 적고, 그 명령(`run`·`resume`·`status`·`sync`·`connect`)은 안내만 출력합니다. 남은 일은 [후행 작업](docs/FOLLOW_UP.md)에 단계별로 정리했습니다.

## 구조

```
web/             1단계 화면(index.html, stage1-*.mjs)과 보관한 2단계 생성기(stage2-builder.html, app.mjs, ZIP 템플릿), features.mjs에 2단계 스위치
scripts/         빌드 스크립트 — export-static.mjs: web/ → dist/, site-headers.mjs: dist/_headers 보안 헤더
tests/           node:test 테스트(npm test, Cloudflare 빌드에서도 실행)
e2e/             브라우저 E2E 시험 — 별도 패키지(Playwright 1.56.1·axe-core 4.13.0 고정), 루트 의존성 0 유지
server/          2단계 보관용 웹 기록 서버(Node+SQLite, Workers+D1)
docs/            상태·후속 작업·배포·시나리오 문서, archive/에 이전 인계 문서
wrangler.jsonc   Cloudflare Workers 정적 자산 배포 설정(dist/)
dist/            빌드 결과(Git 제외)
```

## 개발 명령

Node.js 22.13 이상이 필요합니다(`.node-version`은 `22`). 테스트와 빌드는 Node 내장 모듈만 사용하므로 설치할 의존성이 없습니다. 브라우저 E2E만 `e2e/` 폴더의 별도 패키지를 씁니다(아래).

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

### 브라우저 E2E

`npm run test:e2e`는 `npm run build` 뒤 `dist/`를 임시 로컬 정적 서버(무작위 포트)로 띄우고 headless Chromium의 데스크톱 1440px·모바일 390px에서 1단계 화면(`web/index.html` + `stage1-app.mjs`)의 흐름을 확인합니다(시험 24개, 약 17초). 확인 내용: 콘솔 오류·실패 요청·`/api`·2단계 모듈(`package.mjs`·`app.mjs`) 요청 0, 개발 OS 선택(Linux는 선택 불가, 키보드 이동), 사용법·파일 미리보기 대화상자(Escape·포커스 복귀), 입력 누락 목록의 화면 순서와 포커스, 직접 작성 담당 1·2·3명의 카드 수와 CLI·모델 칸, 빈 템플릿 안내와 시험용 템플릿 목록(브라우저에서 `stage1-templates.mjs`를 바꿔 끼움)의 읽기 전용 역할과 그 ZIP, macOS·Windows ZIP의 파일 목록·내용·권한(모든 항목이 made by Unix, `workflow`만 0755·나머지 0644)과 줄 끝·BOM, 받은 macOS ZIP을 공백·한글 경로에 풀어 스텁 명령으로 실행한 `./workflow --dry-run`, 다운로드 뒤 시작 안내(설정을 바꾸면 받은 파일 이름 줄이 사라짐)와 `./workflow` 복사, 새로고침 뒤 입력 유지, 뒤로·앞으로 이동 뒤 라디오·CLI 선택과 ZIP의 일치(다른 탭이 설정을 바꾼 경우 — 이 탭은 저장을 멈춤, 브라우저 저장이 막힌 경우), 잘못된 값과 Codex에 남은 Claude Code 별칭의 칸별 오류와 표시, Chromium 접근성 트리의 펼침 상자·모델 칸 이름, 2단계 저장 구성(`workflow-studio.config.v2`)을 건드리지 않음과 읽지 못한 1단계 저장값 보관, 가로 넘침 없음. 실제 AI 모델이나 CLI 창은 실행하지 않습니다.

임시 서버는 배포와 같은 보안 헤더(`dist/_headers`)를 붙이므로 CSP 위반이나 헤더 관련 콘솔 경고가 있으면 시험이 실패하고, 다른 출처의 iframe에 페이지가 뜨지 않는지도 확인합니다. 접근성은 axe-core로 첫 화면·사용법과 파일 미리보기 대화상자·입력 누락 목록·잘못된 모델 ID·담당 3명·템플릿 선택·빈 템플릿 목록에서 위반 0을 확인합니다.

Playwright와 axe-core는 루트가 아닌 `e2e/`에만 정확한 버전(Playwright 1.56.1·Chromium 141, axe-core 4.13.0)으로 고정되어 있어 루트 `npm ci`와 Cloudflare 빌드에는 영향이 없습니다. 처음 한 번 `e2e/` 의존성과 그 버전에 맞는 Chromium을 설치합니다.

```sh
npm ci --prefix e2e                                         # e2e/ 의존성만 설치(브라우저는 받지 않음)
npx --prefix e2e playwright install --only-shell chromium   # 처음 한 번: 맞는 headless Chromium 설치
npm run test:e2e                                            # 빌드 후 브라우저 E2E
```

- 같은 버전의 브라우저가 이미 있으면 설치 대신 그 폴더를 `PLAYWRIGHT_BROWSERS_PATH`로 지정합니다(예: Chromium revision 1194가 있는 `/opt/pw-browsers`).
- Linux에서 브라우저 실행 라이브러리가 없으면 설치 명령에 `--with-deps`를 더합니다(apt를 쓰므로 root 또는 sudo 필요).
- 실패한 시험은 `e2e/test-results/`에 스크린샷(`.png`)과 콘솔·요청 기록(`.json`)을 남깁니다(Git 제외). 다음 실행 시작 때 지워집니다.
- `dist/`가 이미 최신이면 `npm --prefix e2e test`로 시험만 실행할 수 있습니다.
- Windows PowerShell에서도 같은 명령이지만 Windows에서는 아직 실행해 보지 않았습니다.

### main 병합 전 확인 (작업 규칙)

Cloudflare 빌드는 `npm test && npm run build`만 실행하므로 **브라우저 E2E가 실패해도 배포는 막히지 않습니다**. GitHub Actions의 E2E는 main push 뒤 Cloudflare 배포와 따로 돌기 때문에 배포를 막지 못하고, 실패하면 이미 배포된 뒤입니다. 그래서 main에 병합·push하기 전에 로컬에서 다음 두 명령이 모두 통과해야 합니다. 화면(`web/`)을 바꾸지 않은 변경도 같습니다.

```sh
npm test
npm run test:e2e
```

push 뒤 GitHub Actions의 `Browser E2E (Chromium)`가 실패하면 원인을 고치거나 되돌리는 커밋을 바로 push해 다시 배포합니다. 배포 차단 범위와 Cloudflare 빌드에 E2E를 넣지 않은 이유는 [배포 가이드](docs/DEPLOYMENT.md#배포를-막는-시험의-범위)에 있습니다.

### 2단계 기록 서버

2단계 기록 서버를 로컬에서 띄울 때(기본 `http://127.0.0.1:4173`). 이 서버는 `web/`을 그대로 제공하므로 `/`는 1단계 화면이고, 보관한 2단계 생성기 화면은 `/stage2-builder.html`에서 열립니다(공개 배포 `dist/`에는 없음). 스위치가 꺼져 있으면 그 화면에는 생성기만 보이고, 기록 API는 그대로 동작합니다.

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

모든 응답에는 `npm run build`가 `scripts/site-headers.mjs`로 만드는 `dist/_headers`의 보안 헤더(페이지에 필요한 것만 허용하는 CSP, `nosniff`, `X-Frame-Options` 등)가 붙습니다. 값과 근거, 배포 뒤 `curl -sI`로 확인하는 방법은 [배포 가이드의 보안 헤더 절](docs/DEPLOYMENT.md#보안-헤더)에 있습니다.

Cloudflare 대시보드에서 Worker `ai-workflow-studio`의 빌드 설정값:

| 항목 | 값 |
| --- | --- |
| Build command | `npm test && npm run build` |
| Deploy command | `npx wrangler@4 deploy` |
| Non-production branch deploy command (화면에 따라 Preview command) | `npx wrangler@4 versions upload` |
| Root directory | `/` (저장소 최상위) |
| Node.js 버전 | 최상위 `.node-version`(`22`) |

Wrangler는 의존성으로 설치하지 않고 `npx`로 메이저 버전 4를 고정해 실행합니다. GitHub Actions CI(`.github/workflows/ci.yml`)는 테스트·빌드(job `test`), 그 뒤 브라우저 E2E(job `e2e`, 실패 시 스크린샷 업로드), 그리고 `windows-latest`에서 1단계 실행기 시험(job `windows`, `node --test "tests/stage1-*.test.mjs"`: cmd·Windows PowerShell 5.1·실제 창)을 확인하며 배포하지 않습니다. `windows` job은 2026-10-17에 추가했고 아직 한 번도 돌지 않았습니다. 원격에는 main만 두므로 첫 결과는 main push(곧 배포)와 함께 나옵니다([설계 9절](docs/STAGE1_DESIGN.md#9-검증-계획)). 실패하면 바로 고치거나 되돌리는 커밋을 push합니다. **브라우저 E2E는 Cloudflare 빌드 명령에 들어 있지 않으므로 E2E 실패는 배포를 막지 않습니다.** 위 [병합 전 확인](#main-병합-전-확인-작업-규칙)을 지킵니다. 자세한 내용과 예전 배포 이력은 [배포 가이드](docs/DEPLOYMENT.md)에 있습니다.

## 문서

- [에이전트 인계(먼저 읽기)](docs/AGENT_HANDOFF.md)
- [MVP 상태·검증 기록](docs/MVP_STATUS.md)
- [후행 작업(1·2·3단계)](docs/FOLLOW_UP.md)
- [배포 가이드](docs/DEPLOYMENT.md)
- [사용 시나리오](docs/SCENARIOS.md) (2026-10-14 기준)
- 보관: [프로젝트 인계 문서](docs/archive/AGENT_WORKFLOW_PROJECT_HANDOFF.md), [이전 개발·실행 가이드](docs/archive/MVP_README.md), [이전 저장소 README](docs/archive/ROOT_README.md)

로컬 검증 근거 폴더 `artifacts/`는 Git에 포함되지 않으므로 문서의 근거 링크 일부는 clone만으로 열리지 않습니다.
