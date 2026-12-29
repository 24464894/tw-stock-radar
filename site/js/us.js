// 美股（試用）：IEX 交易所的歷史檔整理成的日 K 和 30 分 K。畫面在 ui/usView.js。
// 只有 IEX 一家的成交：價格是 IEX 的最後成交價，不是官方收盤價；成交量不能當全市場看。
import { has } from './format.js';

export const CREDIT = 'Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the ';     // IEX 條款第 1 條規定的文字，不能改
export const CREDIT_LINK = 'IEX Historical Data Terms of Use', TERMS = 'https://www.iex.io/legal/hist-data-terms';
export const SORTS = [['up', '漲最多'], ['down', '跌最多'], ['week', '這段漲最多'], ['amt', 'IEX 成交最多']];
export const LIMIT = 100;

const ODD = 3;       // 原因不明、又差三倍以上的跳動，多半是還沒查到公告的拆股，漲跌幅不能信
/** 每檔最新一天的數字。chg 跟前一天比、total 從第一天收盤到最後一天。中間有太大又原因不明的跳動就不算，免得排到第一名 */
export function rows(doc) {
  return doc.stocks.map(s => {
    const n = s.bars.length, last = s.bars[n - 1], c = i => s.bars[i]?.[3];
    const odd = (s.jumps || []).filter(([, k]) => k >= ODD || k <= 1 / ODD).map(([i]) => i), today = n > 1 && !odd.includes(n - 1);
    return { code: s.code, name: s.name, amt: s.amt, close: last[3], high: last[1], low: last[2], open: last[0],
      diff: today ? last[3] - c(n - 2) : null, chg: today ? (last[3] / c(n - 2) - 1) * 100 : null, total: n > 1 && !odd.length ? (last[3] / c(0) - 1) * 100 : null };
  });
}
const trim = v => String(Math.round(v * 1000) / 1000);
/** 拆股的說法。factor：一股變成幾股 */
export const splitText = f => (f >= 1 ? `1 股拆成 ${trim(f)} 股` : `${trim(1 / f)} 股併成 1 股`);
/** 線圖上要標的日子：[{ day, kind: 'split' | 'jump', text, url }] */
export function events(doc, code) {
  const s = doc.stocks.find(x => x.code === code); if (!s) return [];
  return [...(s.splits || []).map(([i, f, url]) => ({ day: doc.days[i], kind: 'split', text: splitText(f), url: /^https:\/\/www\.sec\.gov\//.test(url) ? url : null })),
    ...(s.jumps || []).map(([i, k]) => ({ day: doc.days[i], kind: 'jump', text: k > 1 ? `收盤變成前一天的 ${trim(k)} 倍` : `收盤只剩前一天的 ${Math.round(k * 100)}%`, url: null }))].sort((a, b) => (a.day < b.day ? -1 : 1));
}

const starts = (r, q) => r.code.startsWith(q), like = (r, q) => starts(r, q) || r.name.toUpperCase().includes(q);
/** f: { only 只留這些代號 (Set)，沒給就不限, q 搜尋, chg 今天至少漲幾 %, price 股價至少, amt IEX 成交值至少幾百萬美元 }，空白就不限 */
export function pick(list, f, sort) {
  const q = (f.q || '').trim().toUpperCase(), min = (v, x, k = 1) => x === '' || !has(x) || !Number.isFinite(Number(x)) || (has(v) && v >= Number(x) * k);
  const got = list.filter(r => (!f.only || f.only.has(r.code)) && (!q || like(r, q)) && min(r.chg, f.chg) && min(r.close, f.price) && min(r.amt, f.amt, 1e6));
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

/** 雅虎財經和 FinMind 用的代號。寫法跟 IEX 不同的要換 (BRK.B → BRK-B)；換不了的（權證、單位）是 null */
export function dashSymbol(code) {
  const m = /^([A-Z]+)(?:([.-])([A-Z]))?$/.exec(code);
  return m ? `${m[1]}${m[2] ? `-${m[2] === '-' ? 'P' : ''}${m[3]}` : ''}` : null;
}
/** 雅虎財經上這一檔的網址，只當連結用 */
export const yahoo = code => { const s = dashSymbol(code); return s && `https://finance.yahoo.com/quote/${s}/`; };
