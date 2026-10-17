# UI 테마 결정

1단계(색 토큰, 다크/라이트, 폰트 정리)의 결정과 근거입니다. 다국어는 2단계, 배포 준비는 3단계이고 아직 하지 않았습니다.

## 방향

"조용한 터미널": 고정폭 글꼴 하나, 평면, 1px 선, 강조색 하나. 배치(01~04 단계, 왼쪽 폼·오른쪽 미리보기)는 바꾸지 않았습니다. 개인용이 목표이고 나중에 배포할 수 있으므로 의존성을 늘리지 않고 표준 기능(CSS 변수, `data-theme`)만 씁니다.

## 색 토큰

원시 색은 `web/style.css` 맨 위의 두 블록에만 있습니다. 나머지 규칙은 모두 `var(--…)`를 씁니다.

| 토큰 | 쓰임 | 다크 | 라이트 |
|---|---|---|---|
| `--bg` | 페이지 배경 | `#111514` | `#f6f7f5` |
| `--surface` | 패널·대화상자 | `#171c1a` | `#ffffff` |
| `--input` | 입력칸 | `#131816` | `#ffffff` |
| `--ink` | 본문 | `#e1e8e3` | `#1b211d` |
| `--muted` | 보조 글 | `#98a79e` | `#58665d` |
| `--subtle` | 입력칸 안내 글 | `#7e8e83` | `#66736a` |
| `--line` | 선 | `#303a34` | `#d0d7d2` |
| `--scroll` | 스크롤바 | `#3b4840` | `#b7c0ba` |
| `--accent` / `--accent-dark` | 강조·호버 | `#a9d4b5` / `#c4e8ce` | `#1d6b3c` / `#14522d` |
| `--on-accent` | 주 버튼 글자 | `#142019` | `#ffffff` |
| `--danger` / `-bg` / `-line` | 오류 | `#f0ad9f` / `#2b201c` / `#77534a` | `#b3392a` / `#fbebe7` / `#e0b0a6` |
| `--warn` / `-bg` | 주의 | `#d3b784` / `#28271d` | `#7a5a10` / `#f7f0dd` |
| `--file` | 파일 트리 글자 | `#c6d1ca` | `#2f3b34` |
| `--select-bg` | 선택된 파일 | `#25362b` | `#e2eee6` |
| `--toast-bg` | 알림 | `#233129` | `#eaf3ed` |
| `--overlay` / `--shadow` | 대화상자 뒷배경·그림자 | `#060907c9` / `#0008` | `#101512b3` / `#0003` |

- 강조색은 포커스, 선택, 주 버튼, 단계 번호에만 씁니다. 상태색은 오류와 주의 둘뿐입니다.
- 기존 민트색(`#a9d4b5`)은 흰 배경에서 대비가 1.64:1이라 라이트에서 쓸 수 없어, 라이트는 진한 초록(`#1d6b3c`)을 씁니다.
- 대비(WCAG): 글자와 배경으로 쓰이는 조합(본문, 보조 글, 입력칸 안내 글, 강조색, 오류·주의, 선택·알림 배경 위 글자 등)이 두 테마 모두 4.5:1 이상입니다. 가장 낮은 값은 라이트의 입력칸 안내 글 4.97, 선택 배경 위 보조 글 5.07입니다. 계산으로 확인한 값이며, 선(`--line`)처럼 글자가 아닌 요소는 기존대로 은은하게 두었습니다(3:1에 못 미칩니다).

## 테마 전환

- 선택은 시스템 → 라이트 → 다크 순으로 돌아가는 버튼(상단 "테마: …")입니다. 기본은 시스템(OS 설정)을 따릅니다.
- `web/theme.js`(`<head>`의 클래식 스크립트)가 선택을 해석해 `<html data-theme="light|dark">`를 정합니다. 스타일시트보다 앞에서 돌아서 처음부터 맞는 색으로 그려집니다.
- `localStorage`의 `workflow-studio.theme`에는 라이트·다크를 직접 고른 경우에만 씁니다. 시스템으로 돌아오면 지웁니다. 저장소를 못 쓰는 환경에서도 동작합니다.
- 다른 탭의 변경과 OS 설정 변경을 따라갑니다.
- `data-theme`가 없으면 다크입니다(JS가 꺼졌을 때, 그리고 `style.css`를 같이 쓰는 보관된 2단계 페이지 `stage2-builder.html`). 그래서 2단계 페이지는 바뀌지 않았습니다.
- CSP(`script-src 'self'`, `style-src 'self'`)와 맞습니다: 인라인 스크립트·스타일 없음.

### 테마를 더 추가하려면

`:root[data-theme=이름]{…}` 블록에 위 토큰을 모두 채우고, `theme.js`의 `MODES`·`LABELS`·`BAR_COLORS`에 이름을 더합니다. "시스템"이 고르는 것은 라이트와 다크뿐입니다.

## 글꼴

- 기본: 번들한 JetBrains Mono NL Nerd Font Mono(리가처 없음, `web/fonts`). 글자 대체는 `Menlo, Consolas, "DejaVu Sans Mono"` 뒤에 한글용 `Apple SD Gothic Neo, Malgun Gothic, Noto Sans CJK KR, Noto Sans KR`, 마지막으로 `monospace`입니다.
- 어디서나 같게 보이도록 `font-synthesis:none`, 리가처 끄기, `text-size-adjust`, 얇은 `scrollbar-color`, `color-scheme`을 지정했습니다.

## 아직 정하지 않았거나 하지 않은 것

- **한글 글꼴:** 한글은 아직 OS의 글꼴이라 OS마다 모양이 다릅니다. 고정폭 한글 글꼴(예: D2Coding)을 번들하려면 라이선스(OFL 여부)와 용량을 확인하고 정해야 합니다.
- **글꼴 용량:** TTF 두 개가 4.6MB입니다. woff2 변환·글자 줄이기는 이 컴퓨터에 도구(fonttools, woff2)가 없어 하지 않았습니다. 바꾸면 e2e의 글꼴 경로 확인(`generator.test.mjs`)과 `font-src` 시험도 같이 봐야 합니다.
- **한글 줄바꿈:** `word-break:keep-all`은 배치가 달라질 수 있어 넣지 않았습니다.
- **다국어(2단계):** 글자가 `index.html`과 여러 `.mjs`에 박혀 있습니다. 화면 문구와 ZIP에 만들어지는 문서·첫 지시의 언어는 따로 정해야 합니다. `theme.js`의 라벨("시스템", "라이트", "다크")도 이때 같이 옮깁니다.
- **네이티브 `<select>`:** 펼침 목록의 모양은 OS가 정합니다.

## 바뀐 파일

`web/style.css`, `web/index.html`(메타 `color-scheme: dark light`, 테마 버튼, `theme.js`), `web/theme.js`(새 파일), 시험 4개(`tests/stage1-page`, `tests/stage1-boundary`, `tests/static-export`, `e2e/generator`)에서 "페이지가 읽는 파일 목록"과 `color-scheme` 값을 갱신했습니다.
