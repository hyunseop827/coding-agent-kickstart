# Workflow Studio (가제)

현재 사용 주소는 **[workflow-studio-personal.pages.dev](https://workflow-studio-personal.pages.dev/)**입니다. 2026-10-14에 단순화한 UI를 게시하고 기존 접속 암호·D1 기록을 연결했습니다. 이전 Worker 주소도 최신 UI로 유지하여 기존 ZIP의 기록 연결을 보존합니다. 작업 현황 문제 자체의 해결은 여전히 [후행 작업](mvp/FOLLOW_UP.md)입니다.

2026-10-14 UI 수정: **작업 방식 → 프로젝트 설정 → 작업 방식 지침** 순서의 단순한 폼으로 정리했습니다. 로고를 제거하고 JetBrains Mono Nerd Font와 터미널 색상을 적용했으며 오른쪽 파일 트리를 유지합니다. 새 구성은 직접 작성으로 시작하고 프리셋 목록은 비워둡니다. 기존 브라우저 저장 구성은 보존합니다. **프리셋 구성과 작업 현황 동작 점검은 미완료 후행 작업**이며 [후행 작업 기록](mvp/FOLLOW_UP.md)을 먼저 확인하세요. 아래 과거 대시보드 검증 이력은 현재 사용자 보고의 해결을 의미하지 않습니다.

웹 내부에서 프로젝트 설정·문서와 작업 방식, A/B의 역할·지침·CLI를 선택·작성하고 ZIP으로 내려받는 정적 생성기입니다. 다운로드에 로그인이나 CLI 연결은 필요 없습니다. 별도 프로젝트 템플릿·초기 애플리케이션 코드는 넣지 않습니다. 실행과 자동 인계는 ZIP의 로컬 실행기가 처리하고, 웹 기록은 별도 선택 기능입니다.

개인용 대시보드도 구현했습니다. 새 기기에서 `#records`로 바로 들어가 소유자 암호로 로그인하고 프로젝트의 현재 단계·담당·시도·질문·결과와 영속 완료 알림을 조회합니다. 알림 읽음 상태는 새로고침·서버 재시작·CLI 중복 재전송 뒤에도 유지됩니다. 기본 생성기는 여전히 기록 서버에 연결하지 않으며 브라우저 검증에서 API 요청 0회를 확인했습니다.

2026-10-15에 테스트 전용 CI(`.github/workflows/ci.yml`: push·pull request마다 Node 22.x에서 `mvp/`의 `npm test`와 정적 export 확인, 배포·비밀값 없음)를 추가했고, 같은 날 Linux 전체 시험은 374개 중 371 통과·3 skip(Windows 전용)·실패 0입니다.

2026-10-14 당시 전체 시험은 **364/364 통과, 실패·skip 0**이었습니다. 로컬 브라우저에서는 독립 로그인→질문→완료·읽음→새로고침, 390px 모바일 가로 넘침 없음·콘솔 오류 0을 확인했습니다. 로컬·원격 브라우저에서 받은 ZIP은 각각 27개 파일이 당시 생성 결과와 바이트가 일치하고 11개 모듈 문법 검사·시작 dry-run을 통과했습니다([로컬 근거](mvp/artifacts/dashboard-final-zip-proof.json), [원격 근거](mvp/artifacts/dashboard-remote-zip-proof.json)). 이 ZIP으로 실제 모델 작업을 다시 실행하지는 않았습니다. 상세 근거는 [MVP 검증 기록](mvp/MVP_STATUS.md)을 따릅니다.

[개인 대시보드](https://workflow-studio-personal.hansung-ersync.workers.dev/#records)를 Cloudflare Workers/D1에 게시했고 실제 브라우저의 소유자 암호 로그인과 [기본 생성기](https://workflow-studio-personal.hansung-ersync.workers.dev/) 다운로드를 확인했습니다. 실제 ZIP의 HTTPS 연결·질문/답변/완료 기록·완료 알림 한 번·읽음 후 중복 보존과 접근 제한도 [원격 개발 검증](mvp/artifacts/remote-dashboard-acceptance-proof.json)을 통과했습니다. 이는 실제 모델 실행 없이 만든 시험 기록입니다. Web Push·웹에서 로컬로 보내는 후속 프롬프트는 미구현입니다.

## 다른 PC에서 이어서 작업하기

이 폴더가 Git 저장소 루트이며 실제 웹 애플리케이션과 테스트는 `mvp/`에 있습니다. 다음 문서를 순서대로 읽으면 이전 대화 없이 프로젝트 의도와 현재 상태를 파악할 수 있습니다.

1. [프로젝트 인계 문서](AGENT_WORKFLOW_PROJECT_HANDOFF.md): 요구사항, 설계 결정, 구조와 후속 과제
2. [MVP 검증 기록](mvp/MVP_STATUS.md): 실제 수용 시험 결과와 미검증 범위
3. [개발·실행 가이드](mvp/README.md): 개발 환경, 실행·테스트·배포 절차

개발 명령은 저장소 루트에서 `cd mvp`로 이동한 뒤 실행합니다. 개발 서버에는 Node.js 22.13 이상이 필요하며, 의존성 설치와 로컬 DB 준비는 개발·실행 가이드를 따릅니다. ZIP을 사용하는 프로젝트의 `node workflow.mjs start`와 이 웹 애플리케이션의 개발 서버 실행은 서로 다른 절차입니다.

2026-10-14에는 Claude/Claude, Claude/Codex, Codex/Claude, Codex/Codex의 공통 실행·자동 인계·질문/답변·결과 전달 경로를 추가했습니다. `mvp/`에서 `npm run build:static`으로 만든 `dist-static/`은 GitHub Pages·Cloudflare 정적 호스팅·일반 웹 서버에 배포할 수 있습니다. 기본 생성기는 API·DB 없이 작동합니다. [범용 배포 가이드](mvp/DEPLOYMENT.md)는 기본 정적 웹과 선택 기록 서버(Node/Cloudflare/Sites)를 구분합니다.

최신 MVP 기준은 웹 선택·다운로드 → 프로젝트 폴더에 ZIP 해제 → `node workflow.mjs start`로 두 CLI에 문서 전달 → 부족한 프로젝트 컨텍스트 질문 → 선택한 방식에 따른 작업입니다. 기본 담당은 필요한 내용만 질문하고, 이후 사용자가 확정한 문맥을 `.workflow/PROJECT_CONTEXT.md`에 보충해 다음 작업에 전달하도록 안내합니다.

모델도 같은 시작 명령 안에서 A/B별로 선택합니다. 웹의 기본 모델 입력은 선택 사항이며 적용 순서는 시작 선택 → 웹 저장값 → 공식 CLI 기본값입니다. 일반 터미널에서 `node workflow.mjs start`를 실행하면 모델 메뉴가 나오고, Enter는 현재 값 유지, `0`은 CLI 기본값, 목록 번호나 모델 ID는 해당 담당의 새 세션에 적용합니다. `--model-a ID`·`--model-b ID`로 직접 지정할 수도 있습니다. 저장된 프로젝트 설정이나 전역 CLI 기본값은 바꾸지 않습니다.

`node`는 설치된 Node.js, `workflow.mjs`는 ZIP에 이미 포함된 진입 파일, `start`는 시작 동작입니다. 모델 선택용 프로그램이나 스크립트를 별도로 설치·작성할 필요가 없습니다. `doctor`와 `context`는 같은 파일의 점검·문서 읽기용 보조 명령이며 필수로 따로 시작할 프로그램이 아닙니다.

2026-10-14에는 Windows에서 **Claude/Claude·Claude/Codex·Codex/Claude·Codex/Codex 네 조합의 실제 파일 작업 → 독립 확인·질문 → 답변 후 같은 실행 재개 → 완료 알림**을 모두 확인했습니다. 공식 Claude Code `2.1.299`와 Codex 앱의 공식 CLI `0.162.0-alpha.17.2`를 사용했고 원래 담당별 세션·선택 모델·터미널 PID를 유지했습니다. 각 실행에서 질문·완료 알림 2회가 기본 담당에게 도구 호출 없이 전달됐고, 23바이트 파일·ZIP 원본 20개 불변·실행 잠금 해제를 대조했습니다. [현재 실제 검증 근거](mvp/artifacts/model-pairs-live-20261014/acceptance-proof.json)와 [검증 범위](mvp/MVP_STATUS.md)를 따릅니다. 모델 선택 추가 전 270/270 자동 시험과 이전 Claude 2.1.296·Codex 0.163.0-alpha.5 수용은 과거 이력이며 이번 변경의 최종 전체 시험 수치가 아닙니다.

등록 OAuth 앱이 없는 private Sites의 Claude 단독 인증은 별도 선택 기능의 제한입니다. 일반 웹의 프로젝트 키 전송은 Codex나 OpenAI OAuth 앱에 의존하지 않습니다. 과거 문서의 `C:\Users\hyunseop\...` 경로와 실행 ID는 현재 PC의 상태가 아닙니다.

모델 선택 기능을 마친 시점의 전체 자동 시험은 **295/295 통과, 실패·skip 0**이었습니다. 당시 브라우저 다운로드 ZIP의 26개 파일·전체 바이트가 당시 생성 소스와 일치했고, 같은 `start` 명령의 실제 메뉴에서 웹 기본값을 A/B별로 바꾸고 빈 컨텍스트 질문까지 확인했습니다. 자동 종료 버전에서는 **339/339 통과, 실패·skip 0**과 당시 21개 파일 ZIP 대조·11개 모듈 문법·시작 dry-run을 확인했습니다. 이후 대시보드가 추가됐으므로 이 수치와 ZIP을 현재 변경 전체의 최종 검증으로 재사용하지 않습니다.

당시 다운로드 ZIP도 사용자에게서 공식 실행 승인을 받은 뒤 `mv7mgzka-9206992f`로 **완료**했습니다. 기본 담당의 컨텍스트 저장·단계 전달, A 파일 작성·B 독립 검증·A 완료 알림, 원래 세션·모델 유지, 25개 원본 파일 불변과 실행 잠금 해제를 [당시 근거](mvp/artifacts/model-final-acceptance-proof.json)로 확인했습니다.

현재 소스는 작업 완료와 이번 완료 알림의 전달, 선택 웹 기록의 ACK를 확인한 뒤 5초 동안 새 활동이 없는 소유 A/B 세션만 종료하도록 구현했습니다. 질문·실패·취소·정리 불확실·보고 실패 때는 창을 유지하고 종료 결과를 실행 상태에 따로 기록합니다. Windows Claude/Codex 실제 읽기 전용 요청에서 완료 알림 후 소유 프로세스 6개의 종료를 확인했습니다. GUI 소실은 검사하지 않았고 Windows Terminal 설정에 따라 종료된 패널이 남을 수 있습니다. macOS의 시작·자기 탭 닫기 경로는 실기 미검증이며 단계 실행 중 창 소실 감시는 미구현입니다. 별도의 공식 Codex app-server는 자동 종료 대상이 아닙니다. 실제 시험 후 Claude 검사 방어를 한 파일에 추가했으며 이 최종 보강은 단위 시험·패키지 대조로 검증했습니다. 상세 근거는 [MVP 검증 기록](mvp/MVP_STATUS.md)을 따릅니다.

제품은 필요한 공식 CLI를 이미 설치·로그인한 개인 한 명을 대상으로 하며 현재 ZIP 실행에는 Node.js도 필요합니다. CLI 자동 설치·로그인·전역 기본값 변경은 하지 않습니다. Windows·macOS 공통 짧은 명령은 Node CLI 패키지를 한 번 설치해 등록하는 제안이며 아직 게시·설치하지 않았습니다. 개인 대시보드 배포·무료 사용 한도는 [배포 가이드](mvp/DEPLOYMENT.md)를 따릅니다. 여러 사용자 가입·GitHub/Google 로그인은 현재 범위 밖입니다. 인터넷 대시보드는 단일 소유자 관리자 암호·세션으로 접근을 제한하며 로컬 전용 무로그인은 아직 설계안입니다. 기본 ZIP 다운로드는 계속 로그인 없이 사용합니다.

`mvp/artifacts/`, 의존성, 로컬 실행·DB 상태는 Git에 포함되지 않습니다. 따라서 검증 문서의 상세 로그·스크린샷 링크 일부는 clone만으로 열리지 않으며, 문서에 적힌 과거 검증 결과를 새 PC의 검증 결과로 취급하지 않습니다. 웹에서 만든 개인 작업 방식은 브라우저에 저장되므로 필요하면 웹의 JSON 백업·복원으로 별도 이전합니다.

## 저장소 구조

```text
web-workflow-dash/
├── README.md
├── AGENT_WORKFLOW_PROJECT_HANDOFF.md
└── mvp/
    ├── README.md
    ├── MVP_STATUS.md
    ├── package.json
    ├── app/
    ├── public/
    └── tests/
```

2026-10-14에 기존 MVP의 커밋 이력을 보존하면서 저장소 루트를 상위 폴더로 통합했습니다. 애플리케이션 소스의 위치는 `mvp/`로 유지합니다.
