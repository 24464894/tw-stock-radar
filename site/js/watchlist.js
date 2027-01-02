// 自選清單 (watchlist)，台股和美股都放在同一份。沒登入存在瀏覽器，登入後存在帳號裡（見 store.js）。
import { getWatchlist, setWatchlist, DEFAULT_WATCHLIST, MAX_WATCHLIST } from './store.js';
import { isUs } from './stockPages.js';

// 帳號的資料庫只收英文和數字。美股代號沒有數字，所以把 BRK.B 的「.」存成 0，讀出來再換回來
const MARKS = '.-+=^#*$~/';
const pack = code => (isUs(code) ? code.replace(/[^A-Z]/g, ch => { const i = MARKS.indexOf(ch); if (i < 0) throw new Error('這個代號不能加入自選'); return i; }) : code);
const unpack = code => (isUs(code) ? code.replace(/\d/g, d => MARKS[d]) : code);

/** 台股的自選。有「只看自選」的頁面都用這個 */
export function getList(byCode) {
  const saved = getWatchlist();
  if (saved) return saved.filter(c => byCode.has(c));
  const list = DEFAULT_WATCHLIST.filter(c => byCode.has(c));
  return list.length ? list : [...byCode.keys()].slice(0, 10);  // 示範資料沒有這些代號時
}
/** 有沒有自己的自選。沒有的話 getList 給的是預設的那幾檔 */
export const hasOwnList = () => getWatchlist() !== null;
/** 美股的自選 */
export const getUsList = () => (getWatchlist() || []).filter(isUs).map(unpack);
// 存的時候保留目前資料裡暫時沒有的代號（美股、下市或示範資料），免得被默默刪掉
const all = byCode => [...getList(byCode), ...(getWatchlist() || []).filter(c => !byCode.has(c))];

export const isWatched = (byCode, code) => (isUs(code) ? getUsList() : getList(byCode)).includes(code);
export async function addTo(byCode, code) {
  const list = all(byCode), key = pack(code);
  if (list.includes(key)) return;
  if (list.length >= MAX_WATCHLIST) throw new Error(`自選最多 ${MAX_WATCHLIST} 檔，請先移除一些`);
  // 新的台股接在台股後面、美股接在最後
  await setWatchlist(isUs(code) ? [...list, key] : [...getList(byCode), key, ...list.slice(getList(byCode).length)]);
}
/** 一次加好幾檔，台股、美股都可以，已經有的跳過。回傳真的加了幾檔 */
export async function addMany(byCode, codes) {
  const mine = getList(byCode), list = all(byCode), more = codes.filter(c => byCode.has(c) && !mine.includes(c)), us = codes.filter(isUs).map(pack).filter(c => !list.includes(c)), n = more.length + us.length;
  if (!n) return 0;
  if (list.length + n > MAX_WATCHLIST) throw new Error(`自選最多 ${MAX_WATCHLIST} 檔，請先移除一些`);
  await setWatchlist([...mine, ...more, ...list.slice(mine.length), ...us]);
  return n;
}
export const removeFrom = (byCode, code) => setWatchlist(all(byCode).filter(c => c !== pack(code)));
/** 在自選就移除，不在就加入。回傳現在在不在 */
export async function toggleWatch(byCode, code) {
  const on = isWatched(byCode, code);
  await (on ? removeFrom(byCode, code) : addTo(byCode, code));
  return !on;
}

/** 個股頁左邊清單的排行。漲跌幅只看成交值 5 千萬以上的，免得都是幾乎沒人買賣的股票 */
export const RANKS = { value: s => s.value, up: s => (s.value >= 0.5 ? s.chg_pct : null), down: s => (s.value >= 0.5 && s.chg_pct !== null ? -s.chg_pct : null) };
export const ranking = (stocks, by, n = 50) => stocks.filter(s => s.close && RANKS[by](s) > 0).sort((a, b) => RANKS[by](b) - RANKS[by](a)).slice(0, n);
/** 上面那條行情帶：自選在前，再補成交值最大的 */
export const tapeCodes = (watch, stocks, n = 16) => [...new Set([...watch, ...ranking(stocks, 'value', n).map(s => s.code)])].slice(0, n);
