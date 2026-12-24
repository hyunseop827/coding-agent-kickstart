import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STAGE1_STORAGE_KEY,CONTEXT_MARKER,AGENT_IDS,CLAUDE_MODEL_ALIASES,createStage1Defaults,createStage1Blank,validateStage1,resolveStage1} from '../web/stage1-config.mjs';
import {buildStage1Files} from '../web/stage1-package.mjs';
import {CLI_SETUP,REPOSITORY_URL,SITE_URL,USE_TERMS} from '../web/stage1-documents.mjs';
import {STAGE1_TEMPLATES} from '../web/stage1-templates.mjs';

// The stage-1 page (web/index.html + web/stage1-app.mjs, docs/STAGE1_DESIGN.md 8): static checks on the
// markup, then the controller against a small in-memory DOM built from the page's own ids (an id the
// controller asks for that the page does not have fails the test). No browser or server is used; the
// browser flow is in e2e/generator.test.mjs.
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');
const KEY=STAGE1_STORAGE_KEY;
const at=id=>{const index=html.indexOf(`id="${id}"`);assert.ok(index>=0,'missing id '+id);return index;};

/** The control the page uses for a validateStage1 field (same mapping as stage1-app.mjs). */
function controlId(field){
  if(field==='os')return 'os-macos';
  const fixed={'project.name':'project-name','project.context':'project-context','commonInstructions':'common-instructions','mode':'mode-template','templateId':'mode-template','agentCount':'count-1'}[field];
  if(fixed)return fixed;
  const match=/^agents\.([ABCD])\.(roleName|roleDocument|cli|model)$/.exec(field);
  assert.ok(match,field);
  return {roleName:'role-name-',roleDocument:'role-doc-',cli:'cli-',model:'model-'}[match[2]]+match[1];
}

test('the page has the stage-1 sections in order and every control the controller uses',()=>{
  assert.match(html,/^<!doctype html>\r?\n<html lang="ko">/);
  const sections=['builder-workspace','os-section','project-section','workflow-section','agents-section','file-tree','download-zip','next-steps'].map(at);
  assert.deepEqual(sections,[...sections].sort((a,b)=>a-b),'01 OS → 02 프로젝트 → 03 작업 방식 → 04 담당 에이전트 → ZIP 미리보기·다운로드 → 시작 안내');
  for(const [id,heading] of [['os-heading','01</span>개발 OS'],['project-heading','02</span>프로젝트'],['workflow-heading','03</span>작업 방식'],['agents-heading','04</span>담당 에이전트']])
    assert.ok(html.slice(at(id),at(id)+80).includes(heading),id);
  // Every id that a label or an ARIA attribute names; the controller's own ids fail in its fake page when they are missing.
  for(const [,ids] of html.matchAll(/\s(?:for|aria-(?:labelledby|describedby|controls))="([^"]+)"/g))ids.split(' ').forEach(at);
  // OS: macOS, Windows and Linux to choose from, and nothing chosen by default.
  assert.match(html,/<input type="radio" autocomplete="off" name="target-os" id="os-macos" value="macos">macOS<\/label>/);
  assert.match(html,/<input type="radio" autocomplete="off" name="target-os" id="os-windows" value="windows">Windows<\/label>/);
  assert.match(html,/<input type="radio" autocomplete="off" name="target-os" id="os-linux" value="linux">Linux<\/label>/);
  assert.doesNotMatch(html,/\schecked[\s>=]/,'radios are checked from the saved state by the controller only');
  assert.match(html,/id="step-run-cmd"[^>]*>cmd\(명령 프롬프트\)에서는 <code>workflow<\/code>/,'cmd cannot run ./workflow');
  for(const id of AGENT_IDS){
    assert.ok(html.includes(`<h3 id="agent-title-${id}">${id} · <span id="agent-role-${id}">`),'card title '+id);
    // No maxlength: it counts UTF-16 units and would cut a valid name of 40 characters with emoji (roleNameError counts code points).
    assert.match(html,new RegExp(`<input id="role-name-${id}" autocomplete="off" placeholder="[^"]+" aria-describedby="role-name-${id}-error">`));
    // No CLI is chosen at first: the empty first option is what the select shows until the user picks one.
    assert.match(html,new RegExp(`<select id="cli-${id}" autocomplete="off" aria-describedby="cli-${id}-error"><option value="">CLI 고르기</option><option value="claude">Claude Code</option><option value="codex">Codex</option></select><span class="inline-error" id="cli-${id}-error" hidden></span>`));
    // 선택 (optional) sits outside the label, like 프로젝트 설명 and 공통 지침: the select is named "A 담당 모델". Until a CLI is
    // chosen it is disabled and offers CLI 기본값 and 직접 입력… only; the model ID field under it waits, hidden, for 직접 입력….
    assert.ok(html.includes(`<label for="model-choice-${id}"><span class="sr-only">${id} 담당 </span>모델</label><span class="optional">선택</span>`),'model label '+id);
    assert.ok(html.includes(`<select id="model-choice-${id}" autocomplete="off" aria-describedby="model-help-${id}" disabled><option value="">CLI 기본값</option><option value="_custom">직접 입력…</option></select>`),'model select '+id);
    assert.ok(html.includes(`<span class="model-custom" id="model-custom-${id}" hidden><label class="sr-only" for="model-${id}">${id} 담당 모델 ID</label><input id="model-${id}" maxlength="160"`),'model ID field '+id);
    assert.ok(at('model-choice-'+id)<at('model-'+id)&&at('model-'+id)<at(`model-${id}-error`));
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
  // The work mode and the agent count are radio groups: their errors are linked to the group and follow it.
  assert.match(html,/<fieldset class="choice-group" aria-describedby="mode-error"><legend class="sr-only">작업 방식을 정하는 방법<\/legend>/);
  assert.match(html,/<fieldset class="choice-group" aria-describedby="count-error"><legend>담당 에이전트 수<\/legend>/);
  assert.ok(at('mode-error')>at('mode-custom')&&at('mode-error')<at('template-pane'));
  assert.ok(at('count-error')>at('count-4')&&at('count-error')<at('role-cards'));
  // 설정 진행 stands after the steps and outside the right column, so on wide screens it can have a column of its own (pinned in
  // the right column it covered ZIP 다운로드): a heading and a plain list, not a live region. ZIP 다운로드 starts unavailable.
  const rightColumn=html.indexOf('<aside class="export-column" aria-label="ZIP 미리보기와 시작 안내">');
  assert.ok(at('progress-panel')>at('agents-section')&&at('progress-agents')<rightColumn&&rightColumn<at('file-tree'));
  assert.match(html,/<h2 class="panel-title" id="progress-heading">설정 진행<\/h2>/);
  const progress=/<section class="progress-panel[\s\S]*?<\/section>/.exec(html)[0];
  assert.doesNotMatch(progress,/role="(?!list")|aria-live/);
  // An explicit list role: WebKit drops the list role of a <ul> drawn without markers, and VoiceOver would not say "list".
  assert.match(progress,/<ul class="progress-list" role="list">/);
  assert.match(html,/<button type="button" id="download-zip" class="primary-button" aria-disabled="true">ZIP 다운로드<\/button>/);
  assert.match(html,/<fieldset id="template-list"[^>]*aria-describedby="template-error"/);
  // The right column: ZIP 미리보기, 시작 안내 (its 다음 할 일 chip shows only after a download).
  assert.match(html,/<h2 class="panel-title" id="package-heading">ZIP 미리보기<\/h2>/);
  assert.match(html,/<li id="step-windows">담당 에이전트 수만큼 새 창이 열리고/);
  assert.match(html,/<span class="next-badge" id="next-steps-badge" hidden>다음 할 일<\/span>/);
  assert.match(html,/<span class="progress-num">04<\/span><span class="progress-name">담당 에이전트<\/span>/);
  // The theme menu: a native popover opened by the theme button, one real radio per mode of theme.js (in its order),
  // so adding a theme is one more radio here; nothing is checked in the markup (theme.js checks the current one).
  assert.match(html,/<button type="button" class="text-button" id="theme-button" popovertarget="theme-menu" aria-controls="theme-menu" aria-expanded="false">테마: 시스템<\/button>/);
  assert.match(html,/<div id="theme-menu" class="theme-menu" popover><fieldset class="theme-options"><legend class="theme-legend">테마<\/legend>/);
  const themeScript=readFileSync(new URL('../web/theme.js',import.meta.url),'utf8');
  const modes=JSON.parse(/MODES=(\[[^\]]*\])/.exec(themeScript)[1].replaceAll("'",'"'));
  assert.deepEqual([...html.matchAll(/<label class="theme-option" id="theme-option-([a-z]+)"><input type="radio" class="theme-radio" autocomplete="off" name="theme-mode" value="([a-z]+)">/g)].map(([,label,value])=>{assert.equal(label,value);return value;}),modes);
  assert.ok(at('theme-menu')>at('theme-button')&&at('theme-menu')<at('guide-button'),'the menu follows its button in the focus order');
  assert.match(html,/<code>\.\/workflow<\/code><button type="button" id="copy-command"/);
  // Native dialogs named by their headings (Escape closes them).
  assert.match(html,/<dialog id="guide-dialog" aria-labelledby="guide-dialog-title">/);
  assert.match(html,/<dialog id="preview-dialog" class="preview-dialog" aria-labelledby="preview-dialog-title">/);
});

test('the page, the top bar and the theme menu (where it cannot hang on its button) share one content width',()=>{
  for(const rule of [/^main\{max-width:calc\(var\(--page\) \+ 32px\);/m,/^\.topbar\{[^}]*padding:14px max\(16px,calc\(\(100% - var\(--page\)\) \/ 2\)\) 12px\}/m,/^\.theme-menu\{[^}]*right:max\(16px,calc\(\(100vw - var\(--page\)\) \/ 2\)\);/m])assert.match(css,rule);
});

// A drawing is a list of rectangles on a grid, the first on top: linear-gradient(var(--token) 0 0) x y/w h. Returns cell -> token.
const painted=(body,cell)=>{
  const grid=new Map(),layers=[...body.matchAll(/linear-gradient\(var\(--([a-z-]+)\) 0 0\) (\d+)(?:px)? (\d+)(?:px)?\/(\d+)px (\d+)px/g)];
  assert.equal(body.split('linear-gradient').length-1,layers.length,'every layer is a one-colour rectangle');
  for(const [,token,...box] of layers.reverse()){const [x,y,w,h]=box.map(value=>value/cell);for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)grid.set(i+','+j,token);}
  return grid;
};

test('the decorations are hidden from screen readers, every drawn mark has empty alternative text, and nothing moves (docs/UI_THEME.md)',()=>{
  for(const tag of ['<ol class="workspaces" aria-hidden="true">','<p class="prompt-line" aria-hidden="true">','<div class="fetch" aria-hidden="true">','<div class="donut" id="progress-donut" aria-hidden="true">'])assert.ok(html.includes(tag),tag);
  // The workspaces are the four steps, not links or buttons: nothing in the top bar but the brand and the two buttons is focusable.
  assert.match(html,/<ol class="workspaces" aria-hidden="true"><li class="ws" id="ws-os">01<\/li><li class="ws" id="ws-project">02<\/li><li class="ws" id="ws-workflow">03<\/li><li class="ws" id="ws-agents">04<\/li><\/ol>/);
  assert.equal((html.match(/<span class="optional">선택<\/span>/g)??[]).length,6,'프로젝트 설명, 공통 지침 and four models');
  // The skip link is the first focusable element of the body, before the top bar.
  const firstFocusable=/<(?:a|button|input|select|textarea|summary)\b[^>]*>/.exec(html.slice(html.indexOf('<body')))?.[0];
  assert.equal(firstFocusable,'<a class="skip-link" href="#builder-workspace">','the skip link is the first focusable element');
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
  // Nothing moves: no animation, keyframes or transition (no blinking cursor, equalizer or clock).
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g,''),/animation|@keyframes|transition/);
  // No text smaller than 11px.
  for(const [,size] of css.matchAll(/font-size:(\d+(?:\.\d+)?)px/g))assert.ok(Number(size)>=11,'font-size:'+size+'px');
  // The OS logos are CSS pixels on the labels, in token colors: the apple's stripes run green, yellow, orange,
  // red, mauve, blue from the top; Windows has four squares; Tux has a dark body, a light belly, a yellow beak and feet.
  const rule=selector=>{const found=new RegExp(selector.replace(/[()#]/g,'\\$&')+'::after\\{([^}]*)\\}').exec(css);assert.ok(found,selector);return found[1];};
  const stripes=[...painted(rule('label:has(#os-macos)'),5)].sort(([a],[b])=>a.split(',')[1]-b.split(',')[1]);
  assert.deepEqual([...new Set(stripes.map(([,token])=>token))],['pixel-green','pixel-yellow','pixel-orange','pixel-red','pixel-mauve','pixel-blue']);
  assert.deepEqual([...rule('label:has(#os-windows)').matchAll(/linear-gradient\(var\(--([a-z-]+)\)/g)].map(match=>match[1]),['pixel-red','pixel-green','pixel-blue','pixel-yellow']);
  assert.deepEqual([...new Set(painted(rule('label:has(#os-linux)'),5).values())].sort(),['tux-beak','tux-belly','tux-body','tux-feet','tux-line']);
  // The three cards are alike: the same tile with a glow in one of the pixel colors behind the logo. The Tux has a dark
  // body, so its outline and body must differ from the tile in either theme.
  for(const [id,glow] of [['macos','mauve'],['windows','blue'],['linux','yellow']])assert.ok(css.includes(`label:has(#os-${id}){--glow:var(--pixel-${glow});`),id+' glow');
  for (const block of css.match(/^:root(?:\[data-theme=light\])?\{color-scheme:[^}]*\}/gm)) {
    const token = name => block.match(new RegExp(`--${name}:(#[0-9a-f]+)`))[1];
    assert.notEqual(token('tux-body'), token('tile'), 'the Tux body differs from the tile');
    assert.notEqual(token('tux-line'), token('tile'), 'the Tux outline differs from the tile');
  }
});

// The logo is candidate 13 (터미널 창) of docs/mockups/logo-2026-10-29-2 (user decision 2026-10-29): a terminal
// window with agents A-D as the title-bar dots and a ❯_ prompt. Roles: f frame, k screen, a prompt, 1-4 the dots.
const LOGO_GRID=['................','..ffffffffffff..','.f11f22f33f44ff.','.f11f22f33f44ff.','.ffffffffffffff.','.fkkkkkkkkkkkkf.','.fkkkkkkkkkkkkf.','.fkaakkkkkkkkkf.','.fkkaakkkkkkkkf.','.fkkkaakkkkkkkf.','.fkkaakkkkkkkkf.','.fkaakkkaaaakkf.','.fkkkkkkaaaakkf.','.fkkkkkkkkkkkkf.','..ffffffffffff..','................'];
const LOGO_TOKENS={f:'ink',k:'bg',a:'pixel-mauve',1:'pixel-green',2:'pixel-mauve',3:'pixel-yellow',4:'pixel-blue'};

test('the brand logo and the favicon draw the chosen 16x16 grid in the theme colors (docs/UI_THEME.md 로고)',()=>{
  const tokenBlock=prefix=>Object.fromEntries([...css.split('\n').find(line=>line.startsWith(prefix)).matchAll(/--([a-z-]+):([^;}]+)/g)].map(([,name,value])=>[name,value]));
  const themes={dark:tokenBlock(':root{color-scheme:dark;'),light:tokenBlock(':root[data-theme=light]{')};
  const expected=new Map();
  LOGO_GRID.forEach((row,y)=>[...row].forEach((role,x)=>{if(role!=='.')expected.set(x+','+y,role);}));
  // Top bar: an aria-hidden tile at the start of the name segment, the grid as rectangles in token colors.
  assert.match(html,/<span class="pl pl-name"><span class="brand-logo" aria-hidden="true"><\/span>Coding Agent Kickstart<\/span>/);
  assert.match(css,/\.brand-logo\{[^}]*width:20px;height:20px;[^}]*background:var\(--card\)/);
  const rule=/\.brand-logo::before\{content:"";position:absolute;inset:2px;background:([^;]*);background-repeat:no-repeat\}/.exec(css);
  assert.ok(rule,'.brand-logo::before');
  assert.deepEqual(painted(rule[1],1),new Map([...expected].map(([cell,role])=>[cell,LOGO_TOKENS[role]])));
  // Favicon: one inline SVG with nothing outside it (only the SVG namespace names a URL), percent-encoded.
  const links=[...html.matchAll(/<link rel="icon" href="([^"]*)">/g)];
  assert.equal(links.length,1);
  const href=links[0][1];
  assert.ok(href.startsWith('data:image/svg+xml,%3Csvg '),'an inline SVG icon');
  assert.doesNotMatch(href,/[<>#"]/,'<, >, # and quotes are percent-encoded');
  const svg=decodeURIComponent(href.slice('data:image/svg+xml,'.length));
  assert.match(svg,/^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' viewBox='0 0 16 16' shape-rendering='crispEdges'>/);
  const inside=svg.replace("xmlns='http://www.w3.org/2000/svg'",'');
  assert.doesNotMatch(inside,/https?:|\/\/|href|url\(|@import|<image|<script|<foreignObject|\bon[a-z]+=/i,'no other reference');
  // Each class's fill: Mocha by default, Latte under prefers-color-scheme:light, the same values as the logo's tokens.
  const style=/<style>([^<]*)<\/style>/.exec(svg)[1];
  const [mocha,latte]=/^(.*)@media \(prefers-color-scheme:light\)\{(.*)\}$/.exec(style).slice(1);
  const fills=block=>Object.fromEntries([...block.matchAll(/\.([a-z])\{fill:(#[0-9a-f]{6})\}/g)].map(([,name,value])=>[name,value]));
  const drawn=new Map();
  for(const [,name,d] of svg.matchAll(/<path class='([a-z])' d='([^']*)'\/>/g))
    for(const [,x,y,w,h] of d.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)H\1z/g))
      for(let j=0;j<Number(h);j++)for(let i=0;i<Number(w);i++)drawn.set((Number(x)+i)+','+(Number(y)+j),name);
  assert.equal(svg.replace(/<path class='[a-z]' d='(?:M(\d+) \d+h\d+v\d+H\1z)+'\/>/g,'').replace(/<style>[^<]*<\/style>/,''),"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' shape-rendering='crispEdges'></svg>",'only styled paths of rectangles');
  assert.deepEqual([...drawn.keys()].sort(),[...expected.keys()].sort());
  for(const [theme,block] of [['dark',mocha],['light',latte]]){
    const fill=fills(block);
    for(const [cell,role] of expected)assert.equal(fill[drawn.get(cell)],themes[theme][LOGO_TOKENS[role]],`${theme} ${cell} (${role})`);
  }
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
  // The missing choices of a blank page: work mode, then the count, then a CLI per agent.
  const blank=createStage1Blank();
  const custom={...blank,mode:'custom'},counted={...blank,mode:'custom',agentCount:2,project:{name:'앱',context:''}};
  for(const [state,expected] of [[blank,['os','project.name','mode']],[custom,['os','project.name','agentCount']],
    [counted,['os','agents.A.roleName','agents.A.roleDocument','agents.B.roleName','agents.B.roleDocument','agents.A.cli','agents.B.cli']]]){
    const order=validateStage1(state).map(error=>error.field);
    assert.deepEqual(order,expected);
    const places=order.map(field=>at(controlId(field)));
    assert.deepEqual(places,[...places].sort((a,b)=>a-b),order.join(' '));
  }
});

test('the page loads only theme.js, its stylesheet and stage1-app.mjs, inside the site policy',()=>{
  const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.deepEqual(scripts.map(([,attributes,body])=>[attributes.trim(),body]),[['src="./theme.js"',''],['type="module" src="./stage1-app.mjs"','']]);
  // The icon is an inline SVG (checked in the logo test), so the stylesheet is the only linked file.
  assert.deepEqual([...html.matchAll(/<link\b(?! rel="modulepreload")[^>]*>/g)].map(([tag])=>tag.replace(/href="data:image\/svg\+xml,[^"]*"/,'href="data:image/svg+xml,…"')),['<link rel="icon" href="data:image/svg+xml,…">','<link rel="stylesheet" href="./style.css">']);
  assert.doesNotMatch(html,/<style\b|\sstyle=|\son[a-z]+=|javascript:/i);
  const description=/<meta name="description" content="([^"]+)">/.exec(html)[1];
  assert.match(description,/\.\/workflow/);
  assert.ok(html.includes('<meta name="color-scheme" content="dark light">'));
  const guide=/<dialog id="guide-dialog"[\s\S]*?<\/dialog>/.exec(html)[0];
  assert.match(guide,/<pre>\.\/workflow<\/pre>/);
  assert.match(guide,/cmd\(명령 프롬프트\)에서는 <code>workflow<\/code>/);
  assert.match(guide,/Claude Code는 신뢰 화면의 기본 선택이 No, exit이니 화살표로 Yes, I trust this folder를 고르세요\./);
});

test('the name and the address are the same in the page, its shared link, the ZIP README, the documents and the Worker',()=>{
  const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8'),meta=name=>new RegExp(`<meta ${name.startsWith('og:')?'property':'name'}="${name}" content="([^"]+)">`).exec(html)[1];
  const title=/<title>([^<]+)<\/title>/.exec(html)[1];
  assert.match(title,/^Coding Agent Kickstart — /);
  assert.deepEqual([meta('og:title'),meta('og:description'),meta('og:url')],[title,meta('description'),SITE_URL]);
  // The Worker's name is the first part of the address. A README with another address would send people to a dead page.
  assert.equal(SITE_URL,`https://${/^  "name": "([^"]+)",$/m.exec(read('wrangler.jsonc'))[1]}.hs827.workers.dev/`);
  for(const file of ['AGENTS.md','README.md','docs/DEPLOYMENT.md'])assert.deepEqual(new Set(read(file).match(/https:\/\/[a-z0-9-]+\.hs827\.workers\.dev\//g)),new Set([SITE_URL]),file);
});

test('what is needed first, where the text goes, who made this, the terms and where to ask: the same facts as the ZIP README',()=>{
  const link=url=>`<a class="text-link" href="${url}" target="_blank" rel="noopener">`,part=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
  const steps=part('id="next-steps"','</section>'),guide=part('<dialog id="guide-dialog"','</dialog>'),footer=part('<footer class="bottom-bar">','</footer>');
  // The install guides (Git's too) stand in 시작 안내 and 사용법, the repository in 사용법 and the bottom bar; no other link leaves the site.
  const installs=[CLI_SETUP.claude.guide,CLI_SETUP.codex.guide,'https://git-scm.com/install/'];
  for(const url of installs)for(const place of [steps,guide])assert.ok(place.includes(link(url)),url);
  for(const place of [guide,footer])assert.ok(place.includes(link(REPOSITORY_URL)));
  assert.deepEqual(new Set([...html.matchAll(/href="(https?:[^"]*)"/g)].map(match=>match[1])),new Set([...installs,REPOSITORY_URL]));
  for(const {account} of Object.values(CLI_SETUP))assert.ok(guide.includes(account),account);
  assert.ok(guide.includes(USE_TERMS));
  // The repository says the same: README.md in one line, LICENSE a sentence per line.
  for(const file of ['README.md','LICENSE'])assert.ok(readFileSync(new URL('../'+file,import.meta.url),'utf8').replace(/\n/g,' ').includes(USE_TERMS),file);
  for(const place of [steps,guide])assert.match(place,/데스크톱 앱이 아니라 터미널/);
  assert.match(steps,/템플릿에는 Git도 필요합니다/);assert.match(guide,/>Git<\/a>: 템플릿을 고르면 있어야 합니다\./);
  // One agent is never asked whom to set the description up with (four of the five templates).
  assert.match(guide,/담당이 둘 이상인데 프로젝트 설명이 비어 있으면 누구와 정리할지도 물은 뒤/);
  assert.match(guide,/그 CLI는 프로젝트 파일을 읽어 자기 회사의 서비스로 보냅니다/);
  assert.match(footer,/적은 글은 브라우저 밖으로 보내지 않습니다\./);
  for(const place of [guide,footer])assert.match(place,/개인이 만든 비공식 도구이며 Anthropic·OpenAI와 관계없습니다\./);
  // That a phone cannot use the ZIP is said on phones only, upright or on their side.
  assert.match(css,/^\.phone-note\{display:none\}$/m);assert.match(css,/@media\(max-width:760px\) and \(pointer:coarse\),\(max-height:500px\) and \(pointer:coarse\)\{\.intro p\.phone-note\{display:block;/);
});

test('every brace of style.css is closed: one missing would drop the rules after it without an error',()=>{
  let depth=0;
  for(const [index,line] of css.replace(/\/\*[\s\S]*?\*\//g,comment=>comment.replace(/[^\n]/g,'')).replace(/"[^"\n]*"/g,'').split('\n').entries()){
    for(const brace of line.replace(/[^{}]/g,''))depth+=brace==='{'?1:-1;
    // Each line of the file holds whole rules, or opens or closes one @ block.
    assert.ok(depth===0||depth===1,`line ${index+1}: depth ${depth}`);
  }
  assert.equal(depth,0);
});

class FakeElement{
  constructor(page,tag,attributes={}){
    Object.assign(this,{page,tagName:tag.toUpperCase(),children:[],parentElement:null,dataset:{},attributes:{},ownText:'',value:'',selection:[0,0],checked:false,open:false,className:''});
    this.id=attributes.id??'';this.type=attributes.type??'';this.name=attributes.name??'';
    if(attributes.value!==undefined)this.value=attributes.value;
    this.hidden='hidden' in attributes;this.disabled='disabled' in attributes;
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
  setSelectionRange(start,end){this.selection=[start,end];}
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
/** Opens stage1-app.mjs on a fake page. `storage` is a Map of this tab's sessionStorage (`stored`: what a
 * reload of the tab finds) and `writes` lists the writes to it. `failing` names keys whose setItem throws;
 * `blocked` makes the accessor throw, `readFails` getItem. `navigation` is how the page was reached
 * (performance navigation type): a reload when the tab already holds something, else a new visit.
 * `page.edits` lists what the browser's Undo could bring back ([field, its text before]; none with `undo` false or
 * 'throws', and with 'partly' the browser leaves a character out) and
 * `page.asked` the questions of confirm(), answered with `page.answer`. */
async function openPage(t,{stored={},failing=[],blocked=false,readFails=false,undo=true,
  navigation=Object.keys(stored).length?'reload':'navigate'}={}){
  const page={clicks:[],downloads:[],writes:[],clipboard:[],listeners:{},windowListeners:{},edits:[],asked:[],answer:true,scrolls:[]};
  const storage=new Map(Object.entries(stored)),elements=pageElements(page);
  const sessionStorage={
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
    execCommand:(command,ui,text)=>{
      const field=page.document.activeElement;if(undo==='throws')throw new Error('NS_ERROR_FAILURE');if(!undo)return false;
      const [start,end]=field.selection,old=field.value,put=command==='delete'?'':undo==='partly'?text.slice(1):text;
      page.edits.push([field.id,old]);page.replaced=[start,end];
      field.value=old.slice(0,start)+put+old.slice(end);field.selection=Array(2).fill(start+put.length);
      for(const listener of page.listeners.input)listener({target:field});
      return true;
    },
  };
  const window={addEventListener:(type,listener)=>{(page.windowListeners[type]??=[]).push(listener);},scrollTo:(...to)=>{page.scrolls.push(to);}};
  Object.defineProperty(window,'sessionStorage',{get(){if(blocked)throw new Error('SecurityError');return sessionStorage;}});
  let localReads=0; // counted, because the controller catches whatever a storage accessor throws
  Object.defineProperty(window,'localStorage',{get(){localReads++;throw new Error('SecurityError');}});
  const originals=Object.fromEntries(['document','window','navigator','setTimeout','performance','confirm'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const createObjectURL=URL.createObjectURL,revokeObjectURL=URL.revokeObjectURL,nativeTimeout=globalThis.setTimeout;
  const define=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  define('document',page.document);define('window',window);
  define('navigator',{clipboard:{writeText:async text=>{page.clipboard.push(text);}}});
  define('confirm',message=>{page.asked.push(message);return page.answer;});
  define('performance',{getEntriesByType:type=>type==='navigation'?[{type:navigation}]:[]});
  define('setTimeout',(callback,ms,...args)=>{const timer=nativeTimeout(callback,ms,...args);timer.unref?.();return timer;});
  URL.createObjectURL=blob=>{page.downloads.push(blob);return 'blob:fixture-'+page.downloads.length;};
  URL.revokeObjectURL=()=>{};
  t.after(()=>{
    for(const [name,descriptor] of Object.entries(originals)){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
    URL.createObjectURL=createObjectURL;URL.revokeObjectURL=revokeObjectURL;
    assert.equal(localReads,0,'the controller saves in this tab only');
  });
  await import(`../web/stage1-app.mjs?page=${++scenario}`);
  const $=id=>page.document.getElementById(id);
  const fire=async(type,target,event)=>{for(const listener of page.listeners[type]??[])await listener({target,...event});for(let i=0;i<5;i++)await Promise.resolve();};
  const type=(id,value)=>{$(id).value=value;return fire('input',$(id));};
  const choose=id=>{$(id).checked=true;return fire('change',$(id));};
  const select=(id,value)=>{$(id).value=value;return fire('change',$(id));};
  const click=id=>fire('click',$(id));
  // A click on a link; true when the page moved there itself instead of following the href.
  const follow=async(id,keys)=>{let kept=false;await fire('click',$(id),{...keys,preventDefault:()=>{kept=true;}});return kept;};
  // The browser's pageshow (after load, and on a back/forward visit).
  const pageshow=persisted=>{for(const listener of page.windowListeners.pageshow??[])listener({persisted});};
  // 파일 불러오기 for `target` with a file that holds `text` (as UTF-8) or these bytes.
  const importText=async(target,text,name='file.md')=>{
    const button=new FakeElement(page,'button');button.dataset.importTarget=target;
    await fire('click',button);
    const bytes=typeof text==='string'?new TextEncoder().encode(text):text;
    $('text-file').files=[{name,size:bytes.length,arrayBuffer:async()=>bytes.buffer}];
    await fire('change',$('text-file'));
    for(let i=0;i<20;i++)await Promise.resolve();
  };
  return Object.assign(page,{storage,$,fire,type,choose,select,click,follow,pageshow,importText,saved:()=>JSON.parse(storage.get(KEY))});
}
/** The option values of an agent's model select. */
const modelOptions=(page,id)=>page.$('model-choice-'+id).children.map(option=>option.value);
const listText=page=>page.$('validation-errors').children[0]?.children.map(item=>item.textContent)??[];

/** What 설정 진행 and the top bar show: [count text, title, donut, ZIP button's aria-disabled, [step, done, value, mark]…]. */
function progress(page){
  const steps=['os','project','workflow','agents'];
  return {count:page.$('progress-count').textContent,title:page.$('progress-title').textContent,donut:page.$('progress-donut').dataset.done,panel:page.$('progress-panel').dataset.done,
    zipDisabled:page.$('download-zip').getAttribute('aria-disabled'),
    steps:steps.map(step=>[step,page.$('progress-'+step).dataset.done,page.$(`progress-${step}-value`).textContent,page.$(`progress-${step}-mark`).textContent]),
    workspaces:steps.map(step=>page.$('ws-'+step).dataset.done)};
}

test('a first visit opens blank without writing: nothing is chosen, 설정 진행 says 0/4 and the ZIP button looks unavailable',async t=>{
  const page=await openPage(t);
  assert.deepEqual(page.writes,[],'opening the page writes nothing');
  for(const id of ['os-macos','os-windows','os-linux','mode-template','mode-custom','count-1','count-2','count-3','count-4'])assert.equal(page.$(id).checked,false,id);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[true,true,true,true]);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('role-card-'+id).hidden),[true,true,true,true]);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('cli-'+id).value),['','','',''],'no CLI is chosen');
  assert.equal(page.$('template-pane').hidden,true);assert.equal(page.$('custom-pane').hidden,true);
  assert.equal(page.$('agents-empty').hidden,false);
  assert.equal(page.$('agents-empty').textContent,'작업 방식을 고르면 담당이 표시됩니다.');
  assert.match(page.$('step-windows').textContent,/^새 창이 담당 에이전트 수만큼 열리고, /,'no agent yet: the start guide counts by 담당 에이전트 수');
  assert.equal(page.$('file-count').textContent,'6개 파일','no agent yet: no agent documents, menu or CLAUDE.md');
  assert.deepEqual([page.$('file-tree').children[0].className,page.$('file-tree').children[0].textContent],['tree-root','프로젝트 이름/']);
  assert.equal(page.$('draft-state').textContent,'작성 중');
  assert.equal(page.$('validation-errors').hidden,true,'the list waits for the first download attempt');
  assert.deepEqual(progress(page),{count:'0/4',title:'4단계 남음',donut:'0',panel:'0',zipDisabled:'true',
    steps:[['os','false','아직','남음'],['project','false','아직','남음'],['workflow','false','아직','남음'],['agents','false','아직','남음']],workspaces:['false','false','false','false']});
  assert.equal(page.$('fetch-empty').hidden,false);assert.equal(page.$('fetch-body').hidden,true);
  assert.equal(page.$('announcer').textContent,'','설정 진행 is never announced');

  await page.choose('os-windows');
  await page.type('project-name','내 앱');
  await page.choose('mode-custom');
  assert.equal(page.$('agents-empty').textContent,'담당 에이전트 수를 고르면 담당이 표시됩니다.');
  await page.choose('count-2');
  await page.type('role-name-A','설계');
  await page.select('cli-B','claude');
  assert.equal(page.$('save-state').textContent,'이 탭에 저장됨');
  const saved=page.saved();
  assert.equal(saved.os,'windows');assert.equal(saved.project.name,'내 앱');assert.equal(saved.agents.A.roleName,'설계');assert.equal(saved.agents.B.cli,'claude');
  assert.equal(page.$('folder-preview-name').textContent,'내 앱/');
  assert.equal(page.$('agent-role-A').textContent,'설계');
  assert.equal(page.$('agent-role-B').textContent,'역할 미작성');
  assert.equal(page.$('file-count').textContent,'11개 파일','launch.ps1 joins the Windows tree');
  assert.equal(page.$('file-tree').children[0].textContent,'내 앱/','the folder is the tree root, shown once');
  assert.equal(page.$('step-run-cmd').hidden,false,'Windows also names workflow for cmd');
  // 01 and 02 are done; 03 still needs the role texts and 04 the CLI of A.
  assert.deepEqual(progress(page),{count:'2/4',title:'2단계 남음',donut:'2',panel:'2',zipDisabled:'true',
    steps:[['os','true','Windows','완료'],['project','true','내 앱','완료'],['workflow','false','직접 작성','남음'],['agents','false','2명','남음']],workspaces:['true','true','false','false']});
  assert.deepEqual(['fetch-host','fetch-os','fetch-window','fetch-agents'].map(id=>page.$(id).textContent),['windows','Windows','Windows 기본 터미널','2명 · CLI 아직 안 고름']);
  assert.equal(page.$('fetch-cmd').hidden,false,'Windows also names workflow for cmd');
  assert.equal(page.$('announcer').textContent,'','설정 진행 is never announced');
});

test('설정 진행 follows the four steps to 4/4, the ZIP button becomes available, and a step that loses its value goes back',async t=>{
  const page=await openPage(t);
  await page.choose('os-macos');
  assert.deepEqual(['fetch-host','fetch-os','fetch-window','fetch-agents'].map(id=>page.$(id).textContent),['macos','macOS','./workflow를 실행한 앱 (Terminal · Ghostty)','아직 안 고름']);
  assert.equal(page.$('fetch-cmd').hidden,true,'macOS has no cmd line');
  await page.type('project-name','a/b');
  assert.equal(progress(page).steps[1][1],'false','an unusable folder name is not done');
  assert.equal(progress(page).steps[1][2],'아직');
  // A folder name with non-ASCII text opens Terminal even from Ghostty: the summary says so, as the start guide does.
  await page.type('project-name','내 앱');
  assert.equal(page.$('fetch-window').textContent,'Terminal (폴더 이름에 ASCII 밖 글자)');
  assert.match(page.$('step-windows').textContent,/Ghostty에서 실행해도 Terminal 창/);
  await page.type('project-name','my-app');
  assert.equal(page.$('fetch-window').textContent,'./workflow를 실행한 앱 (Terminal · Ghostty)');
  // A template sets 03 at once (its roles are fixed) and shows its agents in 04, which need their CLIs.
  await page.choose('mode-template');
  assert.equal(progress(page).steps[2][2],'템플릿');
  assert.equal(page.$('agents-empty').textContent,'템플릿을 고르면 담당이 표시됩니다.');
  const find=node=>node.id==='template-1'?node:(node.children??[]).map(find).find(Boolean);
  const radio=find(page.$('template-options'));
  await page.click('download-zip');
  assert.deepEqual([page.$('template-error').textContent,page.document.activeElement],['템플릿을 선택해주세요.',radio],'no template yet');
  radio.checked=true;await page.fire('change',radio);
  assert.deepEqual(progress(page).steps[2],['workflow','true','설계·구현·검증','완료']);
  assert.deepEqual(progress(page).steps[3],['agents','false','2명','남음']);
  await page.select('cli-A','claude');
  assert.equal(page.$('fetch-agents').textContent,'2명 · CLI 아직 안 고름');
  assert.equal(progress(page).zipDisabled,'true');
  await page.select('cli-B','codex');
  assert.deepEqual(progress(page),{count:'4/4',title:'다운로드 준비 완료',donut:'4',panel:'4',zipDisabled:null,
    steps:[['os','true','macOS','완료'],['project','true','my-app','완료'],['workflow','true','설계·구현·검증','완료'],['agents','true','2명','완료']],workspaces:['true','true','true','true']});
  assert.equal(page.$('progress-note').textContent,'ZIP 다운로드를 누르면 받습니다.');
  assert.equal(page.$('fetch-agents').textContent,'2명 · Claude Code, Codex');
  assert.equal(page.$('draft-state').textContent,'다운로드 준비 완료');
  // A wrong model is something to fix in 04; taking a CLI back (CLI 고르기) also undoes 04.
  await page.type('model-B','bad model');
  assert.deepEqual([progress(page).count,progress(page).steps[3][1],progress(page).zipDisabled],['3/4','false','true']);
  await page.type('model-B','');
  await page.select('cli-A','');
  assert.equal(page.saved().agents.A.cli,null);
  assert.deepEqual([progress(page).count,progress(page).title,progress(page).zipDisabled],['3/4','1단계 남음','true']);
  await page.click('download-zip');
  assert.equal(page.downloads.length,0,'still pressable, but nothing to download');
  assert.deepEqual(listText(page),['A 담당 CLI를 선택해주세요.']);
  assert.equal(page.document.activeElement,page.$('cli-A'));
  assert.equal(page.$('cli-A-error').textContent,'A 담당 CLI를 선택해주세요.');
  assert.equal(page.$('cli-A').getAttribute('aria-invalid'),'true');
  await page.select('cli-A','codex');
  assert.equal(page.$('cli-A-error').hidden,true);
  assert.equal(page.$('cli-A').getAttribute('aria-invalid'),null);
  assert.equal(progress(page).count,'4/4');
  await page.click('download-zip');
  assert.equal(page.downloads.length,1);
});

test('a saved state comes back with its radios, values and agent slots',async t=>{
  const state=createStage1Defaults();
  Object.assign(state,{os:'macos',project:{name:'앱',context:'설명'},agentCount:4,commonInstructions:'공통'});
  AGENT_IDS.forEach((id,index)=>Object.assign(state.agents[id],{roleName:id+' 역할',roleDocument:id+' 문서',cli:['codex','claude','codex','claude'][index],model:['','opus','gpt-5.1-codex','claude-sonnet-4-5'][index]}));
  const page=await openPage(t,{stored:{[KEY]:JSON.stringify(state)}});
  assert.equal(page.$('os-macos').checked,true);assert.equal(page.$('os-windows').checked,false);
  assert.equal(page.$('count-4').checked,true);assert.equal(page.$('count-2').checked,false);
  assert.equal(page.$('project-name').value,'앱');assert.equal(page.$('project-context').value,'설명');assert.equal(page.$('common-instructions').value,'공통');
  for(const id of AGENT_IDS){
    assert.equal(page.$('role-name-'+id).value,id+' 역할');assert.equal(page.$('role-doc-'+id).value,id+' 문서');
    assert.equal(page.$('agent-card-'+id).hidden,false);
    // The model select offers the aliases only for Claude Code and shows the saved model: an alias as itself, any
    // other ID as 직접 입력… with its field shown, nothing as CLI 기본값.
    assert.deepEqual(modelOptions(page,id),state.agents[id].cli==='claude'?['',...CLAUDE_MODEL_ALIASES,'_custom']:['','_custom'],id);
    assert.equal(page.$('model-choice-'+id).disabled,false);
    assert.equal(page.$('model-'+id).value,state.agents[id].model);
  }
  assert.deepEqual(AGENT_IDS.map(id=>[page.$('model-choice-'+id).value,page.$('model-custom-'+id).hidden]),[['',true],['opus',true],['_custom',false],['_custom',false]]);
  assert.equal(page.$('draft-state').textContent,'다운로드 준비 완료');
  // A complete state saved by the earlier page (it always held a mode, a count and every CLI) opens at 4/4.
  assert.equal(page.$('mode-custom').checked,true);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('cli-'+id).value),['codex','claude','codex','claude']);
  assert.equal(page.$('progress-count').textContent,'4/4');
  assert.equal(page.$('download-zip').getAttribute('aria-disabled'),null);
  assert.deepEqual(page.writes,[]);
});

test('tab storage the page cannot read opens blank and is replaced by the next change',async t=>{
  for(const raw of ['{not json','{"format":"coding-agent-kickstart.stage1","version":9}','null','[]']){
    const page=await openPage(t,{stored:{[KEY]:raw}});
    assert.deepEqual(['count-2','mode-custom','os-macos'].map(id=>page.$(id).checked),[false,false,false],raw);
    assert.equal(page.$('progress-count').textContent,'0/4');
    await page.type('project-name','새 앱');
    assert.equal(page.saved().project.name,'새 앱');
  }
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
  assert.match(html,/<p id="save-state" class="save-state" role="status">이 탭에만 자동 저장\(새로 들어오면 빈 화면\)<\/p>/);
  assert.equal(full.$('save-state').textContent,'','the controller leaves the default line');
  await full.type('project-name','앱');
  assert.equal(full.$('save-state').textContent,'저장하지 못했습니다 · 저장 공간을 확인하세요');
});

test('agent count, CLI and mode change the page in place: the same controls, hidden slots keep their text',async t=>{
  const page=await openPage(t);
  const controls=new Map(['role-name-C','role-doc-C','cli-C','model-C','model-choice-C','model-choice-A','role-name-A'].map(id=>[id,page.$(id)]));
  await page.choose('mode-custom');
  assert.equal(page.$('custom-pane').hidden,false);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('role-card-'+id).hidden),[true,true,true,true],'no count chosen yet');
  await page.select('cli-A','claude');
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
  assert.deepEqual(modelOptions(page,'A'),['','_custom']);
  await page.select('cli-A','claude');
  assert.deepEqual(modelOptions(page,'A'),['',...CLAUDE_MODEL_ALIASES,'_custom']);
  assert.equal(page.$('model-choice-A'),controls.get('model-choice-A'),'the select is the same control; only its options follow the CLI');
  await page.choose('mode-template');
  assert.equal(page.$('custom-pane').hidden,true);assert.equal(page.$('template-pane').hidden,false);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[true,true,true,true],'no template chosen yet');
  assert.equal(page.$('agents-empty').hidden,false);
  // The template radios are made by the page, so they are found under their holder rather than by id.
  const find=node=>node.id==='template-1'?node:(node.children??[]).map(find).find(Boolean);
  const radio=find(page.$('template-options'));
  assert.deepEqual([radio.value,radio.getAttribute('autocomplete')],['design-build-verify','off'],'the browser does not restore the radio by itself');
  radio.checked=true;await page.fire('change',radio);
  assert.deepEqual(AGENT_IDS.map(id=>page.$('agent-card-'+id).hidden),[false,false,true,true],'template 1 has two agents');
  assert.equal(page.$('file-count').textContent,'10개 파일');
  const [,other]=page.$('template-options').children.map(label=>label.children[0]);
  other.checked=true;await page.fire('change',other);
  assert.ok(page.$('template-detail').textContent.startsWith(STAGE1_TEMPLATES[1].name+' · 담당 1명'),'the detail follows the choice');
  await page.choose('mode-custom');
  assert.equal(page.$('role-name-C').value,'리뷰');
  assert.equal(page.saved().mode,'custom');
});

test('download lists what is missing in screen order and focuses it, then downloads the ZIP and updates the start guide',async t=>{
  const page=await openPage(t);
  assert.equal(page.$('download-zip').getAttribute('aria-disabled'),'true');
  await page.click('download-zip');
  assert.equal(page.downloads.length,0);
  assert.equal(page.$('validation-errors').hidden,false);
  assert.deepEqual(listText(page),['개발 OS를 선택해주세요.','프로젝트 이름을 입력해주세요.','작업 방식을 선택해주세요.']);
  assert.equal(page.document.activeElement,page.$('os-macos'),'01 개발 OS comes first');
  assert.equal(page.$('validation-alert').textContent,'확인이 필요한 항목이 3개 있습니다.');
  assert.equal(page.$('project-name-error').textContent,'프로젝트 이름을 입력해주세요.');
  assert.equal(page.$('project-name').getAttribute('aria-invalid'),'true');
  assert.equal(page.$('mode-error').textContent,'작업 방식을 선택해주세요.');
  assert.equal(page.$('mode-template').getAttribute('aria-invalid'),null,'radios carry no aria-invalid');
  // Each choice that comes into view asks for the next one: the count, then roles and a CLI per agent.
  await page.choose('mode-custom');
  assert.equal(page.$('mode-error').hidden,true);
  assert.equal(page.$('count-error').textContent,'담당 에이전트 수를 선택해주세요.');
  await page.choose('count-2');
  assert.deepEqual(listText(page),['개발 OS를 선택해주세요.','프로젝트 이름을 입력해주세요.','A 담당 역할 이름을 입력해주세요.','A 담당 역할 문서를 입력해주세요.','B 담당 역할 이름을 입력해주세요.','B 담당 역할 문서를 입력해주세요.','A 담당 CLI를 선택해주세요.','B 담당 CLI를 선택해주세요.']);
  // Each error also sits under its own control (OS under the group), so the field the focus lands on says what is wrong.
  for(const [id,text] of [['os-error','개발 OS를 선택해주세요.'],['role-name-A-error','A 담당 역할 이름을 입력해주세요.'],['role-doc-B-error','B 담당 역할 문서를 입력해주세요.'],['cli-B-error','B 담당 CLI를 선택해주세요.']])
    assert.deepEqual([page.$(id).hidden,page.$(id).textContent],[false,text],id);
  assert.equal(page.$('role-doc-B').getAttribute('aria-invalid'),'true');
  assert.equal(page.$('cli-B').getAttribute('aria-invalid'),'true');
  assert.equal(page.$('role-name-C-error').hidden,true,'C is not shown');
  // Once the count is wrong the alert is emptied (not announced) until the next press says it again.
  await page.type('role-name-A','A 역할');
  assert.equal(page.$('validation-alert').textContent,'','no stale "3개" while 7 are listed');
  assert.equal(page.$('role-name-A-error').hidden,true);
  assert.equal(page.$('role-name-A').getAttribute('aria-invalid'),null);
  await page.choose('os-macos');
  await page.type('project-name','a/b');
  await page.click('download-zip');
  assert.equal(page.document.activeElement,page.$('project-name'));
  await page.type('project-name','내 앱');
  assert.equal(page.$('project-name').getAttribute('aria-invalid'),null);
  for(const id of ['A','B']){await page.type('role-name-'+id,id+' 역할');await page.type('role-doc-'+id,id+' 문서');}
  await page.select('cli-A','claude');await page.select('cli-B','codex');
  assert.equal(page.$('cli-B').getAttribute('aria-invalid'),null);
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
  assert.equal(page.$('download-zip').getAttribute('aria-disabled'),null,'all four steps done');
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
  // Downloaded: 설정 진행 and the line above the button say so, the button shows a check, and 시작 안내 is marked as
  // the next thing to do. Nothing more is announced than the one message below.
  const downloadedState=()=>({title:page.$('progress-title').textContent,note:page.$('progress-note').textContent,draft:page.$('draft-state').textContent,
    flags:[page.$('draft-state').dataset.downloaded,page.$('download-zip').dataset.downloaded,page.$('next-steps').dataset.next],badge:!page.$('next-steps-badge').hidden});
  assert.deepEqual(downloadedState(),{title:'다운로드됨',note:'다음: 시작 안내대로 압축을 풀고 ./workflow를 실행하세요.',draft:'다운로드됨',flags:['true','true','true'],badge:true});
  assert.equal(page.$('progress-count').textContent,'4/4');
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
  assert.deepEqual(downloadedState(),{title:'다운로드 준비 완료',note:'ZIP 다운로드를 누르면 받습니다.',draft:'다운로드 준비 완료',flags:['false','false','false'],badge:false},'a change ends the downloaded state');
  assert.equal(page.$('step-unzip').textContent,'받은 내 앱.zip을 탐색기에서 "압축 풀기"로 풉니다.');
  assert.match(page.$('step-open').textContent,/^압축을 풀면 생긴 내 앱 폴더\(README-workflow 파일이 보이는 안쪽 폴더\)를 탐색기에서 열고, 빈 곳을 오른쪽 클릭해 "터미널에서 열기"를 고르거나 주소 표시줄에 powershell을 입력하고 Enter를 누릅니다\.$/,'Explorer hides .cmd');
  await page.choose('os-macos');
  assert.equal(page.$('next-steps-done').hidden,false);
  assert.equal(downloadedState().title,'다운로드됨','the same settings as the ZIP again');
  await page.type('project-name','다른 이름');
  assert.equal(page.$('next-steps-done').hidden,true);
  // An ASCII folder name: Ghostty opens its own windows or tabs and asks before each; the folders above it may still have Korean.
  await page.type('project-name','my-app');
  assert.match(page.$('step-windows').textContent,/^새 Terminal 창이 2개 열리고\(Ghostty에서 실행하면 Ghostty 창이나 탭\. 창마다 실행해도 되는지 물으면 Allow\. 폴더 경로에 한글 등 ASCII 밖 글자가 있으면 Ghostty에서도 Terminal 창\), 각 담당이/);
  // Linux: the terminal ./workflow runs in, whatever the folder name, and what happens when a window does not open.
  await page.choose('os-linux');
  assert.equal(page.$('next-steps-os').textContent,'Linux에서 이렇게 시작합니다.');
  assert.equal(page.$('step-unzip').textContent,'받은 my-app.zip을 파일 관리자에서 오른쪽 클릭해 압축을 풉니다.');
  assert.match(page.$('step-open').textContent,/^압축을 풀면 생긴 my-app 폴더를 파일 관리자에서 오른쪽 클릭해 "터미널에서 열기"를 고릅니다\(없으면 그 폴더를 열고 빈 곳을 오른쪽 클릭\)\. 그런 메뉴가 없으면 터미널을 열고 cd \(끝에 공백\)를 입력한 뒤/);
  assert.match(page.$('step-windows').textContent,/^새 터미널 창이 2개 열리고\(\.\/workflow를 실행한 터미널 앱의 창\. 열지 못한 창이 있으면 대신 실행할 명령을 보여 줍니다\), 각 담당이/);
  assert.equal(page.$('step-run-cmd').hidden,true,'Linux has no cmd step');
  assert.doesNotMatch(['step-unzip','step-open','step-run','step-checks','step-windows'].map(id=>page.$(id).textContent).join(' '),/Finder|Ghostty|탐색기|PowerShell|Terminal/);
  assert.deepEqual(['fetch-host','fetch-os','fetch-window'].map(id=>page.$(id).textContent),['linux','Linux','./workflow를 실행한 터미널 앱']);
  assert.equal(page.$('fetch-cmd').hidden,true);
  await page.type('project-name','내 앱');
  assert.deepEqual([page.$('fetch-window').textContent,page.saved().os],['./workflow를 실행한 터미널 앱','linux'],'a Korean folder name changes nothing on Linux');
  await page.choose('os-macos');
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
});

test('the model select: disabled until a CLI is chosen; 직접 입력… shows the model ID field; the state and the ZIP hold only the model text',async t=>{
  const page=await openPage(t);
  await page.choose('os-macos');await page.type('project-name','앱');await page.choose('mode-custom');await page.choose('count-1');
  await page.type('role-name-A','설계');await page.type('role-doc-A','문서');
  assert.deepEqual([page.$('model-choice-A').disabled,modelOptions(page,'A'),page.$('model-choice-A').value,page.$('model-custom-A').hidden],[true,['','_custom'],'',true]);
  assert.match(page.$('model-help-A').textContent,/^CLI를 먼저 고르면/);
  await page.select('cli-A','claude');
  assert.equal(page.$('model-choice-A').disabled,false);
  // 직접 입력… shows the empty field; nothing is stored until something is typed, and the field stays while typing.
  // Stepped to from CLI 기본값 through every alias (one change each, as the keyboard does), it still holds nothing.
  for(const value of ['sonnet','opus','haiku','_custom'])await page.select('model-choice-A',value);
  assert.deepEqual([page.$('model-custom-A').hidden,page.$('model-A').value,page.saved().agents.A.model],[false,'','']);
  await page.type('model-A','sonnet');
  assert.deepEqual([page.$('model-choice-A').value,page.$('model-custom-A').hidden,page.saved().agents.A.model],['_custom',false,'sonnet'],'typing an alias keeps the field');
  await page.type('model-A','claude-opus-4-1');
  await page.click('download-zip');
  const typed=resolveStage1(page.saved());
  assert.equal(typed.agents[0].model,'claude-opus-4-1');
  // CLI 기본값 empties the model; an alias is the model itself. The hidden field keeps the typed ID.
  await page.select('model-choice-A','');
  assert.deepEqual([page.$('model-custom-A').hidden,page.saved().agents.A.model,page.$('model-A').value,resolveStage1(page.saved()).agents[0].model],[true,'','claude-opus-4-1',null]);
  await page.select('model-choice-A','haiku');
  assert.equal(page.saved().agents.A.model,'haiku');
  // 직접 입력… again brings the typed ID back, not the alias passed last (the keyboard steps through every option).
  await page.select('model-choice-A','opus');await page.select('model-choice-A','_custom');
  assert.deepEqual([page.$('model-custom-A').hidden,page.$('model-A').value,page.saved().agents.A.model],[false,'claude-opus-4-1','claude-opus-4-1']);
  await page.select('model-choice-A','haiku');
  // A value that is not an option of this CLI is ignored.
  await page.select('model-choice-A','gpt-5');
  assert.equal(page.saved().agents.A.model,'haiku');
  // Back to no CLI with a model ID typed: the field stays with its text (it is still saved), and the help says so.
  await page.select('model-choice-A','_custom');await page.type('model-A','claude-opus-4-1');
  await page.select('cli-A','');
  assert.deepEqual([page.$('model-choice-A').disabled,page.$('model-choice-A').value,page.$('model-custom-A').hidden,page.$('model-A').value,page.saved().agents.A.model],[true,'_custom',false,'claude-opus-4-1','claude-opus-4-1']);
  assert.equal(page.$('model-help-A').textContent,'CLI를 먼저 고르세요. 적어 둔 모델 ID는 그대로 남고, 비우면 CLI 기본 모델입니다.');
  await page.type('model-A','');
  await page.select('cli-A','claude');await page.select('model-choice-A','haiku');
  // Reopened, an alias shows as itself and any other model as 직접 입력… with its text.
  for(const [model,choice] of [['opus','opus'],['claude-opus-4-1','_custom'],['','']]){
    const saved=page.saved();saved.agents.A.model=model;
    const again=await openPage(t,{stored:{[KEY]:JSON.stringify(saved)}});
    assert.deepEqual([again.$('model-choice-A').value,again.$('model-custom-A').hidden,again.$('model-A').value],[choice,choice!=='_custom',model],model);
  }
});

test('an error on typed text shows under its field at once; a missing value waits for the first press',async t=>{
  const page=await openPage(t);
  await page.choose('mode-custom');await page.choose('count-2');
  await page.type('role-name-A','😀'.repeat(40));
  assert.equal(page.$('role-name-A-error').hidden,true,'40 characters (code points) are allowed, emoji included');
  await page.type('role-name-A','😀'.repeat(41));
  assert.equal(page.$('role-name-A-error').textContent,'A 담당 역할 이름은 40자 이하로 입력해주세요.');
  assert.equal(page.$('role-name-A').getAttribute('aria-invalid'),'true');
  assert.equal(page.$('validation-errors').hidden,true,'the list still waits for a press');
  await page.type('project-context','앞 <!-- coding-agent-kickstart:context-empty --> 뒤');
  assert.match(page.$('project-context-error').textContent,/빈 설명 표식/);
  await page.type('common-instructions','깨진 \uFFFD');
  assert.match(page.$('common-instructions-error').textContent,/^공통 지침에 깨진 문자/);
  for(const id of ['os-error','role-doc-A-error','role-name-B-error','project-name-error','cli-A-error','cli-B-error'])assert.equal(page.$(id).hidden,true,id+' (missing) waits');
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

test('settings stay in this tab: a new visit opens blank, a reload or a back/forward visit continues',async t=>{
  const visit=await openPage(t);
  assert.deepEqual(visit.writes,[],'nothing written to this tab yet');
  await visit.choose('os-macos');
  assert.equal(visit.saved().os,'macos');
  assert.equal(visit.$('save-state').textContent,'이 탭에 저장됨');
  // A reload or a back/forward visit of the same tab finds its own settings.
  for(const navigation of ['reload','back_forward']){
    const again=await openPage(t,{stored:{[KEY]:visit.storage.get(KEY)},navigation});
    assert.equal(again.$('os-macos').checked,true,navigation);
  }
  // Any other visit in the same tab (the address again, a link, a bookmark, an unknown type) starts blank,
  // and the tab's old settings go unread.
  for(const navigation of ['navigate','prerender',null]){
    const fresh=await openPage(t,{stored:{[KEY]:visit.storage.get(KEY)},navigation});
    assert.deepEqual(['os-macos','os-windows'].map(id=>fresh.$(id).checked),[false,false],String(navigation));
    assert.equal(fresh.storage.has(KEY),false);
    assert.deepEqual(fresh.writes,[['remove',KEY]]);
    assert.equal(fresh.$('toast').hidden,true,'unread, so nothing to say');
  }
});

test('an imported file with CRLF or CR line ends is kept as the field shows it (LF), so the ZIP matches the screen',async t=>{
  const page=await openPage(t);
  await page.importText('role-doc-A','# 역할\r\n\r\n- 첫째\r\n- 둘째\r\n','role.md');
  assert.equal(page.saved().agents.A.roleDocument,'# 역할\n\n- 첫째\n- 둘째\n');
  assert.equal(page.$('role-doc-A').value,'# 역할\n\n- 첫째\n- 둘째\n');
  assert.equal(page.$('toast').textContent,'role.md 내용을 불러왔습니다.');
  assert.equal(page.document.activeElement,page.$('role-doc-A'));
  await page.importText('common-instructions','line1\rline2\r\nline3');
  assert.equal(page.saved().commonInstructions,'line1\nline2\nline3\n','a last line without a line end gets one');
  await page.importText('project-context','설명\r\n');
  assert.equal(page.saved().project.context,'설명\n');
  // The same text typed again (what a textarea would send) is no change: the download line stays.
  await page.choose('os-macos');await page.type('project-name','앱');await page.choose('mode-custom');await page.choose('count-2');
  await page.type('role-name-A','A');await page.type('role-name-B','B');await page.type('role-doc-B','B 문서');await page.select('cli-A','claude');await page.select('cli-B','codex');
  await page.click('download-zip');
  assert.equal(page.downloads.length,1);
  assert.equal(page.$('next-steps-done').hidden,false);
  await page.type('role-doc-A',page.$('role-doc-A').value);
  assert.equal(page.$('next-steps-done').hidden,false,'no hidden CR made the settings differ');
  const state=page.saved(),files=buildStage1Files(state);
  assert.doesNotMatch(files.find(item=>item.path==='앱/.workflow/agents/A.md').content,/\r/);
  // The files are the same without the last line ends.
  for(const [part,key] of [[state,'commonInstructions'],[state.project,'context'],[state.agents.A,'roleDocument']]){assert.ok(part[key].endsWith('\n'));part[key]=part[key].slice(0,-1);}
  assert.deepEqual(buildStage1Files(state),files);
});

test('an imported file replaces the text as an edit that Undo takes back, or only after a question; a file that is not UTF-8 changes nothing',async t=>{
  const page=await openPage(t),field=page.$('project-context'),toast=()=>page.$('toast').textContent;
  const now=()=>[field.value,page.saved().project.context,page.edits.length,page.asked.length];
  await page.type('project-context','적은 글');
  const saves=page.writes.length;
  // A last line without a line end gets one, as its document in the ZIP does.
  await page.importText('project-context','새 글','new.md');
  assert.deepEqual(now(),['새 글\n','새 글\n',1,0]);assert.deepEqual(page.edits,[['project-context','적은 글']]);
  assert.equal(page.writes.length,saves+1,'one save, not one for every line the browser puts in');
  assert.equal(toast(),'new.md 내용을 불러왔습니다. 실행 취소하면 전에 적은 글로 돌아갑니다.');
  // The line end that closes both texts stays out of the edit: with it, Chromium's Redo loses the first line.
  await page.importText('project-context','다음\n글');
  assert.deepEqual(now(),['다음\n글\n','다음\n글\n',2,0]);assert.deepEqual(page.replaced,[0,'새 글'.length]);
  assert.deepEqual(field.selection,Array(2).fill('다음\n글\n'.length),'the next key goes on after the file, not before its last line end');
  // Notepad's mark at the start of a UTF-8 file is not text.
  await page.importText('project-context',new Uint8Array([0xef,0xbb,0xbf,0x61]),'bom.txt');assert.deepEqual(now(),['a\n','a\n',3,0]);
  // EUC-KR 한글, and UTF-16 with its mark: read as UTF-8 they would fill the field with broken letters.
  for(const bytes of [[0xc7,0xd1,0xb1,0xdb],[0xff,0xfe,0x5c,0xd5,0x00,0xae]]){
    await page.importText('project-context',new Uint8Array(bytes),'old.txt');
    assert.equal(toast(),'UTF-8 파일이 아니라 글자가 깨집니다. UTF-8로 다시 저장해 골라 주세요.');
    assert.deepEqual(now(),['a\n','a\n',3,0]);
  }
  // 500 lines are still an edit. Over that the browser would take seconds to insert them, so the text is set at once, after a question.
  const most='- 줄\n'.repeat(500),long=most+'- 줄\n';
  await page.importText('project-context',most.slice(0,-1),'most.md');assert.deepEqual(now(),[most,most,4,0]);
  page.answer=false;await page.importText('project-context',long,'long.md');
  assert.deepEqual(now(),[most,most,4,1]);
  assert.deepEqual(page.asked,['지금 적힌 글을 long.md 내용으로 바꿀까요? 실행 취소로 되돌릴 수 없습니다.']);
  assert.match(toast(),/^most\.md /,'after a no nothing was imported, so nothing is announced');
  assert.deepEqual(field.selection,[0,0],'the next key does not replace the text just kept');
  page.answer=true;await page.importText('project-context',long,'long.md');
  assert.deepEqual(now(),[long,long,4,2]);assert.deepEqual(field.selection,Array(2).fill(long.length));
  assert.equal(toast(),'long.md 내용을 불러왔습니다.');
  // An empty field has nothing to lose, and an empty file empties the field.
  await page.importText('role-doc-A',long);assert.deepEqual([page.asked.length,page.saved().agents.A.roleDocument],[2,long]);
  await page.importText('project-context','');assert.deepEqual(now(),['','',5,2]);assert.deepEqual(page.edits.at(-1),['project-context',long]);
  // The agent count was lowered while the file was read: a hidden field cannot take the focus, and the text must not land
  // in the field that has it.
  await page.type('common-instructions','공통');await page.type('role-doc-C','C의 글');
  page.$('common-instructions').focus();page.$('role-doc-C').focus=()=>{};
  await page.importText('role-doc-C','새 C\n');
  assert.deepEqual([page.$('common-instructions').value,page.saved().commonInstructions,page.saved().agents.C.roleDocument,page.edits.length,page.asked.length],['공통','공통','새 C\n',5,3]);
  // A browser without that edit, or that answers it with an error: asked for short files too.
  for(const undo of [false,'throws']){
    const plain=await openPage(t,{undo}),both=()=>[plain.saved().project.context,plain.$('project-context').value,plain.asked.length];
    await plain.importText('project-context','하나\n');assert.deepEqual(both(),['하나\n','하나\n',0]);
    plain.answer=false;await plain.importText('project-context','둘\n');assert.deepEqual(both(),['하나\n','하나\n',1]);
    await plain.type('project-context','이어 쓴 글');assert.equal(plain.saved().project.context,'이어 쓴 글','typing is saved again after an import');
  }
  // One that takes the text only partly: the whole text after a yes, all of the old one after a no.
  const partly=await openPage(t,{undo:'partly'}),both=()=>[partly.saved().project.context,partly.$('project-context').value,partly.asked.length];
  await partly.type('project-context','하나');await partly.importText('project-context','둘셋\n');assert.deepEqual(both(),['둘셋\n','둘셋\n',1]);
  partly.answer=false;await partly.importText('project-context','넷다섯\n');assert.deepEqual(both(),['둘셋\n','둘셋\n',2]);
});

test('the brand goes to the top and the line under 04 to ZIP 다운로드, both without leaving the page or a #name in the address',async t=>{
  const page=await openPage(t);
  assert.match(html,/<a class="brand" id="brand" href="#top" aria-label="Coding Agent Kickstart, 맨 위로">/);
  assert.equal(await page.follow('brand'),true);assert.deepEqual(page.scrolls,[[0,0]]);
  for(const key of ['metaKey','ctrlKey','shiftKey'])assert.equal(await page.follow('brand',{[key]:true}),false,key+': it opens as a link does');
  await page.choose('os-macos');await page.type('project-name','my-app');await page.choose('mode-custom');await page.choose('count-1');await page.type('role-name-A','A');await page.type('role-doc-A','문서');
  assert.equal(page.$('step-ask').textContent,'A 담당의 창에 할 일을 적으면 시작합니다.','one agent has nobody to pass text to');
  assert.equal(page.$('agents-done').hidden,true);
  await page.select('cli-A','claude');
  assert.equal(page.$('agents-done').hidden,false,'all four steps are done');
  assert.equal(await page.follow('go-download'),true);assert.equal(page.document.activeElement,page.$('download-zip'));
  await page.type('project-name','');assert.equal(page.$('agents-done').hidden,true);
  const rest=' 담당끼리는 이어져 있지 않으니, 넘길 말은 복사해 받을 담당의 창에 붙여 넣으세요.';
  await page.choose('count-2');assert.equal(page.$('step-ask').textContent,'맡길 담당의 창에 할 일을 적으면 시작합니다.'+rest);
  // Every template begins with A and needs the Git repository that the launcher asks about.
  const git=' 템플릿은 Git 저장소에서 일하니 Git 질문에는 Enter를 누르세요.',asked='처음에는 Git 저장소로 만들지(git init) 묻고, 프로젝트 설명이 비어 있으면 누구와 정리할지 묻습니다.';
  assert.equal(page.$('step-checks').textContent,asked);
  await page.choose('mode-template');const radio=(function find(node){return node.id==='template-1'?node:(node.children??[]).map(find).find(Boolean);})(page.$('template-options'));
  radio.checked=true;await page.fire('change',radio);assert.equal(page.$('step-ask').textContent,'A 담당의 창에 할 일을 적으면 시작합니다.'+rest);
  assert.equal(page.$('step-checks').textContent,asked+git);
});

test('a Claude Code alias left under Codex is said under the model field; the Windows guide also names the address bar',async t=>{
  // The page offers exactly the aliases the check refuses for Codex (a choice of the select, not typed text).
  const page=await openPage(t);
  await page.choose('mode-custom');await page.choose('count-2');await page.select('cli-A','claude');
  await page.select('cli-B','claude');
  assert.deepEqual(modelOptions(page,'B'),['',...CLAUDE_MODEL_ALIASES,'_custom']);
  await page.select('model-choice-B','opus');
  assert.equal(page.saved().agents.B.model,'opus');
  assert.equal(page.$('model-B').value,'','the hidden model ID field holds only typed text');
  assert.equal(page.$('model-custom-B').hidden,true);
  assert.equal(page.$('model-B-error').hidden,true,'an alias is fine for Claude Code');
  await page.select('cli-B','codex');
  assert.equal(page.saved().agents.B.model,'opus','the model stays');
  // Codex has no aliases, so the kept model shows as 직접 입력… with its text, and the error is right under it.
  assert.deepEqual([page.$('model-choice-B').value,page.$('model-custom-B').hidden,page.$('model-B').value],['_custom',false,'opus']);
  assert.equal(page.$('model-B-error').hidden,false,'said at once: it is a value the user gave');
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
  // Codex on Windows asks one thing more.
  const sandbox=' Codex는 샌드박스 설정도 물을 수 있습니다(고르는 방법은 README-workflow에 있습니다).';
  assert.ok(page.$('step-windows').textContent.endsWith(sandbox));
  await page.choose('os-linux');assert.doesNotMatch(page.$('step-windows').textContent,/샌드박스/);
  await page.choose('os-windows');await page.select('cli-B','claude');assert.doesNotMatch(page.$('step-windows').textContent,/샌드박스/);
});
