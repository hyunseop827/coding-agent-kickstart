import http from 'node:http';
import { addTax } from './price.mjs';

/** 가격 조회 서버. GET /price?amount=<원>&tax=<%> → {"price": 세금을 더한 값} */
export function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/price') { res.writeHead(404).end(); return; }
    const amount = Number(url.searchParams.get('amount'));
    const tax = Number(url.searchParams.get('tax') ?? 10);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ price: addTax(amount, tax) }));
  });
}
