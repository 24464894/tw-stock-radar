// 個股資料的讀取，和線圖右側個股資訊要用的數字。畫面在 ui/detailsView.js，線圖本身在 workbench.js 和 ui/workbenchView.js。
import { sma, segmentStarts } from './indicators.js';
import { volumeProfile } from './ta.js';
import { localize } from './i18n.js';

export async function loadStock(base, code) {
  const res = await fetch(`${base}daily/${encodeURIComponent(code)}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${code}: ${res.status}`);
  return localize(await res.json());
}

/** doc: 個股檔，snap: 快照裡那一列 → 右側欄要的數字 */
export function details(doc, snap) {
  const b = doc.bars[doc.bars.length - 1], s = { ...snap };
  const ch = b.length > 6 ? b[6] : doc.bars.length > 1 ? b[4] - doc.bars[doc.bars.length - 2][4] : null;
  if (doc.long) {   // 完整歷史補了缺的日子，均線跟線圖用同一份算
    const c = doc.bars.slice(segmentStarts(doc.bars).at(-1)).map(b => b[4]);
    s.ma20 = sma(c, 20).at(-1); s.ma60 = sma(c, 60).at(-1);
    s.bias20 = s.ma20 ? (b[4] / s.ma20 - 1) * 100 : null;
  }
  const range = b[2] - b[3], diff = (x, y) => (x !== null && y !== null ? x - y : null);
  return { s, date: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5], change: ch, pct: s.chg_pct ?? null, pos: range > 0 ? ((b[4] - b[3]) / range) * 100 : 50,
    from: doc.bars[0][0], days: doc.bars.length, insti: (doc.insti || []).slice(-5).reverse(),
    margin: (doc.margin || []).slice(-5).reverse().map(r => ({ date: r[0], margin: r[1], marginChg: diff(r[1], r[2]), short: r[3], shortChg: diff(r[3], r[4]) })) };
}

/** 最近 days 天，每個價位大約成交多少張，價格高的在前。now 是最新收盤價落在的那一格 */
export function priceLevels(doc, days = 60, rows = 12) {
  const bars = doc.bars.slice(Math.max(segmentStarts(doc.bars).at(-1) || 0, doc.bars.length - days)), v = bars.length > 1 ? volumeProfile(bars, 0, bars.length - 1, rows) : null;
  if (!v) return [];
  const max = Math.max(...v.total), close = bars.at(-1)[4], now = Math.min(rows - 1, Math.floor((close - v.lo) / v.step));
  return v.total.map((n, i) => ({ price: v.lo + (i + 0.5) * v.step, volume: Math.round(n), share: max ? (n / max) * 100 : 0, now: i === now })).reverse();
}
