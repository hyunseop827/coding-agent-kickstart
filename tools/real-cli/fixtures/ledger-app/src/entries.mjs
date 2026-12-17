const isDate = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(text).toISOString().startsWith(text);

/** [date, amount, category, memo?] as typed on the command line → an entry. Throws a Korean message. */
export function parseEntry([date = '', amount = '', category = '', memo = '']) {
  let valid = false;
  try { valid = isDate(date); } catch {}
  if (!valid) throw new Error(`날짜가 올바르지 않습니다: ${date}`);
  if (!/^-?\d+$/.test(amount)) throw new Error(`금액은 정수여야 합니다: ${amount}`);
  if (!category) throw new Error('분류가 비어 있습니다');
  return { date, amount: Number(amount), category, memo };
}

export function summaryLine(entries, month) {
  if (!/^\d{4}-\d{2}$/.test(month ?? '')) throw new Error(`달이 올바르지 않습니다: ${month ?? ''}`);
  const amounts = entries.filter(e => e.date.startsWith(month)).map(e => e.amount);
  const income = amounts.filter(a => a > 0).reduce((a, b) => a + b, 0);
  const spent = -amounts.filter(a => a < 0).reduce((a, b) => a + b, 0);
  return `수입 ${income} 지출 ${spent} 잔액 ${income - spent}`;
}
