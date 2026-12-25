// 代號 / 名稱搜尋。畫面在 ui/searchView.js。s.zh 是英文版才有的中文原名，兩種都找得到。

export function findStocks(stocks, q) {
  q = q.trim().toUpperCase();
  if (!q) return [];
  const starts = stocks.filter(s => s.code.startsWith(q));
  const names = stocks.filter(s => !s.code.startsWith(q) && `${s.name}\n${s.zh || ''}`.toUpperCase().includes(q));
  return [...starts, ...names].slice(0, 30);
}
