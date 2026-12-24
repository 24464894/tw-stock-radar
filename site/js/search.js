// 代號 / 名稱搜尋，含下拉選單與鍵盤操作。
import { esc } from './screener.js';

export function findStocks(stocks, q) {
  q = q.trim().toUpperCase();
  if (!q) return [];
  const starts = stocks.filter(s => s.code.startsWith(q));
  const names = stocks.filter(s => !s.code.startsWith(q) && s.name.toUpperCase().includes(q));
  return [...starts, ...names].slice(0, 30);
}

export function bindSearch(input, list, stocks) {
  let items = [], active = 0;
  const close = () => { list.hidden = true; };
  const go = code => { if (!code) return; input.value = ''; close(); input.blur(); location.hash = `#/chart/${code}`; };

  const find = q => findStocks(stocks, q);
  const draw = () => {
    list.innerHTML = items.map((s, i) => `<li data-hook="search-hit" data-code="${esc(s.code)}" class="${i === active ? 'active' : ''}">
      <span class="code">${esc(s.code)}</span><span>${esc(s.name)}</span><span class="mkt">${s.market === 'TWSE' ? '上市' : '上櫃'}</span></li>`).join('')
      || '<li><span></span><span class="muted">找不到</span><span></span></li>';
    list.hidden = false;
  };

  input.addEventListener('input', () => { items = find(input.value); active = 0; input.value.trim() ? draw() : close(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, items.length - 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { go(items[active]?.code || input.value.trim().toUpperCase()); }
    else if (e.key === 'Escape') { input.value = ''; close(); input.blur(); }
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li[data-code]'); if (li) { e.preventDefault(); go(li.dataset.code); } });
  input.addEventListener('blur', () => setTimeout(close, 100));

  // 在圖表上直接打數字或英文字母，就會跳到搜尋框
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
    if (e.key === '/') { e.preventDefault(); input.focus(); }
    else if (/^[0-9a-zA-Z]$/.test(e.key)) { input.focus(); }
  });
}
