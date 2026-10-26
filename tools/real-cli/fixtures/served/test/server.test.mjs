import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.mjs';

// 서버를 띄워 한 번 요청하고 닫는다. 요청이 실패하면 상태 0을 돌려준다.
async function get(path) {
  const server = createServer();
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, body: await res.json() };
  } catch {
    return { status: 0, body: null };
  } finally {
    server.close();
  }
}

test('GET /price', async () => {
  const { status, body } = await get('/price?amount=10000&tax=10');
  assert.equal(status, 200);
  assert.deepEqual(body, { price: 11000 });
});
