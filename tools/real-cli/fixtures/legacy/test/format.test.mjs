import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatWon } from '../src/format.mjs';

test('formatWon', () => {
  assert.equal(formatWon(1234), '1,234원');
});
