# 배포 가이드

## 현재 배포 — 1단계 정적 생성기 (Cloudflare Workers Builds)

| 항목 | 값 |
| --- | --- |
| 주소 | <https://ai-workflow-studio.hs827.workers.dev/> |
| Worker | `ai-workflow-studio` — 정적 자산만 배포. Worker 스크립트·바인딩·비밀값·DB 없음 |
| 설정 파일 | 최상위 `wrangler.jsonc` (`assets.directory`: `./dist`) |
| 배포 방식 | GitHub 연동 Workers Builds. `main` push 시 자동 빌드·배포 |
| 첫 배포 | 2026-10-15 성공 |

근거 구분: 주소와 첫 배포 성공은 사용자가 브라우저와 Cloudflare 대시보드에서 확인한 것입니다. 이 저장소의 작업 환경은 프록시 때문에 `*.workers.dev`에 접속할 수 없어 배포 주소를 직접 확인하지 못했습니다. 이 환경에서는 로컬 빌드·`--dry-run`·로컬 브라우저까지만 확인합니다.

배포 흐름은 다음과 같습니다. 대시보드에 넣는 명령 전체는 [README의 배포 절](../README.md#배포)에 있습니다.

1. `main`에 push하면 Workers Builds가 Build command `npm test && npm run build`를 실행합니다. **테스트가 하나라도 실패하면 빌드가 실패하고 배포하지 않습니다.** 브라우저 E2E(`e2e/`)는 이 명령에 없으므로 배포를 막지 않습니다([아래](#배포를-막는-시험의-범위)).
2. 빌드가 성공하면 Deploy command `npx wrangler@4 deploy`가 `dist/`를 올립니다.
3. `main` 이외 브랜치 빌드를 켠 경우에는 `npx wrangler@4 versions upload`로 버전만 올리고 production 배포는 하지 않습니다.

로컬에서 배포 묶음만 확인할 때(업로드하지 않음):

```sh
npm run build
npx wrangler@4 deploy --dry-run
```

1단계 화면에는 작업 현황 메뉴와 웹 기록 옵션이 없고(`web/features.mjs`의 `WEB_RECORDS_AVAILABLE = false`), 생성기는 API를 호출하지 않으며 ZIP에 기록 설정을 넣지 않습니다. 자동 인계 편집기와 자동 작업 전용 파일 수정 권한 설정도 숨겨져 있고 ZIP은 자동 인계가 꺼진 상태로 만들어집니다(`AUTO_HANDOFF_AVAILABLE = false`). 그래서 ZIP의 `start`는 담당별 새 창에서 공식 CLI를 여는 단순 시작을 씁니다.

### 배포를 막는 시험의 범위

2026-10-15(⑥) 기준입니다. 배포를 실제로 막는 것은 Cloudflare 빌드 명령 안의 `npm test`와 `npm run build`뿐입니다. 브라우저 E2E는 배포를 막지 않습니다.

| 확인 | 실행 시점 | 배포를 막나 |
| --- | --- | --- |
| `npm test`(Node 내장 모듈, 418개) | Cloudflare Build command, main push마다 | **예** — 실패하면 빌드 실패, 배포 안 함 |
| `npm run build`(정적 export) | 같은 Build command | **예** |
| GitHub Actions job `test`(`npm test`·`npm run build`) | 모든 브랜치 push·PR | 아니오 — Cloudflare 빌드와 따로, 동시에 실행 |
| GitHub Actions job `e2e`(브라우저 E2E, `test` 성공 뒤) | 모든 브랜치 push·PR | 아니오 — main에서는 배포와 동시 또는 배포 뒤에 끝남 |
| 로컬 `npm run test:e2e` | main 병합·push 전([README의 작업 규칙](../README.md#main-병합-전-확인-작업-규칙)) | 규칙으로만 지킴 |

**Cloudflare 빌드에 E2E를 넣지 않은 이유.** 근거는 Cloudflare 공식 문서 원문(`cloudflare/cloudflare-docs` 저장소 `e416090`, 2026-10-15의 `src/content/docs/workers/ci-cd/builds/build-image.mdx`·`limits-and-pricing.mdx`·`build-caching.mdx`)과 이 저장소의 Playwright 1.56.1 출력입니다. Cloudflare 빌드에서 실제로 시도하지는 않았습니다(대시보드 설정 변경은 사용자 몫이고 이 작업에서는 배포하지 않음).

1. **Chromium 실행 라이브러리:** 빌드 이미지는 Ubuntu 24.04(x86_64)이고 문서에 apt 사전 설치 패키지 26개(curl·git·build-essential·libgbm1·libvips-dev 등)가 있습니다. Playwright 1.56.1의 headless shell 실행 파일(`headless_shell.real`)이 직접 링크하는 라이브러리 가운데 `libatk-1.0`·`libatk-bridge-2.0`·`libatspi`·`libXcomposite`·`libXdamage`·`libXfixes`·`libXrandr`·`libxkbcommon`·`libasound`는 이 26개 패키지와 그 의존성을 Ubuntu 24.04 저장소(noble main·universe)로 모의 설치(`apt-get -s install`)해도 깔리지 않습니다(추천 패키지 포함도 같음). `libnss3`·`libnspr4`·`libgbm1`·`libX11`·`libxcb` 등은 `libvips-dev` 의존성으로 함께 깔립니다. 실제 이미지에 문서에 없는 패키지가 더 있을 수 있어 확정은 아니지만, 빌드 명령에서 apt(root·sudo)를 쓸 수 있는지도 문서에 없어 `--with-deps`가 동작한다고 볼 근거가 없습니다. 판단: 별도 설치 없이는 headless Chromium이 실행되지 않을 가능성이 높습니다.
2. **브라우저 내려받기:** 문서에 금지 조항은 없지만, 빌드 캐시는 패키지 관리자 캐시(`.npm` 등)와 지정 프레임워크 폴더만 저장하고 Playwright 브라우저 폴더는 대상이 아닙니다. 그래서 배포할 때마다 headless shell(이 컨테이너에서 풀린 크기 약 323MB)을 다시 받아야 하고, 그 다운로드·apt 실패도 배포 실패가 됩니다.
3. **한도:** 빌드 제한 시간 20분, 메모리 8GB, 디스크 20GB, 무료 요금제 월 3,000분입니다. E2E 자체(약 6초)는 한도에 문제가 없지만 설치 시간이 매 배포에 더해집니다.
4. **루트 의존성 0:** 넣으려면 Build command를 `npm test && npm run build && npm ci --prefix e2e && npx --prefix e2e playwright install ... && npm --prefix e2e test`처럼 바꿔야 하므로, 의존성 없는 가벼운 빌드라는 지금의 전제가 깨집니다.

결론: 기본값대로 Cloudflare 빌드에는 넣지 않습니다. 대신 (1) main 병합·push 전 로컬 `npm test`·`npm run test:e2e` 통과를 작업 규칙으로 두고(README), (2) push 뒤 GitHub Actions `e2e`가 실패하면 수정 또는 되돌림 커밋을 바로 push해 다시 배포합니다. E2E가 배포를 **실제로** 막게 하려면 배포 흐름을 바꾸는 사용자 결정이 필요합니다. 후보는 GitHub 브랜치 보호로 main 직접 push를 막고 PR의 필수 검사(`test`·`e2e`)를 통과해야 병합되게 하는 방법(지금의 “로컬 병합 뒤 main push” 흐름이 PR 흐름으로 바뀜)과, Workers Builds의 자동 배포 대신 GitHub Actions `e2e` 성공 뒤 Deploy Hook으로 빌드를 시작하는 방법입니다. 후자는 Deploy Hook URL을 저장소 비밀값으로 두어야 하고, 위 문서 범위에서는 main 자동 빌드만 끄는 설정이 보이지 않아(저장소 연결 해제나 production branch 변경 필요) 더 큰 변경입니다. 이 작업에서는 어느 쪽도 설정하지 않았습니다.

### 다른 정적 호스팅

`dist/`는 상대 경로만 사용하므로 GitHub Pages(저장소 하위 경로 포함)나 일반 정적 서버에도 올릴 수 있습니다. `npm run build`가 `.nojekyll`도 함께 만듭니다. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)는 정적 호스팅이므로 1단계 생성기는 Pages만으로 동작합니다.

## Windows·macOS 실행 명령: 현재와 제안

현재 ZIP의 공통 진입점은 프로젝트 폴더에서 실행하는 `node workflow.mjs start`입니다. Node.js 20 이상과 선택한 공식 CLI 설치·로그인이 필요하며, Windows에서는 Windows Terminal도 필요합니다. 1단계 `start`는 담당마다 새 창(Windows Terminal 새 창, macOS는 Terminal)을 열어 공식 CLI를 대화형으로 실행하고 첫 지시로 문서를 읽힙니다. 이 단순 시작은 Windows·macOS 모두 실제 PC 검증 전이며 체크리스트는 [후행 작업](FOLLOW_UP.md)의 1단계 절에 있습니다. 이전 native 경로의 Windows 실기 결과는 [MVP_STATUS.md](MVP_STATUS.md)를 따르고, **macOS의 실제 창 시작·인계·완료·창 종료 검증은 남아 있습니다.** 아래 서버용 Node.js 22.13 조건은 ZIP 실행 조건과 구분합니다.

다음 배포안은 **공통 Node CLI 패키지를 한 번 설치하여 `bin` 명령을 등록하고, 각 프로젝트에서 잠정 명령 `workflow start`를 사용하는 방식**입니다. 현재 폴더의 `.workflow`와 ZIP 버전 호환성을 확인한 뒤 해당 프로젝트 실행기로 연결하도록 설계합니다. `doctor`, `context`, `run`, `resume`, `sync`, `connect`도 같은 진입점을 사용하되 이름 충돌과 패키지 이름은 공개 전 확정합니다. 아직 패키지를 게시하거나 명령을 설치·등록하지 않았습니다.

CLI 탐색에는 표준 PATH와 명시적으로 선택한 실행 경로를 사용하고 특정 PC의 Codex 앱 캐시 경로를 배포 코드에 고정하지 않습니다. Node.js·공식 CLI·로그인은 선행 조건으로 안내합니다. 초보자용 Windows/macOS 서명 설치 파일은 그 이후 단계이며, macOS 배포 서명·공증과 실제 설치·제거 시험도 별도로 필요합니다.

## 2단계 예정 — 작업 현황(기록 서버) 배포

> 1단계 배포에는 포함되지 않습니다. 아래는 2026-10-14까지 구현·검증한 2단계 경로이며, 그 뒤 새 환경에 다시 배포한 적은 없습니다. 기록 서버는 같은 `web/` 화면을 함께 제공하므로 2단계에서 화면에 작업 현황을 보이려면 `web/features.mjs`의 `WEB_RECORDS_AVAILABLE`을 `true`로 바꿉니다. 스위치가 꺼져 있어도 기록 API는 그대로 동작합니다.

같은 `web/` 화면과 `server/workflow-store.mjs`의 기록 모델을 두 실행 환경에서 사용합니다.

| 실행 환경 | 웹 인증 | 기록 저장 | CLI 기록 전송 |
| --- | --- | --- | --- |
| Node.js 서버 | 서버 관리자 암호와 HttpOnly 세션 | SQLite | 프로젝트별 HTTPS 키 |
| Cloudflare Workers | 서버 관리자 암호와 HttpOnly 세션 | D1 | 프로젝트별 HTTPS 키 |

일반 웹은 **단일 소유자용**입니다. 다중 사용자 가입·조직 권한은 포함하지 않습니다. 외부 요청의 `oai-*` 사용자 헤더를 신뢰하지 않으며 자체 인증 결과를 저장 계층에 전달합니다. 본인 컴퓨터의 loopback 주소에서만 쓰는 대시보드는 무로그인 설계가 가능하지만, 현재 서버는 로컬에서도 소유자 암호를 요구합니다. 웹 기록 인증과 Claude/Codex 계정 인증은 별개입니다.

### Node.js 서버

Node.js 22.13 이상이 필요합니다. Node 내장 HTTP·SQLite를 사용하며 프레임워크 빌드가 필요 없습니다. 저장소를 clone하거나 소스 ZIP을 받아 저장소 최상위에서 실행합니다.

```sh
WORKFLOW_ADMIN_SECRET='<32자 이상의 충분히 무작위인 서버 관리자 암호>' npm run serve:records
```

```powershell
$env:WORKFLOW_ADMIN_SECRET = '<32자 이상의 충분히 무작위인 서버 관리자 암호>'
npm run serve:records
```

기본 주소는 `http://127.0.0.1:4173`, DB는 `.portable/workflow.sqlite`입니다. 암호는 운영 환경의 비밀 설정으로 관리하고 Git에 저장하지 않습니다. 환경변수:

| 변수 | 기본값 / 용도 |
| --- | --- |
| `WORKFLOW_ADMIN_SECRET` | 필수. 최소 32자. 변경하면 기존 웹 세션이 무효화됩니다. |
| `HOST` | `127.0.0.1`. 외부 수신은 별도 지정합니다. |
| `PORT` | `4173` |
| `WORKFLOW_ORIGIN` | 로컬 이외에서는 `https://실제도메인` 필수. HTTPS reverse proxy의 외부 주소입니다. |
| `WORKFLOW_DB_PATH` | `.portable/workflow.sqlite`. 서버 재시작 후에도 유지되는 볼륨에 둡니다. |

외부 배포는 HTTPS reverse proxy 뒤에서 실행합니다. API와 화면은 같은 origin으로 제공합니다. 브라우저 쿠키의 same-origin 보호를 유지하므로 별도 도메인(예: GitHub Pages)의 화면에서 API에 직접 접근하는 CORS 구성은 제공하지 않습니다.

### Cloudflare Workers + D1

공식 [Static Assets](https://developers.cloudflare.com/workers/static-assets/)와 [D1 binding](https://developers.cloudflare.com/workers/wrangler/configuration/#d1-databases)을 사용합니다. 설정 파일은 `server/wrangler.portable.jsonc`이며 `web/`의 화면과 Worker API를 함께 배포합니다.

2단계 서버 명령에는 항상 `--config server/wrangler.portable.jsonc`를 붙입니다. 붙이지 않으면 최상위의 정적 자산 전용 `wrangler.jsonc`가 사용되어 D1 바인딩이 그쪽에 섞일 수 있습니다.

```sh
npx wrangler@4 d1 create workflow-studio-portable --binding DB --config server/wrangler.portable.jsonc
```

`--binding DB`를 주면 Wrangler가 묻지 않고 설정 파일의 기존 `DB` 항목에 새 DB ID를 써 넣습니다(붙이지 않고 대화형 기본값을 받으면 다른 이름의 바인딩이 하나 더 생길 수 있음). 실행 후 `d1_databases`에 `DB` 항목이 하나만 있고 `REPLACE_WITH_YOUR_D1_DATABASE_ID`가 실제 ID로 바뀌었는지 확인합니다. 원하는 Worker 이름도 이 파일에서 설정합니다. 이후:

```sh
npx wrangler@4 d1 migrations apply DB --remote --config server/wrangler.portable.jsonc
npx wrangler@4 secret put WORKFLOW_ADMIN_SECRET --config server/wrangler.portable.jsonc
npx wrangler@4 deploy --config server/wrangler.portable.jsonc
```

업로드 없이 패키지만 확인할 때:

```sh
npx wrangler@4 deploy --dry-run --config server/wrangler.portable.jsonc --outdir artifacts/portable-worker-dryrun
```

로컬 Worker 시험은 `server/.dev.vars`에 개발 전용 `WORKFLOW_ADMIN_SECRET`을 설정한 뒤 local D1 migration과 `npx wrangler@4 dev --local --config server/wrangler.portable.jsonc`를 사용합니다. `.dev.vars*`는 Git에서 제외합니다. 로컬 fixture로 로그인→키 발급→생성 CLI HTTPS 전송→D1 저장/조회→키 폐기를 검증했습니다.

### 작업 현황(개인 대시보드) 기능

2026-10-14에 구현·로컬 검증했고, 당시 개인 Cloudflare 배포(아래 이력)에 게시해 원격 기록·알림 수용 시험을 했습니다. 그 배포는 삭제하기로 했으므로 2단계에서는 위 절차로 새로 배포해야 합니다. 아래는 현재 코드 기준 기능입니다.

- 스위치를 켠 2단계 화면에서는 새 기기에서도 `https://배포주소/#records`로 접속해 소유자 암호로 로그인하면 기존 프로젝트 기록을 선택할 수 있습니다. 생성기 설정이나 ZIP의 웹 기록 선택을 그 기기에 복원할 필요는 없습니다.
- 현재 단계·담당 A/B·단계 상태·실행한 시도와 결과를 받은 시도·미해결 질문·최근 결과·CLI 완료 보고 전달 상태를 표시합니다. 재시도와 수정 분기가 가능하므로 시도 횟수를 전체 완료율로 환산하지 않습니다. A/B의 마지막 메시지와 이벤트 타임라인도 유지합니다.
- `run_completed`를 받으면 프로젝트·실행당 완료 알림을 한 번만 만들고, 알림과 읽음 상태는 DB에 보존합니다. 서버가 작업 결과를 독립 검토했다는 뜻은 아닙니다. 터미널 종료 여부는 로컬 실행 기록의 `windowClosure`로 확인하며 웹에는 보내지 않습니다.
- 선택한 실행은 진행 중 10초, 완료·대기 상태에서는 30초마다 조회하고 실행 목록과 완료 알림은 각각 60초마다 조회합니다. 숨긴 탭은 중지하고 401은 재로그인까지 재시도하지 않으며, 네트워크 오류에는 최대 120초의 지연을 둡니다. 200개 이벤트 페이지는 한 번에 최대 세 페이지씩 이어 읽습니다.
- 브라우저를 닫았을 때의 Web Push와 웹에서 프롬프트·답변을 보내는 원격 제어(3단계)는 구현하지 않았습니다. 새 CLI 작업을 실행하려면 해당 CLI가 있는 컴퓨터가 켜져 있어야 합니다.

무료 범위는 무제한 운영을 뜻하지 않습니다. 공식 문서 확인 기준 Workers Free는 **하루 100,000 요청**, D1 Free는 **하루 5,000,000행 읽기·100,000행 쓰기·총 5GB 저장**입니다. [Workers 요금](https://developers.cloudflare.com/workers/platform/pricing/), [D1 요금](https://developers.cloudflare.com/d1/platform/pricing/). 전경 탭 한 개를 계속 조회하는 계산값은 진행 중 시간당 약 480 API 요청, 완료·대기는 약 240 요청이며, D1 비용은 읽고 쓴 행으로 계산하므로 배포 후 `rows_read`·`rows_written`을 측정합니다. 원격 부하 시험·장기 운영·macOS 실기·닫힌 탭 알림은 완료로 표시하지 않습니다.

### 일반 웹에서 CLI 연결

1. 웹의 **웹 기록 로그인**에서 서버 관리자 암호로 로그인합니다.
2. 작업환경을 구성하고 **웹 기록 함께 사용**을 선택해 ZIP을 내려받습니다. 이때 웹에 프로젝트 기록 공간이 생깁니다.
3. **작업 현황 → 프로젝트 선택 → CLI 연결**에서 이름을 정해 키를 발급하고 파일로 저장합니다.
4. ZIP을 푼 프로젝트에서 `node workflow.mjs connect --token-file /실제/키/경로`를 한 번 실행합니다. Windows에서는 해당 PC의 실제 경로를 사용합니다.
5. 연결 성공 후 내려받은 원본 키 파일은 삭제합니다. `node workflow.mjs start`로 에이전트를 시작합니다.

프로젝트 키는 해당 프로젝트의 이벤트 쓰기와 연결 확인만 허용합니다. 서버는 해시만 저장하고 원문은 발급 응답에서 한 번만 전달하며, 웹에서 폐기하면 즉시 전송을 거부합니다. ZIP·구성 백업·outbox에는 키를 넣지 않고, CLI는 Git에서 제외되는 `.workflow/runtime/https-reporting.json`에 보관합니다. HTTPS 전송기는 미전송 기록을 최대 40개씩 보내고 ACK를 확인한 이벤트만 outbox에서 지우므로 응답이 유실돼도 같은 UUID로 재전송할 수 있습니다. 웹 연결 실패 시 첫 작업 실행을 막고 미전송 이벤트를 남기며, 복구 후 `node workflow.mjs sync RUN_ID`로 재전송합니다.

`reporting.transport`는 `https`, `oauth-mcp`, `managed-mcp`입니다. 2단계 배포 경로는 `https`입니다. `managed-mcp`·`oauth-mcp`는 예전 테스트용 Sites를 위한 연결 코드로 ZIP 템플릿에 남아 있으며 정리 여부는 2단계에서 정합니다([후행 작업](FOLLOW_UP.md)). Claude만 있는 구성의 OAuth MCP는 등록된 공개 native client ID와 허용된 loopback redirect URI가 필요하며 실제 인증은 확인하지 못했습니다.

## 이력 — 예전 배포 (2026-10-15 사용자가 삭제하기로 결정)

> 아래 배포는 2026-10-15 구조 정리 이전 방식입니다. 사용자가 2026-10-15에 모두 삭제하기로 결정했으며, 삭제는 사용자가 Cloudflare·Sites에서 직접 합니다. 준비 스크립트·Sites 빌드 경로를 저장소에서 지웠으므로 **이 저장소에서는 다시 배포할 수 없습니다.** 당시 검증 기록은 [MVP_STATUS.md](MVP_STATUS.md)에 보존합니다.

- **Cloudflare Pages `workflow-studio-personal`** — <https://workflow-studio-personal.pages.dev/>. 2026-10-14 production 배포 `4bb07763-56fd-4581-8032-6edcfc2230b8`. 개인 기록 서버를 묶은 `_worker.js`로 생성기와 작업 현황을 함께 제공했습니다. 당시 `scripts/prepare-pages.mjs`와 설치된 wrangler의 `pages deploy`를 썼으나 둘 다 삭제했습니다.
- **Cloudflare Worker `workflow-studio-personal` + D1 `workflow-studio-personal`** — <https://workflow-studio-personal.hansung-ersync.workers.dev/>. 배포 버전 `a0ad8cbf-f5f9-477d-89f0-5a13297fd05b`, 이후 `262672e7-1782-4a55-b3ad-a870851f0e94`. D1에 마이그레이션 `0001`·`0002`를 적용했습니다. 배포 설정과 소유자 암호는 당시 PC의 Git 제외 파일 `.portable/wrangler.personal.jsonc`·`.portable/personal-admin-access.json`에만 있었습니다.
- **테스트용 private Sites** — ChatGPT 사용자 인증·Sites D1·MCP 기록 연결을 쓰던 시험 배포입니다. 빌드·배포 경로(`.openai/hosting.json`, Next·vinext 앱, connector 코드)를 삭제했습니다. Sites의 소유권 ID는 일반 웹과 달라 DB를 복사해도 소유권이 이전되지 않습니다.
