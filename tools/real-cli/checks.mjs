// Shared by the check-*.mjs scripts: git, a throwaway clone and what the CLIs kept of a run's conversations.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }); return r.status === 0 ? r.stdout.trim() : null; };
export const lines = text => (text ?? '').split('\n').filter(Boolean);
export const extraWorktrees = proj => lines(git(proj, 'worktree', 'list', '--porcelain')).filter(l => l.startsWith('worktree ')).length - 1;

// Runs use(dir, tmp) on a clone of `repo` (at branch `ref`) in a temporary folder; with git's message instead of a folder when it cannot be cloned.
export async function inClone(repo, ref, use, failed = () => null) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-')), dir = path.join(tmp, 'c');
  try {
    const clone = spawnSync('git', ['clone', '-q', ...(ref ? ['-b', ref] : []), repo, dir], { encoding: 'utf8' });
    return await (clone.status === 0 ? use(dir, tmp) : failed(clone.error?.message ?? clone.stderr.trim()));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// The most [start, end] spans open at one moment; a span that ends when another starts does not overlap it.
export function maxOverlap(spans) {
  const events = spans.flatMap(([s, e]) => [[s, 1], [e, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let open = 0, max = 0;
  for (const [, d] of events) { open += d; max = Math.max(max, open); }
  return max;
}

export const jsonl = file => fs.readFileSync(file, 'utf8').split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
export const sessionsOf = agent => (agent.sessions?.length ? agent.sessions : [agent.session].filter(Boolean));
const filesIn = (...folder) => match => { const dir = path.join(os.homedir(), ...folder); return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, String(f))).filter(match) : []; };
export const claudeFiles = filesIn('.claude', 'projects'), codexFiles = filesIn('.codex', 'sessions');
export const claudeSessions = sessions => claudeFiles(f => sessions.some(id => path.basename(f) === id + '.jsonl'));

// Claude Code: the tool calls of these main conversations (not a sub-agent's), each once, with their message and time.
export function toolCalls(files) {
  const calls = new Map();
  for (const j of files.flatMap(jsonl)) if (j.type === 'assistant' && !j.isSidechain && Array.isArray(j.message?.content))
    for (const c of j.message.content) if (c.type === 'tool_use' && !calls.has(c.id)) calls.set(c.id, { ...c, message: j.message.id, at: j.timestamp });
  return [...calls.values()];
}
export const isAgentCall = call => call.name === 'Agent' || call.name === 'Task';
export const mostInOneMessage = calls => Math.max(0, ...Object.values(Object.groupBy(calls, c => c.message)).map(x => x.length));
