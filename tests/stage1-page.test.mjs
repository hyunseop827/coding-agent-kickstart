import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STAGE1_STORAGE_KEY,CONTEXT_MARKER,AGENT_IDS,CLAUDE_MODEL_ALIASES,createStage1Defaults,validateStage1,resolveStage1} from '../web/stage1-config.mjs';
import {buildStage1Files} from '../web/stage1-package.mjs';

// The stage-1 page (web/index.html + web/stage1-app.mjs, docs/STAGE1_DESIGN.md 8): static checks on the
// markup, then the controller against a small in-memory DOM built from the page's own ids (an id the
// controller asks for that the page does not have fails the test). No browser or server is used; the
// browser flow is in e2e/generator.test.mjs.
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const KEY=STAGE1_STORAGE_KEY,UNREADABLE=KEY+'.unreadable';
const V1='workflow-studio.config.v1',V2='workflow-studio.config.v2';
const at=id=>{const index=html.indexOf(`id="${id}"`);assert.ok(index>=0,'missing id '+id);return index;};
const visibleText=source=>source.replace(/<script\b[\s\S]*?<\/script>/g,'').replace(/<[^>]+>/g,' ').replace(/&[a-z]+;/g,' ');

/** The control the page uses for a validateStage1 field (same mapping as stage1-app.mjs). */
function controlId(field){
  if(field==='os')return 'os-macos';
  const fixed={'project.name':'project-name','project.context':'project-context','commonInstructions':'common-instructions','templateId':'mode-template'}[field];
  if(fixed)return fixed;
  const match=/^agents\.([ABCD])\.(roleName|roleDocument|cli|model)$/.exec(field);
  assert.ok(match,field);
  return {roleName:'role-name-',roleDocument:'role-doc-',cli:'cli-',model:'model-'}[match[2]]+match[1];
}

test('the page has the stage-1 sections in order and every control the controller uses',()=>{
  assert.match(html,/^<!doctype html>\r?\n<html lang="ko">/);
  const sections=['os-section','project-section','workflow-section','agents-section','file-tree','download-zip','next-steps'].map(at);
  assert.deepEqual(sections,[...sections].sort((a,b)=>a-b),'01 OS → 02 프로젝트 → 03 작업 방식 → 04 담당 설정 → 파일·다운로드 → 시작 안내');
  for(const [id,heading] of [['os-heading','01</span>개발 OS'],['project-heading','02</span>프로젝트'],['workflow-heading','03</span>작업 방식'],['agents-heading','04</span>담당 설정']])
    assert.ok(html.slice(at(id),at(id)+80).includes(heading),id);
  for(const id of ['guide-button','builder-workspace','os-macos','os-windows','os-linux','project-name','folder-preview','folder-preview-name','project-name-error','project-context',
    'mode-template','mode-custom','template-pane','template-empty','template-list','template-options','template-detail','custom-pane','count-1','count-2','count-3','common-instructions',
    ...AGENT_IDS.flatMap(id=>['role-card-'+id,'role-name-'+id,'role-doc-'+id,'agent-card-'+id,'agent-role-'+id,'cli-'+id,'model-'+id,'model-help-'+id]),
    'agents-empty','claude-model-aliases','preview-package','file-count','draft-state','validation-errors','validation-alert','save-state','next-steps-done','next-steps-os',
    'os-error','project-context-error','template-error','common-instructions-error',...AGENT_IDS.flatMap(id=>[`role-name-${id}-error`,`role-doc-${id}-error`,`model-${id}-error`]),
    'step-unzip','step-open','step-run','step-run-cmd','step-checks','step-windows','copy-command','toast','announcer','guide-dialog','preview-dialog','preview-files','preview-filename','preview-text','text-file'])at(id);
  // OS: macOS and Windows to choose from, Linux shown but disabled, and nothing chosen by default.
  assert.match(html,/<input type="radio" autocomplete="off" name="target-os" id="os-macos" value="macos">macOS<\/label>/);
  assert.match(html,/<input type="radio" autocomplete="off" name="target-os" id="os-windows" value="windows">Windows<\/label>/);
  assert.match(html,/<input type="radio" autocomplete="off" name="target-os" id="os-linux" value="linux" disabled>Linux <span class="soon-badge">준비 중<\/span>/);
  assert.doesNotMatch(html,/\schecked[\s>=]/,'radios are checked from the saved state by the controller only');
  assert.match(html,/<p id="template-empty"[^>]*>등록된 템플릿이 아직 없습니다\. 직접 작성을 선택하세요\.<\/p>/);
  for(const id of AGENT_IDS){
    // No maxlength: it counts UTF-16 units and would cut a valid name of 40 characters with emoji (roleNameError counts code points).
    assert.match(html,new RegExp(`<input id="role-name-${id}" autocomplete="off" placeholder="[^"]+" aria-describedby="role-name-${id}-error">`));
    assert.match(html,new RegExp(`<select id="cli-${id}" autocomplete="off"><option value="claude">Claude Code</option><option value="codex">Codex</option></select>`));
    // 선택 (optional) sits outside the label, like 프로젝트 설명 and 공통 지침: the field is named "A 담당 모델".
    assert.ok(html.includes(`<label for="model-${id}"><span class="sr-only">${id} 담당 </span>모델</label><span class="optional">선택</span>`),'model label '+id);
    assert.match(html,new RegExp(`<input id="model-${id}"[^>]*placeholder="비워 두면 CLI 기본 모델"`));
  }
  // The browser neither saves nor restores a radio or select (back/forward would show an old choice the
  // state does not have); text fields already say so. The controller also sets them from the state.
  for(const [tag] of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g))if(!/type="file"/.test(tag))assert.match(tag,/\sautocomplete="off"/,tag);
  // Each inline error is linked to its control, so the error is read with the field.
  for(const [control,error] of [['project-name','project-name-error'],['project-context','project-context-error'],['common-instructions','common-instructions-error'],
    ...AGENT_IDS.flatMap(id=>[[`role-name-${id}`,`role-name-${id}-error`],[`role-doc-${id}`,`role-doc-${id}-error`],[`model-${id}`,`model-${id}-error`]])]){
    const tag=new RegExp(`<(?:input|textarea) id="${control}"[^>]*>`).exec(html)[0];
    assert.match(/aria-describedby="([^"]+)"/.exec(tag)[1],new RegExp(`(?:^| )${error}(?: |$)`),control);
    assert.ok(at(error)>at(control),error+' follows its control');
  }
  assert.match(html,/<fieldset class="choice-group" aria-describedby="os-help os-error">/);
  assert.match(html,/<fieldset id="template-list"[^>]*aria-describedby="template-error"/);
  assert.match(html,/<datalist id="claude-model-aliases"><option value="sonnet"><\/option><option value="opus"><\/option><option value="haiku"><\/option><\/datalist>/);
  assert.match(html,/<code>\.\/workflow<\/code><button type="button" id="copy-command"/);
  // Native dialogs named by their headings (Escape closes them).
  assert.match(html,/<dialog id="guide-dialog" aria-labelledby="guide-dialog-title">/);
  assert.match(html,/<dialog id="preview-dialog" class="preview-dialog" aria-labelledby="preview-dialog-title">/);
});

test('the terminal decorations are hidden from screen readers, every drawn mark has empty alternative text, and the cursor stops blinking (docs/UI_THEME.md)',()=>{
  const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');
  for(const tag of ['<div class="term-titlebar" aria-hidden="true">','<p class="prompt-line" aria-hidden="true">','<pre class="tildes" aria-hidden="true">',
    '<span class="sl sl-mode" aria-hidden="true">','<span class="sl sl-branch" aria-hidden="true">','<span class="sl sl-enc" aria-hidden="true">'])assert.ok(html.includes(tag),tag);
  assert.equal((html.match(/<span class="sl sl-text">/g)??[]).length,2,'the two footer sentences stay readable');
  assert.equal((html.match(/<span class="heading-note" aria-hidden="true"># /g)??[]).length,4,'one comment per section heading');
  // A plain content value is the fallback for browsers without alternative text; the next declaration repeats it with "/""".
  const contents=[...css.matchAll(/[{;]content:([^;}]+)/g)].map(match=>match[1]);
  contents.forEach((value,index)=>{
    if(value==='""')return;
    if(value.endsWith('/""'))assert.equal(contents[index-1]+'/""',value,`content:${value} has no plain fallback before it`);
    else assert.equal(contents[index+1],value+'/""',`content:${value} has no empty alternative text`);
  });
  // A CSS escape eats one following space, so an icon needs two to keep a space before the text.
  assert.doesNotMatch(css,/content:"\\[0-9a-f]{4,6} "[;/]/i,'an icon escape followed by a single space');
  // The start guide numbers are real list markers, so screen readers say them.
  assert.match(css,/@counter-style shell\{system:extends decimal;prefix:"\[";suffix:"\] "\}/);
  assert.match(css,/\.next-steps-list\{list-style:shell;/);
  // The one animation runs 1.1s × 4 = 4.4s, under the five seconds of WCAG 2.2.2, and none with reduced motion.
  assert.deepEqual(css.match(/animation[a-z-]*:[^;}]+/g),['animation:blink 1.1s steps(1) 4','animation:none']);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{[^\n]*\.intro h1::after\{animation:none\}/);
});

test('the page controls follow the order of validateStage1, so the missing-input list and focus move in screen order',()=>{
  const state=createStage1Defaults();
  Object.assign(state,{agentCount:4,project:{name:'',context:CONTEXT_MARKER},commonInstructions:'x'.repeat(5001)});
  for(const id of AGENT_IDS)state.agents[id].model='bad model';
  const fields=validateStage1(state).map(error=>error.field);
  assert.deepEqual(fields,['os','project.name','project.context',...AGENT_IDS.flatMap(id=>[`agents.${id}.roleName`,`agents.${id}.roleDocument`]),'commonInstructions',...AGENT_IDS.map(id=>`agents.${id}.model`)]);
  const positions=fields.map(field=>at(controlId(field)));
  assert.deepEqual(positions,[...positions].sort((a,b)=>a-b),fields.join(' '));
  for(const id of AGENT_IDS)assert.ok(at('cli-'+id)<at('model-'+id)&&at('model-'+id)<(AGENT_IDS[AGENT_IDS.indexOf(id)+1]?at('cli-'+AGENT_IDS[AGENT_IDS.indexOf(id)+1]):Infinity));
});

test('the page loads only theme.js, its stylesheet and stage1-app.mjs, inside the site policy, and says nothing about the stage-2 start',()=>{
  const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.deepEqual(scripts.map(([,attributes,body])=>[attributes.trim(),body]),[['src="./theme.js"',''],['type="module" src="./stage1-app.mjs"','']]);
  assert.deepEqual([...html.matchAll(/<link\b[^>]*>/g)].map(([tag])=>tag),['<link rel="icon" href="data:,">','<link rel="stylesheet" href="./style.css">']);
  assert.doesNotMatch(html,/<style\b|\sstyle=|\son[a-z]+=|javascript:/i);
  assert.doesNotMatch(html,/[/"]app\.mjs"|package\.mjs|records\.mjs|connection\.css|-template\.mjs/);
  const text=visibleText(html),description=/<meta name="description" content="([^"]+)">/.exec(html)[1];
  for(const source of [text,description,html]){
    assert.doesNotMatch(source,/node workflow\.mjs|workflow\.mjs|Node\.js|\bnode\b/i);
    assert.doesNotMatch(source,/Windows Terminal|웹 기록|작업 현황|자동 인계|대시보드/);
  }
  assert.match(description,/\.\/workflow/);
  assert.match(description,/가제/);
  const guide=/<dialog id="guide-dialog"[\s\S]*?<\/dialog>/.exec(html)[0];
  assert.match(guide,/<pre>\.\/workflow<\/pre>/);
  assert.match(guide,/cmd\(명령 프롬프트\)에서는 <code>workflow<\/code>/);
  assert.match(guide,/Claude Code는 신뢰 화면의 기본 선택이 No, exit이니 화살표로 Yes, I trust this folder를 고르세요\./);
});

class FakeElement{
  constructor(page,tag,attributes={}){
    Object.assign(this,{page,tagName:tag.toUpperCase(),children:[],parentElement:null,dataset:{},attributes:{},ownText:'',value:'',checked:false,open:false,className:''});
    this.id=attributes.id??'';this.type=attributes.type??'';this.name=attributes.name??'';
    if(attributes.value!==undefined)this.value=attributes.value;
    this.hidden='hidden' in attributes;this.disabled='disabled' in attributes;
    this.classList={toggle:(name,on)=>{this.className=on?name:'';},add(){},remove(){}};
  }
  get textContent(){return this.children.length?this.children.map(child=>child.textContent).join(''):this.ownText;}
  set textContent(text){this.children=[];this.ownText=String(text);}
  get firstChild(){return this.children[0]??null;}
  append(...nodes){for(const node of nodes){if(node instanceof FakeElement)node.parentElement=this;this.children.push(node);}}
  replaceChildren(...nodes){this.children=[];this.ownText='';this.append(...nodes);}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(node=>node!==this);this.parentElement=null;}
  setAttribute(name,value){this.attributes[name]=String(value);}
  getAttribute(name){return this.attributes[name]??null;}
  removeAttribute(name){delete this.attributes[name];}
  closest(selector){for(let node=this;node;node=node.parentElement)if(node.tagName===selector.toUpperCase())return node;return null;}
  focus(){this.page.document.activeElement=this;}
  click(){this.page.clicks.push(this);}
  scrollIntoView(){}
  showModal(){this.open=true;}
  close(){this.open=false;}
}

/** The page's elements by id, typed from the markup. */
function pageElements(page){
  const elements=new Map();
  for(const [,tag,attributes] of html.matchAll(/<([a-z]+)\b([^>]*\bid="[^"]+"[^>]*)>/g)){
    const parsed=Object.fromEntries([...attributes.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)].map(([,name,value])=>[name,value??'']));
    elements.set(parsed.id,new FakeElement(page,tag,parsed));
  }
  return elements;
}

let scenario=0;
/** Opens stage1-app.mjs on a fake page. `storage` is a Map of the browser storage; `failing` names keys
 * whose setItem throws; `blocked` makes the localStorage accessor throw; `readFails` makes getItem throw. */
async function openPage(t,{stored={},failing=[],blocked=false,readFails=false}={}){
  const page={clicks:[],downloads:[],writes:[],clipboard:[],listeners:{},windowListeners:{}};
  const storage=new Map(Object.entries(stored)),elements=pageElements(page);
  const localStorage={
    getItem:key=>{if(readFails)throw new Error('SecurityError');return storage.has(key)?storage.get(key):null;},
    setItem:(key,value)=>{page.writes.push(['set',key]);if(failing.includes(key))throw new Error('QuotaExceededError');storage.set(key,String(value));},
    removeItem:key=>{page.writes.push(['remove',key]);storage.delete(key);},
  };
  page.document={
    activeElement:null,body:new FakeElement(page,'body'),
    getElementById:id=>{assert.ok(elements.has(id),'the page has no element with id '+id);return elements.get(id);},
    createElement:tag=>new FakeElement(page,tag),
    createTextNode:text=>({textContent:String(text)}),
    addEventListener:(type,listener)=>{(page.listeners[type]??=[]).push(listener);},
  };
  const window={addEventListener:(type,listener)=>{(page.windowListeners[type]??=[]).push(listener);}};
  Object.defineProperty(window,'localStorage',{get(){if(blocked)throw new Error('SecurityError');return localStorage;}});
  const originals=Object.fromEntries(['document','window','navigator','setTimeout'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const createObjectURL=URL.createObjectURL,revokeObjectURL=URL.revokeObjectURL,nativeTimeout=globalThis.setTimeout;
  const define=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  define('document',page.document);define('window',window);
  define('navigator',{clipboard:{writeText:async text=>{page.clipboard.push(text);}}});
  define('setTimeout',(callback,ms,...args)=>{const timer=nativeTimeout(callback,ms,...args);timer.unref?.();return timer;});
  URL.createObjectURL=blob=>{page.downloads.push(blob);return 'blob:fixture-'+page.downloads.length;};
  URL.revokeObjectURL=()=>{};
  t.after(()=>{
    for(const [name,descriptor] of Object.entries(originals)){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
    URL.createObjectURL=createObjectURL;URL.revokeObjectURL=revokeObjectURL;
  });
  await import(`../web/stage1-app.mjs?page=${++scenario}`);
  const $=id=>page.document.getElementById(id);
  const fire=async(type,target)=>{for(const listener of page.listeners[type]??[])await listener({target});for(let i=0;i<5;i++)await Promise.resolve();};
  const type=(id,value)=>{$(id).value=value;return fire('input',$(id));};
  const choose=id=>{$(id).checked=true;return fire('change',$(id));};
  const select=(id,value)=>{$(id).value=value;return fire('change',$(id));};
  const click=id=>fire('click',$(id));
  // The browser's pageshow (after load, and on a back/forward visit).
  const pageshow=persisted=>{for(const listener of page.windowListeners.pageshow??[])listener({persisted});};
  // Another tab writing the shared storage: the value changes, then this page gets a storage event.
  const otherTab=(key,value,{event=true}={})=>{if(value===null)storage.delete(key);else storage.set(key,value);if(event)for(const listener of page.windowListeners.storage??[])listener({key});};
  // 파일 불러오기 for `target` with a file whose text is `text`.
  const importText=async(target,text,name='file.md')=>{
    const button=new FakeElement(page,'button');button.dataset.importTarget=target;
    await fire('click',button);
    $('text-file').files=[{name,size:text.length,text:async()=>text}];
    await fire('change',$('text-file'));
    for(let i=0;i<20;i++)await Promise.resolve();
  };
  return {...page,storage,$,fire,type,choose,select,click,pageshow,otherTab,importText,saved:()=>JSON.parse(storage.get(KEY))};
}
const STAGE_TWO={[V1]:'{"schemaVersion":1,"stage":"two"}',[V2]:'{"schemaVersion":2,"stage":"two"}'};
function assertStageTwoUntouched(page){
  assert.equal(page.storage.get(V1),STAGE_TWO[V1]);
  assert.equal(page.storage.get(V2),STAGE_TWO[V2]);
  assert.deepEqual(page.writes.filter(([,key])=>key!==KEY&&key!==UNREADABLE&&!/^workflow-studio\.stage1\.v1\.unreadable\.[2-9]$/.test(key)),[],'only the stage-1 keys are written');
}
const listText=page=>page.$('validation-errors').children[0]?.children.map(item=>item.textContent)??[];

test('a first visit opens the defaults without writing, and each change is saved under the stage-1 key only',async t=>{
  const page=await openPage(t,{stored:STAGE_TWO});
  assert.deepEqual(page.writes,[],'opening the page writes nothing');
  for(const id of ['os-macos','os-windows','os-linux','mode-template','count-1','count-3','count-4'])assert.equal(page.$(id).checked,false,id);
  for(const id of ['mode-custom','count-2'])assert.equal(page.$(id).checked,true,id);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[false,false,true,true]);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('role-card-'+id).hidden),[false,false,true,true]);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('cli-'+id).value),['claude','codex','claude','codex']);
  assert.equal(page.$('template-pane').hidden,true);
  assert.equal(page.$('file-count').textContent,'10개 파일');
  assert.equal(page.$('draft-state').textContent,'작성 중');
  assert.equal(page.$('validation-errors').hidden,true,'the list waits for the first download attempt');

  await page.choose('os-windows');
  await page.type('project-name','내 앱');
  await page.type('role-name-A','설계');
  await page.select('cli-B','claude');
  assert.equal(page.$('save-state').textContent,'이 브라우저에 저장됨');
  const saved=page.saved();
  assert.equal(saved.os,'windows');assert.equal(saved.project.name,'내 앱');assert.equal(saved.agents.A.roleName,'설계');assert.equal(saved.agents.B.cli,'claude');
  assert.equal(page.$('folder-preview-name').textContent,'내 앱/');
  assert.equal(page.$('agent-role-A').textContent,'설계');
  assert.equal(page.$('agent-role-B').textContent,'역할 미작성');
  assert.equal(page.$('file-count').textContent,'11개 파일','launch.ps1 joins the Windows tree');
  assert.equal(page.$('file-tree').children[0].textContent,'내 앱/','the folder is the tree root, shown once');
  assert.equal(page.$('step-run-cmd').hidden,false,'Windows also names workflow for cmd');
  assertStageTwoUntouched(page);
});

test('a saved state comes back with its radios, values and agent slots',async t=>{
  const state=createStage1Defaults();
  Object.assign(state,{os:'macos',project:{name:'앱',context:'설명'},agentCount:4,commonInstructions:'공통'});
  AGENT_IDS.forEach((id,index)=>Object.assign(state.agents[id],{roleName:id+' 역할',roleDocument:id+' 문서',cli:['codex','claude','codex','claude'][index],model:index===1?'opus':''}));
  const page=await openPage(t,{stored:{...STAGE_TWO,[KEY]:JSON.stringify(state)}});
  assert.equal(page.$('os-macos').checked,true);assert.equal(page.$('os-windows').checked,false);
  assert.equal(page.$('count-4').checked,true);assert.equal(page.$('count-2').checked,false);
  assert.equal(page.$('project-name').value,'앱');assert.equal(page.$('project-context').value,'설명');assert.equal(page.$('common-instructions').value,'공통');
  for(const id of AGENT_IDS){
    assert.equal(page.$('role-name-'+id).value,id+' 역할');assert.equal(page.$('role-doc-'+id).value,id+' 문서');
    assert.equal(page.$('agent-card-'+id).hidden,false);
    assert.equal(page.$('model-'+id).getAttribute('list'),state.agents[id].cli==='claude'?'claude-model-aliases':null,'Claude aliases only for Claude Code');
  }
  assert.equal(page.$('model-B').value,'opus');
  assert.equal(page.$('draft-state').textContent,'다운로드 준비 완료');
  assert.deepEqual(page.writes,[]);
  assertStageTwoUntouched(page);
});

test('an unreadable saved state is moved to the .unreadable key before the page starts fresh',async t=>{
  for(const raw of ['{not json','{"format":"workflow-studio.stage1","version":9}','null','[]']){
    const page=await openPage(t,{stored:{...STAGE_TWO,[KEY]:raw}});
    assert.equal(page.storage.get(UNREADABLE),raw,raw);
    assert.equal(page.storage.has(KEY),false,'moved, not copied');
    assert.deepEqual(page.writes,[['set',UNREADABLE],['remove',KEY]]);
    assert.match(page.$('toast').textContent,/읽지 못해 새로 시작합니다/);
    assert.equal(page.$('toast').hidden,false);
    assert.match(page.$('announcer').textContent,/이전 내용은 따로 보관했습니다/);
    assert.equal(page.$('count-2').checked,true,'defaults');
    await page.type('project-name','새 앱');
    assert.equal(page.saved().project.name,'새 앱');
    assert.equal(page.storage.get(UNREADABLE),raw,'the kept copy stays');
    assertStageTwoUntouched(page);
  }
});

test('an earlier kept value is never overwritten: the next unreadable value goes to the next free .unreadable key',async t=>{
  const second=await openPage(t,{stored:{...STAGE_TWO,[KEY]:'second-bad',[UNREADABLE]:'first-bad-backup'}});
  assert.equal(second.storage.get(UNREADABLE),'first-bad-backup','the earlier copy stays');
  assert.equal(second.storage.get(UNREADABLE+'.2'),'second-bad');
  assert.equal(second.storage.has(KEY),false);
  assert.match(second.$('toast').textContent,/이전 내용은 따로 보관했습니다/);
  assertStageTwoUntouched(second);
  // The same value already kept (an earlier move whose removal failed): no second copy.
  const again=await openPage(t,{stored:{[KEY]:'same-bad',[UNREADABLE]:'other',[UNREADABLE+'.2']:'same-bad'}});
  assert.deepEqual(again.writes,[['remove',KEY]]);
  assert.equal(again.storage.has(UNREADABLE+'.3'),false);
  // Every slot taken: nothing is overwritten and the page does not save, as when the copy cannot be written.
  const slots=Object.fromEntries([UNREADABLE,...[2,3,4,5,6,7,8,9].map(slot=>UNREADABLE+'.'+slot)].map((key,index)=>[key,'kept '+index]));
  const full=await openPage(t,{stored:{...slots,[KEY]:'tenth-bad'}});
  assert.deepEqual(full.writes,[]);
  assert.equal(full.$('save-state').textContent,'저장하지 않음 · 읽지 못한 설정을 보관 중');
  await full.type('project-name','새 앱');
  assert.equal(full.storage.get(KEY),'tenth-bad');
  for(const [key,value] of Object.entries(slots))assert.equal(full.storage.get(key),value,key);
});

test('when the unreadable state cannot be kept, the page does not overwrite it',async t=>{
  const page=await openPage(t,{stored:{...STAGE_TWO,[KEY]:'{broken'},failing:[UNREADABLE]});
  assert.equal(page.storage.get(KEY),'{broken');
  assert.match(page.$('toast').textContent,/저장하지 않습니다/);
  assert.equal(page.$('save-state').textContent,'저장하지 않음 · 읽지 못한 설정을 보관 중','said from the start, not only after the first change');
  await page.type('project-name','새 앱');
  assert.equal(page.storage.get(KEY),'{broken','still the original');
  assert.equal(page.$('save-state').textContent,'저장하지 않음 · 읽지 못한 설정을 보관 중');
  assertStageTwoUntouched(page);
});

test('blocked or full browser storage leaves a working page that says it cannot save',async t=>{
  for(const options of [{blocked:true},{readFails:true}]){
    const page=await openPage(t,options);
    assert.match(page.$('toast').textContent,/저장할 수 없습니다/);
    assert.equal(page.$('save-state').textContent,'이 브라우저에서는 저장할 수 없습니다','the status line says so from the start, not the default');
    assert.deepEqual(page.writes,[]);
  }
  const blocked=await openPage(t,{blocked:true});
  await blocked.type('project-name','앱');
  assert.equal(blocked.$('save-state').textContent,'이 브라우저에서는 저장할 수 없습니다');
  assert.equal(blocked.$('folder-preview-name').textContent,'앱/');
  const full=await openPage(t,{failing:[KEY]});
  // Nothing has failed yet, so the page keeps its own line (the fake DOM holds no markup text, hence '').
  assert.match(html,/<p id="save-state" class="save-state" role="status">이 브라우저에 자동 저장<\/p>/);
  assert.equal(full.$('save-state').textContent,'','the controller leaves the default line');
  await full.type('project-name','앱');
  assert.equal(full.$('save-state').textContent,'저장하지 못했습니다 · 저장 공간을 확인하세요');
});

test('agent count, CLI and mode change the page in place: the same controls, hidden slots keep their text',async t=>{
  const page=await openPage(t);
  const controls=new Map(['role-name-C','role-doc-C','cli-C','model-C','role-name-A'].map(id=>[id,page.$(id)]));
  await page.choose('count-3');
  await page.type('role-name-C','리뷰');
  await page.type('role-doc-C','리뷰 문서');
  page.$('role-name-A').focus();
  await page.choose('count-1');
  assert.deepEqual(AGENT_IDS.map(id=>page.$('role-card-'+id).hidden),[false,true,true,true]);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[false,true,true,true]);
  assert.equal(page.saved().agents.C.roleName,'리뷰','the hidden slot keeps its text');
  assert.equal(page.$('file-count').textContent,'8개 파일','no menu.txt for one agent');
  await page.choose('count-3');
  assert.equal(page.$('role-name-C').value,'리뷰');assert.equal(page.$('role-doc-C').value,'리뷰 문서');
  for(const [id,control] of controls)assert.equal(page.$(id),control,id+' was not replaced');
  await page.select('cli-A','codex');
  assert.equal(page.$('model-A').getAttribute('list'),null);
  await page.select('cli-A','claude');
  assert.equal(page.$('model-A').getAttribute('list'),'claude-model-aliases');
  await page.choose('mode-template');
  assert.equal(page.$('custom-pane').hidden,true);assert.equal(page.$('template-pane').hidden,false);
  assert.equal(page.$('template-empty').hidden,true,'the shipped list has template 1');assert.equal(page.$('template-list').hidden,false);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[true,true,true,true],'no template chosen yet');
  assert.equal(page.$('agents-empty').hidden,false);
  // The template radios are made by the page, so they are found under their holder rather than by id.
  const find=node=>node.id==='template-1'?node:(node.children??[]).map(find).find(Boolean);
  const radio=find(page.$('template-options'));
  assert.equal(radio.value,'design-build-verify');
  radio.checked=true;await page.fire('change',radio);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[false,false,true,true],'template 1 has two agents');
  assert.equal(page.$('file-count').textContent,'10개 파일');
  await page.choose('mode-custom');
  assert.equal(page.$('role-name-C').value,'리뷰');
  assert.equal(page.saved().mode,'custom');
});

test('download lists what is missing in screen order and focuses it, then downloads the ZIP and updates the start guide',async t=>{
  const page=await openPage(t,{stored:STAGE_TWO});
  await page.click('download-zip');
  assert.equal(page.downloads.length,0);
  assert.equal(page.$('validation-errors').hidden,false);
  assert.deepEqual(listText(page),['개발 OS를 선택해주세요.','프로젝트 이름을 입력해주세요.','A 담당 역할 이름을 입력해주세요.','A 담당 역할 문서를 입력해주세요.','B 담당 역할 이름을 입력해주세요.','B 담당 역할 문서를 입력해주세요.']);
  assert.equal(page.document.activeElement,page.$('os-macos'),'01 개발 OS comes first');
  assert.equal(page.$('validation-alert').textContent,'확인이 필요한 항목이 6개 있습니다.');
  assert.equal(page.$('project-name-error').textContent,'프로젝트 이름을 입력해주세요.');
  assert.equal(page.$('project-name').getAttribute('aria-invalid'),'true');
  // Each error also sits under its own control (OS under the group), so the field the focus lands on says what is wrong.
  assert.deepEqual([['os-error','개발 OS를 선택해주세요.'],['role-name-A-error','A 담당 역할 이름을 입력해주세요.'],['role-doc-B-error','B 담당 역할 문서를 입력해주세요.']].map(([id])=>[id,page.$(id).hidden?null:page.$(id).textContent]),
    [['os-error','개발 OS를 선택해주세요.'],['role-name-A-error','A 담당 역할 이름을 입력해주세요.'],['role-doc-B-error','B 담당 역할 문서를 입력해주세요.']]);
  assert.equal(page.$('role-doc-B').getAttribute('aria-invalid'),'true');
  assert.equal(page.$('role-name-C-error').hidden,true,'C is not shown');
  // Once the count is wrong the alert is emptied (not announced) until the next press says it again.
  await page.type('role-name-A','A 역할');
  assert.equal(page.$('validation-alert').textContent,'','no stale "6개" while 5 are listed');
  assert.equal(page.$('role-name-A-error').hidden,true);
  assert.equal(page.$('role-name-A').getAttribute('aria-invalid'),null);
  await page.choose('os-macos');
  await page.type('project-name','a/b');
  await page.click('download-zip');
  assert.equal(page.document.activeElement,page.$('project-name'));
  await page.type('project-name','내 앱');
  assert.equal(page.$('project-name').getAttribute('aria-invalid'),null);
  for(const id of ['A','B']){await page.type('role-name-'+id,id+' 역할');await page.type('role-doc-'+id,id+' 문서');}
  // A wrong value (not a missing one) is said under the field, and the alert counts items to check.
  await page.type('model-B','gpt 5');
  await page.click('download-zip');
  assert.equal(page.downloads.length,0);
  assert.equal(page.document.activeElement,page.$('model-B'));
  assert.equal(page.$('validation-alert').textContent,'확인이 필요한 항목이 1개 있습니다.');
  assert.match(page.$('model-B-error').textContent,/^B 담당 모델 ID가 올바르지 않습니다/);
  assert.equal(page.$('model-B-error').hidden,false);
  assert.equal(page.$('model-B').getAttribute('aria-invalid'),'true');
  await page.type('model-B','');
  assert.equal(page.$('model-B-error').hidden,true);
  assert.equal(page.$('validation-errors').hidden,true);
  assert.equal(page.$('validation-alert').firstChild,null);
  await page.click('download-zip');
  assert.equal(page.downloads.length,1);
  const link=page.clicks.find(item=>item.tagName==='A');
  assert.equal(link.download,'내 앱.zip');
  const bytes=new Uint8Array(await page.downloads[0].arrayBuffer());
  assert.equal(page.downloads[0].type,'application/zip');
  assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);
  const files=buildStage1Files(page.saved());
  assert.ok(files.every(file=>bytes.length>file.content.length));
  assert.deepEqual(resolveStage1(page.saved()).agents.map(agent=>agent.roleName),['A 역할','B 역할']);
  assert.equal(page.document.activeElement,page.$('download-zip'),'focus stays on ZIP 다운로드');
  assert.equal(page.$('next-steps-done').hidden,false);
  assert.equal(page.$('next-steps-done').textContent,'내 앱.zip을 내려받았습니다. 아래 순서로 시작하세요.');
  assert.match(page.$('step-open').textContent,/내 앱 폴더로 이동합니다/);
  // macOS: the windows open in the app ./workflow runs in, Ghostty or else Terminal.
  assert.match(page.$('step-open').textContent,/^Terminal이나 Ghostty를 열고 /);
  // A folder name with Korean opens Terminal even from Ghostty, as the launcher does (Ghostty 1.3.1 cannot run such a file).
  assert.match(page.$('step-windows').textContent,/^새 Terminal 창이 2개 열리고\(폴더 이름에 한글 등 ASCII 밖 글자가 있어 Ghostty에서 실행해도 Terminal 창\), 각 담당이/);
  assert.doesNotMatch(page.$('step-windows').textContent,/Allow|Ghostty 창/);
  assert.equal(page.$('step-run-cmd').hidden,true,'macOS has no cmd step');
  assert.equal(page.$('announcer').textContent,'내 앱.zip을 내려받았습니다. 압축을 풀고 내 앱 폴더의 터미널에서 ./workflow를 실행하세요.');
  assert.equal(page.$('toast').textContent,'ZIP을 내려받았습니다.');
  await page.click('copy-command');
  assert.deepEqual(page.clipboard,['./workflow']);
  await page.click('preview-package');
  assert.equal(page.$('preview-dialog').open,true);
  assert.deepEqual(page.$('preview-files').children.map(button=>button.textContent),files.map(file=>file.path.slice('내 앱/'.length)));
  assert.equal(page.$('preview-filename').textContent,'내 앱/AGENTS.md','the preview opens on the shared work table');
  // Once the settings differ from the ZIP, the line naming it goes (the steps below follow the settings);
  // back to the same settings, it is true again.
  await page.choose('os-windows');
  assert.equal(page.$('next-steps-done').hidden,true,'the macOS ZIP is not what the Windows steps describe');
  assert.match(page.$('step-unzip').textContent,/탐색기/);
  await page.choose('os-macos');
  assert.equal(page.$('next-steps-done').hidden,false);
  await page.type('project-name','다른 이름');
  assert.equal(page.$('next-steps-done').hidden,true);
  // An ASCII folder name: Ghostty opens its own windows or tabs and asks before each; the folders above it may still have Korean.
  await page.type('project-name','my-app');
  assert.match(page.$('step-windows').textContent,/^새 Terminal 창이 2개 열리고\(Ghostty에서 실행하면 Ghostty 창이나 탭\. 창마다 실행해도 되는지 물으면 Allow\. 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal 창\), 각 담당이/);
  // While the name cannot be used the screen does not know it, so it says the general rule.
  await page.type('project-name','');
  assert.match(page.$('step-windows').textContent,/\(Ghostty에서 실행하면 Ghostty 창이나 탭\. .*Ghostty에서도 Terminal 창\)/);
  await page.type('project-name','내 앱');
  await page.type('role-doc-A','바뀐 문서');
  assert.equal(page.$('next-steps-done').hidden,true,'a changed document is not in the ZIP either');
  await page.type('role-doc-A','A 문서');
  await page.choose('count-3');
  assert.equal(page.$('next-steps-done').hidden,true);
  await page.choose('count-2');
  assert.equal(page.$('next-steps-done').hidden,false);
  assertStageTwoUntouched(page);
});

test('an error on typed text shows under its field at once; a missing value waits for the first press',async t=>{
  const page=await openPage(t);
  await page.type('role-name-A','😀'.repeat(40));
  assert.equal(page.$('role-name-A-error').hidden,true,'40 characters (code points) are allowed, emoji included');
  await page.type('role-name-A','😀'.repeat(41));
  assert.equal(page.$('role-name-A-error').textContent,'A 담당 역할 이름은 40자 이하로 입력해주세요.');
  assert.equal(page.$('role-name-A').getAttribute('aria-invalid'),'true');
  assert.equal(page.$('validation-errors').hidden,true,'the list still waits for a press');
  await page.type('project-context','앞 <!-- workflow-studio:context-empty --> 뒤');
  assert.match(page.$('project-context-error').textContent,/빈 설명 표식/);
  await page.type('common-instructions','깨진 \uFFFD');
  assert.match(page.$('common-instructions-error').textContent,/^공통 지침에 깨진 문자/);
  for(const id of ['os-error','role-doc-A-error','role-name-B-error','project-name-error'])assert.equal(page.$(id).hidden,true,id+' (missing) waits');
  await page.type('role-name-A','');
  assert.equal(page.$('role-name-A-error').hidden,true,'emptied: now missing, so it waits too');
  assert.equal(page.$('role-name-A').getAttribute('aria-invalid'),null);
});

test('back/forward cannot leave the radios and selects on a choice the state does not have',async t=>{
  const state=createStage1Defaults();
  Object.assign(state,{os:'macos',agentCount:1});
  const page=await openPage(t,{stored:{[KEY]:JSON.stringify(state)}});
  // What a browser restoring the old form would leave behind after the controller drew the page.
  page.$('os-macos').checked=false;page.$('os-windows').checked=true;
  page.$('count-1').checked=false;page.$('count-3').checked=true;
  page.$('cli-A').value='codex';page.$('project-name').value='옛 이름';
  page.pageshow(false);
  assert.deepEqual(['os-macos','os-windows','count-1','count-3'].map(id=>page.$(id).checked),[true,false,true,false]);
  assert.equal(page.$('cli-A').value,'claude');
  assert.equal(page.$('project-name').value,'');
  // Every render also puts the CLI selects back from the state (not only the start).
  page.$('cli-A').value='codex';
  await page.choose('count-2');
  assert.equal(page.$('cli-A').value,'claude');
  assert.equal(page.saved().agents.A.cli,'claude');
  assert.deepEqual(page.writes,[['set',KEY]],'pageshow writes nothing');
});

test('another tab that saves other settings stops this tab from saving over them, and the page says so',async t=>{
  const state=createStage1Defaults();
  Object.assign(state,{os:'macos',project:{name:'앱',context:''}});
  const raw=JSON.stringify(state);
  // With the storage event: this tab stops saving at once.
  const page=await openPage(t,{stored:{...STAGE_TWO,[KEY]:raw}});
  await page.type('role-name-A','설계');
  assert.equal(page.$('save-state').textContent,'이 브라우저에 저장됨');
  const newer=JSON.stringify({...page.saved(),agents:{...page.saved().agents,A:{...page.saved().agents.A,roleName:'다른 탭의 이름',roleDocument:'다른 탭에서 오래 쓴 문서'}}});
  page.otherTab(KEY,newer);
  assert.equal(page.$('save-state').textContent,'저장하지 않음 · 다른 탭에서 설정이 바뀌었습니다(새로 고치면 불러옵니다)');
  assert.match(page.$('toast').textContent,/다른 탭에서 설정이 바뀌었습니다\. 이 탭의 변경은 저장하지 않습니다/);
  assert.match(page.$('announcer').textContent,/새로 고치면 그 설정을 불러옵니다/);
  const writes=page.writes.length;
  await page.choose('os-windows');
  await page.type('project-name','이 탭의 이름');
  assert.equal(page.storage.get(KEY),newer,'the other tab\'s settings stay');
  assert.equal(page.writes.length,writes,'nothing written');
  assert.equal(page.$('save-state').textContent,'저장하지 않음 · 다른 탭에서 설정이 바뀌었습니다(새로 고치면 불러옵니다)');
  // The page still works from its own settings.
  assert.equal(page.$('folder-preview-name').textContent,'이 탭의 이름/');
  assertStageTwoUntouched(page);
  // Without an event (missed while the page was away): the next save looks first and stops too.
  const missed=await openPage(t,{stored:{[KEY]:raw}});
  missed.otherTab(KEY,newer,{event:false});
  await missed.type('project-name','덮어쓰면 안 됨');
  assert.equal(missed.storage.get(KEY),newer);
  assert.match(missed.$('save-state').textContent,/다른 탭에서 설정이 바뀌었습니다/);
  // pageshow (a back/forward visit) also looks.
  const restored=await openPage(t,{stored:{[KEY]:raw}});
  restored.otherTab(KEY,newer,{event:false});
  restored.pageshow(true);
  assert.match(restored.$('save-state').textContent,/다른 탭에서 설정이 바뀌었습니다/);
  // Another tab's write of the same settings, or a removed key, loses nothing: saving goes on.
  const same=await openPage(t,{stored:{[KEY]:raw}});
  same.otherTab(KEY,raw);
  await same.type('project-name','계속 저장');
  assert.equal(same.saved().project.name,'계속 저장');
  same.otherTab(KEY,null);
  await same.type('project-name','다시 저장');
  assert.equal(same.saved().project.name,'다시 저장');
  assert.equal(same.$('save-state').textContent,'이 브라우저에 저장됨');
  // Other keys (the stage-2 ones, .unreadable) do not matter.
  same.otherTab(V2,'{"schemaVersion":2}');
  await same.type('project-name','또 저장');
  assert.equal(same.saved().project.name,'또 저장');
});

test('an imported file with CRLF or CR line ends is kept as the field shows it (LF), so the ZIP matches the screen',async t=>{
  const page=await openPage(t);
  await page.importText('role-doc-A','# 역할\r\n\r\n- 첫째\r\n- 둘째\r\n','role.md');
  assert.equal(page.saved().agents.A.roleDocument,'# 역할\n\n- 첫째\n- 둘째\n');
  assert.equal(page.$('role-doc-A').value,'# 역할\n\n- 첫째\n- 둘째\n');
  assert.equal(page.$('toast').textContent,'role.md 내용을 불러왔습니다.');
  assert.equal(page.document.activeElement,page.$('role-doc-A'));
  await page.importText('common-instructions','line1\rline2\r\nline3');
  assert.equal(page.saved().commonInstructions,'line1\nline2\nline3');
  await page.importText('project-context','설명\r\n');
  assert.equal(page.saved().project.context,'설명\n');
  // The same text typed again (what a textarea would send) is no change: the download line stays.
  await page.choose('os-macos');await page.type('project-name','앱');await page.type('role-name-A','A');await page.type('role-name-B','B');await page.type('role-doc-B','B 문서');
  await page.click('download-zip');
  assert.equal(page.downloads.length,1);
  assert.equal(page.$('next-steps-done').hidden,false);
  await page.type('role-doc-A',page.$('role-doc-A').value);
  assert.equal(page.$('next-steps-done').hidden,false,'no hidden CR made the settings differ');
  const files=buildStage1Files(page.saved());
  assert.doesNotMatch(files.find(item=>item.path==='앱/.workflow/agents/A.md').content,/\r/);
});

test('a Claude Code alias left under Codex is said under the model field; the Windows guide also names the address bar',async t=>{
  // The page suggests exactly the aliases the check refuses for Codex.
  assert.deepEqual([...html.matchAll(/<datalist id="claude-model-aliases">(.*?)<\/datalist>/g)].flatMap(([,list])=>[...list.matchAll(/value="([^"]+)"/g)].map(match=>match[1])),[...CLAUDE_MODEL_ALIASES]);
  const page=await openPage(t);
  await page.select('cli-B','claude');
  await page.type('model-B','opus');
  assert.equal(page.$('model-B-error').hidden,true,'an alias is fine for Claude Code');
  await page.select('cli-B','codex');
  assert.equal(page.$('model-B').value,'opus','the text stays');
  assert.equal(page.$('model-B-error').hidden,false,'said at once: it is typed text');
  assert.equal(page.$('model-B-error').textContent,'B 담당은 Codex인데 모델이 Claude Code 별칭(opus)입니다. Codex 모델 ID를 적거나 비워 두세요.');
  assert.equal(page.$('model-B').getAttribute('aria-invalid'),'true');
  await page.type('model-B','gpt-5.1-codex');
  assert.equal(page.$('model-B-error').hidden,true);
  // Windows 10 without Windows Terminal has no "터미널에서 열기"; the address bar opens PowerShell everywhere.
  await page.choose('os-windows');
  assert.match(page.$('step-open').textContent,/"터미널에서 열기"를 고르거나 주소 표시줄에 powershell을 입력하고 Enter를 누릅니다\./);
  assert.match(page.$('step-windows').textContent,/폴더 신뢰나 로그인을 물으면 그 창에서 답하세요\. Claude Code는 신뢰 화면의 기본 선택이 No, exit이니 화살표로 Yes, I trust this folder를 고르세요\./);
  assert.match(page.$('step-windows').textContent,/^새 터미널 창이 2개 열리고, 각 담당이/);
  assert.doesNotMatch(page.$('step-windows').textContent+page.$('step-open').textContent,/Ghostty/,'Windows uses the default terminal');
});
