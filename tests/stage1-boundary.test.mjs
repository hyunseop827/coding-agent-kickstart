import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Stage 1 lives in web/stage1-*.mjs and shares no module with the stage-2 generator, its ZIP
// templates or the records code, in either direction (docs/STAGE1_DESIGN.md 3.1). The stage-2 ZIP
// bytes themselves are fixed by STAGE_TWO_DIGESTS in tests/mvp1-zip-text.test.mjs.
const root=fileURLToPath(new URL('../',import.meta.url)),web=path.join(root,'web');
const FORBIDDEN=name=>['package.mjs','builder-state.mjs','export-config.mjs','records.mjs','web-connection.mjs','features.mjs'].includes(name)||/^handoff-.*\.mjs$/.test(name)||/-template\.mjs$/.test(name);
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
const webModules=()=>readdirSync(web).filter(name=>name.endsWith('.mjs')).sort();
const read=file=>readFileSync(file,'utf8');
function localImports(name){
  return specifiers(read(path.join(web,name))).filter(specifier=>specifier.startsWith('.')).map(specifier=>path.relative(web,path.resolve(web,specifier)));
}
function walk(directory){
  if(!existsSync(directory))return [];
  return readdirSync(directory,{withFileTypes:true}).flatMap(item=>{
    const file=path.join(directory,item.name);
    if(item.isDirectory())return item.name==='node_modules'?[]:walk(file);
    return /\.(?:mjs|js|cjs|ts)$/.test(item.name)?[file]:[];
  });
}

test('the import parser sees static, multi-line, re-export, bare and dynamic imports',()=>{
  assert.deepEqual(specifiers("import a from './a.mjs';\nimport {\n  b,\n  c\n} from \"./b.mjs\";\nexport {d} from './d.mjs';\nexport * from './e.mjs';\nimport './f.mjs';\nconst g=await import('./g.mjs');"),
    ['./a.mjs','./b.mjs','./d.mjs','./e.mjs','./f.mjs','./g.mjs']);
  assert.equal(localImports('package.mjs').filter(FORBIDDEN).length,12,'package.mjs imports its templates and the handoff modules');
  assert.deepEqual(localImports('stage1-package.mjs').every(isStage1),true);
});

test('stage-1 modules exist and never reach a stage-2 module, directly or through another module',()=>{
  const names=webModules(),stage1=names.filter(isStage1);
  for(const name of REQUIRED)assert.ok(stage1.includes(name),name);
  for(const name of stage1){
    for(const specifier of specifiers(read(path.join(web,name))))assert.ok(specifier.startsWith('./')&&!specifier.includes('/',2),`${name} imports ${specifier}: only sibling modules`);
    const seen=new Set(),queue=[name];
    while(queue.length){
      const current=queue.shift();
      if(seen.has(current))continue;
      seen.add(current);
      assert.ok(!FORBIDDEN(current),`${name} reaches ${current}`);
      assert.ok(names.includes(current),`${name} imports missing ${current}`);
      queue.push(...localImports(current));
    }
  }
});

test('no stage-2 web module, script or server file imports a stage-1 module',()=>{
  const others=webModules().filter(name=>!isStage1(name)).map(name=>path.join(web,name));
  assert.ok(others.some(file=>file.endsWith('package.mjs')));
  for(const file of [...others,...walk(path.join(root,'scripts')),...walk(path.join(root,'server'))])
    for(const specifier of specifiers(read(file)))assert.doesNotMatch(specifier,/(?:^|\/)stage1-[^/]*$/,`${path.relative(root,file)} imports ${specifier}`);
});

test('the stage-1 page loads only theme.js and stage1-app.mjs, whose whole import graph is stage-1 modules',()=>{
  const html=read(path.join(web,'index.html'));
  const scripts=[...html.matchAll(/<script\b([^>]*)>/g)].map(match=>/\bsrc="([^"]*)"/.exec(match[1])?.[1]??null);
  assert.deepEqual(scripts,['./theme.js','./stage1-app.mjs'],'the classic theme script, then the one module script; nothing inline');
  assert.doesNotMatch(read(path.join(web,'theme.js')),/\b(?:import|export)\b/,'theme.js is a classic script that loads nothing');
  assert.doesNotMatch(html,/importmap|modulepreload/,'no other module named by the page');
  const graph=new Set(),queue=['stage1-app.mjs'];
  while(queue.length){const current=queue.shift();if(graph.has(current))continue;graph.add(current);queue.push(...localImports(current));}
  for(const name of graph){
    assert.ok(isStage1(name),'stage1-app.mjs reaches '+name);
    assert.ok(!FORBIDDEN(name)&&!['app.mjs','records.mjs','package.mjs'].includes(name),name);
  }
  // Templates are imported statically (connect-src 'none'), so the browser test can swap that one module.
  assert.ok(specifiers(read(path.join(web,'stage1-app.mjs'))).includes('./stage1-templates.mjs'));
  for(const name of ['stage1-config.mjs','stage1-templates.mjs','stage1-package.mjs'])assert.ok(graph.has(name),name);
  // The archived stage-2 page keeps loading the stage-2 generator (docs/STAGE1_DESIGN.md 3.1).
  assert.match(read(path.join(web,'stage2-builder.html')),/<script type="module" src="\.\/app\.mjs"><\/script>/);
});
