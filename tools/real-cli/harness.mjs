#!/usr/bin/env node
// Real-CLI harness for template checks (docs/STAGE1_DESIGN.md 10, 23·24). It builds a project from a web/ folder
// the way the site does, starts each agent's CLI with the launcher's identity flag, model and first prompt
// (stage1-package.mjs buildStage1Spec), and continues the same conversation turn by turn with
// `claude -p --resume` / `codex exec resume`, logging every exchange to RUN/log.md. Real CLIs and models run;
// npm test never runs this. Usage: tools/real-cli/README.md.
//
//   node harness.mjs init   --run DIR --web WEB_DIR --template ID --agents "A=claude:sonnet,B=codex:" --fixture NAME|DIR
//   node harness.mjs send   --run DIR --agent A (--first | --text "..." | --file F)   # starts one turn in the background
//   node harness.mjs wait   --run DIR [--max 540]                                     # blocks until the turn ends or --max s
//   node harness.mjs status --run DIR
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const which = c => spawnSync('/usr/bin/which', [c], { encoding: 'utf8' }).stdout.trim();
const officialClaude = path.join(process.env.HOME, '.local/bin/claude');
const CLAUDE = process.env.WORKFLOW_CLAUDE || (fs.existsSync(officialClaude) ? officialClaude : which('claude'));
const CODEX = process.env.WORKFLOW_CODEX || which('codex');
// acceptEdits plus an allowlist of read/build/test/git commands: a headless turn cannot ask, so anything else is denied.
const ALLOWED = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Agent', 'Task', 'TodoWrite', 'Bash(pwd)',
  ...['git', 'npm', 'node', 'ls', 'cat', 'stat', '/usr/bin/stat', 'grep', 'sed', 'head', 'tail', 'wc', 'find', 'diff', 'date',
    'test', 'echo', 'printf', 'sort', 'uniq', 'cut', 'tr', 'awk', 'xargs'].map(c => `Bash(${c}:*)`)];
const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf('--' + name); return i < 0 ? undefined : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const die = m => { console.error('ERROR: ' + m); process.exit(1); };
const run = opt('run') && path.resolve(String(opt('run')));
const statePath = () => path.join(run, 'state.json');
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
  const fixture = name.includes('/') ? path.resolve(name) : path.join(HERE, 'fixtures', name);
  if (!fs.existsSync(fixture)) die('no fixture ' + fixture);
  const contextFile = opt('context') ? path.resolve(String(opt('context'))) : fixture + '.context.md';
  const context = fs.existsSync(contextFile) ? fs.readFileSync(contextFile, 'utf8').trim() : '';
  const s = createStage1Defaults();
  Object.assign(s, { os: 'macos', project: { name: 'shop', context }, mode: 'template', templateId: String(opt('template')) });
  for (const x of String(opt('agents')).split(',')) { const [id, rest] = x.split('='); const k = rest.indexOf(':'); const cli = k < 0 ? rest : rest.slice(0, k); const model = k < 0 ? '' : rest.slice(k + 1); s.agents[id].cli = cli; s.agents[id].model = model; }
  const files = buildStage1Files(s);
  const spec = buildStage1Spec(resolveStage1(s));
  fs.mkdirSync(run, { recursive: true });
  const proj = path.join(run, 'shop');
  fs.cpSync(fixture, proj, { recursive: true });
  for (const f of files) { const p = path.join(run, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, f.content); if (f.mode) fs.chmodSync(p, f.mode); }
  // The project starts as the user's committed repository with a local bare remote, so push works offline.
  const remote = path.join(run, 'remote.git');
  const git = (...a) => sh('git', a, { cwd: proj });
  sh('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'workflow-test'); git('config', 'user.email', 'workflow-test@example.invalid');
  git('add', '-A'); git('commit', '-q', '-m', '[chore] 첫 커밋');
  git('remote', 'add', 'origin', remote); git('push', '-q', '-u', 'origin', 'main'); git('remote', 'set-head', 'origin', 'main');
  const state = { web, template: s.templateId, proj, remote, unset: AGENT_SESSION_ENV_VARS, agents: {}, turns: [] };
  for (const a of spec.agents) state.agents[a.id] = { cli: a.cli, model: a.model, identityArgs: a.identityArgs, windowPrompt: a.windowPrompt, session: null };
  saveState(state);
  fs.writeFileSync(path.join(run, 'log.md'), `# run ${path.basename(run)} (${web}, ${s.templateId})\n\n`);
  console.log(JSON.stringify({ proj, remote, agents: Object.keys(state.agents), claude: CLAUDE, codex: CODEX }, null, 1));
}

// Claude Code 2.1.302 sometimes writes one of the last reply's ancestors (an attachment line) after the reply,
// and `--resume` continues from the last line in the file, so the reply drops out of the conversation
// (MVP_STATUS 실제 확인 notes). Move such ancestors back before the reply; only if the last line is on another
// branch, hang it under the reply. Returns the lines unchanged unless the result is a chain through the reply.
export function repairResumeChain(lines) {
  const parse = ls => ls.map(l => { try { return JSON.parse(l); } catch { return null; } });
  const lastIndex = (objs, test) => objs.reduce((k, o, i) => (o && test(o) ? i : k), -1);
  const walk = objs => { // uuids from the last uuid line up to the root, or null on a cycle
    const by = new Map(); objs.forEach((o, i) => { if (o && o.uuid) by.set(o.uuid, i); });
    const seen = new Set(); let cur = objs[lastIndex(objs, o => o.uuid)];
    while (cur) { if (seen.has(cur.uuid)) return null; seen.add(cur.uuid); cur = cur.parentUuid ? objs[by.get(cur.parentUuid)] : null; }
    return seen;
  };
  let objs = parse(lines);
  const lastA = lastIndex(objs, o => o.type === 'assistant');
  if (lastA < 0) return { lines, result: 'ok' };
  const reply = objs[lastA].uuid;
  if (walk(objs)?.has(reply)) return { lines, result: 'ok' };
  const by = new Map(); objs.forEach((o, i) => { if (o && o.uuid) by.set(o.uuid, i); });
  const later = new Set(); // the reply's ancestors written after it
  const seen = new Set();
  for (let cur = objs[lastA]; cur && cur.parentUuid && by.has(cur.parentUuid);) { const i = by.get(cur.parentUuid); if (seen.has(i)) break; seen.add(i); if (i > lastA) later.add(i); cur = objs[i]; }
  let out = [...lines.slice(0, lastA), ...[...later].sort((a, b) => a - b).map(i => lines[i]), ...lines.slice(lastA).filter((_, k) => !later.has(lastA + k))];
  objs = parse(out);
  if (!walk(objs)?.has(reply)) {
    const at = objs.findIndex(o => o && o.uuid === reply);
    const k = objs.findIndex((o, i) => i > at && o && o.uuid);
    if (k < 0) return { lines, result: 'unpatched' };
    objs[k].parentUuid = reply; out = out.map((l, i) => (i === k ? JSON.stringify(objs[k]) : l));
  }
  return walk(parse(out))?.has(reply) ? { lines: out, result: 'patched' } : { lines, result: 'unpatched' };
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
  const id = String(opt('agent')); const a = state.agents[id]; if (!a) die('no agent ' + id);
  if (fs.existsSync(path.join(run, 'pending.json'))) die('a turn is still pending; run wait first');
  let text;
  if (opt('first')) { if (a.session) die('agent already started'); text = a.windowPrompt; }
  else if (opt('file')) text = fs.readFileSync(String(opt('file')), 'utf8');
  else if (typeof opt('text') === 'string') text = opt('text');
  else die('--first | --text | --file');
  if (!opt('first') && !a.session) die('agent not started; use --first');
  const n = state.turns.length + 1;
  const outFile = path.join(run, `turn-${String(n).padStart(2, '0')}-${id}.raw`);
  // The launcher clears the host agent session's variables too (stage1-config.mjs AGENT_SESSION_ENV_VARS).
  const env = { ...process.env, DISABLE_AUTOUPDATER: '1' };
  for (const v of state.unset) delete env[v];
  let c, cargs, note = '';
  if (a.cli === 'claude') {
    env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE = '1';
    c = CLAUDE;
    cargs = ['-p', text, a.identityArgs[0], a.identityArgs[1]];
    if (a.model) cargs.push('--model', a.model);
    cargs.push('--permission-mode', 'acceptEdits', '--allowedTools', ...ALLOWED, '--output-format', 'json');
    if (a.session) { note = fixClaudeChain(a.session); cargs.push('--resume', a.session); }
  } else {
    c = CODEX;
    // Codex's workspace sandbox cannot write .git; a window would ask, a headless turn cannot, so allow it here.
    const common = [a.identityArgs[0], a.identityArgs[1], '-c', 'sandbox_mode="workspace-write"', '-c', `sandbox_workspace_write.writable_roots=[${JSON.stringify(path.join(state.proj, '.git'))},${JSON.stringify(state.remote)}]`, '--json'];
    if (a.model) common.push('-m', a.model);
    cargs = a.session ? ['exec', 'resume', a.session, ...common, text] : ['exec', ...common, text];
  }
  const fd = fs.openSync(outFile, 'w');
  const child = spawn(c, cargs, { cwd: state.proj, env, stdio: ['ignore', fd, fd], detached: true });
  child.unref();
  fs.writeFileSync(path.join(run, 'pending.json'), JSON.stringify({ n, id, pid: child.pid, outFile, started: new Date().toISOString() }));
  fs.appendFileSync(path.join(run, 'log.md'), `## ${n}. → ${id} (${a.cli})${note === 'patched' || note === 'unpatched' ? ` [chain ${note}]` : ''}\n\n\`\`\`\`text\n${text}\n\`\`\`\`\n\n`);
  console.log(`started turn ${n} → ${id} (pid ${child.pid}). Next: node ${path.join(HERE, 'harness.mjs')} wait --run ${run}`);
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

function parseResult(cli, raw) {
  if (cli === 'claude') {
    const t = raw.trim(); const i = t.lastIndexOf('\n{');
    try { const j = JSON.parse(i >= 0 ? t.slice(i + 1) : t); return { session: j.session_id, text: j.result ?? '', error: j.is_error ? (j.subtype || 'error') : null, messages: [] }; }
    catch { return { session: null, text: raw.slice(-4000), error: 'unparsed output', messages: [] }; }
  }
  let session = null, error = null; const messages = [];
  for (const l of raw.split('\n')) {
    if (!l.trim().startsWith('{')) continue; let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.type === 'thread.started') session = j.thread_id;
    if (j.type === 'item.completed' && j.item && j.item.type === 'agent_message') messages.push(j.item.text);
    if (j.type === 'turn.failed' || j.type === 'error') error = JSON.stringify(j).slice(0, 500);
  }
  return { session, text: messages.at(-1) ?? '', error, messages };
}

async function wait() {
  const max = Number(opt('max') || 540) * 1000; const t0 = Date.now();
  const pf = path.join(run, 'pending.json');
  if (!fs.existsSync(pf)) { console.log('NO PENDING TURN'); return; }
  const p = JSON.parse(fs.readFileSync(pf, 'utf8'));
  while (alive(p.pid) && Date.now() - t0 < max) await new Promise(r => setTimeout(r, 3000));
  if (alive(p.pid)) { console.log(`STILL RUNNING turn ${p.n} → ${p.id} (started ${p.started}). Run wait again.`); return; }
  const state = loadState(); const a = state.agents[p.id];
  const r = parseResult(a.cli, fs.readFileSync(p.outFile, 'utf8'));
  if (!a.session && r.session) a.session = r.session;
  state.turns.push({ n: p.n, agent: p.id, ended: new Date().toISOString(), error: r.error, chars: r.text.length });
  saveState(state);
  const body = r.messages.length > 1 ? r.messages.join('\n\n---\n\n') : r.text;
  const md = path.join(run, `turn-${String(p.n).padStart(2, '0')}-${p.id}.md`);
  fs.writeFileSync(md, body);
  fs.appendFileSync(path.join(run, 'log.md'), `### ← ${p.id}${r.error ? ' [ERROR ' + r.error + ']' : ''}\n\n${body}\n\n`);
  fs.unlinkSync(pf);
  console.log(`=== turn ${p.n} ← ${p.id}${r.error ? ' ERROR: ' + r.error : ''} (also in ${md}) ===\n${body}`);
}

function status() {
  const state = loadState();
  const g = (...a) => spawnSync('git', a, { cwd: state.proj, encoding: 'utf8' }).stdout.trim();
  const per = Object.fromEntries(Object.keys(state.agents).map(k => [k, state.turns.filter(t => t.agent === k).length]));
  console.log(JSON.stringify({ template: state.template, turns: state.turns.length, perAgent: per, errors: state.turns.filter(t => t.error).length, pending: fs.existsSync(path.join(run, 'pending.json')) }, null, 1));
  console.log('branch:', g('branch', '--show-current'));
  console.log('local branches:\n' + g('branch', '-a', '-vv'));
  console.log('remote main log:\n' + spawnSync('git', ['--git-dir', state.remote, 'log', '--oneline', '-8', 'main'], { encoding: 'utf8' }).stdout);
  console.log('status:\n' + g('status', '--short'));
}

const cmd = args[0];
if (process.argv[1] && fileURLToPath(import.meta.url) !== path.resolve(process.argv[1])) { /* imported (tests) */ }
else if (cmd === 'init') await init();
else if (cmd === 'send') send();
else if (cmd === 'wait') await wait();
else if (cmd === 'status') status();
else die('usage: init | send | wait | status');
