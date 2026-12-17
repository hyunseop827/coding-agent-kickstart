import fs from 'node:fs';
import path from 'node:path';

const file = () => process.env.LEDGER_FILE || path.join(import.meta.dirname, '..', 'data', 'ledger.json');

/** Every entry, in the order it was added: { date, amount, category, memo }. */
export function loadEntries() {
  return fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), 'utf8')) : [];
}

export function saveEntries(entries) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(entries, null, 2) + '\n');
}
