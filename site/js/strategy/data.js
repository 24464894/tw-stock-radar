// 歷史資料：把 fetcher/bundle.py 打包的 history.json 還原成每檔一組陣列。
// 沒有打包檔時（例如本機剛 clone 下來）可以改讀單檔的 daily/<代號>.json。

import { isOn, extend, getFund } from '../longHistory.js';
import { finmindOwn, testDoc } from '../usOwn.js';
import { dayBars } from '../us.js';
import { isUs } from '../stockPages.js';
import { localize } from '../i18n.js';
import { seenFin, seenRev, docReports, fundReports, joinReports } from './reports.js';

const MAX_SINGLE = 60;   // 沒有打包檔時最多一檔一檔讀這麼多

function column(n, list, f) {
  const out = new Float64Array(n).fill(NaN);
  if (list) for (let i = 0; i < n; i++) if (list[i] !== null && list[i] !== undefined) out[i] = f ? f(list[i], i) : list[i];
  return out;
}

function balance(n, bal, prev) {
  let last = 0;
  const now = new Float64Array(n).fill(NaN), before = new Float64Array(n).fill(NaN);
  if (bal) for (let i = 0; i < n; i++) {
    if (prev[i] !== null) before[i] = prev[i] + last;
    if (bal[i] !== null) { last += bal[i]; now[i] = last; }
  }
  return [now, before];
}

/** 打包檔的一檔股票 → { code, name, market, n, day, open, ... } */
export function unpack(p) {
  const n = p.d.length;
  const day = new Int32Array(n), close = new Float64Array(n);
  let d = 0, c = 0;
  const cents = new Float64Array(n);
  for (let i = 0; i < n; i++) { d += p.d[i]; c += p.p[i]; day[i] = d; cents[i] = c; close[i] = c / 100; }
  const rel = list => column(n, list, (v, i) => (cents[i] + v) / 100);
  const [margin, marginPrev] = balance(n, p.a, p.ap);
  const [short, shortPrev] = balance(n, p.s, p.sp);
  return {
    code: p.c, name: p.n, market: p.m, n, day, close,
    open: rel(p.o), high: rel(p.h), low: rel(p.l), volume: column(n, p.v), chg: column(n, p.g, v => v / 100),
    foreign: column(n, p.f), trust: column(n, p.t), dealer: column(n, p.e), insti: column(n, p.i),
    margin, marginPrev, short, shortPrev, reports: { fin: seenFin(p.q), rev: seenRev(p.r) }, unsaid: p.u || [],
  };
}

/** 單檔 JSON (daily/2330.json) → 同樣的格式 */
export function fromDaily(doc, dayIndex) {
  const n = doc.bars.length, bars = doc.bars;
  const by = rows => new Map((rows || []).map(r => [r[0], r]));
  const insti = by(doc.insti), margin = by(doc.margin);
  const from = (m, k) => column(n, bars.map(b => m.get(b[0])?.[k]));
  return {
    code: doc.code, name: doc.name, market: doc.market, n, day: Int32Array.from(bars, b => dayIndex.get(b[0])),
    open: column(n, bars.map(b => b[1])), high: column(n, bars.map(b => b[2])), low: column(n, bars.map(b => b[3])),
    close: column(n, bars.map(b => b[4])), volume: column(n, bars.map(b => b[5])),
    chg: column(n, bars.map((b, i) => (b.length > 6 ? b[6] : i > 0 && b[4] / bars[i - 1][4] >= 0.8 && b[4] / bars[i - 1][4] <= 1.25 ? b[4] - bars[i - 1][4] : null))),
    foreign: from(insti, 1), trust: from(insti, 2), dealer: from(insti, 3), insti: from(insti, 4),
    margin: from(margin, 1), marginPrev: from(margin, 2), short: from(margin, 3), shortPrev: from(margin, 4), reports: withFund(docReports(doc), doc),
    unsaid: bars.flatMap((b, i) => (b.length > 6 ? [] : [i, i + 1])),      // 沒有官方漲跌的是哪幾根，還原股價要知道
  };
}

// 使用者接了 FinMind token 時多了 FinMind 的多年季報 (doc.fund)
const withFund = (own, doc) => (doc.fund ? joinReports(fundReports(doc.fund, doc.code, doc.name), own) : own);

// 每個市場哪幾天有開盤（上市、上櫃缺的日子不一樣）
function withCalendar(dates, stocks) {
  const trading = {};
  for (const s of stocks) {
    const cal = (trading[s.market] ??= new Uint8Array(dates.length));
    for (const d of s.day) cal[d] = 1;
    s.dates = dates;
  }
  return { dates, stocks, trading };
}

/** 只看幾檔時，從這幾檔有資料的第一天算起（對照用的 0050 不算）。上市的歷史比上櫃長，不切掉的話前面會空一大段 */
export function sinceFirst(data) {
  const own = data.stocks.filter(s => s.code !== '0050'), k = Math.min(...(own.length ? own : data.stocks).map(s => s.day[0]));
  if (!(k > 0 && k < Infinity)) return data;
  const dates = data.dates.slice(k);
  const stocks = data.stocks.map(s => {
    const i0 = s.day.findIndex(d => d >= k), from = i0 < 0 ? s.n : i0, cut = Object.fromEntries(Object.entries(s).map(([key, v]) => [key, ArrayBuffer.isView(v) ? v.slice(from) : v]));
    return { ...cut, unsaid: (s.unsaid || []).map(i => Math.max(0, i - from)), n: cut.day.length, day: cut.day.map(d => d - k), dates };
  }).filter(s => s.n);
  return { ...data, dates, stocks, trading: Object.fromEntries(Object.entries(data.trading).map(([m, cal]) => [m, cal.slice(k)])) };
}

export function decode(bundle) {
  if (bundle?.version !== 1) throw new Error('歷史資料的格式不對，請重新整理網頁');
  return withCalendar(bundle.dates, bundle.stocks.map(unpack));
}

export function fromDailyDocs(docs) {
  docs = docs.filter(d => d?.bars?.length);
  const dates = [...new Set(docs.flatMap(d => d.bars.map(b => b[0])))].sort();
  const idx = new Map(dates.map((d, i) => [d, i]));
  return withCalendar(dates, docs.map(d => fromDaily(d, idx)));
}

/**
 * 讀歷史資料。base 是資料夾網址；codes = null 代表全部。
 * 打包檔只抓一次，之後都從記憶體拿。needReports：策略用到季報或營收，單一股票時順便查多年的。siteOnly：只用本站的資料。
 */
export function makeLoader(base, get = u => fetch(u, { cache: 'no-cache' })) {
  let bundle = null;
  const daily = async c => {
    const r = await get(`${base}daily/${encodeURIComponent(c)}.json`);
    return r.ok ? localize(await r.json()) : null;
  };
  // 單一股票（加上對照用的 0050）而且使用者接了 FinMind token：用多年的資料。finmind 給結果標示來源
  async function longRun(codes, needReports) {
    if (codes?.length > 2 || !codes?.length || typeof indexedDB === 'undefined' || !await isOn(true)) return null;
    try {
      const docs = await Promise.all(codes.map(async c => { const d = await daily(c); if (!d) return d; const [x, fund] = await Promise.all([extend(d), needReports && c === codes[0] && !c.startsWith('00') ? getFund(c).catch(() => null) : null]); return { ...x, fund }; }));
      return docs.some(Boolean) ? { ...fromDailyDocs(docs), finmind: true } : null;
    } catch { return null; }   // 查不到就用本站的資料
  }
  /** 美股一次只跑一檔。接了 token 用 FinMind 的多年日 K，沒接就用本站 IEX 的，只有最近幾天 */
  async function foreign(code) {
    const long = typeof indexedDB === 'undefined' ? null : await finmindOwn(code);
    if (long) return { ...fromDailyDocs([{ ...testDoc(long), code }]), finmind: true };
    const r = await get(`${base}us/daily.json`), doc = r.ok ? await r.json() : null, bars = doc ? dayBars(doc, code) : [];
    if (!bars.length) throw new Error(`本站沒有 ${code} 的股價。接上你的 FinMind token 再試一次`);
    const own = { code, bars: bars.map((b, i) => [...b, i ? b[4] - bars[i - 1][4] : null]) };
    return { ...fromDailyDocs([{ ...testDoc(own), code }]), iex: true };
  }
  /** siteOnly：只用本站的台股資料，分享圖用。美股不能放進分享圖，所以不給 */
  return async (codes, needReports = false, siteOnly = false) => {
    if (codes?.length && isUs(codes[0])) {
      if (siteOnly) throw new Error('美股不能做成分享圖');
      return foreign(codes[0]);
    }
    const long = siteOnly ? null : await longRun(codes, needReports);
    if (long) return long;
    bundle ??= get(`${base}history.json`).then(async r => (r.ok ? decode(await localize(await r.json())) : null));
    let all;
    try { all = await bundle; } catch (err) { bundle = null; throw globalThis.navigator?.onLine === false ? new Error('現在沒有網路。回測和策略選股要下載全部股票的歷史，有網路才能跑。') : err; }
    if (all) {
      if (!codes) return all;
      const want = new Set(codes);
      return sinceFirst({ ...all, stocks: all.stocks.filter(s => want.has(s.code)) });
    }
    if (!codes || codes.length > MAX_SINGLE) throw new Error('全市場的歷史資料還沒準備好，請先選「單一股票」或「自選清單」');
    return fromDailyDocs(await Promise.all(codes.map(daily)));
  };
}
