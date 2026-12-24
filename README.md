# Coding Agent Kickstart

AI 코딩 에이전트(Claude Code·Codex)와 시작할 프로젝트 폴더를 만들어 주는 사이트입니다. 웹에서 개발 OS·프로젝트·작업 방식과 담당마다 역할과 모델을 정하면, 프로젝트 폴더를 ZIP으로 만들어 줍니다. 압축을 푼 폴더에서 `./workflow` 하나로 담당마다 창이 열리고, 각 담당이 자기 문서를 읽고 일을 기다립니다.

**사이트:** <https://coding-agent-kickstart.hs827.workers.dev/>

**상태:** 위 기능은 모두 만들어 배포했습니다. 실제 PC에서는 Windows는 일부만 확인했고 Linux는 아직 확인하지 않았습니다([MVP_STATUS](docs/MVP_STATUS.md)). 담당 사이에 넘길 말은 사용자가 옮기며, 담당끼리 스스로 이어서 일하는 단계는 보류입니다([AGENTS.md](AGENTS.md) 2절).

## 쓰는 법

1. 사이트에서 개발 OS(macOS, Windows, Linux), 프로젝트 이름, 프로젝트 설명(선택)을 적습니다.
2. 작업 방식(템플릿 또는 직접 작성)을 고르고, 담당마다 CLI와 모델을 정합니다.
3. ZIP을 받아 압축을 풉니다. 풀린 폴더가 곧 프로젝트 폴더입니다.
4. 그 폴더의 터미널에서 실행합니다. Windows의 cmd에서는 `workflow`입니다.

   ```sh
   ./workflow
   ```

PC에 필요한 것은 쓰려는 CLI의 설치와 로그인뿐이고, 템플릿을 쓰면 Git도 필요합니다. 자세한 흐름은 [사용 시나리오](docs/SCENARIOS.md)에 있습니다.

## 문의와 사용 조건

- **문의:** 이 저장소의 [Issues](https://github.com/hyunseop827/coding-agent-kickstart/issues)에 남겨 주세요. 보안 문제는 남에게 보이지 않는 [비공개 신고](https://github.com/hyunseop827/coding-agent-kickstart/security/advisories/new)로 알려 주세요.
- **사용 조건:** 회사 일을 포함해 어떤 프로젝트에든 쓰고 고쳐도 됩니다. 이 사이트나 템플릿 자체를 팔거나 유료 서비스로 내놓는 것은 안 됩니다. 보증은 없습니다.
- 개인이 만든 비공식 도구이며 Anthropic·OpenAI와 관계없습니다.
- 저장소 전체의 조건은 [LICENSE](LICENSE)에 있고, 화면 글꼴과 아이콘에는 각자의 라이선스가 따로 있습니다([web/fonts/SOURCES.txt](web/fonts/SOURCES.txt), [web/fonts/OFL.txt](web/fonts/OFL.txt)).

## 개발

개발에는 Node.js 22.13 이상이 필요합니다(사용자 PC에는 필요 없음). 단위 시험과 빌드는 Node 내장 모듈만 써서 설치할 의존성이 없습니다.

```sh
npm test            # 단위 시험
npm run build       # web/ → dist/
npm run test:e2e    # 빌드 후 브라우저 E2E
```

브라우저 E2E는 처음 한 번, 그리고 `e2e/package-lock.json`이 바뀐 뒤 다시 `e2e/` 패키지와 Chromium을 설치합니다.

```sh
npm ci --prefix e2e
npx --prefix e2e playwright install --only-shell chromium
```

## 문서

`AGENTS.md`와 `docs/`는 이 사이트를 만들고 고칠 때 쓰는 문서입니다.

| 문서 | 내용 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 제품·단계·원칙·작업 규칙(에이전트가 먼저 읽음) |
| [docs/STAGE1_DESIGN.md](docs/STAGE1_DESIGN.md) | 1단계 요구사항과 구현 규칙 |
| [docs/SCENARIOS.md](docs/SCENARIOS.md) | 1단계 사용 시나리오와 확인 기준 |
| [docs/MVP_STATUS.md](docs/MVP_STATUS.md) | 현재 상태, 공개 전에 할 일, 결정 대기, 보류한 것, 사용자가 할 확인 |
| [docs/UI_THEME.md](docs/UI_THEME.md) | 화면 색 토큰·장식·테마 전환·글꼴 규칙 |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | 배포 방법과 보안 헤더 |
