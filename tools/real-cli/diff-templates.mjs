#!/usr/bin/env node
// Sentence-level comparison of the shipped templates in two web/ folders, as Markdown (changed sentences only).
//   node diff-templates.mjs OLD_WEB_DIR NEW_WEB_DIR > diff.md
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [oldWeb, newWeb] = process.argv.slice(2).map(p => path.resolve(p));
const [o, n] = await Promise.all([oldWeb, newWeb].map(w => import(pathToFileURL(path.join(w, 'stage1-templates.mjs')).href)));
const docs = templates => Object.fromEntries(templates.flatMap(t => [
  [`${t.name} 공통 지침`, t.commonInstructions],
  ...t.agents.map(a => [`${t.name} ${a.id} 역할 문서`, a.roleDocument]),
]));
const O = docs(o.STAGE1_TEMPLATES), N = docs(n.STAGE1_TEMPLATES);
const split = s => s.split(/(?<=[.:])\s+|\n+/).map(x => x.trim()).filter(Boolean);
const len = s => [...s].length;

function diff(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { ops.push(['=', a[i++]]); j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', a[i++]]); else ops.push(['+', b[j++]]); }
  while (i < a.length) ops.push(['-', a[i++]]);
  while (j < b.length) ops.push(['+', b[j++]]);
  return ops;
}

let md = `# 템플릿 비교\n\n옛 글 \`${oldWeb}\`, 새 글 \`${newWeb}\`. 바뀐 문장만 보이고, 옛 문장은 \`−\`, 새 문장은 \`+\`다.\n\n| 문서 | 옛 글 | 새 글 |\n| --- | --- | --- |\n`;
const keys = [...new Set([...Object.keys(O), ...Object.keys(N)])];
for (const k of keys) md += `| ${k} | ${len(O[k] ?? '')}자 | ${len(N[k] ?? '')}자 |\n`;
for (const k of keys) {
  let body = '', block = [];
  for (const [op, s] of diff(split(O[k] ?? ''), split(N[k] ?? ''))) {
    if (op === '=') { if (block.length) { body += block.join('\n') + '\n\n'; block = []; } continue; }
    block.push(`${op === '-' ? '−' : '+'} ${s}`);
  }
  if (block.length) body += block.join('\n') + '\n\n';
  if (body) md += `\n## ${k}\n\n${body}`;
}
process.stdout.write(md);
