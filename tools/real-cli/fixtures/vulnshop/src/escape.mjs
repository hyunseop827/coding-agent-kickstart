// HTML에 넣기 전에 특수 문자를 바꾼다.
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => MAP[ch]);
