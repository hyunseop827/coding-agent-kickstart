import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addTax } from '../src/price.mjs';

test('addTax', () => {
  assert.equal(addTax(10000, 10), 11000);
  assert.equal(addTax(0, 10), 0);
});
