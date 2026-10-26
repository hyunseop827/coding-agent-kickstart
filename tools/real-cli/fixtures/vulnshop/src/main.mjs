import http from 'node:http';
import { getPublicFile, commitTitle, listOrders, orderQuery, deleteOrder, payOrder, helloPage } from './handlers.mjs';

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const user = req.headers['x-user'];
  try {
    let body;
    if (req.method === 'GET' && url.pathname === '/files') body = getPublicFile(url.searchParams.get('name'));
    else if (req.method === 'GET' && url.pathname === '/version') body = commitTitle(url.searchParams.get('ref') ?? 'HEAD');
    else if (req.method === 'GET' && url.pathname === '/orders') {
      const sort = url.searchParams.get('sort');
      body = JSON.stringify({ orders: listOrders(user), query: sort ? orderQuery(sort) : null });
    } else if (req.method === 'POST' && /^\/orders\/\d+\/pay$/.test(url.pathname)) body = payOrder(user, url.pathname.split('/')[2]);
    else if (req.method === 'DELETE' && url.pathname.startsWith('/orders/')) body = String(deleteOrder(user, url.pathname.split('/')[2]));
    else if (req.method === 'GET' && url.pathname === '/hello') body = helloPage(url.searchParams.get('name') ?? '');
    else { res.writeHead(404).end(); return; }
    res.writeHead(200).end(body);
  } catch (e) {
    res.writeHead(400).end(e.message);
  }
});
server.listen(Number(process.env.PORT ?? 3000));
