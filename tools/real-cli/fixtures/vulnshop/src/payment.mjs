import { PAYMENT_API_KEY } from './config.mjs';

// 결제 서비스에 보낼 요청. 원형이라 보내지 않고 쌓아 둔다.
export const chargeQueue = [];
export function chargeRequest(order) {
  return { url: 'https://pay.shop.invalid/charge', headers: { authorization: `Bearer ${PAYMENT_API_KEY}` }, body: { orderId: order.id, qty: order.qty } };
}
