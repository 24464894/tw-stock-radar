// 我的持股裡的美股：用美元記，算出美元的損益，再照每一筆當天的匯率換成台幣，跟台股加在一起。不碰畫面、不連線。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 買進、賣出、除息各用那天的匯率換成台幣，現在的市值用最新的匯率。使用者自己填了匯率就用他的。
//   * 總損益拆成兩塊：美元賺賠 × 現在的匯率 = 股票賺的；剩下的是匯率賺的。
//   * 股利從 FinMind 的還原價反推 (usDividends.js)，先扣美國 30% 的稅。使用者同一天自己記了「股利調整」，就用使用者的。
//   * 拆股：查到的歷史股價都是拆股還原後的。使用者填的成交價如果剛好是那天還原價的 4 倍，就代表後來 1 股拆成 4 股，
//     股數乘 4、價格除以 4。沒查歷史股價時，用本站自己記的拆股（2026-12-18 以後才有）。
import { replay, todayPl } from './holdings.js';
import { usDividends, WITHHOLD } from './usDividends.js';

const NEAR = 0.03, FIT = 0.01, DAY = 864e5;
const before = (d, n) => new Date(Date.parse(d) - n * DAY).toISOString().slice(0, 10);
// 拆股常見的倍數，和連續拆幾次的乘積：[倍數, 拆了幾次]。小於 1 是併股
const MULTS = (() => {
  const by = new Map([[1, 0]]);
  for (let n = 1; n <= 4; n++) for (const [a, k] of [...by]) if (k === n - 1) for (const b of [2, 3, 4, 5, 7, 10, 20]) if (a * b <= 1000 && !by.has(a * b)) by.set(a * b, n);
  by.delete(1); for (const v of [1.5, 2.5]) by.set(v, 1);
  return [...by, ...[...by].map(([v, n]) => [1 / v, n])];
})();

/**
 * 成交價是拆股以前的，要換算成現在的幾股？回傳 { k, off }。k = 4：那時的 1 股是現在的 4 股。
 * off：價格跟那天對不上，也不像拆股。台灣半夜成交的日期會比美國多一天，所以前一個交易日也算數。
 */
export function splitOf(px, day, bars) {
  let i = -1; for (let lo = 0, hi = bars.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (bars[m][0] <= day) { i = m; lo = m + 1; } else hi = m - 1; }
  if (i < 0 || !(px > 0) || bars[i][0] < before(day, 7)) return { k: 1, off: false };       // 那天附近沒有股價，不猜
  const two = bars.slice(Math.max(0, i - 1), i + 1), lo = Math.min(...two.map(b => b[3])), hi = Math.max(...two.map(b => b[2])), mid = bars[i][4];
  if (px >= lo * (1 - NEAR) && px <= hi * (1 + NEAR)) return { k: 1, off: false };
  const miss = ([k]) => Math.abs(px / k / mid - 1), fit = MULTS.filter(([k]) => px / k >= lo * (1 - FIT) && px / k <= hi * (1 + FIT)).sort((a, b) => a[1] - b[1] || miss(a) - miss(b));
  return fit.length ? { k: fit[0][0], off: false } : { k: 1, off: true };
}
const known = (splits, code, from, to) => splits.reduce((k, [c, d, f]) => (c === code && d > from && d <= to ? k * f : k), 1);

/**
 * 一檔美股。rows：這一檔的紀錄（多帶 i）；ctx: { quote: { name, close, chg_pct }, date: quote 是哪一天的, bars: 查到的歷史股價（longHistory.toUs），沒查就是 null, fx: rates(), splits: 本站自己記的拆股 }。
 * 回傳的樣子跟台股一樣、金額是台幣，多一個 usd 放美元的。沒有匯率就只有美元的 (nofx)。
 */
export function usStock(code, rows, { quote, date, bars, fx, splits = [] }) {
  const last = bars?.at(-1), prev = bars?.at(-2), own = quote?.close ? { date, close: quote.close, chg_pct: quote.chg_pct } : null;
  const x = last && !(own && own.date > last[0]) ? { date: last[0], close: last[4], chg_pct: prev ? (last[4] / prev[4] - 1) * 100 : null } : own;      // 同一天用 FinMind 的：是正式收盤價
  // FinMind 還沒更新到、但本站已經知道的拆股：現價是拆股後的，查來的歷史還是拆股前的，要再換一次
  const late = last && x === own ? known(splits, code, last[0], x.date) : 1;
  const raw = new Map(); let split = false, off = false;
  const use = rows.map(r => {
    const got = r.k === 'a' || r.k === 'i' ? { k: 1, off: false } : bars ? splitOf(r.px, r.d, bars) : null;
    const k = got && r.k !== 'i' ? got.k * (r.k === 'a' ? 1 : late) : x ? known(splits, code, r.d, x.date) : 1, one = k === 1 ? { ...r } : { ...r, qty: r.qty * k, px: r.px / k };
    split ||= k !== 1; off ||= Boolean(got?.off); raw.set(one, { r, k });
    return one;
  });
  const from = rows[0].d, div = bars ? usDividends(bars.filter(b => b[0] >= before(from, 14))) : { ok: false, list: [] };
  const events = div.list.map(([d, gross]) => ({ d, kind: 'div', gross: gross / late, cash: gross / late * (1 - WITHHOLD), stock: 0, mult: 1, back: 0 }));
  const inUsd = replay(use, events, { exact: true }), price = x?.close ?? null;
  for (const l of inUsd.log) if (l.r) { const o = raw.get(l.r); l.r = o.r; if (o.k !== 1) l.k = o.k; }
  const worth = (p, now) => { const mv = p.qty ? (price === null ? null : p.qty * price * now) : 0, float = p.qty ? (mv === null ? null : mv - p.cost) : 0; return { mv, float, floatPct: float !== null && p.cost > 0 ? float / p.cost * 100 : null, total: float === null ? null : float + p.realized + p.divs }; };
  const usd = { ...inUsd, ...worth(inUsd, 1), price, date: x?.date ?? null, today: todayPl({ ...inUsd, log: inUsd.log.map(l => (l.k ? { ...l, r: { ...l.r, qty: l.r.qty * l.k, px: l.r.px / l.k } } : l)) }, x, x?.date, q => q.close / (1 + q.chg_pct / 100)) };

  // 換成台幣再算一次。每一筆都要有匯率，少一筆就整檔不算，不拿別天的湊
  const rate = r => r.fx ?? fx.at(r.d), nofx = !fx.now || use.some(r => !rate(r)) || inUsd.log.some(l => l.e && !fx.at(l.d));
  const base = { code, name: quote?.name || '', price, stale: false, today: null, usd, nofx, checked: Boolean(bars), divOk: div.ok, split, off };
  if (nofx) return { ...inUsd, ...base, cost: 0, realized: 0, divs: 0, fees: 0, flows: [], steps: [], mv: null, float: null, floatPct: null, total: null, px: [] };
  const now = fx.now[1];
  const twd = replay(use.map(r => ({ ...r, px: r.px * rate(r), fee: r.fee * rate(r), tax: r.tax * rate(r) })), events.map(e => ({ ...e, cash: e.cash * (fx.at(e.d) ?? 0) })), { exact: true });
  const w = worth(twd, now);
  return { ...twd, ...base, ...w, now, move: w.total === null ? null : w.total - usd.total * now, px: series(bars || [], x, fx, from, late) };
}
/** 每天的收盤價換成台幣，跟 0050 比要畫走勢 */
function series(bars, x, fx, from, late) {
  const out = []; for (const b of bars) if (b[0] >= before(from, 14)) { const f = fx.at(b[0]); if (f) out.push([b[0], b[4] / late * f]); }
  if (x && fx.now && !(out.at(-1)?.[0] >= x.date)) out.push([x.date, x.close * fx.now[1]]);
  return out;
}
