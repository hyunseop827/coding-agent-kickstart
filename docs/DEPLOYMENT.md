# 배포

## 지금 배포

| 항목 | 값 |
| --- | --- |
| 주소 | <https://ai-workflow-studio.hs827.workers.dev/> |
| 방식 | Cloudflare Workers Builds(GitHub 연동). main에 push하면 자동 빌드·배포 |
| Worker | `ai-workflow-studio`. 정적 자산(`dist/`)만 배포. 서버 코드·DB·비밀값 없음 |
| 설정 파일 | 최상위 `wrangler.jsonc`(`assets.directory: ./dist`) |

배포 흐름:
1. main push → Build command `npm test && npm run build`. **시험이 하나라도 실패하면 배포하지 않고 이전 버전이 남는다.**
2. 빌드가 성공하면 Deploy command `npx wrangler@4 deploy`가 `dist/`를 올린다. 반영까지 보통 2~7분.
3. main 밖 브랜치 빌드는 쓰지 않는다(원격에는 main만 둠). 대시보드의 Non-production 명령은 설정으로만 남아 있다.

Cloudflare 대시보드 설정(Worker `ai-workflow-studio` → Settings → Builds):

| 항목 | 값 |
| --- | --- |
| Build command | `npm test && npm run build` |
| Deploy command | `npx wrangler@4 deploy` |
| Non-production branch deploy command | `npx wrangler@4 versions upload` |
| Root directory | `/` |
| Node.js 버전 | 빌드 변수 `NODE_VERSION=22`와 최상위 `.node-version`(`22`). Node를 바꿀 때는 둘을 함께 바꾼다 |

로컬에서 배포 묶음만 확인(업로드 안 함):

```sh
npm run build
npx wrangler@4 deploy --dry-run
```

## 배포를 막는 시험

| 확인 | 언제 | 배포를 막나 |
| --- | --- | --- |
| `npm test`, `npm run build` | Cloudflare 빌드(main push마다) | **예** |
| GitHub Actions `test`·`e2e`·`windows`·`linux` | 모든 push(`windows`·`linux`는 문서·Markdown만 바뀐 push에서 건너뜀) | 아니오(배포와 따로 돎) |
| 로컬 `npm run test:e2e` | 코드 병합 전 | 규칙으로만 지킴([AGENTS.md](../AGENTS.md)) |

E2E, `windows`, `linux`로 배포를 막지 않는다(사용자 결정. `linux`도 같은 방식으로 둠). 막으려면 Cloudflare 연동 대신 GitHub Actions가 네 시험 뒤에 배포해야 하고, API 토큰을 GitHub 비밀값으로 둬야 한다. 공개하기 전에 다시 정한다([MVP_STATUS](MVP_STATUS.md) 결정 대기 8).

- E2E를 Cloudflare 빌드에 넣지 않은 이유: 빌드 이미지에 Chromium 실행 라이브러리가 없고, 배포마다 브라우저(약 320MB)를 새로 받아야 하며, 의존성 없는 빌드라는 전제가 깨진다.

## 보안 헤더

`npm run build`가 `scripts/site-headers.mjs`의 값으로 `dist/_headers`를 만들고, Cloudflare가 모든 응답에 붙인다.

| 헤더 | 값 | 이유 |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` | 페이지가 쓰는 것(같은 출처의 스크립트·CSS·글꼴, 인라인 SVG 파비콘(`data:`, [UI_THEME](UI_THEME.md) 로고))만 연다. API 요청이 없어 `connect-src 'none'` |
| `X-Content-Type-Options` | `nosniff` | 선언과 다른 형식으로 해석하지 않게 |
| `X-Frame-Options` | `DENY` | 구형 브라우저용 클릭재킹 방지 |
| `Referrer-Policy` | `no-referrer` | 보낼 이유가 없음 |
| `Permissions-Policy` | `accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=()` | 쓰지 않는 기기 기능을 끔 |
| `Cross-Origin-Opener-Policy` | `same-origin` | 다른 출처 창과 분리 |
| `Cross-Origin-Resource-Policy` | `same-origin` | 다른 사이트가 이 사이트의 파일을 가져다 쓰지 못하게 |

- HSTS는 넣지 않는다. 이유: `.dev` 도메인은 브라우저가 이미 HTTPS로만 접속하고, 나중에 붙일 사용자 도메인에 HSTS가 잘못 걸릴 수 있다. 사용자 도메인을 붙일 때 그 도메인 설정에서 정한다.
- `_headers`는 `web/`에 두지 않는다(`npm run build`가 거부함).
- 헤더 값을 바꾸면 `scripts/site-headers.mjs`와 `tests/static-export.test.mjs`를 함께 고친다.

## 배포 뒤 확인

```sh
curl -sI https://ai-workflow-studio.hs827.workers.dev/
curl -s -o /dev/null -w '%{http_code}\n' https://ai-workflow-studio.hs827.workers.dev/_headers
```

- 첫 응답에 위 7개 헤더가 값까지 그대로 있고 `strict-transport-security`는 없다.
- 둘째 명령은 `404`다(`_headers`는 파일로 제공되지 않음).
- 공개 파일이 로컬 `npm run build` 결과(`dist/`, `_headers` 제외)와 바이트 단위로 같다.
- Cloudflare 빌드가 통과했는지는 그 커밋의 검사 목록에서 본다: `gh api "repos/{owner}/{repo}/commits/<커밋>/check-runs" --jq '.check_runs[]|[.name,.conclusion]|@tsv'`. `Workers Builds: ai-workflow-studio`가 `success`면 통과, 값이 비어 있으면 아직 도는 중이다. 공개 파일이 바뀌지 않은 push는 이 목록이나 Cloudflare 대시보드로만 배포됐는지 안다.
- Windows PowerShell에서는 `curl` 대신 `curl.exe`, `/dev/null` 대신 `NUL`을 쓴다.
- 이 확인을 언제 하는지는 [AGENTS.md](../AGENTS.md) 4절에 있다.
