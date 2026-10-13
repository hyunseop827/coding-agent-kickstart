# Workflow Studio

웹에서 프로젝트와 작업 방식, A/B의 역할·지침·CLI를 설정하고 ZIP으로 내려받는 프로젝트입니다. ZIP의 공통 시작 명령으로 공식 CLI를 열고, 설정한 단계에 따라 자동 인계하며 CLI와 웹에 작업 기록을 남깁니다.

## 다른 PC에서 이어서 작업하기

이 폴더가 Git 저장소 루트이며 실제 웹 애플리케이션과 테스트는 `mvp/`에 있습니다. 다음 문서를 순서대로 읽으면 이전 대화 없이 프로젝트 의도와 현재 상태를 파악할 수 있습니다.

1. [프로젝트 인계 문서](AGENT_WORKFLOW_PROJECT_HANDOFF.md): 요구사항, 설계 결정, 구조와 후속 과제
2. [MVP 검증 기록](mvp/MVP_STATUS.md): 실제 수용 시험 결과와 미검증 범위
3. [개발·실행 가이드](mvp/README.md): 개발 환경, 실행·테스트·배포 절차

개발 명령은 저장소 루트에서 `cd mvp`로 이동한 뒤 실행합니다. 개발 서버에는 Node.js 22.13 이상이 필요하며, 의존성 설치와 로컬 DB 준비는 개발·실행 가이드를 따릅니다. ZIP을 사용하는 프로젝트의 `node workflow.mjs start`와 이 웹 애플리케이션의 개발 서버 실행은 서로 다른 절차입니다.

현재 실제 검증 범위는 Windows + 공식 Codex/Codex `0.163.0-alpha.5`입니다. 문서에 있는 `C:\Users\hyunseop\...` 경로는 기존 시험 PC의 예시이므로 새 PC의 실제 설치 경로로 바꿉니다. CLI 로그인과 Workflow Studio MCP 연결은 새 PC에서 준비합니다. Claude 초기 창 연결과 macOS 실기는 검증 기록의 제한을 확인합니다.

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
