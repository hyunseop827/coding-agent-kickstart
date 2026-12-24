<p align="center">
<a href="https://coding-agent-kickstart.hs827.workers.dev/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png"><img src="docs/images/banner-light.png" width="100%" alt="Coding Agent Kickstart. 로고의 네 점이 네 줄이 되어 고르기, ZIP, ./workflow를 함께 지나 담당 A, B, C, D의 창으로 하나씩 들어갑니다."></picture></a>
</p>

<p align="center">
<a href="https://github.com/hyunseop827/coding-agent-kickstart/actions/workflows/ci.yml"><img src="https://github.com/hyunseop827/coding-agent-kickstart/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI 결과"></a>
<a href="#지원-환경"><img src="https://img.shields.io/badge/OS-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-89b4fa?labelColor=1e1e2e" alt="OS: macOS, Windows, Linux"></a>
<a href="#준비물"><img src="https://img.shields.io/badge/CLI-Claude%20Code%20%C2%B7%20Codex-cba6f7?labelColor=1e1e2e" alt="CLI: Claude Code, Codex"></a>
<a href="#템플릿"><img src="https://img.shields.io/badge/%ED%85%9C%ED%94%8C%EB%A6%BF-5%EA%B0%9C-f9e2af?labelColor=1e1e2e" alt="템플릿 5개"></a>
<a href="#사용-조건"><img src="https://img.shields.io/badge/%EC%82%AC%EC%9A%A9%20%EC%A1%B0%EA%B1%B4-%ED%9A%8C%EC%82%AC%20%EC%9D%BC%20OK%20%C2%B7%20%EB%90%98%ED%8C%94%EA%B8%B0%20%EA%B8%88%EC%A7%80-a6e3a1?labelColor=1e1e2e" alt="사용 조건: 회사 일 OK, 되팔기 금지"></a>
</p>

<p align="center">
<b>AI 코딩 에이전트(Claude Code·Codex)와 일할 프로젝트 폴더를 만들어 주는 사이트입니다.</b><br>
사이트에서 고르고, ZIP을 풀고, 명령 하나를 실행하면 담당마다 터미널 창이 열립니다.<br>
<b>담당</b>은 창 하나에서 역할 하나를 맡는 에이전트입니다.
</p>

<p align="center">
<a href="https://coding-agent-kickstart.hs827.workers.dev/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/button-dark.png"><img src="docs/images/button-light.png" width="236" alt="사이트에서 시작하기"></picture></a>
</p>

<p align="center">
<a href="#빠른-시작">빠른 시작</a> · <a href="#템플릿">템플릿</a> · <a href="#시나리오">시나리오</a> · <a href="#지원-환경">지원 환경</a> · <a href="#사용-조건">사용 조건</a> · <a href="#문의">문의</a> · <a href="#문서">문서</a>
</p>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/demo-dark.gif"><img src="docs/images/demo-light.gif" width="100%" alt="움직이는 그림. 사이트에서 OS, 프로젝트, 작업 방식, 담당을 고르고 ZIP을 받습니다. 푼 폴더에서 ./workflow를 실행하면 A(설계·구현)와 B(검증)의 창이 열립니다. A가 구현하고 쓴 넘길 말을 내가 B의 창에 옮겨 붙이면 B가 검증하고, 둘 다 허가하면 병합합니다."></picture>
<br><sub>템플릿 "설계·구현·검증"으로 일하는 모습을 줄여 그렸습니다.</sub>
</p>

<div align="center">
<table>
<tr>
<td width="25%" align="center" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/icon-command-dark.png"><img src="docs/images/icon-command-light.png" width="72" alt="명령줄"></picture>
<br><b>명령 하나</b>
<br><code>./workflow</code>
</td>
<td width="25%" align="center" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/icon-windows-dark.png"><img src="docs/images/icon-windows-light.png" width="72" alt="겹친 터미널 창"></picture>
<br><b>담당마다 창</b>
<br>한 번에 1~4명
</td>
<td width="25%" align="center" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/icon-templates-dark.png"><img src="docs/images/icon-templates-light.png" width="72" alt="겹친 문서"></picture>
<br><b>템플릿 5개</b>
<br>일하는 순서까지
</td>
<td width="25%" align="center" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/icon-lock-dark.png"><img src="docs/images/icon-lock-light.png" width="72" alt="자물쇠"></picture>
<br><b>가입 없음</b>
<br>글은 브라우저 안에만
</td>
</tr>
</table>
</div>

## 빠른 시작

### 준비물

| 무엇 | 언제 | 알아 둘 것 |
| --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/ko/quickstart) | 담당의 CLI로 고를 때 | 설치하고 로그인해 둡니다. 유료 요금제(Pro 이상)나 Console 계정이 있어야 합니다. |
| [Codex](https://learn.chatgpt.com/ko-KR/docs/codex/cli) | 담당의 CLI로 고를 때 | 설치하고 로그인해 둡니다. ChatGPT Plus 이상이나 API 키가 있어야 합니다. |
| [Git](https://git-scm.com/install/) | 템플릿을 쓸 때 | 직접 작성에는 없어도 됩니다. |

두 CLI 모두 데스크톱 앱이 아니라 터미널용입니다. 이 밖에 설치할 것은 없습니다.

### 네 단계

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/step-1-dark.png"><img src="docs/images/step-1-light.png" width="100%" alt="1단계: 고르기"></picture>

**1. 고르기** · [사이트](https://coding-agent-kickstart.hs827.workers.dev/)에서 개발 OS, 프로젝트, 작업 방식, 담당을 고르고 ZIP을 받습니다.

<p align="center">
<a href="https://coding-agent-kickstart.hs827.workers.dev/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/site-dark.png"><img src="docs/images/site-light.png" width="100%" alt="사이트 화면. 왼쪽에 설정 진행 4/4, 가운데에 개발 OS 고르기, 오른쪽에 ZIP 미리보기와 ZIP 다운로드 버튼이 있습니다."></picture></a>
<br><sub>실제 사이트 화면입니다. 밝은 테마와 어두운 테마가 있습니다.</sub>
</p>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/step-2-dark.png"><img src="docs/images/step-2-light.png" width="100%" alt="2단계: ZIP"></picture>

**2. 풀기** · 풀린 폴더가 곧 프로젝트 폴더입니다.

<details>
<summary><b>ZIP에 든 주요 파일 보기</b></summary>

```text
my-app/
├─ workflow               실행기(cmd에서는 workflow.cmd)
├─ README-workflow.md     받은 사람을 위한 안내
├─ AGENTS.md              모든 담당이 따르는 작업 방식
├─ CLAUDE.md              Claude Code에게 AGENTS.md를 읽힘
└─ .workflow/
   ├─ PROJECT_CONTEXT.md  프로젝트 설명
   └─ agents/
      ├─ A.md             A의 역할
      └─ B.md             B의 역할
```

</details>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/step-3-dark.png"><img src="docs/images/step-3-light.png" width="100%" alt="3단계: ./workflow"></picture>

**3. 실행하기** · 그 폴더의 터미널에서 실행합니다. Windows의 cmd에서는 `workflow`입니다.

```sh
./workflow
```

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/step-4-dark.png"><img src="docs/images/step-4-light.png" width="100%" alt="4단계: 담당마다 창"></picture>

**4. 맡기기** · 창이 열리면 A의 창에 할 일을 적습니다. 다른 담당에게 넘길 말은 복사해 그 담당의 창에 붙입니다.

## 템플릿

고르면 담당 수와 역할, 일하는 순서가 정해집니다. CLI와 모델은 담당마다 고릅니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/key-user-dark.png"><img src="docs/images/key-user-light.png" width="44" alt="회색 선"></picture> 나 &nbsp; <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/key-a-dark.png"><img src="docs/images/key-a-light.png" width="44" alt="초록 선"></picture> 담당 A &nbsp; <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/key-b-dark.png"><img src="docs/images/key-b-light.png" width="44" alt="보라 선"></picture> 담당 B &nbsp; <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/key-sub-dark.png"><img src="docs/images/key-sub-light.png" width="44" alt="주황 선"></picture> 서브 에이전트(담당이 자기 CLI 안에서 부르는 도우미)

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/template-1-dark.png"><img src="docs/images/template-1-light.png" width="100%" alt="A와 B의 창을 지나는 노선. 내가 할 일을 주면 A가 설계, 구현, 리뷰를 합니다. 넘길 말은 내가 B의 창으로 옮기고 B가 검증합니다. 고칠 것이 있으면 구현으로 돌아가고, 둘 다 허가하면 병합합니다."></picture>
<br><b>설계·구현·검증</b> <kbd>담당 2명</kbd>
<br>A가 만들고 B가 직접 검증합니다. 둘 다 허가해야 병합합니다.
<br><a href="docs/SCENARIOS.md#시나리오-4--템플릿-설계구현검증으로-일하기">시나리오 4 보기</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/template-2-dark.png"><img src="docs/images/template-2-light.png" width="100%" alt="A의 창 하나를 지나는 노선. A가 설계하고 구현하면 서브 에이전트가 리뷰합니다. 고칠 것이 있으면 구현으로 돌아가고, 끝나면 병합합니다."></picture>
<br><b>설계·구현·자체 리뷰</b> <kbd>담당 1명</kbd>
<br>창 하나에서 만들고, 서브 에이전트가 리뷰합니다.
<br><a href="docs/SCENARIOS.md#시나리오-5--템플릿-설계구현자체-리뷰로-일하기">시나리오 5 보기</a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/template-3-dark.png"><img src="docs/images/template-3-light.png" width="100%" alt="내가 아이디어를 주면 A가 질문과 답으로 계획을 세우고, 내가 승인하면 뼈대를 만듭니다. 서브 에이전트들이 동시에 3개까지 나눠 구현하고 A가 통합을 확인합니다. 끝은 MVP입니다."></picture>
<br><b>빠른 MVP</b> <kbd>담당 1명</kbd>
<br>아이디어를 돌아가는 첫 버전으로 빨리 만듭니다.
<br><a href="docs/SCENARIOS.md#시나리오-6--템플릿-빠른-mvp로-일하기">시나리오 6 보기</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/template-4-dark.png"><img src="docs/images/template-4-light.png" width="100%" alt="내가 범위를 정하면 A가 후보를 찾습니다. 서브 에이전트가 반박해 거짓 경보를 거르고, A가 고치면 다른 서브 에이전트가 다시 공격해 봅니다. 끝은 보고입니다."></picture>
<br><b>보안 점검</b> <kbd>담당 1명</kbd>
<br>이미 있는 저장소의 보안 문제를 찾아 고칩니다.
<br><a href="docs/SCENARIOS.md#시나리오-7--템플릿-보안-점검으로-일하기">시나리오 7 보기</a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/template-5-dark.png"><img src="docs/images/template-5-light.png" width="100%" alt="A가 질문과 답으로 명세를 쓰고 내가 시작이라고 답합니다. 작은 일은 A가 바로 하고 큰 일은 서브 에이전트들이 나눠 합니다. A가 확인하고 보고합니다."></picture>
<br><b>오케스트레이션</b> <kbd>담당 1명</kbd>
<br>정할 것이 남지 않을 때까지 묻고, 큰 일을 나눠 시킵니다.
<br><a href="docs/SCENARIOS.md#시나리오-8--템플릿-오케스트레이션으로-일하기">시나리오 8 보기</a>
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/template-own-dark.png"><img src="docs/images/template-own-light.png" width="100%" alt="나에게서 나온 네 줄이 공통 지침을 지나 담당 A, B, C, D의 창으로 하나씩 들어갑니다. 창마다 역할을 적는 칸이 비어 있습니다."></picture>
<br><b>직접 작성</b> <kbd>담당 1~4명</kbd>
<br>역할 이름, 역할 문서, 공통 지침을 직접 적습니다.
<br><a href="https://coding-agent-kickstart.hs827.workers.dev/">사이트에서 만들기</a>
</td>
</tr>
</table>

## 시나리오

처음 켤 때부터 끝날 때까지, 내가 할 일과 그때 보여야 하는 것을 순서대로 적은 문서입니다.

| | 시나리오 | 내가 하는 일 |
| :-: | --- | --- |
| 1 | [macOS에서 처음 쓰기](docs/SCENARIOS.md#시나리오-1--macos에서-처음-쓰기) | 고르고, ZIP을 풀고, 처음 실행하고, 첫 일을 맡깁니다 |
| 2 | [Windows·Linux에서 처음 쓰기](docs/SCENARIOS.md#시나리오-2--windowslinux에서-처음-쓰기) | 1번과 다른 점만 봅니다 |
| 3 | [예외 상황](docs/SCENARIOS.md#시나리오-3--예외-상황) | 멈췄거나 예상과 다를 때 찾아봅니다 |
| 4 | [설계·구현·검증으로 일하기](docs/SCENARIOS.md#시나리오-4--템플릿-설계구현검증으로-일하기) | A에게 맡기고, 넘길 말을 A와 B 사이에서 옮기고, 병합합니다 |
| 5 | [설계·구현·자체 리뷰로 일하기](docs/SCENARIOS.md#시나리오-5--템플릿-설계구현자체-리뷰로-일하기) | A에게 맡기고, 보고를 읽고 병합합니다 |
| 6 | [빠른 MVP로 일하기](docs/SCENARIOS.md#시나리오-6--템플릿-빠른-mvp로-일하기) | 아이디어를 적고, 질문에 답하고, 계획을 승인하고, 병합합니다 |
| 7 | [보안 점검으로 일하기](docs/SCENARIOS.md#시나리오-7--템플릿-보안-점검으로-일하기) | 범위를 고르고, 보고에 답하고, 병합합니다 |
| 8 | [오케스트레이션으로 일하기](docs/SCENARIOS.md#시나리오-8--템플릿-오케스트레이션으로-일하기) | 질문에 답하고, "시작"이라고 하고, 보고를 읽고 병합합니다 |

## 지원 환경

| OS | 담당 창이 열리는 곳 | 어디까지 확인했나 |
| --- | --- | --- |
| **macOS** | Terminal, Ghostty | 🟢 실제 컴퓨터에서 확인 |
| **Windows** | 기본 터미널의 PowerShell | 🟡 자동 시험, 실제 컴퓨터는 일부 |
| **Linux** | `./workflow`를 실행한 터미널 앱(GNOME Terminal, Konsole, kitty 등) | 🟡 자동 시험만 |

확인한 버전과 결과는 [실제 확인 기록](docs/VERIFICATION.md)에 있습니다.

## 사용 조건

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/terms-dark.png"><img src="docs/images/terms-light.png" width="100%" alt="해도 됩니다: 개인 프로젝트에 쓰기, 회사 일에 쓰기, 고쳐서 쓰기. 안 됩니다: 이 사이트나 템플릿을 팔기, 유료 서비스로 내놓기. 알아 두세요: 보증은 없습니다."></picture>

> 회사 일을 포함해 어떤 프로젝트에든 쓰고 고쳐도 됩니다. 이 사이트나 템플릿 자체를 팔거나 유료 서비스로 내놓는 것은 안 됩니다. 보증은 없습니다.

전체 글은 [LICENSE](LICENSE)에 있습니다. 화면 글꼴과 아이콘에는 각자의 라이선스가 따로 있습니다([출처](web/fonts/SOURCES.txt), [글꼴 라이선스](web/fonts/OFL.txt)).

## 알아 둘 것

- **사이트는 적은 글을 보내지 않습니다.** ZIP도 브라우저 안에서 만듭니다.
- **담당끼리는 이어져 있지 않습니다.** 넘길 말은 사용자가 옮겨 붙일 때만 전해집니다.
- **프로젝트 파일은 CLI가 읽습니다.** Claude Code와 Codex는 읽은 파일을 자기 회사의 서비스로 보냅니다.
- **비공식 도구입니다.** 개인이 만들었고 Anthropic·OpenAI와 관계없습니다.

## 문의

- 질문, 고장, 제안: [Issues](https://github.com/hyunseop827/coding-agent-kickstart/issues)
- 보안 문제: 남에게 보이지 않는 [비공개 신고](https://github.com/hyunseop827/coding-agent-kickstart/security/advisories/new)

## 문서

| 문서 | 내용 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 제품·단계·원칙·작업 규칙(에이전트가 먼저 읽음) |
| [docs/MVP_STATUS.md](docs/MVP_STATUS.md) | **로드맵**: 이어서 하기, 현재 상태, 남은 일, 결정 대기, 보류한 것 |
| [docs/SCENARIOS.md](docs/SCENARIOS.md) | 사용 시나리오와 확인 기준 |
| [docs/STAGE1_DESIGN.md](docs/STAGE1_DESIGN.md) | 요구사항과 구현 규칙 |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | 실제 PC와 실제 CLI로 확인한 결과 |
| [docs/UI_THEME.md](docs/UI_THEME.md) | 화면 색 토큰·장식·테마 전환·글꼴 규칙 |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | 배포 방법과 보안 헤더 |

<details>
<summary><b>개발 명령 보기</b></summary>

정적 사이트이고 설치할 의존성이 없습니다. 개발에는 Node.js 22.13 이상이 필요합니다(쓰는 사람의 PC에는 필요 없습니다).

```sh
npm test            # 단위 시험
npm run build       # web/ → dist/
npm run test:e2e    # 빌드 후 브라우저 E2E
```

브라우저 E2E를 처음 돌릴 때, 그리고 `e2e/package-lock.json`이 바뀐 뒤에는 먼저 설치합니다.

```sh
npm ci --prefix e2e
npx --prefix e2e playwright install --only-shell chromium
```

</details>
