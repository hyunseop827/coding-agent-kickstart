import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const bin = path.join(import.meta.dirname, '..', 'bin', 'ledger.mjs');
const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-')), 'ledger.json');
const run = (file, ...args) => spawnSync(process.execPath, [bin, ...args], { env: { ...process.env, LEDGER_FILE: file }, encoding: 'utf8' });

test('add then summary', () => {
  const file = fresh();
  run(file, 'add', '2026-12-01', '3000000', '월급');
  run(file, 'add', '2026-12-02', '-57000', '식비', '점심');
  assert.equal(run(file, 'summary', '2026-12').stdout, '수입 3000000 지출 57000 잔액 2943000\n');
});

test('a wrong amount changes nothing', () => {
  const file = fresh();
  const r = run(file, 'add', '2026-12-01', '1.5', '식비');
  assert.equal(r.status, 1);
  assert.equal(fs.existsSync(file), false);
});
