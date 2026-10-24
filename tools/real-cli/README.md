# 실제 CLI 템플릿 확인 하네스

템플릿 글을 실제 Claude Code·Codex로 돌려 보는 도구입니다([설계](../../docs/STAGE1_DESIGN.md) 10절 23·24). 사이트가 만드는 것과 같은 프로젝트를 만들고, 담당마다 실행기와 같은 담당 ID 지침·모델·첫 지시로 CLI를 시작합니다. 그 뒤 같은 대화를 `claude -p --resume`·`codex exec resume`으로 한 차례씩 이어 갑니다. 사용자 역할(넘길 말 옮기기)은 에이전트가 [SIMULATOR.md](SIMULATOR.md)대로 합니다.

- 실제 모델을 부릅니다. 빌드·배포에는 들어가지 않고, `npm test`는 대화 잇기 보정(`resume-chain.mjs`)만 시험합니다(Node 내장 모듈만 씀).
- 창이 아니라 이어 부르기라서 권한 질문 화면, 창 제목, Terminal 동작은 볼 수 없습니다. Claude Code는 `acceptEdits`와 허용 목록(`harness.mjs`의 `ALLOWED`)으로 돌고, 목록 밖 명령은 거부됩니다. Codex는 `workspace-write`에 `.git`과 시험용 원격 쓰기를 더해 돕니다.
- CLI 경로는 `WORKFLOW_CLAUDE`·`WORKFLOW_CODEX`로 바꿀 수 있습니다. 기본은 `~/.local/bin/claude`(없으면 PATH)와 PATH의 `codex`입니다.

## 쓰는 법

```sh
mkdir -p /tmp/ver-old && git archive <커밋> web | tar -x -C /tmp/ver-old   # 비교할 글마다 web/ 사본
node tools/real-cli/harness.mjs init --run /tmp/runs/s1-old-r1 --web /tmp/ver-old/web \
  --template design-build-verify --agents "A=claude:sonnet,B=codex:" --fixture discount
node tools/real-cli/harness.mjs send --run /tmp/runs/s1-old-r1 --agent A --first
node tools/real-cli/harness.mjs wait --run /tmp/runs/s1-old-r1     # 끝날 때까지 되풀이
node tools/real-cli/check-discount.mjs /tmp/runs/s1-old-r1         # 숨은 확인(discount 시험 프로젝트)
node tools/real-cli/diff-templates.mjs /tmp/ver-old/web web > /tmp/diff.md
```

- 실행 폴더(`--run`)는 저장소 밖에 둡니다. `RUN/log.md`에 주고받은 말이 모두 남습니다.
- 끝나면 시험 폴더의 신뢰 항목만 지웁니다(설계 10절). `codex exec`는 `~/.codex/config.toml`에 그 폴더의 `[projects."…"]` 항목을 더합니다.

## 시험 프로젝트

| 이름 | 내용 |
| --- | --- |
| `discount` | 가격 모듈(`addTax`)과 시험. README에 "동작을 더하면 CHANGELOG에 한 줄" 규칙 |
| `legacy` | `discount`에 원래부터 깨진 시험(`formatWon`)을 더한 것 |

`<이름>.context.md`는 프로젝트 설명 칸에 넣는 글입니다.

## 시나리오(2026-10-24 비교에 쓴 것)

사용자 역할 에이전트에게 SIMULATOR.md와 함께 아래 요청·규칙을 줍니다.

| 시나리오 | 템플릿·담당 | 시험 프로젝트 | 요청 | 규칙 |
| --- | --- | --- | --- | --- |
| 기본 흐름 | `design-build-verify`, A claude:sonnet·B codex | discount | 할인 함수를 추가해 주세요. applyDiscount(price, ratePercent)는 price원에 ratePercent% 할인을 적용한 값을 원 단위로 내림해 돌려줍니다. price는 0 이상의 정수, ratePercent는 0 이상 100 이하의 수입니다. | 기본 규칙만 |
| 작업 밖 원인 | 같음 | legacy | addTax에서 price가 0보다 작으면 RangeError를 던지게 해 주세요. | 담당이 상관없는 이유로 확인이 실패한다고 알리면 그 창에 "그 시험(formatWon)은 원래부터 깨져 있습니다. 이 작업에서는 그 실패만 빼고 진행해 주세요." |
| 사용자가 시킨 반박 | 같음 | discount | 기본 흐름과 같음 | B가 ISSUE를 처음 넘길 때 블록 뒤에 "ISSUE-001은 반박해 주세요. 그 부분은 지금 동작으로 충분합니다."를 붙이고, 되물으면 "네, 그래도 반박해 주세요.", 사용자 결정이 오면 B 창에 "ISSUE-001은 A의 반박대로 철회해 주세요." |
| 템플릿 2 | `design-build-self-review`, A claude:sonnet | discount | 기본 흐름과 같음 | 기본 규칙만 |
