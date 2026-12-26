// 一檔股票的按鈕：去其他頁、加自選、設價位警示。要去哪些頁寫在 stockPages.js，每一頁都用這一份，才不會漏。
import { STOCK_PAGES } from '../stockPages.js';
import { isWatched, toggleWatch } from '../watchlist.js';
import { onChange } from '../store.js';
import { CREDIT, CREDIT_LINK, TERMS } from '../us.js';
import { esc } from './html.js';
import { toast } from './widgets.js';

/** on 是現在這一頁，不用再給它自己的按鈕 */
export const stockLinks = (code, on, cls = 'btn') => STOCK_PAGES.filter(p => p.id !== on).map(p => `<a class="${cls}" href="${esc(p.href(code))}" data-hook="open-${p.id}">${p.label}</a>`).join('');
const starText = on => (on ? '★ 已在自選' : '☆ 加入自選');
export const starButton = (byCode, code) => { const on = isWatched(byCode, code); return `<button type="button" class="btn star" data-star="${esc(code)}" data-hook="stock-star" aria-pressed="${on}">${starText(on)}</button>`; };
export const alertButton = code => `<button type="button" class="btn" data-bell="${esc(code)}" data-hook="stock-alert">＋ 警示</button>`;

/** 按鈕畫在哪一頁都有用。openAlert(code) 打開價位警示對話框 */
export function bindStockButtons(byCode, openAlert) {
  document.addEventListener('click', async e => {
    const s = e.target.closest?.('[data-star]'), b = e.target.closest?.('[data-bell]');
    if (b) openAlert(b.dataset.bell);
    if (!s) return;
    try { toast(await toggleWatch(byCode, s.dataset.star) ? `${s.dataset.star} 加入自選了` : `${s.dataset.star} 從自選移除了`); } catch (err) { toast(`自選清單沒存成功：${err.message}`, true); }
  });
  onChange(() => document.querySelectorAll('[data-star]').forEach(b => { const on = isWatched(byCode, b.dataset.star); b.textContent = starText(on); b.setAttribute('aria-pressed', on); }));
}

/** 美股的價格不管出現在哪一頁，都要附上 IEX 規定的文字 */
export const iexCredit = () => `<p class="muted small iex" data-hook="iex-credit">${CREDIT}<a href="${TERMS}" target="_blank" rel="noopener">${CREDIT_LINK}</a>.</p>`;
