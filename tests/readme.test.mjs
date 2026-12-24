// README.md is what a visitor of the repository sees first: its pictures and links have to be there, and it has to show
// what the site offers today. GitHub shows a missing picture or a dead link without any warning.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {CLI_SETUP} from '../web/stage1-documents.mjs';
import {STAGE1_TEMPLATES} from '../web/stage1-templates.mjs';

const ROOT=new URL('../',import.meta.url),read=file=>readFileSync(new URL(file,ROOT),'utf8'),readme=read('README.md');
const targets=[...readme.matchAll(/(?:href|src|srcset)="([^"]+)"|\]\(([^)\s]+)\)/g)].map(match=>match[1]??match[2]).filter(target=>!/^https?:/.test(target));
/** The names GitHub gives the headings of a document: small letters, a hyphen for each space, no other marks. */
const anchors=file=>new Set([...read(file).matchAll(/^#+ (.+)$/gm)].map(([,title])=>title.trim().toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu,'').replaceAll(' ','-')));

test('every link inside README.md leads to a file and a heading that exist',()=>{
  assert.ok(targets.length>30);
  for(const target of targets){
    const [file,anchor]=target.split('#');
    assert.ok(!file||existsSync(new URL(file,ROOT)),target);
    if(anchor)assert.ok(anchors(file||'README.md').has(decodeURIComponent(anchor)),target);
  }
});

test('every picture has a dark and a light version and a description, and docs/images/ holds nothing else',()=>{
  const pictures=[...readme.matchAll(/<picture>\s*<source media="\(prefers-color-scheme: dark\)" srcset="docs\/images\/([^"]+)-dark\.(png|gif)">\s*<img src="docs\/images\/([^"]+)-light\.(png|gif)"[^>]* alt="([^"]+)">\s*<\/picture>/g)];
  for(const [,dark,darkType,light,lightType] of pictures)assert.equal(`${light}.${lightType}`,`${dark}.${darkType}`);
  assert.deepEqual(new Set(readdirSync(new URL('docs/images/',ROOT)).filter(name=>name!=='.DS_Store')),new Set(pictures.flatMap(([,name,type])=>[`${name}-dark.${type}`,`${name}-light.${type}`])));
  assert.equal(readme.match(/<img src="docs\/images\//g).length,pictures.length);
});

test('README.md shows every template with its number of agents and its scenario, and what each CLI needs',()=>{
  STAGE1_TEMPLATES.forEach(({name,agents},index)=>{
    const card=new RegExp(`<b>${name}</b>[^\\n]*담당 ${agents.length}명[\\s\\S]{0,400}?docs/SCENARIOS\\.md#시나리오-${index+4}--`);
    assert.match(readme,card,name);
  });
  for(const {guide,account} of Object.values(CLI_SETUP)){assert.ok(readme.includes(`](${guide})`),guide);assert.ok(readme.includes(account),account);}
});
