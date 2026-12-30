// 季節性：把一檔股票的日 K 換成每個月的漲跌，再看過去每年同一個月的表現。畫面在 ui/seasonView.js。
//
// 每天的漲跌是「收盤 ÷ 當天的參考價」，一個月的漲跌是那個月每一天乘起來，從上個月最後一天的收盤算起。
//   * 含股利：除權息、分割、減資都用交易所公布的參考價當基準，所以股利算在報酬裡。
//   * 不含股利：除權息那天照原始股價算，缺口會變成下跌；分割、減資還是用參考價，不然會差好幾倍。
// 對不起來的月份不猜，直接不算：
//   * 收盤價跟前一天不能直接比（早年的除權息、興櫃時期…），又查不到參考價。
//     冷門股隔幾天才成交也會這樣。2011 年起三種參考價都查得到，沒有登記就是單純沒成交，照收盤價算。
//   * 前一個月整月沒有交易。
import { quantile } from './fundamentals.js';
import { FIRST, LISTED, LIMIT, factor, skippedDays } from './adjust.js';

export const MIN_YEARS = 5, FEW_YEARS = 10;
const FROM = FIRST;
const nextMonth = ym => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5)); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };

/**
 * bars: 日 K [日期, 開, 高, 低, 收, 量, 漲跌]；acts: { div, share }，每筆 [日期, 前一天收盤, 參考價]
 * 回傳過完的每個月 [{ ym, adj 含股利 %, raw 不含股利 % }]，照時間排。算不準的月份兩個都是 null。
 */
export function monthly(bars, acts) {
  const days = bars.filter(b => b[0] >= FROM), out = [];
  const queue = k => { const l = [...(acts[k] || [])].sort((a, b) => (a[0] < b[0] ? -1 : 1)); let i = 0; return day => { const got = []; while (i < l.length && l[i][0] <= day) got.push(l[i++]); return got; }; };
  const div = queue('div'), share = queue('share');
  let cur = null;
  for (let i = 0; i < days.length; i++) {
    const [day, , , , close, , chg] = days[i], ym = day.slice(0, 7), prev = days[i - 1]?.[4], d = div(day), s = share(day);
    if (ym !== cur?.ym) {
      if (cur && !cur.first) out.push(cur);
      cur = { ym, adj: 1, raw: 1, ok: cur !== null && nextMonth(cur.ym) === ym, first: cur === null };   // 第一個月沒有起點，不算
    }
    if (prev === undefined) continue;
    const fd = factor(d, prev), fs = factor(s, prev), known = d.length + s.length > 0;
    // 沒有除權息、分割、減資的日子，官方的漲跌要跟前一天的收盤對得起來
    const near = Math.abs(close / prev - 1) <= LIMIT, same = chg === undefined ? near : chg !== null && Math.abs(close - chg - prev) <= Math.max(0.011, prev * 0.003);
    const thin = near && day >= LISTED && skippedDays(days[i - 1][0], day) > 0;
    if (fd === null || fs === null || (!known && !same && !thin)) { cur.ok = false; continue; }
    cur.adj *= close / (prev * fd * fs);
    cur.raw *= close / (prev * fs);
  }
  // 最後一個月還沒過完，不放進去
  // 去掉浮點數的尾巴，不然平盤的月份會變成漲 0.00000000001%
  const pct = g => Math.round((g - 1) * 1e10) / 1e8 || 0;
  return out.map(m => ({ ym: m.ym, adj: m.ok ? pct(m.adj) : null, raw: m.ok ? pct(m.raw) : null }));
}

/**
 * 美股：bars 是 longHistory.toUs 的格式，拆股已經還原。含股利用連股利也還原的收盤價，不含股利用收盤價，都是月底比月底。
 * 前一個月整月沒有交易、或沒有還原價的月份不算。格式跟 monthly 一樣。
 */
export function monthlyUs(bars) {
  const ends = new Map(); for (const b of bars) ends.set(b[0].slice(0, 7), b);      // 每個月最後一個交易日
  const list = [...ends], pct = (a, b) => (a > 0 && b > 0 ? Math.round((a / b - 1) * 1e10) / 1e8 || 0 : null), out = [];
  for (let i = 1; i < list.length - 1; i++) {      // 第一個月沒有起點，最後一個月還沒過完
    const [ym, b] = list[i], [before, a] = list[i - 1], ok = nextMonth(before) === ym;
    out.push({ ym, adj: ok ? pct(b[6], a[6]) : null, raw: ok ? pct(b[4], a[4]) : null });
  }
  return out;
}

/** 最近幾年（0 = 全部），從最後一個過完的月往回數 */
export const recent = (months, years) => (years ? months.slice(-years * 12) : months);

/** 1～12 月各自的統計。key: 'adj' 或 'raw' */
export function byMonth(months, key) {
  return Array.from({ length: 12 }, (_, k) => {
    const list = months.filter(m => Number(m.ym.slice(5)) === k + 1 && m[key] !== null).map(m => ({ year: Number(m.ym.slice(0, 4)), v: m[key] }));
    const sorted = [...list].sort((a, b) => a.v - b.v), v = sorted.map(x => x.v), n = v.length, up = v.filter(x => x > 0).length;
    return { month: k + 1, n, up, share: n ? up / n * 100 : null, avg: n ? v.reduce((a, b) => a + b, 0) / n : null, median: quantile(v, 0.5), worst: sorted[0] ?? null, best: sorted.at(-1) ?? null, list };
  });
}

/** 一年一列，新的在前：[{ year, cells: 12 格, total 全年 }]。格子 undefined = 還沒過完或還沒上市，null = 算不準 */
export function byYear(months, key) {
  const rows = new Map();
  for (const m of months) {
    const y = Number(m.ym.slice(0, 4));
    if (!rows.has(y)) rows.set(y, { year: y, cells: Array(12).fill(undefined) });
    rows.get(y).cells[Number(m.ym.slice(5)) - 1] = m[key];
  }
  // 12 個月都有才算全年
  return [...rows.values()].reverse().map(r => ({ ...r, total: r.cells.every(v => v !== undefined && v !== null) ? (r.cells.reduce((a, v) => a * (1 + v / 100), 1) - 1) * 100 : null }));
}

/** 最常漲和最少漲的月份。年數不到 MIN_YEARS 就不下結論 */
export function summary(stats) {
  const years = Math.min(...stats.map(s => s.n)), most = Math.max(...stats.map(s => s.n));
  if (years < MIN_YEARS) return { years, most, best: null, worst: null };
  const order = [...stats].sort((a, b) => b.share - a.share || b.median - a.median);
  return { years, most, best: order[0], worst: order.at(-1) };
}
