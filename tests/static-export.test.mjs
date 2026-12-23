import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {CONTENT_SECURITY_POLICY, SITE_HEADERS, siteHeadersFile} from '../scripts/site-headers.mjs';
import {tempDir} from './stage1-project.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
const files=async root=>(await readdir(root,{recursive:true,withFileTypes:true})).filter(item=>item.isFile()).map(item=>path.relative(root,path.join(item.parentPath,item.name))).sort();

test('the build publishes web/ byte for byte with _headers, and nothing of an earlier dist/',async t=>{
  const root=tempDir(t),web=path.join(root,'web'),dist=path.join(root,'dist');
  for(const name of ['scripts','web'])await cp(path.join(project,name),path.join(root,name),{recursive:true});
  await mkdir(dist);await writeFile(path.join(dist,'old.html'),'stale');
  const build=()=>spawnSync(process.execPath,[path.join(root,'scripts/export-static.mjs')],{encoding:'utf8'});
  assert.equal(build().status,0);
  const published=await files(web);
  assert.deepEqual(await files(dist),[...published,'_headers'].sort());
  for(const name of published)assert.deepEqual(await readFile(path.join(dist,name)),await readFile(path.join(web,name)),name);
  assert.equal(await readFile(path.join(dist,'_headers'),'utf8'),siteHeadersFile());
  await writeFile(path.join(web,'_headers'),'/*\n  X-Fixture: 1\n');
  assert.notEqual(build().status,0,'a _headers file in web/ stops the build');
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

test('the page stays inside that policy: no inline script, style or handler, no other origin, one data: icon that loads nothing',async()=>{
  const html=await readFile(path.join(project,'web/index.html'),'utf8'),css=await readFile(path.join(project,'web/style.css'),'utf8');
  for(const [,body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))assert.equal(body.trim(),'','no inline script');
  // Links are the only way out: each opens a new tab, so the page and what was typed stay.
  assert.doesNotMatch(html.replace(/<a class="text-link" href="https:\/\/[^"]+" target="_blank" rel="noopener">/g,''),/<style\b|\sstyle=|\son[a-z]+=|\b(?:src|href)="(?:https?:)?\/\//i);
  const [icon,...others]=[...html.matchAll(/data:[^"]*/g)].map(match=>match[0]);
  assert.deepEqual(others,[],'one data: URL');
  assert.doesNotMatch(decodeURIComponent(icon).replace("xmlns='http://www.w3.org/2000/svg'",''),/https?:|\/\/|href|url\(|@import/i,'the icon loads nothing');
  for(const [,url] of css.matchAll(/url\(\s*["']?([^"')]+)/g))assert.ok(url.startsWith('./'),'font-src \'self\': '+url);
  assert.doesNotMatch(css,/@import/i);
});
