// 首頁市場總覽的計算，全部由 snapshot.json 算出來。畫面在 ui/overviewView.js。
import { freshRows } from './screener.js';
import { marginNote } from './chips.js';
import { common as isStock } from './market.js';   // 普通股；0050 這種 4 碼 ETF 不算


const step = p => (p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5);   // 升降單位
/** 今天的漲跌是跟哪個價格比（前一天收盤，除權息那天是參考價）。快照沒有，用收盤價和漲跌幅推回來；漲跌幅只到小數兩位，所以再對齊升降單位（ETF 的比較小） */
export function refPrice(r) {
  const raw = r.close / (1 + r.chg_pct / 100), t = /^00/.test(r.code) ? (raw < 50 ? 0.01 : 0.05) : step(raw), snap = Math.round(raw / t) * t;
  return Math.abs(snap - raw) / raw < 1e-4 ? snap : raw;
}
/** 1 = 收在漲停、-1 = 收在跌停。用參考價和升降單位算漲跌停價（同 fetcher/recap.py） */
export function limitOf(r) {
  if (!(Math.abs(r.chg_pct) > 9)) return 0;
  const ref = refPrice(r), up = ref * 1.1, down = ref * 0.9;
  if (Math.abs(r.close - Math.floor(up / step(up) + 1e-6) * step(up)) < 0.005) return 1;
  return Math.abs(r.close - Math.ceil(down / step(down) - 1e-6) * step(down)) < 0.005 ? -1 : 0;
}
export function breadth(rows) {
  let up = 0, down = 0, flat = 0, limitUp = 0, limitDown = 0;
  for (const r of rows) {
    if (r.chg_pct === null) continue;
    if (r.chg_pct > 0) up++; else if (r.chg_pct < 0) down++; else flat++;
    const hit = limitOf(r);
    if (hit > 0) limitUp++; else if (hit < 0) limitDown++;
  }
  return { up, down, flat, limitUp, limitDown, total: up + down + flat };
}

/** 漲跌幅分布：21 格，中間是平盤，往外每格 1%，超過 10% 的算在最外面那格 */
export function distribution(rows) {
  const n = Array(21).fill(0);
  for (const { chg_pct: p } of rows) if (p !== null && p !== undefined) n[10 + Math.sign(p) * Math.min(10, Math.ceil(Math.abs(p)))]++;
  return n;
}

const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
const by = (k, dir) => (a, c) => ((a[k] ?? -Infinity) > (c[k] ?? -Infinity) ? dir : (a[k] ?? -Infinity) < (c[k] ?? -Infinity) ? -dir : 0);
const top = (rows, k, dir, n = 8) => [...rows].filter(r => r[k] !== null && r[k] !== undefined).sort(by(k, dir)).slice(0, n);

export function overview(snapshot) {
  const all = freshRows(snapshot.stocks), stocks = all.filter(isStock), tpex = all.filter(r => r.market === 'TPEx');
  const liquid = stocks.filter(r => r.volume >= 500 && r.chg_pct !== null);
  return {
    count: all.length, all: breadth(stocks), twse: breadth(stocks.filter(r => r.market === 'TWSE')), tpex: breadth(stocks.filter(r => r.market === 'TPEx')),
    dist: distribution(stocks),
    volume: sum(all, 'volume'), margin: all.some(r => r.margin_chg !== null && r.margin_chg !== undefined) ? sum(all, 'margin_chg') : null, marginNote: marginNote(all, snapshot.date),
    tpexInsti: sum(tpex, 'insti_total'), busiest: top(stocks, 'volume', -1, 1)[0],
    ranks: { gainers: top(liquid, 'chg_pct', -1), losers: top(liquid, 'chg_pct', 1), volume: top(all, 'volume', -1), insti: top(tpex, 'insti_total', -1), marginUp: top(all, 'margin_chg', -1), marginDown: top(all, 'margin_chg', 1) },
  };
}
