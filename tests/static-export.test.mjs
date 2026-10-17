import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdtemp,mkdir,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {exportStatic} from '../scripts/export-static.mjs';
import {CONTENT_SECURITY_POLICY, SITE_HEADERS, siteHeadersFile} from '../scripts/site-headers.mjs';

const publicDirectory=fileURLToPath(new URL('../web/',import.meta.url));
async function fixture(t,{production=false}={}) {
  const root=await mkdtemp(path.join(os.tmpdir(),'workflow-static-export-'));
  t.after(async()=>{
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-static-export-'));
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  if(production)await cp(publicDirectory,path.join(root,'web'),{recursive:true});
  else{await mkdir(path.join(root,'web'));await writeFile(path.join(root,'web','index.html'),'<!doctype html><script type="module" src="./app.mjs"></script>');await writeFile(path.join(root,'web','app.mjs'),'export const staticAsset = true;');}
  return root;
}
async function files(root,relative='') {
  const result=[];
  for(const item of await readdir(path.join(root,relative),{withFileTypes:true})){const next=path.join(relative,item.name);if(item.isDirectory())result.push(...await files(root,next));else result.push(next.split(path.sep).join('/'));}
  return result.sort();
}

test('static export copies only public assets including modules, and cleans only its fixed destination',async t=>{
  const root=await fixture(t);await mkdir(path.join(root,'web','assets'));await writeFile(path.join(root,'web','assets','icon.svg'),'<svg/>');
  for(const relative of ['.env','README.md','project.json','server.mjs','artifacts/secret.txt','.workflow/runtime/mcp-oauth.json']){await mkdir(path.dirname(path.join(root,relative)),{recursive:true});await writeFile(path.join(root,relative),'private fixture');}
  await mkdir(path.join(root,'dist','obsolete'),{recursive:true});await writeFile(path.join(root,'dist','obsolete','old.js'),'stale');await writeFile(path.join(root,'dist','.env'),'stale fixture secret');
  const built=await exportStatic({projectRoot:root});
  assert.deepEqual(built.files,['.nojekyll','_headers','app.mjs','assets/icon.svg','index.html']);
  assert.deepEqual(await files(built.outputDir),built.files);
  assert.equal(await readFile(path.join(built.outputDir,'_headers'),'utf8'),siteHeadersFile());
  assert.equal(await readFile(path.join(built.outputDir,'app.mjs'),'utf8'),'export const staticAsset = true;');
  assert.equal(await readFile(path.join(root,'.workflow/runtime/mcp-oauth.json'),'utf8'),'private fixture');
  assert.equal(await readFile(path.join(root,'.env'),'utf8'),'private fixture');
  await writeFile(path.join(root,'web','app.mjs'),'export const staticAsset = 2;');
  await exportStatic({projectRoot:root});
  assert.equal(await readFile(path.join(built.outputDir,'app.mjs'),'utf8'),'export const staticAsset = 2;');
  assert.equal((await readdir(root)).includes('.dist-export.lock'),false);
});

test('the archived stage-2 page stays in web/ for the records server and never reaches dist/',async t=>{
  // The real web/: the archived page is the old generator, byte for byte, and still loads app.mjs.
  const archived=await readFile(path.join(publicDirectory,'stage2-builder.html'),'utf8');
  assert.match(archived,/<script type="module" src="\.\/app\.mjs"><\/script>/);
  const production=await fixture(t,{production:true}),exported=await exportStatic({projectRoot:production});
  assert.ok((await readdir(path.join(production,'web'))).includes('stage2-builder.html'),'web/ keeps the archived page');
  assert.equal(exported.files.includes('stage2-builder.html'),false,'dist/ does not list it');
  assert.equal((await readdir(exported.outputDir)).includes('stage2-builder.html'),false,'dist/ does not contain it');
  assert.ok(exported.files.includes('index.html')&&exported.files.includes('stage1-app.mjs')&&exported.files.includes('app.mjs'));
  // Only that one file at the top of web/: a stale copy in an earlier dist/ is removed, a nested file of the same name is published.
  const root=await fixture(t);
  await writeFile(path.join(root,'web','stage2-builder.html'),'<!doctype html><title>archived</title>');
  await mkdir(path.join(root,'web','docs'));await writeFile(path.join(root,'web','docs','stage2-builder.html'),'nested');
  await mkdir(path.join(root,'dist'));await writeFile(path.join(root,'dist','stage2-builder.html'),'stale export');
  const built=await exportStatic({projectRoot:root});
  assert.deepEqual(built.files,['.nojekyll','_headers','app.mjs','docs/stage2-builder.html','index.html']);
  assert.deepEqual(await files(built.outputDir),built.files);
  assert.equal(await readFile(path.join(root,'web','stage2-builder.html'),'utf8'),'<!doctype html><title>archived</title>');
});

test('sensitive paths accidentally placed in public fail before replacing an existing export',async t=>{
  for(const relative of ['.env.local','credentials.json','private.key','.workflow/runtime/token.json','artifacts/old.zip','server/entry.mjs','_worker.js']) {
    const root=await fixture(t);await mkdir(path.join(root,'dist'));await writeFile(path.join(root,'dist','keep.txt'),'previous export');
    await mkdir(path.dirname(path.join(root,'web',relative)),{recursive:true});await writeFile(path.join(root,'web',relative),'fixture secret');
    await assert.rejects(exportStatic({projectRoot:root}),/Non-public or sensitive/);
    assert.deepEqual(await readdir(path.join(root,'dist')),['keep.txt']);
    assert.equal(await readFile(path.join(root,'dist','keep.txt'),'utf8'),'previous export');
  }
});

test('static-host rule files in web/ are refused: the export writes _headers itself and the stage-2 server serves web/ as is',async t=>{
  for(const relative of ['_headers','_redirects','_routes.json','assets/_headers']) {
    const root=await fixture(t);await mkdir(path.join(root,'dist'));await writeFile(path.join(root,'dist','keep.txt'),'previous export');
    await mkdir(path.dirname(path.join(root,'web',relative)),{recursive:true});await writeFile(path.join(root,'web',relative),'/*\n  X-Fixture: 1\n');
    await assert.rejects(exportStatic({projectRoot:root}),/Static-host rule files are generated by the export/);
    assert.deepEqual(await readdir(path.join(root,'dist')),['keep.txt']);
  }
});

test('source and destination junctions or symbolic links cannot escape the export boundary',async t=>{
  for(const location of ['web/linked','dist','dist/linked']) {
    const root=await fixture(t),outside=path.join(root,'unrelated');await mkdir(outside);await writeFile(path.join(outside,'sentinel.txt'),'must remain');
    await mkdir(path.dirname(path.join(root,location)),{recursive:true});
    await symlink(outside,path.join(root,location),process.platform==='win32'?'junction':'dir');
    await assert.rejects(exportStatic({projectRoot:root}),/symbolic links|regular files/);
    assert.equal(await readFile(path.join(outside,'sentinel.txt'),'utf8'),'must remain');
    assert.deepEqual(await readdir(outside),['sentinel.txt']);
  }
});

test('an export lock prevents a second writer and is not removed by that writer',async t=>{
  const root=await fixture(t);await writeFile(path.join(root,'.dist-export.lock'),'existing owner');
  await assert.rejects(exportStatic({projectRoot:root}),/Another static export/);
  assert.equal(await readFile(path.join(root,'.dist-export.lock'),'utf8'),'existing owner');
});

test('production assets resolve from a GitHub Pages-style project subpath without rewriting source',async t=>{
  const root=await fixture(t,{production:true}),built=await exportStatic({projectRoot:root});
  assert.deepEqual(built.files,[...(await files(path.join(root,'web'))).filter(file=>file!=='stage2-builder.html'),'.nojekyll','_headers'].sort());
  const server=createServer(async(request,response)=>{
    const url=new URL(request.url,'http://localhost'),prefix='/workflow-studio/';
    if(!url.pathname.startsWith(prefix)){response.writeHead(404);response.end();return;}
    const relative=url.pathname.slice(prefix.length)||'index.html';
    if(!built.files.includes(relative)){response.writeHead(404);response.end();return;}
    const type=relative.endsWith('.mjs')||relative.endsWith('.js')?'text/javascript':relative.endsWith('.css')?'text/css':'text/html';
    response.writeHead(200,{'Content-Type':type});response.end(await readFile(path.join(built.outputDir,relative)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/workflow-studio/';
  const html=await(await fetch(base)).text();
  // The empty data: icon is not a request; every file the page loads is relative.
  const assets=[...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map(match=>match[1]).filter(url=>url!=='data:,');
  assert.deepEqual(assets,['./theme.js','./style.css','./stage1-app.mjs'],'the stage-1 page loads its theme script, stylesheet and own controller only');
  for(const asset of assets){assert.ok(asset.startsWith('./'),'browser assets must use relative URLs');const response=await fetch(new URL(asset,base));assert.equal(response.status,200,asset);}
  assert.equal(await readFile(path.join(built.outputDir,'index.html'),'utf8'),await readFile(path.join(root,'web','index.html'),'utf8'));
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

// dist/_headers is read by Cloudflare Workers Static Assets as header rules
// (developers.cloudflare.com/workers/static-assets/headers/: up to 100 rules, 2,000 characters a line).
test('the generated _headers sends the site security headers to every path within the host limits',()=>{
  const text=siteHeadersFile(),lines=text.split('\n');
  for(const line of lines)assert.ok(line.length<=2000,'line within 2,000 characters');
  const rules=lines.filter(line=>line&&!line.startsWith('#')&&!/^\s/.test(line));
  assert.deepEqual(rules,['/*']);
  const headers=lines.filter(line=>/^\s+\S/.test(line)).map(line=>{const at=line.indexOf(':');return [line.slice(0,at).trim(),line.slice(at+1).trim()];});
  assert.deepEqual(headers,SITE_HEADERS);
  assert.deepEqual(Object.fromEntries(headers),{
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options':'nosniff',
    'X-Frame-Options':'DENY',
    'Referrer-Policy':'no-referrer',
    'Permissions-Policy':'accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=()',
    'Cross-Origin-Opener-Policy':'same-origin',
    'Cross-Origin-Resource-Policy':'same-origin',
  });
  // No HSTS from this file: the .dev TLD is HSTS-preloaded, and a custom domain sets its own (docs/DEPLOYMENT.md).
  assert.equal(headers.some(([name])=>/strict-transport-security/i.test(name)),false);
  for(const loose of ["'unsafe-inline'","'unsafe-eval'",'*','http:','https:','blob:'])assert.ok(!CONTENT_SECURITY_POLICY.split(/[;\s]+/).includes(loose),'CSP does not allow '+loose);
});

test('the generator page stays inside that policy: same-origin files only, no inline script, style or handler',async()=>{
  // The archived stage-2 page is not deployed, but the records server serves it from web/ (checked the same way).
  for(const page of ['index.html','stage2-builder.html']){
    const html=await readFile(path.join(publicDirectory,page),'utf8');
    const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    assert.ok(scripts.length>0);
    for(const [,attributes,body] of scripts){assert.match(attributes,/\bsrc="\.\/[^"]+"/,'script-src \'self\': every script is a same-origin file');assert.equal(body.trim(),'','no inline script');}
    assert.doesNotMatch(html,/<style\b/i,'style-src \'self\': no <style> element');
    assert.doesNotMatch(html,/\sstyle=/i,'no style attribute');
    assert.doesNotMatch(html,/\son[a-z]+=/i,'no inline event handler');
    assert.doesNotMatch(html,/\b(?:src|href)="(?:https?:)?\/\//i,'no other-origin URL');
    // img-src data: exists only for the empty icon that stops the browser's own /favicon.ico request.
    assert.match(html,/<link rel="icon" href="data:,">/);
  }
  for(const name of await readdir(publicDirectory))if(name.endsWith('.css')){
    const css=await readFile(path.join(publicDirectory,name),'utf8');
    for(const [,url] of css.matchAll(/url\(\s*["']?([^"')]+)/g))assert.ok(url.startsWith('./'),name+': font-src \'self\': '+url);
    assert.doesNotMatch(css,/@import/i,name+': no @import');
  }
});
