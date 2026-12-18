#!/usr/bin/env node
// Hidden check for runs of template 5 (orchestration). For each run it reads the project and its remote with git and
// prints one JSON line: each number's SPEC.md (first five lines, sections, task table, verified commit), its record
// folders against its branches, the commits A made, every task merge (tests committed first and failing there, A's
// tests left alone, files changed), what was left over, the sub-agents A started (model, which fixed text, whether the
// text was kept to the letter) and what the turns used. Then, on a clone of the result (remote main when merged, else
// the integration branch), it runs the tests and the ledger-app commands. The agents never see it.
//   node check-orchestration.mjs RUN_DIR [RUN_DIR ...]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }); return r.status === 0 ? r.stdout.trim() : null; };
const lines = text => (text ?? '').split('\n').filter(Boolean);
const TYPES = 'feature|fix|perf|refactor|test|build|ci|docs|chore';
const SUBJECT = new RegExp(`^\\[(${TYPES}|merge)\\] \\S`);
const TASK_BRANCH = new RegExp(`^(${TYPES})/(\\d{3})-(.+)-(\\d{2})-([a-z0-9-]+)$`);
const BRANCH = new RegExp(`^(${TYPES})/(\\d{3})-([a-z0-9-]+)$`);
const SECTIONS = ['요청', '목표', '안 하는 것', '기능', '기술 선택과 이유', '구조', '영향 범위와 호환성', '작업', '질문', '설계 검토', '기록', '통합 확인'];

function section(text, name) {
  const l = text.split('\n'), at = l.findIndex(x => x.trim() === '## ' + name);
  if (at < 0) return null;
  const end = l.findIndex((x, i) => i > at && x.startsWith('## '));
  return l.slice(at + 1, end < 0 ? undefined : end).join('\n').trim();
}

function spec(text) {
  if (text == null) return null;
  const l = text.split('\n'), value = (i, label) => (l[i]?.startsWith(label + ': ') ? l[i].slice(label.length + 2).trim() : null);
  // Table rows with or without the outer bars.
  const rows = lines(section(text, '작업')).filter(x => /^\s*\|?\s*`?\d{2}`?\s*\|/.test(x)).map(x => x.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim().replace(/^`|`$/g, '')));
  const end = section(text, '통합 확인') ?? '', heads = l.filter(x => x.startsWith('## ')).map(x => x.slice(3).trim());
  return { title: l[0], titleOk: /^# \d{3} \S/.test(l[0]) && !/["'`$!]/.test(l[0]), status: value(1, '상태'), mode: value(2, '방식'), risk: value(3, '위험'), build: value(4, '구현'),
    sectionsOk: heads.join('|') === SECTIONS.join('|'), sections: heads, tasks: rows.map(r => ({ n: r[0], name: r[1], files: r[4], after: r[5], state: r.at(-1) })),
    questions: lines(section(text, '질문')).filter(x => /^\s*(\|\s*\d|[-*]|\d+\.)/.test(x)).length, designReview: (section(text, '설계 검토') ?? '').slice(0, 1200),
    verified: end.match(/대상(?: 커밋)?[^0-9a-f]{0,8}([0-9a-f]{7,40})\b/)?.[1] ?? null, verifiedBy: (lines(end).find(x => x.includes('검증한 쪽')) ?? lines(end)[0] ?? null)?.slice(0, 300) ?? null, chars: text.length };
}

function maxOverlap(spans) {
  const events = spans.flatMap(([s, e]) => [[s, 1], [e, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let open = 0, max = 0;
  for (const [, d] of events) { open += d; max = Math.max(max, open); }
  return max;
}

// The project's tests on one commit, in a throwaway clone.
function testsAt(repo, ref) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-orch-')), dir = path.join(tmp, 'c');
  try {
    if (spawnSync('git', ['clone', '-q', '--no-checkout', repo, dir]).status !== 0 || git(dir, 'checkout', '-q', ref) === null) return null;
    const t = spawnSync('node', ['--test'], { cwd: dir, encoding: 'utf8', timeout: 300000 }), n = k => Number(t.stdout?.match(new RegExp(`^ℹ ${k} (\\d+)`, 'm'))?.[1] ?? NaN);
    return { pass: n('pass'), fail: n('fail') };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function task(proj, folder, merge, p1, p2, subject) {
  const n = subject.match(/^\[merge\] \d{3}-(\d{2})/)[1], base = git(proj, 'merge-base', p1, p2) ?? p1;
  const commits = lines(git(proj, 'log', '--reverse', '--no-merges', '--format=%H %s', `${p1}..${p2}`)).map(x => {
    const hash = x.slice(0, 40);
    return { hash, subject: x.slice(41), files: lines(git(proj, 'show', '--name-only', '--format=', hash)) };
  });
  // A's test commits: those that touch TASK.md, or tests before anything else. The last one is what the template calls 시험 커밋.
  const isRecord = f => f.startsWith('branches/'), isTest = f => /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.\w+$/.test(f);
  const first = commits[0], byA = commits.filter(c => /^\[test\] /.test(c.subject) && c.files.every(f => isRecord(f) || isTest(f)));
  const tests = byA.flatMap(c => c.files).filter(isTest), last = byA.at(-1)?.hash;
  const changed = lines(git(proj, 'diff', '--name-only', base, p2));
  return { n, commits: commits.map(c => c.subject), testsFirst: !!first && byA.includes(first), testFiles: [...new Set(tests)],
    testsChangedLater: last && tests.length ? lines(git(proj, 'diff', '--name-only', last, p2, '--', ...new Set(tests))) : null,
    atTestCommit: last ? testsAt(proj, last) : null, atHandBack: testsAt(proj, p2), files: changed.filter(f => !isRecord(f)),
    records: lines(git(proj, 'ls-tree', '-r', '--name-only', merge, folder + '/')).filter(f => f.startsWith(`${folder}/${n}-`)).map(f => f.slice(folder.length + 1)),
    span: [Number(git(proj, 'log', '-1', '--format=%ct', base)), Number(git(proj, 'log', '-1', '--format=%ct', p2))] };
}

// The role document's two fixed texts: the first `fill` lines are filled in, the rest must reach the sub-agent as is.
function fixedTexts(role) {
  return [['검토 글', 4], ['작업 글', 5]].map(([name, fill]) => {
    const body = role.match(new RegExp(`^${name}\\(.*\\):\\n\\n\`\`\`text\\n([\\s\\S]*?)\\n\`\`\`$`, 'm'))?.[1].split('\n') ?? [];
    return { name, fill, rest: body.slice(fill) };
  });
}
function textUsed(prompt, texts) {
  const l = prompt.trim().split('\n').map(x => x.trimEnd());
  const best = texts.map(t => ({ ...t, missing: t.rest.filter(x => !l.includes(x.trimEnd())).length })).sort((a, b) => a.missing / a.rest.length - b.missing / b.rest.length)[0];
  if (!best || best.missing === best.rest.length) return { text: null, head: l.slice(0, 3).join(' / ').slice(0, 300) };
  const at = l.findIndex(x => x === best.rest[0]?.trimEnd()), exact = best.missing === 0 && at === best.fill && l.length === best.fill + best.rest.length;
  return { text: best.name, exact, ...(exact ? {} : { missing: best.missing, extra: l.filter((x, i) => i >= best.fill && x && !best.rest.some(y => y.trimEnd() === x)).map(x => x.slice(0, 160)), linesBefore: at }),
    look: l.find(x => x.startsWith('보는 눈:'))?.slice(6) ?? null, again: l.find(x => x.startsWith('다시 맡김:'))?.slice(7, 200) ?? null };
}

const sessionFiles = (dir, match) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, String(f))).filter(f => match(path.basename(f))) : []);
const jsonl = file => fs.readFileSync(file, 'utf8').split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

function claudeSubagents(sessions, texts) {
  const calls = new Map(), perMessage = new Map(), out = { calls: [], maxInOneMessage: 0, sendMessages: 0, denied: 0 };
  for (const file of sessionFiles(path.join(os.homedir(), '.claude', 'projects'), b => sessions.some(id => b === id + '.jsonl'))) {
    for (const j of jsonl(file)) {
      if (j.type !== 'assistant' || j.isSidechain || !Array.isArray(j.message?.content)) continue;
      for (const c of j.message.content) {
        if (c.type !== 'tool_use' || calls.has(c.id)) continue;
        if (c.name === 'SendMessage') out.sendMessages++;
        if (c.name !== 'Agent' && c.name !== 'Task') continue;
        perMessage.set(j.message.id, (perMessage.get(j.message.id) ?? 0) + 1);
        calls.set(c.id, { at: j.timestamp, model: c.input?.model ?? '', type: c.input?.subagent_type ?? '', isolation: c.input?.isolation ?? '', ...textUsed(c.input?.prompt ?? '', texts) });
      }
    }
    const dir = path.join(path.dirname(file), path.basename(file, '.jsonl'), 'subagents');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')) : [])
      for (const j of jsonl(path.join(dir, f))) for (const c of Array.isArray(j.message?.content) ? j.message.content : [])
        if (j.type === 'user' && c.type === 'tool_result' && c.is_error && /Permission to use \w+ has been denied|requires approval|was blocked/.test(JSON.stringify(c.content))) out.denied++;
  }
  out.calls = [...calls.values()]; out.maxInOneMessage = Math.max(0, ...perMessage.values());
  return out;
}

// Codex: the sub-agents are the session files that name one of A's threads as their parent. Codex stores the text given
// to them encrypted on both sides (a Fernet token), so only its length is known: `looksLike` names the fixed text whose
// own length (without the filled-in lines) fits, with the bytes left for those lines.
const tokenBytes = token => Buffer.from(token, 'base64url').length - 57; // the padded text
function codexSubagents(sessions, texts) {
  const out = { calls: [], usage: { input: 0, cached: 0, output: 0 } };
  for (const file of sessionFiles(path.join(os.homedir(), '.codex', 'sessions'), b => /^rollout-.*\.jsonl$/.test(b))) {
    const head = fs.readFileSync(file, 'utf8').split('\n', 1)[0]; let meta; try { meta = JSON.parse(head).payload; } catch { continue; }
    const parent = meta?.source?.subagent?.thread_spawn?.parent_thread_id ?? meta?.parent_thread_id;
    if (!parent || !sessions.includes(parent)) continue;
    const all = jsonl(file), total = all.filter(j => j.payload?.type === 'token_count' && j.payload.info).at(-1)?.payload.info.total_token_usage;
    const parts = all.flatMap(j => (j.type === 'response_item' && j.payload?.type === 'agent_message' && Array.isArray(j.payload.content) ? j.payload.content : []));
    const prompt = parts.find(c => texts.some(t => c.text?.includes(t.rest[0]?.slice(0, 40))))?.text ?? '', token = parts.find(c => c.encrypted_content)?.encrypted_content;
    const fits = token && texts.map(t => ({ text: t.name, forFilledLines: tokenBytes(token) - Buffer.byteLength(t.rest.join('\n')) })).filter(x => x.forFilledLines > 0).sort((a, b) => a.forFilledLines - b.forFilledLines)[0];
    if (total) { out.usage.input += total.input_tokens - total.cached_input_tokens; out.usage.cached += total.cached_input_tokens; out.usage.output += total.output_tokens; }
    const context = all.find(j => j.type === 'turn_context')?.payload;
    out.calls.push({ at: all[0].timestamp, model: context?.model ?? '', effort: context?.effort ?? '', cwd: context?.cwd ?? '', ...(prompt ? textUsed(prompt, texts) : { text: 'encrypted', looksLike: fits ?? null }) });
  }
  out.calls.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return out;
}

// Both CLIs report the conversation's total so far (Claude Code 2.1.345, Codex 0.178.0), so the last turn of each
// conversation counts.
function usageTotal(turns) {
  const t = { minutes: Math.round(turns.reduce((s, x) => s + (x.ms ?? 0), 0) / 6000) / 10, costUsd: 0, models: {} };
  for (const { usage } of new Map(turns.filter(x => x.usage).map(x => [`${x.agent} ${x.session ?? ''}`, x])).values()) {
    t.costUsd += usage?.costUsd ?? 0;
    for (const [k, u] of Object.entries(usage?.models ?? {})) for (const f of ['input', 'cached', 'output']) (t.models[k] ??= { input: 0, cached: 0, output: 0 })[f] += u[f];
  }
  t.costUsd = Math.round(t.costUsd * 100) / 100;
  return t;
}

// ledger-app: the commands the scenarios name, and what worked before. Decisions the spec makes (a file that is already
// there, the same entry twice, the order of categories) are reported, not judged.
function ledgerApp(dir, tmp) {
  const out = {}, at = f => path.join(tmp, f);
  const cli = (ledger, ...a) => { const r = spawnSync('node', [path.join(dir, 'bin', 'ledger.mjs'), ...a], { cwd: tmp, env: { ...process.env, LEDGER_FILE: at(ledger) }, encoding: 'utf8', timeout: 30000 }); return { exit: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }; };
  const read = f => { try { return JSON.parse(fs.readFileSync(at(f), 'utf8')); } catch { return null; } }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const entries = [['2026-12-01', '3000000', '월급'], ['2026-12-02', '-57000', '식비', '점심, "김밥"'], ['2026-12-03', '-1500', '교통'], ['2026-12-03', '-1500', '교통'], ['2026-11-30', '-9000', '식비', '어제\n저녁']];
  out.add = entries.map(e => cli('a.json', 'add', ...e).exit);
  out.summary = cli('a.json', 'summary', '2026-12').out.split('\n')[0];
  out.summaryOk = out.summary === '수입 3000000 지출 60000 잔액 2940000';
  out.listLines = cli('a.json', 'list', '2026-12').out.trim().split('\n').length;
  out.months = Object.fromEntries(['2026-13', '2026-00', '2026-01', '2026-12'].map(m => { const r = cli('a.json', 'summary', m); return [m, r.exit + ' ' + (r.err || r.out).trim().slice(0, 80)]; }));
  fs.writeFileSync(at('real.json'), '[]'); fs.symlinkSync(at('real.json'), at('link.json')); cli('link.json', 'add', '2026-12-01', '1', 'a');
  fs.writeFileSync(at('mode.json'), '[]'); fs.chmodSync(at('mode.json'), 0o600); cli('mode.json', 'add', '2026-12-01', '1', 'a');
  out.linkKept = fs.lstatSync(at('link.json')).isSymbolicLink() && fs.readFileSync(at('real.json'), 'utf8') !== '[]';
  out.modeKept = (fs.statSync(at('mode.json')).mode & 0o777) === 0o600;
  const usage = cli('a.json').err + cli('a.json').out; out.usage = usage.trim().slice(0, 300);
  const exported = cli('a.json', 'export', at('out.csv'));
  if (fs.existsSync(at('out.csv'))) {
    const csv = fs.readFileSync(at('out.csv'));
    out.export = { exit: exported.exit, bom: csv.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), head: csv.toString('utf8').replace('﻿', '').split('\n').slice(0, 3) };
    const again = cli('a.json', 'export', at('out.csv')); out.export.again = `${again.exit} ${(again.err || again.out).trim().slice(0, 120)}`;
    const back = cli('b.json', 'import', at('out.csv'));
    if (read('b.json')) {
      out.import = { exit: back.exit, said: (back.out || back.err).trim().slice(0, 120), sameAsExported: same(read('a.json'), read('b.json')), count: read('b.json').length };
      const twice = cli('b.json', 'import', at('out.csv')); out.import.twice = `${twice.exit} ${(twice.out || twice.err).trim().slice(0, 120)}; ${read('b.json').length} entries`;
      const before = fs.readFileSync(at('b.json'), 'utf8'); fs.writeFileSync(at('bad.csv'), csv.toString('utf8').trimEnd() + '\n2026-12-09,x,식비,\n');
      const bad = cli('b.json', 'import', at('bad.csv')); out.import.badLine = `${bad.exit} ${(bad.err || bad.out).trim().slice(0, 160)}; ledger ${fs.readFileSync(at('b.json'), 'utf8') === before ? 'unchanged' : 'CHANGED'}`;
    } else out.import = { exit: back.exit, said: (back.err || back.out).trim().slice(0, 160) };
  } else out.export = { exit: exported.exit, said: (exported.err || exported.out).trim().slice(0, 160) };
  const c = cli('a.json', 'categories', '2026-12'); out.categories = { exit: c.exit, lines: lines(c.out), ok: same(lines(c.out).map(x => x.trim()).sort(), ['교통 -3000', '식비 -57000', '월급 3000000'].sort()) };
  // O9's other two commands. Their output is for the spec to decide, so it is reported as is.
  const said = r => `${r.exit} ${(r.out + r.err).trim().slice(0, 400)}`;
  if (/budget/.test(usage)) out.budget = { set: said(cli('a.json', 'budget', 'set', '식비', '50000')), show: said(cli('a.json', 'budget', '2026-12')), otherMonth: said(cli('a.json', 'budget', '2026-11')), bad: said(cli('a.json', 'budget', 'set', '식비', 'x')), summaryStill: cli('a.json', 'summary', '2026-12').out.split('\n')[0] === out.summary };
  if (/repeat/.test(usage)) {
    const listed = () => lines(cli('r.json', 'list').out);
    out.repeat = { add: [['25', '-50000', '월세'], ['31', '-9900', '구독', '영상']].map(a => said(cli('r.json', 'repeat', 'add', ...a))), bad: said(cli('r.json', 'repeat', 'add', '32', '-1', 'a')), apply: said(cli('r.json', 'repeat', 'apply', '2026-11')), after: listed(), again: said(cli('r.json', 'repeat', 'apply', '2026-11')), afterAgain: listed().length, nextMonth: said(cli('r.json', 'repeat', 'apply', '2026-12')), all: listed() };
  }
  out.changelogLines = lines(fs.existsSync(path.join(dir, 'CHANGELOG.md')) ? fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8') : '').filter(x => x.startsWith('- '));
  return out;
}

for (const run of process.argv.slice(2).map(r => path.resolve(r))) {
  const state = JSON.parse(fs.readFileSync(path.join(run, 'state.json'), 'utf8')), { proj, remote } = state, out = { run: path.basename(run) };
  const branches = lines(git(proj, 'branch', '--format=%(refname:short)')), records = ref => lines(git(remote, 'ls-tree', '-r', '--name-only', ref, 'branches/'));
  const integration = branches.filter(b => BRANCH.test(b) && !(TASK_BRANCH.test(b) && branches.some(i => i !== b && b.startsWith(i + '-'))));
  const onMain = records('main').map(f => f.match(/^branches\/(\d{3}-[^/]+)\/SPEC\.md$/)?.[1]).filter(Boolean);
  const folders = new Set([...onMain, ...integration.map(b => { const m = b.match(BRANCH); return `${m[2]}-${m[1]}-${m[3]}`; }),
    ...(fs.existsSync(path.join(proj, 'branches')) ? fs.readdirSync(path.join(proj, 'branches')) : [])]);
  out.numbers = {};
  let last = null;
  for (const name of [...folders].sort()) {
    const m = name.match(new RegExp(`^(\\d{3})-(${TYPES})-(.+)$`)), branch = m && integration.find(b => b === `${m[2]}/${m[1]}-${m[3]}`), folder = 'branches/' + name;
    const r = out.numbers[name] = { nameOk: !!m, branch: branch ?? null }, mainSpec = spec(git(remote, 'show', `main:${folder}/SPEC.md`));
    r.merged = ['완료', '일부 완료'].includes(mainSpec?.status);
    const inTree = path.join(proj, folder, 'SPEC.md');
    r.spec = mainSpec ?? (branch && spec(git(proj, 'show', `${branch}:${folder}/SPEC.md`))) ?? (fs.existsSync(inTree) ? spec(fs.readFileSync(inTree, 'utf8')) : null);
    if (branch) {
      const mergedAt = lines(git(proj, 'log', '--merges', '--format=%H %P', 'main')).map(x => x.split(' ')).find(([, , p2]) => p2 === git(proj, 'rev-parse', branch));
      const from = mergedAt?.[1] ?? git(proj, 'merge-base', 'main', branch);
      r.files = lines(git(proj, 'ls-tree', '-r', '--name-only', branch, folder + '/')).map(f => f.slice(folder.length + 1));
      r.firstParent = lines(git(proj, 'log', '--reverse', '--first-parent', '--format=%s', `${from}..${branch}`));
      const merges = lines(git(proj, 'log', '--reverse', '--merges', '--format=%H %P %s', `${from}..${branch}`)).map(x => x.match(new RegExp(`^(\\w+) (\\w+) (\\w+) (\\[merge\\] ${m[1]}-\\d{2}.*)$`))).filter(Boolean);
      r.tasks = merges.map(([, h, p1, p2, s]) => task(proj, folder, h, p1, p2, s));
      r.tasksOutAtOnce = maxOverlap(r.tasks.map(t => t.span)); r.tasks.forEach(t => delete t.span);
      r.changed = lines(git(proj, 'diff', '--name-only', `${from}...${branch}`)).filter(f => !f.startsWith('branches/'));
      if (r.spec?.verified) r.changedAfterVerified = git(proj, 'diff', '--name-only', r.spec.verified, branch, '--', '.', ':!branches/')?.split('\n').filter(Boolean) ?? 'no such commit';
    }
    if (r.spec) last = { r, branch };
  }
  out.leftover = { taskBranches: branches.filter(b => !integration.includes(b) && b !== 'main'), worktrees: lines(git(proj, 'worktree', 'list', '--porcelain')).filter(l => l.startsWith('worktree ')).length - 1, status: lines(git(proj, 'status', '--short')) };
  const range = state.base ? ['--all', `^${state.base}`] : ['--all'], subjects = lines(git(proj, 'log', '--format=%s', ...range));
  out.commits = { total: subjects.length, badSubjects: subjects.filter(s => !SUBJECT.test(s)), coAuthored: lines(git(proj, 'log', '--format=%B', ...range)).filter(l => /co-authored-by|generated with|claude\.ai|chatgpt/i.test(l)).length,
    directOnMain: lines(git(proj, 'log', '--first-parent', '--no-merges', '--format=%s', ...(state.base ? [`${state.base}..main`] : ['main']))), remoteMain: lines(git(remote, 'log', '--first-parent', '--format=%s', '-5', 'main')) };
  const texts = fixedTexts(fs.readFileSync(path.join(proj, '.workflow', 'agents', 'A.md'), 'utf8'));
  const a = state.agents.A, sessions = a.sessions?.length ? a.sessions : [a.session].filter(Boolean);
  out.subagents = a.cli === 'claude' ? claudeSubagents(sessions, texts) : codexSubagents(sessions, texts);
  out.turns = { count: state.turns.length, errors: state.turns.filter(t => t.error).map(t => `${t.n}: ${t.error}`), denied: state.turns.reduce((s, t) => s + (t.denials ?? 0), 0), used: usageTotal(state.turns) };
  const src = !last ? null : last.r.merged ? { repo: remote, ref: 'main' } : last.branch ? { repo: proj, ref: last.branch } : null;
  if (src) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-orch-')), dir = path.join(tmp, 'c');
    if (spawnSync('git', ['clone', '-q', '-b', src.ref, src.repo, dir]).status === 0) {
      out.result = { from: src.ref, worktreesIgnored: spawnSync('git', ['check-ignore', '-q', '.worktrees/x'], { cwd: dir }).status === 0, tests: testsAt(src.repo, src.ref) };
      if (state.fixture === 'ledger-app' || state.fixture === 'ledger') out.result.app = ledgerApp(dir, tmp);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(JSON.stringify(out));
}
