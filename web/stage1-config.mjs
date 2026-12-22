import {STAGE1_TEMPLATES,validateTemplates,roleNameError,roleDocumentError,hasControlCharacter,hasBrokenCharacter,BROKEN_NOTE,codePointLength,TEXT_MAX,COMMON_MAX} from './stage1-templates.mjs';

/** Stage-1 page state and its resolved download form (docs/STAGE1_DESIGN.md 3.3). */
export const STAGE1_FORMAT='workflow-studio.stage1';
export const STAGE1_VERSION=1;
export const STAGE1_STORAGE_KEY='workflow-studio.stage1.v1';
export const AGENT_IDS=Object.freeze(['A','B','C','D']);
export const OS_CHOICES=Object.freeze(['macos','windows','linux']);
export const CLI_CHOICES=Object.freeze(['claude','codex']);
export const CLI_LABELS=Object.freeze({claude:'Claude Code',codex:'Codex'});
export const OS_LABELS=Object.freeze({macos:'macOS',windows:'Windows',linux:'Linux'});
// A model ID: a letter or digit, then up to 159 letters, digits and . _ : / [ ] - (no spaces or quotes).
export const MODEL_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,159}$/;
export const CONTEXT_MARKER='<!-- workflow-studio:context-empty -->';
export const DEFAULT_AGENT_COUNT=2;
// Claude Code's folder-trust screen focuses 'No, exit', so Enter alone quits it (real-CLI check, 2026-10-17).
// Shown by both launchers; plain text without " $ ` \\ so it fits sh double quotes and PowerShell single quotes.
export const CLAUDE_TRUST_HINT="처음 여는 폴더면 CLI가 이 폴더를 신뢰할지 먼저 묻습니다. Claude Code는 기본 선택이 'No, exit'이라 Enter만 누르면 종료되니, 화살표로 'Yes, I trust this folder'를 고른 뒤 Enter를 누르세요.";
// Markers a running agent session or its desktop host (Claude Code, the Claude and ChatGPT apps) puts
// into the environment of the shells it starts. They are not user settings: inherited by a new CLI they
// make it a child of that session (no transcript, host auth, other tools), so every agent CLI started
// by a launcher (setup session and windows) runs without them (docs/STAGE1_DESIGN.md 6, 7). GIT_EDITOR is
// cleared too, but only when it is the host's 'true' (a window's shell would then abort every git commit).
export const AGENT_SESSION_ENV_VARS=Object.freeze(['AI_AGENT','CLAUDECODE','CLAUDE_AGENT_SDK_MCP_NO_PREFIX','CLAUDE_AGENT_SDK_VERSION','CLAUDE_CODE_ACCOUNT_UUID','CLAUDE_CODE_CHILD_SESSION','CLAUDE_CODE_DESKTOP_APP_VERSION','CLAUDE_CODE_EAGER_FLUSH','CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES','CLAUDE_CODE_ENABLE_ASK_USER_QUESTION_TOOL','CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING','CLAUDE_CODE_ENTRYPOINT','CLAUDE_CODE_EXECPATH','CLAUDE_CODE_HOST_SESSION_ID','CLAUDE_CODE_MESSAGING_SOCKET','CLAUDE_CODE_MESSAGING_TOKEN','CLAUDE_CODE_OAUTH_SCOPES','CLAUDE_CODE_ORGANIZATION_UUID','CLAUDE_CODE_REPORT_FINDINGS','CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH','CLAUDE_CODE_SESSION_ATTENDED','CLAUDE_CODE_SESSION_ID','CLAUDE_CODE_SIMPLE','CLAUDE_CODE_SSE_PORT','CLAUDE_CODE_STARTUP_FAILURE_RESULTS','CLAUDE_CODE_TERMINAL_MCP_TOOLS','CLAUDE_CODE_USER_EMAIL','CLAUDE_EFFORT','CLAUDE_PID','CLAUDE_PREVIEW_CLASSIFIER_FLOOR','CODEX_APP_TOOLS_PIPE_PATH','CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED','CODEX_INTERNAL_ORIGINATOR_OVERRIDE','CODEX_SESSION_ID','CODEX_TASK_WORKSPACE_VERIFYING_IDENTITY','CODEX_THREAD_ID']);
/** The Claude Code aliases the page offers in each agent's 모델 select (#model-choice-X, stage1-app.mjs); Codex does not know them. */
export const CLAUDE_MODEL_ALIASES=Object.freeze(['sonnet','opus','haiku']);
const DEFAULT_CLI=Object.freeze({A:'claude',B:'codex',C:'claude',D:'codex'});

const emptyAgent=id=>({cli:DEFAULT_CLI[id],model:'',roleName:'',roleDocument:''});

/** The fixed complete-config base the tests and the real-CLI harness start from: two agents, one CLI
 * each. The page does not start from it (createStage1Blank). */
export function createStage1Defaults(){
  return {format:STAGE1_FORMAT,version:STAGE1_VERSION,os:null,project:{name:'',context:''},mode:'custom',templateId:null,
    agentCount:DEFAULT_AGENT_COUNT,commonInstructions:'',agents:Object.fromEntries(AGENT_IDS.map(id=>[id,emptyAgent(id)]))};
}

/** The page's first state: nothing chosen (no OS, work mode, agent count or CLI), so every one of the
 * four steps is the user's own choice before the ZIP can be made (docs/STAGE1_DESIGN.md 8). */
export function createStage1Blank(){
  return {format:STAGE1_FORMAT,version:STAGE1_VERSION,os:null,project:{name:'',context:''},mode:null,templateId:null,
    agentCount:null,commonInstructions:'',agents:Object.fromEntries(AGENT_IDS.map(id=>[id,{cli:null,model:'',roleName:'',roleDocument:''}]))};
}

/** Draft-tolerant: unknown keys are dropped, a choice that is missing or not one of the choices is
 * blank (null; never a default), text is kept as typed (validation reports it) and hidden agent
 * slots are kept. A saved state of the earlier page (which always held a mode, a count and every
 * CLI) comes back as it was. Other formats are rejected. */
export function normalizeStage1State(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.format!==STAGE1_FORMAT)throw new Error('1단계 구성 형식이 아닙니다.');
  if(raw.version!==STAGE1_VERSION)throw new Error('지원하지 않는 1단계 구성 버전입니다.');
  const text=value=>typeof value==='string'?value:'';
  return {format:STAGE1_FORMAT,version:STAGE1_VERSION,
    os:OS_CHOICES.includes(raw.os)?raw.os:null,
    project:{name:text(raw.project?.name),context:text(raw.project?.context)},
    mode:['template','custom'].includes(raw.mode)?raw.mode:null,
    templateId:typeof raw.templateId==='string'&&raw.templateId?raw.templateId:null,
    agentCount:[1,2,3,4].includes(raw.agentCount)?raw.agentCount:null,
    commonInstructions:text(raw.commonInstructions),
    agents:Object.fromEntries(AGENT_IDS.map(id=>{
      const agent=raw.agents?.[id];
      return [id,{cli:CLI_CHOICES.includes(agent?.cli)?agent.cli:null,model:text(agent?.model),roleName:text(agent?.roleName),roleDocument:text(agent?.roleDocument)}];
    }))};
}

const RESERVED=/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\..*)?$/i;
/** null when `name` can be the ZIP root folder on every supported system; never rewritten. */
export function folderNameError(name){
  if(typeof name!=='string'||!name.trim())return '프로젝트 이름을 입력해주세요.';
  if(hasControlCharacter(name))return '프로젝트 이름에는 제어 문자를 쓸 수 없습니다.';
  if(hasBrokenCharacter(name))return `프로젝트 이름에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`;
  if(name.trim()!==name)return '프로젝트 이름 앞뒤에 공백을 둘 수 없습니다.';
  if(codePointLength(name)>64)return '프로젝트 이름은 64자 이하로 입력해주세요.';
  // % too: from PowerShell, cmd.exe /c expands %NAME% in the path of workflow.cmd. [ ] and the backtick:
  // Windows PowerShell 5.1 reads the launcher's -File path as a wildcard pattern (workflow.cmd stops on [ ]).
  if(/[\\/:*?"<>|%[\]`]/.test(name))return '프로젝트 이름에는 \\ / : * ? " < > | % [ ] ` 를 쓸 수 없습니다.';
  if(name.startsWith('.'))return '프로젝트 이름은 .으로 시작할 수 없습니다.';
  if(/[. ]$/.test(name))return '프로젝트 이름은 . 또는 공백으로 끝날 수 없습니다.';
  if(RESERVED.test(name))return '프로젝트 이름으로 Windows 예약 이름(CON, PRN, AUX, NUL, COM1~9, LPT1~9)은 쓸 수 없습니다.';
  return null;
}

function selectedTemplate(state,templates){
  const list=Array.isArray(templates)?templates:[];
  if(!list.length)return {error:'등록된 템플릿이 아직 없습니다. 직접 작성을 선택해주세요.'};
  if(!state.templateId)return {error:'템플릿을 선택해주세요.'};
  const template=list.find(item=>item?.id===state.templateId);
  if(!template)return {error:'선택한 템플릿을 찾을 수 없습니다. 다시 선택해주세요.'};
  if(validateTemplates([template]).length)return {error:'선택한 템플릿의 형식이 올바르지 않습니다.'};
  return {template};
}

/** Ordered like the page (01 OS, 02 project, 03 workflow, 04 agents). `field` names the control:
 * os, project.name, project.context, mode, templateId, agentCount, agents.X.roleName,
 * agents.X.roleDocument, commonInstructions, agents.X.cli, agents.X.model ('format' when the input is
 * not a stage-1 state). Only the agents shown (the count or the template's agents) are checked. */
export function validateStage1(input,{templates=STAGE1_TEMPLATES}={}){
  let state;
  try{state=normalizeStage1State(input);}catch(error){return [{field:'format',message:error.message}];}
  const errors=[],add=(field,message)=>{if(message)errors.push({field,message});};
  if(!state.os)add('os','개발 OS를 선택해주세요.');
  add('project.name',folderNameError(state.project.name));
  // Both launchers treat the marker anywhere in PROJECT_CONTEXT.md as an empty description.
  if(state.project.context.length>TEXT_MAX)add('project.context','프로젝트 설명은 100,000자 이하로 입력해주세요.');
  else if(state.project.context.includes(CONTEXT_MARKER))add('project.context',`프로젝트 설명에 빈 설명 표식(${CONTEXT_MARKER})을 넣을 수 없습니다.`);
  else if(hasBrokenCharacter(state.project.context))add('project.context',`프로젝트 설명에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`);
  let ids=[];
  if(!state.mode)add('mode','작업 방식을 선택해주세요.');
  else if(state.mode==='template'){
    const {template,error}=selectedTemplate(state,templates);
    add('templateId',error);
    if(template)ids=template.agents.map(agent=>agent.id);
  }else{
    if(!state.agentCount)add('agentCount','담당 에이전트 수를 선택해주세요.');
    else ids=AGENT_IDS.slice(0,state.agentCount);
    for(const id of ids){
      add(`agents.${id}.roleName`,roleNameError(state.agents[id].roleName,`${id} 담당 역할 이름`));
      add(`agents.${id}.roleDocument`,roleDocumentError(state.agents[id].roleDocument,`${id} 담당 역할 문서`));
    }
    if(state.commonInstructions.length>COMMON_MAX)add('commonInstructions','공통 지침은 5,000자 이하로 입력해주세요.');
    else if(hasBrokenCharacter(state.commonInstructions))add('commonInstructions',`공통 지침에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`);
  }
  for(const id of ids){
    const {cli,model}=state.agents[id];
    if(!CLI_CHOICES.includes(cli))add(`agents.${id}.cli`,`${id} 담당 CLI를 선택해주세요.`);
    if(model.trim()&&!MODEL_PATTERN.test(model.trim()))add(`agents.${id}.model`,`${id} 담당 모델 ID가 올바르지 않습니다. 영문·숫자로 시작하는 160자 이하로, 영문·숫자와 . _ : / [ ] - 만 쓸 수 있습니다. 비우면 CLI 기본값을 씁니다.`);
    // The text stays when the CLI changes (8), so an alias picked for Claude Code may be left under Codex,
    // which would refuse it on its first turn.
    else if(cli==='codex'&&CLAUDE_MODEL_ALIASES.includes(model.trim().toLowerCase()))add(`agents.${id}.model`,`${id} 담당은 Codex인데 모델이 Claude Code 별칭(${model.trim()})입니다. Codex 모델 ID를 적거나 비워 두세요.`);
  }
  return errors;
}

/** The download form: in template mode the agent count, roles and common instructions come from
 * the template only; CLI and model always come from the page. Throws when invalid. */
export function resolveStage1(input,{templates=STAGE1_TEMPLATES}={}){
  const errors=validateStage1(input,{templates});
  if(errors.length)throw new Error(errors.map(error=>error.message).join('\n'));
  const state=normalizeStage1State(input),template=state.mode==='template'?selectedTemplate(state,templates).template:null;
  const roles=template?template.agents.map(({id,roleName,roleDocument})=>({id,roleName,roleDocument}))
    :AGENT_IDS.slice(0,state.agentCount).map(id=>({id,roleName:state.agents[id].roleName,roleDocument:state.agents[id].roleDocument}));
  const common=template?template.commonInstructions??'':state.commonInstructions;
  return {format:STAGE1_FORMAT,version:STAGE1_VERSION,os:state.os,
    project:{name:state.project.name,context:state.project.context.trim()?state.project.context:''},folderName:state.project.name,
    workflow:{mode:state.mode,templateId:template?template.id:null,templateName:template?template.name:null,commonInstructions:common.trim()?common:''},
    agents:roles.map(({id,roleName,roleDocument})=>({id,cli:state.agents[id].cli,model:state.agents[id].model.trim()||null,roleName:roleName.trim(),roleDocument}))};
}
