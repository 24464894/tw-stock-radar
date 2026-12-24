// 自選清單 (watchlist)。沒登入存在瀏覽器，登入後存在帳號裡（見 store.js）。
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
  return setWatchlist([...list, ...hidden]);
}
export async function addTo(byCode, code) { const list = getList(byCode); if (!list.includes(code)) await save(byCode, [...list, code]); }
export const removeFrom = (byCode, code) => save(byCode, getList(byCode).filter(c => c !== code));
