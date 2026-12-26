// 自選清單的畫面。清單本身在 watchlist.js 和 store.js。
import { getList, getUsList, addTo, removeFrom } from '../watchlist.js';
import { stockHref } from '../stockPages.js';
import { esc, cls } from './html.js';
import { iexCredit } from './stockNav.js';

const failed = err => alert(`自選清單沒存成功：${err.message}`);

/** usBy：美股的 代號 → 價格，還沒下載完就先只列代號 */
export function renderWatchlist(ul, byCode, current, usBy = null) {
  const list = getList(byCode), us = getUsList();
  const row = (code, s) => {
    const c = cls(s.chg_pct);
    return `<li data-hook="watch-row" data-code="${esc(code)}" class="${code === current ? 'active' : ''}">
      <span class="sym"><b>${esc(code)}</b><span>${esc(s.name)}</span></span>
      <span class="num ${c}">${s.close ?? '—'}</span>
      <span class="chip ${c}">${s.chg_pct === null || s.chg_pct === undefined ? '—' : `${s.chg_pct > 0 ? '+' : ''}${s.chg_pct.toFixed(2)}%`}</span>
      <button class="rm" data-hook="watch-remove" data-rm="${esc(code)}" title="移除">✕</button></li>`;
  };
  ul.innerHTML = (list.map(code => row(code, byCode.get(code))).join('') || '<li class="muted" style="cursor:default">按 ＋ 把目前這檔加進來</li>')
    + (us.length ? `<li class="wl-us">美股</li>${us.map(code => row(code, usBy?.get(code) || { name: '' })).join('')}<li class="wl-note">${iexCredit()}</li>` : '');
}

export function bindWatchlist(ul, addBtn, byCode, getCurrent) {
  ul.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      e.stopPropagation();
      removeFrom(byCode, rm.dataset.rm).catch(failed);
      return;
    }
    const li = e.target.closest('li[data-code]');
    if (li) location.hash = stockHref(li.dataset.code);
  });
  addBtn.onclick = () => {
    const code = getCurrent();
    if (code) addTo(byCode, code).catch(failed);
  };
}
