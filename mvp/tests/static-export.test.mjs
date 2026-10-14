import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdtemp,mkdir,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {exportStatic} from '../scripts/export-static.mjs';

const publicDirectory=fileURLToPath(new URL('../public/',import.meta.url));
async function fixture(t,{production=false}={}) {
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-static-export-'));
  t.after(async()=>{
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-static-export-'));
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  if(production)await cp(publicDirectory,path.join(root,'public'),{recursive:true});
  else{await mkdir(path.join(root,'public'));await writeFile(path.join(root,'public','index.html'),'<!doctype html><script type="module" src="./app.mjs"></script>');await writeFile(path.join(root,'public','app.mjs'),'export const staticAsset = true;');}
  return root;
}
async function files(root,relative='') {
  const result=[];
  for(const item of await readdir(path.join(root,relative),{withFileTypes:true})){const next=path.join(relative,item.name);if(item.isDirectory())result.push(...await files(root,next));else result.push(next.split(path.sep).join('/'));}
  return result.sort();
}

test('static export copies only public assets including modules, and cleans only its fixed destination',async t=>{
  const root=await fixture(t);await mkdir(path.join(root,'public','assets'));await writeFile(path.join(root,'public','assets','icon.svg'),'<svg/>');
  for(const relative of ['.env','README.md','project.json','server.mjs','artifacts/secret.txt','.workflow/runtime/mcp-oauth.json']){await mkdir(path.dirname(path.join(root,relative)),{recursive:true});await writeFile(path.join(root,relative),'private fixture');}
  await mkdir(path.join(root,'dist-static','obsolete'),{recursive:true});await writeFile(path.join(root,'dist-static','obsolete','old.js'),'stale');await writeFile(path.join(root,'dist-static','.env'),'stale fixture secret');
  const built=await exportStatic({projectRoot:root});
  assert.deepEqual(built.files,['.nojekyll','app.mjs','assets/icon.svg','index.html']);
  assert.deepEqual(await files(built.outputDir),built.files);
  assert.equal(await readFile(path.join(built.outputDir,'app.mjs'),'utf8'),'export const staticAsset = true;');
  assert.equal(await readFile(path.join(root,'.workflow/runtime/mcp-oauth.json'),'utf8'),'private fixture');
  assert.equal(await readFile(path.join(root,'.env'),'utf8'),'private fixture');
  await writeFile(path.join(root,'public','app.mjs'),'export const staticAsset = 2;');
  await exportStatic({projectRoot:root});
  assert.equal(await readFile(path.join(built.outputDir,'app.mjs'),'utf8'),'export const staticAsset = 2;');
  assert.equal((await readdir(root)).includes('.dist-static-export.lock'),false);
});

test('sensitive paths accidentally placed in public fail before replacing an existing export',async t=>{
  for(const relative of ['.env.local','credentials.json','private.key','.workflow/runtime/token.json','artifacts/old.zip','server/entry.mjs','_worker.js']) {
    const root=await fixture(t);await mkdir(path.join(root,'dist-static'));await writeFile(path.join(root,'dist-static','keep.txt'),'previous export');
    await mkdir(path.dirname(path.join(root,'public',relative)),{recursive:true});await writeFile(path.join(root,'public',relative),'fixture secret');
    await assert.rejects(exportStatic({projectRoot:root}),/Non-public or sensitive/);
    assert.deepEqual(await readdir(path.join(root,'dist-static')),['keep.txt']);
    assert.equal(await readFile(path.join(root,'dist-static','keep.txt'),'utf8'),'previous export');
  }
});

test('source and destination junctions or symbolic links cannot escape the export boundary',async t=>{
  for(const location of ['public/linked','dist-static','dist-static/linked']) {
    const root=await fixture(t),outside=path.join(root,'unrelated');await mkdir(outside);await writeFile(path.join(outside,'sentinel.txt'),'must remain');
    await mkdir(path.dirname(path.join(root,location)),{recursive:true});
    await symlink(outside,path.join(root,location),process.platform==='win32'?'junction':'dir');
    await assert.rejects(exportStatic({projectRoot:root}),/symbolic links|regular files/);
    assert.equal(await readFile(path.join(outside,'sentinel.txt'),'utf8'),'must remain');
    assert.deepEqual(await readdir(outside),['sentinel.txt']);
  }
});

test('an export lock prevents a second writer and is not removed by that writer',async t=>{
  const root=await fixture(t);await writeFile(path.join(root,'.dist-static-export.lock'),'existing owner');
  await assert.rejects(exportStatic({projectRoot:root}),/Another static export/);
  assert.equal(await readFile(path.join(root,'.dist-static-export.lock'),'utf8'),'existing owner');
});

test('production assets resolve from a GitHub Pages-style project subpath without rewriting source',async t=>{
  const root=await fixture(t,{production:true}),built=await exportStatic({projectRoot:root});
  assert.deepEqual(built.files,[...await files(path.join(root,'public')),'.nojekyll'].sort());
  const server=createServer(async(request,response)=>{
    const url=new URL(request.url,'http://localhost'),prefix='/workflow-studio/';
    if(!url.pathname.startsWith(prefix)){response.writeHead(404);response.end();return;}
    const relative=url.pathname.slice(prefix.length)||'index.html';
    if(!built.files.includes(relative)){response.writeHead(404);response.end();return;}
    const type=relative.endsWith('.mjs')?'text/javascript':relative.endsWith('.css')?'text/css':'text/html';
    response.writeHead(200,{'Content-Type':type});response.end(await readFile(path.join(built.outputDir,relative)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/workflow-studio/';
  const html=await(await fetch(base)).text();
  const assets=[...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map(match=>match[1]);
  assert.ok(assets.includes('./app.mjs'));
  for(const asset of assets){assert.ok(asset.startsWith('./'),'browser assets must use relative URLs');const response=await fetch(new URL(asset,base));assert.equal(response.status,200,asset);}
  assert.equal(await readFile(path.join(built.outputDir,'index.html'),'utf8'),await readFile(path.join(root,'public','index.html'),'utf8'));
  assert.equal((await fetch(new URL('/api/auth/session',base))).status,404,'the fixture hosts files only');
});

test('the exported package generator needs no server or login and preserves written documents without a project starter',async t=>{
  const root=await fixture(t,{production:true}),built=await exportStatic({projectRoot:root});
  const {createDefaults,buildPackageFiles,createZip}=await import(pathToFileURL(path.join(built.outputDir,'package.mjs')).href);
  const config=createDefaults();assert.notEqual(config.reporting?.enabled,true);assert.equal(config.reporting?.siteUrl,undefined);
  const workflow=config.workflows[0];
  config.project.context='사용자가 웹에서 작성한 프로젝트 규칙';workflow.commonInstructions='사용자가 작성한 공통 규칙';workflow.agents[0].instructions='A가 직접 작성한 개별 지침';workflow.agents[1].instructions='B가 직접 작성한 개별 지침';
  const generated=buildPackageFiles(config),saved=JSON.parse(generated.find(file=>file.path==='.workflow/project.json').content);
  assert.notEqual(saved.reporting?.enabled,true);assert.equal(saved.reporting?.siteUrl,undefined);
  assert.equal(saved.project.context,config.project.context);assert.deepEqual(saved.workflows[0].agents,workflow.agents);
  assert.ok(generated.find(file=>file.path==='.workflow/PROJECT_CONTEXT.md').content.includes(config.project.context));
  assert.ok(generated.find(file=>file.path.endsWith('/COMMON.md')).content.includes(workflow.commonInstructions));
  assert.ok(generated.find(file=>file.path.endsWith('/A.md')).content.includes(workflow.agents[0].instructions));
  assert.ok(generated.find(file=>file.path.endsWith('/B.md')).content.includes(workflow.agents[1].instructions));
  for(const file of generated)assert.ok(file.path==='README-workflow.md'||file.path==='workflow.mjs'||file.path.startsWith('.workflow/'),'unexpected project starter: '+file.path);
  for(const unwanted of ['package.json','AGENTS.md','CLAUDE.md','src/index.js','index.html'])assert.equal(generated.some(file=>file.path===unwanted),false);
  assert.equal(generated.some(file=>file.path.startsWith('.workflow/runtime/')||file.path.startsWith('.workflow/reporting/')),false);
  const zip=createZip(generated);assert.ok(zip instanceof Uint8Array);assert.ok(zip.byteLength>1000);assert.equal(new DataView(zip.buffer,zip.byteOffset,zip.byteLength).getUint32(0,true),0x04034b50);
  const moduleDirectory=path.join(root,'generated-module-syntax');await mkdir(moduleDirectory);
  for(const file of generated.filter(file=>file.path.endsWith('.mjs'))){const target=path.join(moduleDirectory,file.path);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,file.content);const checked=spawnSync(process.execPath,['--check',target],{encoding:'utf8',windowsHide:true});assert.equal(checked.status,0,file.path+': '+checked.stderr);}
});
