// 還原股價：把除權息、減資、分割前的價格換算成今天的基準，線圖才不會斷一截；也列出每次是哪一天、差多少，給線圖做記號。
//
// 換算方法：往回走到每個除權息日，之前的價格都乘上「參考價 ÷ 前一天收盤」。最新的價格不變，每天的漲跌幅也是對的。
//   * 參考價是交易所公布的，除息、配股、現金增資都算進去；減資、分割還會把成交量換算成現在的股數。
//   * 查不到參考價就停在那一天，更早的不畫，不拿不準的價格湊。
// sources：從哪裡查來的，前面的優先。每一份 { div, share, since, maxGap }：
//   div 除權息、share 減資和分割，每筆 [日期, 前一天收盤, 參考價, 種類 '息' | '權' | '權息']
//   since 從這天起每一次除權息都有登記，沒寫到的就是沒有；maxGap 沒登記減資的來源用：停了這麼多天以上就不敢說沒有減資
export const FIRST = '1994-10-01';     // FinMind 寫明的起點；更早的漲跌欄位有錯，看不出哪天除權息
export const LISTED = '2011-01-01';    // FinMind 從這天起，除權息、減資、分割三種參考價都有
export const LIMIT = 0.105;            // 一天漲跌停 10%，留一點進位的空間

const next = d => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t; };
/** 兩個成交日中間跳過幾個平日（當天沒成交、停牌，或放假） */
export function skippedDays(a, b) { let n = 0; for (const t = next(a); t.toISOString().slice(0, 10) < b; t.setUTCDate(t.getUTCDate() + 1)) if (t.getUTCDay() % 6) n++; return n; }

/** 同一個開盤日的參考價倍數乘在一起。同一件事被登記兩次（颱風順延、分割和變更面額）只算一次。跟前一天收盤對不上就回 null */
export function factor(list, prev) {
  const seen = []; let f = 1;
  for (const [, before, after] of list) {
    if (!(before > 0) || !(after > 0) || Math.abs(before / prev - 1) > 0.01) return null;
    const r = after / before;
    if (!seen.some(s => Math.abs(s / r - 1) < 0.001)) { seen.push(r); f *= r; }
  }
  return f;
}

/** 照日期一天一天往後問：上一根之後到這一天，登記了哪些 */
const queue = rows => { const l = [...(rows || [])].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); let i = 0; return day => { const got = []; while (i < l.length && l[i][0] <= day) got.push(l[i++]); return got; }; };
const kindOf = list => { const k = new Set(list.flatMap(r => (r[3] ? [...r[3]] : []))); return `${k.has('權') ? '權' : ''}${k.has('息') ? '息' : ''}`; };

/**
 * 每一次跟前一天不能直接比的日子，照時間排：
 *   { i 第幾根, date, prev 前一天收盤, ref 參考價, fd 除權息倍數, fs 減資分割倍數, kind, share 是減資或分割, cash 只有現金股利 }
 * ref 是 null 代表查不到參考價；其中 sure 是看得出那天真的有除權息或減資，不是資料少寫漲跌、或冷門股隔幾天才成交
 */
export function events(bars, sources) {
  const src = sources.filter(Boolean).map(s => ({ ...s, qd: queue(s.div), qs: queue(s.share) })), out = [];
  for (let i = 0; i < bars.length; i++) {
    const [date, , , , close, , chg] = bars[i], got = src.map(s => [s.qd(date), s.qs(date)]);
    if (!i) continue;
    const prev = bars[i - 1][4], [d, s] = got.find(g => g[0].length + g[1].length) || [[], []];
    if (d.length + s.length) {
      const fd = factor(d, prev), fs = factor(s, prev), ok = fd !== null && fs !== null;
      const kind = s.length ? (ok && fs > 1 ? '減資' : '分割') : kindOf(d) || '權息';
      out.push({ i, date, prev, ref: ok ? prev * fd * fs : null, fd, fs, kind, share: s.length > 0, cash: !s.length && kind === '息' });
      continue;
    }
    // 官方漲跌跟前一天的收盤對得起來，就是普通的一天
    const known = chg !== undefined && chg !== null;
    if (known && Math.abs(close - chg - prev) <= Math.max(0.011, prev * 0.003)) continue;
    // 隔幾天才成交的冷門股，官方不寫漲跌。那幾天有查過、沒有登記，就照收盤價接
    const near = Math.abs(close / prev - 1) <= LIMIT, gap = skippedDays(bars[i - 1][0], date);
    if (near && gap && src.some(s2 => s2.since && date >= s2.since && gap <= (s2.maxGap ?? Infinity))) continue;
    out.push({ i, date, prev, ref: null, fd: null, fs: null, kind: '', sure: !near || (chg === null && !gap) });
  }
  return out;
}

const r4 = v => Math.round(v * 1e4) / 1e4;
const KEEP = ['insti', 'margin', 'sbl', 'holders'];
/**
 * 一檔股票 → 還原後的樣子。upto 是歷史回放停在哪一天：只用那天以前的除權息，當天的價格不變。
 * 回傳 { doc 還原後的個股資料, start 從哪一天開始有還原價, stop 為什麼停在那裡（沒有就是從頭都有）, factorAt(日期) 那天的價格要乘多少 }
 */
export function adjust(raw, sources, upto = null) {
  const bars = upto ? raw.bars.filter(b => b[0] <= upto) : raw.bars, n = bars.length, f = new Float64Array(n).fill(1), shares = new Float64Array(n).fill(1);
  const list = events(bars, sources), at = new Map(list.map(e => [e.i, e]));
  let start = 0, stop = null, k = 1, v = 1;
  for (let i = n - 1; i >= 0; i--) {
    f[i] = k; shares[i] = v;
    if (bars[i][0] < FIRST) { start = Math.min(i + 1, n - 1); stop = { date: bars[start][0], early: true }; break; }
    const e = at.get(i); if (!e) continue;
    if (e.ref === null) { start = i; stop = { date: e.date, early: false }; break; }
    k *= e.fd * e.fs; v /= e.fs;
  }
  const out = [];
  for (let i = start; i < n; i++) {
    const b = bars[i], m = f[i], px = m === 1 ? b.slice(1, 5) : b.slice(1, 5).map(x => r4(x * m)), prev = out.at(-1);
    // 平常照官方的漲跌；除權息那天跟參考價比，就是跟還原後的前一天比
    const chg = !prev ? null : at.has(i) || b[6] === undefined || b[6] === null ? r4(px[3] - prev[4]) : m === 1 ? b[6] : r4(b[6] * m);
    out.push([b[0], ...px, shares[i] === 1 ? b[5] : Math.round(b[5] * shares[i]), chg]);
  }
  const from = out[0]?.[0] ?? '', doc = { ...raw, bars: out, adj: true };
  if (start) for (const key of KEEP) if (raw[key]) doc[key] = raw[key].filter(r => r[0] >= from);
  const factorAt = d => { let a = start, z = n - 1; while (a < z) { const mid = (a + z + 1) >> 1; if (bars[mid][0] <= d) a = mid; else z = mid - 1; } return n ? f[a] : 1; };
  return { doc, start: from, stop, factorAt };
}

/** 本站自己存的那一份（data/refs.json）裡，這一檔的除權息。交易所的這兩份檔案只有除權息，沒有減資和分割 */
export function ownSource(refs, code, market) {
  return refs ? { div: refs.rows?.[code] || [], share: [], since: refs.since?.[market] || null, maxGap: 4 } : null;
}
/** FinMind 查來的那一份 (longHistory.getActs) */
export const finSource = acts => (acts ? { div: acts.div, share: acts.share, since: LISTED } : null);
