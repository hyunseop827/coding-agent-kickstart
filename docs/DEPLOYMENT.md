# 배포

## 지금 배포

| 항목 | 값 |
| --- | --- |
| 주소 | <https://coding-agent-kickstart.hs827.workers.dev/> |
| 방식 | Cloudflare Workers Builds(GitHub 연동). main에 push하면 자동 빌드·배포 |
| Worker | `coding-agent-kickstart`. 정적 자산(`dist/`)만 배포. 서버 코드·DB·비밀값 없음 |
| 설정 파일 | 최상위 `wrangler.jsonc`(`assets.directory: ./dist`) |

배포 흐름:
1. main push → Build command `npm test && npm run build`. **시험이 하나라도 실패하면 배포하지 않고 이전 버전이 남는다.**
2. 빌드가 성공하면 Deploy command `npx wrangler@4 deploy`가 `dist/`를 올린다. 반영까지 보통 2~7분.
3. main 밖 브랜치 빌드는 쓰지 않는다(원격에는 main만 둠). 대시보드의 Non-production 명령은 설정으로만 남아 있다.

Cloudflare 대시보드 설정(Worker `coding-agent-kickstart` → Settings → Build. 화면이나 Cloudflare 문서에 따라 Builds로 보인다):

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

## 이름 바꾸기(Worker와 주소)

주소 앞부분은 Worker 이름이다. Cloudflare에 있는 이름이 기준이고 push로는 바꿀 수 없다. 2026-12-24에 사용자가 이 방법으로 바꿨고, 저장소 이름까지 바꾼 뒤의 push도 그대로 빌드·배포됐다.

1. 새 이름으로 고친 커밋을 준비하고 push하지 않는다: `wrangler.jsonc`의 `name`, `web/stage1-documents.mjs`의 `SITE_URL`(ZIP README에 들어가므로 빠뜨리면 받은 ZIP이 죽은 주소를 가리킨다), `web/index.html`의 `og:url`, [AGENTS.md](../AGENTS.md) 1절, [README](../README.md), 이 문서. `tests/stage1-page.test.mjs`가 서로 같은지 본다.
2. 도는 빌드가 없을 때 Cloudflare 대시보드에서 바꾼다: Workers & Pages → Worker → Settings → General → Name을 고치고 저장한다(버튼은 Save 또는 Deploy). Workers & Pages 화면의 "Your subdomain" 옆 Change는 누르지 않는다(주소 가운데의 `hs827`이 바뀐다).
3. 새 주소에 지금 사이트가 보이는지(길면 2분), Settings → Build에 GitHub 연결이 남아 있는지 본다.
   - 새 주소가 안 열리면 이름이 저장됐는지부터 본다.
   - 이름이 `wrangler.jsonc`와 다르다는 알림이 보여도 그대로 둔다. 4번의 push 뒤에 같아진다.
   - "Set up Worker Previews"는 누르지 않는다. main 배포와 상관없는 미리보기 방식을 바꾸는 것이고 [되돌릴 수 없다](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/).
   - 연결이 없으면 같은 화면의 Connect로 저장소와 `main`을 다시 연결하고 위 표의 값을 넣는다. 빌드는 그다음 push부터 돈다.
4. 준비한 커밋을 push하고 아래 "배포 뒤 확인"을 새 주소로 한다.

- **따로 바꿀 것이 없는 것:** 주소는 이름을 따라 바뀌고, GitHub 연결·빌드 명령·빌드 토큰은 그대로 남는다. 이유: Cloudflare는 빌드할 Worker를 이름이 아니라 바뀌지 않는 ID로 찾고, 토큰 권한에는 Worker 이름이 없다.
- **빌드 토큰은 건드리지 않는다:** 토큰 이름에 옛 Worker 이름이 보여도 이름표일 뿐이다. 토큰을 고치거나(Edit) Roll·Delete하면 빌드가 `The build token selected for this build has been deleted or rolled`로 멈출 수 있다. 이미 그랬으면 Settings → Build → API token에서 새 토큰을 만들어 고르고 빌드를 다시 돌린다.
- **빌드를 다시 돌리기:** Worker → Deployments → 맨 아래 View build history → 그 빌드의 점 세 개 메뉴 → Retry build. 다시 돌릴 때의 설정과 이름으로 돈다.
- 옛 주소는 바로 404(`error code: 1042`)가 되고 새 주소로 넘어가지 않는다. 그래서 주소를 알리기 전에 한 번만 바꾼다.
- push를 먼저 하면 빌드가 멈추거나 옛 이름으로 배포된다(새 화면이 옛 주소에 보임). 그때도 2번을 하고 빌드를 다시 돌리면 된다. Cloudflare가 `wrangler.jsonc`를 옛 이름으로 되돌리는 PR을 열면 병합하지 말고 닫은 뒤 그 브랜치를 지운다.
- **GitHub 저장소 이름을 바꿀 때:** `web/stage1-documents.mjs`의 `REPOSITORY_URL`과 화면·README의 링크를 고치고, 로컬 저장소의 원격 주소도 `git remote set-url origin <새 주소>`로 바꾼다. push한 커밋에 `Workers Builds` 검사가 생기는지 보고, 없으면 위 3번처럼 다시 연결한다(연결이 끊긴 다른 프로젝트의 사례가 있다). 옛 이름으로 새 저장소를 만들지 않는다. 이유: GitHub가 옛 링크를 새 이름으로 넘겨 주는 것이 끊긴다.
- 명령으로는 하지 않는다. `wrangler`(4.177.0)와 `cf`(1.3.0)에는 이름 바꾸기 명령이 없고, API로 하려면 계정 토큰을 다뤄야 한다.
- 새 이름으로 `wrangler deploy`를 하면 이름이 바뀌는 것이 아니라 Worker가 하나 더 생긴다(GitHub 연결과 배포 기록은 옛 Worker에 남음). 그러면 그 이름이 이미 있어 이름을 바꿀 수도 없으므로, 바꾸기 전에 로컬에서 하지 않는다.
- 근거: [주소](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), [빌드 설정과 토큰](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [이름이 다를 때](https://developers.cloudflare.com/workers/ci-cd/builds/automatic-prs/), [토큰과 다시 돌리기](https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/), [연결](https://developers.cloudflare.com/workers/ci-cd/builds/).

## 되돌리기

배포한 뒤 사이트가 깨졌을 때 쓴다. 두 방법 모두 승인 항목이다(대시보드 또는 push).

| 방법 | 언제 | 하는 법 |
| --- | --- | --- |
| Cloudflare에서 되돌리기 | 지금 바로 멈춰야 할 때 | 대시보드의 Worker → Deployments → 잘 되던 버전의 점 세 개 메뉴 → Rollback(최근 100개 버전까지). 코드는 그대로라 다음 push가 새로 배포한다. 그 전에 원인을 고치거나 아래 방법을 쓴다 |
| Git으로 되돌리기 | 기본 | 아래 명령 뒤 push. 시험을 거치고 2~7분 걸린다 |

```sh
git revert --no-commit -m 1 <병합 커밋>
git checkout HEAD -- docs AGENTS.md README.md LICENSE wrangler.jsonc
git commit
```

- 병합이 아닌 커밋이면 `-m 1`을 뺀다.
- 첫 줄이 `docs/MVP_STATUS.md` 충돌로 멈춰도 그대로 둘째 줄로 간다. 커밋마다 고치는 문서라 거의 늘 충돌하고, 둘째 줄이 지금 것으로 풀어 준다. 둘째 줄에 없는 파일도 충돌하면 그 파일을 고쳐 `git add`한 뒤 셋째 줄을 한다.
- 둘째 줄은 문서와 Worker 이름을 지금 것으로 둔다. 이유: 이름을 바꾼 병합을 통째로 되돌리면 이름과 주소도 옛것이 되고, 시험은 이것을 잡지 못한다.
- 다시 내보낼 때는 고치기 전에 그 되돌리기 커밋부터 `git revert`한다. 이유: 같은 브랜치를 다시 병합해도 되돌린 변경은 돌아오지 않는다.
- 위 명령은 저장소 사본에서 해 봤다(2026-12-24). Cloudflare에서 되돌리기는 해 보지 않았다. 근거: [Cloudflare 문서](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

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
curl -sI https://coding-agent-kickstart.hs827.workers.dev/
curl -s -o /dev/null -w '%{http_code}\n' https://coding-agent-kickstart.hs827.workers.dev/_headers
```

- 첫 응답에 위 7개 헤더가 값까지 그대로 있고 `strict-transport-security`는 없다.
- 둘째 명령은 `404`다(`_headers`는 파일로 제공되지 않음).
- 공개 파일이 로컬 `npm run build` 결과(`dist/`, `_headers` 제외)와 바이트 단위로 같다.
- Cloudflare 빌드가 통과했는지는 그 커밋의 검사 목록에서 본다: `gh api "repos/{owner}/{repo}/commits/<커밋>/check-runs" --jq '.check_runs[]|[.name,.conclusion]|@tsv'`. `Workers Builds: coding-agent-kickstart`가 `success`면 통과, 값이 비어 있으면 아직 도는 중이다. 공개 파일이 바뀌지 않은 push는 이 목록이나 Cloudflare 대시보드로만 배포됐는지 안다.
- Windows PowerShell에서는 `curl` 대신 `curl.exe`, `/dev/null` 대신 `NUL`을 쓴다.
- 이 확인을 언제 하는지는 [AGENTS.md](../AGENTS.md) 4절에 있다.
