// 代號 / 名稱搜尋。畫面在 ui/searchView.js。s.zh 是英文版才有的中文原名，兩種都找得到。

export function findStocks(stocks, q) {
  q = q.trim().toUpperCase();
  if (!q) return [];
  const starts = stocks.filter(s => s.code.startsWith(q));
  const names = stocks.filter(s => !s.code.startsWith(q) && `${s.name}\n${s.zh || ''}`.toUpperCase().includes(q));
  return [...starts, ...names].slice(0, 30);
}

const MAX = 30, ROOM = 12;
/** 上方的搜尋框：台股和美股一起找。美股代號完全一樣的排最前面，其他台股先；兩邊都很多時各留一些 */
export function findAll(stocks, us, q) {
  const tw = findStocks(stocks, q), more = findStocks(us, q), key = q.trim().toUpperCase();
  const same = more.filter(s => s.code === key), rest = more.filter(s => s.code !== key);
  const room = Math.max(MAX - same.length - rest.length, MAX - ROOM);
  return [...same, ...tw.slice(0, room), ...rest].slice(0, MAX);
}
