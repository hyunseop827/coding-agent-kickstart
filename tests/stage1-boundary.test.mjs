import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// web/ holds the stage-1 page only (docs/STAGE1_DESIGN.md 3.1): index.html, style.css, theme.js,
// fonts/ and web/stage1-*.mjs. The earlier stage-2 code (its generator, templates and records
// server) was removed; nothing may come back next to the page or import across.
const root=fileURLToPath(new URL('../',import.meta.url)),web=path.join(root,'web');
const isStage1=name=>/^stage1-.*\.mjs$/.test(name);
const REQUIRED=['stage1-config.mjs','stage1-templates.mjs','stage1-zip.mjs','stage1-prompts.mjs','stage1-documents.mjs','stage1-launcher-posix.mjs','stage1-launcher-windows.mjs','stage1-package.mjs','stage1-app.mjs'];

/** Every module specifier in a source: static import/export ... from, bare `import '...'` and import('...').
 * Conservative: text that only looks like an import (a comment or a generated script) also counts. */
function specifiers(source){
  const found=[];
  for(const pattern of [/\b(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])([^'"\n]+)\1/g,/\bimport\s*(['"])([^'"\n]+)\1/g,/\bimport\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g])
    for(const match of source.matchAll(pattern))found.push(match[2]);
  return found;
}
const read=file=>readFileSync(file,'utf8');
function localImports(name){
  return specifiers(read(path.join(web,name))).filter(specifier=>specifier.startsWith('.')).map(specifier=>path.relative(web,path.resolve(web,specifier)));
}

test('the import parser sees static, multi-line, re-export, bare and dynamic imports',()=>{
  assert.deepEqual(specifiers("import a from './a.mjs';\nimport {\n  b,\n  c\n} from \"./b.mjs\";\nexport {d} from './d.mjs';\nexport * from './e.mjs';\nimport './f.mjs';\nconst g=await import('./g.mjs');"),
    ['./a.mjs','./b.mjs','./d.mjs','./e.mjs','./f.mjs','./g.mjs']);
  assert.deepEqual(localImports('stage1-package.mjs').every(isStage1),true);
});

test('web/ holds the stage-1 page only, and the stage-2 server is gone',()=>{
  const names=readdirSync(web).sort();
  assert.deepEqual(names.filter(name=>!isStage1(name)),['fonts','index.html','style.css','theme.js']);
  for(const name of REQUIRED)assert.ok(names.includes(name),name);
  assert.equal(existsSync(path.join(root,'server')),false,'no server/');
});

test('stage-1 modules import only sibling stage-1 modules that exist',()=>{
  const names=readdirSync(web).filter(isStage1);
  for(const name of names){
    for(const specifier of specifiers(read(path.join(web,name))))assert.ok(specifier.startsWith('./')&&!specifier.includes('/',2),`${name} imports ${specifier}: only sibling modules`);
    for(const imported of localImports(name)){assert.ok(isStage1(imported),`${name} imports ${imported}`);assert.ok(names.includes(imported),`${name} imports missing ${imported}`);}
  }
});

test('the stage-1 page loads only theme.js and stage1-app.mjs, whose whole import graph is stage-1 modules',()=>{
  const html=read(path.join(web,'index.html'));
  const scripts=[...html.matchAll(/<script\b([^>]*)>/g)].map(match=>/\bsrc="([^"]*)"/.exec(match[1])?.[1]??null);
  assert.deepEqual(scripts,['./theme.js','./stage1-app.mjs'],'the classic theme script, then the one module script; nothing inline');
  assert.doesNotMatch(read(path.join(web,'theme.js')),/\b(?:import|export)\b/,'theme.js is a classic script that loads nothing');
  assert.doesNotMatch(html,/importmap/);
  const graph=new Set(),queue=['stage1-app.mjs'];
  while(queue.length){const current=queue.shift();if(graph.has(current))continue;graph.add(current);queue.push(...localImports(current));}
  for(const name of graph)assert.ok(isStage1(name),'stage1-app.mjs reaches '+name);
  const preloaded=[...html.matchAll(/<link rel="modulepreload" href="\.\/([^"]*)">/g)].map(match=>match[1]);
  assert.deepEqual([...preloaded,'stage1-app.mjs'].sort(),[...graph].sort(),'the page preloads exactly the modules stage1-app.mjs imports');
  // Templates are imported statically (connect-src 'none'), so the browser test can swap that one module.
  assert.ok(specifiers(read(path.join(web,'stage1-app.mjs'))).includes('./stage1-templates.mjs'));
  for(const name of ['stage1-config.mjs','stage1-templates.mjs','stage1-package.mjs'])assert.ok(graph.has(name),name);
});
