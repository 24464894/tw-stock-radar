// 自選清單的畫面。清單本身在 watchlist.js 和 store.js。
import { getList, getUsList, addTo, removeFrom, ranking, tapeCodes } from '../watchlist.js';
import { fmt } from '../format.js';
import { stockHref } from '../stockPages.js';
import { esc, cls } from './html.js';
import { iexCredit } from './stockNav.js';

const failed = err => alert(`自選清單沒存成功：${err.message}`);

const chg = s => (s.chg_pct === null || s.chg_pct === undefined ? '—' : `${s.chg_pct > 0 ? '+' : ''}${s.chg_pct.toFixed(2)}%`);
/** 一列：代號、名稱、成交值、價格、漲跌 */
const cell = (code, s, sub) => `<span class="ico" aria-hidden="true">${esc([...(s.name || code)][0])}</span><span class="sym"><b>${esc(code)}</b><span>${esc(s.name)}${sub}</span></span><span class="px"><b>${s.close ?? '—'}</b><span class="${cls(s.chg_pct)}">${chg(s)}</span></span>`;

/** usBy：美股的 代號 → 價格，還沒下載完就先只列代號 */
export function renderWatchlist(ul, byCode, current, usBy = null) {
  const list = getList(byCode), us = getUsList();
  const row = (code, s) => `<li data-hook="watch-row" data-code="${esc(code)}" class="${code === current ? 'active' : ''}">${cell(code, s, '')}<button class="rm" data-hook="watch-remove" data-rm="${esc(code)}" title="移除" aria-label="移除">✕</button></li>`;
  ul.innerHTML = (list.map(code => row(code, byCode.get(code))).join('') || '<li class="muted">按 ＋ 把目前這檔加進來</li>')
    + (us.length ? `<li class="wl-us">美股</li>${us.map(code => row(code, usBy?.get(code) || { name: '' })).join('')}<li class="wl-note">${iexCredit()}</li>` : '');
}

const TABS = [['watch', '自選'], ['value', '成交值'], ['up', '漲幅'], ['down', '跌幅']];
const NOTE = { watch: '名稱', value: '全市場前 50', up: '成交值 5 千萬以上', down: '成交值 5 千萬以上' };
let tab = 'watch';
/** 左邊清單的分頁。自選以外的是全市場排行 */
export function renderLists({ tabs, note, watch, rank }, stocks, current) {
  tabs.innerHTML = `${TABS.map(([k, t]) => `<button type="button" data-list="${k}" data-hook="list-${k}" class="${k === tab ? 'active' : ''}" aria-pressed="${k === tab}">${t}</button>`).join('')}<button type="button" data-add data-hook="watch-add" class="icon-btn" title="把目前這檔加入自選" aria-label="把目前這檔加入自選">＋</button>`;
  note.textContent = NOTE[tab];
  watch.hidden = tab !== 'watch'; rank.hidden = tab === 'watch';
  if (tab !== 'watch') rank.innerHTML = ranking(stocks, tab).map(s => `<li data-hook="list-row" data-code="${esc(s.code)}" class="${s.code === current ? 'active' : ''}">${cell(s.code, s, ` · ${fmt(s.value, 1)} 億`)}</li>`).join('');
}
export function renderTape(el, byCode, stocks) {
  el.innerHTML = tapeCodes(getList(byCode), stocks).map(c => byCode.get(c)).map(s => `<a href="${esc(stockHref(s.code))}" data-hook="tape-item" class="${cls(s.chg_pct)}"><b>${esc(s.name)}</b><span>${s.close ?? '—'}</span><em>${chg(s)}</em></a>`).join('');
}

export function bindWatchlist({ tabs, watch: ul, rank }, byCode, getCurrent, redraw) {
  rank.addEventListener('click', e => { const li = e.target.closest('li[data-code]'); if (li) location.hash = stockHref(li.dataset.code); });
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
  tabs.addEventListener('click', e => {
    const b = e.target.closest('button'), code = getCurrent(); if (!b) return;
    if (b.dataset.list) { tab = b.dataset.list; redraw(); } else { tab = 'watch'; if (code) addTo(byCode, code).catch(failed); redraw(); }
  });
}
