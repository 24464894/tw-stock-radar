// 自選清單 (watchlist)。沒登入存在瀏覽器，登入後存在帳號裡（見 store.js）。
import { esc } from './screener.js';
import { getWatchlist, setWatchlist, DEFAULT_WATCHLIST } from './store.js';

export function getList(byCode) {
  const saved = getWatchlist();
  if (saved) return saved.filter(c => byCode.has(c));
  const list = DEFAULT_WATCHLIST.filter(c => byCode.has(c));
  return list.length ? list : [...byCode.keys()].slice(0, 10);  // 示範資料沒有這些代號時
}
// 存的時候保留目前資料裡暫時沒有的代號（例如下市或示範資料），免得被默默刪掉
function save(byCode, list) {
  const hidden = (getWatchlist() || []).filter(c => !byCode.has(c));
  setWatchlist([...list, ...hidden]).catch(err => alert(`自選清單沒存成功：${err.message}`));
}

export function renderWatchlist(ul, byCode, current) {
  const list = getList(byCode);
  ul.innerHTML = list.map(code => {
    const s = byCode.get(code);
    const c = s.chg_pct > 0 ? 'up' : s.chg_pct < 0 ? 'down' : '';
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
      save(byCode, getList(byCode).filter(c => c !== rm.dataset.rm));
      return;
    }
    const li = e.target.closest('li[data-code]');
    if (li) location.hash = `#/chart/${li.dataset.code}`;
  });
  addBtn.onclick = () => {
    const code = getCurrent();
    const list = getList(byCode);
    if (code && !list.includes(code)) { list.push(code); save(byCode, list); }
  };
}
