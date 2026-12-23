import test from 'node:test';
import assert from 'node:assert/strict';
import { repairResumeChain } from '../tools/real-cli/resume-chain.mjs';
import { turnUsage, usageLine } from '../tools/real-cli/usage.mjs';

const line = (type, uuid, parentUuid) => JSON.stringify({ type, uuid, parentUuid });
const chainFromLast = lines => {
  const objs = lines.map(l => { try { return JSON.parse(l); } catch { return null; } });
  const by = new Map(objs.filter(o => o && o.uuid).map(o => [o.uuid, o]));
  const out = []; let cur = objs.filter(o => o && o.uuid).at(-1);
  while (cur) { assert.ok(!out.includes(cur.uuid), 'no cycle'); out.push(cur.uuid); cur = by.get(cur.parentUuid); }
  return out;
};

test('resume chain: a reply whose parent was written after it is moved behind that parent, without a cycle', () => {
  const lines = [line('user', 'u1', null), line('attachment', 'a1', 'u1'), line('assistant', 'r', 't1'), 'not json', line('attachment', 't1', 'a1')];
  const { lines: out, result } = repairResumeChain(lines);
  assert.equal(result, 'patched');
  assert.deepEqual(chainFromLast(out), ['r', 't1', 'a1', 'u1']);
  assert.ok(out.includes('not json'));
});

test('resume chain: a last line on another branch is hung under the reply', () => {
  const { lines: out, result } = repairResumeChain([line('user', 'u1', null), line('assistant', 'r', 'u1'), line('attachment', 'x', 'u1')]);
  assert.equal(result, 'patched');
  assert.deepEqual(chainFromLast(out), ['x', 'r', 'u1']);
});

test('resume chain: a chain that already passes through the reply is left alone', () => {
  const lines = [line('user', 'u1', null), line('assistant', 'r', 'u1'), line('attachment', 'p', 'r')];
  assert.deepEqual(repairResumeChain(lines), { lines, result: 'ok' });
});

test('resume chain: cyclic input and a two-way split after the reply are left unpatched', () => {
  const cyclic = [line('user', 'u1', null), line('assistant', 'r', 't'), line('attachment', 't', 'r')];
  assert.deepEqual(repairResumeChain(cyclic), { lines: cyclic, result: 'unpatched' });
  const split = [line('user', 'u1', null), line('assistant', 'r', 'u1'), line('attachment', 'x1', 'u1'), line('attachment', 'x2', 'u1')];
  assert.deepEqual(repairResumeChain(split), { lines: split, result: 'unpatched' });
});

test('turn usage: Claude Code counts every model of its result object, Codex the turns it completed, cached input apart', () => {
  const claude = JSON.stringify({ type: 'result', total_cost_usd: 0.125, result: 'ok', modelUsage: {
    big: { inputTokens: 10, cacheCreationInputTokens: 90, cacheReadInputTokens: 1000, outputTokens: 50 },
    small: { inputTokens: 1, outputTokens: 2 } } });
  const want = { costUsd: 0.125, models: { big: { input: 100, cached: 1000, output: 50 }, small: { input: 1, cached: 0, output: 2 } } };
  assert.deepEqual(turnUsage('claude', claude), want);
  assert.deepEqual(turnUsage('claude', 'a warning line\n' + claude + '\n'), want);
  const codex = ['Reading additional input from stdin...', '{"type":"thread.started","thread_id":"t"}',
    '{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":60,"output_tokens":7}}'].join('\n');
  assert.deepEqual(turnUsage('codex', codex), { costUsd: null, models: { codex: { input: 40, cached: 60, output: 7 } } });
  for (const cli of ['claude', 'codex']) assert.equal(turnUsage(cli, 'Error: not logged in'), null);
  assert.equal(usageLine(192_400, turnUsage('claude', claude)), '3m12s, conversation so far: $0.13, big in 100 cached 1000 out 50, small in 1 cached 0 out 2');
  assert.equal(usageLine(59_600, null), '1m00s');
});
