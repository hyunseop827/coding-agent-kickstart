import {STAGE1_STORAGE_KEY,AGENT_IDS,OS_CHOICES,CLI_LABELS,OS_LABELS,CLAUDE_MODEL_ALIASES,createStage1Blank,normalizeStage1State,validateStage1,resolveStage1,folderNameError,shownAgents} from './stage1-config.mjs';
import {STAGE1_TEMPLATES,documentSummary} from './stage1-templates.mjs';
import {PLACEHOLDER_FOLDER,buildStage1Files,buildStage1Zip,listStage1Paths} from './stage1-package.mjs';

/** Stage-1 page controller (docs/STAGE1_DESIGN.md 8). Controls are found by id and events are
 * delegated to the document, so a render never replaces a form control: agent slots, panes and
 * cards are shown or hidden in place, and hidden slots keep their text. The state is saved under
 * STAGE1_STORAGE_KEY in this tab's sessionStorage only and read back only on a reload or a back/forward
 * visit, so every other visit starts blank. */
const COMMAND='./workflow';
const $=id=>document.getElementById(id);
const templates=STAGE1_TEMPLATES;
const MAX_IMPORT_BYTES=1024*1024;
// Chromium inserts line by line (measured 2026-12-24): 500 lines take about a third of a second, 2,000 more than four.
const MAX_UNDOABLE_LINES=500;
// Every text control and where its text is in the state; the path joined with dots is its validateStage1 field.
const TEXTS={'project-name':['project','name'],'project-context':['project','context'],'common-instructions':['commonInstructions'],
  ...Object.fromEntries(AGENT_IDS.flatMap(id=>[['role-name-','roleName'],['role-doc-','roleDocument'],['model-','model']].map(([control,key])=>[control+id,['agents',id,key]])))};
const CONTROL_OF=Object.fromEntries([...Object.entries(TEXTS).map(([id,path])=>[path.join('.'),id]),...AGENT_IDS.map(id=>[`agents.${id}.cli`,'cli-'+id])]);
// The inline error of each field: `<control>-error`, or the group's own (linked by aria-describedby).
const ERROR_BOXES={os:'os-error',mode:'mode-error',templateId:'template-error',agentCount:'count-error',...Object.fromEntries(Object.entries(CONTROL_OF).map(([field,id])=>[field,id+'-error']))};
const read=path=>path.reduce((value,key)=>value[key],state);
const write=(path,text)=>{read(path.slice(0,-1))[path.at(-1)]=text;};

let state=createStage1Blank(),storage=null;
let showValidation=false,shownErrors=null,invalidControls=[],alertCount=0,toastTimer,importTarget=null,importing=false,lastDownload=null,previewFiles=[],renderedTemplate,renderedTree=null;
const templateRadios=[],treeFolders=new Map();
// 모델 select: CLI 기본값 (''), the aliases of the agent's CLI, and 직접 입력… (CUSTOM_MODEL, which no model ID can be:
// an ID starts with a letter or digit). Which one shows follows the state's model text; customModel only remembers,
// for this page, that 직접 입력… was picked while the text is still empty or an alias. customText is the text of the
// model ID field, kept apart from the select: the keyboard steps a closed select through its options one change at a
// time, so passing an alias must not wipe a typed ID, and arriving at 직접 입력… brings back that ID (or nothing), never
// the alias passed last. The state and the ZIP never see either.
const CUSTOM_MODEL='_custom',MODEL_ALIASES={claude:CLAUDE_MODEL_ALIASES,codex:[]};
const customModel=Object.fromEntries(AGENT_IDS.map(id=>[id,false])),customText=Object.fromEntries(AGENT_IDS.map(id=>[id,''])),modelOptions=Object.fromEntries(AGENT_IDS.map(id=>[id,null]));

function load(){
  let raw=null;
  try{storage=window.sessionStorage;raw=storage.getItem(STAGE1_STORAGE_KEY);}catch{storage=null;}
  if(raw===null)return;
  // Only a reload or a back/forward visit continues the tab's work. Coming back to the address in the same
  // tab, a link or a bookmark starts blank (2026-10-29 user decision); the tab's old settings go, unread.
  let visit;
  try{visit=performance.getEntriesByType('navigation')[0]?.type;}catch{}
  if(visit!=='reload'&&visit!=='back_forward'){try{storage.removeItem(STAGE1_STORAGE_KEY);}catch{}return;}
  // Only this page writes the key; a value it cannot read leaves the blank state.
  try{state=normalizeStage1State(JSON.parse(raw));}catch{}
}

// Live regions (#save-state, #announcer) are written only when their text changes.
function setText(element,text){if(element.textContent!==text)element.textContent=text;}
function save(){
  if(!storage)return;
  try{storage.setItem(STAGE1_STORAGE_KEY,JSON.stringify(state));setText($('save-state'),'이 탭에 저장됨');}
  catch{setText($('save-state'),'저장하지 못했습니다 · 저장 공간을 확인하세요');}
}

function element(tag,className,text){
  const item=document.createElement(tag);
  if(className)item.className=className;
  if(text!==undefined)item.textContent=text;
  return item;
}
/** Replaces the children with text and <code> parts, only when the text differs. */
function setParts(target,parts){
  const text=parts.map(part=>typeof part==='string'?part:part.code).join('');
  if(target.textContent===text)return;
  target.replaceChildren(...parts.map(part=>typeof part==='string'?document.createTextNode(part):element('code','',part.code)));
}
/** The toast is visual only; #announcer says the message once (a new node each time). */
function notify(visual,spoken=visual){
  const box=$('toast');
  box.textContent=visual;box.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{box.hidden=true;},6000);
  $('announcer').replaceChildren(element('span','',spoken));
}

const selectedTemplate=()=>state.mode==='template'?templates.find(item=>item.id===state.templateId):undefined;
const agentIds=()=>shownAgents(state).map(agent=>agent.id);
const folderName=()=>folderNameError(state.project.name)?null:state.project.name;

/** The control to move to for a validateStage1 field. */
function controlFor(field){
  if(field==='os')return $('os-macos');
  if(field==='mode')return $('mode-template');
  if(field==='agentCount')return $('count-1');
  if(field==='templateId')return templateRadios[0];
  return $(CONTROL_OF[field]);
}
/** The text the user typed for a field ('' when nothing): an error on typed text shows before the first press. */
const typedValue=field=>{const path=TEXTS[CONTROL_OF[field]];return path?read(path):'';};

/** Writes every text from the state (on start and on pageshow); render sets the radios and selects. */
function applyValues(){
  for(const [id,path] of Object.entries(TEXTS)){const control=$(id),value=read(path);if(control.value!==value)control.value=value;}
}

function renderTemplateOptions(){
  const holder=$('template-options');
  templates.forEach((template,index)=>{
    const label=element('label','template-option'),radio=element('input');
    radio.type='radio';radio.name='template-id';radio.id='template-'+(index+1);radio.value=template.id;
    // Like every control in index.html: the browser neither saves nor restores it (renderForm sets it from the state).
    radio.setAttribute('autocomplete','off');
    label.append(radio,element('span','template-name',template.name),element('span','template-meta','담당 '+template.agents.length+'명'));
    if(template.description)label.append(element('span','template-description',template.description));
    templateRadios.push(radio);holder.append(label);
  });
}
// A template's documents are long (thousands of characters each), so the detail shows one line per
// document (documentSummary) and keeps the full text folded.
function readonlyCard(tag,heading,summary,fullTitle,text){
  const card=element(tag,'readonly-role'),full=element('details','readonly-doc');
  full.append(element('summary','',fullTitle),element('pre','readonly-block',text));
  card.append(element('h3','',heading),element('p','readonly-summary',summary),full);
  return card;
}
function renderTemplateDetail(){
  const template=selectedTemplate(),detail=$('template-detail'),key=template?template.id:null;
  detail.hidden=!template;
  if(renderedTemplate===key)return;
  renderedTemplate=key;
  if(!template){detail.replaceChildren();return;}
  // The name and description are already on the chosen option above, so the detail repeats only the name and count.
  const roles=element('ol','template-roles'),common=template.commonInstructions;
  for(const {id,roleName,roleDocument} of template.agents)roles.append(readonlyCard('li',`${id} · ${roleName}`,documentSummary(roleDocument),`${id} 역할 문서 전체 보기`,roleDocument));
  detail.replaceChildren(element('p','template-summary',`${template.name} · 담당 ${template.agents.length}명`),roles,
    common?readonlyCard('div','공통 지침',documentSummary(common,{headings:true}),'공통 지침 전체 보기',common):element('p','template-description','공통 지침 없음'));
}

function renderForm(){
  // Every radio and select has autocomplete="off", so the browser does not restore an old choice after
  // back/forward; they also follow the state on every render (and on pageshow), so the screen and the
  // download cannot disagree.
  for(const os of OS_CHOICES)$('os-'+os).checked=state.os===os;
  $('mode-template').checked=state.mode==='template';$('mode-custom').checked=state.mode==='custom';
  for(const count of [1,2,3,4])$('count-'+count).checked=state.agentCount===count;
  for(const radio of templateRadios)radio.checked=state.mode==='template'&&radio.value===state.templateId;
  for(const id of AGENT_IDS){const cli=$('cli-'+id),value=state.agents[id].cli??'';if(cli.value!==value)cli.value=value;}

  setText($('folder-preview-name'),(folderName()??PLACEHOLDER_FOLDER)+'/');

  const template=state.mode==='template',custom=state.mode==='custom';
  $('template-pane').hidden=!template;$('custom-pane').hidden=!custom;
  renderTemplateDetail();
  AGENT_IDS.forEach((id,index)=>{$('role-card-'+id).hidden=!(custom&&index<(state.agentCount??0));});

  const agents=shownAgents(state),ids=agents.map(agent=>agent.id),roles=Object.fromEntries(agents.map(agent=>[agent.id,agent.roleName]));
  $('agents-empty').hidden=ids.length>0;
  setText($('agents-empty'),template?'템플릿을 고르면 담당이 표시됩니다.':custom?'담당 에이전트 수를 고르면 담당이 표시됩니다.':'작업 방식을 고르면 담당이 표시됩니다.');
  for(const id of AGENT_IDS){
    $('agent-card-'+id).hidden=!ids.includes(id);
    setText($('agent-role-'+id),roles[id]?.trim()||'역할 미작성');
    const cli=state.agents[id].cli,claude=cli==='claude';
    // Without a CLI a model ID typed earlier stays in its field (and in the save), so the help says so.
    const typed=renderModelChoice(id);
    setText($('model-help-'+id),claude?'sonnet·opus·haiku를 고르거나 직접 입력…으로 모델 ID를 적습니다. 시작한 뒤에는 CLI에서 /model로 바꿉니다.'
      :cli?'CLI 기본값을 쓰거나 직접 입력…으로 Codex 모델 ID를 적습니다. 시작한 뒤에는 CLI에서 /model로 바꿉니다.'
      :typed?'CLI를 먼저 고르세요. 적어 둔 모델 ID는 그대로 남고, 비우면 CLI 기본 모델입니다.':'CLI를 먼저 고르면 모델을 고를 수 있습니다. 고르지 않으면 CLI 기본 모델입니다.');
  }
}

/** The 모델 select of one agent: its options follow the CLI (rebuilt only when the CLI changes, so an open list is not
 * replaced), its choice follows the state's model text, and the model ID field shows only for 직접 입력…. Returns
 * whether that field shows. */
function renderModelChoice(id){
  const cli=state.agents[id].cli,model=state.agents[id].model,aliases=MODEL_ALIASES[cli]??[],choice=$('model-choice-'+id);
  if(modelOptions[id]!==(cli??'')){
    modelOptions[id]=cli??'';
    const option=(value,text)=>{const item=element('option','',text);item.value=value;return item;};
    choice.replaceChildren(option('','CLI 기본값'),...aliases.map(alias=>option(alias,alias)),option(CUSTOM_MODEL,'직접 입력…'));
  }
  const custom=customModel[id]||(model!==''&&!aliases.includes(model));
  const value=custom?CUSTOM_MODEL:model;
  if(choice.value!==value)choice.value=value;
  choice.disabled=!cli;
  // While 직접 입력… shows, its field holds the model text (also a restored one, or one a CLI change left unlisted).
  // Otherwise the field keeps the typed text, hidden, for the next 직접 입력….
  if(custom){
    customText[id]=model;
    if($('model-'+id).value!==model)$('model-'+id).value=model;
  }
  $('model-custom-'+id).hidden=!custom;
  return custom;
}

function renderTree(){
  const paths=listStage1Paths(state),key=paths.join('\n');
  setText($('file-count'),paths.length+'개 파일');
  if(key===renderedTree)return;
  renderedTree=key;
  const tree=$('file-tree'),folder=paths[0].split('/')[0],root=new Map();
  // Folders keep the open state the user gave them across renders.
  const expanded=new Map([...treeFolders].map(([path,item])=>[path,item.open]));
  treeFolders.clear();
  for(const path of paths){
    let cursor=root;
    for(const part of path.split('/').slice(1)){
      if(!cursor.has(part))cursor.set(part,new Map());
      cursor=cursor.get(part);
    }
  }
  const branch=(parent,prefix)=>{
    const list=element('ul','tree-list');
    for(const [name,children] of parent){
      const item=element('li');
      if(children.size){
        const path=prefix+name+'/',folderItem=element('details','tree-folder');
        folderItem.open=expanded.get(path)??true;treeFolders.set(path,folderItem);
        folderItem.append(element('summary','',name+'/'),branch(children,path));item.append(folderItem);
      }else item.append(element('span','tree-file',name));
      list.append(item);
    }
    return list;
  };
  tree.replaceChildren(element('div','tree-root',folder+'/'),branch(root,''));
}

function renderValidation(errors,downloaded){
  setText($('draft-state'),errors.length?'작성 중':downloaded?'다운로드됨':'다운로드 준비 완료');
  $('draft-state').dataset.downloaded=String(downloaded);
  const shown=showValidation?errors:[],text=shown.map(error=>error.message).join('\n'),box=$('validation-errors');
  box.hidden=!shown.length;
  if(text!==shownErrors){
    shownErrors=text;
    if(shown.length){const list=element('ul');for(const error of shown)list.append(element('li','',error.message));box.replaceChildren(list);}
    else box.replaceChildren();
  }
  // The alert said how many there were at the last press; once that number is wrong it is emptied
  // (a removal, which role="alert" does not announce) until the next press says it again.
  if(alertCount&&shown.length!==alertCount){$('validation-alert').replaceChildren();alertCount=0;}
  // Under each control: every error after the first press; before it, only errors on text the user typed
  // (a missing value waits for the press). Those controls also get aria-invalid (radios carry none).
  const inline=errors.filter(error=>showValidation||typedValue(error.field)!=='');
  for(const [field,id] of Object.entries(ERROR_BOXES)){const box=$(id),text=inline.find(error=>error.field===field)?.message??'';box.hidden=!text;setText(box,text);}
  const invalid=inline.map(error=>controlFor(error.field)).filter(control=>control&&control.type!=='radio');
  for(const control of invalidControls)if(!invalid.includes(control))control.removeAttribute('aria-invalid');
  for(const control of invalid)if(!invalidControls.includes(control))control.setAttribute('aria-invalid','true');
  invalidControls=invalid;
}

// 설정 진행: each validateStage1 field belongs to one of the four steps. A step is done when none of its fields
// has an error (a missing choice is one) and, for 04, when there are agents to set; 4/4 is then exactly "no
// error", so the ZIP can be made. The panel is not a live region: it is read where it is, never announced.
const STEPS=[
  {key:'os',owns:field=>field==='os'},
  {key:'project',owns:field=>field.startsWith('project.')},
  {key:'workflow',owns:field=>['mode','templateId','agentCount','commonInstructions'].includes(field)||/^agents\.[ABCD]\.role/.test(field)},
  {key:'agents',owns:field=>/^agents\.[ABCD]\.(cli|model)$/.test(field)},
];
function stepValue(key,ids){
  if(key==='os')return state.os?OS_LABELS[state.os]:'아직';
  if(key==='project')return folderName()??'아직';
  if(key==='workflow')return state.mode==='template'?selectedTemplate()?.name??'템플릿':state.mode==='custom'?'직접 작성':'아직';
  return ids.length?ids.length+'명':'아직';
}
function renderProgress(errors,downloaded){
  const ids=agentIds(),done=STEPS.map(step=>!errors.some(error=>step.owns(error.field))&&(step.key!=='agents'||ids.length>0));
  const count=done.filter(Boolean).length;
  STEPS.forEach((step,index)=>{
    const flag=String(done[index]);
    $('progress-'+step.key).dataset.done=flag;
    $('ws-'+step.key).dataset.done=flag;
    setText($(`progress-${step.key}-value`),stepValue(step.key,ids));
    setText($(`progress-${step.key}-mark`),done[index]?'완료':'남음');
  });
  $('progress-panel').dataset.done=String(count);
  $('progress-donut').dataset.done=String(count);
  setText($('progress-count'),count+'/4');
  // Downloaded is 4/4 by definition (the settings are those of a ZIP that was made).
  setText($('progress-title'),downloaded?'다운로드됨':count===4?'다운로드 준비 완료':`${4-count}단계 남음`);
  setText($('progress-note'),downloaded?'다음: 시작 안내대로 압축을 풀고 ./workflow를 실행하세요.':count===4?'ZIP 다운로드를 누르면 받습니다.':'01~04를 모두 고르면 ZIP을 받을 수 있습니다.');
  // Under 04: the way to ZIP 다운로드, which is off the screen in almost every window when the last choice is made.
  $('agents-done').hidden=count<4;
  // Still pressable while incomplete: a press lists what is missing and moves to it.
  const button=$('download-zip');
  if(count===4)button.removeAttribute('aria-disabled');else button.setAttribute('aria-disabled','true');
  button.dataset.downloaded=String(downloaded);
}
/** Whether the folder name has text outside printable ASCII (the launcher then opens Terminal, not Ghostty). */
function nonAsciiFolder(){return /[^ -~]/.test(folderName()??'');}
/** The fetch-style summary under the OS cards (aria-hidden; it repeats what the page says elsewhere). */
function renderFetch(){
  const os=state.os,ids=agentIds();
  $('fetch-empty').hidden=Boolean(os);$('fetch-body').hidden=!os;
  if(!os)return;
  setText($('fetch-host'),os);
  setText($('fetch-os'),OS_LABELS[os]);
  $('fetch-cmd').hidden=os!=='windows';
  // The same rule as the start guide: a folder name with non-ASCII text opens Terminal even from Ghostty.
  setText($('fetch-window'),os==='windows'?'Windows 기본 터미널':os==='linux'?'./workflow를 실행한 터미널 앱':nonAsciiFolder()?'Terminal (폴더 이름에 ASCII 밖 글자)':'./workflow를 실행한 앱 (Terminal · Ghostty)');
  const clis=ids.map(id=>state.agents[id].cli);
  setText($('fetch-agents'),!ids.length?'아직 안 고름':`${ids.length}명 · `+(clis.every(Boolean)?[...new Set(clis)].map(cli=>CLI_LABELS[cli]).join(', '):'CLI 아직 안 고름'));
}

/** What the ZIP holds for the current settings (null while they cannot be downloaded). */
function downloadKey(){
  try{return JSON.stringify(resolveStage1(state));}catch{return null;}
}
function renderNextSteps(downloaded){
  const os=state.os,folder=folderName()??PLACEHOLDER_FOLDER,ids=agentIds(),windows=os==='windows',mac=os==='macos',linux=os==='linux';
  // "<file> 을 내려받았습니다" only while the settings are still those of that ZIP; the steps below always
  // follow the current settings, so after a change they would describe a different ZIP.
  const done=$('next-steps-done');
  done.hidden=!downloaded;
  if(downloaded)setParts(done,[{code:lastDownload.fileName},'을 내려받았습니다. 아래 순서로 시작하세요.']);
  // The next thing to do once the ZIP is in hand.
  $('next-steps').dataset.next=String(downloaded);
  $('next-steps-badge').hidden=!downloaded;
  setText($('next-steps-os'),os?OS_LABELS[os]+'에서 이렇게 시작합니다.':'개발 OS를 고르면 그 OS에 맞는 방법이 보입니다.');
  setParts($('step-unzip'),windows?['받은 ',{code:folder+'.zip'},'을 탐색기에서 "압축 풀기"로 풉니다.']
    :mac?['받은 ',{code:folder+'.zip'},'을 Finder에서 더블클릭해 압축을 풉니다. Safari로 받았으면 이미 풀려 있을 수 있습니다.']
    :linux?['받은 ',{code:folder+'.zip'},'을 파일 관리자에서 오른쪽 클릭해 압축을 풉니다.']:['받은 ',{code:folder+'.zip'},'의 압축을 풉니다.']);
  // "터미널에서 열기" comes with Windows Terminal (Windows 11); the address bar works on Windows 10 too.
  setParts($('step-open'),windows?['압축을 풀면 생긴 ',{code:folder},' 폴더(',{code:'README-workflow'},' 파일이 보이는 안쪽 폴더)를 탐색기에서 열고, 빈 곳을 오른쪽 클릭해 "터미널에서 열기"를 고르거나 주소 표시줄에 ',{code:'powershell'},'을 입력하고 Enter를 누릅니다.']
    :mac?['Terminal이나 Ghostty를 열고 압축을 풀면 생긴 ',{code:folder},' 폴더로 이동합니다. ',{code:'cd '},'(끝에 공백)를 입력하고 폴더를 그 창에 끌어다 놓은 뒤 Return을 누르면 됩니다.']
    :linux?['압축을 풀면 생긴 ',{code:folder},' 폴더를 파일 관리자에서 오른쪽 클릭해 "터미널에서 열기"를 고릅니다(없으면 그 폴더를 열고 빈 곳을 오른쪽 클릭). 그런 메뉴가 없으면 터미널을 열고 ',{code:'cd '},'(끝에 공백)를 입력한 뒤 폴더를 그 창에 끌어다 놓고 Enter를 누르면 됩니다.']
    :['압축을 풀면 생긴 ',{code:folder},' 폴더에서 터미널을 엽니다.']);
  $('step-run-cmd').hidden=!windows;
  setParts($('step-checks'),['처음에는 Git 저장소로 만들지(',{code:'git init'},ids.length===1
    ?') 묻습니다. 프로젝트 설명이 비어 있으면 A 담당이 창에서 먼저 정리합니다.'
    :') 묻고, 프로젝트 설명이 비어 있으면 누구와 정리할지 묻습니다.',
    ...(state.mode==='template'?[' 템플릿은 Git 저장소에서 일하니 Git 질문에는 Enter를 누르세요.']:[])]);
  const count=ids.length?ids.length+'개':'담당 에이전트 수만큼';
  // macOS opens them in the app ./workflow runs in (Ghostty, otherwise Terminal); Ghostty asks before each one.
  // A path with non-ASCII text opens Terminal even from Ghostty, as the launcher does: known here for the
  // folder name, not for the folders it is unpacked under.
  // Linux opens them in the terminal ./workflow runs in and prints the command of a window it could not open.
  const app=linux?'(./workflow를 실행한 터미널 앱의 창. 열지 못한 창이 있으면 대신 실행할 명령을 보여 줍니다)':!mac?'':nonAsciiFolder()?'(폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal 창)'
    :'(Ghostty에서 실행하면 Ghostty 창이나 탭. 창마다 실행해도 되는지 물으면 Allow. 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal 창)';
  setText($('step-windows'),`새 ${mac?'Terminal ':os?'터미널 ':''}창이 ${count} 열리고${app}, 각 담당이 설정한 CLI로 자기 문서를 읽고 요청을 기다립니다. CLI가 폴더 신뢰나 로그인을 물으면 그 창에서 답하세요. Claude Code는 신뢰 화면의 기본 선택이 No, exit이니 화살표로 Yes, I trust this folder를 고르세요.`
    +(windows&&ids.some(id=>state.agents[id].cli==='codex')?' Codex는 샌드박스 설정도 물을 수 있습니다(고르는 방법은 README-workflow에 있습니다).':''));
  // The first request: every template begins with A; the page's own roles have no such rule.
  setText($('step-ask'),`${ids.length===1||state.mode==='template'?'A 담당':'맡길 담당'}의 창에 할 일을 적으면 시작합니다.`+(ids.length===1?'':' 담당끼리는 이어져 있지 않으니, 넘길 말은 복사해 받을 담당의 창에 붙여 넣으세요.'));
}

function render(){
  renderForm();
  renderTree();
  // Downloaded: the settings are still those of the ZIP last downloaded; a change that alters the ZIP ends it.
  const errors=validateStage1(state),downloaded=Boolean(lastDownload)&&downloadKey()===lastDownload.key;
  renderValidation(errors,downloaded);
  renderProgress(errors,downloaded);
  renderFetch();
  renderNextSteps(downloaded);
}
function changed(){save();render();}
function moveTo(control){control.focus();control.scrollIntoView?.({block:'center'});}

/** Shows the list of what is missing, announces its size once and moves to the first control.
 * Returns true when something is missing. */
function showMissing(){
  const errors=validateStage1(state);
  if(!errors.length)return false;
  showValidation=true;render();
  // Some are wrong values rather than missing ones, so the count is of items to check.
  $('validation-alert').replaceChildren(element('span','',`확인이 필요한 항목이 ${errors.length}개 있습니다.`));
  alertCount=errors.length;
  moveTo(controlFor(errors[0].field));
  return true;
}

function download(){
  const button=$('download-zip');
  if(showMissing())return;
  let zip;
  try{zip=buildStage1Zip(state);}
  catch(error){notify('ZIP을 만들지 못했습니다.','ZIP을 만들지 못했습니다. '+error.message);return;}
  const url=URL.createObjectURL(new Blob([zip.bytes],{type:'application/zip'}));
  const link=element('a');link.href=url;link.download=zip.fileName;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
  lastDownload={fileName:zip.fileName,key:downloadKey()};
  render();
  button.focus();
  notify('ZIP을 내려받았습니다.',`${zip.fileName}을 내려받았습니다. 압축을 풀고 ${zip.fileName.slice(0,-4)} 폴더의 터미널에서 ${COMMAND}를 실행하세요.`);
}

function showPreviewFile(index){
  const file=previewFiles[index];
  if(!file)return;
  setText($('preview-filename'),file.path);
  $('preview-text').textContent=file.content;
  for(const [position,button] of [...$('preview-files').children].entries()){
    if(position===index)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
  }
}
function openPreview(){
  if(showMissing())return;
  try{previewFiles=buildStage1Files(state);}
  catch(error){notify('내용을 만들지 못했습니다.','내용을 만들지 못했습니다. '+error.message);return;}
  const folder=previewFiles[0].path.split('/')[0];
  $('preview-files').replaceChildren(...previewFiles.map((file,index)=>{
    const button=element('button','preview-file',file.path.slice(folder.length+1));
    button.type='button';button.dataset.previewIndex=String(index);
    return button;
  }));
  showPreviewFile(0);
  $('preview-dialog').showModal();
}

async function copyCommand(){
  try{await navigator.clipboard.writeText(COMMAND);notify('명령을 복사했습니다.',`${COMMAND} 명령을 복사했습니다.`);}
  catch{notify(`복사하지 못했습니다. ${COMMAND}를 직접 입력하세요.`);}
}

async function importFile(input){
  const file=input.files?.[0],target=importTarget;
  input.value='';importTarget=null;
  if(!file||!TEXTS[target])return;
  if(file.size>MAX_IMPORT_BYTES){notify('파일은 1MB 이하로 골라 주세요.');return;}
  let text;
  // Fatal: a file in another encoding (an old Korean .txt, UTF-16) is refused instead of filling the field with broken letters.
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
  catch(error){notify(error instanceof TypeError?'UTF-8 파일이 아니라 글자가 깨집니다. UTF-8로 다시 저장해 골라 주세요.':'파일을 읽지 못했습니다.');return;}
  // As a textarea keeps it (its value turns CRLF and CR into LF), so the state, the screen and the ZIP agree. A last line
  // without a line end gets the one that its document in the ZIP adds anyway.
  text=text.replace(/\r\n?/g,'\n').replace(/[^\n]$/,'$&\n');
  const control=$(target),before=control.value;
  // As if typed over the selected text, so that Undo brings the old text back: execCommand is deprecated, but nothing else
  // reaches a field's undo history. Where it cannot be used the old text would be lost, so that is asked first. A line end
  // that closes both texts stays out of the edit: in Chromium, Redo would lose the first line. A field that was hidden
  // while the file was read cannot take the focus, and the edit would land in another one.
  const shared=before.endsWith('\n')&&text?1:0,typed=text.slice(0,text.length-shared);
  let undoable=false;
  control.focus();control.setSelectionRange(0,before.length-shared);
  importing=true;
  try{undoable=document.activeElement===control&&text.split('\n').length-1<=MAX_UNDOABLE_LINES&&document.execCommand(typed?'insertText':'delete',false,typed)&&control.value===text;}
  catch{/* a browser that refuses the command: asked below */}
  importing=false;
  // No puts the old text back, also in the state: a browser that took only part of the text has told it that part.
  const keep=!undoable&&before&&!confirm(`지금 적힌 글을 ${file.name} 내용으로 바꿀까요? 실행 취소로 되돌릴 수 없습니다.`);
  if(!undoable)control.value=keep?before:text;
  // What is typed next goes on after the file, or before the text just kept: selected, that would be replaced.
  const caret=keep?0:text.length;control.setSelectionRange(caret,caret);
  control.scrollTop=0;
  write(TEXTS[target],control.value);
  changed();
  if(!keep)notify(`${file.name} 내용을 불러왔습니다.`+(before&&undoable?' 실행 취소하면 전에 적은 글로 돌아갑니다.':''));
}

function onInput(event){
  const target=event.target,path=TEXTS[target?.id];
  // The browser reports an import line by line; importFile saves and renders once, after it.
  if(!path||importing)return;
  // Typed into the model ID field: it stays shown even when the text becomes an alias or empty.
  if(path.at(-1)==='model'){customModel[path[1]]=true;customText[path[1]]=target.value;}
  write(path,target.value);changed();
}
function onChange({target}){
  const {id,name,value}=target,agent=state.agents[id.at(-1)];
  if(id==='text-file'){importFile(target);return;}
  if(name==='target-os')state.os=value;
  else if(name==='workflow-mode')state.mode=value;
  else if(name==='agent-count')state.agentCount=Number(value);
  else if(name==='template-id')state.templateId=value;
  // The empty first option (CLI 고르기) takes the choice back.
  else if(id.startsWith('cli-'))agent.cli=value||null;
  // 직접 입력… makes the field's own text (customText) the model and shows the field; CLI 기본값 or an alias is the model
  // text itself and leaves the hidden field as it is.
  else if(id.startsWith('model-choice-')){
    const custom=value===CUSTOM_MODEL,letter=id.at(-1);
    if(!custom&&value!==''&&!MODEL_ALIASES[agent.cli]?.includes(value))return;
    customModel[letter]=custom;agent.model=custom?customText[letter]:value;
  }
  else return;
  changed();
}
function onClick(event){
  // The two links inside the page move there without leaving a #name in the address, which people copy to share the page.
  // With a modifier key they open as links do: 맨 위로 in a new tab is a blank page.
  const link=event.target?.closest?.('a')?.id;
  if((link==='brand'||link==='go-download')&&!(event.metaKey||event.ctrlKey||event.shiftKey)){
    event.preventDefault();
    if(link==='brand')window.scrollTo(0,0);else moveTo($('download-zip'));
    return;
  }
  const button=event.target?.closest?.('button');
  if(!button)return;
  if(button.dataset.closeDialog)$(button.dataset.closeDialog).close();
  else if(button.dataset.importTarget){importTarget=button.dataset.importTarget;$('text-file').click();}
  else if(button.dataset.previewIndex!==undefined)showPreviewFile(Number(button.dataset.previewIndex));
  else if(button.id==='download-zip')download();
  else if(button.id==='preview-package')openPreview();
  else if(button.id==='copy-command')copyCommand();
  else if(button.id==='guide-button')$('guide-dialog').showModal();
}

load();
renderTemplateOptions();
applyValues();
render();
document.addEventListener('input',onInput);
document.addEventListener('change',onChange);
document.addEventListener('click',onClick);
// Second guard against browser form restoration (autocomplete="off" is the first): pageshow comes after
// any restored values, and on a back/forward visit, so every control is set from the state once more.
window.addEventListener('pageshow',()=>{applyValues();render();});
// The line under the button stays while the toast goes.
if(!storage){$('save-state').textContent='이 브라우저에서는 저장할 수 없습니다';notify('이 브라우저에서는 설정을 저장할 수 없습니다.');}
