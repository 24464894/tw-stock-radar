// 上方搜尋框：下拉選單和鍵盤操作。
import { findAll } from '../search.js';
import { stockHref } from '../stockPages.js';
import { sayable } from '../plain/read.js';
import { href as etfHref } from '../etf.js';
import { esc } from './html.js';
import { logo } from './logo.js';

const MARKET = { TWSE: '上市', TPEx: '上櫃' };

/** loadUs() 給美股的名單，第一次用搜尋才下載；讀不到就只找台股 */
export function bindSearch(input, list, stocks, loadUs) {
  let items = [], active = 0, us = [];
  const ready = () => loadUs().then(l => { if (us === l) return; us = l; if (input.value.trim() && document.activeElement === input) { items = find(input.value); draw(); } });
  const close = () => { list.hidden = true; };
  const go = code => { if (!code) return; input.value = ''; close(); input.blur(); location.hash = stockHref(code); };

  const say = () => { const q = input.value.trim(); input.value = ''; close(); input.blur(); location.hash = `#/screener?say=${encodeURIComponent(q)}`; };

  const find = q => findAll(stocks, us, q);
  const asksEtf = () => /ETF/i.test(input.value), toEtf = () => { input.value = ''; close(); input.blur(); location.hash = etfHref(); };     // 打「ETF」「高股息 ETF」是想找一類，不是一檔
  const draw = () => {
    list.innerHTML = items.map((s, i) => `<li data-hook="search-hit" data-code="${esc(s.code)}" class="${i === active ? 'active' : ''}">
      ${logo(s.code, s.name, 'sm')}<span class="code">${esc(s.code)}</span><span>${esc(s.name)}</span><span class="mkt">${MARKET[s.market] || '美股'}</span></li>`).join('')
      || (asksEtf() ? '' : sayable(input.value) ? `<li data-hook="search-say" data-say class="active"><span></span><span></span><span>用這句話選股</span><span></span></li>` : '<li><span></span><span></span><span class="muted">找不到</span><span></span></li>');
    if (asksEtf()) list.insertAdjacentHTML('beforeend', `<li data-hook="search-etf" data-etf class="${items.length ? '' : 'active'}"><span></span><span></span><span>看全部 ETF</span><span></span></li>`);
    list.hidden = false;
  };

  input.addEventListener('focus', ready);
  input.addEventListener('input', () => { items = find(input.value); active = 0; input.value.trim() ? draw() : close(); });
  const enter = async () => {
    const q = input.value.trim().toUpperCase();
    if (!items.length && q) { await ready(); items = find(q); }        // 打得比名單下載還快
    if (!items.length && asksEtf()) toEtf(); else if (!items.length && sayable(input.value)) say(); else go(items[active]?.code || q);
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, items.length - 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') enter();
    else if (e.key === 'Escape') { input.value = ''; close(); input.blur(); }
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li[data-code], li[data-say], li[data-etf]'); if (li) { e.preventDefault(); if (li.dataset.code) go(li.dataset.code); else if ('etf' in li.dataset) toEtf(); else say(); } });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 100));   // 馬上又回來搜尋的話不要關掉新的清單

  // 在圖表上直接打數字或英文字母，就會跳到搜尋框
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
    if (e.key === '/') { e.preventDefault(); input.focus(); }
    else if (/^[0-9a-zA-Z]$/.test(e.key)) { input.focus(); }
  });
}
