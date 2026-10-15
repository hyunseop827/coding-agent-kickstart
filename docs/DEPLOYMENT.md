# 정적 생성기·개인 대시보드 배포

## 현재 배포 — Cloudflare Workers Builds

1차 MVP의 웹 생성기는 Cloudflare Workers Builds(GitHub 연동)가 main push 시 Worker `ai-workflow-studio`에 **정적 자산만** 배포합니다. 최상위 `wrangler.jsonc`가 `npm run build`의 결과인 `dist/`를 지정하며, 대시보드에 넣는 명령은 [README의 배포 절](../README.md#배포)을 따릅니다. 2단계 기록 서버(작업 현황)는 이 배포에 포함되지 않습니다.

아래 **(이력)** 절의 개인 Pages·Worker·D1(`workflow-studio-personal`)과 테스트용 Sites는 2026-10-15 구조 정리 이전 방식입니다. 이 저장소에서 다시 배포할 수 없으며 사용자가 삭제합니다.

## (이력) 이전 개인 주소 — Cloudflare Pages

> 2026-10-15 구조 정리 이후 사용하지 않는 이전 방식의 기록입니다. 현재 배포는 위 "현재 배포" 절을 따릅니다.

**[workflow-studio-personal.pages.dev](https://workflow-studio-personal.pages.dev/)**를 기본 사용 주소로 제공합니다. 2026-10-14에 최신 UI를 게시한 production 배포 ID는 `4bb07763-56fd-4581-8032-6edcfc2230b8`입니다. 앞에 해시가 붙는 URL은 개별 배포용이며 사용자에게는 위 고정 주소를 안내합니다.

기존 Workers 주소의 `hansung-ersync`는 계정의 workers.dev 하위 도메인입니다. Workers 기본 URL은 `<Worker 이름>.<계정 하위 도메인>.workers.dev` 형식이므로 프로젝트 이름을 바꾸어도 가운데 부분을 제거할 수 없습니다. Pages는 `<프로젝트 이름>.pages.dev`를 제공하므로 계정의 공통 주소를 바꾸지 않고 짧은 주소를 만들었습니다. [Workers 주소 규칙](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), [Pages 직접 배포](https://developers.cloudflare.com/pages/get-started/direct-upload/)

Pages의 `_worker.js`는 기존 `portable-worker.mjs`를 묶은 동일한 서버입니다. 동일 D1 `workflow-studio-personal`과 기존 `WORKFLOW_ADMIN_SECRET`을 사용하며 공개 화면·ZIP 다운로드와 인증이 필요한 기록 API의 구분을 유지합니다. 이전 Worker도 버전 `262672e7-1782-4a55-b3ad-a870851f0e94`로 업데이트했습니다. 기존 ZIP의 기록 주소를 강제로 바꾸거나 DB를 이전·초기화하지 않았습니다.

새 주소에서도 기존 관리자 암호로 로그인합니다. 브라우저의 편집 구성·로그인 쿠키는 주소별로 저장되므로 구성은 이전 주소에서 JSON으로 백업하고 새 주소에서 불러오며, 로그인은 새 주소에서 다시 합니다. 작업 현황의 사용자 보고 문제는 이번 주소 변경으로 해결 처리하지 않습니다.

### (이력) 당시 재배포 방법 — 지금은 동작하지 않음

당시에는 이 PC의 Git 제외 파일 `.portable/wrangler.personal.jsonc`를 읽는 `scripts/prepare-pages.mjs`로 공개 자산과 서버 번들을 준비한 뒤, 설치된 wrangler의 `pages deploy`로 Pages 프로젝트 `workflow-studio-personal`에 올렸습니다. 이 스크립트와 wrangler 의존성은 2026-10-15 구조 정리에서 삭제했으므로 이 방식으로 다시 배포할 수 없습니다.

당시 배포 확인: 공개 자산 25개 전체 바이트 일치, 기존 암호 로그인, 두 주소의 동일 기록 조회, 비로그인 프로젝트 조회 401, 실제 브라우저 ZIP 21개 파일 전체 내용 일치. [검증 근거](../artifacts/ui-deployment-20261014/pages-proof.json).

## (이력) 기존 개인 Worker 배포

> 이 Worker·D1(`workflow-studio-personal`)도 이 저장소에서 다시 배포하지 않으며 사용자가 삭제합니다. 2단계 기록 서버를 새로 배포할 때는 아래 "Cloudflare Workers + D1" 절의 `server/wrangler.portable.jsonc`를 사용합니다.

2026-10-14 개인용 Cloudflare 배포 주소는 [Workflow Studio](https://workflow-studio-personal.hansung-ersync.workers.dev/)이며, [작업현황 바로가기](https://workflow-studio-personal.hansung-ersync.workers.dev/#records)를 새 기기에서 사용할 수 있습니다. Worker `workflow-studio-personal`과 같은 이름의 D1를 새로 만들었으며 기존 리소스·테스트 Sites는 변경하지 않았습니다. 배포 버전은 `a0ad8cbf-f5f9-477d-89f0-5a13297fd05b`입니다. 아래 기본 `server/wrangler.portable.jsonc`는 새 환경용 템플릿으로 유지합니다.

이 PC의 실제 배포 구성은 Git에서 제외된 `.portable/wrangler.personal.jsonc`에 있습니다. 소유자 접속 암호는 `.portable/personal-admin-access.json`의 `password` 값이며 현재 Windows 사용자만 읽도록 ACL을 설정한 뒤 저장했습니다. 비밀 값은 Git·공개 정적 파일·다운로드 ZIP에 포함하지 않고 Cloudflare의 `WORKFLOW_ADMIN_SECRET`로 등록했습니다. 이 파일을 잃으면 Cloudflare에서 암호를 새로 설정해야 하며, 암호 변경은 기존 웹 세션을 무효화합니다. 구체적인 수용 결과는 [MVP_STATUS.md](MVP_STATUS.md)를 따릅니다.

현재 제품 범위는 **본인 한 명이 사용하며 선택한 공식 Claude/Codex CLI가 이미 설치된 환경**입니다. 다중 사용자 회원가입·팀·조직 권한은 만들지 않습니다. 데스크톱 앱 설치만으로 CLI가 준비됐다고 간주하지 않으며 실제 CLI 실행 경로·버전·로그인 상태를 점검합니다. CLI 설치·계정 로그인·전역 PATH 변경을 자동 수행하지 않습니다.

본인 컴퓨터의 loopback 주소에서만 쓰는 대시보드는 무로그인 설계가 가능하지만, 현재 portable 서버는 로컬에서도 기존 소유자 암호를 요구합니다. 인터넷에 공개한 개인용 대시보드는 타인의 접근을 막는 소유자 인증을 유지하며 회원가입 화면은 필요 없습니다. 웹 기록 인증과 Claude/Codex 계정 인증은 별개입니다. 기록 보존에는 파일도 가능하지만 현재 로컬 서버는 SQLite, Cloudflare 서버는 D1를 사용합니다.

## 기본: 설정·문서 ZIP 생성기

웹 내부에서 사용자가 프로젝트 설정·에이전트 배정·문서를 선택하거나 작성하고 ZIP으로 내려받습니다. **기본 다운로드에는 로그인·CLI 연결·API·DB가 필요 없습니다.** 별도 프로젝트 템플릿이나 초기 코드는 포함하지 않습니다. CLI 실행·인계는 다운로드한 ZIP의 역할입니다.

```sh
node scripts/export-static.mjs
```

생성된 `dist/`를 GitHub Pages, Cloudflare 정적 호스팅, 일반 정적 서버에 배포합니다. 상대 경로를 사용하므로 GitHub Pages의 저장소 하위 경로도 지원합니다. `.nojekyll`도 함께 올립니다. `npm run build`는 같은 명령이며 빌드에 추가 의존성 설치는 필요 없습니다.

웹 기록은 기본 해제되어 있고 기본 생성기 화면은 API 호출·웹 프로젝트 생성·인증을 시도하지 않습니다. 명시적으로 ‘작업현황’을 누르거나 `/#records`에 접속하면 다운로드 선택과 독립적으로 기록 서버에 연결합니다. 이전 설정에 기록 연결이 남아 있어도 선택하지 않은 ZIP과 구성 백업에는 이를 담지 않습니다.

## Windows·macOS 실행 명령: 현재와 제안

현재 ZIP의 공통 진입점은 프로젝트 폴더에서 실행하는 `node workflow.mjs start`입니다. Node.js 20 이상과 선택한 공식 CLI 설치·로그인이 필요하며, Windows에서는 Windows Terminal도 필요합니다. Windows 실기 결과는 [MVP_STATUS.md](MVP_STATUS.md)를 따릅니다. **macOS의 실제 두 창 시작·인계·완료·창 종료 검증은 남아 있습니다.** 아래 서버용 Node.js 22.13 조건은 ZIP 실행 조건과 구분합니다.

다음 배포안은 **공통 Node CLI 패키지를 한 번 설치하여 `bin` 명령을 등록하고, 각 프로젝트에서 잠정 명령 `workflow start`를 사용하는 방식**입니다. 현재 폴더의 `.workflow`와 ZIP 버전 호환성을 확인한 뒤 해당 프로젝트 실행기로 연결하도록 설계합니다. `doctor`, `context`, `run`, `resume`, `sync`, `connect`도 같은 진입점을 사용하되 이름 충돌과 패키지 이름은 공개 전 확정합니다. 아직 패키지를 게시하거나 명령을 설치·등록하지 않았습니다.

CLI 탐색에는 표준 PATH와 명시적으로 선택한 실행 경로를 사용하고 특정 PC의 Codex 앱 캐시 경로를 배포 코드에 고정하지 않습니다. Node.js·공식 CLI·로그인은 선행 조건으로 안내합니다. 초보자용 Windows/macOS 서명 설치 파일은 그 이후 단계이며, macOS 배포 서명·공증과 실제 설치·제거 시험도 별도로 필요합니다.

## 선택 기록 서버: 구현된 배포 경로

**아래 내용은 웹 기록을 별도로 선택했을 때만 필요합니다.** 기본 생성기를 배포하기 위해 이 서버를 준비할 필요는 없습니다.

Workflow Studio의 화면·ZIP 생성·작업 기록은 Sites에 고정하지 않습니다. 같은 `web/` 화면과 `server/workflow-store.mjs`의 기록 모델을 세 실행 환경에서 사용합니다.

| 배포 환경 | 웹 인증 | 기록 저장 | CLI 기록 전송 |
| --- | --- | --- | --- |
| 테스트용 private Sites | Sites가 검증한 ChatGPT 사용자 | Sites D1 | 공식 Codex MCP 또는 별도 OAuth MCP |
| 일반 Node.js 서버 | 서버 관리자 암호와 HttpOnly 세션 | SQLite | 프로젝트별 HTTPS 키 |
| Cloudflare Workers | 서버 관리자 암호와 HttpOnly 세션 | D1 | 프로젝트별 HTTPS 키 |

일반 웹은 현재 **단일 소유자용**입니다. 다중 사용자 가입·조직 권한은 포함하지 않습니다. 외부 요청의 `oai-*` 사용자 헤더를 신뢰하지 않으며 자체 인증 결과를 저장 계층에 전달합니다. Sites의 소유권 ID와 일반 웹의 소유권 ID가 다르므로 기존 private Sites DB를 그대로 복사해 소유권이 자동 이전된다고 가정하지 않습니다.

## Node.js 서버

Node.js 22.13 이상이 필요합니다. 이 배포 경로는 Node 내장 HTTP·SQLite를 사용하며 프레임워크 빌드나 Sites 계정이 필요 없습니다. 저장소를 clone하거나 소스 ZIP을 받아 저장소 최상위에서 실행합니다.

```powershell
$env:WORKFLOW_ADMIN_SECRET = '<32자 이상의 충분히 무작위인 서버 관리자 암호>'
node server/serve-portable.mjs
```

기본 주소는 `http://127.0.0.1:4173`, DB는 `.portable/workflow.sqlite`입니다. 암호는 운영 환경의 비밀 설정으로 관리하고 Git에 저장하지 않습니다. 환경변수:

| 변수 | 기본값 / 용도 |
| --- | --- |
| `WORKFLOW_ADMIN_SECRET` | 필수. 최소 32자. 변경하면 기존 웹 세션이 무효화됩니다. |
| `HOST` | `127.0.0.1`. 외부 수신은 별도 지정합니다. |
| `PORT` | `4173` |
| `WORKFLOW_ORIGIN` | 로컬 이외에서는 `https://실제도메인` 필수. HTTPS reverse proxy의 외부 주소입니다. |
| `WORKFLOW_DB_PATH` | `.portable/workflow.sqlite`. 서버 재시작 후에도 유지되는 볼륨에 둡니다. |

외부 배포는 HTTPS reverse proxy 뒤에서 실행합니다. API와 화면은 같은 origin으로 제공합니다. 브라우저 쿠키의 same-origin 보호를 유지하므로 별도의 GitHub Pages 도메인에서 API에 직접 접근하는 CORS 구성은 현재 제공하지 않습니다.

## Cloudflare Workers + D1

공식 [Static Assets](https://developers.cloudflare.com/workers/static-assets/)와 [D1 binding](https://developers.cloudflare.com/workers/wrangler/configuration/#d1-databases)을 사용합니다. `.openai/` 설정이나 Sites connector가 없어도 동작합니다.

2단계 서버 명령에는 항상 `--config server/wrangler.portable.jsonc`를 붙입니다. 붙이지 않으면 최상위의 정적 자산 전용 `wrangler.jsonc`가 사용되어 D1 바인딩이 그쪽에 섞일 수 있습니다.

```sh
npx wrangler@4 d1 create workflow-studio-portable --config server/wrangler.portable.jsonc
```

반환된 실제 DB ID를 `server/wrangler.portable.jsonc`의 `REPLACE_WITH_YOUR_D1_DATABASE_ID`에 넣습니다. 원하는 Worker 이름도 이 파일에서 설정합니다. 이후:

```sh
npx wrangler@4 d1 migrations apply DB --remote --config server/wrangler.portable.jsonc
npx wrangler@4 secret put WORKFLOW_ADMIN_SECRET --config server/wrangler.portable.jsonc
npx wrangler@4 deploy --config server/wrangler.portable.jsonc
```

`web/`의 화면과 Worker API를 함께 배포합니다. 상단의 개인 배포에서는 사용자가 Cloudflare 인증을 마친 뒤 실제 원격 D1에 두 마이그레이션을 적용하고 서버 암호·Worker 배포를 완료했습니다. 새로운 환경의 패키지 검증은 다음 명령으로 가능하며 이 명령 자체는 업로드하지 않습니다.

```sh
npx wrangler@4 deploy --dry-run --config server/wrangler.portable.jsonc --outdir artifacts/portable-worker-dryrun
```

로컬 Worker 시험은 `server/.dev.vars`에 개발 전용 `WORKFLOW_ADMIN_SECRET`을 설정한 뒤 local D1 migration과 `npx wrangler@4 dev --local --config server/wrangler.portable.jsonc`를 사용합니다. `.dev.vars*`는 Git에서 제외합니다. 로컬 fixture로 로그인→키 발급→생성 CLI HTTPS 전송→D1 저장/조회→키 폐기를 검증했습니다.

## 개인용 웹 대시보드: 구현과 배포 경계

**2026-10-14 로컬 구현·검증과 개인 Cloudflare 배포를 완료했습니다.** Cloudflare Workers의 Static Assets와 D1를 같은 주소로 제공합니다. 소유자 암호와 세션만 사용하며 회원가입은 없습니다. 새로운 휴대폰에서도 `https://배포주소/#records`로 접속하고 로그인하면 기존 프로젝트 기록을 선택할 수 있습니다. 생성기 설정이나 ZIP의 웹 기록 선택을 그 기기에 복원할 필요는 없습니다.

현재 단계·담당 A/B·단계 상태·실행한 시도와 결과를 받은 시도·미해결 질문·최근 결과·CLI 완료 보고 전달 상태를 표시합니다. 재시도와 수정 분기가 가능하므로 시도 횟수를 전체 완료율로 환산하지 않습니다. A/B의 마지막 메시지와 이벤트 타임라인도 유지합니다. 이전 질문이 답변으로 해결되거나 작업이 이미 완료된 경우 늦은 이벤트와 기존 DB 마이그레이션이 이전 상태를 되살리지 않도록 검증했습니다.

로컬 실행기가 설정된 `$finish`에 도달해 보낸 `run_completed`를 수신하면 프로젝트·실행당 완료 알림을 한 번만 생성합니다. 알림과 읽음 상태는 DB에 보존되며 재전송·재접속·서버 재시작으로 초기화되지 않습니다. 서버가 작업 결과를 독립 검토했다는 뜻은 아닙니다. 기본 담당에게 결과를 전달한 성공·실패는 별도로 표시합니다. 터미널 종료 여부는 로컬 실행 기록의 `windowClosure`로 확인하며 현재 웹 대시보드에 창 종료 상태까지 전송하지 않습니다.

선택 실행은 진행 중 10초, 완료·대기 상태에서는 30초마다 조회합니다. 실행 목록과 완료 알림은 각각 60초마다 조회합니다. 숨긴 탭은 중지하고 로그인 만료(401)는 재인증까지 재시도하지 않습니다. 네트워크 오류에는 최대 120초의 지연을 적용합니다. 동시에 겹치는 갱신과 이전 선택의 응답을 막으며, 200개 이벤트 페이지는 한 번에 최대 세 페이지씩 이어 읽고 제어권을 반환합니다. 실행 요약은 이벤트 삽입과 같은 트랜잭션에서 갱신하여 매번 과거 이벤트 전체를 다시 읽지 않습니다.

무료 범위는 무제한 운영을 뜻하지 않습니다. 공식 문서 확인 기준 Workers Free는 **하루 100,000 요청**, D1 Free는 **하루 5,000,000행 읽기·100,000행 쓰기·총 5GB 저장**입니다. 계정의 다른 서비스 사용량도 함께 고려해야 합니다. [Workers 요금](https://developers.cloudflare.com/workers/platform/pricing/), [D1 요금](https://developers.cloudflare.com/d1/platform/pricing/)

정상 연결·전경 탭 한 개를 계속 조회하는 계산값은 진행 중 시간당 약 480 API 요청, 완료·대기는 약 240 요청입니다. 초기 로딩·수동 갱신·로그인·기록 전송·이전 페이지 이어 읽기는 별도입니다. D1의 실제 비용은 SQL 호출 수가 아닌 읽고 쓴 행으로 계산하므로 원격 배포 후 `rows_read`와 `rows_written`을 측정합니다. 로컬 D1 검증을 실제 계정 할당량 검증으로 표현하지 않습니다.

브라우저를 닫았을 때 휴대폰으로 보내는 Web Push와 웹에서 프롬프트·답변을 보내는 원격 명령 기능은 후속 범위입니다. 현재 알림은 다시 대시보드에 접속했을 때 확인하는 영속 알림함입니다. Web Push에는 브라우저 권한, Service Worker, 구독 보관·폐기와 발송 재시도 구현이 필요합니다. [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)

Cloudflare에 배포된 기록은 작업 PC가 꺼져 있어도 조회할 수 있지만, 새로운 CLI 작업을 실행하려면 해당 CLI가 있는 컴퓨터가 켜져 있어야 합니다. 현재 코드는 브라우저를 통해 그 컴퓨터를 원격 실행하지 않습니다. 다른 계정으로 배포하려면 해당 소유자의 Cloudflare 인증과 D1·서버 관리자 암호 설정이 필요합니다.

수용 시험은 완료 이벤트 재전송·알림 중복/누락, CLI 통보 실패와 작업 완료의 구분, 세션 만료, 숨김/복귀, 200개 초과 이벤트, 여러 탭, 실제 D1 사용량을 우선합니다. 원격 배포·무료 한도 내 부하 시험·macOS 실기·닫힌 탭 알림 성공은 아직 완료로 표시하지 않습니다.

## GitHub 사용

GitHub 저장소 링크를 소스 배포·개발·Cloudflare 연결의 출발점으로 사용할 수 있습니다. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)는 정적 HTML·CSS·JavaScript 호스팅이므로 **기본 설정·문서 ZIP 생성기는 Pages만으로 동작**합니다. 선택 기능인 로그인·실행 기록 API·DB는 위의 Node 또는 Cloudflare 서버가 필요합니다. 현재 선택 기록 화면은 API와 같은 origin으로 제공하므로 별도 Pages 도메인의 기록 화면에서 원격 API에 직접 연결하는 기능까지 지원한다고 주장하지 않습니다.

## 일반 웹에서 CLI 연결

1. 웹의 **웹 기록 로그인**에서 서버 관리자 암호로 로그인합니다.
2. 작업환경을 구성하고 **웹 기록 함께 사용**을 선택해 ZIP을 내려받습니다. 이때 웹에 프로젝트 기록 공간이 생깁니다.
3. **작업현황 → 프로젝트 선택 → CLI 연결**에서 이름을 정해 키를 발급하고 파일로 저장합니다.
4. ZIP을 푼 프로젝트에서 `node workflow.mjs connect --token-file /실제/키/경로`를 한 번 실행합니다. Windows에서는 해당 PC의 실제 경로를 사용합니다.
5. 연결 성공 후 내려받은 원본 키 파일은 삭제합니다. `node workflow.mjs start`로 에이전트를 시작합니다.

프로젝트 키는 해당 프로젝트의 이벤트 쓰기와 연결 확인만 허용합니다. 기록 조회·프로젝트 생성·다른 프로젝트 접근에는 사용할 수 없습니다. 서버는 해시만 저장하고, 원문은 발급 응답에서 한 번만 전달합니다. 웹에서 연결을 폐기하면 즉시 전송을 거부합니다. ZIP·구성 백업·outbox에는 키를 넣지 않습니다. CLI는 무시되는 `.workflow/runtime/https-reporting.json`에 origin·API·project와 함께 보관합니다.

HTTPS 전송기는 미전송 기록을 최대 40개씩 보냅니다. 무료 서버의 인증·기록 처리에 여유를 두기 위한 제한이며, MCP와 서버 API의 100개 상한은 유지합니다. ACK를 확인한 이벤트만 outbox에서 제거하므로 응답이 유실돼도 같은 UUID로 재전송할 수 있습니다. D1의 SQL 문장 수와 binding 요청 수를 같은 수치로 가정하지 않습니다.

`reporting.transport`는 `https`, `oauth-mcp`, `managed-mcp`입니다. 생략한 이전 구성은 Codex가 있으면 관리형 MCP를, Claude만 있으면 OAuth MCP를 선택합니다. `apiUrl`/`mcpUrl`은 설정한 `siteUrl`과 같은 origin의 경로만 허용합니다. 실행 시작 시 설정·문서 스냅샷을 저장하고 재개·동기화도 그 목적지를 사용합니다. 기존 outbox의 목적지가 달라지면 자동으로 다른 웹에 보내지 않습니다.

## (이력) 테스트용 Sites

2026-10-15 구조 정리에서 Sites 빌드·배포 경로(`.openai/hosting.json`, Next·vinext 앱, connector 코드)를 삭제했으므로 이 저장소에서 private Sites를 다시 빌드·배포할 수 없습니다. 기존 테스트 배포는 사용자가 삭제합니다. 생성 ZIP의 managed MCP·OAuth MCP 기록 연결 코드(`web/`)는 기능 변경 없이 남아 있으며 정리 여부는 다음 단계에서 정합니다.

Claude만 있는 구성의 독립 OAuth 코드는 등록된 공개 native client ID와 허용된 loopback redirect URI가 필요합니다. 현재 테스트 Sites용 외부 OAuth 앱은 등록되어 있지 않고 자동 등록 endpoint도 확인되지 않았습니다. 따라서 이 조합의 private Sites 실제 인증은 미완료입니다. 일반 HTTPS 배포는 자체 프로젝트 키를 사용하므로 OpenAI OAuth 앱 등록이나 Codex 설치에 의존하지 않습니다.

OAuth MCP와 HTTPS 요청은 원래 주소의 응답만 받으며 credential을 다른 origin으로 redirect하지 않습니다. 웹 연결 실패 시 첫 작업 실행을 막고 미전송 이벤트를 남깁니다. 연결 복구 후 `node workflow.mjs sync RUN_ID`로 같은 UUID를 재전송할 수 있습니다.
