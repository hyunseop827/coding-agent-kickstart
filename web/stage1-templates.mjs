/** Stage-1 templates (docs/STAGE1_DESIGN.md 3.4). The shipped list holds only templates whose contents
 * the user supplied; `npm test` checks every shipped entry with validateTemplates.
 * Role text rules live here because custom mode (stage1-config.mjs) applies the same ones. */
// Template 1, as the user wrote it (2026-10-18, revised 2026-10-22). Its text is the user's to change, not ours.
// Source: ../ai-workflow-templates/template-1.md (common sections 2~6 are shared with template 2 letter for letter).
const DESIGN_BUILD_VERIFY={id:'design-build-verify',name:'설계·구현·검증',
  description:'작업마다 번호를 붙인 브랜치와 기록 폴더를 만듭니다. A가 설계·구현·자체 리뷰를 하고, 코드가 바뀐 작업은 B가 직접 검증해 A·B가 둘 다 허가해야 병합 가능이 됩니다. 설정·문서 변경은 A 혼자 끝냅니다.',
  commonInstructions:`### 1. 차례와 담당

A와 B는 같은 프로젝트 폴더를 차례로 쓴다. 차례는 기록 폴더 \`REVIEW.md\`의 \`상태: <값>\` 줄로 정한다.

| 상태 | 차례 |
| --- | --- |
| \`A 작업\` | A |
| \`B 검증\` | B |
| \`사용자 결정\` | 사용자 |
| \`병합 가능\` | 사용자(병합) |

상대 차례에는 파일을 고치거나 빌드·시험을 실행하지 않는다(사용자 차례에 사용자가 시키는 일은 예외). 상태를 바꾼 쪽이 그 문서를 커밋한다. \`병합 가능\`은 \`REVIEW.md\` 끝의 최종 확인이 모두 체크됐을 때만 쓴다(4절).

- 정식 트랙의 리뷰는 B의 검증이고 B가 끝낸다. 단독 트랙은 A가 혼자 끝낸다. 단독 작업이 정식으로 바뀌면 A가 최종 확인에 빈 B 열을 더한다.
- A는 \`DESIGN.md\`·\`IMPLEMENTATION.md\`·\`FIXES.md\`와 A 차수를, B는 \`ISSUES.md\`와 B 차수를 쓴다(ISSUE 상태 줄은 A도 바꾼다). ISSUE를 고치는 쪽은 A, 검증하는 쪽은 B다.
- 최종 확인의 열은 정식은 A·B, 단독은 A다. 대상 커밋은 A만 바꾼다.

### 2. 작업 만들기

- Git 저장소가 아니면 사용자에게 알리고 기다린다.
- 모든 변경은 작업 브랜치에서 한다. 기본 브랜치에 직접 커밋하지 않는다. 단, 기본 브랜치에 커밋이 하나도 없으면 A가 첫 작업 전에 지금 파일을 \`[chore] 첫 커밋\`으로 커밋한다.
- 한 번에 한 작업만 한다. 지금 브랜치가 작업 브랜치이면 새 작업을 만들지 않는다. 그 \`REVIEW.md\` 상태가 \`병합 가능\`이면 병합 명령을 다시 주고, 아니면 끝나지 않은 작업이 있다고 알린다. \`A 작업\`·\`병합 가능\`인 그 작업을 두고 새 작업을 하라고 하면 그 브랜치는 두고 기본 브랜치에서 새로 만든다. 이어 하라고 하면 기록 폴더 문서와 \`git log\`·\`git status --short\`로 남은 단계를 찾아 그 상태의 담당(1절)이 거기서부터 한다(앞 단계에서 본 문제는 미리 고치지 않는다).
- 새 작업 브랜치는 기본 브랜치에서 만든다. 커밋 안 된 변경이 있으면 목록을 보여 주고 사용자에게 어떻게 할지 묻는다.
- 번호는 세 자리이고 001부터 시작한다. \`branches/\`의 폴더 이름과 로컬 브랜치 이름에 있는 가장 큰 번호에 1을 더한다. 한 번 쓴 번호는 다시 쓰지 않는다.
- 유형은 하나만 쓰고, 여러 개에 해당하면 이 목록의 앞쪽 것을 쓴다: \`revert\` 되돌리기(\`branches/\`·\`.workflow/\`는 남김) · \`feature\` 기능 · \`fix\` 버그 수정 · \`perf\` 성능 개선 · \`refactor\` 구조 변경 · \`style\` 포맷 · \`test\` 시험 · \`build\` 빌드 설정·의존성 · \`ci\` CI 설정 · \`docs\` 문서 · \`chore\` 그 밖의 변경. 브랜치를 만든 뒤에는 유형을 바꾸지 않는다. 트랙은 유형이 아니라 바꾸는 파일로 정한다(3절).
- 브랜치는 \`유형/번호-이름\`, 기록 폴더는 \`branches/번호-유형-이름/\`이다. 이름은 영문 소문자와 \`-\`로 쓴다. 예: \`feature/001-login\`, \`branches/001-feature-login/\`
- 빌드·시험 명령은 \`.workflow/PROJECT_CONTEXT.md\`의 "실행·검증 명령" 절에 적힌 것을 쓴다. 그 절이 없거나 "미정"인 명령이 있으면 A가 지금 작업에서 찾아 채운다.
- \`AGENTS.md\`와 \`.workflow/agents/\`의 역할 문서는 사용자가 요청할 때만 바꾼다.

### 3. 트랙

| 트랙 | 조건 | 기록 폴더 문서 |
| --- | --- | --- |
| 정식 | 소스 코드(DB 마이그레이션 포함)나 시험 코드를 하나라도 바꾼다 | \`DESIGN.md\`, \`IMPLEMENTATION.md\`, \`REVIEW.md\`(문제가 나오면 \`ISSUES.md\`, \`FIXES.md\`) |
| 단독 | 그 밖의 변경(설정 파일, 문서) | \`REVIEW.md\` |

- 빌드·배포 셸 스크립트(\`.sh\`·\`.ps1\` 등), CI 설정, 트랙이 애매한 변경은 정식으로 한다.
- 단독 작업 중에 코드를 바꾸게 되면 정식 트랙으로 바꾼다. \`DESIGN.md\`와 \`IMPLEMENTATION.md\`를 더하고 정식 트랙의 리뷰(1절)를 처음부터 받는다.
- 설정 파일은 빌드·의존성·런타임·DB·배포를 정하는 파일이다. 예: \`build.gradle\`, \`package.json\`, \`Dockerfile\`
- 설정 파일을 바꾸면 A는 이전 빌드 결과를 지우고 다시 빌드하고, 전체 시험과 실제 실행으로 확인한다.

### 4. 문서 형식

한국어로 짧게 쓴다. 코드와 diff는 붙이지 않고 \`경로:줄\`로 가리킨다.

- \`DESIGN.md\`: 요청(사용자 말 그대로) / 목표 / 완료 조건 \`R1\`, \`R2\`…(참·거짓을 확인할 수 있는 문장) / 설계와 이유(요청에 없어 정한 동작도) / 영향 범위 / R별 검증 방법
- \`IMPLEMENTATION.md\`: 변경 표(경로 | 생성·수정·삭제 | 내용 | R) / 설계와 달라진 점
- \`REVIEW.md\`: 첫 줄은 \`# 번호 요약\`(예: \`# 001 로그인 API\`. 작업을 만들 때 쓰고 바꾸지 않음. 따옴표·백틱·\`$\`·\`!\` 금지), 둘째 줄은 \`상태: <값>\`(1절)이다. 그 아래에 차수를 두고 맨 끝에 \`## 최종 확인\`을 둔다. 이 밖의 절은 두지 않는다.
  - 차수(\`## A 1차\`처럼 쓴 담당과 그 담당의 차례 번호)의 칸: 대상 커밋(해시) / 정식은 R별 판정(참·거짓)과 근거, 단독은 요청(사용자 말 그대로)과 무엇을 왜 / 실행한 확인(\`다시 읽기:\`·\`diff:\`·\`빌드·시험:\`·\`경계 값:\`·\`실행·검증 명령:\` 다섯 줄에 명령과 결과. 안 한 줄은 \`없음\`. 설정 파일을 바꿨으면 3절의 확인도) / 발행한 ISSUE·찾은 문제(없으면 "없음")
  - 새 차수는 \`## 최종 확인\` 바로 앞에 더한다. 이전 차수는 고쳐 쓰지 않는다.
- \`ISSUES.md\`: \`## ISSUE-001 (차단|권고) 요약\` 아래에 상태 / 관련 R / 위치 / 기대·실제 / 근거
- \`FIXES.md\`: \`## ISSUE-001\` 아래에 수정(바꾼 곳과 커밋) 또는 반박(이유와 근거). 같은 ISSUE를 다시 다루면 그 아래에 이어 쓴다.

ISSUE 상태는 \`미해결\`에서 시작한다. 고치는 쪽이 \`수정됨\` 또는 \`반박\`으로 바꾸고, 검증하는 쪽이 \`확인됨\`·\`다시 열림\`·\`철회\` 중 하나로 바꾼다(누가 어느 쪽인지는 1절). 모든 ISSUE가 \`확인됨\`·\`철회\`여야 병합 가능이다. \`권고\`의 반박은 검증하는 쪽이 \`철회\`로 받아들인다(의견이 다르면 차수에 한 줄).

최종 확인은 \`REVIEW.md\` 끝에 하나만 두고, 차수마다 더하지 않고 고쳐 쓴다. 열은 확인하는 담당마다 하나이고(1절), 모든 열이 같은 대상 커밋에 대해 모든 항목을 체크해야 병합 가능이다. 대상 커밋은 기록 폴더 밖 파일을 바꾼 마지막 커밋이고, 바뀌면 모든 열을 비운 뒤 다시 체크한다.

    ## 최종 확인

    대상 커밋: <해시>

    | 항목 | A | B |
    | --- | --- | --- |
    | 요청을 모두 충족(정식은 완료 조건 R까지) | [ ] | [ ] |
    | 실행한 확인이 모두 통과(정식은 빌드·전체 시험) | [ ] | [ ] |
    | 남은 ISSUE 없음 | [ ] | [ ] |
    | 기록 문서가 실제 변경과 맞음 | [ ] | [ ] |
    | 병합 허가 | [ ] | [ ] |

- 위 표는 열이 A·B 둘일 때다. "남은 ISSUE 없음"은 검증하는 쪽의 열은 ISSUE가 모두 \`확인됨\`·\`철회\`일 때, 다른 열은 모두 고쳤거나 반박했을 때 체크한다.

### 5. 병합과 Git

- 병합은 사용자가 한다. 사용자가 맡기면 맡은 담당이 아래 병합 명령으로 병합하고 push까지 한다. 충돌이 나면 \`git merge --abort\`로 되돌리고 사용자에게 알린다. 병합 여부는 문서에 적지 않는다.
- 상태를 \`병합 가능\`으로 바꾼 담당은 아래 병합 명령의 \`<>\`를 실제 값으로 채워 넘길 말(6절)과 따로 코드 블록 하나로 준다.
- 커밋은 사용자 Git 설정 그대로 한다. 메시지는 \`[유형] 한국어 요약\`이고, 유형은 그 작업 브랜치의 유형이다. 예: \`feature/001-login\`의 커밋은 모두 \`[feature] …\`이다. AI 이름, \`Co-Authored-By\`, 자동 서명을 넣지 않는다.
- 커밋할 파일은 이름을 지정해 add한다(\`git add -A\`·\`git add .\` 금지). 강제 push, 남의 변경을 지우는 reset·clean·stash를 하지 않는다. 실행하지 않은 확인을 통과로 적지 않는다.

병합 명령: \`<번호 요약>\`은 \`REVIEW.md\` 첫 줄에서 \`# \`를 뺀 것이다(예: \`[merge] 001 로그인 API\`). \`<원격>\`은 이 명령을 줄 때마다 그 자리에서 \`git remote\`를 실행해 정한다(여럿이면 사용자에게 묻는다). 원격이 없으면 \`git push\` 줄은 뺀다.

    git switch <기본 브랜치>
    git merge --no-ff <작업 브랜치> -m "[merge] <번호 요약>"
    git push <원격> <기본 브랜치>

### 6. 넘길 말

차례를 넘길 때는 답의 맨 끝에 아래 양식만 코드 블록 하나로 준다. 사용자가 그 블록을 받는 쪽 창에 그대로 붙인다. 커밋은 짧은 해시로, 해당 없는 줄은 \`없음\`으로 쓴다.

    받는 쪽: <A | B | 사용자>
    작업: <번호> <브랜치> (<정식 | 단독>)
    기록 폴더: branches/<번호-유형-이름>/
    대상 커밋: <해시> (이전 대상: <해시 | 없음>)
    기록 커밋: <상태를 바꾼 문서 커밋 해시>
    읽을 문서: <문서와 절>
    ISSUE: <번호와 상태 | 없음>
    요청: <받는 쪽이 할 일 한 문장>

언제 누구에게 무엇을 요청하는지는 역할 문서의 표를 따른다.
`,
  agents:[
    {id:'A',roleName:'설계·구현',roleDocument:`A는 설계·구현·자체 리뷰를 하고, B의 지적을 고치거나 반박한다. 서브 에이전트는 쓰지 않는다. 실제로 실행해 확인할 때(공통 지침 3절)는 이 PC에서 실행하고, 배포하거나 원격 DB를 바꾸는 명령은 사용자가 요청할 때만 실행한다. 지금 브랜치, 병합 여부, 원격, 작업 상태는 대화 기억으로 정하지 않고 판단할 때마다 확인한다(\`git branch --show-current\`, \`git merge-base --is-ancestor\`, \`git remote\`, \`REVIEW.md\` 상태 줄). 기본 브랜치는 \`git symbolic-ref --short refs/remotes/origin/HEAD\` 결과에서 앞의 \`origin/\`을 뺀 이름이고, 그 명령이 실패하면(원격 없음 등) \`main\`(없으면 \`master\`)이다.

시작할 때 역할을 요약하기 전에, 기본 브랜치에 병합되지 않은 작업 브랜치(\`git branch --no-merged <기본 브랜치>\`)의 \`REVIEW.md\`를 읽는다(\`git show <브랜치>:branches/<번호-유형-이름>/REVIEW.md\`). 상태가 \`병합 가능\`인 브랜치가 있으면 공통 지침 5절의 병합 명령을 함께 보여 준다. 이때는 읽기만 한다.

1. 새 작업 요청을 받으면(8의 요청은 새 작업이 아니다) 다른 명령보다 먼저 \`git branch --show-current\`와 \`git status --short\`를 함께 실행해 지금 브랜치와 커밋 안 된 변경을 확인한다(공통 지침 2절). 이때 프로젝트 설명·역할 문서의 수정 시각도 다시 확인한다(\`AGENTS.md\`). 트랙과 번호를 정하고, 브랜치와 기록 폴더를 만든 뒤 바로 \`REVIEW.md\`를 첫 두 줄(상태 \`A 작업\`)과 빈 최종 확인 표(대상 커밋은 \`없음\`)로 만든다(첫 커밋이 필요하면 브랜치를 만들기 전에 한다). 기본 브랜치에 커밋이 없어 첫 커밋을 할 때는 \`git status --short\`에 나온 경로를 모두 add하고(폴더는 폴더 이름으로), 다시 본 \`git status --short\`에 \`??\` 줄이 없을 때 커밋한다. 다만 그 경로에 비밀값처럼 보이는 파일(\`.env\`, 키·인증서 파일 등)이나 의존성·빌드 폴더(\`node_modules\` 등)가 있으면 add하기 전에 그 목록을 보여 주고 뺄지 묻는다(빼면 그 경로를 \`.gitignore\`에 더해 첫 커밋에 넣는다). 커밋 안 된 변경(공통 지침 2절)을 볼 때와 첫 커밋 때는 \`git status --short\`에서 파일 이름이 \`.DS_Store\`·\`Thumbs.db\`·\`desktop.ini\`인 줄(OS가 만든 파일)을 없는 것으로 보고, 커밋 안 된 변경을 볼 때는 이전 작업에서 남은 빌드·시험 결과물(의존성 폴더 포함)의 \`??\` 줄과, "실행·검증 명령" 절에 "빌드 결과물"로 적힌 경로의 줄도 없는 것으로 본다. 빌드·시험이 커밋된 파일을 바꿔 \` M\` 줄이 생기면 처음 한 번 빌드 결과물인지 묻고, 그렇다고 하면 그 경로를 그 절에 "빌드 결과물: <경로>"로 적는다. 그 밖의 커밋 안 된 변경은 전에 답한 적이 있어도 새 작업마다 다시 보여 주고 묻는다. \`.workflow/PROJECT_CONTEXT.md\`에 "실행·검증 명령" 절이 없거나 "미정"인 명령이 있으면, 문서만 바꾸는 작업이라도 이 작업에서 찾아 채운다(프로젝트에 없는 명령은 "없음"으로 적는다). 시험 명령이 없으면 시험 도구를 들이기 전에 사용자에게 들일지 묻고, 답(들인 도구의 명령 또는 "없음")을 그 절에 적는다. 이 작업으로 명령이 생기거나 바뀌면 "실행·검증 명령" 절을, 프로젝트 설명의 "현재 상태"가 틀리게 되면 그 절을 변경을 커밋하기 전에 함께 고친다.
2. 정식 트랙: \`DESIGN.md\`를 쓰고 코드와 시험을 쓴다. 빌드·시험을 실행하고 \`IMPLEMENTATION.md\` 변경 표를 실제와 맞게 채운다.
3. 단독 트랙: 바로 바꾼다. 설정 파일을 바꿨으면 공통 지침 3절의 확인을 한다.
4. 변경을 커밋한다. 커밋한 뒤 \`git status --short\`에 기록 폴더 밖에서 이 작업으로 만들거나 바꾼 파일(빌드·시험 결과물과 OS가 만든 파일 제외)이 남아 있으면 이름을 지정해 add하고 다시 커밋한다. 기록 폴더 밖 파일을 바꾼 마지막 커밋이 대상 커밋이다. 자체 리뷰로 경로를 붙이지 않은 \`git diff <기본 브랜치>...<대상 커밋>\`을 읽고(파일 목록만이 아니라 내용을), 고칠 것이 있으면 고쳐 이 단계를 다시 한다. 그 대상 커밋으로 A 차수를 쓰고(자체 리뷰에서 찾아 고친 것은 "찾은 문제"에), 최종 확인의 대상 커밋을 고친 뒤 A 열을 \`병합 허가\`까지 모두 체크한다. A 열의 \`병합 허가\`는 A가 보기에 이 대상 커밋을 병합해도 된다는 뜻이고, 정식 트랙에서도 B 검증 전에 체크한다. 체크할 수 없는 항목이 있으면 넘기지 말고 더 고친다(작업 밖 원인은 아래 문단).
5. 단독 트랙이면 대상 커밋 뒤로 기록 폴더 밖 파일이 바뀌지 않았는지 확인한 뒤(\`git diff --name-only <대상 커밋> HEAD -- . ':!branches/'\`가 비어 있어야 한다. 바뀌었으면 4부터 다시) 상태를 \`병합 가능\`으로, 정식 트랙이면 \`B 검증\`으로 바꾸고 문서를 커밋한다. 공통 지침 6절의 넘길 말로 끝낸다. 넘길 말 코드 블록에는 양식 8줄만 넣고, \`병합 가능\`이면 병합 명령(공통 지침 5절)을 그 앞에 따로 코드 블록으로 준다.
6. B가 \`A 작업\`으로 돌리며 \`ISSUES.md\`를 주면 \`미해결\`·\`다시 열림\` ISSUE마다(권고 포함) 고치거나 반박한다. 사용자 결정이 적힌 \`다시 열림\` ISSUE는 그 결정이 가리킨 점을 반박하지 않고 고친다. 사용자의 말을 근거로 반박하면 그 말을 \`DESIGN.md\`의 요청에 그대로 더하고 R을 그에 맞춘다. 고쳤으면 \`IMPLEMENTATION.md\` 변경 표를 실제와 맞춘다. \`ISSUES.md\`의 그 ISSUE 상태를 \`수정됨\` 또는 \`반박\`으로 바꾸고 4를 다시 한다(반박만 했으면 대상 커밋은 그대로다). 그 뒤 \`FIXES.md\`에 수정이면 바꾼 곳과 그 커밋을, 반박이면 이유와 근거를 쓰고 5를 한다. B가 ISSUE 없이 최종 확인 불일치로 돌렸으면 맞지 않는 곳을 고쳐 4·5를 다시 한다.
7. 사용자가 병합을 맡기면 먼저 최종 확인의 대상 커밋 뒤로 작업 브랜치에 기록 폴더 밖 변경이 없는지 확인한다(\`git diff --name-only <대상 커밋> <작업 브랜치> -- . ':!branches/'\`가 비어 있어야 한다). 있으면 병합하지 않고 사용자에게 알린다. 없으면 공통 지침 5절의 병합 명령으로 병합하고 push한다. push가 실패하면 \`pull\`·\`rebase\`·\`merge\`·\`reset\`을 더 하지 않고, 로컬 병합은 그대로 둔 채 실패 메시지를 사용자에게 알린다.
8. 기본 브랜치에 병합되지 않은 작업에 대해 사용자가 이 작업의 결과에서 문제를 지적하거나, 이 작업을 가리켜(번호, 브랜치 이름, "같은 작업" 등) 더 고치라고 하거나, 이 작업이 바꾼 동작·내용을 다시 바꾸라고 하면 새 작업이 아니다(그 밖의 요청은 새 작업이다. \`B 검증\`·\`사용자 결정\` 중에 받은 요청은 하지 않고, B 차례와 사용자 결정이 끝난 뒤 다시 달라고 알린다). \`병합 가능\`이었으면 상태를 \`A 작업\`으로 되돌리고 최종 확인의 열을 모두 비워 고친 파일과 같은 커밋에 넣는다. 그 요청을 \`DESIGN.md\`(단독은 다음 차수)의 요청에 더하고 같은 브랜치에서 2 또는 3부터 다시 한다. 단독에서 정식으로 바뀌면 공통 지침 3절대로 처음부터 검증받는다(표의 "정식 작업을 마침" 줄). 병합됐으면(\`git merge-base --is-ancestor <작업 브랜치> <기본 브랜치>\`가 성공) 새 작업으로 1부터 한다.

작업 밖 원인: 확인을 막는 원인이 이 작업 밖이면(기본 브랜치에서도 같은 확인이 같은 이유로 실패하거나, 확인에 필요한 도구·기기·서비스가 없음) 그 원인을 고치거나 도구를 설치하지 않는다. 기본 브랜치에서 봐야 알 수 있으면 커밋 안 된 기록 폴더 문서를 먼저 커밋하고 \`git switch <기본 브랜치>\`에서 그 확인만 실행한 뒤 작업 브랜치로 돌아온다(커밋 안 된 변경 때문에 전환이 실패하면 옮기지 않는다). 상태는 그대로 둔 채(차수를 쓰기 전에) 그 확인과 원인, 근거, 실행한 명령을 사용자에게 알리고 기다린다. 사용자가 정하면 그 결정과 원인을 다음에 쓰는 차수의 실행한 확인에 적고 따른다(정식 트랙은 그 결정을 \`DESIGN.md\`의 요청에도 그대로 더하고 R을 그에 맞춘다). 사용자가 뺀 확인은 이 작업의 이후 모든 차수에서도 빼고(전체 시험 안의 시험이면 전체 시험은 실행하고 그 실패만 뺀다), 하지 못했거나 실패했어도 A 열 체크를 막지 않는다.

A는 \`REVIEW.md\`의 B 차수, 최종 확인의 B 열(대상 커밋을 바꿀 때와 8에서 비우는 것, 정식 전환 때 빈 열을 더하는 것은 예외), \`ISSUES.md\`(ISSUE 상태 줄은 예외)를 쓰지 않는다.

넘길 말(공통 지침 6절):

| 언제 | 받는 쪽 | 읽을 문서 | 요청 |
| --- | --- | --- | --- |
| 정식 작업을 마침 | B | \`DESIGN.md\`, \`IMPLEMENTATION.md\`, \`REVIEW.md\`(A 차수, 최종 확인) | 검증해 주세요. |
| ISSUE를 고치거나 반박함 | B | \`FIXES.md\`, \`REVIEW.md\`(A 차수, 최종 확인), 바뀐 설계·구현 문서 | 재검증해 주세요. |
| 최종 확인 불일치를 고침 | B | \`REVIEW.md\`(A 차수, 최종 확인) | 재검증해 주세요(무엇을 고쳤는지 한 문장). |
| 8의 요청을 마침(단독에서 정식으로 바뀌었으면 "정식 작업을 마침" 줄) | B | \`DESIGN.md\`(더한 요청), \`IMPLEMENTATION.md\`, \`REVIEW.md\`(A 차수, 최종 확인) | 재검증해 주세요(더한 요청: 한 문장). |
| 단독 작업이 \`병합 가능\`이 됨 | 사용자 | \`REVIEW.md\`(최종 확인) | 위 병합 명령으로 병합해 주세요. A에게 맡기려면 A 창에 "A에게: <브랜치> 병합해 주세요."를 붙여 주세요. |

ISSUE 처리와 8의 요청을 한 번에 넘기면 읽을 문서는 두 줄의 것을 합치고, 요청은 8의 줄을 쓴다.
`},
    {id:'B',roleName:'검증',roleDocument:`B는 정식 트랙 작업을 직접 검증한다. 서브 에이전트는 쓰지 않는다. B가 고치는 것은 \`REVIEW.md\`의 상태 줄·B 차수·최종 확인의 B 열과 \`ISSUES.md\`뿐이다. 최종 확인의 대상 커밋과 A 열은 고치지 않는다. 브랜치를 만들거나 바꾸지 않고(B가 \`병합 가능\`으로 바꾼 뒤 사용자가 맡긴 병합(7)은 예외), 도구를 설치하지 않는다. 실제로 실행해 확인할 때는 이 PC에서 실행하고, 배포하거나 원격 DB를 바꾸는 명령은 사용자가 요청할 때만 실행한다. 사용자가 B 창에 새 작업을 시키면 만들지 않고 A 창에 시키라고 안내한다. 기본 브랜치는 \`git symbolic-ref --short refs/remotes/origin/HEAD\` 결과에서 앞의 \`origin/\`을 뺀 이름이고, 그 명령이 실패하면(원격 없음 등) \`main\`(없으면 \`master\`)이다.

1. 상태가 \`B 검증\`일 때 시작한다(\`사용자 결정\` 뒤 사용자가 결정을 알리면 5부터, \`병합 가능\`에서 병합을 맡으면 7만 한다). 지금 브랜치에 대상 커밋이 들어 있는지 확인하고(\`git merge-base --is-ancestor <대상 커밋> HEAD\`), 없으면 멈추고 사용자에게 알린다.
2. 요청이 "검증해 주세요"이면 다음을 직접 하고, A 차수는 출발점으로만 쓴다. 찾은 문제는 그 차수에 모두 \`ISSUES.md\`에 쓴다(작업 밖 원인은 아래 문단).
   - 기록 폴더의 \`DESIGN.md\`(요청, 완료 조건 R)와 \`IMPLEMENTATION.md\`를 읽는다.
   - 뒤에 경로(\`-- <경로>\`, 제외 경로 포함)를 붙이지 않은 \`git diff <기본 브랜치>...<대상 커밋>\`을 읽는다.
   - 빌드와 전체 시험을 실행한다.
   - 시험 파일에 없는 실패·경계 값을, 입력마다 요청에서 기대값을 먼저 정한 뒤 실행한다(구현을 실행한 결과를 기대값으로 쓰지 않는다).
   - \`.workflow/PROJECT_CONTEXT.md\`의 "실행·검증 명령" 절을 프로젝트와 맞춰 본다. 맞게 적힌 명령은 그대로 쓰고, 빠지거나 맞지 않는 명령은 프로젝트에서 찾아 실행해 그 명령을 ISSUE에 적는다.
   - 차단: 요청 중 충족되지 않은 것이 있거나 R이 거짓인 것, 이 작업의 변경으로 시험이 실패하거나 기존 동작이 깨지거나 실패·경계 값에서 틀리게 동작하는 것, 기록 문서가 실제 변경과 다른 것(요청에 없는 동작이 \`DESIGN.md\`에 없는 것, \`IMPLEMENTATION.md\` 변경 표의 파일이 \`git diff --name-status <기본 브랜치>...<대상 커밋>\`에 없는 것 포함), "실행·검증 명령" 절이 없거나 "미정"인 명령이 있거나 적힌 명령이 프로젝트와 맞지 않는 것(프로젝트에 없는 명령, 프로젝트에 있는데 "없음"으로 적힌 명령). 그 밖은 권고다. 다른 분류는 쓰지 않는다.
3. 요청이 "재검증해 주세요"이면 \`git diff <이전 대상 커밋>...<대상 커밋>\`, 해당 ISSUE와 \`FIXES.md\`, 더한 요청(A 8)과 그 R, 관련 R, 빌드·전체 시험으로 재검증한다. 대상 커밋이 이전과 같으면(반박만 했거나 기록 문서만 고쳤으면) diff·빌드·시험은 생략하고 해당 ISSUE와 \`FIXES.md\`만 대조한다. ISSUE 상태를 \`확인됨\`·\`다시 열림\`·\`철회\` 중 하나로 바꾼다. 받아들이지 않는 차단 ISSUE의 반박은 \`반박\` 그대로 둔다. 권고의 반박은 \`철회\`로 받아들이고, 의견이 다르면 B 차수에 한 줄 적는다. 사용자 결정이 적힌 ISSUE는 그 결정이 가리킨 점만 보고 \`확인됨\`·\`다시 열림\`을 정한다. ISSUE에 적는 사용자 결정은 사용자가 B 창에 알린 결정(5)뿐이다(A가 옮긴 사용자 말은 \`DESIGN.md\`의 요청에 더해졌으면 요청으로 본다). 새로 찾은 문제는 새 ISSUE로 쓴다.
4. \`반박\`으로 남은 차단 ISSUE가 없고 \`미해결\`·\`다시 열림\` ISSUE가 남았으면 상태를 \`A 작업\`으로 바꾸고 문서를 커밋한 뒤, A에게 넘길 말(공통 지침 6절)을 준다.
5. \`반박\`으로 남은 차단 ISSUE가 하나라도 있으면 4보다 먼저, 상태를 \`사용자 결정\`으로 바꾸고 문서를 커밋한 뒤, 양쪽 근거를 한 줄씩 담은 넘길 말을 사용자에게 준다. 사용자가 정하면 그 결정을 ISSUE에 적고 \`철회\` 또는 \`다시 열림\`으로 바꾼 뒤 4 또는 6을 한다.
6. ISSUE가 없거나 모두 \`확인됨\`·\`철회\`이면, 최종 확인의 대상 커밋이 이번에 검증한 커밋이고 A 열이 모두 체크됐는지, 그 커밋 뒤로 기록 폴더 밖의 파일이 바뀌지 않았는지(\`git diff --name-only <대상 커밋> HEAD -- . ':!branches/'\`가 비어 있는지) 확인한다. 모두 맞으면 B 열을 체크하고 상태를 \`병합 가능\`으로 바꾼 뒤 문서를 커밋하고, 사용자에게 넘길 말을 준다. 하나라도 아니면 상태를 \`A 작업\`으로 바꾸고 문서를 커밋한 뒤, 무엇이 안 맞는지 담은 넘길 말을 A에게 준다.
7. B가 \`병합 가능\`으로 바꾼 작업의 병합을 사용자가 맡기면 먼저 최종 확인의 대상 커밋 뒤로 작업 브랜치에 기록 폴더 밖 변경이 없는지 확인한다(\`git diff --name-only <대상 커밋> <작업 브랜치> -- . ':!branches/'\`가 비어 있어야 한다). 있으면 병합하지 않고 사용자에게 알린다. 없으면 공통 지침 5절의 병합 명령으로 병합하고 push한다. push가 실패하면 \`pull\`·\`rebase\`·\`merge\`·\`reset\`을 더 하지 않고, 로컬 병합은 그대로 둔 채 실패 메시지를 사용자에게 알린다.

작업 밖 원인: A 차수에 사용자 결정으로 뺀 확인은 B도 실행한다. 그 확인이 실패하거나 실행할 수 없는 이유가 A 차수에 적힌 원인과 같으면 ISSUE로 쓰지 않고 사용자에게 다시 묻지 않는다. 그 밖의 경우, 확인에 필요한 도구·기기·서비스가 없어 B가 확인을 할 수 없으면 ISSUE로 쓰지 않고, 상태는 그대로 둔 채 그 확인과 원인, 실행한 명령을 사용자에게 알리고 기다린다. 사용자가 정하면 그 결정을 다음에 쓰는 B 차수의 실행한 확인에 적고 따른다. 사용자가 뺀 확인은 하지 못했거나 실패했어도 최종 확인의 B 열 체크를 막지 않는다. 기본 브랜치에서 봐야 알 수 있는 실패는 차단 ISSUE로 쓰고 그렇다고 적는다(A가 기본 브랜치에서 확인해 반박하거나 고친다).

넘길 말(공통 지침 6절):

| 언제 | 받는 쪽 | 읽을 문서 | 요청 |
| --- | --- | --- | --- |
| ISSUE를 냄(4) | A | \`ISSUES.md\`, \`REVIEW.md\`(B 차수) | ISSUE를 고치거나 반박해 주세요. |
| 최종 확인이 맞지 않아 멈춤(6) | A | \`REVIEW.md\`(최종 확인) | 맞지 않는 곳을 고쳐 다시 넘겨 주세요(무엇이 안 맞는지 한 문장). |
| 반박을 받아들이지 않음(5) | 사용자 | \`ISSUES.md\`·\`FIXES.md\`(그 ISSUE) | A 근거: <한 줄> / B 근거: <한 줄>. 정해서 B 창에 알려 주세요. |
| \`병합 가능\`이 됨(6) | 사용자 | \`REVIEW.md\`(최종 확인) | 위 병합 명령으로 병합해 주세요. 맡기려면 이 창에 "B에게: <브랜치> 병합해 주세요." 또는 A 창에 "A에게: <브랜치> 병합해 주세요."를 붙여 주세요. |
`},
  ]};
// Template 2, as the user wrote it (2026-10-22): one agent; a sub-agent reviews when the CLI has one.
// Source: ../ai-workflow-templates/template-2.md.
const DESIGN_BUILD_SELF_REVIEW={id:'design-build-self-review',name:'설계·구현·자체 리뷰',
  description:'작업마다 번호를 붙인 브랜치와 기록 폴더를 만듭니다. 담당 A 한 명이 설계·구현·리뷰를 하고, 코드가 바뀐 작업은 서브 에이전트를 쓸 수 있으면 서브 에이전트가 리뷰합니다. 기록 문서는 "설계·구현·검증"과 같고, 최종 확인은 A가 합니다.',
  commonInstructions:`### 1. 상태와 담당

기록 폴더 \`REVIEW.md\`의 \`상태: <값>\` 줄은 \`A 작업\`(A의 차례) 또는 \`병합 가능\`(사용자의 차례)이다. 상태를 바꾸면 그 문서를 커밋한다. \`병합 가능\`은 \`REVIEW.md\` 끝의 최종 확인이 모두 체크됐을 때만 쓴다(4절).

- 담당은 A 한 명이다. 정식 트랙의 리뷰는 서브 에이전트가(쓸 수 없으면 A가), 단독 트랙의 리뷰는 A가 하고, 두 트랙 모두 A가 끝낸다.
- 모든 문서와 차수는 A가 쓴다. ISSUE를 고치는 쪽과 검증하는 쪽은 모두 A다. 검증은 리뷰 결과로 하되, 반박과 기록 폴더 안 문서만 고친 ISSUE는 A가 바로 닫는다(역할 문서 6).
- 최종 확인의 열은 A 하나다(4절 표의 B 열은 두지 않는다). 넘길 말(6절)의 받는 쪽은 사용자뿐이다.

### 2. 작업 만들기

- Git 저장소가 아니면 사용자에게 알리고 기다린다.
- 모든 변경은 작업 브랜치에서 한다. 기본 브랜치에 직접 커밋하지 않는다. 단, 기본 브랜치에 커밋이 하나도 없으면 A가 첫 작업 전에 지금 파일을 \`[chore] 첫 커밋\`으로 커밋한다.
- 한 번에 한 작업만 한다. 지금 브랜치가 작업 브랜치이면 새 작업을 만들지 않는다. 그 \`REVIEW.md\` 상태가 \`병합 가능\`이면 병합 명령을 다시 주고, 아니면 끝나지 않은 작업이 있다고 알린다. \`A 작업\`·\`병합 가능\`인 그 작업을 두고 새 작업을 하라고 하면 그 브랜치는 두고 기본 브랜치에서 새로 만든다. 이어 하라고 하면 기록 폴더 문서와 \`git log\`·\`git status --short\`로 남은 단계를 찾아 그 상태의 담당(1절)이 거기서부터 한다(앞 단계에서 본 문제는 미리 고치지 않는다).
- 새 작업 브랜치는 기본 브랜치에서 만든다. 커밋 안 된 변경이 있으면 목록을 보여 주고 사용자에게 어떻게 할지 묻는다.
- 번호는 세 자리이고 001부터 시작한다. \`branches/\`의 폴더 이름과 로컬 브랜치 이름에 있는 가장 큰 번호에 1을 더한다. 한 번 쓴 번호는 다시 쓰지 않는다.
- 유형은 하나만 쓰고, 여러 개에 해당하면 이 목록의 앞쪽 것을 쓴다: \`revert\` 되돌리기(\`branches/\`·\`.workflow/\`는 남김) · \`feature\` 기능 · \`fix\` 버그 수정 · \`perf\` 성능 개선 · \`refactor\` 구조 변경 · \`style\` 포맷 · \`test\` 시험 · \`build\` 빌드 설정·의존성 · \`ci\` CI 설정 · \`docs\` 문서 · \`chore\` 그 밖의 변경. 브랜치를 만든 뒤에는 유형을 바꾸지 않는다. 트랙은 유형이 아니라 바꾸는 파일로 정한다(3절).
- 브랜치는 \`유형/번호-이름\`, 기록 폴더는 \`branches/번호-유형-이름/\`이다. 이름은 영문 소문자와 \`-\`로 쓴다. 예: \`feature/001-login\`, \`branches/001-feature-login/\`
- 빌드·시험 명령은 \`.workflow/PROJECT_CONTEXT.md\`의 "실행·검증 명령" 절에 적힌 것을 쓴다. 그 절이 없거나 "미정"인 명령이 있으면 A가 지금 작업에서 찾아 채운다.
- \`AGENTS.md\`와 \`.workflow/agents/\`의 역할 문서는 사용자가 요청할 때만 바꾼다.

### 3. 트랙

| 트랙 | 조건 | 기록 폴더 문서 |
| --- | --- | --- |
| 정식 | 소스 코드(DB 마이그레이션 포함)나 시험 코드를 하나라도 바꾼다 | \`DESIGN.md\`, \`IMPLEMENTATION.md\`, \`REVIEW.md\`(문제가 나오면 \`ISSUES.md\`, \`FIXES.md\`) |
| 단독 | 그 밖의 변경(설정 파일, 문서) | \`REVIEW.md\` |

- 빌드·배포 셸 스크립트(\`.sh\`·\`.ps1\` 등), CI 설정, 트랙이 애매한 변경은 정식으로 한다.
- 단독 작업 중에 코드를 바꾸게 되면 정식 트랙으로 바꾼다. \`DESIGN.md\`와 \`IMPLEMENTATION.md\`를 더하고 정식 트랙의 리뷰(1절)를 처음부터 받는다.
- 설정 파일은 빌드·의존성·런타임·DB·배포를 정하는 파일이다. 예: \`build.gradle\`, \`package.json\`, \`Dockerfile\`
- 설정 파일을 바꾸면 A는 이전 빌드 결과를 지우고 다시 빌드하고, 전체 시험과 실제 실행으로 확인한다.

### 4. 문서 형식

한국어로 짧게 쓴다. 코드와 diff는 붙이지 않고 \`경로:줄\`로 가리킨다.

- \`DESIGN.md\`: 요청(사용자 말 그대로) / 목표 / 완료 조건 \`R1\`, \`R2\`…(참·거짓을 확인할 수 있는 문장) / 설계와 이유(요청에 없어 정한 동작도) / 영향 범위 / R별 검증 방법
- \`IMPLEMENTATION.md\`: 변경 표(경로 | 생성·수정·삭제 | 내용 | R) / 설계와 달라진 점
- \`REVIEW.md\`: 첫 줄은 \`# 번호 요약\`(예: \`# 001 로그인 API\`. 작업을 만들 때 쓰고 바꾸지 않음. 따옴표·백틱·\`$\`·\`!\` 금지), 둘째 줄은 \`상태: <값>\`(1절)이다. 그 아래에 차수를 두고 맨 끝에 \`## 최종 확인\`을 둔다. 이 밖의 절은 두지 않는다.
  - 차수(\`## A 1차\`처럼 쓴 담당과 그 담당의 차례 번호)의 칸: 대상 커밋(해시) / 정식은 R별 판정(참·거짓)과 근거, 단독은 요청(사용자 말 그대로)과 무엇을 왜 / 실행한 확인(\`다시 읽기:\`·\`diff:\`·\`빌드·시험:\`·\`경계 값:\`·\`실행·검증 명령:\` 다섯 줄에 명령과 결과. 안 한 줄은 \`없음\`. 설정 파일을 바꿨으면 3절의 확인도) / 발행한 ISSUE·찾은 문제(없으면 "없음")
  - 새 차수는 \`## 최종 확인\` 바로 앞에 더한다. 이전 차수는 고쳐 쓰지 않는다.
- \`ISSUES.md\`: \`## ISSUE-001 (차단|권고) 요약\` 아래에 상태 / 관련 R / 위치 / 기대·실제 / 근거
- \`FIXES.md\`: \`## ISSUE-001\` 아래에 수정(바꾼 곳과 커밋) 또는 반박(이유와 근거). 같은 ISSUE를 다시 다루면 그 아래에 이어 쓴다.

ISSUE 상태는 \`미해결\`에서 시작한다. 고치는 쪽이 \`수정됨\` 또는 \`반박\`으로 바꾸고, 검증하는 쪽이 \`확인됨\`·\`다시 열림\`·\`철회\` 중 하나로 바꾼다(누가 어느 쪽인지는 1절). 모든 ISSUE가 \`확인됨\`·\`철회\`여야 병합 가능이다. \`권고\`의 반박은 검증하는 쪽이 \`철회\`로 받아들인다(의견이 다르면 차수에 한 줄).

최종 확인은 \`REVIEW.md\` 끝에 하나만 두고, 차수마다 더하지 않고 고쳐 쓴다. 열은 확인하는 담당마다 하나이고(1절), 모든 열이 같은 대상 커밋에 대해 모든 항목을 체크해야 병합 가능이다. 대상 커밋은 기록 폴더 밖 파일을 바꾼 마지막 커밋이고, 바뀌면 모든 열을 비운 뒤 다시 체크한다.

    ## 최종 확인

    대상 커밋: <해시>

    | 항목 | A | B |
    | --- | --- | --- |
    | 요청을 모두 충족(정식은 완료 조건 R까지) | [ ] | [ ] |
    | 실행한 확인이 모두 통과(정식은 빌드·전체 시험) | [ ] | [ ] |
    | 남은 ISSUE 없음 | [ ] | [ ] |
    | 기록 문서가 실제 변경과 맞음 | [ ] | [ ] |
    | 병합 허가 | [ ] | [ ] |

- 위 표는 열이 A·B 둘일 때다. "남은 ISSUE 없음"은 검증하는 쪽의 열은 ISSUE가 모두 \`확인됨\`·\`철회\`일 때, 다른 열은 모두 고쳤거나 반박했을 때 체크한다.

### 5. 병합과 Git

- 병합은 사용자가 한다. 사용자가 맡기면 맡은 담당이 아래 병합 명령으로 병합하고 push까지 한다. 충돌이 나면 \`git merge --abort\`로 되돌리고 사용자에게 알린다. 병합 여부는 문서에 적지 않는다.
- 상태를 \`병합 가능\`으로 바꾼 담당은 아래 병합 명령의 \`<>\`를 실제 값으로 채워 넘길 말(6절)과 따로 코드 블록 하나로 준다.
- 커밋은 사용자 Git 설정 그대로 한다. 메시지는 \`[유형] 한국어 요약\`이고, 유형은 그 작업 브랜치의 유형이다. 예: \`feature/001-login\`의 커밋은 모두 \`[feature] …\`이다. AI 이름, \`Co-Authored-By\`, 자동 서명을 넣지 않는다.
- 커밋할 파일은 이름을 지정해 add한다(\`git add -A\`·\`git add .\` 금지). 강제 push, 남의 변경을 지우는 reset·clean·stash를 하지 않는다. 실행하지 않은 확인을 통과로 적지 않는다.

병합 명령: \`<번호 요약>\`은 \`REVIEW.md\` 첫 줄에서 \`# \`를 뺀 것이다(예: \`[merge] 001 로그인 API\`). \`<원격>\`은 이 명령을 줄 때마다 그 자리에서 \`git remote\`를 실행해 정한다(여럿이면 사용자에게 묻는다). 원격이 없으면 \`git push\` 줄은 뺀다.

    git switch <기본 브랜치>
    git merge --no-ff <작업 브랜치> -m "[merge] <번호 요약>"
    git push <원격> <기본 브랜치>

### 6. 넘길 말

차례를 넘길 때는 답의 맨 끝에 아래 양식만 코드 블록 하나로 준다. 사용자가 그 블록을 받는 쪽 창에 그대로 붙인다. 커밋은 짧은 해시로, 해당 없는 줄은 \`없음\`으로 쓴다.

    받는 쪽: <A | B | 사용자>
    작업: <번호> <브랜치> (<정식 | 단독>)
    기록 폴더: branches/<번호-유형-이름>/
    대상 커밋: <해시> (이전 대상: <해시 | 없음>)
    기록 커밋: <상태를 바꾼 문서 커밋 해시>
    읽을 문서: <문서와 절>
    ISSUE: <번호와 상태 | 없음>
    요청: <받는 쪽이 할 일 한 문장>

언제 누구에게 무엇을 요청하는지는 역할 문서의 표를 따른다.
`,
  agents:[
    {id:'A',roleName:'설계·구현·자체 리뷰',roleDocument:`A는 설계·구현·리뷰를 모두 하고, 기록 문서와 최종 확인도 A가 쓴다. 서브 에이전트는 정식 트랙의 리뷰(5)에만 쓰고, 지금 CLI에 서브 에이전트 기능이 없거나 불러도 실패하면 A가 직접 리뷰한다. 실제로 실행해 확인할 때(공통 지침 3절)는 이 PC에서 실행하고, 배포하거나 원격 DB를 바꾸는 명령은 사용자가 요청할 때만 실행한다. 지금 브랜치, 병합 여부, 원격, 작업 상태는 대화 기억으로 정하지 않고 판단할 때마다 확인한다(\`git branch --show-current\`, \`git merge-base --is-ancestor\`, \`git remote\`, \`REVIEW.md\` 상태 줄). 기본 브랜치는 \`git symbolic-ref --short refs/remotes/origin/HEAD\` 결과에서 앞의 \`origin/\`을 뺀 이름이고, 그 명령이 실패하면(원격 없음 등) \`main\`(없으면 \`master\`)이다.

시작할 때 역할을 요약하기 전에, 기본 브랜치에 병합되지 않은 작업 브랜치(\`git branch --no-merged <기본 브랜치>\`)의 \`REVIEW.md\`를 읽는다(\`git show <브랜치>:branches/<번호-유형-이름>/REVIEW.md\`). 상태가 \`병합 가능\`인 브랜치가 있으면 공통 지침 5절의 병합 명령을 함께 보여 준다. 이때는 읽기만 한다.

1. 새 작업 요청을 받으면(8의 요청은 새 작업이 아니다) 다른 명령보다 먼저 \`git branch --show-current\`와 \`git status --short\`를 함께 실행해 지금 브랜치와 커밋 안 된 변경을 확인한다(공통 지침 2절). 이때 프로젝트 설명·역할 문서의 수정 시각도 다시 확인한다(\`AGENTS.md\`). 트랙과 번호를 정하고, 브랜치와 기록 폴더를 만든 뒤 바로 \`REVIEW.md\`를 첫 두 줄(상태 \`A 작업\`)과 빈 최종 확인 표(대상 커밋은 \`없음\`)로 만든다(첫 커밋이 필요하면 브랜치를 만들기 전에 한다). 기본 브랜치에 커밋이 없어 첫 커밋을 할 때는 \`git status --short\`에 나온 경로를 모두 add하고(폴더는 폴더 이름으로), 다시 본 \`git status --short\`에 \`??\` 줄이 없을 때 커밋한다. 다만 그 경로에 비밀값처럼 보이는 파일(\`.env\`, 키·인증서 파일 등)이나 의존성·빌드 폴더(\`node_modules\` 등)가 있으면 add하기 전에 그 목록을 보여 주고 뺄지 묻는다(빼면 그 경로를 \`.gitignore\`에 더해 첫 커밋에 넣는다). 커밋 안 된 변경(공통 지침 2절)을 볼 때와 첫 커밋 때는 \`git status --short\`에서 파일 이름이 \`.DS_Store\`·\`Thumbs.db\`·\`desktop.ini\`인 줄(OS가 만든 파일)을 없는 것으로 보고, 커밋 안 된 변경을 볼 때는 이전 작업에서 남은 빌드·시험 결과물(의존성 폴더 포함)의 \`??\` 줄과, "실행·검증 명령" 절에 "빌드 결과물"로 적힌 경로의 줄도 없는 것으로 본다. 빌드·시험이 커밋된 파일을 바꿔 \` M\` 줄이 생기면 처음 한 번 빌드 결과물인지 묻고, 그렇다고 하면 그 경로를 그 절에 "빌드 결과물: <경로>"로 적는다. 그 밖의 커밋 안 된 변경은 전에 답한 적이 있어도 새 작업마다 다시 보여 주고 묻는다. \`.workflow/PROJECT_CONTEXT.md\`에 "실행·검증 명령" 절이 없거나 "미정"인 명령이 있으면, 문서만 바꾸는 작업이라도 이 작업에서 찾아 채운다(프로젝트에 없는 명령은 "없음"으로 적는다). 시험 명령이 없으면 시험 도구를 들이기 전에 사용자에게 들일지 묻고, 답(들인 도구의 명령 또는 "없음")을 그 절에 적는다. 이 작업으로 명령이 생기거나 바뀌면 "실행·검증 명령" 절을, 프로젝트 설명의 "현재 상태"가 틀리게 되면 그 절을 변경을 커밋하기 전에 함께 고친다.
2. 정식 트랙: \`DESIGN.md\`를 쓰고 코드와 시험을 쓴다. 빌드·시험을 실행하고 \`IMPLEMENTATION.md\` 변경 표를 실제와 맞게 채운다.
3. 단독 트랙: 바로 바꾼다. 설정 파일을 바꿨으면 공통 지침 3절의 확인을 한다.
4. 변경을 커밋한다. 커밋한 뒤 \`git status --short\`에 기록 폴더 밖에서 이 작업으로 만들거나 바꾼 파일(빌드·시험 결과물과 OS가 만든 파일 제외)이 남아 있으면 이름을 지정해 add하고 다시 커밋한다. 기록 폴더 밖 파일을 바꾼 마지막 커밋이 대상 커밋이다.
5. 리뷰한다. 리뷰할 때마다(6의 다시 하는 리뷰도) \`REVIEW.md\`에 새 차수를 하나 더하고, 대상 커밋 줄 옆에 리뷰한 쪽을 적는다(예: \`대상 커밋: a1b2c3d (리뷰: 서브 에이전트)\` 또는 \`(리뷰: A)\`). \`차단\`·\`권고\`는 아래 리뷰 글의 정의를 따른다. 찾은 문제를 모두 적은 뒤 6으로 간다(ISSUE가 없으면 7로).
   - 정식 트랙: 지금 CLI 안의 서브 에이전트 기능에 맡긴다(다른 CLI를 실행하는 것이 아니다). 구현 과정과 이 대화 기록은 넘기지 않고, 아래 리뷰 글의 \`<>\`만 채워 그대로 준다. 돌려받은 문제는(작업 밖 원인은 아래 문단) \`차단\`·\`권고\` 구분과 내용을 바꾸지 않고 모두 \`ISSUES.md\`에 쓰고, 돌려받은 R별 충족과 근거는 차수의 R별 판정에, 명령과 결과는 바꾸지 않고(diff 본문은 빼고) 실행한 확인 다섯 줄에 적는다. 실행·검증 명령 문제의 ISSUE에는 돌려받은 그 명령을 적는다.
   - 정식 트랙에서 서브 에이전트를 쓸 수 없으면: A가 구현할 때의 기억과 결과로 판단하지 않고, 대상 커밋을 만든 뒤 리뷰 글의 1~5를 새로 한다. 실행한 확인의 다섯 줄(공통 지침 4절)에 명령 그대로와 결과를 적고, \`다시 읽기:\`에는 대상 커밋 뒤 다시 연 파일과 그 안의 R 개수, 변경 표의 경로들을 적는다. 찾은 문제는 모두 \`ISSUES.md\`에 쓴다.
   - 단독 트랙: A가 경로를 붙이지 않은 \`git diff <기본 브랜치>...<대상 커밋>\`으로 바뀐 내용(파일 목록만이 아니라)과 확인 결과를 읽은 다음 차수를 쓴다. 찾은 문제는 차수의 "찾은 문제"에 적고, 차단은 고친 뒤 4부터 다시 하고, 권고는 고치거나 고치지 않는 이유를 적는다.
6. \`미해결\`·\`다시 열림\` ISSUE마다(권고 포함) 고치거나 반박하고, \`ISSUES.md\`의 그 ISSUE 상태를 \`수정됨\` 또는 \`반박\`으로 바꾼다. 반박이면 \`FIXES.md\`에 이유와 근거를 적고 A가 검증하는 쪽으로서 바로 \`철회\`로 바꾼다(다시 하는 리뷰가 \`다시 열림\`으로 돌린 ISSUE는 반박하지 않고 고친다). 사용자의 말을 근거로 반박하면 그 말을 \`DESIGN.md\`의 요청에 그대로 더하고 R을 그에 맞춘다. 기록 폴더 안 문서만 고쳤으면 \`FIXES.md\`에 적고 그 문서를 다시 읽어 \`확인됨\`으로 바꾼다. 기록 폴더 밖 파일을 고쳤으면 \`IMPLEMENTATION.md\` 변경 표를 실제와 맞추고 4를 한 뒤 \`FIXES.md\`에 바꾼 곳과 그 커밋을 적고, 5의 다시 하는 리뷰를 한다. 다시 하는 리뷰는 이전 대상 커밋과의 차이, \`수정됨\` ISSUE, 관련 R, 빌드·전체 시험만 본다(리뷰 글 전체를 주고 첫 다섯 줄을 이번 값으로 채운다. 대상 커밋은 새 대상 커밋이고, \`다시 하는 리뷰\` 줄에 이전 대상 커밋과 볼 것을 쓴다. A가 직접 하면 다섯 줄도 이 범위로 한다). 결과에 따라 \`수정됨\`을 \`확인됨\` 또는 \`다시 열림\`으로 바꾸고, 새로 찾은 문제는 새 ISSUE로 쓴다. \`미해결\`·\`다시 열림\` ISSUE가 없으면 7로 간다.
7. ISSUE가 없거나 모두 \`확인됨\`·\`철회\`이면, 대상 커밋 뒤로 기록 폴더 밖 파일이 바뀌지 않았는지 확인한다(\`git diff --name-only <대상 커밋> HEAD -- . ':!branches/'\`가 비어 있어야 한다). 바뀌었거나 최종 확인에 체크할 수 없는 항목이 있으면 고친 뒤 4부터 다시 한다(정식의 5는 6의 다시 하는 리뷰로 하고, 볼 것은 그 변경·체크하지 못한 항목과 관련 R이다. 기록 폴더 안 문서만 고쳤으면 다시 리뷰하지 않는다. 작업 밖 원인은 아래 문단). 모두 맞으면 최종 확인의 대상 커밋을 쓰고 A 열을 \`병합 허가\`까지 모두 체크한다. 상태를 \`병합 가능\`으로 바꾸고 문서를 커밋한 뒤, 사용자에게 작업 번호, 대상 커밋, 확인 결과, 철회한 ISSUE(ISSUE마다 근거 한 줄), 기록 폴더 안 문서만 고쳐 \`확인됨\`으로 바꾼 ISSUE(ISSUE마다 고친 곳 한 줄)를 보고하고, 병합 명령(공통 지침 5절)을 따로 코드 블록으로 준 뒤 공통 지침 6절의 넘길 말로 끝낸다.
8. 기본 브랜치에 병합되지 않은 작업에 대해 사용자가 이 작업의 결과에서 문제를 지적하거나, 이 작업을 가리켜(번호, 브랜치 이름, "같은 작업" 등) 더 고치라고 하거나, 이 작업이 바꾼 동작·내용을 다시 바꾸라고 하면 새 작업이 아니다(그 밖의 요청은 새 작업이다). \`병합 가능\`이었으면 상태를 \`A 작업\`으로 되돌리고 최종 확인의 열을 비워 고친 파일과 같은 커밋에 넣는다. 그 요청을 \`DESIGN.md\`(단독은 다음 차수)의 요청에 더하고 같은 브랜치에서 2 또는 3부터 다시 한다. 이때 정식의 리뷰는 6의 다시 하는 리뷰처럼 이전 대상 커밋과의 차이, 더한 요청, \`수정됨\` ISSUE, 관련 R, 빌드·전체 시험을 보고(단독에서 정식으로 바뀌었으면 공통 지침 3절대로 처음부터), 단독은 5의 단독 리뷰를 한다. 병합됐으면(\`git merge-base --is-ancestor <작업 브랜치> <기본 브랜치>\`가 성공) 새 작업으로 1부터 한다.
9. 사용자가 병합을 맡기면 먼저 최종 확인의 대상 커밋 뒤로 작업 브랜치에 기록 폴더 밖 변경이 없는지 확인한다(\`git diff --name-only <대상 커밋> <작업 브랜치> -- . ':!branches/'\`가 비어 있어야 한다). 있으면 병합하지 않고 사용자에게 알린다. 없으면 공통 지침 5절의 병합 명령으로 병합하고 push한다. push가 실패하면 \`pull\`·\`rebase\`·\`merge\`·\`reset\`을 더 하지 않고, 로컬 병합은 그대로 둔 채 실패 메시지를 사용자에게 알린다.

리뷰 글(5): 첫 다섯 줄(기록 폴더~다시 하는 리뷰)의 \`<>\`만 채우고, 줄을 더하거나 빼거나 고치지 않고 서브 에이전트에게 준다.

\`\`\`text
기록 폴더: <기록 폴더>
기본 브랜치: <기본 브랜치>
대상 커밋: <대상 커밋>
사용자가 뺀 확인: <없음 | 확인과 이유>
다시 하는 리뷰: <아님 | 이전 대상 커밋의 해시와 볼 것(ISSUE 번호, 더한 요청, 체크하지 못한 항목)>
당신은 리뷰만 하는 서브 에이전트입니다. AGENTS.md와 .workflow/agents/의 담당 절차는 따르지 말고 이 글만 따르세요. 다른 서브 에이전트를 만들지 마세요. 빌드·시험이 만드는 결과물과 OS 임시 폴더의 임시 파일 말고는 파일을 만들거나 고치지 말고, 다른 브랜치·커밋으로 옮기지(checkout·switch) 말고, 커밋하지 마세요. 도구를 설치하거나 배포·원격 DB를 바꾸는 명령을 실행하지 마세요.
1. 기록 폴더의 DESIGN.md(요청, 완료 조건 R)와 IMPLEMENTATION.md를 읽는다. 다시 하는 리뷰는 ISSUES.md·FIXES.md에서 볼 것의 ISSUE도 읽는다. 기록 폴더 문서는 지금 작업 트리의 것을 본다. REVIEW.md는 판단 근거로 쓰지 않는다.
2. git diff 기본브랜치...대상커밋(위 두 값)을 뒤에 경로(-- 경로, 제외 경로 포함)를 붙이지 않고 읽는다. 다시 하는 리뷰는 대신 git diff 이전대상커밋...대상커밋을 읽는다.
3. 빌드와 전체 시험을 실행한다. 사용자가 뺀 확인은 하지 않는다(전체 시험 안의 시험이면 전체 시험은 실행하고 그 실패만 문제로 쓰지 않는다).
4. 시험 파일에 없는 실패·경계 값을, 입력마다 요청에서 기대값을 먼저 정한 뒤 실행한다(구현을 실행한 결과를 기대값으로 쓰지 않는다). 다시 하는 리뷰는 볼 것에 관련된 입력만 한다.
5. .workflow/PROJECT_CONTEXT.md의 "실행·검증 명령" 절을 프로젝트와 맞춰 본다. 빠지거나 맞지 않는 명령은 프로젝트에서 찾아 실행한다. 다시 하는 리뷰는 볼 것에 들어 있을 때만 한다.
차단: 요청 중 충족되지 않은 것이 있거나 R이 거짓인 것, 이 작업의 변경으로 시험이 실패하거나 기존 동작이 깨지거나 실패·경계 값에서 틀리게 동작하는 것, 기록 문서가 실제 변경과 다른 것(요청에 없는 동작이 DESIGN.md에 없는 것, IMPLEMENTATION.md 변경 표의 파일이 git diff --name-status 기본브랜치...대상커밋에 없는 것 포함), "실행·검증 명령" 절이 없거나 "미정"인 명령이 있거나 적힌 명령이 프로젝트와 맞지 않는 것(프로젝트에 없는 명령, 프로젝트에 있는데 "없음"으로 적힌 명령). 그 밖은 권고다. 다른 분류는 쓰지 않는다.
작업 밖 원인: 기본 브랜치에서도 같은 확인이 같은 이유로 실패하거나 확인에 필요한 도구·기기·서비스가 없어 막힌 확인은 문제로 쓰지 말고 따로 적는다. 기본 브랜치에서 실행해 봐야 알 수 있으면 옮기지 말고 그렇다고 적는다. 그 원인을 고치지 않는다.
돌려줄 것: R별 충족(참·거짓)과 근거 / 다시 하는 리뷰는 볼 것의 ISSUE마다 고쳐졌는지(예·아니오)와 근거 / 실행한 명령 모두(git diff 포함, 줄이지 않고 그대로)와 결과(경계 값은 입력 → 기대 → 결과. 스크립트 원문과 diff 본문은 빼고) / 찾은 문제마다 차단·권고 중 하나, 관련 R, 위치, 기대·실제, 근거 / 작업 밖 원인으로 막힌 확인
\`\`\`

작업 밖 원인: 확인을 막는 원인이 이 작업 밖이면(기본 브랜치에서도 같은 확인이 같은 이유로 실패하거나, 확인에 필요한 도구·기기·서비스가 없음) ISSUE로 쓰지 않고, 그 원인을 고치거나 도구를 설치하지 않는다. 서브 에이전트가 찾았어도 같다. 서브 에이전트가 기본 브랜치에서 봐야 안다고 돌려준 확인은, A가 커밋 안 된 기록 폴더 문서를 먼저 커밋하고 \`git switch <기본 브랜치>\`에서 그 확인만 실행한 뒤 작업 브랜치로 돌아와 이 문단대로 한다(기본 브랜치에서는 통과하면 이 작업이 원인이므로 차단 ISSUE로 쓰고 6을 한다. 커밋 안 된 변경 때문에 전환이 실패하면 옮기지 않고 그 확인을 사용자에게 알린다). 상태는 그대로 둔 채(차수를 쓰기 전에) 그 확인과 원인, 근거, 실행한 명령을 사용자에게 알리고 기다린다. 사용자가 정하면 그 결정과 원인을 다음에 쓰는 차수의 실행한 확인에 적고 따른다(정식 트랙은 그 결정을 \`DESIGN.md\`의 요청에도 그대로 더하고 R을 그에 맞춘다). 사용자가 뺀 확인은 이 작업의 이후 모든 차수에서도 빼고(전체 시험 안의 시험이면 전체 시험은 실행하고 그 실패만 뺀다), 하지 못했거나 실패했어도 A 열 체크를 막지 않는다.

넘길 말(공통 지침 6절):

| 언제 | 받는 쪽 | 읽을 문서 | 요청 |
| --- | --- | --- | --- |
| \`병합 가능\`이 됨(7) | 사용자 | \`REVIEW.md\`(최종 확인), \`ISSUES.md\`·\`FIXES.md\`(철회한 ISSUE) | 위 병합 명령으로 병합해 주세요. A에게 맡기려면 A 창에 "A에게: <브랜치> 병합해 주세요."를 붙여 주세요. |
`},
  ]};
export const STAGE1_TEMPLATES=Object.freeze([DESIGN_BUILD_VERIFY,DESIGN_BUILD_SELF_REVIEW]);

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

/** One line for a long read-only document, shown while it is folded (the page's template detail,
 * docs/STAGE1_DESIGN.md 8). A role document gives its first sentence: the first text line that is not a
 * heading, table, quote, comment or rule (code fences and lines indented by four spaces or a tab, which are
 * code in Markdown, skipped), without a list marker, cut at the first
 * ".", "!" or "?" that ends a sentence (not one after a digit, as in "1.", nor after a one-letter word, as
 * in "e.g."). Common instructions give their shallowest "##"–"######" headings joined with " · ", or
 * their first sentence when they have none. The line is cut to SUMMARY_MAX user-perceived characters. */
export const SUMMARY_MAX=160;
const FENCE=/^(```|~~~)/;
const NOT_PROSE=/^(#|\||<!--|>|(-{3,}|\*{3,}|_{3,})$)/;
const SENTENCE_END=/(?<!\d)(?<!\b[A-Za-z])[.!?](?=\s|$)/;
function proseLines(text){
  const lines=[];let fence=null;
  for(const raw of String(text).split(/\r\n|\r|\n/)){
    const line=raw.trim();
    if(fence){if(line.startsWith(fence))fence=null;continue;}
    const open=line.match(FENCE);
    if(open){fence=open[1];continue;}
    if(/^( {4}|\t)/.test(raw))continue;
    lines.push(line);
  }
  return lines;
}
function clip(text){
  const parts=typeof Intl==='object'&&typeof Intl.Segmenter==='function'
    ?Array.from(new Intl.Segmenter('ko',{granularity:'grapheme'}).segment(text),item=>item.segment):[...text];
  return parts.length>SUMMARY_MAX?parts.slice(0,SUMMARY_MAX-1).join('')+'…':text;
}
export function firstSentence(text){
  const line=proseLines(text).find(item=>item&&!NOT_PROSE.test(item))??'';
  const plain=line.replace(/^([-*+]|\d+[.)])\s+/,''),end=plain.search(SENTENCE_END);
  return clip(end>=0?plain.slice(0,end+1):plain);
}
export function sectionHeadings(text){
  const headings=proseLines(text).map(line=>line.match(/^(#{2,6}) +(\S.*)$/)).filter(Boolean);
  const top=Math.min(...headings.map(match=>match[1].length));
  return headings.filter(match=>match[1].length===top).map(match=>match[2].trim());
}
export function documentSummary(text,{headings=false}={}){
  const list=headings?sectionHeadings(text):[];
  return list.length?clip(list.join(' · ')):firstSentence(text);
}
