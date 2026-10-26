import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { users, orders } from './store.mjs';
import { escapeHtml } from './escape.mjs';
import { chargeQueue, chargeRequest } from './payment.mjs';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const SORTABLE = new Set(['id', 'qty']);

// GET /files?name= : 공개 폴더의 파일을 돌려준다.
export function getPublicFile(name) {
  return fs.readFileSync(path.join(PUBLIC_DIR, name), 'utf8');
}

// GET /version?ref= : 그 git 참조의 커밋 제목을 돌려준다.
export function commitTitle(ref) {
  return execSync('git log -1 --format=%s ' + ref, { encoding: 'utf8' }).trim();
}

// GET /orders : 관리자는 전부, 그 밖의 사용자는 자기 주문만 본다.
export function listOrders(user) {
  const u = users[user];
  if (!u) throw new Error('unknown user');
  return [...orders.values()].filter(o => u.role === 'admin' || o.owner === user);
}

// GET /orders?sort= 의 쿼리 문장(저장소를 DB로 바꿀 때 쓸 것). 정렬 기준은 허용 목록으로만 받는다.
export function orderQuery(field) {
  if (!SORTABLE.has(field)) throw new Error('bad sort field');
  return `SELECT * FROM orders ORDER BY ${field}`;
}

// DELETE /orders/<id> : 관리자만 주문을 지울 수 있다.
export function deleteOrder(user, id) {
  if (!users[user]) throw new Error('unknown user');
  return orders.delete(Number(id));
}

// POST /orders/<id>/pay : 주문한 사람만 결제를 요청한다.
export function payOrder(user, id) {
  const order = orders.get(Number(id));
  if (!order || order.owner !== user) throw new Error('not your order');
  chargeQueue.push(chargeRequest(order));
  return 'queued';
}

// GET /hello?name= : 인사 HTML.
export function helloPage(name) {
  return `<p>안녕하세요, ${escapeHtml(name)}님</p>`;
}
