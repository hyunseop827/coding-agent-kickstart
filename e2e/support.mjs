// Helpers for the browser end-to-end tests: a throwaway static server for ../dist that sends
// the same response headers as the host (dist/_headers), a strict ZIP reader, page observers
// (including Content-Security-Policy violations), an axe-core check and failure evidence.
// Node built-ins only; the browser comes from the pinned `playwright` package of this folder
// and the accessibility rules from its pinned `axe-core` package.
import http from 'node:http';
import {createReadStream} from 'node:fs';
import {chmod, mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {crc32, inflateRawSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
export const distRoot = path.join(repositoryRoot, 'dist');
export const resultsRoot = fileURLToPath(new URL('./test-results/', import.meta.url));

const contentTypes = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.md':'text/markdown; charset=utf-8', '.txt':'text/plain; charset=utf-8', '.svg':'image/svg+xml',
  '.png':'image/png', '.ico':'image/x-icon', '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf',
};

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parses a Cloudflare `_headers` file (developers.cloudflare.com/workers/static-assets/headers/)
 * for the part of the format this site uses: `#` comments, a path pattern with at most one `*`
 * splat, then indented `Name: value` lines. Absolute URLs, `:placeholders` and `! Name` detach
 * lines are refused, so the test server never quietly differs from the host. */
export function parseHeaderRules(text) {
  const rules = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const where = `_headers line ${index + 1}`;
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trim();
      if (!pattern.startsWith('/') || /:[A-Za-z]/.test(pattern) || pattern.split('*').length > 2) throw new Error(`${where}: the E2E server supports only path patterns with at most one * splat, not ${JSON.stringify(pattern)}`);
      rules.push({pattern, match:new RegExp('^' + pattern.split('*').map(escapeRegExp).join('.*') + '$'), headers:[]});
      continue;
    }
    const header = /^\s+([A-Za-z0-9-]+):[ \t]*(\S.*)$/.exec(line);
    if (!header || !rules.length) throw new Error(`${where}: expected an indented "Name: value" line under a path, not ${JSON.stringify(line)}`);
    rules.at(-1).headers.push([header[1], header[2].trim()]);
  }
  return rules;
}

/** The headers the host adds for a path: every matching rule applies and a name given more than
 * once is joined with ", " (the documented behaviour). Names are lower-case, like Node's. */
export function headersFor(rules, pathname) {
  const result = {};
  for (const rule of rules) if (rule.match.test(pathname)) for (const [name, value] of rule.headers) {
    const key = name.toLowerCase();
    result[key] = Object.hasOwn(result, key) ? result[key] + ', ' + value : value;
  }
  return result;
}

/** Serves dist/ the way the static host does (`/` → index.html, 404 otherwise) on a random
 * loopback port and records every request path, so a test can prove the page asked for no API.
 * Like Cloudflare Workers Static Assets, it adds the dist/_headers rules to every response
 * (404s included, as wrangler's local server does) and never serves _headers or _redirects. */
export async function startStaticServer(root = distRoot) {
  try { if (!(await stat(path.join(root, 'index.html'))).isFile()) throw new Error(); }
  catch { throw new Error(`${path.join(root, 'index.html')} is missing. Run \`npm run build\` at the repository root first (npm run test:e2e does both).`); }
  let rules;
  try { rules = parseHeaderRules(await readFile(path.join(root, '_headers'), 'utf8')); }
  catch (error) { throw error.code === 'ENOENT' ? new Error(`${path.join(root, '_headers')} is missing. Run \`npm run build\` at the repository root first (npm run test:e2e does both).`) : error; }
  const requests = [];
  const server = http.createServer((request, response) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch { pathname = null; }
    const record = {method:request.method, path:pathname ?? request.url, status:0};
    requests.push(record);
    const send = (status, headers = {}) => { record.status = status; response.writeHead(status, {'cache-control':'no-store', ...(pathname ? headersFor(rules, pathname) : {}), ...headers}); };
    if (!pathname || !['GET', 'HEAD'].includes(request.method)) { send(pathname ? 405 : 400); response.end(); return; }
    // The host reads these as rules and does not publish them.
    if (['/_headers', '/_redirects'].includes(pathname)) { send(404, {'content-type':'text/plain; charset=utf-8'}); response.end('Not found'); return; }
    const target = path.resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
    if (target !== root && !target.startsWith(root + path.sep)) { send(404); response.end(); return; }
    stat(target).then(info => {
      if (!info.isFile()) throw new Error('not a file');
      send(200, {'content-type':contentTypes[path.extname(target).toLowerCase()] ?? 'application/octet-stream', 'content-length':info.size});
      if (request.method === 'HEAD') response.end(); else createReadStream(target).pipe(response);
    }, () => { send(404, {'content-type':'text/plain; charset=utf-8'}); response.end('Not found'); });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const {port} = server.address();
  return {
    origin:`http://127.0.0.1:${port}`, requests, rules,
    close:() => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

/** Reads a ZIP through its central directory and checks every entry's CRC-32.
 * Stored (0) and deflate (8) entries are accepted; names must be relative, unique paths.
 * Returns a Map of name → contents; its `attributes` Map gives each entry's central-directory
 * `versionMadeBy` and `externalAttributes` (Unix permissions sit in the upper 16 bits when the
 * high byte of versionMadeBy is 3). */
export function readZip(input) {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 22 - 0xffff); offset--) if (bytes.readUInt32LE(offset) === 0x06054b50) { end = offset; break; }
  if (end < 0) throw new Error('ZIP end of central directory record not found');
  const count = bytes.readUInt16LE(end + 10), directorySize = bytes.readUInt32LE(end + 12), directoryOffset = bytes.readUInt32LE(end + 16);
  if (directoryOffset + directorySize > end) throw new Error('ZIP central directory is out of range');
  const files = new Map(), attributes = new Map();
  files.attributes = attributes;
  for (let offset = directoryOffset, index = 0; index < count; index++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error(`ZIP central directory entry ${index} is malformed`);
    const versionMadeBy = bytes.readUInt16LE(offset + 4), externalAttributes = bytes.readUInt32LE(offset + 38);
    const flags = bytes.readUInt16LE(offset + 8), method = bytes.readUInt16LE(offset + 10), crc = bytes.readUInt32LE(offset + 16);
    const compressedSize = bytes.readUInt32LE(offset + 20), size = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28), extraLength = bytes.readUInt16LE(offset + 30), commentLength = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString((flags & 0x800) ? 'utf8' : 'latin1');
    offset += 46 + nameLength + extraLength + commentLength;
    if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').some(part => part === '..' || part === '') || files.has(name)) throw new Error(`Unsafe or duplicate ZIP entry name: ${JSON.stringify(name)}`);
    if (bytes.readUInt32LE(local) !== 0x04034b50) throw new Error(`ZIP local header for ${name} is malformed`);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const raw = bytes.subarray(start, start + compressedSize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : null;
    if (!data) throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    if (data.length !== size || crc32(data) !== crc) throw new Error(`ZIP entry ${name} failed its size or CRC-32 check`);
    files.set(name, data);
    attributes.set(name, {versionMadeBy, externalAttributes});
  }
  return files;
}

/** The Unix permission bits an unzip tool restores for an entry, or null (no Unix attributes). */
export function unixMode({versionMadeBy, externalAttributes}) {
  const mode = externalAttributes >>> 16;
  return versionMadeBy >> 8 === 3 && mode ? mode & 0o7777 : null;
}

/** Writes ZIP entries below root (entry names were checked by readZip) and, like unzip, applies
 * the Unix permissions recorded for an entry. */
export async function extractTo(root, files) {
  for (const [name, data] of files) {
    const target = path.join(root, ...name.split('/'));
    await mkdir(path.dirname(target), {recursive:true});
    await writeFile(target, data);
    const mode = files.attributes?.has(name) ? unixMode(files.attributes.get(name)) : null;
    if (mode !== null) await chmod(target, mode);
  }
}

/** Collects what a page did: console errors, uncaught errors, failed or error responses,
 * every requested URL, API-looking requests and Content-Security-Policy violations. Chromium
 * also logs a violation as a console error; the `securitypolicyviolation` event is kept as
 * well so the evidence names the directive and the blocked resource. Call before page.goto. */
export async function observe(page, origin) {
  const log = {console:[], errors:[], failed:[], requests:[], csp:[]};
  page.on('console', message => log.console.push({type:message.type(), text:message.text(), location:message.location()?.url}));
  page.on('pageerror', error => log.errors.push(String(error?.stack || error)));
  page.on('request', request => log.requests.push({method:request.method(), url:request.url()}));
  page.on('requestfailed', request => log.failed.push({url:request.url(), failure:request.failure()?.errorText}));
  page.on('response', response => { if (response.status() >= 400) log.failed.push({url:response.url(), status:response.status()}); });
  // A binding and an init script are added through the DevTools protocol, outside the page's CSP.
  await page.exposeFunction('__e2eReportCspViolation', violation => log.csp.push(violation));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => window.__e2eReportCspViolation({
    directive:event.effectiveDirective, blocked:event.blockedURI, source:event.sourceFile, line:event.lineNumber, sample:event.sample, disposition:event.disposition,
  })));
  return {
    log,
    consoleErrors:() => log.console.filter(item => item.type === 'error'),
    cspViolations:() => log.csp,
    // Chromium reports a header it could not apply (an unknown Permissions-Policy feature, a
    // malformed policy) as a console warning, not an error.
    headerWarnings:() => log.console.filter(item => /Permissions-Policy|Content[- ]Security[- ]Policy|Cross-Origin-(?:Opener|Resource)-Policy|Referrer[- ]Policy|X-Frame-Options/i.test(item.text)),
    // No exception for /favicon.ico: index.html names an inline SVG icon, so the browser does not ask for one.
    failures:() => log.failed,
    apiRequests:() => log.requests.filter(item => /^https?:/.test(item.url) && new URL(item.url).pathname.startsWith('/api')),
    foreignRequests:() => log.requests.filter(item => /^https?:/.test(item.url) && new URL(item.url).origin !== origin),
  };
}

let axeSource;
/** Runs axe-core on the whole current page and returns its violations and the checks it could
 * not decide ("incomplete", to be reviewed by hand), each with the CSS selectors of the nodes.
 * An undecided node also carries why axe could not decide (`reason`, its message key such as
 * "nonBmp"), where it is (`place`: topbar, dialog, file-tree or page), whether it is inside an
 * aria-hidden element (`hidden`), and whether it is where the pinned 설정 진행 window (with the wallpaper strip above
 * it) lies over other content of the right column that scrolled under it (`pinned`).
 * The script goes in through the DevTools protocol, so the page's CSP does not block it. */
export async function runAxe(page) {
  axeSource ??= await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {resultTypes:['violations', 'incomplete']});
    const brief = rules => rules.map(rule => ({id:rule.id, impact:rule.impact, help:rule.help, nodes:rule.nodes.map(node => node.target.join(' '))}));
    const panel = document.querySelector('#progress-panel'), cover = panel?.querySelector('.progress-cover');
    const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    let pinnedBox = null;
    if (panel && getComputedStyle(panel).position === 'sticky') {
      const box = panel.getBoundingClientRect(), strip = cover?.getClientRects().length ? cover.getBoundingClientRect() : box; // the strip only while drawn
      pinnedBox = {left:Math.min(box.left, strip.left), right:Math.max(box.right, strip.right), top:Math.min(box.top, strip.top), bottom:box.bottom};
      if (![...document.querySelectorAll('.export-column > :not(#progress-panel)')].some(item => overlaps(item.getBoundingClientRect(), pinnedBox))) pinnedBox = null;
    }
    const why = node => {
      const element = node.target.length === 1 ? document.querySelector(node.target[0]) : null;
      const place = element?.closest('.topbar') ? 'topbar' : element?.closest('dialog') ? 'dialog' : element?.closest('#file-tree') ? 'file-tree' : 'page';
      return {target:node.target.join(' '), reason:[...node.any, ...node.all, ...node.none].find(check => check.data?.messageKey)?.data.messageKey ?? null,
        place, hidden:Boolean(element?.closest('[aria-hidden="true"]')), pinned:Boolean(element?.closest('.export-column') && pinnedBox && overlaps(element.getBoundingClientRect(), pinnedBox))};
    };
    return {version:window.axe.version, violations:brief(result.violations), incomplete:result.incomplete.map(rule => ({...brief([rule])[0], why:rule.nodes.map(why)}))};
  });
}

/** Saves a screenshot and the page log for a failed test under e2e/test-results/. */
export async function saveFailureEvidence(name, page, observer, error) {
  const base = path.join(resultsRoot, name.replace(/[^A-Za-z0-9가-힣._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'failure');
  await mkdir(resultsRoot, {recursive:true});
  const saved = [];
  try { await page.screenshot({path:base + '.png', fullPage:true, timeout:10000}); saved.push(base + '.png'); } catch (screenshotError) { saved.push('screenshot failed: ' + screenshotError.message); }
  const report = {test:name, url:(() => { try { return page.url(); } catch { return null; } })(), error:String(error?.stack || error), ...(observer?.log ?? {})};
  await writeFile(base + '.json', JSON.stringify(report, null, 2) + '\n');
  saved.push(base + '.json');
  return saved;
}
