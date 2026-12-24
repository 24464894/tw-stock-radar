// 自選清單的畫面。清單本身在 watchlist.js 和 store.js。
import { getList, addTo, removeFrom } from '../watchlist.js';
import { esc, cls } from './html.js';

const failed = err => alert(`自選清單沒存成功：${err.message}`);

export function renderWatchlist(ul, byCode, current) {
  const list = getList(byCode);
  ul.innerHTML = list.map(code => {
    const s = byCode.get(code);
    const c = cls(s.chg_pct);
    return `<li data-hook="watch-row" data-code="${esc(code)}" class="${code === current ? 'active' : ''}">
      <span class="sym"><b>${esc(code)}</b><span>${esc(s.name)}</span></span>
      <span class="num ${c}">${s.close}</span>
      <span class="chip ${c}">${s.chg_pct === null ? '—' : `${s.chg_pct > 0 ? '+' : ''}${s.chg_pct.toFixed(2)}%`}</span>
      <button class="rm" data-hook="watch-remove" data-rm="${esc(code)}" title="移除">✕</button></li>`;
  }).join('') || '<li class="muted" style="cursor:default">按 ＋ 把目前這檔加進來</li>';
}

export function bindWatchlist(ul, addBtn, byCode, getCurrent, rerender) {
  ul.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      e.stopPropagation();
      removeFrom(byCode, rm.dataset.rm).catch(failed);
      return;
    }
    const li = e.target.closest('li[data-code]');
    if (li) location.hash = `#/chart/${li.dataset.code}`;
  });
  addBtn.onclick = () => {
    const code = getCurrent();
    if (code) addTo(byCode, code).catch(failed);
  };
}
