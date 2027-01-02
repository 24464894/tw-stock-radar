// 持股分析的計算：錢集中在哪裡、跟 0050 比晃得多大、哪幾檔常一起漲跌。只描述，不打分數，也不說該買或該賣。
// 不碰畫面、不存檔、不連線。持股的金額在 holdings.js 算好，畫面在 ui/holdingsRiskView.js。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 佔比都是「市值 ÷ 有現價的總市值」。沒有現價或匯率的不算，會列出來。
//   * 波動是拿「現在的佔比」往回算：假設這段時間每天都照現在的比例持有。不是使用者真的賺賠。
//   * 每天的漲跌含股利：除權息那天跟參考價比。查不到參考價的那一檔那一天不猜，用其他持股的平均代替。
//   * 一檔至少要有 MIN_DAYS 天的漲跌才算。大家的資料長短不一，就從最短的那一檔開始那天算，最多 MAX_DAYS 天。
//   * 美股台灣收盤時還沒開盤，所以台灣每一天用的是美國前一晚的收盤，再照當天的匯率換成台幣。
import { factor, skippedDays, LIMIT } from './adjust.js';
import { BENCH } from './holdings.js';
import { common } from './market.js';

export const MIN_DAYS = 60, MAX_DAYS = 250, YEAR = 250;
const KNOWN = 0.8;          // 那天至少要有八成的持股知道漲跌，不然整天不算
const COVER = 50;           // 算得到的佔不到一半，就不說「你的持股」怎樣
const US_OLD = 10 * 864e5;
const has = v => v !== null && v !== undefined;
const sum = l => l.reduce((a, b) => a + b, 0), mean = l => sum(l) / l.length;

// ---------- 錢放在哪裡 ----------
/** 一檔屬於哪一群：產業名稱，或 'etf' | 'bond'（債券 ETF）| 'geared'（槓桿、反向 ETF）| 'us' | 'none'（沒有產業資料） */
export function groupOf(s, byCode) {
  if (s.usd) return 'us';
  const ind = byCode.get(s.code)?.industry;
  if (ind !== 'ETF') return ind || 'none';
  return /[BD]$/.test(s.code) ? 'bond' : /[LR]$/.test(s.code) ? 'geared' : 'etf';
}
/** 每個產業佔台股普通股總市值多少 %，拿來對照。算不出市值的不算 */
export function marketShares(stocks) {
  const by = new Map(); let all = 0;
  for (const s of stocks) if (common(s) && s.industry && s.mcap > 0) { by.set(s.industry, (by.get(s.industry) || 0) + s.mcap); all += s.mcap; }
  return new Map([...by].map(([k, v]) => [k, v / all * 100]));
}
/**
 * held：summarize 的 held。回傳 { mv, n, rows: [{ code, name, mv, w }], groups: [{ key, mv, w, codes, market }], top, top3, even, usd, off }
 * even：集中的程度相當於平均分在幾檔（1 ÷ 佔比平方和）。usd：美元資產佔多少 %。off：沒有現價或匯率、沒算進來的代號
 */
export function spread(held, byCode, market = new Map()) {
  const use = held.filter(s => s.mv > 0), mv = sum(use.map(s => s.mv)), off = held.filter(s => !(s.mv > 0)).map(s => s.code);
  if (!use.length) return { mv: 0, n: 0, rows: [], groups: [], off };
  const rows = use.map(s => ({ code: s.code, name: s.name, mv: s.mv, w: s.mv / mv * 100 })).sort((a, b) => b.w - a.w), by = new Map();
  for (const s of use) { const k = groupOf(s, byCode), g = by.get(k) || { key: k, mv: 0, codes: [], market: market.get(k) ?? null }; g.mv += s.mv; g.codes.push(s.code); by.set(k, g); }
  return { mv, n: use.length, rows, groups: [...by.values()].map(g => ({ ...g, w: g.mv / mv * 100 })).sort((a, b) => b.w - a.w),
    top: rows[0], top3: sum(rows.slice(0, 3).map(r => r.w)), even: 1 / sum(rows.map(r => (r.w / 100) ** 2)), usd: sum(use.filter(s => s.usd).map(s => s.mv)) / mv * 100, off };
}

// ---------- 每天的漲跌 ----------
/** 本站的 moves.json（fetcher/moves.py）→ 一檔的 Map(日期 → 漲跌)，沒有這檔就是空的 */
export function ownMoves(doc, code) {
  const [first, list] = doc?.stocks[code] || [0, []];
  return new Map(list.map((v, i) => [doc.dates[first + i], v === null ? null : v / 1e4]));
}
/** 使用者用自己的 token 查來的 (longHistory.getHold) → 同樣的 Map。除權息、減資、分割那天跟參考價比 */
export function longMoves(rec) {
  const out = new Map(), acts = [...rec.res, ...rec.cut, ...rec.split].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); let j = 0;
  rec.px.forEach(([day, close], i) => {
    const got = []; while (j < acts.length && acts[j][0] <= day) got.push(acts[j++]);
    if (!i) return;
    const [before, prev] = rec.px[i - 1], f = got.length ? factor(got, prev) : 1, r = f === null ? null : close / (prev * f) - 1;
    out.set(day, r === null || (!got.length && Math.abs(r) > LIMIT && skippedDays(before, day) > 0) ? null : r);
  });
  return out;
}
/** 美股：bars 是 longHistory.toUs 的格式（拆股和股利都還原在最後一格）；days 是台灣的交易日；fx 是 rates() */
export function usMoves(bars, fx, days) {
  const k = bars.every(b => has(b[6])) ? 6 : 4, out = new Map(); let i = -1, last = null;
  for (const d of days) {
    while (i + 1 < bars.length && bars[i + 1][0] < d) i++;
    const rate = fx?.at(d), b = bars[i], v = b && rate && Date.parse(d) - Date.parse(b[0]) <= US_OLD ? b[k] * rate : null;
    if (last !== null || v !== null) out.set(d, v !== null && last ? v / last - 1 : null);
    last = v;
  }
  return out;
}

// ---------- 統計 ----------
function stat(a, b) {        // 兩串一樣長的數字：變異數、共變異數
  const ma = mean(a), mb = mean(b); let va = 0, vb = 0, c = 0;
  for (let i = 0; i < a.length; i++) { va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; c += (a[i] - ma) * (b[i] - mb); }
  return { va: va / a.length, vb: vb / a.length, cov: c / a.length };
}
const corr = s => (s.va > 1e-14 && s.vb > 1e-14 ? s.cov / Math.sqrt(s.va * s.vb) : null);
/** 從最高點到之後最低點，跌最多的一次：{ pct, from, to }。一路沒跌過是 0 */
export function drawdown(r, days) {
  let v = 1, top = 1, at = null, out = { pct: 0, from: null, to: null };
  r.forEach((x, i) => { v *= 1 + x; if (v > top) { top = v; at = days[i]; } const p = (v / top - 1) * 100; if (p < out.pct - 1e-9) out = { pct: p, from: at, to: days[i] }; });
  return out;
}
const side = (r, days) => { let v = 1; return { move: mean(r.map(Math.abs)) * 100, vol: Math.sqrt(stat(r, r).va * YEAR) * 100, dd: drawdown(r, days), line: r.map(x => ((v *= 1 + x) - 1) * 100) }; };

/**
 * held：summarize 的 held；doc：moves.json；long：Map(代號 → 查來的歷史，沒接 token 就是空的)；fx：rates()。
 * 回傳 { ok, cover 算得到的佔市值 %, left: [{ code, why: 'us' | 'new' | 'none' }], …}。ok = false 就只有前面這些，why 是原因。
 * ok 時還有：{ n 天數, from, to, short 讓期間變短的代號, skipped 沒算的天數, mv 算得到的市值, me, bench: { move 平均一天漲或跌 %, vol 年化波動率 %, dd, line },
 *   beta, corr 跟 0050 的同步程度, rows: [{ code, w 佔算得到的市值 %, part 佔波動 %, move, beta }], pairs: [{ a, b, corr }] 最像的在前, worst: [{ d, me, bench, cash }], days, fm 有沒有用到 FinMind }
 */
export function risk(held, { doc, long = new Map(), fx = null }) {
  const priced = held.filter(s => s.mv > 0), all = sum(priced.map(s => s.mv)), rec = c => { const l = long.get(c); return l?.px?.length ? l : null; };
  const grid = [...new Set([...(doc?.dates || []), ...[BENCH, ...priced.map(s => s.code)].flatMap(c => rec(c)?.px.map(p => p[0]) || [])])].sort().slice(-MAX_DAYS);
  // 同一天兩邊都有，用本站的官方資料；本站沒有或對不起來的，才用查來的補
  let fm = false;
  const line = s => {
    const map = s.usd ? (long.get(s.code)?.us?.length ? usMoves(long.get(s.code).us, fx, grid) : new Map()) : ownMoves(doc, s.code), more = !s.usd && rec(s.code) ? longMoves(rec(s.code)) : null;
    return { usedLong: Boolean(more) || (s.usd && map.size > 0), r: grid.map(d => map.get(d) ?? more?.get(d) ?? null) };
  };
  const left = [], use = [];
  for (const s of priced) {
    const { r, usedLong } = line(s), n = r.filter(has).length, first = r.findIndex(has);
    if (n < MIN_DAYS) left.push({ code: s.code, why: s.usd && !n ? 'us' : n ? 'new' : 'none' }); else { use.push({ code: s.code, name: s.name, mv: s.mv, r, first }); fm ||= usedLong; }
  }
  const mv = sum(use.map(u => u.mv)), cover = all ? mv / all * 100 : 0, base = { cover, left, fm }, bench = line({ code: BENCH }).r;
  if (!use.length || cover < COVER) return { ok: false, why: priced.length ? 'cover' : 'empty', ...base };
  const start = Math.max(...use.map(u => u.first)), days = [], me = [], mk = [], each = use.map(() => []); let skipped = 0;
  for (let i = Math.max(start, bench.findIndex(has)); i >= 0 && i < grid.length; i++) {
    const known = use.filter(u => has(u.r[i])), kw = sum(known.map(u => u.mv));
    if (!has(bench[i]) || kw < mv * KNOWN) { skipped++; continue; }
    const r = sum(known.map(u => u.mv * u.r[i])) / kw;
    days.push(grid[i]); me.push(r); mk.push(bench[i]); use.forEach((u, j) => each[j].push(u.r[i] ?? r));
  }
  if (days.length < MIN_DAYS) return { ok: false, why: 'days', ...base };
  const s = stat(me, mk), rows = use.map((u, j) => { const a = stat(each[j], me), b = stat(each[j], mk), w = u.mv / mv; return { code: u.code, name: u.name, w: w * 100, part: s.va > 1e-14 ? w * a.cov / s.va * 100 : null, move: mean(each[j].map(Math.abs)) * 100, beta: b.vb > 1e-14 ? b.cov / b.vb : null }; }).sort((a, b) => b.w - a.w);
  const pairs = []; for (let a = 0; a < use.length; a++) for (let b = a + 1; b < use.length; b++) { const c = corr(stat(each[a], each[b])); if (c !== null) pairs.push({ a: use[a].code, b: use[b].code, corr: c }); }
  return {
    ok: true, ...base, n: days.length, from: days[0], to: days.at(-1), skipped, mv, short: start > 1 ? use.filter(u => u.first === start).map(u => u.code) : [],
    me: side(me, days), bench: side(mk, days), beta: s.vb > 1e-14 ? s.cov / s.vb : null, corr: corr(s), rows, pairs: pairs.sort((a, b) => b.corr - a.corr),
    worst: days.map((d, i) => ({ d, me: me[i] * 100, bench: mk[i] * 100, cash: me[i] * mv })).sort((a, b) => a.me - b.me).slice(0, 5).filter(x => x.me < 0), days,
  };
}
