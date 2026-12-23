import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// web/ is published as it is (scripts/export-static.mjs), so every file of the page is listed here.
const web=fileURLToPath(new URL('../web/',import.meta.url));
const PUBLIC=['fonts/JetBrainsMonoNLNerdFontMono-Bold.woff2','fonts/JetBrainsMonoNLNerdFontMono-Regular.woff2','fonts/OFL.txt','fonts/SOURCES.txt','index.html','style.css','theme.js'];
const MODULES=['stage1-app.mjs','stage1-config.mjs','stage1-documents.mjs','stage1-launcher-posix.mjs','stage1-launcher-windows.mjs','stage1-package.mjs','stage1-prompts.mjs','stage1-templates.mjs','stage1-zip.mjs'];
const read=name=>readFileSync(path.join(web,name),'utf8');

test('web/ holds exactly the files of the page',()=>{
  const items=readdirSync(web,{recursive:true,withFileTypes:true}).filter(item=>!item.isDirectory());
  assert.deepEqual(items.map(item=>path.relative(web,path.join(item.parentPath,item.name)).split(path.sep).join('/')).sort(),[...PUBLIC,...MODULES].sort());
  assert.ok(items.every(item=>item.isFile()),'no symbolic link');
});

test('the page loads only theme.js and stage1-app.mjs, and every module imports only modules of web/',()=>{
  assert.deepEqual([...read('index.html').matchAll(/<script\b([^>]*)>/g)].map(match=>/\bsrc="([^"]*)"/.exec(match[1])?.[1]),['./theme.js','./stage1-app.mjs'],'the classic theme script, then the one module script; nothing inline');
  assert.doesNotMatch(read('theme.js'),/\b(?:import|export)\b/,'theme.js is a classic script that loads nothing');
  assert.deepEqual([...read('index.html').matchAll(/<link rel="modulepreload" href="\.\/([^"]*)">/g)].map(match=>match[1]).concat('stage1-app.mjs').sort(),MODULES,'every module is preloaded');
  for(const name of MODULES)for(const [,,specifier] of read(name).matchAll(/\b(?:from|import)\s*\(?\s*(['"`])([^'"`\n]+)\1/g))assert.ok(MODULES.includes(specifier.replace(/^\.\//,''))&&specifier.startsWith('./'),`${name} imports ${specifier}`);
});
