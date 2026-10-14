import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildPackageFiles, createDefaults} from '../public/package.mjs';

// These acceptance tests inject an in-memory provider. They never launch a CLI,
// stop a process, access a user session, or send a request to an external service.
const result = (status = 'done', extra = {}) => ({
  status, summary: 'Acceptance fixture result', handoff: 'Fixture handoff',
  evidence: [], question: '', ...extra,
});
const reply = value => ({exitCode: 0, result: value, stdout: '', stderr: ''});
const roleMarkers = {A: 'ONLY_A_ACCEPTANCE_INSTRUCTION', B: 'ONLY_B_ACCEPTANCE_INSTRUCTION'};

function configuration({solo = false, maxTransitions = 8} = {}) {
  const config = createDefaults();
  const workflow = config.workflows[0];
  workflow.id = 'acceptance';
  workflow.name = '독립 수용시험';
  workflow.primaryAgent = 'B';
  workflow.commonInstructions = 'COMMON_ACCEPTANCE_INSTRUCTION';
  workflow.steps = solo ? 'B 단독 작업' : 'B 초안 작성 → A 확인';
  workflow.agents[0] = {...workflow.agents[0], enabled: !solo, cli: 'claude', role: '사실 확인', instructions: roleMarkers.A};
  workflow.agents[1] = {...workflow.agents[1], enabled: true, cli: 'codex', role: '초안 작성', instructions: roleMarkers.B};
  workflow.handoff = {
    enabled: true, entryStageId: 'draft', maxTransitions, stageTimeoutSeconds: 30,
    stages: [
      {id: 'draft', name: '초안', agent: 'B', instructions: 'DRAFT_STAGE_INSTRUCTION', done: solo ? '$finish' : 'verify', revise: '$pause'},
      ...solo ? [] : [{id: 'verify', name: '확인', agent: 'A', instructions: 'VERIFY_STAGE_INSTRUCTION', done: '$finish', revise: 'draft'}],
    ],
  };
  config.workflows = [workflow];
  config.defaultWorkflowId = workflow.id;
  return config;
}

async function fixture(t, config = configuration()) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'workflow-acceptance-'));
  t.after(async () => {
    const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(root));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-acceptance-'));
    // Windows may briefly retain a deleted child entry during recursive cleanup.
    await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 25});
  });
  for (const file of buildPackageFiles(config)) {
    const target = path.join(root, file.path);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, file.content, 'utf8');
  }
  const requestPath = path.join(root, 'request.txt');
  await writeFile(requestPath, '이 격리된 시험 프로젝트의 요청을 처리합니다. 외부 전송은 허용하지 않습니다.', 'utf8');
  const {createRuntime} = await import(pathToFileURL(path.join(root, '.workflow/lib/handoff.mjs')).href);
  return {root, config, requestPath, createRuntime,
    runtime: adapter => createRuntime({root, adapter, log: () => {}}),
  };
}

async function stateFor(root, runId) {
  const base = path.join(root, '.workflow', 'runs');
  const ids = runId ? [runId] : (await readdir(base, {withFileTypes: true})).filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.equal(ids.length, 1, 'The fixture must have exactly one task execution');
  const state = JSON.parse(await readFile(path.join(base, ids[0], 'state.json'), 'utf8'));
  return {runId: ids[0], state};
}

async function invoke(runtime, argv) {
  try {return {value: await runtime.run(argv), error: null};}
  catch (error) {return {value: undefined, error};}
}

test('handoff follows configured B-to-A roles and isolates individual instructions', async t => {
  const f = await fixture(t);
  const calls = [];
  const runtime = f.runtime(async call => {
    calls.push(call);
    assert.equal(call.cwd, f.root);
    assert.match(call.prompt, /COMMON_ACCEPTANCE_INSTRUCTION/);
    assert.ok(call.prompt.includes(roleMarkers[call.agent.id]));
    assert.ok(!call.prompt.includes(roleMarkers[call.agent.id === 'A' ? 'B' : 'A']));
    return reply(result());
  });
  const execution = await invoke(runtime, ['run', '--request-file', f.requestPath]);
  assert.ifError(execution.error);
  assert.deepEqual(calls.map(call => call.agent.id), ['B', 'A']);
  assert.deepEqual(calls.map(call => call.cli), ['codex', 'claude']);
  assert.deepEqual(calls.map(call => call.stage.id), ['draft', 'verify']);
  assert.equal((await stateFor(f.root)).state.status, 'completed');
});

test('B-only workflow completes without creating an A execution or review', async t => {
  const f = await fixture(t, configuration({solo: true}));
  const calls = [];
  const runtime = f.runtime(async call => {calls.push(call); return reply(result());});
  const execution = await invoke(runtime, ['run', '--request-file', f.requestPath]);
  assert.ifError(execution.error);
  assert.deepEqual(calls.map(call => call.agent.id), ['B']);
  assert.equal((await stateFor(f.root)).state.status, 'completed');
});

test('needs_input pauses before the next stage and resumes with the original config and documents', async t => {
  const f = await fixture(t);
  const calls = [];
  const runtime = f.runtime(async call => {
    calls.push(call);
    return reply(calls.length === 1 ? result('needs_input', {question: '어떤 이름을 사용할까요?'}) : result());
  });
  const initial = await invoke(runtime, ['run', '--request-file', f.requestPath]);
  assert.ifError(initial.error);
  const paused = await stateFor(f.root);
  assert.equal(paused.state.status, 'paused');
  assert.equal(paused.state.pauseReason, 'needs_input');
  assert.equal(calls.length, 1);
  const initialCount = paused.state.attempts.length;
  const originalHash = paused.state.configHash;

  const changed = structuredClone(f.config);
  changed.workflows[0].handoff.stages[0].done = '$finish';
  changed.workflows[0].agents[1].instructions = 'MUTATED_AFTER_RUN_STARTED';
  await writeFile(path.join(f.root, '.workflow/project.json'), JSON.stringify(changed), 'utf8');
  await writeFile(path.join(f.root, '.workflow/workflows/acceptance/B.md'), 'MUTATED_AFTER_RUN_STARTED', 'utf8');
  const answerPath = path.join(f.root, 'answer.txt');
  await writeFile(answerPath, 'ANSWER_FOR_ORIGINAL_TASK', 'utf8');

  const resumed = await invoke(runtime, ['resume', paused.runId, '--answer-file', answerPath]);
  assert.ifError(resumed.error);
  const finished = (await stateFor(f.root, paused.runId)).state;
  assert.equal(finished.status, 'completed');
  assert.equal(finished.configHash, originalHash);
  assert.equal(finished.attempts.length, initialCount + 2);
  assert.deepEqual(calls.map(call => call.agent.id), ['B', 'B', 'A']);
  assert.match(calls[1].prompt, /ANSWER_FOR_ORIGINAL_TASK/);
  assert.match(calls[1].prompt, /ONLY_B_ACCEPTANCE_INSTRUCTION/);
  assert.doesNotMatch(calls[1].prompt, /MUTATED_AFTER_RUN_STARTED/);
});

test('a malformed result fails closed without executing the next configured stage', async t => {
  const f = await fixture(t);
  let calls = 0;
  const runtime = f.runtime(async () => {calls++; return reply(result('invented-success-state'));});
  await invoke(runtime, ['run', '--request-file', f.requestPath]);
  const {state} = await stateFor(f.root);
  assert.equal(state.status, 'failed');
  assert.equal(calls, 1);
  assert.equal(state.attempts.length, 1);
});

test('revision cycles stop at the configured budget and cannot reset it with resume', async t => {
  const f = await fixture(t, configuration({maxTransitions: 3}));
  const calls = [];
  const runtime = f.runtime(async call => {
    calls.push(call.stage.id);
    return reply(result(call.stage.id === 'verify' ? 'revise' : 'done'));
  });
  const initial = await invoke(runtime, ['run', '--request-file', f.requestPath]);
  assert.ifError(initial.error);
  const paused = await stateFor(f.root);
  assert.equal(paused.state.status, 'paused');
  assert.equal(paused.state.pauseReason, 'transition_limit');
  assert.deepEqual(calls, ['draft', 'verify', 'draft']);
  const attempts = paused.state.attempts.length;
  await invoke(runtime, ['resume', paused.runId, '--retry']);
  const afterRetry = (await stateFor(f.root, paused.runId)).state;
  assert.equal(calls.length, 3);
  assert.equal(afterRetry.attempts.length, attempts);
  assert.notEqual(afterRetry.status, 'completed');
});

test('a second run cannot execute while another run owns the project lock', async t => {
  const f = await fixture(t, configuration({solo: true}));
  let announce;
  const entered = new Promise(resolve => {announce = resolve;});
  let release;
  const pending = new Promise(resolve => {release = resolve;});
  let calls = 0;
  const first = f.runtime(async () => {calls++; announce(); return await pending;});
  const running = invoke(first, ['run', '--request-file', f.requestPath]);
  await entered;
  try {
    const second = f.runtime(async () => {calls++; return reply(result());});
    const duplicate = await invoke(second, ['run', '--request-file', f.requestPath]);
    assert.ok(duplicate.error, 'A concurrent execution must be rejected');
    assert.equal(calls, 1, 'The duplicate must not reach the provider');
  } finally {
    release(reply(result()));
    const execution = await running;
    assert.ifError(execution.error);
  }
  await assert.rejects(readFile(path.join(f.root, '.workflow/run.lock'), 'utf8'), {code: 'ENOENT'});
});

test('a fresh run cannot reclaim a dead runner lock while its recorded CLI is alive', async t => {
  const f = await fixture(t, configuration({solo: true}));
  const initial = await f.runtime(async ({onSpawn}) => {
    // This is only a liveness marker for our existing test process. No child is
    // created, and the production check uses signal 0, which sends no signal.
    await onSpawn(process.pid);
    return {exitCode: 1, stderr: 'Fixture runner ended without completing'};
  }).run(['run', '--request-file', f.requestPath]);
  const lockPath = path.join(f.root, '.workflow/run.lock');
  await writeFile(lockPath, JSON.stringify({
    pid: 2147483647, runId: initial.id, token: 'dead-fixture-owner',
    childPid: process.pid, cliWrapper: false,
  }), 'utf8');
  let calls = 0;
  const execution = await invoke(f.runtime(async () => {calls++; return reply(result());}), ['run', '--request-file', f.requestPath]);
  assert.ok(execution.error, 'An orphaned live CLI must block a new project execution');
  assert.equal(calls, 0);
  assert.equal(JSON.parse(await readFile(lockPath, 'utf8')).token, 'dead-fixture-owner');
});

test('an explicit retry after confirmed cleanup clears the old cleanup-required flag', async t => {
  const f = await fixture(t, configuration({solo: true}));
  const initial = await f.runtime(async () => ({exitCode: 1, stderr: 'Fixture failure'})).run(['run', '--request-file', f.requestPath]);
  initial.cleanupRequired = true;
  // The operator has already checked cleanup and removed the old lock. This
  // fixture has no CLI process, so it never stops any process to retry.
  await writeFile(path.join(f.root, '.workflow/runs', initial.id, 'state.json'), JSON.stringify(initial), 'utf8');
  const resumed = await f.runtime(async () => reply(result())).run(['resume', initial.id, '--retry']);
  assert.equal(resumed.status, 'completed');
  assert.equal(Boolean(resumed.cleanupRequired), false);
  await assert.rejects(readFile(path.join(f.root, '.workflow/run.lock'), 'utf8'), {code: 'ENOENT'});
});
