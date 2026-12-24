// 代號 / 名稱搜尋。畫面在 ui/searchView.js。

export function findStocks(stocks, q) {
  q = q.trim().toUpperCase();
  if (!q) return [];
  const starts = stocks.filter(s => s.code.startsWith(q));
  const names = stocks.filter(s => !s.code.startsWith(q) && s.name.toUpperCase().includes(q));
  return [...starts, ...names].slice(0, 30);
}
