import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repairResumeChain } from '../tools/real-cli/resume-chain.mjs';
import { parseTemplateDraft, addTemplateToSource, templateErrors } from '../tools/real-cli/draft-web.mjs';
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

const DRAFT = [
  '# 템플릿 9 (초안)', '', '템플릿 id: `draft-nine`', '템플릿 이름: 초안 아홉', '한 줄 설명: 시험용 초안입니다.', '공통 지침:', '',
  '````markdown', '### 1. 공통', '', '- 하나', '', '````', '',
  '담당 A — 역할 이름: 설계', '담당 A — 역할 문서:', '', '````markdown', 'A는 설계한다.', '', '```text', '고정 글', '```', '````', '',
  '담당 B — 역할 이름: 검증', '담당 B — 역할 문서:', '', '```markdown', 'B는 검증한다.', '```', '',
].join('\n');

test('draft template: fields, fenced blocks of three or more backticks (inner fences kept) and one final newline', () => {
  assert.deepEqual(parseTemplateDraft(DRAFT), {
    id: 'draft-nine', name: '초안 아홉', description: '시험용 초안입니다.', commonInstructions: '### 1. 공통\n\n- 하나\n',
    agents: [{ id: 'A', roleName: '설계', roleDocument: 'A는 설계한다.\n\n```text\n고정 글\n```\n' }, { id: 'B', roleName: '검증', roleDocument: 'B는 검증한다.\n' }],
  });
  assert.equal(parseTemplateDraft(DRAFT.replace(/\n/g, '\r\n'), { id: 'other' }).id, 'other');
  assert.throws(() => parseTemplateDraft(DRAFT.replace('```markdown\nB는', '```text\nB는')), /2 role names but 2 markdown blocks/);
  assert.throws(() => parseTemplateDraft(DRAFT.replace('템플릿 이름: 초안 아홉\n', '')), /no name/);
});

test('draft template: appended to a copy of the site templates, which still validate', async () => {
  const web = path.join(import.meta.dirname, '..', 'web');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-web-'));
  try {
    for (const f of fs.readdirSync(web).filter(f => f.endsWith('.mjs'))) fs.copyFileSync(path.join(web, f), path.join(tmp, f));
    const file = path.join(tmp, 'stage1-templates.mjs');
    fs.writeFileSync(file, addTemplateToSource(fs.readFileSync(file, 'utf8'), parseTemplateDraft(DRAFT)));
    const site = await import('../web/stage1-templates.mjs');
    const copy = await import(pathToFileURL(file).href);
    assert.deepEqual(copy.STAGE1_TEMPLATES.map(t => t.id), [...site.STAGE1_TEMPLATES.map(t => t.id), 'draft-nine']);
    assert.deepEqual(templateErrors(copy.STAGE1_TEMPLATES, copy), []);
    assert.throws(() => addTemplateToSource('export const OTHER=1;', parseTemplateDraft(DRAFT)), /STAGE1_TEMPLATES line not found/);
    // A draft with a shipped id takes that template's place, keeping the order.
    const revised = path.join(tmp, 'revised.mjs');
    const first = site.STAGE1_TEMPLATES[0].id;
    fs.writeFileSync(revised, addTemplateToSource(fs.readFileSync(path.join(web, 'stage1-templates.mjs'), 'utf8'), parseTemplateDraft(DRAFT, { id: first })));
    const swapped = await import(pathToFileURL(revised).href);
    assert.deepEqual(swapped.STAGE1_TEMPLATES.map(t => t.id), site.STAGE1_TEMPLATES.map(t => t.id));
    assert.equal(swapped.STAGE1_TEMPLATES[0].name, '초안 아홉');
    assert.deepEqual(templateErrors(swapped.STAGE1_TEMPLATES, swapped), []);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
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
