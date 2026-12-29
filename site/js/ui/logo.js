// 股票的圓圈：有公司 logo 就放 logo，沒有就放名稱第一個字。全站都用這一個。
import { logoUrl } from '../logos.js';
import { esc } from './html.js';

/** size：空白是清單的大小 (32px)，sm 是表格裡的，lg 是頁面標題的。旁邊一定要有代號或名稱，這裡只是裝飾，螢幕報讀會跳過 */
export function logo(code, name, size = '') {
  const url = logoUrl(code);
  return `<span class="ico ${size}" data-hook="logo" data-logo="${url ? 1 : 0}" aria-hidden="true">${esc([...(name || code)][0])}${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async">` : ''}</span>`;
}
// 圖還沒來或讀不到時，看到的是底下的字
document.addEventListener('error', e => { if (e.target.matches?.('.ico img')) { e.target.parentElement.dataset.logo = 0; e.target.remove(); } }, true);
