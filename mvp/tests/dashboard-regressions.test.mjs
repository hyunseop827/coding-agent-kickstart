import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {startPortableServer} from '../scripts/serve-portable.mjs';
import {api} from '../public/records.mjs';
import {createDashboardController} from '../public/dashboard-state.mjs';
import {buildPackageFiles, createDefaults} from '../public/package.mjs';

// Regressions found in the 2026-10-15 fixture-record check of the dashboard.
// Only an ephemeral localhost server and temporary folders are used; no
// deployed service, real account, provider CLI, or model is involved.
const admin = 'REGRESSION_TEST_ONLY_OWNER_SECRET_LONGER_THAN_32_CHARACTERS';
const execute = promisify(execFile);

async function temporary(t, prefix) {
  const root = await mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(root));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith(prefix));
    await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 25});
  });
  return root;
}

// The browser module calls same-origin relative paths; route them to the fixture server.
function browserFetch(t, origin) {
  const original = globalThis.fetch, hadDocument = 'document' in globalThis, touched = [];
  globalThis.fetch = (route, options = {}) => original(origin + route, {...options, headers: {...options.headers, Origin: origin}});
  globalThis.document = {querySelector: selector => {touched.push(selector); return null;}};
  t.after(() => {globalThis.fetch = original; if (!hadDocument) delete globalThis.document;});
  return touched;
}

test('a wrong owner secret is reported as a wrong secret, not as a missing sign-in', async t => {
  const root = await temporary(t, 'workflow-dashboard-regression-');
  const server = await startPortableServer({port: 0, dbPath: path.join(root, 'records.sqlite'), adminSecret: admin});
  t.after(() => server.close());
  const touched = browserFetch(t, server.origin);
  await assert.rejects(api('/api/auth/login', {method: 'POST', body: JSON.stringify({secret: 'not-the-owner-secret'})}), error => {
    assert.equal(error.status, 401);
    assert.equal(error.authRequired, undefined, 'A failed login must not be treated as an expired session');
    assert.equal(error.message, '서버 관리자 암호가 맞지 않아요. 다시 확인해주세요.');
    return true;
  });
  assert.deepEqual(touched, [], 'A failed login does not rewrite the sign-in controls');
  assert.deepEqual(await api('/api/auth/login', {method: 'POST', body: JSON.stringify({secret: admin})}), {authenticated: true, mode: 'portable'});
  // Other 401 responses still mean the owner must sign in again.
  await assert.rejects(api('/api/projects'), error => error.authRequired === true && error.status === 401);
});

test('an unreachable record server shows a Korean connection message; only dashboard polling promises a retry', async t => {
  const root = await temporary(t, 'workflow-dashboard-regression-');
  const server = await startPortableServer({port: 0, dbPath: path.join(root, 'records.sqlite'), adminSecret: admin});
  const origin = server.origin;
  await server.close();
  browserFetch(t, origin);
  // The shared request is also used by login, key and download actions that do not retry.
  await assert.rejects(api('/api/projects'), error => {
    assert.equal(error.network, true);
    assert.equal(error.message, '기록 서버에 연결할 수 없어요. 연결 상태를 확인한 뒤 다시 시도해주세요.');
    assert.doesNotMatch(error.message, /fetch|자동/i);
    return true;
  });
  const timers = [];
  const dashboard = createDashboardController({request: api, schedule: (fn, ms) => {timers.push(ms); return timers.length;}, cancel: () => {}});
  t.after(() => dashboard.destroy());
  await dashboard.setActive(true, {reloadProjects: true});
  assert.equal(dashboard.getState().error, '기록 서버에 연결할 수 없어요. 연결이 돌아오면 자동으로 다시 시도합니다.');
  assert.equal(timers.at(-1), 5000, 'Network failures keep the bounded retry backoff');
  // Aborted requests remain AbortError so stale dashboard work is ignored silently.
  const controller = new AbortController(); controller.abort();
  await assert.rejects(api('/api/projects', {signal: controller.signal}), {name: 'AbortError'});
});

test('the selected run label follows its newer event page between 60-second catalog reads', async t => {
  const run = status => ({id: 'run-1', runId: 'run-1', status, progress: {stageId: 'review', agentId: 'B', stageStatus: status === 'paused' ? 'needs_input' : 'running'}});
  let eventStatus = 'paused';
  const request = async route => {
    if (route === '/api/projects') return {projects: [{id: 'p1', name: 'Fixture'}]};
    if (route.endsWith('/runs')) return {runs: [run('running')]};
    if (route.endsWith('/notifications?limit=50')) return {notifications: [], unreadCount: 0};
    if (route.includes('/events?')) return {run: run(eventStatus), events: route.endsWith('after=0') ? [{id: 'e1', sequence: 1}] : [], lastCursor: 1, hasMore: false};
    throw new Error('Unexpected request ' + route);
  };
  const dashboard = createDashboardController({request, schedule: () => 1, cancel: () => {}});
  t.after(() => dashboard.destroy());
  await dashboard.setActive(true, {reloadProjects: true});
  const state = dashboard.getState();
  assert.equal(state.run.status, 'paused');
  assert.equal(state.runs[0].status, 'paused', 'The run selector must not keep showing an older status than the panel');
  assert.deepEqual(state.runs[0], state.run);
  // A forced cycle reads the catalog first; its newer event page still decides the selected label.
  eventStatus = 'completed';
  await dashboard.refresh({force: true});
  assert.equal(dashboard.getState().run.status, 'completed');
  assert.equal(dashboard.getState().runs[0].status, 'completed');
});

test('sync in a ZIP downloaded without web records says nothing was sent instead of claiming synchronization', async t => {
  const root = await temporary(t, 'workflow-dashboard-regression-');
  const config = createDefaults();
  config.workflows = [config.workflows[0]];
  config.defaultWorkflowId = config.workflows[0].id;
  assert.equal(config.reporting, undefined);
  for (const file of buildPackageFiles(config)) {
    const target = path.join(root, file.path);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, file.content, 'utf8');
  }
  const result = await execute(process.execPath, [path.join(root, 'workflow.mjs'), 'sync'], {cwd: root, windowsHide: true, timeout: 15000});
  assert.match(result.stdout, /Web records are off for this project/);
  assert.match(result.stdout, /nothing was sent/);
  assert.doesNotMatch(result.stdout, /Pending web events synchronized/);
  assert.equal(result.stderr, '');
  assert.ok(!(await readdir(path.join(root, '.workflow'))).includes('reporting'), 'Disabled reporting creates no outbox');
});

test('web records never receive the local project path when reporting fails before connect or between stages', async t => {
  const root = await temporary(t, 'workflow-dashboard-regression-');
  const dbPath = path.join(root, 'records.sqlite');
  let server = await startPortableServer({port: 0, dbPath, adminSecret: admin});
  const origin = server.origin, port = Number(new URL(origin).port);
  t.after(() => server.close());
  const login = await fetch(origin + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin}, body: JSON.stringify({secret: admin})});
  const headers = {Cookie: login.headers.get('set-cookie').split(';')[0], Origin: origin, 'Content-Type': 'application/json'};
  const owner = async (route, body) => (await fetch(origin + route, body === undefined ? {headers} : {method: 'POST', headers, body: JSON.stringify(body)})).json();
  const {project} = await owner('/api/projects', {name: 'Path privacy regression'});
  const issued = await owner('/api/projects/' + project.id + '/tokens', {name: 'Regression CLI'});
  const config = createDefaults();
  config.workflows = [config.workflows[0]];
  config.defaultWorkflowId = config.workflows[0].id;
  config.reporting = {enabled: true, transport: 'https', siteUrl: origin, apiUrl: origin + '/api', projectId: project.id};
  const cliRoot = path.join(root, 'private-user-folder', 'project');
  for (const file of buildPackageFiles(config)) {
    const target = path.join(cliRoot, file.path);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, file.content, 'utf8');
  }
  await writeFile(path.join(cliRoot, 'request.txt'), 'Regression request', 'utf8');
  const generated = JSON.parse(await readFile(path.join(cliRoot, '.workflow/project.json'), 'utf8'));
  const runtime = await import(pathToFileURL(path.join(cliRoot, '.workflow/lib/handoff.mjs')).href);
  const reporting = await import(pathToFileURL(path.join(cliRoot, '.workflow/lib/reporter.mjs')).href);
  const launcher = args => execute(process.execPath, [path.join(cliRoot, 'workflow.mjs'), ...args], {cwd: cliRoot, windowsHide: true, timeout: 15000});
  const stage = summary => ({exitCode: 0, stdout: '', stderr: '', result: {status: 'done', summary, handoff: summary, evidence: [], question: ''}});
  const run = adapter => {const reporter = reporting.createRunReporter({root: cliRoot, config: generated}); return runtime.createRuntime({root: cliRoot, adapter, onEvent: event => reporter.report(event), log: () => {}}).run(['run', '--request-file', 'request.txt']);};
  const relative = /\.workflow\/reporting\/outbox\.json under the project folder/;

  // 1. A records-ON ZIP runs before `connect`: no stage starts and events stay local.
  await assert.rejects(run(async () => assert.fail('No stage may start before web reporting is acknowledged')), error => {
    assert.match(error.message, relative);
    assert.ok(!error.message.includes(cliRoot));
    return true;
  });
  await assert.rejects(reporting.createRunReporter({root: cliRoot, config: generated}).flush(), error => {
    assert.equal(error.outboxPath, path.join(cliRoot, '.workflow', 'reporting', 'outbox.json'), 'The local-only field keeps the absolute path');
    assert.match(error.message, relative);
    assert.ok(!error.message.includes(cliRoot));
    return true;
  });
  await writeFile(path.join(root, 'regression.key'), issued.secret, {mode: 0o600});
  assert.equal(JSON.parse((await launcher(['connect', '--token-file', path.join(root, 'regression.key')])).stdout).connected, true);
  assert.match((await launcher(['sync'])).stdout, /Pending web events synchronized/);

  // 2. The connection is lost after A finishes and before B starts.
  let calls = 0;
  const local = await run(async call => {calls++; if (call.agent.id === 'A') {await server.close(); return stage('A public build');} return stage('B public review');});
  assert.equal(local.status, 'failed');
  assert.equal(calls, 1);
  assert.match(local.error, relative);
  assert.ok(!local.error.includes(cliRoot));
  server = await startPortableServer({port, dbPath, adminSecret: admin});
  assert.match((await launcher(['sync'])).stdout, /Pending web events synchronized/);

  const {runs} = await owner('/api/projects/' + project.id + '/runs');
  assert.equal(runs.length, 2);
  assert.deepEqual(runs.map(item => item.status), ['failed', 'failed']);
  const stored = [JSON.stringify(runs)];
  for (const item of runs) {
    const page = await owner('/api/projects/' + project.id + '/runs/' + item.id + '/events');
    assert.ok(page.events.some(event => event.type === 'run_failed' && relative.test(event.message)));
    stored.push(JSON.stringify(page));
  }
  stored.push(JSON.stringify(await owner('/api/projects/' + project.id + '/notifications')));
  for (const text of stored) {
    assert.ok(!text.includes(cliRoot), 'Stored events and dashboard summaries must not contain the project folder path');
    assert.ok(!text.includes(root), 'Stored events must not contain any local temporary path');
  }
});
