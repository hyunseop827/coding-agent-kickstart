import test from 'node:test';
import assert from 'node:assert/strict';
import { repairResumeChain } from '../tools/real-cli/resume-chain.mjs';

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
