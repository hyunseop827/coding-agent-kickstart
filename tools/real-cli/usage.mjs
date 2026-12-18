// What a conversation has used after a harness turn, read from the CLI's own output (no side effects, unit-tested).
// Both CLIs report the total so far, not the turn alone (Claude Code 2.1.345, Codex 0.178.0).
// Claude Code's result object counts its sub-agents too (modelUsage). Codex's turn.completed counts only the agent's
// own thread; its sub-agents have their own session files (check-orchestration.mjs adds them).
const parseLine = l => { try { return JSON.parse(l); } catch { return null; } };

/** { costUsd, models: { name: { input, cached, output } } } of one raw turn, or null when the CLI printed none. */
export function turnUsage(cli, raw) {
  const models = {};
  const add = (name, input, cached, output) => {
    const m = models[name] ??= { input: 0, cached: 0, output: 0 };
    m.input += input ?? 0; m.cached += cached ?? 0; m.output += output ?? 0;
  };
  if (cli === 'claude') {
    const text = raw.trim(), at = text.lastIndexOf('\n{');
    const result = parseLine(at >= 0 ? text.slice(at + 1) : text);
    if (!result?.modelUsage) return null;
    for (const [name, u] of Object.entries(result.modelUsage))
      add(name, (u.inputTokens ?? 0) + (u.cacheCreationInputTokens ?? 0), u.cacheReadInputTokens, u.outputTokens);
    return { costUsd: result.total_cost_usd ?? null, models };
  }
  // input_tokens includes the cached ones.
  for (const u of raw.split('\n').map(parseLine).filter(e => e?.type === 'turn.completed' && e.usage).map(e => e.usage))
    add('codex', (u.input_tokens ?? 0) - (u.cached_input_tokens ?? 0), u.cached_input_tokens, u.output_tokens);
  return Object.keys(models).length ? { costUsd: null, models } : null;
}

/** One line for the log: "3m12s, conversation so far: $0.42, claude-sonnet in 12000 cached 340000 out 5100". */
export function usageLine(ms, usage) {
  const s = Math.round(ms / 1000), took = `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`, parts = [];
  if (usage?.costUsd != null) parts.push('$' + usage.costUsd.toFixed(2));
  for (const [name, u] of Object.entries(usage?.models ?? {})) parts.push(`${name} in ${u.input} cached ${u.cached} out ${u.output}`);
  return parts.length ? `${took}, conversation so far: ${parts.join(', ')}` : took;
}
