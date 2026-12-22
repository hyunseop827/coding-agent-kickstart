import test from 'node:test';
import assert from 'node:assert/strict';
import {STAGE1_FORMAT,AGENT_IDS,OS_CHOICES,CLI_CHOICES,MODEL_PATTERN,CONTEXT_MARKER,createStage1Defaults,createStage1Blank,normalizeStage1State,folderNameError,validateStage1,resolveStage1} from '../web/stage1-config.mjs';

const fields=errors=>errors.map(error=>error.field);
const LS=String.fromCharCode(0x2028),RLO=String.fromCharCode(0x202e),LONE=String.fromCharCode(0xd800),LOW=String.fromCharCode(0xdc00),FFFD='\uFFFD';
function complete(count=2){
  const state=createStage1Defaults();
  Object.assign(state,{os:'macos',project:{name:'내 프로젝트',context:''},agentCount:count});
  for(const id of AGENT_IDS)Object.assign(state.agents[id],{roleName:id+' 역할',roleDocument:id+' 문서'});
  return state;
}
const TEMPLATES=[
  {id:'review-flow',name:'설계·구현·리뷰',description:'세 담당',commonInstructions:'템플릿 공통 지침',agents:[{id:'A',roleName:'설계',roleDocument:'설계 문서'},{id:'B',roleName:'구현',roleDocument:'구현 문서'},{id:'C',roleName:'리뷰',roleDocument:'리뷰 문서'}]},
  {id:'solo',name:'혼자',agents:[{id:'A',roleName:'전부',roleDocument:'혼자 합니다'}]},
];

test('constants and defaults: no OS, custom mode, two agents with A=claude B=codex C=claude D=codex',()=>{
  assert.equal(STAGE1_FORMAT,'workflow-studio.stage1');
  assert.deepEqual(AGENT_IDS,['A','B','C','D']);assert.deepEqual(OS_CHOICES,['macos','windows','linux']);assert.deepEqual(CLI_CHOICES,['claude','codex']);
  assert.equal(CONTEXT_MARKER,'<!-- workflow-studio:context-empty -->');
  assert.equal(MODEL_PATTERN.source,String.raw`^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$`,'the model rule');
  const defaults=createStage1Defaults();
  assert.deepEqual(defaults,{format:STAGE1_FORMAT,version:1,os:null,project:{name:'',context:''},mode:'custom',templateId:null,agentCount:2,commonInstructions:'',
    agents:{A:{cli:'claude',model:'',roleName:'',roleDocument:''},B:{cli:'codex',model:'',roleName:'',roleDocument:''},C:{cli:'claude',model:'',roleName:'',roleDocument:''},D:{cli:'codex',model:'',roleName:'',roleDocument:''}}});
  defaults.agents.A.roleName='x';
  assert.equal(createStage1Defaults().agents.A.roleName,'','each call returns a fresh object');
  assert.deepEqual(normalizeStage1State(createStage1Defaults()),createStage1Defaults());
});

test('the page starts blank: no OS, work mode, agent count or CLI; a state without them normalizes to blank, never to the old defaults',()=>{
  const blank=createStage1Blank();
  assert.deepEqual(blank,{format:STAGE1_FORMAT,version:1,os:null,project:{name:'',context:''},mode:null,templateId:null,agentCount:null,commonInstructions:'',
    agents:Object.fromEntries(AGENT_IDS.map(id=>[id,{cli:null,model:'',roleName:'',roleDocument:''}]))});
  blank.agents.A.cli='claude';
  assert.equal(createStage1Blank().agents.A.cli,null,'each call returns a fresh object');
  assert.deepEqual(normalizeStage1State(createStage1Blank()),createStage1Blank());
  assert.deepEqual(normalizeStage1State({format:STAGE1_FORMAT,version:1}),createStage1Blank(),'missing fields become blank');
  // A blank state asks for the three choices of the first three steps; 04 has no agents yet.
  assert.deepEqual(validateStage1(createStage1Blank()),[{field:'os',message:'개발 OS를 선택해주세요.'},{field:'project.name',message:'프로젝트 이름을 입력해주세요.'},{field:'mode',message:'작업 방식을 선택해주세요.'}]);
  // A saved state of the earlier page (it always held a mode, a count and every CLI) comes back as it was.
  const saved=complete(3);Object.assign(saved.agents.B,{cli:'claude',model:'opus'});
  assert.deepEqual(normalizeStage1State(JSON.parse(JSON.stringify(saved))),saved);
  assert.deepEqual(validateStage1(saved),[]);
});

test('custom mode without a count, and agents without a CLI, are said in screen order with the control they belong to',()=>{
  const state=createStage1Blank();
  Object.assign(state,{os:'windows',project:{name:'앱',context:''},mode:'custom'});
  assert.deepEqual(validateStage1(state),[{field:'agentCount',message:'담당 에이전트 수를 선택해주세요.'}],'no roles are asked before the count');
  Object.assign(state,{agentCount:2,commonInstructions:'y'.repeat(5001)});
  state.agents.B.model='bad model';
  assert.deepEqual(fields(validateStage1(state)),['agents.A.roleName','agents.A.roleDocument','agents.B.roleName','agents.B.roleDocument','commonInstructions','agents.A.cli','agents.B.cli','agents.B.model']);
  assert.equal(validateStage1(state).find(error=>error.field==='agents.A.cli').message,'A 담당 CLI를 선택해주세요.');
  for(const id of ['A','B'])Object.assign(state.agents[id],{roleName:id,roleDocument:id+' 문서',cli:'codex'});
  Object.assign(state,{commonInstructions:''});state.agents.B.model='';
  assert.deepEqual(validateStage1(state),[]);
  // Template mode takes the count from the template, but every one of its agents still needs a CLI.
  const template={...createStage1Blank(),os:'macos',project:{name:'앱',context:''},mode:'template',templateId:'solo'};
  assert.deepEqual(validateStage1(template,{templates:TEMPLATES}),[{field:'agents.A.cli',message:'A 담당 CLI를 선택해주세요.'}]);
  assert.throws(()=>resolveStage1(template,{templates:TEMPLATES}),/^Error: A 담당 CLI를 선택해주세요\.$/);
});

test('normalization keeps drafts and hidden agent slots, drops unknown keys and leaves a wrong choice blank',()=>{
  const raw={format:STAGE1_FORMAT,version:1,os:'freebsd',extra:1,project:{name:' 앞 공백',context:7,secret:'x'},mode:'other',templateId:'',agentCount:5,commonInstructions:null,
    agents:{A:{cli:'gemini',model:' sonnet ',roleName:'설계',roleDocument:'문서',editMode:'project'},C:{cli:'codex',roleName:'숨긴 C',roleDocument:'남김'},D:{cli:'claude'},E:{cli:'claude'}}};
  const state=normalizeStage1State(raw);
  assert.deepEqual(state,{format:STAGE1_FORMAT,version:1,os:null,project:{name:' 앞 공백',context:''},mode:null,templateId:null,agentCount:null,commonInstructions:'',
    agents:{A:{cli:null,model:' sonnet ',roleName:'설계',roleDocument:'문서'},B:{cli:null,model:'',roleName:'',roleDocument:''},C:{cli:'codex',model:'',roleName:'숨긴 C',roleDocument:'남김'},D:{cli:'claude',model:'',roleName:'',roleDocument:''}}});
  assert.equal(normalizeStage1State({...complete(1),mode:'template',templateId:'solo'}).templateId,'solo');
  // A hidden slot keeps its text when the count goes back up.
  const one=normalizeStage1State({...complete(3),agentCount:1});
  assert.equal(one.agents.C.roleName,'C 역할');
  assert.deepEqual(validateStage1(one),[]);
  assert.equal(resolveStage1(one).agents.length,1);
});

test('other formats and versions are rejected with a Korean message',()=>{
  for(const raw of [null,undefined,'text',[],{},{schemaVersion:2,workflows:[]},{format:'workflow-studio.stage2',version:1}])
    assert.throws(()=>normalizeStage1State(raw),/^Error: 1단계 구성 형식이 아닙니다\.$/);
  for(const version of [undefined,0,2,'1'])assert.throws(()=>normalizeStage1State({format:STAGE1_FORMAT,version}),/지원하지 않는 1단계 구성 버전입니다/);
  assert.deepEqual(validateStage1({schemaVersion:2}),[{field:'format',message:'1단계 구성 형식이 아닙니다.'}]);
  assert.throws(()=>resolveStage1({schemaVersion:2}),/1단계 구성 형식이 아닙니다/);
});

test('folder names: Korean and inner spaces pass, every rule rejects without rewriting',()=>{
  for(const name of ['내 프로젝트','my-app_2','a.b','con-app','COM10','lpt0','x'.repeat(64),'가'.repeat(64),'😀'.repeat(64),"it’s $(x) !a! ^b &c ;d (e) {f}"])assert.equal(folderNameError(name),null,name);
  const cases={
    '':'프로젝트 이름을 입력해주세요.','   ':'프로젝트 이름을 입력해주세요.',
    ' a':'프로젝트 이름 앞뒤에 공백을 둘 수 없습니다.','a ':'프로젝트 이름 앞뒤에 공백을 둘 수 없습니다.','a\u3000':'프로젝트 이름 앞뒤에 공백을 둘 수 없습니다.',
    ['x'.repeat(65)]:'프로젝트 이름은 64자 이하로 입력해주세요.',['😀'.repeat(65)]:'프로젝트 이름은 64자 이하로 입력해주세요.',
    '.hidden':'프로젝트 이름은 .으로 시작할 수 없습니다.','..':'프로젝트 이름은 .으로 시작할 수 없습니다.',
    'name.':'프로젝트 이름은 . 또는 공백으로 끝날 수 없습니다.',
  };
  for(const [name,message] of Object.entries(cases))assert.equal(folderNameError(name),message,JSON.stringify(name));
  // % as well: from PowerShell, cmd.exe /c would expand %OS% or %USERNAME% in the path of workflow.cmd.
  for(const char of ['\\','/',':','*','?','"','<','>','|','%','[',']','`'])assert.equal(folderNameError('a'+char+'b'),'프로젝트 이름에는 \\ / : * ? " < > | % [ ] ` 를 쓸 수 없습니다.',char);
  for(const name of ['앱%OS%','100%'])assert.match(folderNameError(name),/% \[ \] ` 를 쓸 수 없습니다/,name);
  // [ ] and the backtick: Windows PowerShell 5.1 reads the -File path of launch.ps1 as a wildcard pattern, so
  // an invalid range stops it and a valid one can match a sibling folder's launcher (README; workflow.cmd checks the parents).
  for(const name of ['[web-app] 사이트','[front-end] app','app [1','앱 [1]','[2024-01] 자료','a`b'])assert.equal(folderNameError(name),'프로젝트 이름에는 \\ / : * ? " < > | % [ ] ` 를 쓸 수 없습니다.',name);
  // U+FFFD becomes EF BF BD in the ZIP, which launch.ps1 refuses as invalid UTF-8.
  for(const name of ['앱'+FFFD,FFFD])assert.equal(folderNameError(name),'프로젝트 이름에 깨진 문자(\uFFFD)가 있습니다. 그 문자를 지워주세요.',JSON.stringify(name));
  for(const char of ['\0','\t','\n','\x1b','\x7f','\x9b',LS,RLO,LONE])assert.equal(folderNameError('a'+char+'b'),'프로젝트 이름에는 제어 문자를 쓸 수 없습니다.',JSON.stringify(char));
  for(const name of ['CON','con','Prn','AUX','nul','COM1','com9','LPT1','lpt9','con.txt','NUL.tar.gz','COM¹','lpt³.x'])assert.match(folderNameError(name),/Windows 예약 이름/,name);
  assert.equal(folderNameError(undefined),'프로젝트 이름을 입력해주세요.');
});

test('validation lists every problem in page order with the control it belongs to',()=>{
  const state=complete(3);
  Object.assign(state,{os:null,project:{name:'a/b',context:'x'.repeat(100001)},commonInstructions:'y'.repeat(5001)});
  Object.assign(state.agents.A,{roleName:'',roleDocument:'  ',model:'-bad'});
  Object.assign(state.agents.B,{roleName:'두\n줄',roleDocument:'z'.repeat(100001),model:'ok-model'});
  Object.assign(state.agents.C,{roleName:'가'.repeat(41),model:'has space'});
  const errors=validateStage1(state);
  assert.deepEqual(fields(errors),['os','project.name','project.context','agents.A.roleName','agents.A.roleDocument','agents.B.roleName','agents.B.roleDocument','agents.C.roleName','commonInstructions','agents.A.model','agents.C.model']);
  assert.deepEqual(errors.map(error=>error.message),[
    '개발 OS를 선택해주세요.','프로젝트 이름에는 \\ / : * ? " < > | % [ ] ` 를 쓸 수 없습니다.','프로젝트 설명은 100,000자 이하로 입력해주세요.',
    'A 담당 역할 이름을 입력해주세요.','A 담당 역할 문서를 입력해주세요.','B 담당 역할 이름은 한 줄로 입력해주세요.','B 담당 역할 문서는 100,000자 이하로 입력해주세요.',
    'C 담당 역할 이름은 40자 이하로 입력해주세요.','공통 지침은 5,000자 이하로 입력해주세요.',
    'A 담당 모델 ID가 올바르지 않습니다. 영문·숫자로 시작하는 160자 이하로, 영문·숫자와 . _ : / [ ] - 만 쓸 수 있습니다. 비우면 CLI 기본값을 씁니다.',
    'C 담당 모델 ID가 올바르지 않습니다. 영문·숫자로 시작하는 160자 이하로, 영문·숫자와 . _ : / [ ] - 만 쓸 수 있습니다. 비우면 CLI 기본값을 씁니다.',
  ]);
  for(const message of errors.map(error=>error.message))assert.match(message,/[가-힣]/);
  // Hidden slots are not checked; role names reject controls but allow 40 characters and symbols.
  const two=complete(2);Object.assign(two.agents.C,{roleName:'',model:'bad model'});
  assert.deepEqual(validateStage1(two),[]);
  for(const name of ['\x1b[31m빨강','탭\t이름','a'+RLO+'b'])assert.equal(validateStage1({...two,agents:{...two.agents,A:{...two.agents.A,roleName:name}}})[0]?.message,'A 담당 역할 이름에는 제어 문자를 쓸 수 없습니다.',JSON.stringify(name));
  assert.deepEqual(validateStage1({...two,agents:{...two.agents,A:{...two.agents.A,roleName:'가'.repeat(40)}}}),[]);
  assert.deepEqual(validateStage1({...two,agents:{...two.agents,A:{...two.agents.A,roleName:"설계 ’$(x)` |;&%PATH%!x!^"}}}),[]);
  // A model is optional; the trimmed value is checked.
  assert.deepEqual(validateStage1({...two,agents:{...two.agents,A:{...two.agents.A,model:'  provider/model-name.v2:variant[1m]  '}}}),[]);
  // A Claude Code alias the page suggests is refused under Codex (the text stays when the CLI changes);
  // Claude Code itself takes any model ID, so nothing is refused the other way.
  for(const model of ['opus',' Sonnet ','HAIKU'])
    assert.deepEqual(validateStage1({...two,agents:{...two.agents,B:{...two.agents.B,cli:'codex',model}}}),[{field:'agents.B.model',message:`B 담당은 Codex인데 모델이 Claude Code 별칭(${model.trim()})입니다. Codex 모델 ID를 적거나 비워 두세요.`}],model);
  for(const [cli,model] of [['claude','opus'],['codex','opus-4'],['codex','gpt-5.1-codex'],['claude','gpt-5']])
    assert.deepEqual(validateStage1({...two,agents:{...two.agents,B:{...two.agents.B,cli,model}}}),[],cli+' '+model);
  assert.throws(()=>resolveStage1({...two,agents:{...two.agents,A:{...two.agents.A,cli:'codex',model:'haiku'}}}),/A 담당은 Codex인데 모델이 Claude Code 별칭\(haiku\)입니다/);
  assert.equal(validateStage1({...two,agents:{...two.agents,A:{...two.agents.A,model:'a'.repeat(161)}}})[0].field,'agents.A.model');
});

test('the project description is optional, bounded and may not contain the empty-context marker anywhere',()=>{
  const state=complete();
  const context=text=>validateStage1({...state,project:{...state.project,context:text}});
  for(const text of ['','  \n',"설명 ’ $(x)",'<!-- workflow-studio:context -->','<!-- 메모 -->'])assert.deepEqual(context(text),[]);
  // Both launchers count the marker anywhere in PROJECT_CONTEXT.md as an empty description, so the
  // page refuses it anywhere too, whatever whitespace (.NET Trim also strips U+0085) is around it.
  for(const text of [CONTEXT_MARKER,'첫 줄\n  '+CONTEXT_MARKER+'  \n끝','a\r\n'+CONTEXT_MARKER,'설명 '+CONTEXT_MARKER+' 안','검색 서비스입니다.\n\u0085'+CONTEXT_MARKER,'\uFEFF'+CONTEXT_MARKER,'x'+CONTEXT_MARKER+'y'])
    assert.deepEqual(context(text),[{field:'project.context',message:'프로젝트 설명에 빈 설명 표식(<!-- workflow-studio:context-empty -->)을 넣을 수 없습니다.'}],JSON.stringify(text));
  assert.deepEqual(context('x'.repeat(100000)),[]);
});

test('U+FFFD and lone surrogates are refused in every text the user writes',()=>{
  // TextEncoder writes a lone surrogate as EF BF BD, the bytes of U+FFFD, and launch.ps1 refuses
  // U+FFFD as invalid UTF-8: the Codex snapshot of that agent would fail on every run.
  const broken=['복사한 글 '+FFFD+' 포함','짝 없는 '+LONE+' 서로게이트','끝 '+LOW,'😀 '+LOW+LONE];
  const state=complete(2);
  for(const text of broken){
    const label=JSON.stringify(text);
    assert.deepEqual(validateStage1({...state,project:{...state.project,context:text}}),[{field:'project.context',message:'프로젝트 설명에 깨진 문자(\uFFFD)가 있습니다. 그 문자를 지워주세요.'}],label);
    assert.deepEqual(validateStage1({...state,agents:{...state.agents,B:{...state.agents.B,roleDocument:text}}}),[{field:'agents.B.roleDocument',message:'B 담당 역할 문서에 깨진 문자(\uFFFD)가 있습니다. 그 문자를 지워주세요.'}],label);
    assert.deepEqual(validateStage1({...state,commonInstructions:text}),[{field:'commonInstructions',message:'공통 지침에 깨진 문자(\uFFFD)가 있습니다. 그 문자를 지워주세요.'}],label);
  }
  // Names: U+FFFD has its own message; a lone surrogate stays a control character (3.3).
  assert.deepEqual(validateStage1({...state,agents:{...state.agents,A:{...state.agents.A,roleName:'역할'+FFFD}}}),[{field:'agents.A.roleName',message:'A 담당 역할 이름에 깨진 문자(\uFFFD)가 있습니다. 그 문자를 지워주세요.'}]);
  assert.deepEqual(fields(validateStage1({...state,agents:{...state.agents,A:{...state.agents.A,roleName:'역할'+LONE}}})),['agents.A.roleName']);
  assert.deepEqual(fields(validateStage1({...state,project:{...state.project,name:'앱'+FFFD}})),['project.name']);
  // A hidden slot is not checked; a valid surrogate pair is not broken.
  assert.deepEqual(validateStage1({...complete(1),agents:{...state.agents,B:{...state.agents.B,roleDocument:FFFD}}}),[]);
  assert.deepEqual(validateStage1({...state,project:{...state.project,context:'😀 이모지'},commonInstructions:'😀'}),[]);
  assert.throws(()=>resolveStage1({...state,commonInstructions:'x'+LONE+'y'}),/공통 지침에 깨진 문자/);
});

test('template mode: the template must exist; roles, count and common instructions come only from it',()=>{
  const state={...complete(1),mode:'template',templateId:null,commonInstructions:'페이지 공통 지침'};
  state.agents.B.model='gpt-x';state.agents.C.cli='codex';
  assert.deepEqual(validateStage1(state,{templates:[]}),[{field:'templateId',message:'등록된 템플릿이 아직 없습니다. 직접 작성을 선택해주세요.'}],'an empty list');
  assert.deepEqual(validateStage1(state),[{field:'templateId',message:'템플릿을 선택해주세요.'}],'the shipped list');
  assert.deepEqual(validateStage1({...state,templateId:'design-build-verify'}),[],'the shipped template 1');
  assert.deepEqual(validateStage1(state,{templates:TEMPLATES}),[{field:'templateId',message:'템플릿을 선택해주세요.'}]);
  assert.deepEqual(validateStage1({...state,templateId:'gone'},{templates:TEMPLATES}),[{field:'templateId',message:'선택한 템플릿을 찾을 수 없습니다. 다시 선택해주세요.'}]);
  const broken=[{...TEMPLATES[1],agents:[{id:'B',roleName:'x',roleDocument:'y'}]}];
  assert.deepEqual(validateStage1({...state,templateId:'solo'},{templates:broken}),[{field:'templateId',message:'선택한 템플릿의 형식이 올바르지 않습니다.'}]);
  // Page roles are ignored, even when invalid; CLI and model of the template's agents are checked.
  const chosen={...state,templateId:'review-flow',agents:{...state.agents,A:{...state.agents.A,roleName:'',roleDocument:''}}};
  assert.deepEqual(validateStage1(chosen,{templates:TEMPLATES}),[]);
  assert.deepEqual(fields(validateStage1({...chosen,agents:{...chosen.agents,C:{...chosen.agents.C,model:'bad model'}}},{templates:TEMPLATES})),['agents.C.model']);
  const resolved=resolveStage1(chosen,{templates:TEMPLATES});
  assert.deepEqual(resolved,{format:STAGE1_FORMAT,version:1,os:'macos',project:{name:'내 프로젝트',context:''},folderName:'내 프로젝트',
    workflow:{mode:'template',templateId:'review-flow',templateName:'설계·구현·리뷰',commonInstructions:'템플릿 공통 지침'},
    agents:[{id:'A',cli:'claude',model:null,roleName:'설계',roleDocument:'설계 문서'},{id:'B',cli:'codex',model:'gpt-x',roleName:'구현',roleDocument:'구현 문서'},{id:'C',cli:'codex',model:null,roleName:'리뷰',roleDocument:'리뷰 문서'}]});
  const solo=resolveStage1({...state,templateId:'solo'},{templates:TEMPLATES});
  assert.equal(solo.agents.length,1);assert.equal(solo.workflow.commonInstructions,'','a template without common instructions has none');
});

test('resolve gives the download form and throws every message when invalid',()=>{
  const state=complete(2);
  Object.assign(state,{os:'windows',project:{name:'앱',context:'  '},commonInstructions:'공통\n'});
  Object.assign(state.agents.A,{roleName:'  설계  ',roleDocument:'  들여쓴 문서\n',model:'  opus  '});
  state.agents.C.roleName='숨김';
  assert.deepEqual(resolveStage1(state),{format:STAGE1_FORMAT,version:1,os:'windows',project:{name:'앱',context:''},folderName:'앱',
    workflow:{mode:'custom',templateId:null,templateName:null,commonInstructions:'공통\n'},
    agents:[{id:'A',cli:'claude',model:'opus',roleName:'설계',roleDocument:'  들여쓴 문서\n'},{id:'B',cli:'codex',model:null,roleName:'B 역할',roleDocument:'B 문서'}]});
  assert.equal(resolveStage1({...state,commonInstructions:' \n '}).workflow.commonInstructions,'');
  assert.equal(resolveStage1({...state,project:{name:'앱',context:'설명'}}).project.context,'설명');
  assert.throws(()=>resolveStage1(createStage1Defaults()),error=>error.message==='개발 OS를 선택해주세요.\n프로젝트 이름을 입력해주세요.\nA 담당 역할 이름을 입력해주세요.\nA 담당 역할 문서를 입력해주세요.\nB 담당 역할 이름을 입력해주세요.\nB 담당 역할 문서를 입력해주세요.');
  const input=structuredClone(state);resolveStage1(input);assert.deepEqual(input,state,'the input is not modified');
});

test('the agent-session markers the launchers clear are host markers, never user settings or credentials',async()=>{
  const {AGENT_SESSION_ENV_VARS:list}=await import('../web/stage1-config.mjs');
  assert.ok(Object.isFrozen(list));
  assert.deepEqual([...new Set(list)],list,'unique');
  assert.ok(list.every(name=>/^(AI_AGENT|CLAUDECODE|CLAUDE_[A-Z0-9_]+|CODEX_[A-Z0-9_]+)$/.test(name)),'only agent-session names');
  // Pinned: any change to what the launchers clear is a deliberate edit here.
  assert.deepEqual(list,['AI_AGENT','CLAUDECODE','CLAUDE_AGENT_SDK_MCP_NO_PREFIX','CLAUDE_AGENT_SDK_VERSION','CLAUDE_CODE_ACCOUNT_UUID','CLAUDE_CODE_CHILD_SESSION','CLAUDE_CODE_DESKTOP_APP_VERSION','CLAUDE_CODE_EAGER_FLUSH','CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES','CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL','CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING','CLAUDE_CODE_ENTRYPOINT','CLAUDE_CODE_EXECPATH','CLAUDE_CODE_HOST_SESSION_ID','CLAUDE_CODE_MESSAGING_SOCKET','CLAUDE_CODE_MESSAGING_TOKEN','CLAUDE_CODE_OAUTH_SCOPES','CLAUDE_CODE_ORGANIZATION_UUID','CLAUDE_CODE_REPORT_FINDINGS','CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH','CLAUDE_CODE_SESSION_ATTENDED','CLAUDE_CODE_SESSION_ID','CLAUDE_CODE_SIMPLE','CLAUDE_CODE_SSE_PORT','CLAUDE_CODE_STARTUP_FAILURE_RESULTS','CLAUDE_CODE_TERMINAL_MCP_TOOLS','CLAUDE_CODE_USER_EMAIL','CLAUDE_EFFORT','CLAUDE_PID','CLAUDE_PREVIEW_CLASSIFIER_FLOOR','CODEX_APP_TOOLS_PIPE_PATH','CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED','CODEX_INTERNAL_ORIGINATOR_OVERRIDE','CODEX_SESSION_ID','CODEX_TASK_WORKSPACE_VERIFYING_IDENTITY','CODEX_THREAD_ID']);
  // Seen in a Claude Code session started by the Claude desktop app (2026-10-17): a CLI that inherits
  // CLAUDE_CODE_CHILD_SESSION saves no transcript.
  for(const name of ['CLAUDECODE','CLAUDE_CODE_CHILD_SESSION','CLAUDE_CODE_SESSION_ID','CLAUDE_CODE_ENTRYPOINT','CLAUDE_CODE_SIMPLE','CLAUDE_CODE_MESSAGING_TOKEN','CODEX_THREAD_ID'])assert.ok(list.includes(name),name);
  // How users configure or sign in the CLIs stays with them.
  for(const name of ['CLAUDE_CODE_OAUTH_TOKEN','ANTHROPIC_API_KEY','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX','CLAUDE_CODE_MAX_OUTPUT_TOKENS','CLAUDE_CONFIG_DIR','CODEX_HOME','OPENAI_API_KEY','CLAUDE_CODE_DISABLE_TERMINAL_TITLE','CLAUDE_CODE_DISABLE_CRON','GIT_EDITOR'])assert.ok(!list.includes(name),name);
});

test('the Claude Code trust hint is one plain line both launchers can print as it is',async()=>{
  const {CLAUDE_TRUST_HINT:hint}=await import('../web/stage1-config.mjs');
  assert.match(hint,/'No, exit'/);assert.match(hint,/'Yes, I trust this folder'/);
  assert.doesNotMatch(hint,/["$`\\\n\r]/,'no sh double-quote specials, no line break');
});
