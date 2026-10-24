// Session-file repair used by harness.mjs before `claude -p --resume` (no side effects, unit-tested).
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
