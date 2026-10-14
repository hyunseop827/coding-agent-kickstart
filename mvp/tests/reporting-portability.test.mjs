import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {buildPackageFiles, createDefaults, normalizeConfig, validateConfig} from '../public/package.mjs';
import {startPortableServer} from '../scripts/serve-portable.mjs';

// The generated launcher and HTTPS transport talk to a real localhost HTTP
// server and SQLite. AI stages and primary-window delivery are deterministic
// adapters: these tests do not claim real provider/TUI or deployed-site coverage.
const admin = 'TEST_ONLY_PORTABILITY_ADMIN_SECRET_MORE_THAN_32_CHARACTERS';
const execute = promisify(execFile);
const pairs = [['claude', 'claude'], ['claude', 'codex'], ['codex', 'claude'], ['codex', 'codex']];
const stageResult = (status, summary, extra = {}) => ({status, summary, handoff: summary, evidence: ['fixture.txt:1'], question: '', ...extra});

async function fixture(t, pair = ['claude', 'claude']) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'workflow-portability-'));
  const backend = await startPortableServer({port: 0, dbPath: path.join(root, 'web.sqlite'), adminSecret: admin});
  t.after(async () => {
    await backend.close();
    const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(root));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-portability-'));
    await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 25});
  });
  const login = await fetch(backend.origin + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: backend.origin}, body: JSON.stringify({secret: admin})});
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const headers = {Cookie: cookie, Origin: backend.origin, 'Content-Type': 'application/json'};
  const created = await fetch(backend.origin + '/api/projects', {method: 'POST', headers, body: JSON.stringify({name: 'Portable ' + pair.join('/')})});
  assert.equal(created.status, 200);
  const {project} = await created.json();
  const issued = await fetch(backend.origin + '/api/projects/' + project.id + '/tokens', {method: 'POST', headers, body: JSON.stringify({name: 'Integration fixture CLI'})});
  assert.equal(issued.status, 201);
  const token = await issued.json();
  const config = createDefaults();
  config.workflows = [config.workflows[0]];
  config.workflows[0].agents.forEach((agent, index) => {agent.cli = pair[index]; agent.instructions = 'PRIVATE_' + agent.id + '_PORTABILITY_INSTRUCTION';});
  config.reporting = {enabled: true, transport: 'https', siteUrl: backend.origin, apiUrl: backend.origin + '/api', projectId: project.id};
  const cliRoot = path.join(root, 'generated-project');
  const files = buildPackageFiles(config);
  for (const file of files) {
    const target = path.join(cliRoot, file.path);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, file.content, 'utf8');
  }
  const tokenFile = path.join(root, 'test-token.key');
  await writeFile(tokenFile, token.secret, {mode: 0o600});
  const launcher = async args => execute(process.execPath, [path.join(cliRoot, 'workflow.mjs'), ...args], {cwd: cliRoot, windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024});
  const connected = await launcher(['connect', '--token-file', tokenFile]);
  assert.equal(JSON.parse(connected.stdout).connected, true);
  assert.equal(connected.stderr, '');
  assert.ok(!connected.stdout.includes(token.secret));
  const generated = JSON.parse(await readFile(path.join(cliRoot, '.workflow/project.json'), 'utf8'));
  assert.deepEqual(generated.reporting, config.reporting);
  assert.deepEqual(await readdir(path.join(cliRoot, '.workflow/runtime')), ['https-reporting.json'], 'Connecting web records must not start a provider session');
  const runtime = await import(pathToFileURL(path.join(cliRoot, '.workflow/lib/handoff.mjs')).href);
  const reporting = await import(pathToFileURL(path.join(cliRoot, '.workflow/lib/reporter.mjs')).href);
  const readRun = async id => {
    const response = await fetch(backend.origin + '/api/projects/' + project.id + '/runs/' + id + '/events', {headers});
    assert.equal(response.status, 200);
    return await response.json();
  };
  return {root, cliRoot, backend, config: generated, project, token, files, runtime, reporting, readRun, launcher};
}

for (const pair of pairs) {
  test(`generated ${pair.join('/')} project connects and records question, same-run answer, revision and completion over actual local web transport`, async t => {
    const f = await fixture(t, pair), calls = [], notices = [];
    const request = 'PRIVATE_ORIGINAL_PORTABILITY_REQUEST', answer = 'Use the chosen filename.';
    await writeFile(path.join(f.cliRoot, 'request.txt'), request, 'utf8');
    await writeFile(path.join(f.cliRoot, 'answer.txt'), answer, 'utf8');
    let reviews = 0;
    const adapter = async call => {
      calls.push(call);
      assert.equal(call.cli, pair[call.agent.id === 'A' ? 0 : 1]);
      assert.ok(call.prompt.includes('PRIVATE_' + call.agent.id + '_PORTABILITY_INSTRUCTION'));
      assert.ok(!call.prompt.includes('PRIVATE_' + (call.agent.id === 'A' ? 'B' : 'A') + '_PORTABILITY_INSTRUCTION'));
      if (call.agent.id === 'A') return {exitCode: 0, result: stageResult('done', 'Public build complete')};
      reviews++;
      if (reviews === 1) return {exitCode: 0, result: stageResult('needs_input', 'Public clarification required', {question: 'Which filename should be used?'})};
      assert.ok(call.prompt.includes(answer));
      return {exitCode: 0, result: stageResult(reviews === 2 ? 'revise' : 'done', reviews === 2 ? 'Public correction requested' : 'Public review complete')};
    };
    adapter.notice = async input => {notices.push({agentId: input.agentId, cli: input.cli, status: input.notice.status}); return {status: 'delivered', modelTurn: false, toolCalls: 0};};
    let reporter = f.reporting.createRunReporter({root: f.cliRoot, config: f.config});
    await reporter.preflight();
    const run = () => f.runtime.createRuntime({root: f.cliRoot, adapter, onEvent: event => reporter.report(event), log: () => {}});
    const paused = await run().run(['run', '--request-file', 'request.txt']);
    assert.equal(paused.status, 'paused');
    assert.equal(calls.length, 2);
    const webPaused = await f.readRun(paused.id);
    assert.equal(webPaused.run.status, 'paused');
    assert.equal(webPaused.events.find(event => event.type === 'question').message, 'Which filename should be used?');
    assert.deepEqual(webPaused.events.filter(event => event.type === 'stage_started').map(event => event.agentId), ['A', 'B']);
    reporter = f.reporting.createRunReporter({root: f.cliRoot, config: paused.snapshot.config});
    const finished = await run().run(['resume', paused.id, '--answer-file', 'answer.txt']);
    assert.equal(finished.id, paused.id);
    assert.equal(finished.status, 'completed');
    assert.deepEqual(calls.map(call => call.agent.id), ['A', 'B', 'B', 'A', 'B']);
    assert.deepEqual(finished.attempts.map(attempt => attempt.result.status), ['done', 'needs_input', 'revise', 'done', 'done']);
    assert.deepEqual(notices, [{agentId: 'A', cli: pair[0], status: 'paused'}, {agentId: 'A', cli: pair[0], status: 'completed'}]);
    const web = await f.readRun(finished.id);
    assert.equal(web.run.status, 'completed');
    assert.equal(web.run.runId, paused.id);
    assert.equal(web.events.filter(event => event.type === 'answer').length, 1);
    assert.equal(web.events.find(event => event.type === 'answer').message, answer);
    assert.equal(web.events.filter(event => event.type === 'run_completed').length, 1);
    assert.deepEqual(web.events.filter(event => event.type === 'handoff').map(event => event.status), ['done', 'revise', 'done']);
    assert.ok(web.events.some(event => event.type === 'run_completed' && event.message === 'Public review complete'));
    for (const privateValue of [request, f.token.secret, 'PRIVATE_A_PORTABILITY_INSTRUCTION', 'PRIVATE_B_PORTABILITY_INSTRUCTION']) assert.ok(!JSON.stringify(web).includes(privateValue));
    const outbox = JSON.parse(await readFile(path.join(f.cliRoot, '.workflow/reporting/outbox.json'), 'utf8'));
    assert.equal(outbox.pending.length, 0);
    assert.equal(outbox.lastError, null);
    assert.equal(outbox.runs[paused.id].lastCursor, web.lastCursor);
    const before = web.events.length;
    const synced = await f.launcher(['sync', paused.id]);
    assert.match(synced.stdout, /No workflow stage was executed/);
    assert.equal((await f.readRun(paused.id)).events.length, before);
    assert.equal(calls.length, 5);
  });
}

test('portable config preserves endpoint metadata and excludes secrets from normalized backups and generated ZIP files', () => {
  const config = createDefaults(), secret = 'NEVER_EXPORT_THIS_PROJECT_TOKEN';
  config.reporting = {enabled: true, transport: 'https', siteUrl: 'https://workflow.example', apiUrl: 'https://workflow.example/api', projectId: randomUUID(), token: secret, accessToken: secret, secret};
  config.credentials = {token: secret};
  const normalized = normalizeConfig(config);
  assert.deepEqual(normalized.reporting, {enabled: true, transport: 'https', siteUrl: 'https://workflow.example', apiUrl: 'https://workflow.example/api', projectId: config.reporting.projectId});
  assert.deepEqual(validateConfig(normalized), []);
  assert.ok(!JSON.stringify(normalized).includes(secret));
  const files = buildPackageFiles(config);
  assert.ok(!files.some(file => file.path.includes('/runtime/') || file.content.includes(secret)));
  assert.ok(files.some(file => file.path === '.workflow/lib/https-reporter.mjs'));
  const parsed = JSON.parse(files.find(file => file.path === '.workflow/project.json').content);
  assert.deepEqual(parsed.reporting, normalized.reporting);
  assert.ok(validateConfig({...normalized, reporting: {...normalized.reporting, apiUrl: 'https://other.example/api'}}).length > 0);
});

test('pending reporter outboxes cannot be silently moved to another origin, API path or MCP endpoint', async t => {
  const f = await fixture(t);
  const reporter = f.reporting.createRunReporter({root: f.cliRoot, config: f.config});
  await reporter.report({type: 'run_started', runId: 'destination-test', workflowId: f.config.defaultWorkflowId, message: 'Public destination binding test'});
  for (const replacement of [
    {...f.config.reporting, siteUrl: 'https://other.example', apiUrl: 'https://other.example/api'},
    {...f.config.reporting, apiUrl: f.backend.origin + '/other-api'},
  ]) {
    const changed = f.reporting.createRunReporter({root: f.cliRoot, config: {...f.config, reporting: replacement}});
    await assert.rejects(changed.flush(), error => error.code === 'REPORTING_DESTINATION_CHANGED');
  }
  const oauthRoot = path.join(f.root, 'oauth-outbox'); await mkdir(oauthRoot);
  const oauth = {...f.config, reporting: {enabled: true, transport: 'oauth-mcp', siteUrl: 'https://workflow.example', mcpUrl: 'https://workflow.example/mcp', projectId: f.project.id}};
  let calls = 0;
  const offline = f.reporting.createRunReporter({root: oauthRoot, config: oauth, callTool: async () => {calls++; throw new Error('Deterministic offline fixture');}});
  await assert.rejects(offline.report({type: 'run_started', runId: 'oauth-destination-test', workflowId: f.config.defaultWorkflowId, message: 'Public MCP endpoint binding test'}));
  const relocated = f.reporting.createRunReporter({root: oauthRoot, config: {...oauth, reporting: {...oauth.reporting, mcpUrl: 'https://workflow.example/changed-mcp'}}, callTool: async () => {calls++;}});
  await assert.rejects(relocated.flush(), error => error.code === 'REPORTING_DESTINATION_CHANGED');
  assert.equal(calls, 1, 'Destination mismatch must fail before any retry transport call');
});

test('HTTPS transport hides stream failures, rejects non-JSON and invalid UTF-8, and reports missing credentials distinctly', async t => {
  const f = await fixture(t);
  const transport = await import(pathToFileURL(path.join(f.cliRoot, '.workflow/lib/https-reporter.mjs')).href);
  const invoke = () => transport.callWorkflowHttpsTool({root: f.cliRoot, config: f.config, expectedOrigin: f.backend.origin, tool: 'workflow_record_events', arguments: {projectId: f.project.id, runId: 'response-test', workflowId: f.config.defaultWorkflowId, events: [{id: randomUUID(), type: 'run_started', at: new Date().toISOString(), message: 'Public response fixture'}]}});
  const originalFetch = globalThis.fetch;
  try {
    for (const response of [
      () => new Response('{}', {headers: {'Content-Type': 'text/plain'}}),
      () => new Response(new Uint8Array([0xff]), {headers: {'Content-Type': 'application/json'}}),
      () => new Response(new ReadableStream({start(controller) {controller.error(new Error('Low-level failure containing ' + f.token.secret));}}), {headers: {'Content-Type': 'application/json'}}),
    ]) {
      globalThis.fetch = async () => response();
      await assert.rejects(invoke(), error => error.code === 'HTTPS_REPORTING_BAD_ACK' && !error.message.includes(f.token.secret) && error.cause === undefined);
    }
  } finally {globalThis.fetch = originalFetch;}
  await rm(path.join(f.cliRoot, '.workflow/runtime/https-reporting.json'));
  await assert.rejects(invoke(), error => error.code === 'HTTPS_REPORTING_NOT_CONNECTED');
});
