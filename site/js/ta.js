// 進階技術指標、K 線型態、K 線轉換。前半段跟 fetcher/ta.py 是同一套公式 (tests/test_ta.py 會比對)。
import { sma, ema } from './indicators.js';

export function boll(closes, n = 20, mult = 2) {
  const mid = sma(closes, n), up = [], lo = [];
  mid.forEach((m, i) => {
    if (m === null) { up.push(null); lo.push(null); return; }
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (closes[j] - m) ** 2;
    const sd = Math.sqrt(s / n);
    up.push(m + mult * sd); lo.push(m - mult * sd);
  });
  return [up, mid, lo];
}

export function trueRange(h, l, c) {
  return c.map((_, i) => (i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[0] - l[0]));
}

export function wilder(values, n, start = 0) {
  const out = new Array(values.length).fill(null);
  if (values.length < start + n) return out;
  let avg = 0;
  for (let i = start; i < start + n; i++) avg += values[i];
  avg /= n;
  out[start + n - 1] = avg;
  for (let i = start + n; i < values.length; i++) { avg = (avg * (n - 1) + values[i]) / n; out[i] = avg; }
  return out;
}

export const atr = (h, l, c, n = 14) => wilder(trueRange(h, l, c), n);

export function dmi(h, l, c, n = 14) {
  const size = c.length, pdm = new Array(size).fill(0), mdm = new Array(size).fill(0);
  for (let i = 1; i < size; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i];
    if (up > dn && up > 0) pdm[i] = up;
    if (dn > up && dn > 0) mdm[i] = dn;
  }
  const tr = wilder(trueRange(h, l, c), n, 1), ps = wilder(pdm, n, 1), ms = wilder(mdm, n, 1);
  const pdi = new Array(size).fill(null), mdi = new Array(size).fill(null), dx = new Array(size).fill(0);
  for (let i = 0; i < size; i++) {
    if (tr[i] === null) continue;
    pdi[i] = tr[i] ? 100 * ps[i] / tr[i] : 0;
    mdi[i] = tr[i] ? 100 * ms[i] / tr[i] : 0;
    const s = pdi[i] + mdi[i];
    dx[i] = s ? 100 * Math.abs(pdi[i] - mdi[i]) / s : 0;
  }
  return [pdi, mdi, wilder(dx, n, n)];
}

const typical = (h, l, c) => c.map((v, i) => (h[i] + l[i] + v) / 3);

export function cci(h, l, c, n = 20) {
  const tp = typical(h, l, c);
  return sma(tp, n).map((m, i) => {
    if (m === null) return null;
    let md = 0;
    for (let j = i - n + 1; j <= i; j++) md += Math.abs(tp[j] - m);
    md /= n;
    return md ? (tp[i] - m) / (0.015 * md) : 0;
  });
}

function extreme(h, l, i, n) {
  let hh = -Infinity, ll = Infinity;
  for (let j = i - n + 1; j <= i; j++) { if (h[j] > hh) hh = h[j]; if (l[j] < ll) ll = l[j]; }
  return [hh, ll];
}

export function williams(h, l, c, n = 14) {
  return c.map((v, i) => {
    if (i < n - 1) return null;
    const [hh, ll] = extreme(h, l, i, n);
    return hh === ll ? -50 : (hh - v) / (hh - ll) * -100;
  });
}

export function mfi(h, l, c, vols, n = 14) {
  const tp = typical(h, l, c), out = new Array(c.length).fill(null);
  for (let i = n; i < c.length; i++) {
    let pos = 0, neg = 0;
    for (let j = i - n + 1; j <= i; j++) {
      if (tp[j] > tp[j - 1]) pos += tp[j] * vols[j]; else if (tp[j] < tp[j - 1]) neg += tp[j] * vols[j];
    }
    out[i] = pos + neg === 0 ? 50 : 100 * pos / (pos + neg);
  }
  return out;
}

export function obv(c, vols) {
  let acc = 0;
  return c.map((v, i) => { if (i && v > c[i - 1]) acc += vols[i]; else if (i && v < c[i - 1]) acc -= vols[i]; return acc; });
}

export function patternsAt(o, h, l, c, i) {
  const found = [], rng = h[i] - l[i];
  if (rng <= 0) return found;
  const body = Math.abs(c[i] - o[i]), top = Math.max(o[i], c[i]), bot = Math.min(o[i], c[i]);
  const upper = h[i] - top, lower = bot - l[i];
  if (body <= rng * 0.1) found.push('doji');
  if (i >= 5 && body > rng * 0.1) {
    if (lower >= 2 * body && upper <= body * 0.5 && c[i - 1] < c[i - 5]) found.push('hammer');
    if (upper >= 2 * body && lower <= body * 0.5 && c[i - 1] > c[i - 5]) found.push('shooting');
  }
  if (i >= 1) {
    const pb = c[i - 1] - o[i - 1], cb = c[i] - o[i];
    if (pb < 0 && cb > 0 && o[i] <= c[i - 1] && c[i] >= o[i - 1] && body > Math.abs(pb)) found.push('bull_engulf');
    if (pb > 0 && cb < 0 && o[i] >= c[i - 1] && c[i] <= o[i - 1] && body > Math.abs(pb)) found.push('bear_engulf');
  }
  if (i >= 2) {
    const r1 = h[i - 2] - l[i - 2], b1 = c[i - 2] - o[i - 2], b2 = Math.abs(c[i - 1] - o[i - 1]);
    const mid1 = (c[i - 2] + o[i - 2]) / 2;
    const small = r1 > 0 && Math.abs(b1) >= r1 * 0.5 && b2 <= Math.abs(b1) * 0.4;
    if (small && b1 < 0 && Math.max(o[i - 1], c[i - 1]) <= mid1 && c[i] > o[i] && c[i] > mid1) found.push('morning');
    if (small && b1 > 0 && Math.min(o[i - 1], c[i - 1]) >= mid1 && c[i] < o[i] && c[i] < mid1) found.push('evening');
    const js = [i - 2, i - 1, i];
    if (js.every(j => h[j] > l[j])) {
      if (js.every(j => c[j] - o[j] >= (h[j] - l[j]) * 0.5) && c[i - 2] < c[i - 1] && c[i - 1] < c[i]) found.push('three_red');
      if (js.every(j => o[j] - c[j] >= (h[j] - l[j]) * 0.5) && c[i - 2] > c[i - 1] && c[i - 1] > c[i]) found.push('three_black');
    }
  }
  return found;
}

// 型態名稱與偏多 (1) / 偏空 (−1) / 中性 (0)
export const PATTERN = {
  bull_engulf: ['多頭吞噬', 1], bear_engulf: ['空頭吞噬', -1], hammer: ['錘子線', 1], shooting: ['流星線', -1], doji: ['十字線', 0],
  morning: ['晨星', 1], evening: ['夜星', -1], three_red: ['紅三兵', 1], three_black: ['黑三兵', -1],
};

// ---------- 以下只有線圖用 ----------

export function wma(values, n) {
  const w = n * (n + 1) / 2;
  return values.map((_, i) => {
    if (i < n - 1) return null;
    let s = 0;
    for (let j = 0; j < n; j++) s += values[i - j] * (n - j);
    return s / w;
  });
}

export const roc = (c, n = 12) => c.map((v, i) => (i >= n && c[i - n] ? (v / c[i - n] - 1) * 100 : null));
export const bias = (c, n = 20) => sma(c, n).map((m, i) => (m ? (c[i] / m - 1) * 100 : null));

/** 心理線：n 天裡有幾 % 是上漲 */
export const psy = (c, n = 12) => c.map((_, i) => {
  if (i < n) return null;
  let up = 0;
  for (let j = i - n + 1; j <= i; j++) if (c[j] > c[j - 1]) up++;
  return up / n * 100;
});

export function donchian(h, l, n = 20) {
  const up = [], lo = [];
  h.forEach((_, i) => { if (i < n - 1) { up.push(null); lo.push(null); } else { const [a, b] = extreme(h, l, i, n); up.push(a); lo.push(b); } });
  return [up, lo, up.map((v, i) => (v === null ? null : (v + lo[i]) / 2))];
}

/** 拋物線停損點 (Parabolic SAR) */
export function sar(h, l, step = 0.02, max = 0.2) {
  const n = h.length, out = new Array(n).fill(null);
  if (n < 2) return out;
  let up = h[1] + l[1] >= h[0] + l[0], af = step, ep = up ? Math.max(h[0], h[1]) : Math.min(l[0], l[1]), s = up ? Math.min(l[0], l[1]) : Math.max(h[0], h[1]);
  out[1] = s;
  for (let i = 2; i < n; i++) {
    s += af * (ep - s);
    if (up) s = Math.min(s, l[i - 1], l[i - 2]); else s = Math.max(s, h[i - 1], h[i - 2]);
    if (up ? l[i] < s : h[i] > s) {          // 反轉
      up = !up; s = ep; ep = up ? h[i] : l[i]; af = step;
    } else if (up ? h[i] > ep : l[i] < ep) { ep = up ? h[i] : l[i]; af = Math.min(max, af + step); }
    out[i] = s;
  }
  return out;
}

/** 超級趨勢：回傳 [多方線, 空方線]，同一時間只有一條有值 */
export function supertrend(h, l, c, n = 10, mult = 3) {
  const a = atr(h, l, c, n), bull = [], bear = [];
  let ub = null, lb = null, up = true;
  for (let i = 0; i < c.length; i++) {
    if (a[i] === null) { bull.push(null); bear.push(null); continue; }
    const mid = (h[i] + l[i]) / 2, u = mid + mult * a[i], d = mid - mult * a[i];
    if (ub === null) { ub = u; lb = d; up = c[i] >= mid; } else {
      const pu = ub, pl = lb;
      ub = u < pu || c[i - 1] > pu ? u : pu;
      lb = d > pl || c[i - 1] < pl ? d : pl;
      if (up && c[i] < lb) up = false; else if (!up && c[i] > ub) up = true;
    }
    bull.push(up ? lb : null); bear.push(up ? null : ub);
  }
  return [bull, bear];
}

/** 一目均衡表。先行帶往前推 shift 根，超出最後一根的部分放在 future (給圖表畫在右邊空白處)。 */
export function ichimoku(h, l, c, a = 9, b = 26, s = 52) {
  const n = c.length, mid = p => c.map((_, i) => { if (i < p - 1) return null; const [x, y] = extreme(h, l, i, p); return (x + y) / 2; });
  const conv = mid(a), base = mid(b), sb = mid(s), shift = b - 1;
  const A = new Array(n + shift).fill(null), B = new Array(n + shift).fill(null);
  for (let i = 0; i < n; i++) {
    if (conv[i] !== null && base[i] !== null) A[i + shift] = (conv[i] + base[i]) / 2;
    B[i + shift] = sb[i];
  }
  const lag = c.map((_, i) => (i + shift < n ? c[i + shift] : null));
  return { conv, base, spanA: A, spanB: B, lag };
}

/** 從第 from 根起算的成交量加權均價 (anchored VWAP)，用典型價估算 */
export function avwap(h, l, c, vols, from = 0) {
  let pv = 0, v = 0;
  return c.map((x, i) => {
    if (i < from) return null;
    pv += (h[i] + l[i] + x) / 3 * vols[i]; v += vols[i];
    return v ? pv / v : null;
  });
}

/** 滾動 n 根的成交量加權均價 */
export function vwma(h, l, c, vols, n = 20) {
  let pv = 0, v = 0;
  const p = typical(h, l, c);
  return c.map((_, i) => {
    pv += p[i] * vols[i]; v += vols[i];
    if (i >= n) { pv -= p[i - n] * vols[i - n]; v -= vols[i - n]; }
    return i >= n - 1 && v > 0 ? pv / v : null;
  });
}

/** 平均 K 線 (Heikin Ashi)。輸入輸出都是 [日期, 開, 高, 低, 收, 量, ...] */
export function heikin(bars) {
  let po = null, pc = null;
  return bars.map(b => {
    const c = (b[1] + b[2] + b[3] + b[4]) / 4;
    const o = po === null ? (b[1] + b[4]) / 2 : (po + pc) / 2;
    po = o; pc = c;
    return [b[0], o, Math.max(b[2], o, c), Math.min(b[3], o, c), c, b[5]];
  });
}

/** 該日期所在的那一週的星期一 (YYYY-MM-DD)，同一週就同一個 key */
export function weekKey(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}

/**
 * 日 K 合成週 K / 月 K。回傳的每根日期是那段期間最後一個交易日；漲跌是跟上一根收盤比。
 * splits：價格基準改變的位置 (indicators.segmentStarts)，那一根的漲跌記 null。
 */
export function resample(bars, tf, splits = [0]) {
  if (tf === 'D') return bars;
  const key = tf === 'W' ? weekKey : iso => iso.slice(0, 7);
  const breaks = new Set(splits.filter(i => i > 0));
  const out = [];
  let k = null, broke = false;
  bars.forEach((b, i) => {
    const kk = key(b[0]);
    if (kk !== k || breaks.has(i)) {        // 分割、減資那天另起一根，前後價格不混在一起
      const prev = out[out.length - 1];
      broke = breaks.has(i);
      out.push([b[0], b[1], b[2], b[3], b[4], b[5], prev && !broke ? b[4] - prev[4] : null]);
      k = kk;
    } else {
      const w = out[out.length - 1], prev = out[out.length - 2];
      w[0] = b[0]; w[2] = Math.max(w[2], b[2]); w[3] = Math.min(w[3], b[3]); w[4] = b[4]; w[5] += b[5];
      w[6] = prev && !broke ? w[4] - prev[4] : null;
    }
  });
  return out;
}

/** 分價量：把每根的量平均分到它的高低價之間。日資料只能估算。 */
export function volumeProfile(bars, from, to, rows = 40) {
  let lo = Infinity, hi = -Infinity;
  for (let i = from; i <= to; i++) { lo = Math.min(lo, bars[i][3]); hi = Math.max(hi, bars[i][2]); }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / rows, up = new Array(rows).fill(0), down = new Array(rows).fill(0);
  for (let i = from; i <= to; i++) {
    const b = bars[i], a = Math.min(rows - 1, Math.floor((b[3] - lo) / step)), z = Math.min(rows - 1, Math.floor((b[2] - lo) / step));
    const each = b[5] / (z - a + 1), side = b[4] >= b[1] ? up : down;
    for (let r = a; r <= z; r++) side[r] += each;
  }
  const total = up.map((v, i) => v + down[i]);
  return { lo, step, up, down, total, poc: total.indexOf(Math.max(...total)) };
}

export { ema };
