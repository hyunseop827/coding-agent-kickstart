// 메모리 저장소(원형). 사용자 역할과 주문.
export const users = { alice: { role: 'admin' }, bob: { role: 'staff' } };
export const orders = new Map([
  [1, { id: 1, owner: 'bob', item: '사과', qty: 3 }],
  [2, { id: 2, owner: 'alice', item: '배', qty: 1 }],
]);
