// The bundled fonts hold only the icons web/ uses (tools/fonts/subset.mjs), so a new icon needs new font files.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {usedIcons,woff2CodePoints} from '../tools/fonts/subset.mjs';

const web=path=>new URL('../web/'+path,import.meta.url);

test('both bundled fonts have the letters and every icon the page uses',()=>{
  const css=readFileSync(web('style.css'),'utf8'),icons=usedIcons(),family=/--font:("[^"]+")/.exec(css)[1];
  const files=[...css.matchAll(/@font-face\{font-family:("[^"]+");src:url\("\.\/(fonts\/[^"]+)"\) format\("woff2"\)/g)].map(([,name,file])=>(assert.equal(name,family),file));
  assert.equal(files.length,2);
  assert.ok(icons.length>20,'icons found in web/');
  for(const file of files){
    const has=woff2CodePoints(readFileSync(web(file)));
    for(const code of [...icons,...[...'Az09~·❯─→…'].map(char=>char.codePointAt(0))])assert.ok(has.has(code),`${file} lacks U+${code.toString(16)}: run tools/fonts/subset.mjs again`);
  }
});
