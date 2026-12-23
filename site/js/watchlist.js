// 自選清單 (watchlist)，存在瀏覽器 localStorage。
import { esc } from './screener.js';

const STORE = 'tw-stock-radar.watchlist';
const DEFAULT = ['2330', '2317', '2454', '2308', '2382', '2881', '0050', '0056', '6488', '8069', '3529', '5274'];

export function getList(byCode) {
  const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (saved) return saved.filter(c => byCode.has(c));
  const list = DEFAULT.filter(c => byCode.has(c));
  return list.length ? list : [...byCode.keys()].slice(0, 10);  // 示範資料沒有這些代號時
}
export function setList(list) { localStorage.setItem(STORE, JSON.stringify(list)); }

export function renderWatchlist(ul, byCode, current) {
  const list = getList(byCode);
  ul.innerHTML = list.map(code => {
    const s = byCode.get(code);
    const c = s.chg_pct > 0 ? 'up' : s.chg_pct < 0 ? 'down' : '';
    return `<li data-code="${esc(code)}" class="${code === current ? 'active' : ''}">
      <span class="sym"><b>${esc(code)}</b><span>${esc(s.name)}</span></span>
      <span class="num ${c}">${s.close}</span>
      <span class="chip ${c}">${s.chg_pct === null ? '—' : `${s.chg_pct > 0 ? '+' : ''}${s.chg_pct.toFixed(2)}%`}</span>
      <button class="rm" data-rm="${esc(code)}" title="移除">✕</button></li>`;
  }).join('') || '<li class="muted" style="cursor:default">按 ＋ 把目前這檔加進來</li>';
}

export function bindWatchlist(ul, addBtn, byCode, getCurrent, rerender) {
  ul.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      e.stopPropagation();
      setList(getList(byCode).filter(c => c !== rm.dataset.rm));
      rerender();
      return;
    }
    const li = e.target.closest('li[data-code]');
    if (li) location.hash = `#/chart/${li.dataset.code}`;
  });
  addBtn.onclick = () => {
    const code = getCurrent();
    const list = getList(byCode);
    if (code && !list.includes(code)) { list.push(code); setList(list); }
    rerender();
  };
}
