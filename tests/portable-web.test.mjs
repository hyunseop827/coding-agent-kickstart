import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createSqliteD1} from '../server/sqlite-d1.mjs';
import {handlePortableRequest} from '../server/portable-web.mjs';
import {startPortableServer} from '../server/serve-portable.mjs';
import {createHttpsReporterSource} from '../web/https-reporter-template.mjs';
import {createWorkflowStore} from '../server/workflow-store.mjs';

// Only ephemeral localhost servers and isolated SQLite databases are used.
// These are application/authentication tests, not a deployed-site or AI trial.
const admin = 'TEST_ONLY_ADMIN_SECRET_WITH_MORE_THAN_32_CHARACTERS';
const schema = (await Promise.all(['0001_portable.sql','0002_dashboard.sql'].map(name => readFile(new URL('../server/portable-migrations/'+name, import.meta.url), 'utf8')))).join('\n');
const event = (type = 'run_started', details = {}) => ({id: randomUUID(), type, at: new Date().toISOString(), message: 'Public test event', ...details});

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'workflow-portable-'));
  const server = await startPortableServer({port: 0, dbPath: path.join(root, 'data.sqlite'), adminSecret: admin});
  t.after(async () => {
    await server.close();
    const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(root));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-portable-'));
    await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 25});
  });
  const send = (url, options = {}) => fetch(server.origin + url, options);
  const login = async () => {
    const response = await send('/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: server.origin}, body: JSON.stringify({secret: admin})});
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const owner = async (url, method = 'GET', body, cookie) => send(url, {method, headers: {Cookie: cookie || await login(), Origin: server.origin, ...(body === undefined ? {} : {'Content-Type': 'application/json'})}, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
  const project = async name => (await (await owner('/api/projects', 'POST', {name: name || 'Test project'})).json()).project;
  const token = async id => (await (await owner('/api/projects/' + id + '/tokens', 'POST', {name: 'Test CLI'})).json());
  return {...server, root, send, login, owner, project, token};
}

test('portable auth refuses spoofed Sites identity, cross-origin login and cookies without a verified session', async t => {
  const f = await fixture(t);
  for (const headers of [{}, {'oai-authenticated-user-id': 'portable-owner'}, {'oai-authenticated-user-id': 'portable-owner', Cookie: 'workflow_session=wf_' + 'a'.repeat(64)}]) {
    assert.equal((await f.send('/api/projects', {headers})).status, 401);
    assert.equal((await f.send('/mcp', {method: 'POST', headers, body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'})})).status, 401);
  }
  for (const origin of [undefined, 'https://attacker.example']) {
    const response = await f.send('/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json', ...(origin ? {Origin: origin} : {})}, body: JSON.stringify({secret: admin})});
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  const bad = await f.send('/api/auth/login', {method: 'POST', headers: {Origin: f.origin, 'Content-Type': 'application/json'}, body: JSON.stringify({secret: 'incorrect'})});
  assert.equal(bad.status, 401);
  const cookie = await f.login();
  const authenticated = await f.send('/api/auth/session', {headers: {Cookie: cookie}});
  assert.deepEqual(await authenticated.json(), {authenticated: true, mode: 'portable'});
  const deniedMutation = await f.send('/api/projects', {method: 'POST', headers: {Cookie: cookie}, body: JSON.stringify({name: 'No origin'})});
  assert.equal(deniedMutation.status, 403);
  const logout = await f.owner('/api/auth/logout', 'POST', {}, cookie);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await f.send('/api/projects', {headers: {Cookie: cookie}})).status, 401, 'Server-side logout revokes a copied session too');
});

test('portable HTTPS session cookies are secure, expire and are invalidated by admin-secret rotation', async t => {
  const db = createSqliteD1(); t.after(() => db.close()); db.exec(schema);
  const request = (route, options = {}) => new Request('https://workflow.example' + route, options);
  const env = {DB: db, WORKFLOW_ADMIN_SECRET: admin};
  const response = await handlePortableRequest(request('/api/auth/login', {method: 'POST', headers: {Origin: 'https://workflow.example', 'Content-Type': 'application/json'}, body: JSON.stringify({secret: admin})}), env);
  assert.equal(response.status, 200);
  const setCookie = response.headers.get('set-cookie');
  for (const flag of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/']) assert.ok(setCookie.includes(flag));
  const cookie = setCookie.split(';')[0];
  const sessionRequest = () => request('/api/auth/session', {headers: {Cookie: cookie}});
  assert.equal((await (await handlePortableRequest(sessionRequest(), env)).json()).authenticated, true);
  assert.equal((await (await handlePortableRequest(sessionRequest(), {...env, WORKFLOW_ADMIN_SECRET: admin + '_ROTATED'})).json()).authenticated, false);
  await db.prepare('UPDATE portable_sessions SET expires_at = 0').run();
  assert.equal((await (await handlePortableRequest(sessionRequest(), env)).json()).authenticated, false);
  const rows = await db.prepare('SELECT * FROM portable_sessions').all();
  assert.ok(!JSON.stringify(rows).includes(cookie.slice(cookie.indexOf('=') + 1)));
  assert.ok(!JSON.stringify(rows).includes(admin));
});

test('owner adapter strips external identity and project reporting tokens cannot read, write other projects or survive revocation', async t => {
  const f = await fixture(t), first = await f.project('First'), second = await f.project('Second');
  const stranger = (await createWorkflowStore(f.db).upsertProject('stranger', {name: 'Foreign owner'})).project;
  const cookie = await f.login();
  const forged = await f.send('/api/projects/' + stranger.id + '/runs', {headers: {Cookie: cookie, 'oai-authenticated-user-id': 'stranger'}});
  assert.equal(forged.status, 404);
  const issued = await f.token(first.id);
  assert.match(issued.secret, /^wf_[a-f0-9]{64}$/);
  const headers = {Authorization: 'Bearer ' + issued.secret, 'Content-Type': 'application/json'};
  assert.equal((await f.send('/api/projects/' + first.id + '/connection', {headers})).status, 200);
  assert.equal((await f.send('/api/projects/' + second.id + '/connection', {headers})).status, 403);
  assert.equal((await f.send('/api/projects', {headers})).status, 401);
  const events = [event()], body = {projectId: first.id, runId: 'portable-run', workflowId: 'custom-flow', events};
  const post = () => f.send('/api/projects/' + first.id + '/events', {method: 'POST', headers, body: JSON.stringify(body)});
  const saved = await post(); assert.equal(saved.status, 200); assert.equal((await saved.json()).accepted, 1);
  const repeated = await post(); assert.equal((await repeated.json()).duplicates, 1);
  assert.equal((await f.send('/api/projects/' + second.id + '/events', {method: 'POST', headers, body: JSON.stringify({...body, projectId: second.id})})).status, 403);
  assert.equal((await f.send('/api/projects/' + first.id + '/events', {method: 'POST', headers, body: JSON.stringify({...body, projectId: second.id})})).status, 403);
  assert.equal((await f.send('/api/projects/' + first.id + '/runs/portable-run/events', {headers})).status, 401);
  const read = await f.owner('/api/projects/' + first.id + '/runs/portable-run/events');
  assert.equal((await read.json()).events[0].id, events[0].id);
  const listed = await (await f.owner('/api/projects/' + first.id + '/tokens')).json();
  assert.equal(listed.tokens.length, 1);
  assert.equal(listed.tokens[0].id, issued.token.id);
  assert.ok(!JSON.stringify(listed).includes(issued.secret));
  const stored = await f.db.prepare('SELECT * FROM portable_tokens').all();
  assert.ok(!JSON.stringify(stored).includes(issued.secret));
  assert.match(stored.results[0].token_hash, /^[a-f0-9]{64}$/);
  const revoked = await f.owner('/api/projects/' + first.id + '/tokens/' + issued.token.id, 'DELETE');
  assert.equal(revoked.status, 200);
  assert.equal((await post()).status, 403);
});

test('generated HTTPS CLI connects without exposing the token and binds snapshots, projects and API origins', async t => {
  const f = await fixture(t), project = await f.project(), issued = await f.token(project.id);
  const cliRoot = path.join(f.root, 'cli'); await mkdir(path.join(cliRoot, '.workflow'), {recursive: true});
  const config = {reporting: {enabled: true, transport: 'https', projectId: project.id, siteUrl: f.origin}};
  await writeFile(path.join(cliRoot, '.workflow/project.json'), JSON.stringify(config));
  await writeFile(path.join(cliRoot, 'token.txt'), issued.secret, {mode: 0o600});
  const modulePath = path.join(cliRoot, 'https-reporter.mjs'); await writeFile(modulePath, createHttpsReporterSource());
  const reporterModule = await import(pathToFileURL(modulePath).href);
  const connected = await reporterModule.connectWorkflowHttps({root: cliRoot, config, tokenFile: 'token.txt'});
  assert.equal(connected.connected, true);
  assert.ok(!JSON.stringify(connected).includes(issued.secret));
  const credential = JSON.parse(await readFile(path.join(cliRoot, '.workflow/runtime/https-reporting.json'), 'utf8'));
  assert.equal(credential.apiUrl, f.origin + '/api');
  assert.equal(credential.token, issued.secret);
  const args = {projectId: project.id, runId: 'https-cli-run', workflowId: 'custom-flow', events: [event()]};
  const invoke = extra => reporterModule.callWorkflowHttpsTool({root: cliRoot, config, expectedOrigin: f.origin, tool: 'workflow_record_events', arguments: args, ...extra});
  const ack = await invoke(); assert.equal(ack.structuredContent.accepted, 1);
  assert.equal((await invoke()).structuredContent.duplicates, 1);
  const changed = {reporting: {...config.reporting, projectId: randomUUID()}};
  await writeFile(path.join(cliRoot, '.workflow/project.json'), JSON.stringify(changed));
  assert.equal((await invoke()).structuredContent.duplicates, 1, 'A saved run config takes precedence over edited current configuration');
  await assert.rejects(invoke({config: changed}), /different project/);
  await assert.rejects(invoke({expectedOrigin: 'https://attacker.example'}), /origin differs/);
  await assert.rejects(invoke({config: {reporting: {...config.reporting, apiUrl: 'https://attacker.example/api'}}}), /same origin/);
  await assert.rejects(invoke({config: {reporting: {...config.reporting, apiUrl: f.origin + '/another-api'}}}), /do not match/);
  await assert.rejects(invoke({tool: 'workflow_get_run'}), /only record/);
  await f.owner('/api/projects/' + project.id + '/tokens/' + issued.token.id, 'DELETE');
  await assert.rejects(invoke(), error => error.code === 'HTTPS_REPORTING_REJECTED' && !error.message.includes(issued.secret));
});

test('SQLite D1 adapter batches roll back atomically and keep concurrent batches separate', async t => {
  const db = createSqliteD1(); t.after(() => db.close());
  db.exec('CREATE TABLE sample (id TEXT PRIMARY KEY, value TEXT NOT NULL)');
  await assert.rejects(db.batch([
    db.prepare('INSERT INTO sample VALUES (?, ?)').bind('first', 'kept only on commit'),
    db.prepare('INSERT INTO sample VALUES (?, ?)').bind('invalid', null),
  ]));
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM sample').first()).count, 0);
  await Promise.all(['one', 'two'].map(id => db.batch([db.prepare('INSERT INTO sample VALUES (?, ?)').bind(id, 'committed')])));
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM sample').first()).count, 2);
});

test('portable static server exposes public assets only and requires explicit secure public configuration', async t => {
  const f = await fixture(t);
  const page = await f.send('/'); assert.equal(page.status, 200); assert.match(await page.text(), /Workflow Studio/);
  for (const route of ['/.portable/workflow.sqlite', '/.workflow/project.json', '/%2e%2e/package.json', '/..%5cpackage.json']) assert.equal((await f.send(route)).status, 404);
  await assert.rejects(startPortableServer({port: 0, adminSecret: 'short', dbPath: ':memory:'}), /32 characters/);
  await assert.rejects(startPortableServer({port: 0, host: '0.0.0.0', adminSecret: admin, dbPath: ':memory:'}), /HTTPS reverse proxy/);
});
