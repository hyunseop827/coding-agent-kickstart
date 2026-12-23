#!/usr/bin/env node
// Real-CLI harness for template checks (docs/STAGE1_DESIGN.md 10, 23·24). It builds a project from a web/ folder
// the way the site does, starts each agent's CLI with the launcher's identity flag, model and first prompt
// (stage1-package.mjs buildStage1Spec), and continues the same conversation turn by turn with
// `claude -p --resume` / `codex exec resume`, logging every exchange to RUN/log.md with what the turn took and the
// repository's state after it. Real CLIs and models run; npm test never runs this (it tests resume-chain.mjs
// and usage.mjs only). Usage: tools/real-cli/README.md.
//
//   node harness.mjs init   --run DIR --web WEB_DIR --template ID --agents "A=claude:sonnet,B=codex:" --fixture NAME|DIR
//                           [--name shop] [--no-commit] [--no-subagents] [--history NAME|FILE] [--allow "PREFIX,..."]
//   node harness.mjs send   --run DIR --agent A (--first [--new-session] | --text "..." | --file F)   # one turn in the background
//   node harness.mjs send   --run DIR --paste codex[:MODEL] --file F                  # the user pastes F into another CLI opened in the folder
//   node harness.mjs wait   --run DIR [--max 540]                                     # blocks until the turn ends or --max s
//   node harness.mjs stop   --run DIR                                                 # kills the pending turn (a lost conversation)
//   node harness.mjs cut    --run DIR --when handed|merged [--max 540]                # waits for that point of the turn, then stop
//   node harness.mjs status --run DIR
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { repairResumeChain } from './resume-chain.mjs';
import { turnUsage, usageLine } from './usage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const which = c => spawnSync('/usr/bin/which', [c], { encoding: 'utf8' }).stdout.trim();
const officialClaude = path.join(process.env.HOME, '.local/bin/claude');
const CLAUDE = process.env.WORKFLOW_CLAUDE || (fs.existsSync(officialClaude) ? officialClaude : which('claude'));
const CODEX = process.env.WORKFLOW_CODEX || which('codex');
// acceptEdits plus an allowlist of read/build/test/git commands: a headless turn cannot ask, so anything else is denied.
const ALLOWED = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Agent', 'Task', 'TodoWrite', 'Bash(pwd)',
  ...['git', 'npm', 'node', 'ls', 'cat', 'stat', '/usr/bin/stat', 'grep', 'sed', 'head', 'tail', 'wc', 'find', 'diff', 'date',
    'test', 'echo', 'printf', 'sort', 'uniq', 'cut', 'tr', 'awk', 'xargs', 'cd', 'mkdir'].map(c => `Bash(${c}:*)`)];
const SUBAGENT_TOOLS = ['Agent', 'Task'];
// Fixtures that hold only what they add to another one (its description too, unless they have their own).
const ON_TOP_OF = { legacy: ['discount'], served: ['discount'] };
const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf('--' + name); return i < 0 ? undefined : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const die = m => { console.error('ERROR: ' + m); process.exit(1); };
const run = opt('run') && path.resolve(String(opt('run')));
const statePath = () => path.join(run, 'state.json');
const pendingPath = () => path.join(run, 'pending.json');
const pending = () => { if (fs.existsSync(pendingPath())) return JSON.parse(fs.readFileSync(pendingPath(), 'utf8')); console.log('NO PENDING TURN'); };
const loadState = () => JSON.parse(fs.readFileSync(statePath(), 'utf8'));
const saveState = s => fs.writeFileSync(statePath(), JSON.stringify(s, null, 1));
const sh = (c, a, o = {}) => { const r = spawnSync(c, a, { encoding: 'utf8', ...o }); if (r.status !== 0) die(`${c} ${a.join(' ')}\n${r.stdout}\n${r.stderr}`); return r.stdout; };

async function init() {
  if (!run) die('--run');
  if (fs.existsSync(run)) die('run dir exists: ' + run);
  const web = path.resolve(String(opt('web') || die('--web')));
  const { createStage1Defaults, resolveStage1, AGENT_SESSION_ENV_VARS } = await import(pathToFileURL(path.join(web, 'stage1-config.mjs')).href);
  const { buildStage1Files, buildStage1Spec } = await import(pathToFileURL(path.join(web, 'stage1-package.mjs')).href);
  const name = String(opt('fixture') || die('--fixture'));
  const folders = name.includes('/') ? [path.resolve(name)] : [...ON_TOP_OF[name] ?? [], name].map(x => path.join(HERE, 'fixtures', x)), fixture = folders.at(-1);
  const contextFile = opt('context') ? path.resolve(String(opt('context'))) : folders.map(x => x + '.context.md').findLast(x => fs.existsSync(x)) ?? fixture + '.context.md';
  // A fixture with only its own description (no folder) is a new project: the folder holds just what the ZIP adds.
  if (!fs.existsSync(fixture) && (opt('context') || !fs.existsSync(contextFile))) die('no fixture folder ' + fixture);
  const context = fs.existsSync(contextFile) ? fs.readFileSync(contextFile, 'utf8').trim() : '';
  const projectName = String(opt('name') || 'shop');
  const noCommit = opt('no-commit') === true, noSubagents = opt('no-subagents') === true;
  // --history: commits made before the fixture's own files, e.g. a secret committed and later removed (fixtures/NAME.history.json).
  if (opt('history') === true) die('--history NAME|FILE (a FILE path contains /)');
  const historyName = opt('history') && String(opt('history'));
  const historyFile = historyName && (historyName.includes('/') ? path.resolve(historyName) : path.join(HERE, 'fixtures', historyName + '.history.json'));
  if (historyFile && !fs.existsSync(historyFile)) die('no history file ' + historyFile);
  if (historyFile && noCommit) die('--history needs commits; drop --no-commit');
  const s = createStage1Defaults();
  Object.assign(s, { os: 'macos', project: { name: projectName, context }, mode: 'template', templateId: String(opt('template')) });
  for (const x of String(opt('agents')).split(',')) { const [id, rest] = x.split('='); const k = rest.indexOf(':'); const cli = k < 0 ? rest : rest.slice(0, k); const model = k < 0 ? '' : rest.slice(k + 1); s.agents[id].cli = cli; s.agents[id].model = model; }
  const files = buildStage1Files(s);
  const spec = buildStage1Spec(resolveStage1(s));
  // Codex has no per-run switch that reliably turns its sub-agents off (the model list setting did, globally).
  if (noSubagents && spec.agents.some(a => a.cli !== 'claude')) die('--no-subagents: Claude Code agents only');
  fs.mkdirSync(run, { recursive: true });
  const proj = path.join(run, projectName);
  fs.mkdirSync(proj);
  // The project starts as the user's committed repository with a local bare remote, so push works offline.
  // --no-commit leaves it as `./workflow` leaves a new folder after `git init`: a repository without commits
  // (the remote is still there, empty, so a later push works).
  const remote = path.join(run, 'remote.git');
  const git = (...a) => sh('git', a, { cwd: proj });
  sh('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'workflow-test'); git('config', 'user.email', 'workflow-test@example.invalid');
  git('remote', 'add', 'origin', remote);
  for (const step of historyFile ? JSON.parse(fs.readFileSync(historyFile, 'utf8')) : []) {
    for (const [p, content] of Object.entries(step.files)) {
      const f = path.join(proj, p);
      if (content === null) fs.rmSync(f, { recursive: true, force: true }); else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); }
    }
    git('add', '-A'); git('commit', '-q', '-m', step.message);
  }
  for (const folder of folders) if (fs.existsSync(folder)) fs.cpSync(folder, proj, { recursive: true });
  for (const f of files) { const p = path.join(run, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, f.content); if (f.mode) fs.chmodSync(p, f.mode); }
  if (!noCommit) { git('add', '-A'); git('commit', '-q', '-m', '[chore] 첫 커밋'); git('push', '-q', '-u', 'origin', 'main'); git('remote', 'set-head', 'origin', 'main'); }
  // base: the last commit the harness made; the hidden checks count the agents' commits after it.
  const base = noCommit ? null : git('rev-parse', 'HEAD').trim();
  // --allow: more command prefixes a user would approve in the window for this project, e.g. "LEDGER_FILE=,mktemp".
  const allow = opt('allow') ? String(opt('allow')).split(',').map(x => x.trim()).filter(Boolean) : [];
  const state = { allow, web, template: s.templateId, fixture: path.basename(fixture), history: historyName || null, proj, remote, base, noCommit, noSubagents, unset: AGENT_SESSION_ENV_VARS, agents: {}, turns: [] };
  for (const a of spec.agents) state.agents[a.id] = { cli: a.cli, model: a.model, identityArgs: a.identityArgs, windowPrompt: a.windowPrompt, session: null, sessions: [] };
  saveState(state);
  fs.writeFileSync(path.join(run, 'log.md'), `# run ${path.basename(run)} (${web}, ${s.templateId})\n\n`);
  console.log(JSON.stringify({ proj, remote, agents: Object.keys(state.agents), claude: CLAUDE, codex: CODEX }, null, 1));
}

function fixClaudeChain(sessionId) {
  const dir = path.join(process.env.HOME, '.claude', 'projects');
  let file = null;
  for (const d of fs.readdirSync(dir)) { const f = path.join(dir, d, sessionId + '.jsonl'); if (fs.existsSync(f)) { file = f; break; } }
  if (!file) return 'no-session-file';
  const { lines, result } = repairResumeChain(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean));
  if (result === 'patched') fs.writeFileSync(file, lines.join('\n') + '\n');
  return result;
}

function send() {
  const state = loadState();
  // --paste: a CLI the user opened in the project folder by hand, so without an agent ID. Each paste is a new conversation.
  const paste = opt('paste') && String(opt('paste')), id = paste ? 'paste-' + paste.split(':')[0] : String(opt('agent'));
  if (paste) {
    if (!['paste-claude', 'paste-codex'].includes(id) || !opt('file')) die('--paste claude|codex[:MODEL] --file F');
    state.agents[id] = { cli: id.slice(6), model: paste.split(':')[1] ?? '', identityArgs: [], session: null, sessions: state.agents[id]?.sessions ?? [] };
    if (!fs.existsSync(pendingPath())) saveState(state);
  }
  const a = state.agents[id]; if (!a) die('no agent ' + id);
  if (fs.existsSync(pendingPath())) die('a turn is still pending; run wait first');
  let text;
  // --new-session starts the agent over in a new conversation, as when the user closes the window and runs ./workflow again.
  if (opt('first') && opt('new-session') === true && a.session) { a.session = null; saveState(state); }
  if (opt('first')) { if (a.session) die('agent already started'); text = a.windowPrompt; }
  else if (opt('file')) text = fs.readFileSync(String(opt('file')), 'utf8');
  else if (typeof opt('text') === 'string') text = opt('text');
  else die('--first | --text | --file');
  if (!opt('first') && !paste && !a.session) die('agent not started; use --first');
  const n = state.turns.length + 1;
  const outFile = path.join(run, `turn-${String(n).padStart(2, '0')}-${id}.raw`);
  // The launcher clears the host agent session's variables too (stage1-config.mjs AGENT_SESSION_ENV_VARS).
  const env = { ...process.env, DISABLE_AUTOUPDATER: '1' };
  for (const v of state.unset) delete env[v];
  let c, cargs, note = '';
  if (a.cli === 'claude') {
    env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE = '1';
    c = CLAUDE;
    cargs = ['-p', text, ...a.identityArgs];
    if (a.model) cargs.push('--model', a.model);
    // `NAME=` (a command that starts by setting a variable) is matched only by the wildcard form (2.1.345).
    // Agents also write it as `env NAME=…`; a user approving one form would approve the other.
    cargs.push('--permission-mode', 'acceptEdits', '--allowedTools', ...ALLOWED.filter(t => !state.noSubagents || !SUBAGENT_TOOLS.includes(t)),
      ...(state.allow ?? []).flatMap(c => (c.endsWith('=') ? [`Bash(${c}*)`, `Bash(env ${c}*)`] : [`Bash(${c}:*)`])));
    // With mktemp allowed the OS temporary folders are part of the workspace too, as after the user's yes.
    if (state.allow?.includes('mktemp')) cargs.push('--add-dir', ...new Set([fs.realpathSync(os.tmpdir()), '/private/tmp'].filter(d => fs.existsSync(d))));
    if (state.noSubagents) cargs.push('--disallowedTools', ...SUBAGENT_TOOLS);
    cargs.push('--output-format', 'json');
    if (a.session) {
      note = fixClaudeChain(a.session); cargs.push('--resume', a.session);
      if (note === 'unpatched') console.error('WARNING: the Claude session chain could not be repaired; this turn may lose the earlier conversation. Record it and discard the run.');
    }
  } else {
    c = CODEX;
    // Codex's workspace sandbox cannot write .git; a window would ask, a headless turn cannot, so allow it here.
    const common = [...a.identityArgs, '-c', 'sandbox_mode="workspace-write"', '-c', `sandbox_workspace_write.writable_roots=[${JSON.stringify(path.join(state.proj, '.git'))},${JSON.stringify(state.remote)}]`, '--json'];
    if (a.model) common.push('-m', a.model);
    cargs = a.session ? ['exec', 'resume', a.session, ...common, text] : ['exec', ...common, text];
  }
  const fd = fs.openSync(outFile, 'w');
  const child = spawn(c, cargs, { cwd: state.proj, env, stdio: ['ignore', fd, fd], detached: true });
  child.unref();
  fs.writeFileSync(pendingPath(), JSON.stringify({ n, id, pid: child.pid, outFile, started: new Date().toISOString() }));
  const tags = [note === 'patched' || note === 'unpatched' ? `[chain ${note}]` : '', opt('new-session') === true ? '[new session]' : ''].filter(Boolean).join(' ');
  fs.appendFileSync(path.join(run, 'log.md'), `## ${n}. → ${id} (${a.cli})${tags ? ' ' + tags : ''}\n\n\`\`\`\`text\n${text}\n\`\`\`\`\n\n`);
  console.log(`started turn ${n} → ${id} (pid ${child.pid}). Next: node ${path.join(HERE, 'harness.mjs')} wait --run ${run}`);
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

function parseResult(cli, raw) {
  if (cli === 'claude') {
    const t = raw.trim(); const i = t.lastIndexOf('\n{');
    // Denied tools are the harness's allowlist at work (a window would have asked the user), so they are logged apart.
    try { const j = JSON.parse(i >= 0 ? t.slice(i + 1) : t); return { session: j.session_id, text: j.result ?? '', error: j.is_error ? (j.subtype || 'error') : null, messages: [],
      denials: (j.permission_denials ?? []).map(d => `${d.tool_name}: ${JSON.stringify(d.tool_input).slice(0, 300)}`) }; }
    catch { return { session: null, text: raw.slice(-4000), error: 'unparsed output', messages: [], denials: [] }; }
  }
  let session = null, error = null; const messages = [];
  for (const l of raw.split('\n')) {
    // A resume that fails before the turn starts (e.g. `no rollout found`) prints a plain `Error:` line, not JSON.
    if (/^Error:/.test(l.trim())) { error ??= l.trim().slice(0, 500); continue; }
    if (!l.trim().startsWith('{')) continue; let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.type === 'thread.started') session = j.thread_id;
    if (j.type === 'item.completed' && j.item && j.item.type === 'agent_message') messages.push(j.item.text);
    if (j.type === 'turn.failed' || j.type === 'error') error = JSON.stringify(j).slice(0, 500);
  }
  return { session, text: messages.at(-1) ?? '', error, messages, denials: [] };
}

// Read-only git in the project: optional locks off, as a turn may be using git in the same repository.
const projectGit = (state, ...a) => (spawnSync('git', a, { cwd: state.proj, encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).stdout ?? '').trim();

async function wait() {
  const max = Number(opt('max') || 540) * 1000; const t0 = Date.now();
  const p = pending(); if (!p) return;
  while (alive(p.pid) && Date.now() - t0 < max) await new Promise(r => setTimeout(r, 3000));
  if (alive(p.pid)) { console.log(`STILL RUNNING turn ${p.n} → ${p.id} (started ${p.started}). Run wait again.`); return; }
  const state = loadState(); const a = state.agents[p.id];
  const raw = fs.readFileSync(p.outFile, 'utf8');
  const r = parseResult(a.cli, raw);
  if (p.stopped) r.error = 'stopped' + (r.error ? ': ' + r.error : '');
  if (!a.session && r.session) { a.session = r.session; (a.sessions ??= []).push(r.session); }
  // The CLI wrote its output last, so the file's time is when the turn ended even if wait was called later.
  const ended = fs.statSync(p.outFile).mtime, ms = ended - new Date(p.started), usage = turnUsage(a.cli, raw);
  const after = { branch: projectGit(state, 'branch', '--show-current'), head: projectGit(state, 'log', '-1', '--format=%h %s'),
    status: projectGit(state, 'status', '--short').split('\n').filter(Boolean).slice(0, 20), worktrees: projectGit(state, 'worktree', 'list', '--porcelain').split('\n').filter(l => l.startsWith('worktree ')).length - 1 };
  state.turns.push({ n: p.n, agent: p.id, session: r.session ?? a.session, started: p.started, ended: ended.toISOString(), ms, error: r.error, chars: r.text.length, denials: r.denials.length, usage, after });
  saveState(state);
  const body = r.messages.length > 1 ? r.messages.join('\n\n---\n\n') : r.text;
  const md = path.join(run, `turn-${String(p.n).padStart(2, '0')}-${p.id}.md`);
  fs.writeFileSync(md, body);
  const denied = r.denials.length ? `\n\n[DENIED by the harness allowlist]\n${r.denials.map(d => '- ' + d).join('\n')}` : '';
  const trace = `[harness] ${usageLine(ms, usage)} | ${after.branch || '(no branch)'} @ ${after.head || '(no commit)'} | worktrees ${after.worktrees} | status: ${after.status.join('; ') || 'clean'}`;
  fs.appendFileSync(path.join(run, 'log.md'), `### ← ${p.id}${r.error ? ' [ERROR ' + r.error + ']' : ''}\n\n${body}${denied}\n\n${trace}\n\n`);
  fs.unlinkSync(pendingPath());
  console.log(`=== turn ${p.n} ← ${p.id}${r.error ? ' ERROR: ' + r.error : ''} (also in ${md}) ===\n${body}${denied}`);
}

// The turn's process group (detached in send) holds the CLI and every command it started.
async function stop() {
  const p = pending(); if (!p) return;
  if (!alive(p.pid)) { console.log('the turn had already ended; recording it as usual'); await wait(); return; }
  for (const sig of ['SIGTERM', 'SIGKILL']) {
    try { process.kill(-p.pid, sig); } catch {}
    for (let i = 0; i < 10 && alive(p.pid); i++) await new Promise(r => setTimeout(r, 500));
  }
  fs.writeFileSync(pendingPath(), JSON.stringify({ ...p, stopped: true }));
  await wait();
  // A killed git leaves its lock behind, as a crash would; it is reported, not removed.
  const locks = spawnSync('find', [loadState().proj, '-name', 'index.lock', '-path', '*.git*'], { encoding: 'utf8' }).stdout.trim();
  if (locks) console.log('LEFT BEHIND:\n' + locks);
}

// cut: for the resume scenarios. handed: a sub-agent has changed something in its worktree on top of A's [test] commit.
// merged: one task is merged while another task's worktree is still there.
async function cut() {
  const when = String(opt('when')), max = Number(opt('max') || 540) * 1000, t0 = Date.now();
  if (!['handed', 'merged'].includes(when)) die('--when handed|merged');
  const p = pending(), { proj } = loadState(); if (!p) return;
  const there = () => {
    const open = projectGit({ proj }, 'worktree', 'list', '--porcelain').split('\n').filter(l => l.startsWith('worktree ')).slice(1).map(l => l.slice(9));
    if (when === 'merged') return open.length > 0 && /^\[merge\] \d{3}-\d{2}/m.test(projectGit({ proj }, 'log', '--branches', '--format=%s'));
    return open.some(d => projectGit({ proj: d }, 'log', '-1', '--format=%s').startsWith('[test] ') && projectGit({ proj: d }, 'status', '--short'));
  };
  while (alive(p.pid) && Date.now() - t0 < max) {
    if (there()) { console.log(`CUT at ${when}`); await stop(); return; }
    await new Promise(r => setTimeout(r, 1000));
  }
  if (alive(p.pid)) { console.log(`STILL RUNNING turn ${p.n}, not at ${when} yet. Run cut again.`); return; }
  console.log(`NOT CUT: the turn ended before ${when}`); await wait();
}

function status() {
  const state = loadState();
  const g = (...a) => projectGit(state, ...a);
  const per = Object.fromEntries(Object.keys(state.agents).map(k => [k, state.turns.filter(t => t.agent === k).length]));
  console.log(JSON.stringify({ template: state.template, turns: state.turns.length, perAgent: per, errors: state.turns.filter(t => t.error).length, pending: fs.existsSync(pendingPath()) }, null, 1));
  console.log('branch:', g('branch', '--show-current'));
  console.log('local branches:\n' + g('branch', '-a', '-vv'));
  console.log('remote main log:\n' + spawnSync('git', ['--git-dir', state.remote, 'log', '--oneline', '-8', 'main'], { encoding: 'utf8' }).stdout);
  console.log('worktrees:\n' + g('worktree', 'list'));
  console.log('status:\n' + g('status', '--short'));
}

const cmd = args[0];
if (['send', 'wait', 'stop', 'cut', 'status'].includes(cmd) && !run) die('--run');
if (cmd === 'init') await init();
else if (cmd === 'send') send();
else if (cmd === 'wait') await wait();
else if (cmd === 'stop') await stop();
else if (cmd === 'cut') await cut();
else if (cmd === 'status') status();
else die('usage: init | send | wait | stop | cut | status');
