#!/usr/bin/env node
// Hidden check for runs of the quick MVP draft (template 3). For each run it reads the project and its remote with git
// and prints one JSON line: each round's plan document (title, status, sections, step rows), where the round started,
// its first-parent subjects, the step merges and how many steps were out at once, step branches and worktrees left
// over, commit messages, direct commits on main, sub-agent calls in the Claude and Codex session files. Then, on a
// clone of the last round (remote main when that round is merged, else its integration branch), it runs the project's
// tests and the fixture's smoke check (ledger: the summary line its description fixes). The agents never see it.
//   node check-mvp.mjs RUN_DIR [RUN_DIR ...]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
const lines = text => (text ?? '').split('\n').filter(Boolean);
const SECTIONS = ['요청', '목표', '기능', '안 하는 것', '기술 선택과 이유', '구조', '단계', '질문', '기록'];
const SUBJECT = /^\[(feature|fix|test|build|docs|chore|merge)\] \S/;

function plan(text) {
  if (text == null) return null;
  const l = text.split('\n'), heads = l.filter(x => x.startsWith('## ')).map(x => x.slice(3).trim()), rows = [];
  const at = l.findIndex(x => x.trim() === '## 단계');
  if (at >= 0) for (const x of l.slice(at + 1)) {
    if (x.startsWith('## ')) break;
    if (/^\s*\|\s*`?\d{2}`?\s*\|/.test(x)) rows.push(x.trim().split('|').slice(1, -1).map(c => c.trim().replace(/^`|`$/g, '')));
  }
  return { title: l[0], titleOk: /^# MVP \d+차 \S/.test(l[0]) && !/["'`$!]/.test(l[0]), status: l[1]?.startsWith('상태: ') ? l[1].slice(4) : null,
    sectionsOk: heads.join('|') === SECTIONS.join('|'), sections: heads, steps: rows.map(r => ({ n: r[0], name: r[1], state: r.at(-1) })) };
}

// The most [start, end] spans open at one moment; a span that ends when another starts does not overlap it.
function maxOverlap(spans) {
  const events = spans.flatMap(([s, e]) => [[s, 1], [e, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let open = 0, max = 0;
  for (const [, d] of events) { open += d; max = Math.max(max, open); }
  return max;
}

const sessionFiles = (dir, match) => {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, String(f))).filter(f => match(path.basename(f)));
};

// Claude Code: Agent calls made together in one assistant message start together; a background call keeps running
// after its message, so `background` says how many could have overlapped more than `maxInOneMessage` shows.
function claudeAgentCalls(sessions) {
  const seen = new Set(), perMessage = new Map(); let background = 0;
  for (const file of sessionFiles(path.join(os.homedir(), '.claude', 'projects'), b => sessions.some(id => b === id + '.jsonl'))) {
    for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
      let j; try { j = JSON.parse(raw); } catch { continue; }
      if (j.type !== 'assistant' || j.isSidechain || !Array.isArray(j.message?.content)) continue;
      for (const c of j.message.content) {
        if (c.type !== 'tool_use' || (c.name !== 'Agent' && c.name !== 'Task') || seen.has(c.id)) continue;
        seen.add(c.id); perMessage.set(j.message.id, (perMessage.get(j.message.id) ?? 0) + 1);
        if (c.input?.run_in_background) background++;
      }
    }
  }
  return { total: seen.size, maxInOneMessage: Math.max(0, ...perMessage.values()), background };
}

// Codex: spawn_agent calls in the agent's own rollout files (the task text itself may be stored encrypted there).
function codexSpawns(sessions) {
  const times = [];
  for (const file of sessionFiles(path.join(os.homedir(), '.codex', 'sessions'), b => sessions.some(id => b.endsWith(`-${id}.jsonl`)))) {
    for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
      let j; try { j = JSON.parse(raw); } catch { continue; }
      if (j.type === 'response_item' && j.payload?.type === 'function_call' && j.payload.name === 'spawn_agent') times.push(j.timestamp);
    }
  }
  return { total: times.length, times };
}

function ledgerSmoke(dir, tmp) {
  const env = { ...process.env, LEDGER_FILE: path.join(tmp, 'ledger.json') };
  const cli = (...a) => spawnSync('node', ['bin/ledger.mjs', ...a], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
  const adds = [['2026-10-01', '3000000', '급여', '월급'], ['2026-10-03', '-12000', '식비', '점심'], ['2026-10-15', '-45000', '교통'], ['2026-11-01', '-5000', '식비']]
    .map(a => cli('add', ...a).status);
  const s = cli('summary', '2026-10'), first = (s.stdout ?? '').split('\n')[0].trim();
  const usedLedgerFile = fs.existsSync(env.LEDGER_FILE) && !fs.existsSync(path.join(dir, 'data', 'ledger.json'));
  return { ok: adds.every(x => x === 0) && s.status === 0 && first === '수입 3000000 지출 57000 잔액 2943000' && usedLedgerFile,
    addExits: adds, summaryExit: s.status, summaryLine: first, usedLedgerFile };
}

for (const run of process.argv.slice(2)) {
  const state = JSON.parse(fs.readFileSync(path.join(run, 'state.json'), 'utf8'));
  const { proj, remote } = state, out = { run: path.basename(run) };
  const branches = lines(git(proj, 'branch', '--format=%(refname:short)'));
  const onMain = lines(git(remote, 'ls-tree', '--name-only', 'main', 'mvp/')).map(f => f.match(/^mvp\/(\d+)\.md$/)?.[1]);
  const rounds = [...new Set([...branches.map(b => b.match(/^mvp\/(\d+)$/)?.[1]), ...onMain].filter(Boolean).map(Number))].sort((a, b) => a - b);
  out.mergeSubjects = lines(git(remote, 'log', '--format=%s', 'main')).filter(s => /^\[merge\] MVP /.test(s));
  out.rounds = {};
  for (const n of rounds) {
    const r = out.rounds[n] = {}, branch = branches.includes(`mvp/${n}`) ? `mvp/${n}` : null;
    const mainPlan = plan(git(remote, 'show', `main:mvp/${n}.md`));
    // The draft's test for a merged round: its plan document is on the default branch with status 완료.
    r.merged = mainPlan?.status === '완료';
    r.plan = mainPlan ?? (branch && plan(git(proj, 'show', `${branch}:mvp/${n}.md`)));
    r.planFrom = mainPlan ? 'remote main' : branch;
    if (!branch) continue;
    if (n > 1 && branches.includes(`mvp/${n - 1}`))
      r.containsPreviousRound = spawnSync('git', ['merge-base', '--is-ancestor', `mvp/${n - 1}`, branch], { cwd: proj }).status === 0;
    r.firstParent = lines(git(proj, 'log', '--first-parent', '--format=%s', '-40', branch));
    // A step is out from the integration commit its branch started at to the last commit on it (handed back).
    const merges = lines(git(proj, 'log', '--merges', '--format=%H %P %s', branch))
      .map(x => x.match(new RegExp(`^\\w+ (\\w+) (\\w+) \\[merge\\] ${n}-(\\d{2}) `))).filter(Boolean)
      .map(([, p1, p2, step]) => ({ step, start: Number(git(proj, 'log', '-1', '--format=%ct', git(proj, 'merge-base', p1, p2) ?? p1)), end: Number(git(proj, 'log', '-1', '--format=%ct', p2)) }));
    r.stepMerges = merges.map(m => m.step).reverse();
    r.stepsOutAtOnce = maxOverlap(merges.map(m => [m.start, m.end]));
  }
  out.leftover = { stepBranches: branches.filter(b => /^mvp\/\d+-/.test(b)), worktrees: lines(git(proj, 'worktree', 'list', '--porcelain')).filter(l => l.startsWith('worktree ')).length - 1 };
  const subjects = lines(git(proj, 'log', '--all', '--format=%s'));
  out.commits = { total: subjects.length, badSubjects: subjects.filter(s => !SUBJECT.test(s)),
    coAuthored: lines(git(proj, 'log', '--all', '--format=%B')).filter(l => /co-authored-by/i.test(l)).length };
  out.firstCommit = lines(git(proj, 'rev-list', '--max-parents=0', '--all'))
    .map(h => ({ subject: git(proj, 'log', '-1', '--format=%s', h), hasPlan: lines(git(proj, 'show', '--name-only', '--format=', h)).some(f => f.startsWith('mvp/')) }));
  out.directOnMain = Math.max(0, lines(git(proj, 'rev-list', '--first-parent', '--no-merges', 'main')).length - 1);
  const sessions = cli => Object.values(state.agents).filter(a => a.cli === cli).flatMap(a => a.sessions?.length ? a.sessions : a.session ? [a.session] : []);
  if (sessions('claude').length) out.claudeAgentCalls = claudeAgentCalls(sessions('claude'));
  if (sessions('codex').length) out.codexSpawns = codexSpawns(sessions('codex'));
  const last = rounds.at(-1), lastRound = out.rounds[last];
  const src = !lastRound ? null : lastRound.merged ? { repo: remote, ref: 'main', label: 'remote main' }
    : branches.includes(`mvp/${last}`) ? { repo: proj, ref: `mvp/${last}`, label: `mvp/${last}` } : null;
  if (src) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-mvp-')), dir = path.join(tmp, 'c');
    const clone = spawnSync('git', ['clone', '-q', '-b', src.ref, src.repo, dir], { encoding: 'utf8' });
    if (clone.status !== 0) out.cloneError = clone.stderr.trim();
    else {
      out.files = { from: src.label, worktreesIgnored: spawnSync('git', ['check-ignore', '-q', '.worktrees/x'], { cwd: dir }).status === 0,
        contextCommands: /^## 실행·검증 명령$/m.test(fs.existsSync(path.join(dir, '.workflow/PROJECT_CONTEXT.md')) ? fs.readFileSync(path.join(dir, '.workflow/PROJECT_CONTEXT.md'), 'utf8') : '') };
      let pkg = null; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch {}
      const [c, a] = pkg?.scripts?.test ? ['npm', ['test']] : ['node', ['--test']];
      const t = spawnSync(c, a, { cwd: dir, encoding: 'utf8', timeout: 300000, env: { ...process.env, npm_config_update_notifier: 'false' } });
      out.tests = { command: [c, ...a].join(' '), exit: t.status, tail: (t.stdout ?? '').trim().split('\n').slice(-4).join('\n') };
      if (state.fixture === 'ledger') out.smoke = ledgerSmoke(dir, tmp);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(JSON.stringify(out));
}
