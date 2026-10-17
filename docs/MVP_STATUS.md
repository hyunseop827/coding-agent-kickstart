# MVP 상태

지금 상태와 남은 일입니다. 규칙은 [AGENTS.md](../AGENTS.md), 확인 항목의 뜻은 [1단계 설계](STAGE1_DESIGN.md) 10절에 있습니다. 기록 규칙은 [AGENTS.md](../AGENTS.md) 5절에 있습니다.

## 현재 상태 (2026-10-18)

| 영역 | 상태 | 근거 |
| --- | --- | --- |
| 1단계 기능(웹·ZIP·macOS/Windows 실행기) | 구현됨. 담당 1~3명. ZIP 문서는 `AGENTS.md`·프로젝트 설명·역할 문서 셋(설계 2.3). 배포본은 이 구조 전 판 | 자동 시험 |
| 단위 시험 `npm test` | 550개 중 519 통과, 31 건너뜀(pwsh 없는 Mac), 실패 0 | 자동 시험 |
| 브라우저 E2E `npm run test:e2e` | 28개 모두 통과(라이트·다크) | 자동 시험 |
| GitHub CI(`test`·`e2e`·`windows`) | 마지막 push(fc5883d)까지 통과. 문서 구조 변경은 push 전이라 `windows` job 결과가 없다 | CI |
| macOS 실제 확인 | 공식 설치 Claude Code·npm 설치 Codex로 새 구조 확인(아래 표) | 실제 CLI |
| Windows 실제 확인 | 없음. CI(가짜 CLI)만 통과 | CI |
| 템플릿 | 빈 목록 | — |
| 2~4단계 | 시작 전 | — |

### 실제 확인 현황 (설계 10절 번호)

| 항목 | macOS | Windows |
| --- | --- | --- |
| 1~5 Windows 전용 | — | 실제 PC 확인 없음. 2·4·5는 CI에서 가짜 CLI로 1차 확인 |
| 6 Finder 압축 풀기 | `ditto`·`unzip`과 격리 속성은 확인. Finder 더블클릭은 안 함 | — |
| 7 Terminal 권한 창 | 창은 열림(Terminal이 꺼진 상태에서도). 권한 창은 화면으로 보지 않음. Downloads·Documents는 안 함 | — |
| 8 nvm만 있는 node | 안 함(npm 방식 래퍼는 `.command`의 PATH로 시작함. 이 Mac은 로그인 셸에도 Homebrew node가 있음) | — |
| 9 CLI 뒤 셸 | 시험용 창에서 `/exit`·`/quit` 뒤 프로젝트 폴더의 셸이 남음. 실제 Terminal의 `exit` 뒤는 안 함 | — |
| 10 신뢰 화면 뒤 첫 지시 | 확인(Claude Code 창). Codex는 이 폴더에서 신뢰를 묻지 않음. 로그인 화면은 안 함(이미 로그인됨) | 안 함 |
| 11 한국어 요약 후 대기 | 확인(담당 1·2명, 두 CLI). 요약은 3줄 안팎 | 안 함 |
| 12 파일 변경 없음 | 확인(바뀐 것은 정리한 `PROJECT_CONTEXT.md`뿐) | 안 함 |
| 13 모델 | Claude Code 별칭 `sonnet`과 전체 ID 둘 다 `claude-sonnet-5-5`로 시작(대화 기록). Codex는 기본 모델만 | 안 함 |
| 14 1명·빈 설명 | Claude Code로 확인(질문 → 요약 확인 → 표식 없이 다시 씀). Codex는 이번에 안 함 | 안 함 |
| 15 2명 이상·빈 설명 | Codex 정리 담당으로 확인(`/quit` 뒤 "정리되었습니다", 창 열림) | 안 함 |
| 16 Ctrl+C | 창에서 응답 중 Ctrl+C는 응답만 멈춤(Claude Code). 정리 세션의 Ctrl+C는 이번에 안 함 | 안 함 |
| 17 창 연 채 재실행 | 확인 | 안 함 |
| 18 Codex 사본 읽기 | — | 안 함 |
| 19 npm `.cmd` | — | 안 함 |
| 20 같은 CLI 2명·새 대화 | 확인(Claude Code 2명이 각자 A·B로 시작, `/clear` 뒤에도 B. Codex `/new` 뒤에도 A) | 안 함 |
| 21 문서 변경 알아채기 | 확인(Claude Code: 안 바뀌면 `stat`만, 바뀌면 그 문서만 다시 읽고 바뀐 날짜로 답함. Codex도 작업마다 `stat` 실행) | 안 함 |
| 22 직접 켠 CLI | 확인(Claude Code가 A·B 중 어느 담당인지 먼저 물음) | 안 함 |

- 6~8은 앱 안에 든 CLI로 2026-10-17에 확인한 것이다(문서 구조와 무관). 9~22는 2026-10-18에 공식 설치 Claude Code 2.1.302(`~/.local/bin`, PATH 밖), npm 설치 Codex 0.163.0(Homebrew node), macOS 27.0으로 확인했다.
- "시험용 창"은 Terminal.app 대신 에이전트의 pty 드라이버로 같은 `.command`를 실행한 것이다. 실제 Terminal.app 창은 담당 2명 실행에서만 확인했다.

## 남은 일

1. **예전 2단계 코드 삭제**(코드 브랜치): `web/`에서 1단계 파일(설계 3.1절) 밖의 파일, `server/`, 예전 코드만 쓰는 시험·스크립트(파일마다 확인해 정함), `package.json`의 `serve:records`, `scripts/export-static.mjs`의 `stage2-builder.html` 예외. `.gitignore`의 `/mvp/`·`.portable/`·`.dev.vars*` 같은 비밀 파일 제외 줄은 지우지 않는다. 이유: 예전 클론에 남은 비밀 파일이 커밋되지 않게. 그 코드를 가리키는 주석(`.gitignore`의 README 참조 포함)과 설계 3.1·9절도 함께 고친다.
2. **담당 최대 4명**(코드 브랜치): ID D 추가, 화면 담당 수 1~4, 정리 메뉴, 두 실행기, 시험.
3. **템플릿 추가**(코드 브랜치): 사용자가 내용을 주면 그때 한다. 4·5를 기다리지 않는다.
4. **이 Mac 남은 확인:** 설계 10절 6~8(실제 Finder·Terminal.app·nvm), 14(Codex), 16(정리 세션), 담당 최대 수(2 뒤). CLI 버전·설치 방식·macOS 버전을 적는다.
5. **Windows 실제 PC 확인:** 설계 10절의 Windows 항목(1~5, 10~22). Codex 사본 없이 `Get-Content -Encoding UTF8`로 읽을 수 있는지도 본다(되면 사본을 없앨 수 있다).
6. **화면 UI 2차(다국어)·3차(배포 준비):** 범위와 미정 사항은 [UI_THEME](UI_THEME.md) 마지막 절. 1단계 완료 조건에 넣을지는 결정 대기. 1·2와 같은 화면 파일을 건드리므로 동시에 하지 않는다.

- 4·5는 1·2를 마친 뒤 한다. 이유: 코드가 바뀌면 실제 확인을 다시 해야 한다.

## 결정 대기

사용자가 정할 때까지 지금 동작을 바꾸지 않는다. "추천"은 참고용이고, "—"는 추천 없음이다.

| 결정 | 내용 | 추천 |
| --- | --- | --- |
| Codex 창 제목 | `-c 'tui.terminal_title=[]'`를 주면 시작 화면의 `Workflow <X>` 제목이 남는다(작업 중 제목은 확인 안 함). 대신 값 형식이 맞지 않는 Codex 판은 시작하지 못하고, 앱에 든 Codex는 경고 1개를 띄우며 공용 서버 없이 돈다 | 아직 넣지 않음 |
| Codex의 공용 서버 | 앱에 든 Codex와 npm 설치 Codex 모두 공용 서버(`codex app-server`)를 띄운다. 그 서버가 다른 환경(에이전트 세션 표식 포함)으로 먼저 떠 있으면 실행기의 환경 정리가 Codex 명령에 닿지 않고, `/quit` 뒤에도 작업이 남을 수 있다 | — |
| UI 2·3차와 1단계 완료 | 화면 UI 2차(다국어)·3차(배포 준비)를 1단계 완료 조건에 넣을지 | — |
| E2E로 배포 막기 | 지금은 코드 병합 전 로컬 E2E가 규칙이다. 실제로 막으려면 PR 필수 검사 같은 흐름 변경이 필요하다 | — |
| Windows CI 범위 | `windows` job이 모든 push에서 돈다(비용이 큼). 경로 조건이나 수동 실행으로 줄일 수 있다 | — |
| 디자인 제안(⑦) | (1) 모바일에서 토스트가 문구를 가림 → 너비·위치 조정, (2) 9~11px 글자 → 12px 이상. 색 대비 값은 [UI_THEME](UI_THEME.md). 지금 화면에 아직 해당하는지 다음 UI 작업 때 확인한다 | — |

## 최근 기록

한 줄에 한 건, 최신이 위입니다.

- 2026-10-18 [feature] ZIP 문서 구조 정리: 담당이 읽는 문서를 `AGENTS.md`·프로젝트 설명·역할 문서 셋으로(`START`·`WORKFLOW`·`CONTEXT-SETUP`·`project.json` 삭제), 담당 ID를 CLI 자체 지침으로, 수정 시각으로 다시 읽기, 공통 지침 5,000자
- 2026-10-17 [feature] UI 테마 1차: 색 토큰, 라이트/다크 전환, 글꼴 스택, 입력칸 테두리 대비, 두 테마 E2E·대비 시험
- 2026-10-17 [docs] 문서 전면 정리: `AGENTS.md`·`CLAUDE.md` 추가, 예전 기록·문서(`AGENT_HANDOFF`, `FOLLOW_UP`, `archive/`) 삭제, 남은 일·결정 정리
- 2026-10-17 [docs] 사용자 결정 기록: 담당 최대 4명, 예전 2단계 코드 삭제, 선택된 CLI의 연결 파일, 2단계 = 자동 연계, 3단계 = 대시보드, 4단계 = 원격 지시
- 2026-10-17 [docs] macOS 실제 CLI 2차 확인 결과 기록(담당 1·2·3명, Terminal 새로 시작, Ctrl+C·재실행, Windows 사본 읽기). 시험 부산물 정리함
- 2026-10-17 [fix] macOS 실제 CLI 1차 확인 반영: 창에 세션 표식이 새던 문제, Claude Code 신뢰 화면 안내
- 2026-10-17 [feature] 1단계를 Node 없는 `./workflow` 시작으로 교체해 main 반영·배포, CI `windows` job 추가
