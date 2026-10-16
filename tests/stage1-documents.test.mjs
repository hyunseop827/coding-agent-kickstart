import test from 'node:test';
import assert from 'node:assert/strict';
import {createStage1Defaults,resolveStage1,AGENT_IDS,CONTEXT_MARKER} from '../web/stage1-config.mjs';
import {readmeDocument,workflowDocument,agentDocument,startDocument,projectContextDocument,contextSetupDocument,windowDocuments,setupDocuments,OPTIONAL_ROOT_DOCUMENTS} from '../web/stage1-documents.mjs';

function resolved({os='macos',count=2,clis=['claude','codex','claude'],context='',common='',models=[],name='내 프로젝트',templates,templateId}={}){
  const state=createStage1Defaults();
  Object.assign(state,{os,project:{name,context},agentCount:count,commonInstructions:common});
  AGENT_IDS.forEach((id,index)=>Object.assign(state.agents[id],{cli:clis[index],model:models[index]??'',roleName:id+' 역할 '+'|'.repeat(index),roleDocument:`## ${id} 지침\n\n원문 그대로 *유지* \`code\`\n`}));
  if(templateId)Object.assign(state,{mode:'template',templateId});
  return resolveStage1(state,{templates});
}
const all=config=>[readmeDocument(config),workflowDocument(config),projectContextDocument(config),...(config.agents.length>1?[contextSetupDocument(config)]:[]),
  ...config.agents.flatMap(agent=>[agentDocument(config,agent),startDocument(config,agent)])];
// Stage-1 documents describe no Node.js runner, stage-2 command or feature.
const FORBIDDEN=[/node/i,/workflow\.mjs/,/\bnpm\b/,/\brun\b/,/resume/i,/--detach/,/native/i,/자동 인계/,/웹 기록/,/작업 현황/,/대시보드/,/\bdoctor\b/,/--model-a/];

test('README per OS: one ./workflow command, the pre-checks, manual exchange, /model, re-download and troubleshooting',()=>{
  const mac=readmeDocument(resolved()),windows=readmeDocument(resolved({os:'windows'}));
  for(const readme of [mac,windows]){
    assert.match(readme,/^# 내 프로젝트 — 작업 폴더 안내/);
    assert.match(readme,/\n   \.\/workflow\n/);
    assert.match(readme,/\*\*OS:\*\*/);assert.match(readme,/\*\*CLI:\*\*.*없으면 무엇이 없는지 알려 주고 창을 열지 않습니다/);
    assert.match(readme,/`Git 저장소로 만들까요\? \(git init\) \[Y\/n\]`/);assert.match(readme,/거절하면 다음부터 묻지 않습니다/);assert.match(readme,/Git이 없으면 한 줄 안내만 하고 계속합니다/);
    assert.match(readme,/`누구와 정리할까요\?`/);assert.match(readme,/Enter만 누르면 A/);assert.ok(readme.includes('`프로젝트 설명이 아직 비어 있습니다. 그대로 작업 창을 열까요? [y/N]`'),'the prompt both launchers print');
    assert.match(readme,/Claude Code는 `\/exit`, Codex는 `\/quit`/);
    assert.ok(readme.includes('Claude Code의 폴더 신뢰 화면은 기본 선택이 `No, exit`이라 Enter만 누르면 종료됩니다. 화살표로 `Yes, I trust this folder`를 고른 뒤 Enter를 누르세요.'));
    assert.match(readme,/그 창의 CLI 안에서 `\/model`/);
    assert.match(readme,/웹에서 다시 설정해 ZIP을 새로 받으세요/);
    assert.match(readme,/## 담당끼리 주고받기\n\n담당끼리는 직접 연결되어 있지 않습니다\. .*받을 담당의 창에 붙여 넣으세요/);
    assert.match(readme,/각 담당에게는 그 담당의 창에서 직접 요청하세요/);
    assert.match(readme,/CLI를 찾지 못한다고 할 때/);
    assert.match(readme,/\| A \| A 역할 \| Claude Code \| CLI 기본값 \|/);assert.match(readme,/\| B \| B 역할 \\\| \| Codex \| CLI 기본값 \|/,'| in a role name is escaped in tables');
    for(const pattern of FORBIDDEN)assert.doesNotMatch(readme,pattern);
  }
  assert.match(mac,/\(macOS\)/);assert.match(mac,/Terminal 앱/);assert.match(mac,/`sh workflow`/);assert.match(mac,/`chmod \+x workflow`/);assert.match(mac,/permission denied/);
  assert.match(mac,/문서·데스크탑·다운로드 폴더 아래에서 실행하면 macOS가 Terminal이 그 폴더의 파일에 접근해도 되는지/);
  assert.match(mac,/셸 별칭\(alias\)으로만 등록된 경우입니다\. 실행기는 별칭을 보지 않고 PATH에서만 찾으므로\(Claude Code는 `~\/\.local\/bin\/claude`, `~\/\.claude\/local\/claude`도 봅니다\)/);
  assert.doesNotMatch(mac,/workflow\.cmd`가 들어 있는|PowerShell|탐색기/);
  assert.match(windows,/\(Windows\)/);assert.match(windows,/cmd\(명령 프롬프트\)에서는 `workflow`/);
  assert.match(windows,/PowerShell에서 `\.\/workflow`가 실행되지 않을 때:\*\* `\.\\workflow\.cmd`를 실행하세요/);
  assert.match(windows,/폴더 경로에 `%`가 들어 있으면 PowerShell에서는 둘 다 실행되지 않을 수 있으니 cmd\(명령 프롬프트\)에서 `workflow`를 실행하세요/);
  assert.match(windows,/탐색기의 "압축 풀기"는 `내 프로젝트\\내 프로젝트`처럼 바깥 폴더를 하나 더 만들 수 있습니다\. 그때는 `workflow\.cmd`가 들어 있는 안쪽 `내 프로젝트` 폴더에서 실행하세요/);
  assert.doesNotMatch(windows,/chmod|Terminal 앱|xcode-select/);
  // One agent: no setup question and no exchange section.
  const solo=readmeDocument(resolved({count:1}));
  assert.doesNotMatch(solo,/누구와 정리할까요|담당끼리 주고받기/);assert.match(solo,/A 담당이 먼저 프로젝트에 대해 질문하고 설명을 정리합니다/);
  assert.match(solo,/설정한 CLI\(Claude Code\)/);
  // The CLI's own trust, login and approval questions come before it reads anything.
  for(const readme of [mac,windows,solo])assert.match(readme,/CLI가 먼저 폴더를 신뢰할지, 로그인할지, 명령을 실행해도 되는지 물을 수 있습니다\. 그 창\(정리 단계에서는 지금 터미널\)에서 답하면 담당이 문서를 읽기 시작합니다\./);
  // workflow.cmd stops on [ ] in the path; README says why and what to do.
  assert.match(windows,/\*\*폴더 경로에 `\[` 또는 `\]`가 있다고 멈출 때:\*\* Windows PowerShell 5\.1은 실행기 경로의 `\[ \]`를 와일드카드로 읽어 .*바깥 폴더까지 포함한 경로에 `\[ \]`가 없는 곳으로 이 폴더를 옮긴 뒤 다시 실행하세요\./);
  assert.doesNotMatch(mac,/와일드카드/);
  // workflow.cmd stops on a UNC path (a network share, a redirected Documents folder, WSL); README says what to do.
  assert.ok(windows.includes('- **폴더 경로가 `\\\\`로 시작한다고 멈출 때:** 네트워크 공유(`\\\\서버\\공유\\…`, 회사에서 문서 폴더를 공유로 옮겨 둔 경우 포함)나 WSL 폴더(`\\\\wsl.localhost\\…`)는 cmd가 현재 폴더로 쓸 수 없어 실행할 수 없습니다. `C:\\work`처럼 드라이브 문자로 시작하는 폴더로 이 폴더를 옮기거나, 그 공유를 네트워크 드라이브(예: `Z:`)로 연결한 뒤 그 드라이브의 폴더에서 다시 실행하세요.'));
  assert.doesNotMatch(mac,/wsl\.localhost|네트워크 드라이브/);
  // A folder name with a backtick is not put in a code span (the page refuses such names, 3.3; the
  // helper still guards a configuration built another way).
  const config=resolved({os:'windows'});
  assert.match(readmeDocument({...config,folderName:'a`b',project:{...config.project,name:'a`b'}}),/는 a`b\\a`b처럼/);
});

test('WORKFLOW.md: project, template, agent table, common instructions, file layout and the manual exchange rule',()=>{
  const custom=workflowDocument(resolved({count:3,models:['opus','','gpt-5[x]'],common:'공통 규칙 원문\n- 항목'}));
  assert.match(custom,/^# 작업 방식\n\n- 프로젝트: 내 프로젝트\n- 작업 방식: 직접 작성\n- 개발 OS: macOS\n/);
  assert.match(custom,/\| ID \| 역할 이름 \| CLI \| 모델 \|\n\| --- \| --- \| --- \| --- \|\n\| A \| A 역할 \| Claude Code \| opus \|\n\| B \| B 역할 \\\| \| Codex \| CLI 기본값 \|\n\| C \| C 역할 \\\|\\\| \| Claude Code \| gpt-5\[x\] \|\n/);
  assert.match(custom,/## 공통 지침\n\n공통 규칙 원문\n- 항목\n/);
  assert.match(custom,/담당 3명\(A·B·C\)이 각자 다른 창에서 일합니다/);
  assert.match(custom,/## 담당끼리 주고받기 \(수동\)\n\n.*사용자에게 보여 주고, 그 내용을 받을 담당의 창에 옮겨 달라고 사용자에게 부탁하세요\. 다른 담당의 CLI\(claude, codex\)를 직접 실행하거나/);
  for(const file of ['.workflow/PROJECT_CONTEXT.md','.workflow/agents/<ID>.md','.workflow/START-<ID>.md','.workflow/CONTEXT-SETUP.md','.workflow/project.json','.workflow/runtime/'])assert.ok(custom.includes('| `'+file+'` |'),file);
  // .workflow/start/ holds launch.ps1 on Windows and menu.txt with two or three agents; nothing for one macOS agent.
  const startRow=config=>workflowDocument(config).split('\n').filter(line=>line.startsWith('| `.workflow/start/`'));
  assert.deepEqual(startRow(resolved({count:3})),['| `.workflow/start/` | 정리 담당 메뉴(`menu.txt`) |']);
  assert.deepEqual(startRow(resolved({count:1})),[]);
  assert.deepEqual(startRow(resolved({os:'windows',count:2})),['| `.workflow/start/` | 실행기(`launch.ps1`)와 정리 담당 메뉴(`menu.txt`) |']);
  assert.deepEqual(startRow(resolved({os:'windows',count:1})),['| `.workflow/start/` | 실행기(`launch.ps1`) |']);
  const solo=workflowDocument(resolved({count:1}));
  assert.doesNotMatch(solo,/## 공통 지침|CONTEXT-SETUP|담당끼리 주고받기/);assert.match(solo,/이 구성의 담당은 A 한 명입니다\. 다른 CLI\(claude, codex\)를 직접 실행해 일을 나누지 마세요/);
  const templates=[{id:'pair',name:'짝 작업',commonInstructions:'템플릿 지침',agents:[{id:'A',roleName:'설계',roleDocument:'설계 문서'},{id:'B',roleName:'구현',roleDocument:'구현 문서'}]}];
  const template=workflowDocument(resolved({templates,templateId:'pair',common:'무시됨'}));
  assert.match(template,/- 작업 방식: 템플릿 — 짝 작업\n/);assert.match(template,/## 공통 지침\n\n템플릿 지침\n/);assert.doesNotMatch(template,/무시됨/);
});

test('agents/X.md holds the role name and the role document verbatim',()=>{
  const config=resolved();
  assert.equal(agentDocument(config,config.agents[0]),'# A 담당 — A 역할\n\n## A 지침\n\n원문 그대로 *유지* `code`\n');
  assert.equal(agentDocument(config,{...config.agents[0],roleDocument:'끝 줄바꿈 없음'}),'# A 담당 — A 역할\n\n끝 줄바꿈 없음\n');
});

test('START-X.md: who the agent is, what to read, read-only startup, empty-context handling and the CLI variant',()=>{
  const multi=resolved({os:'windows',count:3,clis:['claude','codex','claude']});
  const [claude,codex]=multi.agents.map(agent=>startDocument(multi,agent));
  for(const [text,id] of [[claude,'A'],[codex,'B']]){
    assert.match(text,new RegExp(`^# 시작 안내 — ${id} 담당\n\n- 프로젝트: 내 프로젝트\n- 담당 ID: ${id}\n- 역할 이름: ${id} 역할`));
    for(const file of ['.workflow/PROJECT_CONTEXT.md','.workflow/WORKFLOW.md',`.workflow/agents/${id}.md`])assert.ok(text.includes('`'+file+'`'),file);
    assert.match(text,/`AGENTS\.md`, `CLAUDE\.md`, `PROJECT_CONTEXT\.md`, `CONVENTIONS\.md` — 있는 것만/);
    assert.match(text,/문서와 파일을 읽기만 하세요\. 구현, 파일 수정, 테스트 실행, 브랜치 만들기는 하지 마세요/);
    assert.match(text,/이해한 역할을 짧게 요약하고, 사용자의 요청을 기다리세요/);
    assert.ok(text.includes('`'+CONTEXT_MARKER+'` 표식이 있으면(어느 줄에 있든)'),'the launchers find the marker anywhere');
    assert.match(text,/담당 3명\(A·B·C\)/);
    assert.match(text,/지금 열린 담당 창들을 닫고 터미널에서 `\.\/workflow`를 다시 실행하면 설명을 정리할 담당을 고를 수 있다고 권한 뒤 기다리세요\. 직접 정리하지 마세요/);
    assert.match(text,/다른 담당의 CLI를 직접 실행하지 마세요/);
    for(const pattern of FORBIDDEN)assert.doesNotMatch(text,pattern);
  }
  assert.match(claude,/문서는 Read 도구로 읽으세요\. 셸 명령\(cat, Get-Content 등\)으로 읽지 마세요/);assert.doesNotMatch(claude,/runtime\/context/);
  assert.match(codex,/`\.workflow\/runtime\/context\/B\.json`에 들어 있습니다/);assert.match(codex,/한국어 `\.md` 파일을 셸 명령으로 직접 읽지 마세요/);
  assert.match(codex,/PowerShell에서 `\.\/workflow context B`를 실행해 사본을 새로 만든 뒤/);assert.match(codex,/Get-Content -Raw -Encoding UTF8/);assert.doesNotMatch(codex,/Read 도구/);
  // The guards of its first prompt (no converting command, helper script, copy or encoding change), and
  // the snapshot is always rebuilt before reading again (the escaped copy cannot show a change).
  assert.match(codex,/읽기 전용 명령으로 읽고, 이스케이프된 글을 그대로 그 문서들로 읽으세요\. 출력이 길어 중간이 잘리면 남은 부분을 줄 범위로 나눠 읽으세요\(예: `Get-Content <파일> \| Select-Object -Skip 30 -First 30`\)\. 다른 명령\(ConvertFrom-Json 등\)으로 바꾸지 마세요/);
  // The escaped copy is several times the documents' size: one document line per JSON line, so a cut output can be read on by range.
  assert.match(codex,/문서마다 `lines`에 원래 문서의 줄이 차례로 한 줄씩 들어 있습니다\(500자가 넘는 줄은 나뉘어 다음 항목으로 이어집니다\)\./);
  assert.match(codex,/읽기용 도우미 스크립트·임시 파일·문서를 바꾼 사본을 만들지 말고, 셸·시스템 인코딩 설정도 바꾸지 마세요/);
  assert.doesNotMatch(codex,/디코드/);
  assert.match(codex,/## 이후\n\n- 새 작업을 받을 때마다 PowerShell에서 `\.\/workflow context B`로 사본을 새로 만든 뒤 `\.workflow\/runtime\/context\/B\.json`을 다시 읽으세요/);
  assert.doesNotMatch(codex,/문서가 바뀌었으면/);
  assert.match(claude,/## 이후\n\n- 새 작업을 받을 때마다 `\.workflow\/PROJECT_CONTEXT\.md`를 다시 읽으세요\.\n/);
  // The first prompt is English, the documents Korean: every agent is told which language to answer in.
  for(const text of [claude,codex])assert.match(text,/사용자의 요청을 기다리세요\. 다음 할 일을 스스로 정해 시작하지 마세요\. 사용자에게는 이 문서와 같은 언어\(한국어\)로 답하세요\./);
  // macOS Codex reads the files directly; nothing about snapshots.
  const mac=resolved({clis:['codex','codex','claude']}),macCodex=startDocument(mac,mac.agents[0]);
  assert.match(macCodex,/다음 문서를 차례로 읽으세요/);assert.doesNotMatch(macCodex,/runtime\/context|Read 도구|workflow context/);
  // The only agent writes the project description itself, removing the marker.
  for(const [os,cli] of [['macos','claude'],['windows','codex']]){
    const solo=resolved({os,count:1,clis:[cli]}),text=startDocument(solo,solo.agents[0]);
    assert.match(text,/이 프로젝트의 담당은 당신 한 명입니다/);
    assert.match(text,/당신이 유일한 담당이므로 먼저 설명을 정리합니다\.\n\n1\. 사용자에게 목적, 사용자, 핵심 기능, 기술 스택·플랫폼, 제약, 현재 상태를 차례로 물으세요/);
    assert.match(text,/`\.workflow\/PROJECT_CONTEXT\.md`를 다시 쓰세요\. 표식은 파일 어디에도 남기지 말고\(설명 안에 인용하지도 마세요\)/);
    assert.match(text,/아래 3의 프로젝트 설명 정리만 예외입니다/);
    assert.doesNotMatch(text,/정리할 담당을 고를 수|다른 담당의 CLI/);
    if(cli==='codex')assert.match(text,/apply_patch/);else assert.doesNotMatch(text,/apply_patch/);
  }
});

test('PROJECT_CONTEXT.md starts with the marker line only when the description is empty',()=>{
  const empty=projectContextDocument(resolved());
  assert.equal(empty.split('\n')[0],CONTEXT_MARKER);
  assert.match(empty,/- 프로젝트: 내 프로젝트/);assert.match(empty,/`\.\/workflow`를 실행할 때 고른 정리 담당이/);
  assert.match(projectContextDocument(resolved({count:1})),/A 담당이 시작하면서 사용자와 대화해/);
  const filled=projectContextDocument(resolved({context:'검색 서비스를 만듭니다.\n\n## 기능\n- 검색'}));
  assert.equal(filled,'# 프로젝트 설명\n\n- 프로젝트: 내 프로젝트\n\n검색 서비스를 만듭니다.\n\n## 기능\n- 검색\n');
  assert.ok(!filled.includes(CONTEXT_MARKER));
});

test('CONTEXT-SETUP.md: the setup agent asks, confirms, rewrites PROJECT_CONTEXT.md without the marker and tells the user how to exit',()=>{
  const config=resolved({os:'windows',clis:['claude','codex']}),text=contextSetupDocument(config);
  assert.match(text,/당신은 이 프로젝트의 정리 담당입니다\. 사용자가 고른 담당으로, 사용자가 지금 쓰는 터미널에서 실행되었습니다/);
  for(const topic of ['목적:','사용자:','핵심 기능','기술 스택·플랫폼','제약:','현재 상태:'])assert.ok(text.includes('- '+topic),topic);
  assert.match(text,/요약해 보여 주고 맞는지 확인받으세요/);
  assert.ok(text.includes('`'+CONTEXT_MARKER+'` 표식은 파일 어디에도 남기지 마세요(설명 안에 인용하지도 마세요). 표식이 파일 어디에든 있으면 아직 정리되지 않은 것으로 봅니다.'));
  assert.match(text,/구현하거나, 이 파일 말고 다른 파일을 만들거나 고치지 마세요/);
  assert.match(text,/CLI를 종료하라고 안내하세요\(Claude Code는 `\/exit`, Codex는 `\/quit`\)\. 종료하면 담당 창들이 열립니다/);
  assert.match(text,/Claude Code라면 문서는 Read 도구로/);assert.match(text,/setup-<당신의 ID>\.json/);assert.match(text,/apply_patch/);
  assert.match(text,/setup-<당신의 ID>\.json`에 ASCII로 이스케이프한 JSON으로 들어 있습니다\. 문서마다 `lines`에 .*읽기 전용 명령으로 읽고, .*줄 범위로 나눠 읽으세요.*ConvertFrom-Json.*도우미 스크립트/);assert.doesNotMatch(text,/디코드/);
  assert.match(text,/맞는지만 확인하세요\. 사용자에게는 이 문서와 같은 언어\(한국어\)로 답하세요\./);
  const macClaude=contextSetupDocument(resolved({clis:['claude','claude']}));
  assert.doesNotMatch(macClaude,/setup-<|apply_patch|Codex라면/);
  for(const pattern of FORBIDDEN){assert.doesNotMatch(text,pattern);assert.doesNotMatch(macClaude,pattern);}
});

test('every generated document avoids Node.js, stage-2 commands and stage-2 features',()=>{
  for(const os of ['macos','windows'])for(const count of [1,2,3])for(const clis of [['claude','claude','claude'],['codex','codex','codex'],['claude','codex','claude']])
    for(const text of all(resolved({os,count,clis})))for(const pattern of FORBIDDEN)assert.doesNotMatch(text,pattern,`${os} ${count} ${clis}`);
});

test('document lists match what START and CONTEXT-SETUP tell the agent to read',()=>{
  assert.deepEqual(windowDocuments('B'),['START-B.md','PROJECT_CONTEXT.md','WORKFLOW.md','agents/B.md']);
  assert.deepEqual(setupDocuments(),['CONTEXT-SETUP.md','PROJECT_CONTEXT.md','WORKFLOW.md']);
  assert.deepEqual(OPTIONAL_ROOT_DOCUMENTS,['AGENTS.md','CLAUDE.md','PROJECT_CONTEXT.md','CONVENTIONS.md']);
  const config=resolved({count:2}),start=startDocument(config,config.agents[1]),setup=contextSetupDocument(config);
  for(const file of windowDocuments('B').slice(1))assert.ok(start.includes('`.workflow/'+file+'`'),file);
  for(const file of setupDocuments().slice(1))assert.ok(setup.includes('`.workflow/'+file+'`'),file);
});
