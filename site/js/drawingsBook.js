// 畫線存在哪裡。一檔股票一份，鑰匙是代號；後來加的工具另外存一份，鑰匙是「代號+」。
//
// 為什麼要分兩份：使用者可能另外開著一個還沒更新的舊分頁，或另一台裝置還是舊的網頁。舊網頁讀畫線時會把不認得的工具丟掉，
// 再存一次就真的不見了。它不會去動「代號+」那一份，所以新工具畫的不會被它刪掉。以後再加工具也一樣：
// 不認得的會原封不動存回去（keep）。
import * as userdata from './userdata.js';
import { cleanShapes, NEED } from './drawings.js';

/** 一開始就有的工具。這份名單不要改：加進來的話，舊網頁就會把它刪掉 */
const FIRST = new Set(['trend', 'ray', 'extend', 'arrow', 'hline', 'vline', 'channel', 'fib', 'rect', 'range', 'rr', 'avwap', 'brush', 'text']);
const more = code => `${code}+`;
const saved = key => { const l = userdata.get('drawings', key)?.shapes; return Array.isArray(l) ? l.filter(s => s && typeof s === 'object') : []; };
/** 欄位順序不同也算一樣（資料庫會重排） */
const same = (a, b) => canon(a) === canon(b);
const canon = v => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/** 一檔股票的全部圖形，照畫的順序。z 是它原本排第幾個 */
export function read(code) {
  const out = cleanShapes(saved(code));
  for (const s of saved(more(code)).sort((a, b) => (a.z ?? Infinity) - (b.z ?? Infinity) || 0)) {
    const [c] = cleanShapes([s]); if (c) out.splice(Math.min(Number.isInteger(s.z) ? s.z : out.length, out.length), 0, c);
  }
  return out;
}
/** 存起來。沒有變的那一份不動，才不會把別的分頁剛改的蓋掉 */
export function write(code, shapes) {
  const keep = saved(more(code)).filter(s => typeof s.t === 'string' && !Object.hasOwn(NEED, s.t));
  put(more(code), 2, [...shapes.map((s, z) => ({ ...s, z })).filter(s => !FIRST.has(s.t)), ...keep]);
  put(code, 1, shapes.filter(s => FIRST.has(s.t)));
}
function put(key, v, shapes) {
  const now = userdata.get('drawings', key), next = shapes.length ? { v, shapes } : null;
  if (!same(now ?? null, next)) userdata.set('drawings', key, next);
}
/** 有畫線的股票有幾檔 */
export const count = () => new Set(userdata.keys('drawings').map(k => k.replace(/\+$/, ''))).size;

// ---------- 剛用過的工具，放在左邊那一排 ----------
const STORE = 'tw-stock-radar.draw-tools', KEEP = 3;
let recent = null;
export function recentTools() {
  if (!recent) { try { recent = JSON.parse(localStorage.getItem(STORE)); } catch { /* 壞掉就當沒有 */ } recent = (Array.isArray(recent) ? recent : []).filter(t => NEED[t]).slice(0, KEEP); }
  return recent;
}
/** 從選單選了一個：已經在那一排就不動位置，不然放到最前面 */
export function usedTool(t) {
  if (recentTools().includes(t)) return;
  recent = [t, ...recent].slice(0, KEEP);
  try { localStorage.setItem(STORE, JSON.stringify(recent)); } catch { /* 無痕模式 */ }
}
