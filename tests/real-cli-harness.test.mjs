import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repairResumeChain } from '../tools/real-cli/resume-chain.mjs';
import { parseTemplateDraft, addTemplateToSource } from '../tools/real-cli/draft-web.mjs';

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
    assert.deepEqual(copy.validateTemplates(copy.STAGE1_TEMPLATES), []);
    assert.throws(() => addTemplateToSource('export const OTHER=1;', parseTemplateDraft(DRAFT)), /STAGE1_TEMPLATES line not found/);
    // A draft with a shipped id takes that template's place, keeping the order.
    const revised = path.join(tmp, 'revised.mjs');
    const first = site.STAGE1_TEMPLATES[0].id;
    fs.writeFileSync(revised, addTemplateToSource(fs.readFileSync(path.join(web, 'stage1-templates.mjs'), 'utf8'), parseTemplateDraft(DRAFT, { id: first })));
    const swapped = await import(pathToFileURL(revised).href);
    assert.deepEqual(swapped.STAGE1_TEMPLATES.map(t => t.id), site.STAGE1_TEMPLATES.map(t => t.id));
    assert.equal(swapped.STAGE1_TEMPLATES[0].name, '초안 아홉');
    assert.deepEqual(swapped.validateTemplates(swapped.STAGE1_TEMPLATES), []);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
