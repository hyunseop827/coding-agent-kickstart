import {createWorkflowStore, errorResponse, handleWorkflowApi, handleWorkflowMcp, readJsonBody, WorkflowError} from './workflow-store.mjs';

const OWNER = 'portable-owner';
const COOKIE = 'workflow_session';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN = /^wf_[a-f0-9]{64}$/;
const SESSION_SECONDS = 8 * 60 * 60;
const deny = (message, status = 401, code = 'AUTH_REQUIRED') => {throw new WorkflowError(status, message, code);};
const json = (body, options = {}) => Response.json(body, {...options, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...options.headers}});
const hex = bytes => [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
const digest = async text => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
const randomToken = () => 'wf_' + hex(crypto.getRandomValues(new Uint8Array(32)));

export function validatePortableSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32 || secret.length > 4096) deny('Configure WORKFLOW_ADMIN_SECRET with at least 32 characters before starting this server.', 503, 'AUTH_NOT_CONFIGURED');
}

function requireOrigin(request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) deny('Use this website to make authenticated changes.', 403, 'ORIGIN_DENIED');
  const site = request.headers.get('sec-fetch-site');
  if (site && !['same-origin', 'none'].includes(site)) deny('Cross-site changes are not allowed.', 403, 'ORIGIN_DENIED');
}

function requireJson(request) {
  if (!/^application\/json(?:\s*;\s*charset="?utf-8"?)?\s*$/i.test(request.headers.get('content-type') || '')) deny('Use application/json with UTF-8 for this request.', 415, 'CONTENT_TYPE_REQUIRED');
}

function cookieValue(request) {
  const entries = (request.headers.get('cookie') || '').split(';').map(value => value.trim()).filter(value => value.startsWith(COOKIE + '='));
  if (entries.length !== 1) return null;
  const token = entries[0].slice(COOKIE.length + 1);
  return TOKEN.test(token) ? token : null;
}

function cookie(request, token, age = SESSION_SECONDS) {
  return COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (new URL(request.url).protocol === 'https:' ? '; Secure' : '');
}

async function ownerSession(request, db, secret) {
  const token = cookieValue(request);
  if (!token) return null;
  const row = await db.prepare('SELECT owner_id, expires_at, secret_version FROM portable_sessions WHERE token_hash = ?').bind(await digest(token)).first();
  if (!row || row.expires_at <= Date.now() || row.secret_version !== await digest(secret)) return null;
  return row.owner_id === OWNER ? OWNER : null;
}

function verifiedRequest(request, owner) {
  const headers = new Headers(request.headers);
  for (const key of [...headers.keys()]) if (key.toLowerCase().startsWith('oai-')) headers.delete(key);
  headers.delete('authorization');
  headers.set('oai-authenticated-user-id', owner);
  return new Request(request, {headers});
}

async function ownedProject(db, id) {
  if (!UUID.test(id)) deny('Invalid project ID.', 400, 'INVALID_REQUEST');
  const project = await db.prepare('SELECT id FROM workflow_projects WHERE id = ? AND owner_id = ?').bind(id.toLowerCase(), OWNER).first();
  if (!project) deny('Project was not found.', 404, 'NOT_FOUND');
  return project.id;
}

async function tokenProject(request, db, id) {
  if (!UUID.test(id)) deny('Invalid project ID.', 400, 'INVALID_REQUEST');
  const match = /^Bearer (wf_[a-f0-9]{64})$/.exec(request.headers.get('authorization') || '');
  if (!match) deny('Connect this project using its CLI reporting token.');
  // Browser cookies and client-supplied identity headers never grant CLI scope.
  const row = await db.prepare('SELECT project_id FROM portable_tokens WHERE token_hash = ? AND revoked_at IS NULL').bind(await digest(match[1])).first();
  if (!row || row.project_id !== id.toLowerCase()) deny('The reporting token is invalid, revoked, or belongs to another project.', 403, 'TOKEN_DENIED');
  return await ownedProject(db, row.project_id);
}

/** Same-origin, single-owner alternative to the Sites trusted-identity gateway. */
export async function handlePortableRequest(request, env) {
  try {
    validatePortableSecret(env.WORKFLOW_ADMIN_SECRET);
    if (!env.DB?.prepare || !env.DB?.batch) deny('Apply the portable database migration before using this server.', 503, 'DB_NOT_CONFIGURED');
    const url = new URL(request.url), db = env.DB;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) deny('HTTPS is required outside localhost.', 400, 'HTTPS_REQUIRED');
    const path = url.pathname.replace(/\/$/, '');
    if (path === '/api/auth/login' && request.method === 'POST') {
      requireOrigin(request);
      requireJson(request);
      const input = await readJsonBody(request);
      if (!input || Array.isArray(input) || Object.keys(input).some(key => key !== 'secret') || typeof input.secret !== 'string' || input.secret.length > 4096) deny('Invalid administrator secret.');
      const supplied = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input.secret)));
      const expected = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.WORKFLOW_ADMIN_SECRET)));
      let mismatch = 0; for (let index = 0; index < expected.length; index++) mismatch |= expected[index] ^ supplied[index];
      if (mismatch) deny('Invalid administrator secret.');
      const token = randomToken(), expires = Date.now() + SESSION_SECONDS * 1000;
      await db.batch([
        db.prepare('DELETE FROM portable_sessions WHERE expires_at <= ?').bind(Date.now()),
        db.prepare('INSERT INTO portable_sessions (token_hash, owner_id, expires_at, secret_version) VALUES (?, ?, ?, ?)').bind(await digest(token), OWNER, expires, await digest(env.WORKFLOW_ADMIN_SECRET)),
      ]);
      return json({authenticated: true, mode: 'portable'}, {headers: {'Set-Cookie': cookie(request, token)}});
    }
    if (path === '/api/auth/session' && request.method === 'GET') {
      return json({authenticated: Boolean(await ownerSession(request, db, env.WORKFLOW_ADMIN_SECRET)), mode: 'portable'});
    }
    if (path === '/api/auth/logout' && request.method === 'POST') {
      requireOrigin(request);
      const token = cookieValue(request);
      if (token) await db.prepare('DELETE FROM portable_sessions WHERE token_hash = ?').bind(await digest(token)).run();
      return json({authenticated: false, mode: 'portable'}, {headers: {'Set-Cookie': cookie(request, '', 0)}});
    }
    const scoped = /^\/api\/projects\/([^/]+)\/(events|connection)$/.exec(path);
    if (scoped) {
      const id = await tokenProject(request, db, scoped[1]);
      if (scoped[2] === 'connection' && request.method === 'GET') return json({projectId: id, connected: true});
      if (scoped[2] === 'events' && request.method === 'POST') {
        requireJson(request);
        const body = await readJsonBody(request);
        if (body?.projectId !== id) deny('Event project does not match the reporting token.', 403, 'TOKEN_DENIED');
        return json(await createWorkflowStore(db).recordEvents(OWNER, body));
      }
      deny('Endpoint was not found.', 404, 'NOT_FOUND');
    }
    const owner = await ownerSession(request, db, env.WORKFLOW_ADMIN_SECRET);
    if (!owner) deny('Sign in to access workflow records.');
    if (!['GET', 'HEAD'].includes(request.method)) requireOrigin(request);
    const tokens = /^\/api\/projects\/([^/]+)\/tokens(?:\/([^/]+))?$/.exec(path);
    if (tokens) {
      const id = await ownedProject(db, tokens[1]);
      if (!tokens[2] && request.method === 'GET') {
        const {results} = await db.prepare('SELECT id, name, created_at AS createdAt, revoked_at AS revokedAt FROM portable_tokens WHERE project_id = ? ORDER BY CASE WHEN revoked_at IS NULL THEN 0 ELSE 1 END, created_at DESC LIMIT 200').bind(id).all();
        return json({tokens: results});
      }
      if (!tokens[2] && request.method === 'POST') {
        requireJson(request);
        const input = await readJsonBody(request);
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'name')) deny('Token settings must be an object containing only an optional name.', 400, 'INVALID_REQUEST');
        const name = input.name ?? 'CLI';
        if (typeof name !== 'string' || !name.trim() || name.length > 100) deny('Token name must contain 1 to 100 characters.', 400, 'INVALID_REQUEST');
        const active = await db.prepare('SELECT COUNT(*) AS count FROM portable_tokens WHERE project_id = ? AND revoked_at IS NULL').bind(id).first();
        if (active.count >= 20) deny('Revoke an unused token before creating more than 20 active tokens.', 409, 'TOKEN_LIMIT');
        const token = {id: crypto.randomUUID(), name: name.trim(), createdAt: new Date().toISOString()}, secret = randomToken();
        await db.prepare('INSERT INTO portable_tokens (id, project_id, token_hash, name, created_at) VALUES (?, ?, ?, ?, ?)').bind(token.id, id, await digest(secret), token.name, token.createdAt).run();
        return json({token, secret}, {status: 201});
      }
      if (tokens[2] && request.method === 'DELETE' && UUID.test(tokens[2])) {
        const existing = await db.prepare('SELECT id FROM portable_tokens WHERE id = ? AND project_id = ?').bind(tokens[2], id).first();
        if (!existing) deny('Token was not found.', 404, 'NOT_FOUND');
        await db.prepare('UPDATE portable_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND project_id = ?').bind(new Date().toISOString(), tokens[2], id).run();
        return json({revoked: true});
      }
      deny('Endpoint was not found.', 404, 'NOT_FOUND');
    }
    if (request.method === 'POST') requireJson(request);
    if (path === '/mcp') return await handleWorkflowMcp(verifiedRequest(request, owner), db);
    if (path.startsWith('/api/')) return await handleWorkflowApi(verifiedRequest(request, owner), db, path.slice(5).split('/'));
    deny('Endpoint was not found.', 404, 'NOT_FOUND');
  } catch (error) { return errorResponse(error); }
}
