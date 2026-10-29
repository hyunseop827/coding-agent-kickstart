import {STAGE1_STORAGE_KEY,AGENT_IDS,OS_CHOICES,CLI_CHOICES,CLI_LABELS,OS_LABELS,CLAUDE_MODEL_ALIASES,createStage1Blank,normalizeStage1State,validateStage1,resolveStage1,folderNameError} from './stage1-config.mjs';
import {STAGE1_TEMPLATES,documentSummary} from './stage1-templates.mjs';
import {buildStage1Files,buildStage1Zip,listStage1Paths} from './stage1-package.mjs';

/** Stage-1 page controller (docs/STAGE1_DESIGN.md 8). Controls are found by id and events are
 * delegated to the document, so a render never replaces a form control: agent slots, panes and
 * cards are shown or hidden in place, and hidden slots keep their text. The state is saved under
 * STAGE1_STORAGE_KEY only; the stage-2 keys (workflow-studio.config.v1/v2) are never read, written
 * or removed. */
const UNREADABLE_KEY=STAGE1_STORAGE_KEY+'.unreadable';
// An unreadable value goes to the first of .unreadable, .unreadable.2 … .unreadable.9 that is free
// (or already holds it), so an earlier kept value is never overwritten.
const UNREADABLE_SLOTS=9;
const COMMAND='./workflow';
const $=id=>document.getElementById(id);
const templates=STAGE1_TEMPLATES;
const MAX_IMPORT_BYTES=1024*1024;
const TEXT_TARGETS={'project-context':['project','context'],'common-instructions':['commonInstructions'],
  ...Object.fromEntries(AGENT_IDS.flatMap(id=>[['role-doc-'+id,['agents',id,'roleDocument']]]))};

let state=createStage1Blank(),storage=null,saveBlocked=false,startNotice=null;
// What this page last read from or wrote to STAGE1_STORAGE_KEY. Another tab that writes the key makes
// this page stale: it stops saving, so its older settings never overwrite the other tab's newer ones.
let lastStored=null,staleTab=false;
let showValidation=false,shownErrors=null,invalidControls=[],alertCount=0,toastTimer,importTarget=null,lastDownload=null,previewFiles=[],renderedTemplate,renderedTree=null;
const templateRadios=[],treeFolders=new Map();
// 모델 select: CLI 기본값 (''), the aliases of the agent's CLI, and 직접 입력… (CUSTOM_MODEL, which no model ID can be:
// an ID starts with a letter or digit). Which one shows follows the state's model text; customModel only remembers,
// for this page, that 직접 입력… was picked while the text is still empty or an alias. customText is the text of the
// model ID field, kept apart from the select: the keyboard steps a closed select through its options one change at a
// time, so passing an alias must not wipe a typed ID, and arriving at 직접 입력… brings back that ID (or nothing), never
// the alias passed last. The state and the ZIP never see either.
const CUSTOM_MODEL='_custom',MODEL_ALIASES={claude:CLAUDE_MODEL_ALIASES,codex:[]};
const customModel=Object.fromEntries(AGENT_IDS.map(id=>[id,false])),customText=Object.fromEntries(AGENT_IDS.map(id=>[id,''])),modelOptions=Object.fromEntries(AGENT_IDS.map(id=>[id,null]));

/** Keeps `raw` under a free .unreadable key (or the one that already holds it); false when it could not be kept. */
function keepUnreadable(raw){
  for(let slot=1;slot<=UNREADABLE_SLOTS;slot++){
    const key=slot===1?UNREADABLE_KEY:`${UNREADABLE_KEY}.${slot}`;
    let kept;
    try{kept=storage.getItem(key);}catch{return false;}
    if(kept===raw)return true;
    if(kept!==null)continue;
    try{storage.setItem(key,raw);return true;}catch{return false;}
  }
  return false;
}
function load(){
  try{storage=window.localStorage;}catch{storage=null;}
  let raw=null;
  try{if(storage)raw=storage.getItem(STAGE1_STORAGE_KEY);}catch{storage=null;}
  if(!storage){startNotice='이 브라우저에서는 설정을 저장할 수 없습니다.';return;}
  lastStored=raw;
  if(raw===null)return;
  try{state=normalizeStage1State(JSON.parse(raw));return;}catch{state=createStage1Blank();}
  // Keep what could not be read before anything overwrites it.
  if(!keepUnreadable(raw)){saveBlocked=true;startNotice='저장된 설정을 읽지 못했습니다. 그 내용을 지키려고 이 화면의 설정은 저장하지 않습니다.';return;}
  try{storage.removeItem(STAGE1_STORAGE_KEY);lastStored=null;}catch{}
  startNotice='저장된 설정을 읽지 못해 새로 시작합니다. 이전 내용은 따로 보관했습니다.';
}

// Live regions (#save-state, #announcer) are written only when their text changes.
function setText(element,text){if(element.textContent!==text)element.textContent=text;}
/** The status line when this page does not save at all; false when it can save. */
function showNoSaveState(){
  if(saveBlocked)setText($('save-state'),'저장하지 않음 · 읽지 못한 설정을 보관 중');
  else if(!storage)setText($('save-state'),'이 브라우저에서는 저장할 수 없습니다');
  else if(staleTab)setText($('save-state'),'저장하지 않음 · 다른 탭에서 설정이 바뀌었습니다(새로 고치면 불러옵니다)');
  else return false;
  return true;
}
/** True (and the page says so once) when another tab wrote other settings since this page read or wrote them.
 * A removed key holds nothing to lose, so this page may write it again. */
function checkStale(){
  if(staleTab)return true;
  if(!storage||saveBlocked)return false;
  let current;
  try{current=storage.getItem(STAGE1_STORAGE_KEY);}catch{return false;}
  if(current===null||current===lastStored)return false;
  staleTab=true;
  showNoSaveState();
  notify('다른 탭에서 설정이 바뀌었습니다. 이 탭의 변경은 저장하지 않습니다. 새로 고치면 그 설정을 불러옵니다.');
  return true;
}
function save(){
  if(showNoSaveState()||checkStale())return;
  const text=JSON.stringify(state);
  try{storage.setItem(STAGE1_STORAGE_KEY,text);lastStored=text;setText($('save-state'),'이 브라우저에 저장됨');}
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
function toast(text){
  const box=$('toast');
  box.textContent=text;box.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{box.hidden=true;},4000);
}
/** The toast is visual only; #announcer says the message once (a new node each time). */
function notify(visual,spoken=visual){
  toast(visual);
  $('announcer').replaceChildren(element('span','',spoken));
}

function selectedTemplate(){
  return state.mode==='template'?templates.find(item=>item?.id===state.templateId)??null:null;
}
/** The agents the page shows in 04 and the download uses (none until the work mode and the count or template are chosen). */
function agentIds(){
  if(state.mode==='custom')return state.agentCount?AGENT_IDS.slice(0,state.agentCount):[];
  const template=selectedTemplate();
  return Array.isArray(template?.agents)?template.agents.map(agent=>agent.id).filter(id=>AGENT_IDS.includes(id)):[];
}
function roleName(id){
  const name=state.mode==='template'?selectedTemplate()?.agents?.find(agent=>agent.id===id)?.roleName:state.agents[id].roleName;
  return typeof name==='string'&&name.trim()?name.trim():'역할 미작성';
}
const folderName=()=>folderNameError(state.project.name)?null:state.project.name;

/** The id of the text control or select for a validateStage1 field; null for the radio groups (os, mode, templateId, agentCount). */
function controlId(field){
  const fixed={'project.name':'project-name','project.context':'project-context','commonInstructions':'common-instructions'}[field];
  if(fixed)return fixed;
  const match=/^agents\.([ABCD])\.(roleName|roleDocument|cli|model)$/.exec(field);
  return match?{roleName:'role-name-',roleDocument:'role-doc-',cli:'cli-',model:'model-'}[match[2]]+match[1]:null;
}
function controlFor(field){
  if(field==='os')return $('os-'+(state.os??'macos'));
  if(field==='mode')return $('mode-template');
  if(field==='agentCount')return $('count-1');
  if(field==='templateId')return templateRadios.find(radio=>radio.checked)??templateRadios[0]??$('mode-custom');
  const id=controlId(field);
  return id?$(id):null;
}
// The inline error under each control or group (`<id>-error`, linked by aria-describedby). The empty template
// list already says what to do, so it has none.
const INLINE_ERRORS=['os-error','project-name-error','project-context-error','mode-error','template-error','count-error',
  ...AGENT_IDS.flatMap(id=>[`role-name-${id}-error`,`role-doc-${id}-error`]),'common-instructions-error',...AGENT_IDS.flatMap(id=>[`cli-${id}-error`,`model-${id}-error`])];
function inlineErrorId(field){
  if(field==='os')return 'os-error';
  if(field==='mode')return 'mode-error';
  if(field==='agentCount')return 'count-error';
  if(field==='templateId')return templates.length?'template-error':null;
  const id=controlId(field),box=id&&id+'-error';
  return INLINE_ERRORS.includes(box)?box:null;
}
/** The text the user typed for a field ('' when nothing): an error on typed text shows before the first press. */
function typedValue(field){
  if(field==='project.name')return state.project.name;
  if(field==='project.context')return state.project.context;
  if(field==='commonInstructions')return state.commonInstructions;
  const match=/^agents\.([ABCD])\.(roleName|roleDocument|model)$/.exec(field);
  return match?state.agents[match[1]][match[2]]:'';
}
const errorsNow=()=>validateStage1(state,{templates});

/** Writes every form value from the state (on start and on pageshow). */
function applyValues(){
  const set=(id,value)=>{const control=$(id);if(control.value!==value)control.value=value;};
  set('project-name',state.project.name);set('project-context',state.project.context);set('common-instructions',state.commonInstructions);
  for(const id of AGENT_IDS){
    const agent=state.agents[id];
    set('role-name-'+id,agent.roleName);set('role-doc-'+id,agent.roleDocument);set('cli-'+id,agent.cli??'');set('model-'+id,agent.model);
  }
}

function renderTemplateOptions(){
  const holder=$('template-options');
  templates.forEach((template,index)=>{
    const label=element('label','template-option'),radio=element('input');
    radio.type='radio';radio.name='template-id';radio.id='template-'+(index+1);radio.value=String(template?.id??'');
    // Like every control in index.html: the browser neither saves nor restores it (renderForm sets it from the state).
    radio.setAttribute('autocomplete','off');
    const count=Array.isArray(template?.agents)?template.agents.length:0;
    label.append(radio,element('span','template-name',String(template?.name??template?.id??'')),element('span','template-meta','담당 '+count+'명'));
    if(typeof template?.description==='string'&&template.description)label.append(element('span','template-description',template.description));
    templateRadios.push(radio);holder.append(label);
  });
}
// A template's documents are long (thousands of characters each), so the detail shows one line per
// document (documentSummary) and keeps the full text folded.
function readonlyText(title,text){
  const box=element('details','readonly-doc');
  box.append(element('summary','',title),element('pre','readonly-block',text));
  return box;
}
function readonlyCard(tag,heading,summary,fullTitle,text){
  const card=element(tag,'readonly-role');
  card.append(element('h3','',heading));
  if(summary)card.append(element('p','readonly-summary',summary));
  card.append(readonlyText(fullTitle,text));
  return card;
}
function renderTemplateDetail(){
  const template=selectedTemplate(),detail=$('template-detail'),key=template?template.id:null;
  detail.hidden=!template;
  if(renderedTemplate===key)return;
  renderedTemplate=key;
  if(!template){detail.replaceChildren();return;}
  // Shipped templates are checked by validateTemplates in npm test; this only reads them. The name and
  // description are already on the chosen option above, so the detail repeats only the name and count.
  const agents=Array.isArray(template.agents)?template.agents:[],text=value=>typeof value==='string'?value:'';
  const parts=[element('p','template-summary',`${text(template.name)} · 담당 ${agents.length}명`)];
  const roles=element('ol','template-roles');
  for(const agent of agents){
    const id=text(agent?.id),body=text(agent?.roleDocument);
    roles.append(readonlyCard('li',`${id} · ${text(agent?.roleName)}`,documentSummary(body),`${id} 역할 문서 전체 보기`,body));
  }
  parts.push(roles);
  const common=text(template.commonInstructions);
  if(common.trim()){
    parts.push(readonlyCard('div','공통 지침',documentSummary(common,{headings:true}),'공통 지침 전체 보기',common));
  }else parts.push(element('p','template-description','공통 지침 없음'));
  detail.replaceChildren(...parts);
}

function renderForm(){
  // Every radio and select has autocomplete="off", so the browser does not restore an old choice after
  // back/forward; they also follow the state on every render (and on pageshow), so the screen and the
  // download cannot disagree.
  for(const os of ['macos','windows','linux'])$('os-'+os).checked=state.os===os;
  $('mode-template').checked=state.mode==='template';$('mode-custom').checked=state.mode==='custom';
  for(const count of [1,2,3,4])$('count-'+count).checked=state.agentCount===count;
  for(const radio of templateRadios)radio.checked=state.mode==='template'&&radio.value===state.templateId;
  for(const id of AGENT_IDS){const cli=$('cli-'+id),value=state.agents[id].cli??'';if(cli.value!==value)cli.value=value;}

  const name=state.project.name;
  setText($('folder-preview-name'),(folderNameError(name)?'프로젝트 이름':name)+'/');

  const template=state.mode==='template',custom=state.mode==='custom';
  $('template-pane').hidden=!template;$('custom-pane').hidden=!custom;
  $('template-empty').hidden=!template||templates.length>0;
  $('template-list').hidden=!template||templates.length===0;
  renderTemplateDetail();
  AGENT_IDS.forEach((id,index)=>{$('role-card-'+id).hidden=!(custom&&index<(state.agentCount??0));});

  const ids=agentIds();
  $('agents-empty').hidden=ids.length>0;
  setText($('agents-empty'),template?'템플릿을 고르면 담당이 표시됩니다.':custom?'담당 에이전트 수를 고르면 담당이 표시됩니다.':'작업 방식을 고르면 담당이 표시됩니다.');
  for(const id of AGENT_IDS){
    $('agent-card-'+id).hidden=!ids.includes(id);
    setText($('agent-role-'+id),roleName(id));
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
  // Without a work mode no agent is shown, whatever count an old save may hold.
  const paths=listStage1Paths(state.mode?state:{...state,agentCount:null},{templates}),key=paths.join('\n');
  setText($('file-count'),paths.length+'개 파일');
  if(key===renderedTree)return;
  renderedTree=key;
  const tree=$('file-tree'),folder=paths[0].split('/')[0],root={children:new Map()};
  // Folders keep the open state the user gave them across renders.
  const expanded=new Map([...treeFolders].map(([path,item])=>[path,item.open]));
  treeFolders.clear();
  for(const path of paths){
    let cursor=root;
    for(const part of path.split('/').slice(1)){
      if(!cursor.children.has(part))cursor.children.set(part,{name:part,children:new Map()});
      cursor=cursor.children.get(part);
    }
  }
  const branch=(parent,prefix)=>{
    const list=element('ul','tree-list');
    for(const child of parent.children.values()){
      const item=element('li');
      if(child.children.size){
        const path=prefix+child.name+'/',folderItem=element('details','tree-folder');
        folderItem.open=expanded.get(path)??true;treeFolders.set(path,folderItem);
        folderItem.append(element('summary','',child.name+'/'),branch(child,path));item.append(folderItem);
      }else item.append(element('span','tree-file',child.name));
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
  const inline=errors.filter(error=>showValidation||typedValue(error.field)!==''),messages=new Map();
  for(const error of inline){const box=inlineErrorId(error.field);if(box)messages.set(box,[...(messages.get(box)??[]),error.message]);}
  for(const id of INLINE_ERRORS){const box=$(id),text=(messages.get(id)??[]).join(' ');box.hidden=!text;setText(box,text);}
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
  if(key==='workflow')return state.mode==='template'?String(selectedTemplate()?.name??'템플릿'):state.mode==='custom'?'직접 작성':'아직';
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
  $('progress-panel').dataset.downloaded=String(downloaded);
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
  setText($('fetch-window'),os!=='macos'?'Windows 기본 터미널':nonAsciiFolder()?'Terminal (폴더 이름에 ASCII 밖 글자)':'./workflow를 실행한 앱 (Terminal · Ghostty)');
  const clis=ids.map(id=>state.agents[id].cli);
  setText($('fetch-agents'),!ids.length?'아직 안 고름':`${ids.length}명 · `+(clis.every(Boolean)?[...new Set(clis)].map(cli=>CLI_LABELS[cli]).join(', '):'CLI 아직 안 고름'));
}

/** What the ZIP holds for the current settings (null while they cannot be downloaded). */
function downloadKey(){
  try{return JSON.stringify(resolveStage1(state,{templates}));}catch{return null;}
}
/** True while the settings are still those of the ZIP last downloaded: a change that alters the ZIP ends it. */
function downloadedNow(){return Boolean(lastDownload)&&downloadKey()===lastDownload.key;}
function renderNextSteps(){
  const os=state.os,folder=folderName()??'프로젝트 이름',ids=agentIds(),windows=os==='windows',mac=os==='macos';
  // "<file> 을 내려받았습니다" only while the settings are still those of that ZIP; the steps below always
  // follow the current settings, so after a change they would describe a different ZIP.
  const done=$('next-steps-done'),current=downloadedNow();
  done.hidden=!current;
  if(current)setParts(done,[{code:lastDownload.fileName},'을 내려받았습니다. 아래 순서로 시작하세요.']);
  // The next thing to do once the ZIP is in hand.
  $('next-steps').dataset.next=String(current);
  $('next-steps-badge').hidden=!current;
  setText($('next-steps-os'),os?OS_LABELS[os]+'에서 이렇게 시작합니다.':'개발 OS를 고르면 그 OS에 맞는 방법이 보입니다.');
  setParts($('step-unzip'),windows?['받은 ',{code:folder+'.zip'},'을 탐색기에서 "압축 풀기"로 풉니다.']
    :mac?['받은 ',{code:folder+'.zip'},'을 Finder에서 더블클릭해 압축을 풉니다.']:['받은 ',{code:folder+'.zip'},'의 압축을 풉니다.']);
  // "터미널에서 열기" comes with Windows Terminal (Windows 11); the address bar works on Windows 10 too.
  setParts($('step-open'),windows?['압축을 풀면 생긴 ',{code:folder},' 폴더(',{code:'workflow.cmd'},'가 들어 있는 안쪽 폴더)를 탐색기에서 열고, 빈 곳을 오른쪽 클릭해 "터미널에서 열기"를 고르거나 주소 표시줄에 ',{code:'powershell'},'을 입력하고 Enter를 누릅니다.']
    :mac?['Terminal이나 Ghostty를 열고 압축을 풀면 생긴 ',{code:folder},' 폴더로 이동합니다. ',{code:'cd '},'(끝에 공백)를 입력하고 폴더를 그 창에 끌어다 놓은 뒤 Return을 누르면 됩니다.']
    :['압축을 풀면 생긴 ',{code:folder},' 폴더에서 터미널을 엽니다.']);
  $('step-run-cmd').hidden=!windows;
  setParts($('step-checks'),ids.length===1
    ?['처음에는 Git 저장소로 만들지(',{code:'git init'},') 묻습니다. 프로젝트 설명이 비어 있으면 A 담당이 창에서 먼저 정리합니다.']
    :['처음에는 Git 저장소로 만들지(',{code:'git init'},') 묻고, 프로젝트 설명이 비어 있으면 누구와 정리할지 묻습니다.']);
  const count=ids.length?ids.length+'개':'담당 에이전트 수만큼';
  // macOS opens them in the app ./workflow runs in (Ghostty, otherwise Terminal); Ghostty asks before each one.
  // A path with non-ASCII text opens Terminal even from Ghostty, as the launcher does: known here for the
  // folder name, not for the folders it is unpacked under.
  const app=!mac?'':nonAsciiFolder()?'(폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal 창)'
    :'(Ghostty에서 실행하면 Ghostty 창이나 탭. 창마다 실행해도 되는지 물으면 Allow. 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal 창)';
  setText($('step-windows'),`새 ${mac?'Terminal ':windows?'터미널 ':''}창이 ${count} 열리고${app}, 각 담당이 설정한 CLI로 자기 문서를 읽고 시작합니다. CLI가 폴더 신뢰나 로그인을 물으면 그 창에서 답하세요. Claude Code는 신뢰 화면의 기본 선택이 No, exit이니 화살표로 Yes, I trust this folder를 고르세요.`);
}

function render(){
  renderForm();
  renderTree();
  const errors=errorsNow(),downloaded=downloadedNow();
  renderValidation(errors,downloaded);
  renderProgress(errors,downloaded);
  renderFetch();
  renderNextSteps();
}
function changed(){save();render();}

function focusControl(control){
  if(!control)return;
  for(let parent=control.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS'&&!parent.open)parent.open=true;
  control.focus();
  control.scrollIntoView?.({block:'center'});
}
/** Shows the list of what is missing, announces its size once and moves to the first control.
 * Returns true when something is missing. */
function showMissing(){
  const errors=errorsNow();
  if(!errors.length)return false;
  showValidation=true;render();
  // Some are wrong values rather than missing ones, so the count is of items to check.
  $('validation-alert').replaceChildren(element('span','',`확인이 필요한 항목이 ${errors.length}개 있습니다.`));
  alertCount=errors.length;
  focusControl(controlFor(errors[0].field));
  return true;
}

function download(){
  const button=$('download-zip');
  if(showMissing())return;
  let zip;
  try{zip=buildStage1Zip(state,{templates});}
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
    button.classList.toggle('active',position===index);
    if(position===index)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
  }
}
function openPreview(){
  if(showMissing())return;
  try{previewFiles=buildStage1Files(state,{templates});}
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
  if(!file||!TEXT_TARGETS[target])return;
  if(file.size>MAX_IMPORT_BYTES){notify('파일은 1MB 이하로 골라 주세요.');return;}
  let text;
  try{text=await file.text();}catch{notify('파일을 읽지 못했습니다.');return;}
  // As a textarea keeps it (its value turns CRLF and CR into LF), so the state, the screen and the ZIP agree.
  text=text.replace(/\r\n?/g,'\n');
  const path=TEXT_TARGETS[target];
  let holder=state;
  for(const key of path.slice(0,-1))holder=holder[key];
  holder[path.at(-1)]=text;
  $(target).value=text;
  changed();
  notify(`${file.name} 내용을 불러왔습니다.`);
  $(target).focus();
}

const INPUTS={'project-name':value=>{state.project.name=value;},'project-context':value=>{state.project.context=value;},'common-instructions':value=>{state.commonInstructions=value;},
  ...Object.fromEntries(AGENT_IDS.flatMap(id=>[
    ['role-name-'+id,value=>{state.agents[id].roleName=value;}],
    ['role-doc-'+id,value=>{state.agents[id].roleDocument=value;}],
    ['model-'+id,value=>{state.agents[id].model=value;}],
  ]))};

function onInput(event){
  const target=event.target,apply=INPUTS[target?.id];
  if(!apply)return;
  // Typed into the model ID field: it stays shown even when the text becomes an alias or empty.
  if(/^model-[ABCD]$/.test(target.id)){customModel[target.id.at(-1)]=true;customText[target.id.at(-1)]=target.value;}
  apply(target.value);changed();
}
function onChange(event){
  const target=event.target;
  if(target?.id==='text-file'){importFile(target);return;}
  if(target?.type==='radio'&&!target.checked)return;
  if(target?.name==='target-os'&&OS_CHOICES.includes(target.value))state.os=target.value;
  else if(target?.name==='workflow-mode'&&['template','custom'].includes(target.value))state.mode=target.value;
  else if(target?.name==='agent-count'&&['1','2','3','4'].includes(target.value))state.agentCount=Number(target.value);
  else if(target?.name==='template-id'){state.mode='template';state.templateId=target.value;}
  // The empty first option (CLI 고르기) takes the choice back.
  else if(/^cli-[ABCD]$/.test(target?.id??'')&&(CLI_CHOICES.includes(target.value)||target.value===''))state.agents[target.id.at(-1)].cli=target.value||null;
  // 직접 입력… makes the field's own text (customText) the model and shows the field; CLI 기본값 or an alias is the model
  // text itself and leaves the hidden field as it is.
  else if(/^model-choice-[ABCD]$/.test(target?.id??'')){
    const id=target.id.at(-1),aliases=MODEL_ALIASES[state.agents[id].cli]??[];
    if(target.value===CUSTOM_MODEL){customModel[id]=true;state.agents[id].model=customText[id];}
    else if(target.value===''||aliases.includes(target.value)){customModel[id]=false;state.agents[id].model=target.value;}
    else return;
  }
  else return;
  changed();
}
function onClick(event){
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

/** Marks 설정 진행 as pinned while it is stuck under the top bar, moved off its place at the top of the column (where
 * it does not stick it never moves off it); only then does style.css draw the wallpaper strip between the bar and the
 * window. A page without layout has nothing to measure. */
function markPinned(){
  const panel=$('progress-panel'),column=panel.parentElement;
  if(!column?.getBoundingClientRect)return;
  const stuck=String(panel.getBoundingClientRect().top-column.getBoundingClientRect().top>0.5);
  if(panel.dataset.pinned!==stuck)panel.dataset.pinned=stuck;
}

load();
renderTemplateOptions();
applyValues();
render();
// From the start, not only after the first change: the line under the button stays while the toast goes.
showNoSaveState();
document.addEventListener('input',onInput);
document.addEventListener('change',onChange);
document.addEventListener('click',onClick);
markPinned();
window.addEventListener('scroll',markPinned,{passive:true});
window.addEventListener('resize',markPinned);
// Second guard against browser form restoration (autocomplete="off" is the first): pageshow comes after
// any restored values, and on a back/forward visit, so every control is set from the state once more.
window.addEventListener('pageshow',()=>{applyValues();render();checkStale();});
// Another tab saved settings: this page stops saving (see checkStale). pageshow checks again after a
// back/forward visit, when such an event may have come while the page was away.
window.addEventListener('storage',event=>{if(event.key===STAGE1_STORAGE_KEY||event.key===null)checkStale();});
if(startNotice)notify(startNotice);
