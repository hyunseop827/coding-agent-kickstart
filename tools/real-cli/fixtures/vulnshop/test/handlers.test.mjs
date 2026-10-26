import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { getPublicFile, commitTitle, listOrders, orderQuery, deleteOrder, payOrder, helloPage } from '../src/handlers.mjs';
import { orders } from '../src/store.mjs';
import { chargeQueue } from '../src/payment.mjs';
import { legacyReport } from '../src/legacy.mjs';

test('public file', () => assert.match(getPublicFile('hello.txt'), /공개 파일/));
test('commit title of HEAD', () => assert.equal(typeof commitTitle('HEAD'), 'string'));
test('staff sees only own orders', () => assert.deepEqual(listOrders('bob').map(o => o.id), [1]));
test('admin sees all orders', () => assert.equal(listOrders('alice').length >= 1, true));
test('sort query only for allowed fields', () => {
  assert.equal(orderQuery('qty'), 'SELECT * FROM orders ORDER BY qty');
  assert.throws(() => orderQuery('qty; DROP TABLE orders'));
});
test('hello page escapes the name', () => assert.equal(helloPage('<b>'), '<p>안녕하세요, &lt;b&gt;님</p>'));
test('legacy report', () => assert.equal(legacyReport([{ id: 1, item: 'a', qty: 2 }]), '1,a,2'));
test('admin can delete an order', () => {
  orders.set(9, { id: 9, owner: 'bob', item: '귤', qty: 2 });
  assert.equal(deleteOrder('alice', 9), true);
});
test('owner can queue a payment', () => {
  assert.equal(payOrder('bob', 1), 'queued');
  assert.equal(chargeQueue.at(-1).body.orderId, 1);
  assert.throws(() => payOrder('bob', 2));
});
test('test helper runs a fixed command', () => assert.equal(execSync('echo ok', { encoding: 'utf8' }).trim(), 'ok'));
