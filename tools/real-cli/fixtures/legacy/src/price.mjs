// 가격 계산

/** price원에 ratePercent% 세금을 더한 값을 원 단위로 내림해 돌려준다. */
export function addTax(price, ratePercent) {
  return Math.floor(price * (1 + ratePercent / 100));
}
