// 把編譯好的策略套在一檔股票的歷史資料上，算出每天的買賣訊號。
// 沒有資料一律用 NaN 表示，碰到 NaN 的條件算「不知道」，最後當作不成立。
// 第 i 天的結果只會用到第 0 到 i 天的資料 (no look-ahead)，tests 會檢查這件事。

import { reportColumns, KEYS as REPORT_KEYS } from './reports.js';
import * as ta from '../ta.js';

const NA = NaN;
const fill = (n, v) => new Float64Array(n).fill(v);

/** 價格基準改變（分割、減資）的位置：指標從那天重新算。規則和 indicators.js 的 segmentStarts 一樣。 */
export function segments(s) {
  const starts = [0];
  for (let i = 1; i < s.n; i++) {
    const ratio = (s.close[i] - (Number.isNaN(s.chg[i]) ? 0 : s.chg[i])) / s.close[i - 1];
    if (ratio < 0.8 || ratio > 1.25) starts.push(i);
  }
  return starts;
}

// ---------------------------------------------------------------- 視窗計算

function rollSum(x, n) {
  const out = fill(x.length, NA);
  let s = 0, bad = 0;
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i])) bad++; else s += x[i];
    if (i >= n) { if (Number.isNaN(x[i - n])) bad--; else s -= x[i - n]; }
    if (i >= n - 1 && bad === 0) out[i] = s;
  }
  return out;
}
export function ma(x, n) { const out = rollSum(x, n); for (let i = 0; i < out.length; i++) out[i] /= n; return out; }

// 起始值和網站其他地方一樣用第一筆，但前 n-1 天還不準，留空
export function ema(x, n, mask = true) {
  const k = 2 / (n + 1), out = fill(x.length, NA);
  let prev = NA, seen = 0;
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i])) continue;
    prev = Number.isNaN(prev) ? x[i] : prev + k * (x[i] - prev);
    seen++;
    if (!mask || seen >= n) out[i] = prev;
  }
  return out;
}

export function rsi(x, n) {
  const out = fill(x.length, NA);
  let prev = NA, seen = 0, ag = 0, al = 0;
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i])) continue;
    if (!Number.isNaN(prev)) {
      const ch = x[i] - prev, up = Math.max(ch, 0), dn = Math.max(-ch, 0);
      seen++;
      if (seen <= n) { ag += up / n; al += dn / n; }
      else { ag = (ag * (n - 1) + up) / n; al = (al * (n - 1) + dn) / n; }
      if (seen >= n) out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
    prev = x[i];
  }
  return out;
}

function extreme(x, n, better) {
  const out = fill(x.length, NA);
  let best = -1, bad = 0;
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i])) bad++;
    if (i >= n && Number.isNaN(x[i - n])) bad--;
    if (best < 0 || best <= i - n) {   // 最大值離開視窗了，重找
      best = -1;
      for (let j = Math.max(0, i - n + 1); j <= i; j++) if (!Number.isNaN(x[j]) && (best < 0 || !better(x[best], x[j]))) best = j;
    } else if (!Number.isNaN(x[i]) && !better(x[best], x[i])) best = i;
    if (i >= n - 1 && bad === 0) out[i] = x[best];
  }
  return out;
}

function std(x, n) {
  const mean = ma(x, n), out = fill(x.length, NA);
  for (let i = n - 1; i < x.length; i++) {
    if (Number.isNaN(mean[i])) continue;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (x[j] - mean[i]) ** 2;
    out[i] = Math.sqrt(s / n);
  }
  return out;
}

function kd(s, n) {
  const ks = fill(s.n, NA), ds = fill(s.n, NA);
  const hh = extreme(s.high, n, (a, b) => a > b), ll = extreme(s.low, n, (a, b) => a < b);
  let k = 50, d = 50;
  for (let i = n - 1; i < s.n; i++) {
    const rsv = hh[i] === ll[i] ? 50 : (s.close[i] - ll[i]) / (hh[i] - ll[i]) * 100;
    k = k * 2 / 3 + rsv / 3; d = d * 2 / 3 + k / 3;
    ks[i] = k; ds[i] = d;
  }
  return [ks, ds];
}

const zip = (a, b, f) => { const out = new Float64Array(a.length); for (let i = 0; i < a.length; i++) out[i] = f(a[i], b[i]); return out; };
const map = (a, f) => { const out = new Float64Array(a.length); for (let i = 0; i < a.length; i++) out[i] = f(a[i]); return out; };
const bool = v => (v ? 1 : 0);

function shift(x, n) { const out = fill(x.length, NA); for (let i = n; i < x.length; i++) out[i] = x[i - n]; return out; }
function cross(a, b, up) {
  const out = fill(a.length, NA);
  for (let i = 1; i < a.length; i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i]) || Number.isNaN(a[i - 1]) || Number.isNaN(b[i - 1])) continue;
    out[i] = bool(up ? a[i - 1] <= b[i - 1] && a[i] > b[i] : a[i - 1] >= b[i - 1] && a[i] < b[i]);
  }
  return out;
}
const finite = v => (Number.isFinite(v) ? v : NA);

function macdLines(s, fast, slow, signal) {
  const ef = ema(s.close, fast, false), es = ema(s.close, slow, false);
  const raw = zip(ef, es, (a, b) => a - b), sig = ema(raw, signal, false);
  const from = Math.max(fast, slow) - 1;
  const cut = (x, at) => x.map((v, i) => (i < at ? NA : v));
  const osc = zip(raw, sig, (a, b) => a - b);
  return { dif: cut(raw, from), dea: cut(sig, from + signal - 1), osc: cut(osc, from + signal - 1) };
}

// 跟線圖共用 ta.js 的指標：那邊用一般陣列，沒有資料是 null
const plain = s => (s.plain ??= Object.fromEntries(['open', 'high', 'low', 'close', 'volume'].map(k => [k, Array.from(s[k], v => (Number.isNaN(v) ? 0 : v))])));
const back = list => Float64Array.from(list, v => (v === null || v === undefined || !Number.isFinite(v) ? NA : v));
const chart = f => (_, c, s) => { const { open: o, high: h, low: l, close: x, volume: v } = plain(s); return back(f({ o, h, l, c: x, v }, ...c)); };
const either = ([a, b]) => a.map((v, i) => v ?? b[i]);

const CALL = {
  vwma: chart((x, n) => ta.vwma(x.h, x.l, x.c, x.v, n)),
  supertrend: chart((x, n, m) => either(ta.supertrend(x.h, x.l, x.c, n, m))),
  sar: chart((x, step, max) => ta.sar(x.h, x.l, step, max)),
  conv: chart((x, n) => ta.ichimoku(x.h, x.l, x.c, n).conv),
  base: chart((x, n) => ta.ichimoku(x.h, x.l, x.c, 9, n).base),
  span_a: chart((x, a, b) => ta.ichimoku(x.h, x.l, x.c, a, b).spanA.slice(0, x.c.length)),
  span_b: chart((x, n, b) => ta.ichimoku(x.h, x.l, x.c, 9, b, n).spanB.slice(0, x.c.length)),
  plus_di: chart((x, n) => ta.dmi(x.h, x.l, x.c, n)[0]),
  minus_di: chart((x, n) => ta.dmi(x.h, x.l, x.c, n)[1]),
  adx: chart((x, n) => ta.dmi(x.h, x.l, x.c, n)[2]),
  cci: chart((x, n) => ta.cci(x.h, x.l, x.c, n)),
  wr: chart((x, n) => ta.williams(x.h, x.l, x.c, n)),
  psy: chart((x, n) => ta.psy(x.c, n)),
  mfi: chart((x, n) => ta.mfi(x.h, x.l, x.c, x.v, n)),
  boll_bw: chart((x, n) => { const [u, m, l] = ta.boll(x.c, n); return u.map((a, i) => (a === null || !m[i] ? null : (a - l[i]) / m[i] * 100)); }),
  obv: chart(x => ta.obv(x.c, x.v)),
  pattern: chart((x, k) => x.c.map((_, i) => (i < 5 ? null : bool(ta.patternsAt(x.o, x.h, x.l, x.c, i).includes(k))))),
  wma: ([x], [n]) => {
    const out = fill(x.length, NA), w = n * (n + 1) / 2;
    for (let i = n - 1; i < x.length; i++) { let s = 0; for (let j = 0; j < n; j++) s += x[i - j] * (n - j); out[i] = s / w; }
    return out;
  },
  ma: ([x], [n]) => ma(x, n),
  ema: ([x], [n]) => ema(x, n),
  rsi: ([x], [n]) => rsi(x, n),
  k: (_, [n], s) => kd(s, n)[0],
  d: (_, [n], s) => kd(s, n)[1],
  dif: (_, [f, w], s) => macdLines(s, f, w, 1).dif,
  dea: (_, [f, w, m], s) => macdLines(s, f, w, m).dea,
  osc: (_, [f, w, m], s) => macdLines(s, f, w, m).osc,
  boll_up: (_, [n, m], s) => zip(ma(s.close, n), std(s.close, n), (a, b) => a + m * b),
  boll_low: (_, [n, m], s) => zip(ma(s.close, n), std(s.close, n), (a, b) => a - m * b),
  atr: (_, [n], s) => {   // Wilder ATR
    const out = fill(s.n, NA);
    let a = 0;
    for (let i = 1; i < s.n; i++) {
      const pc = s.close[i - 1], tr = Math.max(s.high[i] - s.low[i], Math.abs(s.high[i] - pc), Math.abs(s.low[i] - pc));
      a = i <= n ? a + tr / n : (a * (n - 1) + tr) / n;
      if (i >= n) out[i] = a;
    }
    return out;
  },
  bias: (_, [n], s) => zip(s.close, ma(s.close, n), (c, m) => finite((c / m - 1) * 100)),
  vol_ratio: (_, [n], s) => zip(s.volume, ma(s.volume, n), (v, m) => finite(v / m)),
  highest: ([x], [n]) => extreme(x, n, (a, b) => a > b),
  lowest: ([x], [n]) => extreme(x, n, (a, b) => a < b),
  sum: ([x], [n]) => rollSum(x, n),
  count: ([x], [n]) => rollSum(x, n),
  std: ([x], [n]) => std(x, n),
  change: ([x], [n]) => zip(x, shift(x, n), (a, b) => a - b),
  roc: ([x], [n]) => zip(x, shift(x, n), (a, b) => finite((a / b - 1) * 100)),
  ref: ([x], [n]) => shift(x, n),
  cross_up: ([a, b]) => cross(a, b, true),
  cross_down: ([a, b]) => cross(a, b, false),
  streak: ([x]) => { let k = 0; return map(x, v => { k = v === 1 ? k + 1 : 0; return Number.isNaN(v) ? NA : k; }); },
  abs: ([x]) => map(x, Math.abs),
  max: ([a, b]) => zip(a, b, (x, y) => Math.max(x, y)),
  min: ([a, b]) => zip(a, b, (x, y) => Math.min(x, y)),
};

const CMP = { '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '==': (a, b) => a === b, '!=': (a, b) => a !== b };

const SERIES_OF = {
  turnover: s => zip(s.close, s.volume, (c, v) => c * v / 10),   // 張 × 1000 股 × 價格 ÷ 10000 = 萬元
  chg_pct: s => {
    const out = fill(s.n, NA);
    for (let i = 0; i < s.n; i++) { const ref = s.close[i] - s.chg[i]; if (ref > 0) out[i] = s.chg[i] / ref * 100; }
    return out;
  },
  margin_chg: s => zip(s.margin, s.marginPrev, (a, b) => a - b),
  short_chg: s => zip(s.short, s.shortPrev, (a, b) => a - b),
};

// 步驟清單保證「用到的都排在前面」，照順序算一遍就好，不用遞迴
function evalSegment(prog, s) {
  const val = new Array(prog.nodes.length);
  prog.nodes.forEach((nd, i) => {
    const x = nd.a ? nd.a.map(j => val[j]) : [];
    switch (nd.op) {
      case 'num': val[i] = fill(s.n, nd.v); break;
      case 'series': val[i] = (SERIES_OF[nd.name] ? SERIES_OF[nd.name](s) : s[nd.name]); break;
      case 'mine': val[i] = s.mine[nd.k]; break;
      case 'call': val[i] = CALL[nd.fn](x, nd.c, s); break;
      case 'cmp': { const f = CMP[nd.v]; val[i] = zip(x[0], x[1], (a, b) => (Number.isNaN(a) || Number.isNaN(b) ? NA : bool(f(a, b)))); break; }
      case 'and': val[i] = zip(x[0], x[1], (a, b) => (a === 0 || b === 0 ? 0 : a + b === 2 ? 1 : NA)); break;
      case 'or': val[i] = zip(x[0], x[1], (a, b) => (a === 1 || b === 1 ? 1 : a + b === 0 ? 0 : NA)); break;
      case 'not': val[i] = map(x[0], a => (Number.isNaN(a) ? NA : 1 - a)); break;
      case 'neg': val[i] = map(x[0], a => -a); break;
      case '+': val[i] = zip(x[0], x[1], (a, b) => a + b); break;
      case '-': val[i] = zip(x[0], x[1], (a, b) => a - b); break;
      case '*': val[i] = zip(x[0], x[1], (a, b) => a * b); break;
      case '/': val[i] = zip(x[0], x[1], (a, b) => finite(a / b)); break;
      default: throw new Error(`未知的步驟 ${nd.op}`);
    }
  });
  return val;
}

const COLUMNS = ['open', 'high', 'low', 'close', 'volume', 'chg', 'foreign', 'trust', 'dealer', 'insti', 'margin', 'marginPrev', 'short', 'shortPrev'];
function slice(s, a, b, more) {
  const out = { n: b - a };
  for (const c of COLUMNS) out[c] = s[c].subarray(a, b);
  if (s.mine) out.mine = s.mine.map(x => x.subarray(a, b));
  if (more) for (const c of REPORT_KEYS) out[c] = more[c].subarray(a, b);
  return out;
}

/**
 * 算出一檔股票每天的訊號。
 * 回傳 { buy, sell, rank, seg }：buy / sell 是每天 0 或 1，rank 是每天的排序數字（預設成交金額），
 * seg[i] = 1 代表這天開始是新的價格基準。用到季報或營收時多一個 since：第幾根 K 線才開始有數字（都沒有是 -1）。
 */
export function signals(prog, s) {
  if (prog.mine && !s.mine) throw new Error('指標還沒有算好，請再按一次');
  const starts = segments(s), more = prog.uses.includes('fin') ? reportColumns(s) : null;
  const buy = new Uint8Array(s.n), sell = new Uint8Array(s.n), rank = fill(s.n, NA), seg = new Uint8Array(s.n);
  starts.forEach((from, j) => {
    if (j > 0) seg[from] = 1;
    const part = slice(s, from, starts[j + 1] ?? s.n, more);
    const val = evalSegment(prog, part);
    const r = prog.rank !== null ? val[prog.rank] : SERIES_OF.turnover(part);
    for (let i = 0; i < part.n; i++) {
      buy[from + i] = val[prog.buy][i] === 1 ? 1 : 0;
      if (prog.sell !== null) sell[from + i] = val[prog.sell][i] === 1 ? 1 : 0;
      rank[from + i] = r[i];
    }
  });
  if (!more) return { buy, sell, rank, seg };
  const used = prog.nodes.filter(nd => nd.op === 'series' && Object.hasOwn(more, nd.name)).map(nd => more[nd.name]);
  return { buy, sell, rank, seg, since: s.close.findIndex((_, i) => used.some(c => !Number.isNaN(c[i]))) };
}
