// Helpers for the browser end-to-end tests: a throwaway static server for ../dist,
// a strict ZIP reader, page observers and failure evidence. Node built-ins only;
// the browser itself comes from the pinned `playwright` package of this folder.
import http from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdir, stat, writeFile} from 'node:fs/promises';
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

/** Serves dist/ the way a static host does (`/` → index.html, 404 otherwise) on a random
 * loopback port and records every request path, so a test can prove the page asked for no API. */
export async function startStaticServer(root = distRoot) {
  try { if (!(await stat(path.join(root, 'index.html'))).isFile()) throw new Error(); }
  catch { throw new Error(`${path.join(root, 'index.html')} is missing. Run \`npm run build\` at the repository root first (npm run test:e2e does both).`); }
  const requests = [];
  const server = http.createServer((request, response) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch { pathname = null; }
    const record = {method:request.method, path:pathname ?? request.url, status:0};
    requests.push(record);
    const send = (status, headers = {}) => { record.status = status; response.writeHead(status, {'cache-control':'no-store', ...headers}); };
    if (!pathname || !['GET', 'HEAD'].includes(request.method)) { send(pathname ? 405 : 400); response.end(); return; }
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
    origin:`http://127.0.0.1:${port}`, requests,
    close:() => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

/** Reads a ZIP through its central directory and checks every entry's CRC-32.
 * Stored (0) and deflate (8) entries are accepted; names must be relative, unique paths. */
export function readZip(input) {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 22 - 0xffff); offset--) if (bytes.readUInt32LE(offset) === 0x06054b50) { end = offset; break; }
  if (end < 0) throw new Error('ZIP end of central directory record not found');
  const count = bytes.readUInt16LE(end + 10), directorySize = bytes.readUInt32LE(end + 12), directoryOffset = bytes.readUInt32LE(end + 16);
  if (directoryOffset + directorySize > end) throw new Error('ZIP central directory is out of range');
  const files = new Map();
  for (let offset = directoryOffset, index = 0; index < count; index++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error(`ZIP central directory entry ${index} is malformed`);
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
  }
  return files;
}

/** Writes ZIP entries below root (entry names were checked by readZip). */
export async function extractTo(root, files) {
  for (const [name, data] of files) {
    const target = path.join(root, ...name.split('/'));
    await mkdir(path.dirname(target), {recursive:true});
    await writeFile(target, data);
  }
}

/** Collects what a page did: console errors, uncaught errors, failed or error responses,
 * every requested URL and API-looking requests. */
export function observe(page, origin) {
  const log = {console:[], errors:[], failed:[], requests:[]};
  page.on('console', message => log.console.push({type:message.type(), text:message.text(), location:message.location()?.url}));
  page.on('pageerror', error => log.errors.push(String(error?.stack || error)));
  page.on('request', request => log.requests.push({method:request.method(), url:request.url()}));
  page.on('requestfailed', request => log.failed.push({url:request.url(), failure:request.failure()?.errorText}));
  page.on('response', response => { if (response.status() >= 400) log.failed.push({url:response.url(), status:response.status()}); });
  const isFavicon = url => new URL(url).pathname === '/favicon.ico';
  return {
    log,
    consoleErrors:() => log.console.filter(item => item.type === 'error'),
    // Chromium asks for /favicon.ico on its own; dist/ has none, like the deployed site.
    failures:() => log.failed.filter(item => !(item.status === 404 && isFavicon(item.url))),
    apiRequests:() => log.requests.filter(item => /^https?:/.test(item.url) && new URL(item.url).pathname.startsWith('/api')),
    foreignRequests:() => log.requests.filter(item => /^https?:/.test(item.url) && new URL(item.url).origin !== origin),
  };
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
