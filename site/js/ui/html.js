// 放進 HTML 的共用小工具。別人寫的文字放進網頁前一律用 esc()。
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
/** 漲跌的 class：紅漲綠跌 */
export const cls = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');

/** 圖上方的一段文字。內容由計算檔案給 (studies.js 的 legend)，長什麼樣子在這裡決定 */
export const legendItem = (label, value, color) => (color ? `<span class="lg-item"><i style="background:${esc(color)}"></i>${esc(label)}<b>${esc(value)}</b></span>` : `<span class="lg-item">${esc(label)} <b>${esc(value)}</b></span>`);
export const legendHtml = items => items.map(x => (x.muted ? `<span class="lg-muted">${esc(x.muted)}</span>` : x.warn ? `<span class="lg-warn">${esc(x.warn)}</span>`
  : 'sign' in x ? `<span class="lg-item ${cls(x.sign)}">${esc(x.label)} <b>${esc(x.value)}</b></span>` : legendItem(x.label, x.value, x.color))).join('');
