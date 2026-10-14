import {createServer} from 'node:http';
import {mkdir, readFile, readdir, realpath, stat} from 'node:fs/promises';
import {Readable} from 'node:stream';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createSqliteD1} from '../lib/sqlite-d1.mjs';
import {handlePortableRequest, validatePortableSecret} from '../lib/portable-web.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png'};

export async function startPortableServer({port = 4173, host = '127.0.0.1', origin, dbPath = path.join(projectRoot, '.portable/workflow.sqlite'), adminSecret = process.env.WORKFLOW_ADMIN_SECRET, assetsDir = path.join(projectRoot, 'public')} = {}) {
  validatePortableSecret(adminSecret);
  if (origin && (new URL(origin).origin !== origin || (new URL(origin).protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)))) throw new Error('WORKFLOW_ORIGIN must be an HTTPS origin, or an HTTP localhost origin.');
  if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !origin?.startsWith('https://')) throw new Error('Public listeners require WORKFLOW_ORIGIN=https://your-domain and an HTTPS reverse proxy.');
  if (dbPath !== ':memory:') await mkdir(path.dirname(path.resolve(dbPath)), {recursive: true, mode: 0o700});
  const db = createSqliteD1(dbPath);
  try {
    db.exec('CREATE TABLE IF NOT EXISTS portable_schema_migrations (name TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)');
    const directory = new URL('../portable-migrations/', import.meta.url);
    for (const name of (await readdir(directory)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort()) {
      if (await db.prepare('SELECT name FROM portable_schema_migrations WHERE name = ?').bind(name).first()) continue;
      const source = await readFile(new URL(name, directory), 'utf8');
      db.exec('BEGIN IMMEDIATE');
      try {db.exec(source); await db.prepare('INSERT INTO portable_schema_migrations(name, applied_at) VALUES (?, ?)').bind(name, new Date().toISOString()).run(); db.exec('COMMIT');}
      catch (error) {db.exec('ROLLBACK'); throw error;}
    }
  } catch (error) {db.close(); throw error;}
  const assets = await realpath(assetsDir);
  const server = createServer(async (incoming, outgoing) => {
    try {
      const base = origin || 'http://' + (host === '::1' ? '[::1]' : host) + ':' + server.address().port;
      if (!incoming.url.startsWith('/') || incoming.url.startsWith('//')) throw new Error('Invalid request target');
      const url = new URL(incoming.url, base);
      if (url.origin !== base) throw new Error('Invalid request origin');
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      const body = ['GET', 'HEAD'].includes(incoming.method) ? undefined : Readable.toWeb(incoming);
      const request = new Request(url, {method: incoming.method, headers, ...(body ? {body, duplex: 'half'} : {})});
      let response;
      if (url.pathname.startsWith('/api/') || url.pathname === '/mcp') response = await handlePortableRequest(request, {DB: db, WORKFLOW_ADMIN_SECRET: adminSecret});
      else if (!['GET', 'HEAD'].includes(incoming.method)) response = new Response('Method not allowed', {status: 405});
      else {
        let target;
        try {
          const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
          if (relative.split(/[\\/]/).some(part => part === '..' || part.startsWith('.'))) throw new Error();
          target = await realpath(path.resolve(assets, relative));
          const containment = path.relative(assets, target);
          if (!containment || containment.startsWith('..') || path.isAbsolute(containment) || !(await stat(target)).isFile()) throw new Error();
        } catch {target = null;}
        response = target ? new Response(incoming.method === 'HEAD' ? null : await readFile(target), {headers: {'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin'}}) : new Response('Not found', {status: 404});
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!outgoing.headersSent) outgoing.writeHead(500, {'Content-Type': 'text/plain', 'Cache-Control': 'no-store'});
      outgoing.end('The workflow server could not process this request.');
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => {server.once('error', reject); server.listen(port, host, resolve);});
  let closed = false;
  return {server, db, origin: origin || 'http://' + (host === '::1' ? '[::1]' : host) + ':' + server.address().port,
    async close() {if (closed) return; closed = true; await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); db.close();},
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const instance = await startPortableServer({port: Number(process.env.PORT || 4173), host: process.env.HOST || '127.0.0.1', origin: process.env.WORKFLOW_ORIGIN, dbPath: process.env.WORKFLOW_DB_PATH || path.join(projectRoot, '.portable/workflow.sqlite')});
  console.log('Workflow Studio portable server: ' + instance.origin);
  const stop = () => instance.close().then(() => process.exit(0));
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}
