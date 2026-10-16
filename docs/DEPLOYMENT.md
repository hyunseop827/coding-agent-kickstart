# 배포 가이드

> **2026-10-17:** 브랜치 `feature/mvp1-no-node-start`에서 1단계를 [1단계 설계](STAGE1_DESIGN.md)(Node 없는 `./workflow` 시작, 담당 1~3명, OS별 ZIP)로 바꿨습니다. 아래 "현재" 설명은 이 브랜치 기준이며, main에 병합·배포되기 전까지 배포 주소에는 예전 `node workflow.mjs start` 흐름이 올라가 있습니다.

## 현재 배포 — 1단계 정적 생성기 (Cloudflare Workers Builds)

| 항목 | 값 |
| --- | --- |
| 주소 | <https://ai-workflow-studio.hs827.workers.dev/> |
| Worker | `ai-workflow-studio` — 정적 자산만 배포. Worker 스크립트·바인딩·비밀값·DB 없음 |
| 설정 파일 | 최상위 `wrangler.jsonc` (`assets.directory`: `./dist`) |
| 배포 방식 | GitHub 연동 Workers Builds. `main` push 시 자동 빌드·배포 |
| 첫 배포 | 2026-10-15 성공 |
| 응답 헤더 | `npm run build`가 만드는 `dist/_headers`의 보안 헤더(⑦부터, [아래](#보안-헤더)) |

근거 구분: 주소와 첫 배포 성공은 사용자가 브라우저와 Cloudflare 대시보드에서 확인한 것입니다. ⑥까지의 작업 환경은 프록시 때문에 `*.workers.dev`에 접속할 수 없어 배포 주소를 직접 확인하지 못했습니다. ⑦(2026-10-15) 작업 환경에서는 배포 주소에 읽기 요청(GET·HEAD)이 되어 배포된 `index.html`이 그때의 main과 같고 보안 헤더가 없음을 기록했습니다(아래). 배포·업로드는 하지 않고 로컬 빌드·`--dry-run`·로컬 브라우저까지만 확인합니다.

배포 흐름은 다음과 같습니다. 대시보드에 넣는 명령 전체는 [README의 배포 절](../README.md#배포)에 있습니다.

1. `main`에 push하면 Workers Builds가 Build command `npm test && npm run build`를 실행합니다. **테스트가 하나라도 실패하면 빌드가 실패하고 배포하지 않습니다.** 브라우저 E2E(`e2e/`)는 이 명령에 없으므로 배포를 막지 않습니다([아래](#배포를-막는-시험의-범위)).
2. 빌드가 성공하면 Deploy command `npx wrangler@4 deploy`가 `dist/`를 올립니다.
3. `main` 이외 브랜치 빌드를 켠 경우에는 `npx wrangler@4 versions upload`로 버전만 올리고 production 배포는 하지 않습니다.

로컬에서 배포 묶음만 확인할 때(업로드하지 않음):

```sh
npm run build
npx wrangler@4 deploy --dry-run
```

1단계 화면은 `web/index.html` + `web/stage1-*.mjs`이고 API를 호출하지 않습니다(CSP `connect-src 'none'`). ZIP에는 `.mjs`도 Node.js 실행기도 없고, 압축을 푼 폴더에서 `./workflow`(Windows cmd는 `workflow`)가 OS·CLI·Git·프로젝트 설명을 확인한 뒤 담당마다 새 창(macOS Terminal, Windows 기본 터미널)에서 공식 CLI를 엽니다. 사용자 PC에는 그 CLI의 설치·로그인만 필요합니다(Node.js·Windows Terminal 필요 없음). 예전 생성기(`web/stage2-builder.html` + `app.mjs`)는 저장소에 보관하지만 `npm run build`가 공개 자산에서 뺍니다. 작업 현황·웹 기록·자동 인계 스위치(`web/features.mjs`의 `WEB_RECORDS_AVAILABLE`·`AUTO_HANDOFF_AVAILABLE`, 모두 `false`)는 그 보관 화면과 그 ZIP에만 해당합니다.

### 배포를 막는 시험의 범위

2026-10-15(⑥) 기준이며 시험 수와 `windows` job은 2026-10-17에 갱신했습니다. 배포를 실제로 막는 것은 Cloudflare 빌드 명령 안의 `npm test`와 `npm run build`뿐입니다. 브라우저 E2E와 GitHub Actions는 배포를 막지 않습니다.

| 확인 | 실행 시점 | 배포를 막나 |
| --- | --- | --- |
| `npm test`(Node 내장 모듈, 2026-10-17 기준 536개 — `_headers` 값과 페이지의 CSP 적합성 포함. pwsh·`script`·`dash`·`unzip`이 없는 환경과 Windows 전용 시험은 skip) | Cloudflare Build command, main push마다 | **예** — 실패하면 빌드 실패, 배포 안 함 |
| `npm run build`(정적 export) | 같은 Build command | **예** |
| GitHub Actions job `test`(`npm test`·`npm run build`) | 모든 브랜치 push·PR | 아니오 — Cloudflare 빌드와 따로, 동시에 실행 |
| GitHub Actions job `e2e`(브라우저 E2E, `test` 성공 뒤) | 모든 브랜치 push·PR | 아니오 — main에서는 배포와 동시 또는 배포 뒤에 끝남 |
| GitHub Actions job `windows`(`windows-latest`, `node --test "tests/stage1-*.test.mjs"`: cmd·Windows PowerShell 5.1·실제 창) | 모든 브랜치 push·PR | 아니오 — 원격에는 main만 두므로 첫 결과는 배포와 함께 나옴. 2026-10-17 추가, 아직 실행된 적 없음. 병합 전에 결과를 얻을지는 사용자 결정 대기([1단계 설계 9절](STAGE1_DESIGN.md#9-검증-계획)) |
| 로컬 `npm run test:e2e` | main 병합·push 전([README의 작업 규칙](../README.md#main-병합-전-확인-작업-규칙)) | 규칙으로만 지킴 |

**Cloudflare 빌드에 E2E를 넣지 않은 이유.** 근거는 Cloudflare 공식 문서 원문(`cloudflare/cloudflare-docs` 저장소 `e416090`, 2026-10-15의 `src/content/docs/workers/ci-cd/builds/build-image.mdx`·`limits-and-pricing.mdx`·`build-caching.mdx`)과 이 저장소의 Playwright 1.56.1 출력입니다. Cloudflare 빌드에서 실제로 시도하지는 않았습니다(대시보드 설정 변경은 사용자 몫이고 이 작업에서는 배포하지 않음).

1. **Chromium 실행 라이브러리:** 빌드 이미지는 Ubuntu 24.04(x86_64)이고 문서에 apt 사전 설치 패키지 26개(curl·git·build-essential·libgbm1·libvips-dev 등)가 있습니다. Playwright 1.56.1의 headless shell 실행 파일(`headless_shell.real`)이 직접 링크하는 라이브러리 가운데 `libatk-1.0`·`libatk-bridge-2.0`·`libatspi`·`libXcomposite`·`libXdamage`·`libXfixes`·`libXrandr`·`libxkbcommon`·`libasound`는 이 26개 패키지와 그 의존성을 Ubuntu 24.04 저장소(noble main·universe)로 모의 설치(`apt-get -s install`)해도 깔리지 않습니다(추천 패키지 포함도 같음). `libnss3`·`libnspr4`·`libgbm1`·`libX11`·`libxcb` 등은 `libvips-dev` 의존성으로 함께 깔립니다. 실제 이미지에 문서에 없는 패키지가 더 있을 수 있어 확정은 아니지만, 빌드 명령에서 apt(root·sudo)를 쓸 수 있는지도 문서에 없어 `--with-deps`가 동작한다고 볼 근거가 없습니다. 판단: 별도 설치 없이는 headless Chromium이 실행되지 않을 가능성이 높습니다.
2. **브라우저 내려받기:** 문서에 금지 조항은 없지만, 빌드 캐시는 패키지 관리자 캐시(`.npm` 등)와 지정 프레임워크 폴더만 저장하고 Playwright 브라우저 폴더는 대상이 아닙니다. 그래서 배포할 때마다 headless shell(이 컨테이너에서 풀린 크기 약 323MB)을 다시 받아야 하고, 그 다운로드·apt 실패도 배포 실패가 됩니다.
3. **한도:** 빌드 제한 시간 20분, 메모리 8GB, 디스크 20GB, 무료 요금제 월 3,000분입니다. E2E 자체(약 6초)는 한도에 문제가 없지만 설치 시간이 매 배포에 더해집니다.
4. **루트 의존성 0:** 넣으려면 Build command를 `npm test && npm run build && npm ci --prefix e2e && npx --prefix e2e playwright install ... && npm --prefix e2e test`처럼 바꿔야 하므로, 의존성 없는 가벼운 빌드라는 지금의 전제가 깨집니다.

결론: 기본값대로 Cloudflare 빌드에는 넣지 않습니다. 대신 (1) main 병합·push 전 로컬 `npm test`·`npm run test:e2e` 통과를 작업 규칙으로 두고(README), (2) push 뒤 GitHub Actions `e2e`가 실패하면 수정 또는 되돌림 커밋을 바로 push해 다시 배포합니다. E2E가 배포를 **실제로** 막게 하려면 배포 흐름을 바꾸는 사용자 결정이 필요합니다. 후보는 GitHub 브랜치 보호로 main 직접 push를 막고 PR의 필수 검사(`test`·`e2e`)를 통과해야 병합되게 하는 방법(지금의 “로컬 병합 뒤 main push” 흐름이 PR 흐름으로 바뀜)과, Workers Builds의 자동 배포 대신 GitHub Actions `e2e` 성공 뒤 Deploy Hook으로 빌드를 시작하는 방법입니다. 후자는 Deploy Hook URL을 저장소 비밀값으로 두어야 하고, 위 문서 범위에서는 main 자동 빌드만 끄는 설정이 보이지 않아(저장소 연결 해제나 production branch 변경 필요) 더 큰 변경입니다. 이 작업에서는 어느 쪽도 설정하지 않았습니다.

### 보안 헤더

2026-10-15(⑦)부터 `npm run build`가 `scripts/site-headers.mjs`의 값으로 `dist/_headers`를 만듭니다. Workers Static Assets는 자산 폴더 최상위의 `_headers`를 파일로 제공하지 않고 헤더 규칙으로 읽어 정적 자산 응답에 붙입니다(Cloudflare 공식 문서 원문 `cloudflare/cloudflare-docs` `b440299`, 2026-10-15의 `src/content/docs/workers/static-assets/headers.mdx`: 규칙 100개·한 줄 2,000자 한도, 같은 헤더가 두 규칙에 걸리면 쉼표로 이어 붙임, Worker 코드가 만든 응답에는 적용 안 됨).

- **배포 묶음 확인:** `WRANGLER_LOG=debug npx wrangler@4 deploy --dry-run`(wrangler 4.151.0)은 자산 디렉터리 30개 항목을 읽고 `Ignoring asset: _headers`로 `_headers`를 업로드 자산에서 뺍니다. 같은 버전의 코드에서 `_headers` 내용은 배포 metadata의 `assetConfig._headers`로 보내는 것을 확인했습니다.
- **로컬 적용 확인:** `npx wrangler@4 dev`(Miniflare, 로컬 전용·업로드 없음)로 `/`·`/app.mjs`·`/fonts/OFL.txt`에 7개 헤더가 모두 붙고, `/_headers`는 404(같은 헤더 포함), 없는 경로의 404에도 같은 헤더가 붙었습니다. 실제 배포 응답은 main에 병합·배포된 뒤 아래 방법으로 확인합니다.
- **E2E:** `e2e/support.mjs`의 임시 서버가 `dist/_headers`를 읽어 같은 헤더를 붙이므로(404 포함, `_headers` 자체는 404), 모든 브라우저 시험이 실제 CSP 아래에서 돌고 CSP 위반·헤더 관련 콘솔 경고가 있으면 실패합니다.

| 헤더 | 값 | 근거 |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` | 페이지가 쓰는 것만 엽니다: 같은 출처의 모듈 스크립트·CSS·글꼴, 빈 `data:` 아이콘. 인라인 스크립트·`style` 속성·이벤트 속성·`eval`·다른 출처 URL이 없습니다(`tests/static-export.test.mjs`가 `index.html`과 CSS를 검사). API 요청이 없으므로 `connect-src 'none'`. ZIP·JSON 다운로드(blob: 링크)는 fetch가 아니어서 허용 없이 동작합니다(E2E 확인). |
| `X-Content-Type-Options` | `nosniff` | 선언한 `Content-Type`과 다르게 해석하지 않게 함 |
| `X-Frame-Options` | `DENY` | `frame-ancestors`를 모르는 구형 브라우저용 클릭재킹 방지 |
| `Referrer-Policy` | `no-referrer` | 외부 링크·요청이 없어 보낼 이유가 없음 |
| `Permissions-Policy` | `accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=()` | 쓰지 않는 기기 기능을 이 페이지와 그 안의 프레임에서 끔. Chromium 141이 모르는 이름(`bluetooth`)은 콘솔 경고를 내서 뺐습니다. 시작 명령 복사(클립보드 쓰기)는 막지 않습니다. |
| `Cross-Origin-Opener-Policy` | `same-origin` | 다른 출처 창과 브라우징 문맥을 분리(이 페이지는 팝업을 쓰지 않음) |
| `Cross-Origin-Resource-Policy` | `same-origin` | 다른 사이트가 이 사이트의 글꼴·스크립트를 가져다 쓰지 못하게 함 |

**HSTS(`Strict-Transport-Security`)는 넣지 않았습니다.** `.dev` 최상위 도메인 전체가 Chromium HSTS preload 목록에 `force-https`·`include_subdomains`로 올라 있어(`chromium/chromium` main의 `net/http/transport_security_state_static.json`, 2026-10-15 확인) 브라우저는 `*.workers.dev`에 이미 HTTPS로만 접속합니다. 그리고 `_headers` 규칙은 이 Worker에 나중에 붙일 사용자 도메인에도 그대로 적용되므로, 긴 `max-age`의 HSTS를 여기서 보내면 그 도메인의 하위 도메인까지 HTTPS 강제가 걸릴 수 있습니다. 사용자 도메인을 붙일 때 그 도메인 쪽 설정(Cloudflare SSL/TLS의 HSTS)에서 정합니다.

- `_headers`는 `web/`에 두지 않습니다. 2단계 기록 서버는 `web/`을 그대로 제공하므로 `server/serve-portable.mjs`에서는 공개 파일로 노출되고, `server/wrangler.portable.jsonc`(자산 `../web`)의 2단계 Worker에서는 그 정적 자산의 헤더가 바뀝니다. `npm run build`는 `web/`에 있는 `_headers`·`_redirects`·`_routes.json`을 거부합니다. 2단계 서버의 헤더는 지금처럼 서버 코드가 붙입니다.
- 정적 사이트에서 `WEB_RECORDS_AVAILABLE`을 켜 `/api`를 부르게 되면 `connect-src`를 `'self'`로 바꿔야 합니다(E2E가 CSP 위반으로 알려 줌).
- 헤더 값을 바꾸면 `scripts/site-headers.mjs`와 그 값을 고정한 `tests/static-export.test.mjs`를 함께 고칩니다.
- 다른 정적 호스팅(GitHub Pages 등)은 `_headers`를 읽지 않고 일반 파일로 제공합니다(비밀 정보 없음). 그곳에서는 이 헤더가 적용되지 않습니다.

**⑦ 이전 배포의 응답 헤더(비교용 기록).** 2026-10-15 22:46 UTC, ⑥까지 병합된 main(`b6ebee5`)이 배포된 상태에서 읽기 요청만 했습니다. 배포된 `/` 본문은 그때의 `web/index.html`과 같았습니다.

| 경로 | 상태 | 응답 헤더(`date`·`cf-ray`·`report-to`·`nel`·`alt-svc` 제외) |
| --- | --- | --- |
| `/` | 200 | `content-type: text/html`, `cache-control: public, max-age=0, must-revalidate`, `cf-cache-status`, `server: cloudflare` — 보안 헤더 없음 |
| `/app.mjs`·`/style.css` | 200 | `content-type`, `content-length`, `cache-control`, `etag`, `cf-cache-status`, `server` — 보안 헤더 없음 |
| `/index.html` | 307 | `location: /` |
| `/favicon.ico`·`/_headers`·없는 경로 | 404 | `content-length: 0`, `server: cloudflare` |

**배포 뒤 확인.** main에 병합·배포된 뒤 다음을 실행합니다.

```sh
curl -sI https://ai-workflow-studio.hs827.workers.dev/
curl -sI https://ai-workflow-studio.hs827.workers.dev/app.mjs
curl -s -o /dev/null -w '%{http_code}\n' https://ai-workflow-studio.hs827.workers.dev/_headers
```

Windows PowerShell에서는 `curl`이 다른 명령의 별칭일 수 있으므로 `curl.exe`를 쓰고, 버릴 출력은 `/dev/null` 대신 `NUL`로 보냅니다.

```powershell
curl.exe -sI https://ai-workflow-studio.hs827.workers.dev/
curl.exe -sI https://ai-workflow-studio.hs827.workers.dev/app.mjs
curl.exe -s -o NUL -w "%{http_code}\n" https://ai-workflow-studio.hs827.workers.dev/_headers
```

기대값: 앞의 두 응답에 위 표의 7개 헤더가 값까지 그대로 있고(HTTP/2에서는 이름이 소문자로 보임) `strict-transport-security`는 없습니다. 기존 `content-type`·`cache-control`·`etag`는 그대로입니다. 세 번째 명령은 `404`입니다(`_headers`가 파일로 제공되지 않음). 브라우저로 열었을 때 개발자 도구 콘솔에 CSP 오류가 없고 `/favicon.ico` 요청이 없어야 합니다. 헤더가 없으면 빌드 로그에서 `npm run build`가 `38 public files`(2026-10-17 1단계 교체 뒤. `stage1-*.mjs`가 더해지고 `stage2-builder.html`은 빠짐. 그 전 main은 29개)를 출력했는지와 Deploy command가 최상위 `wrangler.jsonc`(자산 `./dist`)를 쓰는지 확인합니다.

### 다른 정적 호스팅

`dist/`는 상대 경로만 사용하므로 GitHub Pages(저장소 하위 경로 포함)나 일반 정적 서버에도 올릴 수 있습니다. `npm run build`가 `.nojekyll`도 함께 만듭니다. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)는 정적 호스팅이므로 1단계 생성기는 Pages만으로 동작합니다.

## Windows·macOS 실행 명령: 현재와 제안

현재(2026-10-17, 이 브랜치) 1단계 ZIP의 진입점은 압축을 푼 프로젝트 폴더에서 실행하는 `./workflow`입니다(macOS zsh·bash와 Windows PowerShell 공통, Windows cmd는 `workflow`). macOS는 POSIX sh 실행기, Windows는 `workflow.cmd` → Windows PowerShell 5.1의 `.workflow/start/launch.ps1`이며, 선택한 공식 CLI 설치·로그인만 필요합니다(Node.js·Windows Terminal 필요 없음). 담당마다 새 창(macOS Terminal, Windows 기본 터미널)에서 공식 CLI를 대화형으로 실행하고 첫 지시로 문서를 읽힙니다. 두 OS 모두 실제 PC·실제 CLI 검증 전이며 확인 항목은 [1단계 설계](STAGE1_DESIGN.md) 10절에 있습니다. 예전 진입점 `node workflow.mjs start`(Node.js 20 이상, Windows는 Windows Terminal 필요)는 보관한 2단계 생성기의 ZIP에만 남아 있고, 그 체크리스트는 [후행 작업](FOLLOW_UP.md)의 1단계 절에 있습니다. 이전 native 경로의 Windows 실기 결과는 [MVP_STATUS.md](MVP_STATUS.md)를 따르고, **macOS의 실제 창 시작·인계·완료·창 종료 검증은 남아 있습니다.** 아래 서버용 Node.js 22.13 조건은 ZIP 실행 조건과 구분합니다.

(2026-10-16 이전의 제안입니다. 1단계가 Node 없는 `./workflow` 시작으로 정해져 지금은 진행하지 않습니다.) 다음 배포안은 **공통 Node CLI 패키지를 한 번 설치하여 `bin` 명령을 등록하고, 각 프로젝트에서 잠정 명령 `workflow start`를 사용하는 방식**입니다. 현재 폴더의 `.workflow`와 ZIP 버전 호환성을 확인한 뒤 해당 프로젝트 실행기로 연결하도록 설계합니다. `doctor`, `context`, `run`, `resume`, `sync`, `connect`도 같은 진입점을 사용하되 이름 충돌과 패키지 이름은 공개 전 확정합니다. 아직 패키지를 게시하거나 명령을 설치·등록하지 않았습니다.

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
