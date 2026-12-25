// 美股（試用）：IEX 交易所的歷史檔整理成的日 K 和 30 分 K。畫面在 ui/usView.js。
// 只有 IEX 一家的成交：價格是 IEX 的最後成交價，不是官方收盤價；成交量不能當全市場看。
import { has } from './format.js';

export const CREDIT = 'Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the ';     // IEX 條款第 1 條規定的文字，不能改
export const CREDIT_LINK = 'IEX Historical Data Terms of Use', TERMS = 'https://www.iex.io/legal/hist-data-terms';
export const SORTS = [['up', '漲最多'], ['down', '跌最多'], ['week', '這段漲最多'], ['amt', 'IEX 成交最多']];
export const LIMIT = 100;

/** 每檔最新一天的數字。chg 跟前一天比、total 從第一天收盤到最後一天 */
export function rows(doc) {
  return doc.stocks.map(s => {
    const n = s.bars.length, last = s.bars[n - 1], c = i => s.bars[i]?.[3];
    return { code: s.code, name: s.name, amt: s.amt, close: last[3], high: last[1], low: last[2], open: last[0],
      diff: n > 1 ? last[3] - c(n - 2) : null, chg: n > 1 ? (last[3] / c(n - 2) - 1) * 100 : null, total: n > 1 ? (last[3] / c(0) - 1) * 100 : null };
  });
}

const starts = (r, q) => r.code.startsWith(q), like = (r, q) => starts(r, q) || r.name.toUpperCase().includes(q);
/** f: { q 搜尋, chg 今天至少漲幾 %, price 股價至少, amt IEX 成交值至少幾百萬美元 }，空白就不限 */
export function pick(list, f, sort) {
  const q = (f.q || '').trim().toUpperCase(), min = (v, x, k = 1) => x === '' || !has(x) || !Number.isFinite(Number(x)) || (has(v) && v >= Number(x) * k);
  const got = list.filter(r => (!q || like(r, q)) && min(r.chg, f.chg) && min(r.close, f.price) && min(r.amt, f.amt, 1e6));
  const by = { up: (a, b) => (b.chg ?? -1e9) - (a.chg ?? -1e9), down: (a, b) => (a.chg ?? 1e9) - (b.chg ?? 1e9), week: (a, b) => (b.total ?? -1e9) - (a.total ?? -1e9), amt: (a, b) => b.amt - a.amt }[sort];
  got.sort(by);
  return q ? [...got.filter(r => r.code === q), ...got.filter(r => r.code !== q && starts(r, q)), ...got.filter(r => !starts(r, q))] : got;
}

/** 日 K：[日期, 開, 高, 低, 收, 量] */
export const dayBars = (doc, code) => { const s = doc.stocks.find(x => x.code === code); return s ? s.bars.map((b, i) => [doc.days[i], ...b]) : []; };
/** 30 分 K，時間是美東。第 0 根 09:30 開始 */
export function halfHours(doc, code) {
  const at = k => { const m = 570 + k * 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  return (doc.stocks[code] || []).map(([d, k, ...b]) => [`${doc.days[d]} ${at(k)}`, ...b]);
}
/** 沒指定股票時看哪一檔 */
export const firstCode = list => (list.some(r => r.code === 'NVDA') ? 'NVDA' : pick(list, {}, 'amt')[0]?.code);

/** 雅虎財經上這一檔的網址，只當連結用。寫法跟 IEX 不同的代號要換；換不了的（權證、單位）就不給連結 */
export function yahoo(code) {
  const m = /^([A-Z]+)(?:([.-])([A-Z]))?$/.exec(code);
  return m ? `https://finance.yahoo.com/quote/${m[1]}${m[2] ? `-${m[2] === '-' ? 'P' : ''}${m[3]}` : ''}/` : null;
}
