// 模擬交易「自己下單」的美股帳本：用美元，跟台股的錢分開。撮合共用 paper.js，這裡只寫跟台股不一樣的規則。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 價格是 IEX 一家交易所的，不是官方的開盤價和收盤價。
//   * 開盤價和限價單要在美東 09:30 前下，收盤價單要在 15:50 前下，不能用已經知道的價格成交。
//   * 手續費照成交金額的百分比，沒有最低收費，沒有交易稅。只能買整股。美股沒有漲跌停。
//   * 沒有股利：本站沒有美股的配息資料。
//   * 拆股當天，庫存和還在等的委託都照比例換算，不到一股的捨去。
//   * 本站的美股股價只留最近 20 個交易日，所以每天的總資產存在帳本裡。太久沒打開，中間那幾天沒有價格，等待中的單也查不到。
import { fresh, clean as cleanBook, settle as run } from './paper.js';
import { US_CODE } from './stockPages.js';
import { dayBars } from './us.js';

const CURVE = 600, DAY = /^\d{4}-\d\d-\d\d$/;
export const CASH = [100, 1e8], FEE = [0, 5], START = { cash: 10000, fee: 0.1 };

/** 美東跟格林威治差幾小時：三月第二個星期日到十一月第一個星期日是夏令時間 */
export function eastern(day) {
  const y = Number(day.slice(0, 4)), sunday = (m, n) => { const w = new Date(Date.UTC(y, m, 1)).getUTCDay(); return new Date(Date.UTC(y, m, 1 + (7 - w) % 7 + 7 * (n - 1))).toISOString().slice(0, 10); };
  return day >= sunday(2, 2) && day < sunday(10, 1) ? 4 : 5;
}
const dayOf = at => { const guess = new Date(at - 4 * 3600e3).toISOString().slice(0, 10); return new Date(at - eastern(guess) * 3600e3).toISOString().slice(0, 10); };

/** splits：[[代號, 日期, 一股變成幾股]]，data.usQuotes() 的 splits */
export const US = splits => ({
  id: 'us', code: US_CODE, cash: CASH, dayOf,
  cutoff: (day, type) => Date.parse(`${day}T${type === 'close' ? '15:50' : '09:30'}:00-0${eastern(day)}:00`),
  costs: (side, code, qty, px, s) => ({ fee: Math.round(qty * px * s.fee) / 100, tax: 0 }),
  tick: p => Math.round(p * 1e4) / 1e4, locked: () => false, floor: Math.floor, splits: () => splits,
});

export const start = (cash = START.cash, fee = START.fee, at = Date.now()) => { const { discount, ...s } = fresh(cash, 0, at); return { ...s, fee, curve: [] }; };
export function clean(s) {
  const base = start(), out = cleanBook(s, US([]), base);
  if (!s || typeof s !== 'object') return base;
  out.fee = Number.isFinite(s.fee) ? Math.min(FEE[1], Math.max(FEE[0], s.fee)) : START.fee;
  out.curve = (Array.isArray(s.curve) ? s.curve : []).filter(p => Array.isArray(p) && DAY.test(p[0]) && Number.isFinite(p[1])).slice(-CURVE).map(p => [p[0], p[1]]);
  return out;
}

/** 網站檔案裡的美股日 K 已經還原拆股，換回當時真正的價格，下單和成交才用同一種價格 */
export function rawBars(doc, code, splits) {
  const mine = splits.filter(x => x[0] === code);
  return dayBars(doc, code).map(b => { const f = mine.reduce((k, [, d, x]) => (b[0] < d ? k * x : k), 1); return f === 1 ? b : [b[0], ...b.slice(1, 5).map(v => v * f), b[5] / f]; });
}

/** 結算。以前每天的總資產從帳本來，有價格的那幾天重算 */
export function settle(s, docs, splits) {
  const r = run(s, docs, [], US(splits)), first = r.curve[0]?.[0] ?? '9999', curve = [...s.curve.filter(p => p[0] < first), ...r.curve].slice(-CURVE);
  const same = curve.length === s.curve.length && curve.every((p, i) => p[0] === s.curve[i][0] && p[1] === s.curve[i][1]);
  return { ...r, curve, state: { ...r.state, curve }, changed: r.changed + (same ? 0 : 1) };
}
