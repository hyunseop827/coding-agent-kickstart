#!/usr/bin/env node
// Builds a web/ copy that also offers a draft template, so the harness can run a template that is not on the site
// yet. A draft is a template-N.md from the drafts folder outside the repository: "템플릿 이름:"·"한 줄 설명:"·
// "담당 X — 역할 이름:" lines and ```markdown blocks (three or more backticks; common instructions first, then one
// role document per agent).
// The copy's STAGE1_TEMPLATES gets the draft appended (or, when the site already ships its id, put in that template's
// place, to run a revised draft of a shipped template) and must still follow the template rules. Usage: README.md.
//
//   node draft-web.mjs --md DRAFT.md --out DIR [--web WEB_DIR] [--id ID]     # writes DIR/web (the .mjs files only)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const field = (md, label) => md.match(new RegExp(`^${label}: (.+)$`, 'm'))?.[1].trim();

/** The template object a draft describes. `id` overrides the draft's "템플릿 id:" line (backticks dropped). */
export function parseTemplateDraft(md, { id } = {}) {
  const text = md.replace(/\r\n/g, '\n');
  // The site keeps each text with one final newline; drafts often leave a blank line before the closing fence.
  const blocks = [...text.matchAll(/^(`{3,})markdown\n([\s\S]*?)\n\1$/gm)].map(m => m[2].trimEnd() + '\n');
  const roles = [...text.matchAll(/^담당 ([A-D]) — 역할 이름: (.+)$/gm)].map(m => ({ id: m[1], roleName: m[2].trim() }));
  const template = {
    id: id ?? field(text, '템플릿 id')?.replace(/`/g, ''),
    name: field(text, '템플릿 이름'),
    description: field(text, '한 줄 설명'),
  };
  for (const [key, value] of Object.entries(template)) if (!value) throw new Error(`draft: no ${key}`);
  if (!roles.length || blocks.length !== roles.length + 1)
    throw new Error(`draft: ${roles.length} role names but ${blocks.length} markdown blocks (want common instructions + one per role)`);
  template.commonInstructions = blocks[0];
  template.agents = roles.map((role, i) => ({ ...role, roleDocument: blocks[i + 1] }));
  return template;
}

const LIST = /^(export const STAGE1_TEMPLATES=Object\.freeze\(\[)([^\]]*)(\]\);)$/m;
/** stage1-templates.mjs source with `template` in STAGE1_TEMPLATES: appended, or in place of the one with its id. */
export function addTemplateToSource(source, template) {
  if (!LIST.test(source)) throw new Error('stage1-templates.mjs: STAGE1_TEMPLATES line not found');
  const merge = '(list,draft)=>list.some(t=>t.id===draft.id)?list.map(t=>t.id===draft.id?draft:t):[...list,draft]';
  return source.replace(LIST, (_, head, list, tail) => `${head}...(${merge})([${list}],${JSON.stringify(template)})${tail}`);
}

/** Korean error strings for a template list; empty when every template is usable. */
export function templateErrors(list,{hasControlCharacter,hasBrokenCharacter,BROKEN_NOTE,COMMON_MAX,roleNameError,roleDocumentError}){
  if(!Array.isArray(list))return ['템플릿 목록은 배열이어야 합니다.'];
  const errors=[],ids=new Set();
  list.forEach((template,index)=>{
    const label=`템플릿 ${index+1}${typeof template?.id==='string'&&template.id?`(${template.id})`:''}`;
    if(!template||typeof template!=='object'||Array.isArray(template)){errors.push(`${label}: 템플릿은 객체여야 합니다.`);return;}
    if(typeof template.id!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(template.id))errors.push(`${label}: id는 영문 소문자로 시작하고 영문 소문자·숫자·-만 쓰는 64자 이하여야 합니다.`);
    else if(ids.has(template.id))errors.push(`${label}: id가 다른 템플릿과 겹칩니다.`);
    else ids.add(template.id);
    if(typeof template.name!=='string'||!template.name.trim()||template.name.length>100||/[\r\n\u2028\u2029]/.test(template.name)||hasControlCharacter(template.name))errors.push(`${label}: 이름은 제어 문자 없는 한 줄 1~100자여야 합니다.`);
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

async function main(args) {
  const opt = name => { const i = args.indexOf('--' + name); return i < 0 ? undefined : args[i + 1]; };
  const die = m => { console.error('ERROR: ' + m); process.exit(1); };
  const md = path.resolve(opt('md') ?? die('--md'));
  const web = path.resolve(opt('web') ?? path.join(HERE, '..', '..', 'web'));
  const dest = path.join(path.resolve(opt('out') ?? die('--out')), 'web');
  if (fs.existsSync(dest)) die('exists: ' + dest);
  const template = parseTemplateDraft(fs.readFileSync(md, 'utf8'), { id: opt('id') });
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(web).filter(f => f.endsWith('.mjs'))) fs.copyFileSync(path.join(web, f), path.join(dest, f));
  const file = path.join(dest, 'stage1-templates.mjs');
  fs.writeFileSync(file, addTemplateToSource(fs.readFileSync(file, 'utf8'), template));
  const site = await import(pathToFileURL(file).href), { STAGE1_TEMPLATES } = site;
  const errors = templateErrors(STAGE1_TEMPLATES, site);
  if (errors.length) die(errors.join('\n'));
  console.log(JSON.stringify({ web: dest, templates: STAGE1_TEMPLATES.map(t => t.id) }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main(process.argv.slice(2));
