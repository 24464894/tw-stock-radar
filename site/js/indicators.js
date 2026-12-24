// 技術指標 (technical indicators) — 與 fetcher/indicators.py 同一套公式。
// tests/test_indicators_js.py 會比對兩邊結果一致。

// 「價格基準改變」的位置 (股票分割、減資、大額除權)：前後價格不能直接比，指標要分段算。
// 回傳每一段的起點，第一段一定是 0。規則跟 fetcher/indicators.py 的 last_break 一樣。
export function segmentStarts(bars) {
  const starts = [0];
  for (let i = 1; i < bars.length; i++) {
    const ratio = (bars[i][4] - (bars[i][6] ?? 0)) / bars[i - 1][4];
    if (ratio < 0.8 || ratio > 1.25) starts.push(i);
  }
  return starts;
}

// 每一段各自算指標再接起來。fn 收到切好的陣列，回傳一條或多條線。
export function bySegment(starts, fn, ...series) {
  const parts = starts.map((s, i) => fn(...series.map(x => x.slice(s, starts[i + 1]))));
  if (!Array.isArray(parts[0][0])) return parts.flat();
  return parts[0].map((_, j) => parts.flatMap(p => p[j]));
}

export function sma(values, n) {
  const out = [];
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    s += values[i];
    if (i >= n) s -= values[i - n];
    out.push(i >= n - 1 ? s / n : null);
  }
  return out;
}

export function ema(values, n) {
  const k = 2 / (n + 1);
  const out = [];
  let prev = null;
  for (const v of values) {
    prev = prev === null ? v : prev + k * (v - prev);
    out.push(prev);
  }
  return out;
}

export function kd(highs, lows, closes, n = 9) {
  const ks = [], ds = [];
  let k = 50, d = 50;
  for (let i = 0; i < closes.length; i++) {
    if (i < n - 1) { ks.push(null); ds.push(null); continue; }
    let hh = -Infinity, ll = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hh = Math.max(hh, highs[j]); ll = Math.min(ll, lows[j]); }
    const rsv = hh === ll ? 50 : (closes[i] - ll) / (hh - ll) * 100;
    k = k * 2 / 3 + rsv / 3;
    d = d * 2 / 3 + k / 3;
    ks.push(k); ds.push(d);
  }
  return [ks, ds];
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const ef = ema(closes, fast), es = ema(closes, slow);
  const dif = ef.map((v, i) => v - es[i]);
  const dea = ema(dif, signal);
  const hist = dif.map((v, i) => v - dea[i]);
  return [dif, dea, hist];
}

export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) {
    const ch = closes[i] - closes[i - 1];
    g += Math.max(ch, 0); l += Math.max(-ch, 0);
  }
  let ag = g / n, al = l / n;
  out[n] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  for (let i = n + 1; i < closes.length; i++) {
    const ch = closes[i] - closes[i - 1];
    ag = (ag * (n - 1) + Math.max(ch, 0)) / n;
    al = (al * (n - 1) + Math.max(-ch, 0)) / n;
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}
