// 行情帶自己往左跑：要不要動、跑到哪裡、要重複幾次。畫面在 ui/tapeView.js。
const KEY = 'tw-stock-radar.tape';
export const SPEED = 40;                  // 每秒跑幾 px

/** 要不要自己動。按過暫停或開始的照他選的；沒按過的，電腦設定成「減少動態效果」就不動 */
export function wants(calm) {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* 無痕模式：照預設 */ }
  return saved === 'on' || saved === 'off' ? saved === 'on' : !calm;
}
export function remember(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* 無痕模式：下次再選一次 */ } }

/** 一組股票寬 set、看得到的寬度 view：要排幾組，跑到最後面才不會露出空白 */
export const copies = (view, set) => (set > 0 && view > 0 ? Math.min(60, Math.ceil(view / set) + 1) : 1);
/** 往左跑了 x。跑完一組就等於回到開頭，往回拖過頭也一樣 */
export const wrap = (x, set) => (set > 0 ? ((x % set) + set) % set : 0);
/** 左邊第一檔看得到的是哪一檔、露出多少。items：[[代號, 左邊的位置, 寬度]] */
export function anchor(items, x) { const it = items.find(([, left, w]) => left + w > x); return it ? { code: it[0], by: x - it[1] } : null; }
/** 名單換過以後要跑到哪裡，原本左邊那一檔才會留在原地。那一檔不在了就不動 */
export function rejoin(items, a, x, set) { const it = a && items.find(([code]) => code === a.code); return wrap(it ? it[1] + a.by : x, set); }
/** 放開手以後還會滑多遠：dt 毫秒後的速度 (px/毫秒)，慢到看不出來就停 */
export function slow(v, dt) { const now = v * Math.exp(-dt / 325); return Math.abs(now) < 0.03 ? 0 : now; }
