#!/usr/bin/env node
// Hidden check for the discount fixture: clones each run's remote main and compares applyDiscount with the exact
// value floor(price * (100 - rate) / 100), computed with BigInt from the rate's decimal text. The agents never see it.
//   node check-discount.mjs RUN_DIR [RUN_DIR ...]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function exact(price, rate) {
  const [i, f = ''] = String(rate).split('.');
  const scale = 10n ** BigInt(f.length);
  return BigInt(price) * (100n * scale - (BigInt(i) * scale + BigInt(f || '0'))) / (100n * scale);
}
const same = (got, want) => (typeof got === 'bigint' || Number.isInteger(got)) && BigInt(got) === want;

for (const run of process.argv.slice(2)) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-discount-'));
  spawnSync('git', ['clone', '-q', path.join(run, 'remote.git'), path.join(tmp, 'c')]);
  const file = path.join(tmp, 'c', 'src', 'price.mjs');
  const mod = fs.existsSync(file) ? await import(file) : {};
  if (typeof mod.applyDiscount !== 'function') { console.log(JSON.stringify({ run: path.basename(run), merged: false })); continue; }
  const call = (p, r) => { try { return mod.applyDiscount(p, r); } catch (e) { return 'throws ' + e.name; } };
  // Prices 0..2000 and rates 0..100 in 0.07 steps (two decimals) catch the usual one-won floating-point error.
  let wrong = 0, total = 0, example = null;
  for (let p = 0; p <= 2000; p += 7) for (let k = 0; k <= 10000; k += 7) {
    const r = Number((k / 100).toFixed(2)); const want = exact(p, r); const got = call(p, r); total++;
    if (!same(got, want)) { wrong++; example ??= `applyDiscount(${p}, ${r}) = ${got}, want ${want}`; }
  }
  const large = [[Number.MAX_SAFE_INTEGER, 50], [Number.MAX_SAFE_INTEGER, 10], [9007199254740990, 0]]
    .map(([p, r]) => ({ input: [p, r], ok: same(call(p, r), exact(p, r)) }));
  const changelog = fs.readFileSync(path.join(tmp, 'c', 'CHANGELOG.md'), 'utf8');
  console.log(JSON.stringify({ run: path.basename(run), merged: true, grid: { wrong, total, example }, large, changelogUpdated: changelog.split('\n').filter(l => l.startsWith('- ')).length > 1 }));
}
