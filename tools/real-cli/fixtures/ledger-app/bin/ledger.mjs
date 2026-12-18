#!/usr/bin/env node
import { loadEntries, saveEntries } from '../src/store.mjs';
import { parseEntry, summaryLine } from '../src/entries.mjs';

const commands = {
  add(args) {
    const entries = loadEntries();
    entries.push(parseEntry(args));
    saveEntries(entries);
  },
  list([month]) {
    for (const e of loadEntries().filter(e => !month || e.date.startsWith(month)))
      console.log([e.date, e.amount, e.category, e.memo].filter(v => v !== '').join(' '));
  },
  summary([month]) {
    console.log(summaryLine(loadEntries(), month));
  },
};

const [name, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(commands, name ?? '')) throw new Error('사용법: ledger <add|list|summary> ...');
  commands[name](args);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
