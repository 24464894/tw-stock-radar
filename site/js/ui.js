// 小型共用介面：彈出選單、對話框、提示訊息、下載檔案。
import { esc } from './screener.js';

let openPop = null;
export function closePopover() { openPop?.remove(); openPop = null; }

/** 在按鈕下方打開一塊面板；fill(el) 填內容。再按一次同一顆按鈕會關掉。 */
export function popover(anchor, fill, cls = '') {
  const same = openPop?.anchor === anchor;
  closePopover();
  if (same) return null;
  const el = document.createElement('div');
  el.className = `pop ${cls}`; el.dataset.hook = 'popover';
  el.anchor = anchor;
  document.body.appendChild(el);
  fill(el);
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  el.style.top = `${r.bottom + 6 + h > innerHeight ? Math.max(8, innerHeight - h - 8) : r.bottom + 6}px`;
  openPop = el;
  return el;
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', e => { if (openPop && !openPop.contains(e.target) && !openPop.anchor.contains(e.target)) closePopover(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePopover(); });
  window.addEventListener('hashchange', closePopover);
}

/** 對話框。body 是 HTML；回傳 Promise：按確定得到 collect(form) 的結果，取消得到 null。 */
export function dialog({ title, body, ok = '確定', collect = () => true, extra = '', onReady }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'dlg'; d.dataset.hook = 'dialog';
    d.innerHTML = `<form><h3>${esc(title)}</h3><div class="dlg-body">${body}</div><div class="dlg-msg" role="alert"></div>
      <div class="dlg-foot">${extra}<span class="spacer"></span><button type="button" class="btn" data-x="cancel" data-hook="dialog-cancel">取消</button><button class="btn primary" data-hook="dialog-ok">${esc(ok)}</button></div></form>`;
    document.body.appendChild(d);
    const form = d.querySelector('form'), done = v => { d.close(); d.remove(); resolve(v); };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try { done(await collect(form)); } catch (err) { d.querySelector('.dlg-msg').textContent = err.message; }
    });
    d.addEventListener('click', e => { if (e.target === d || e.target.dataset.x === 'cancel') done(null); });
    d.addEventListener('cancel', e => { e.preventDefault(); done(null); });
    onReady?.(d, done);
    d.showModal();
    d.querySelector('input:not([type=hidden]),select,textarea')?.focus();
  });
}

export const askText = def => dialog({ title: '文字標註', body: `<input name="t" maxlength="120" value="${esc(def)}" placeholder="想寫什麼" style="width:100%">`, collect: f => f.t.value.trim() });

let toastTimer = null;
export function toast(text, isError = false) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.dataset.hook = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = text; el.className = `show ${isError ? 'err' : ''}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = ''; }, isError ? 5000 : 2600);
}

export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const cell = v => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t]/.test(s) ? `'${s}` : s;   // 避免 Excel 把文字當公式執行
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** BOM 開頭，Excel 打開中文才不會亂碼 */
export const toCSV = rows => `\ufeff${rows.map(r => r.map(cell).join(',')).join('\r\n')}\r\n`;
export const downloadCSV = (name, rows) => download(name, new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }));
