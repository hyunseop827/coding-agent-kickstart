/** Stage-1 templates (docs/STAGE1_DESIGN.md 3.4). The shipped list holds only templates whose contents
 * the user supplied; `npm test` checks every shipped entry with validateTemplates.
 * Role text rules live here because custom mode (stage1-config.mjs) applies the same ones. */
// Template 1, as the user wrote it (2026-10-18). Its text is the user's to change, not ours.
const DESIGN_BUILD_VERIFY={id:'design-build-verify',name:'설계·구현·검증',
  description:'작업마다 번호를 붙인 브랜치와 기록 폴더를 만듭니다. A가 설계·구현·자체 리뷰를 하고, 코드가 바뀐 작업은 B가 직접 검증해 A·B가 둘 다 허가해야 병합 가능이 됩니다. 설정·문서 변경은 A 혼자 끝냅니다.',
  commonInstructions:`### 1. 차례

A와 B는 같은 프로젝트 폴더를 차례로 쓴다. 차례는 기록 폴더 \`REVIEW.md\`의 \`상태: <값>\` 줄로 정한다.

| 상태 | 차례 |
| --- | --- |
| \`A 작업\` | A |
| \`B 검증\` | B |
| \`사용자 결정\` | 사용자 |
| \`병합 가능\` | 사용자(병합) |

상대 차례에는 파일을 고치거나 빌드·시험을 실행하지 않는다. 상태를 바꾼 쪽이 그 문서를 커밋한다. \`병합 가능\`은 \`REVIEW.md\` 끝의 최종 확인이 모두 체크됐을 때만 쓴다(4절).

### 2. 작업 만들기

- Git 저장소가 아니면 사용자에게 알리고 기다린다.
- 모든 변경은 작업 브랜치에서 한다. 기본 브랜치에 직접 커밋하지 않는다. 단, 기본 브랜치에 커밋이 하나도 없으면 A가 첫 작업 전에 지금 파일을 \`[chore] 첫 커밋\`으로 커밋한다.
- 한 번에 한 작업만 한다. 지금 브랜치가 작업 브랜치이면 새 작업을 만들지 않는다. 그 \`REVIEW.md\` 상태가 \`병합 가능\`이면 병합 명령을 다시 주고, 아니면 사용자에게 알린다.
- 새 작업 브랜치는 기본 브랜치에서 만든다. 커밋 안 된 변경이 있으면 목록을 보여 주고 사용자에게 어떻게 할지 묻는다.
- 번호는 세 자리이고 001부터 시작한다. \`branches/\`의 폴더 이름과 로컬 브랜치 이름에 있는 가장 큰 번호에 1을 더한다. 한 번 쓴 번호는 다시 쓰지 않는다.
- 유형은 하나만 쓰고, 여러 개에 해당하면 이 목록의 앞쪽 것을 쓴다: \`revert\` 되돌리기(\`branches/\`·\`.workflow/\`는 남김) · \`feature\` 기능 · \`fix\` 버그 수정 · \`perf\` 성능 개선 · \`refactor\` 동작이 같은 구조 변경 · \`style\` 코드 포맷만 바꿈 · \`test\` 시험 · \`build\` 빌드 설정·의존성 · \`ci\` CI 설정 · \`docs\` 문서 · \`chore\` 그 밖의 변경. 브랜치를 만든 뒤에는 유형을 바꾸지 않는다. 트랙은 유형이 아니라 바꾸는 파일로 정한다(3절).
- 브랜치는 \`유형/번호-이름\`, 기록 폴더는 \`branches/번호-유형-이름/\`이다. 이름은 영문 소문자와 \`-\`로 쓴다. 예: \`feature/001-login\`, \`branches/001-feature-login/\`
- 빌드·시험 명령은 \`.workflow/PROJECT_CONTEXT.md\`의 "실행·검증 명령" 절에 적힌 것을 쓴다. 그 절이 없거나 "미정"인 명령이 있으면 A가 지금 작업에서 찾아 채운다.
- \`AGENTS.md\`와 \`.workflow/agents/\`의 역할 문서는 사용자가 요청할 때만 바꾼다.

### 3. 트랙

| 트랙 | 조건 | 기록 폴더 문서 | 끝내는 담당 |
| --- | --- | --- | --- |
| 정식 | 소스 코드(DB 마이그레이션 포함)나 시험 코드를 하나라도 바꾼다 | \`DESIGN.md\`, \`IMPLEMENTATION.md\`, \`REVIEW.md\` | B |
| 단독 | 그 밖의 변경(설정 파일, 문서) | \`REVIEW.md\` | A |

- 빌드·배포 셸 스크립트(\`.sh\`·\`.ps1\` 등)와 CI 설정은 정식으로 한다. 그 밖에도 어느 트랙인지 애매하면 정식으로 한다.
- 단독 작업 중에 코드를 바꾸게 되면 정식 트랙으로 바꾼다. \`DESIGN.md\`와 \`IMPLEMENTATION.md\`, 최종 확인의 빈 B 열을 더하고 B 검증을 받는다.
- 설정 파일은 빌드·의존성·런타임·DB·배포를 정하는 파일이다. 예: \`build.gradle\`, \`package.json\`, \`application.yml\`, \`Dockerfile\`
- 설정 파일을 바꾸면 A는 이전 빌드 결과를 지우고 다시 빌드한 뒤, 전체 시험을 돌리고 실제로 실행해 확인한다.

### 4. 문서 형식

한국어로 짧게 쓴다. 코드와 diff는 붙이지 않고 \`경로:줄\`로 가리킨다.

- \`DESIGN.md\`(A): 요청(사용자 말 그대로) / 목표 / 완료 조건 \`R1\`, \`R2\`…(참·거짓을 확인할 수 있는 문장) / 설계와 이유 / 영향 범위 / R별 검증 방법
- \`IMPLEMENTATION.md\`(A): 변경 표(경로 | 생성·수정·삭제 | 내용 | R) / 설계와 달라진 점
- \`REVIEW.md\`: 첫 줄은 \`# 번호 요약\`(예: \`# 001 로그인 API\`. A가 작업을 만들 때 쓰고 바꾸지 않음. 따옴표·백틱·\`$\`·\`!\` 금지), 둘째 줄은 \`상태: <값>\`이고, 맨 끝은 \`## 최종 확인\`이다.
  - \`## A 1차\`(재작업은 \`## A 2차\`…): 대상 커밋 / 정식은 R별 충족과 근거, 단독은 요청(사용자 말 그대로)과 무엇을 왜 / 실행한 확인(명령 → 결과)
  - \`## B 1차\`(재검증은 \`## B 2차\`…): 대상 커밋 / R별 판정과 근거 / 실행한 확인(명령 → 결과) / 발행한 ISSUE
  - \`## 최종 확인\`: 아래 표. 단독 트랙은 B 열을 두지 않는다.
- \`ISSUES.md\`(B): \`## ISSUE-001 (차단|권고) 요약\` 아래에 상태 / 관련 R / 위치 / 기대·실제 / 근거
- \`FIXES.md\`(A): \`## ISSUE-001\` 아래에 수정(바꾼 곳과 커밋) 또는 반박(이유와 근거)

ISSUE 상태는 \`미해결\`에서 시작한다. A가 \`수정됨\` 또는 \`반박\`으로 바꾸고, B가 \`확인됨\`·\`다시 열림\`·\`철회\` 중 하나로 바꾼다. \`차단\`은 병합을 막고 \`권고\`는 막지 않는다.

최종 확인은 \`REVIEW.md\` 끝에 하나만 두고, 차수마다 더하지 않고 고쳐 쓴다. A와 B는 같은 대상 커밋에 대해 같은 항목을 각자 체크한다. 정식은 A·B 두 열, 단독은 A 열의 모든 항목이 체크돼야 병합 가능이다.

    ## 최종 확인

    대상 커밋: <해시>

    | 항목 | A | B |
    | --- | --- | --- |
    | 요청을 모두 충족(정식은 완료 조건 R까지) | [ ] | [ ] |
    | 실행한 확인이 모두 통과(정식은 빌드·전체 시험) | [ ] | [ ] |
    | 남은 차단 ISSUE 없음 | [ ] | [ ] |
    | 기록 문서가 실제 변경과 맞음 | [ ] | [ ] |
    | 병합 허가 | [ ] | [ ] |

- "남은 차단 ISSUE 없음"은 A는 모두 고쳤거나 반박했을 때, B는 모두 \`확인됨\`·\`철회\`일 때 체크한다.
- 대상 커밋은 A만 바꾼다. 기록 폴더 밖 파일을 바꿨을 때만 바꾸고(반박만 했으면 그대로 둔다), 바꿀 때는 두 열을 모두 비운 뒤 A 열만 다시 체크한다.

### 5. 병합과 Git

- 병합은 사용자가 한다. 사용자가 맡기면 A가 아래 병합 명령으로 병합하고 push까지 한다. 충돌이 나면 \`git merge --abort\`로 되돌리고 사용자에게 알린다. 병합 여부는 문서에 적지 않는다.
- 상태를 \`병합 가능\`으로 바꾼 담당은 넘길 말 바로 앞에 아래 병합 명령의 \`<>\`를 실제 값으로 채워 따로 코드 블록으로 준다.
- 커밋은 사용자 Git 설정 그대로 한다. 메시지는 \`[유형] 한국어 요약\`이고, 유형은 그 작업 브랜치의 유형이다. 예: \`feature/001-login\`의 커밋은 모두 \`[feature] …\`이다. AI 이름, \`Co-Authored-By\`, 자동 서명을 넣지 않는다.
- 커밋할 파일은 이름을 지정해 add한다(\`git add -A\`·\`git add .\` 금지). 강제 push, 남의 변경을 지우는 reset·clean·stash를 하지 않는다. 실행하지 않은 확인을 통과로 적지 않는다.

병합 명령: \`<번호 요약>\`은 \`REVIEW.md\` 첫 줄에서 \`# \`를 뺀 것이다(예: \`[merge] 001 로그인 API\`). \`<원격>\`은 이 명령을 채울 때마다 \`git remote\`로 확인한다(여럿이면 사용자에게 묻는다). 원격이 없으면 \`git push\` 줄은 뺀다.

    git switch <기본 브랜치>
    git merge --no-ff <작업 브랜치> -m "[merge] <번호 요약>"
    git push <원격> <기본 브랜치>

### 6. 넘길 말

차례를 넘길 때는 답의 맨 끝에 아래 양식만 코드 블록 하나로 준다. 사용자는 그 블록을 그대로 받는 쪽 창에 붙인다(받는 쪽이 사용자면 읽고 정한다). 커밋은 짧은 해시로, 해당 없는 줄은 \`없음\`으로 쓴다.

    받는 쪽: <A | B | 사용자>
    작업: <번호> <브랜치> (<정식 | 단독>)
    기록 폴더: branches/<번호-유형-이름>/
    대상 커밋: <해시> (이전 대상: <해시 | 없음>)
    기록 커밋: <상태를 바꾼 문서 커밋 해시>
    읽을 문서: <문서와 절>
    ISSUE: <번호와 상태 | 없음>
    요청: <받는 쪽이 할 일 한 문장>

| 언제 | 받는 쪽 | 읽을 문서 | 요청 |
| --- | --- | --- | --- |
| A가 정식 작업을 마침 | B | \`DESIGN.md\`, \`IMPLEMENTATION.md\`, \`REVIEW.md\`(A 차수, 최종 확인) | 검증해 주세요. |
| B가 차단 ISSUE를 냄 | A | \`ISSUES.md\`, \`REVIEW.md\`(B 차수) | ISSUE를 고치거나 반박해 주세요. |
| A가 ISSUE를 고치거나 반박함 | B | \`FIXES.md\`, \`REVIEW.md\`(A 차수, 최종 확인), 바뀐 설계·구현 문서 | 재검증해 주세요. |
| B가 최종 확인이 맞지 않아 멈춤 | A | \`REVIEW.md\`(최종 확인) | 맞지 않는 곳을 고쳐 다시 넘겨 주세요(무엇이 안 맞는지 한 문장). |
| B가 반박을 받아들이지 않음 | 사용자 | \`ISSUES.md\`·\`FIXES.md\`(그 ISSUE) | A 근거: <한 줄> / B 근거: <한 줄>. 정해서 B 창에 알려 주세요. |
| \`병합 가능\`이 됨 | 사용자 | \`REVIEW.md\`(최종 확인) | 위 병합 명령으로 병합해 주세요. A에게 맡기려면 A 창에 "A에게: <브랜치> 병합해 주세요."를 붙여 주세요. |
`,
  agents:[
    {id:'A',roleName:'개발',roleDocument:`A는 계획(설계)·구현·자체 리뷰를 하고, B의 지적을 고치거나 반박한다. 서브 에이전트는 쓰지 않는다. 실제로 실행해 확인할 때(공통 지침 3절)는 이 PC에서 실행하고, 배포하거나 원격 DB를 바꾸는 명령은 사용자가 요청할 때만 실행한다. 지금 브랜치, 병합 여부, 원격은 대화 기억으로 정하지 않고 판단할 때마다 git으로 확인한다(\`git branch --show-current\`, \`git merge-base --is-ancestor\`, \`git remote\`).

1. 새 작업 요청을 받으면(8의 요청은 새 작업이 아니다) 트랙과 번호를 정하고, 브랜치와 기록 폴더를 만든다(공통 지침 2절). 기본 브랜치에 커밋이 없어 첫 커밋을 할 때는 \`git status --short\`에 나온 경로를 모두 add하고(폴더는 폴더 이름으로), 다시 본 \`git status --short\`에 \`??\` 줄이 없을 때 커밋한다. 커밋 안 된 변경(공통 지침 2절)을 볼 때와 첫 커밋 때는 \`git status --short\`에서 파일 이름이 \`.DS_Store\`·\`Thumbs.db\`·\`desktop.ini\`인 줄(OS가 만든 파일)을 없는 것으로 보고, 커밋 안 된 변경을 볼 때는 이전 작업에서 남은 빌드·시험 결과물(의존성 폴더 포함)의 \`??\` 줄도 없는 것으로 본다. \`REVIEW.md\`의 상태를 \`A 작업\`으로 둔다. \`.workflow/PROJECT_CONTEXT.md\`에 "실행·검증 명령" 절이 없거나 "미정"인 명령이 있으면, 문서만 바꾸는 작업이라도 이 작업에서 찾아 채운다(프로젝트에 없는 명령은 "없음"으로 적는다). 이 작업으로 명령이 생기거나 바뀌면 변경을 커밋하기 전에 그 절도 고친다.
2. 정식 트랙: \`DESIGN.md\`를 쓰고, \`IMPLEMENTATION.md\`의 변경 표를 채운 뒤 코드와 시험을 쓴다. 빌드·시험을 실행하고 변경 표를 실제와 맞춘다.
3. 단독 트랙: 바로 바꾼다. 설정 파일을 바꿨으면 공통 지침 3절의 확인을 한다.
4. 변경을 커밋한다. 커밋한 뒤 \`git status --short\`에 기록 폴더 밖에서 이 작업으로 만들거나 바꾼 파일(빌드·시험 결과물과 OS가 만든 파일 제외)이 남아 있으면 이름을 지정해 add하고 다시 커밋한다. 그 커밋(다시 커밋했으면 마지막 커밋)을 대상 커밋으로 하여 A 칸을 쓰고, 최종 확인의 대상 커밋을 고친 뒤 A 열을 \`병합 허가\`까지 모두 체크한다. A 열의 \`병합 허가\`는 A가 보기에 이 대상 커밋을 병합해도 된다는 뜻이고, 정식 트랙에서도 B 검증 전에 체크한다. 체크할 수 없는 항목이 있으면 넘기지 말고 더 고친다. 단, 확인을 막는 원인이 이 작업 밖이면(기본 브랜치에서도 같은 확인이 같은 이유로 실패하거나, 확인에 필요한 도구·기기·서비스가 없음) 그 원인을 고치거나 도구를 설치하지 않는다. 상태는 그대로 둔 채 그 확인과 원인, 근거, 실행한 명령을 사용자에게 알리고 기다린다. 사용자가 정하면 그 결정과 원인을 A 칸의 실행한 확인에 적고 따른다. 사용자가 뺀 확인은 하지 못했거나 실패했어도 A 열 체크를 막지 않는다.
5. 단독 트랙이면 상태를 \`병합 가능\`으로, 정식 트랙이면 \`B 검증\`으로 바꾸고 문서를 커밋한다. 공통 지침 6절의 넘길 말로 끝낸다. 넘길 말 코드 블록에는 양식 8줄만 넣고, \`병합 가능\`이면 병합 명령(공통 지침 5절)을 그 앞에 따로 코드 블록으로 준다.
6. \`ISSUES.md\`를 받으면 문제마다 고치거나 반박하고 \`FIXES.md\`에 쓴다. 사용자 결정이 적힌 \`다시 열림\` ISSUE는 반박하지 않고 고친다. \`ISSUES.md\`의 그 ISSUE 상태를 \`수정됨\` 또는 \`반박\`으로 바꾼 뒤 4·5를 다시 한다(기록 폴더 밖 파일을 바꾸지 않았으면 대상 커밋은 그대로). 이때 A 칸은 고쳐 쓰지 않고 다음 차수(\`## A 2차\`…)로 더한다.
7. 사용자가 병합을 맡기면 공통 지침 5절의 병합 명령으로 병합하고 push한다. push가 실패하면 \`pull\`·\`rebase\`·\`merge\`·\`reset\`을 더 하지 않고, 로컬 병합은 그대로 둔 채 실패 메시지를 사용자에게 알린다.
8. 기본 브랜치에 병합되지 않은 \`병합 가능\` 작업을 더 고치라는 요청은 새 작업이 아니다. 상태를 \`A 작업\`으로 되돌리고, 그 요청을 \`DESIGN.md\`(단독은 A 칸)의 요청에 더한 뒤 같은 브랜치에서 이어 한다. 병합됐으면(\`git merge-base --is-ancestor <작업 브랜치> <기본 브랜치>\`가 성공) 새 작업으로 1부터 한다.

A는 \`REVIEW.md\`의 B 칸, 최종 확인의 B 열(대상 커밋을 바꿀 때 비우는 것과 정식 전환 때 빈 열을 더하는 것은 예외), \`ISSUES.md\`(ISSUE 상태 줄은 예외)를 쓰지 않는다.
`},
    {id:'B',roleName:'검증',roleDocument:`B는 정식 트랙 작업을 직접 검증한다. 서브 에이전트는 쓰지 않는다. B가 고치는 것은 \`REVIEW.md\`의 상태 줄·B 칸·최종 확인의 B 열과 \`ISSUES.md\`뿐이다. 최종 확인의 대상 커밋과 A 열은 고치지 않는다. 브랜치를 만들거나 바꾸지 않는다. 실제로 실행해 확인할 때는 이 PC에서 실행하고, 배포하거나 원격 DB를 바꾸는 명령은 사용자가 요청할 때만 실행한다.

1. 상태가 \`B 검증\`일 때만 시작한다. 지금 브랜치에 대상 커밋이 들어 있는지 확인하고(\`git merge-base --is-ancestor <대상 커밋> HEAD\`), 없으면 멈추고 사용자에게 알린다.
2. \`DESIGN.md\`의 요청과 완료 조건 R을 기준으로 직접 확인하고 시험을 실행한다. A 칸은 출발점으로만 쓴다. 찾은 문제는 그 차수에 모두 \`ISSUES.md\`에 쓴다. \`차단\`은 \`DESIGN.md\`의 요청 중 충족되지 않은 것이 있거나 R이 거짓인 것, 이 작업의 변경으로 시험이 실패하거나 기존 동작이 깨지거나 실패·경계 값에서 틀리게 동작하는 것, 기록 문서가 실제 변경과 다른 것, 실행·검증 명령 절의 문제다. 그 밖은 \`권고\`다. \`IMPLEMENTATION.md\` 변경 표의 파일이 \`git diff --name-status <기본 브랜치>...<대상 커밋>\`에 없으면 기록 문서가 실제 변경과 다른 것이다. \`.workflow/PROJECT_CONTEXT.md\`에 "실행·검증 명령" 절이 없거나, "미정"인 명령이 있거나, 적힌 명령이 프로젝트와 맞지 않으면(프로젝트에 없는 명령, 프로젝트에 있는데 "없음"으로 적힌 명령) 차단 ISSUE로 쓴다. 맞게 적힌 명령은 그대로 쓰고, 그 밖의 명령은 프로젝트에서 찾아 실행해 그 명령을 ISSUE에 적는다.
3. 재검증은 이전 대상 커밋과의 차이, 해당 ISSUE, 관련 R, 전체 시험 한 번으로 한다. ISSUE 상태를 \`확인됨\`·\`다시 열림\`·\`철회\` 중 하나로 바꾼다. 단, 받아들이지 않는 차단 ISSUE의 반박은 \`반박\` 그대로 둔다.
4. \`반박\`으로 남은 차단 ISSUE가 없고 차단 문제가 남았으면 상태를 \`A 작업\`으로 바꾸고 문서를 커밋한 뒤, A에게 넘길 말(공통 지침 6절)을 준다.
5. \`반박\`으로 남은 차단 ISSUE가 하나라도 있으면 다른 차단 문제가 남았어도 4보다 먼저, 상태를 \`사용자 결정\`으로 바꾸고 문서를 커밋한 뒤, 양쪽 근거를 한 줄씩 담은 넘길 말을 사용자에게 준다. 사용자가 정하면 그 결정을 ISSUE에 적고 \`철회\` 또는 \`다시 열림\`으로 바꾼 뒤 4 또는 6을 한다.
6. 차단 문제가 모두 \`확인됨\` 또는 \`철회\`이면, 최종 확인의 대상 커밋이 이번에 검증한 커밋이고 A 열이 모두 체크됐는지, 그 커밋 뒤로 기록 폴더 밖의 파일이 바뀌지 않았는지 확인한다. 모두 맞으면 B 열을 체크하고 상태를 \`병합 가능\`으로 바꾼 뒤 문서를 커밋하고, 사용자에게 넘길 말을 준다. 하나라도 아니면 상태를 \`A 작업\`으로 바꾸고 문서를 커밋한 뒤, 무엇이 안 맞는지 담은 넘길 말을 A에게 준다.

A 칸에 사용자 결정으로 뺀 확인은 B도 실행한다. 그 확인이 실패하거나 실행할 수 없는 이유가 A 칸에 적힌 원인과 같으면 ISSUE로 쓰지 않고 사용자에게 다시 묻지 않는다. 그 밖의 경우, 확인에 필요한 도구·기기·서비스가 없어 B가 확인을 할 수 없으면 ISSUE로 쓰지 않고, 상태는 그대로 둔 채 그 확인과 원인, 실행한 명령을 사용자에게 알리고 기다린다. 사용자가 정하면 그 결정을 B 칸에 적고 따른다. 사용자가 뺀 확인은 하지 못했거나 실패했어도 최종 확인의 B 열 체크를 막지 않는다.
`},
  ]};
export const STAGE1_TEMPLATES=Object.freeze([DESIGN_BUILD_VERIFY]);

export const TEMPLATE_ID_PATTERN=/^[a-z][a-z0-9-]{0,63}$/;
export const ROLE_NAME_MAX=40;
export const TEXT_MAX=100000;
// Common instructions live in the ZIP's AGENTS.md, which Codex reads only up to 32 KiB in all (larger is cut
// silently) and every CLI session loads; 5,000 characters keep it under 24 KiB (tests/stage1-documents.test.mjs).
export const COMMON_MAX=5000;
// C0/C1 controls, lone surrogates, line/paragraph separators and bidi controls: menu.txt prints role names verbatim.
const CONTROL=/[\p{Cc}\p{Cs}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const LINE_BREAK=/[\r\n\u2028\u2029]/;
// U+FFFD and lone surrogates (TextEncoder writes both as EF BF BD): launch.ps1 refuses U+FFFD as invalid UTF-8.
const BROKEN=/[\uFFFD\p{Cs}]/u;
export const BROKEN_NOTE='깨진 문자(\uFFFD)';

export const hasControlCharacter=text=>CONTROL.test(text);
export const hasBrokenCharacter=text=>BROKEN.test(text);
export const codePointLength=text=>[...text].length;

/** null when valid; otherwise a Korean message about `label` (a noun ending in 이름). */
export function roleNameError(name,label='역할 이름'){
  if(typeof name!=='string'||!name.trim())return `${label}을 입력해주세요.`;
  if(LINE_BREAK.test(name))return `${label}은 한 줄로 입력해주세요.`;
  if(hasControlCharacter(name))return `${label}에는 제어 문자를 쓸 수 없습니다.`;
  if(hasBrokenCharacter(name))return `${label}에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`;
  if(codePointLength(name.trim())>ROLE_NAME_MAX)return `${label}은 ${ROLE_NAME_MAX}자 이하로 입력해주세요.`;
  return null;
}
/** null when valid; otherwise a Korean message about `label` (a noun ending in 문서). */
export function roleDocumentError(text,label='역할 문서'){
  if(typeof text!=='string'||!text.trim())return `${label}를 입력해주세요.`;
  if(text.length>TEXT_MAX)return `${label}는 100,000자 이하로 입력해주세요.`;
  if(hasBrokenCharacter(text))return `${label}에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`;
  return null;
}

/** Korean error strings for a template list; empty when every template is usable. */
export function validateTemplates(list){
  if(!Array.isArray(list))return ['템플릿 목록은 배열이어야 합니다.'];
  const errors=[],ids=new Set();
  list.forEach((template,index)=>{
    const label=`템플릿 ${index+1}${typeof template?.id==='string'&&template.id?`(${template.id})`:''}`;
    if(!template||typeof template!=='object'||Array.isArray(template)){errors.push(`${label}: 템플릿은 객체여야 합니다.`);return;}
    if(typeof template.id!=='string'||!TEMPLATE_ID_PATTERN.test(template.id))errors.push(`${label}: id는 영문 소문자로 시작하고 영문 소문자·숫자·-만 쓰는 64자 이하여야 합니다.`);
    else if(ids.has(template.id))errors.push(`${label}: id가 다른 템플릿과 겹칩니다.`);
    else ids.add(template.id);
    if(typeof template.name!=='string'||!template.name.trim()||template.name.length>100||LINE_BREAK.test(template.name)||hasControlCharacter(template.name))errors.push(`${label}: 이름은 제어 문자 없는 한 줄 1~100자여야 합니다.`);
    else if(hasBrokenCharacter(template.name))errors.push(`${label}: 이름에 ${BROKEN_NOTE}가 있습니다.`);
    if(template.description!==undefined&&(typeof template.description!=='string'||template.description.length>300))errors.push(`${label}: 설명은 300자 이하여야 합니다.`);
    else if(template.description!==undefined&&hasBrokenCharacter(template.description))errors.push(`${label}: 설명에 ${BROKEN_NOTE}가 있습니다.`);
    if(template.commonInstructions!==undefined&&(typeof template.commonInstructions!=='string'||template.commonInstructions.length>COMMON_MAX))errors.push(`${label}: 공통 지침은 5,000자 이하여야 합니다.`);
    else if(template.commonInstructions!==undefined&&hasBrokenCharacter(template.commonInstructions))errors.push(`${label}: 공통 지침에 ${BROKEN_NOTE}가 있습니다.`);
    const agents=template.agents;
    if(!Array.isArray(agents)||agents.length<1||agents.length>4){errors.push(`${label}: 담당은 1~4명이어야 합니다.`);return;}
    agents.forEach((agent,position)=>{
      const id='ABCD'[position];
      if(agent?.id!==id){errors.push(`${label}: ${position+1}번째 담당의 id는 ${id}여야 합니다.`);return;}
      const name=roleNameError(agent.roleName,`${id} 담당 역할 이름`),document=roleDocumentError(agent.roleDocument,`${id} 담당 역할 문서`);
      for(const message of [name,document])if(message)errors.push(`${label}: ${message}`);
    });
  });
  return errors;
}
