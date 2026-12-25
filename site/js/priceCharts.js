// 只看價格、不看時間的線圖：磚形圖、新價線、卡吉圖、圈叉圖。
// 價格走得夠遠才多一格，所以一格可能是一天，也可能是一個月。全部只用收盤價，盤中有沒有碰到不算。
// 每一種都回傳 { bars, seg, cols, box }：
//   bars  [最後一天, 起點, 高, 低, 終點, 0]，跟 K 棒同一個樣子，線圖引擎和指標可以直接用
//   seg   分割、減資後從哪一格重新開始；前後的價格不能接在一起
//   cols  畫圖要用的細節，跟 bars 一格對一格
//   box   一格多大：{ level(k) 第 k 條格線的價格, pct | fix }
import { trueRange } from './ta.js';

export const PRICE_TYPES = ['renko', 'break', 'kagi', 'pf'];
export const isPriceType = t => PRICE_TYPES.includes(t);
const SIZE = { m: 'auto', pct: 2, fix: 10 };
/** 每一種的設定和預設值。m：auto 依這檔平常一天的波動、pct 固定 %、fix 固定金額 */
export const PRICE_DEFAULTS = { renko: SIZE, break: { n: 3 }, kagi: SIZE, pf: { ...SIZE, rev: 3 } };
export const UNIT = { renko: '塊', break: '條', kagi: '條', pf: '欄' };
const AUTO = { renko: 1, kagi: 2, pf: 0.5 };                     // 一格是平常一天波動的幾倍
const NICE = [0.25, 0.5, 1, 1.5, 2, 3, 4, 5, 7, 10];
const EPS = 1e-9;

const within = (v, lo, hi, def) => { const n = Number(v); return v !== '' && v !== null && v !== undefined && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
export function cleanPriceOpts(all) {
  return Object.fromEntries(Object.entries(PRICE_DEFAULTS).map(([type, d]) => {
    const p = all?.[type] || {}, out = {};
    if (d.m) Object.assign(out, { m: ['auto', 'pct', 'fix'].includes(p.m) ? p.m : d.m, pct: within(p.pct, 0.2, 20, d.pct), fix: within(p.fix, 0.01, 1000, d.fix) });
    if (d.rev) out.rev = Math.round(within(p.rev, 1, 10, d.rev));
    if (d.n) out.n = Math.round(within(p.n, 1, 10, d.n));
    return [type, out];
  }));
}

/** 這檔平常一根波動幾 %（最近 250 根的中位數），換成好記的數字 */
export function autoPct(bars, type) {
  const b = bars.slice(-250), tr = trueRange(b.map(x => x[2]), b.map(x => x[3]), b.map(x => x[4]));
  const p = tr.map((v, i) => v / b[i][4] * 100).filter(v => v > 0).sort((x, y) => x - y);
  if (!p.length) return 1;
  const want = p[p.length >> 1] * AUTO[type];
  return NICE.reduce((best, v) => (Math.abs(Math.log(v / want)) < Math.abs(Math.log(best / want)) ? v : best));
}

/** 一格的大小。% 的格線是等比的，跟從哪一天開始看無關，補上舊資料後格線不會移動 */
export function makeBox(bars, type, o, whole = bars) {
  if (o.m === 'fix') {
    const fix = Math.max(o.fix, Math.max(...bars.map(b => b[4])) * 0.002);   // 太小會畫出幾萬格
    return { fix, level: k => k * fix, index: v => v / fix, below: v => v - fix, above: v => v + fix };
  }
  const pct = o.m === 'pct' ? o.pct : autoPct(whole, type), r = 1 + pct / 100, ln = Math.log(r);
  return { pct, level: k => r ** k, index: v => Math.log(v) / ln, below: v => v * (1 - pct / 100), above: v => v * r };
}

const down = q => Math.floor(q + EPS), up = q => Math.ceil(q - EPS);
const r2 = v => Math.round(v * 100) / 100;

function renko(days, { box }) {
  const out = []; let hi = Math.round(box.index(days[0][4])), lo = hi, from = days[0][0];
  for (const [d, , , , c] of days) {
    const q = box.index(c), before = out.length, add = (a, z) => out.push({ d, a: box.level(a), z: box.level(z), up: z > a });
    while (down(q) > hi) { add(hi, hi + 1); lo = hi++; }
    while (up(q) < lo) { add(lo, lo - 1); hi = lo--; }
    for (let i = before; i < out.length; i++) out[i].from = from;
    if (out.length > before) from = d;
  }
  return out;
}

function lineBreak(days, { n }) {
  const out = []; let from = days[0][0];
  for (const [d, , , , c] of days) {
    const last = out[out.length - 1], add = a => { out.push({ d, from, a, z: c, up: c > a }); from = d; };
    if (!last) { if (c !== days[0][4]) add(days[0][4]); continue; }
    const near = out.slice(-n), top = Math.max(last.a, last.z), bot = Math.min(last.a, last.z);
    if (c > (last.up ? top : Math.max(...near.map(l => Math.max(l.a, l.z))))) add(top);
    else if (c < (last.up ? Math.min(...near.map(l => Math.min(l.a, l.z))) : bot)) add(bot);
  }
  return out;
}

function kagi(days, { box }) {
  const out = [], c0 = days[0][4]; let cur = null;
  for (const [d, , , , c] of days) {
    if (!cur) { if (c >= box.above(c0) || c <= box.below(c0)) out.push(cur = { d, from: days[0][0], a: c0, z: c, up: c > c0 }); continue; }
    if (cur.up ? c > cur.z : c < cur.z) { cur.z = c; cur.d = d; } else if (cur.up ? c <= box.below(cur.z) : c >= box.above(cur.z)) out.push(cur = { d, from: cur.d, a: cur.z, z: c, up: c > cur.z });
  }
  // 粗細：漲過前一個高點變粗，跌破前一個低點變細
  let thick = null;
  out.forEach((k, i) => {
    if (thick === null) thick = k.up;
    const ref = i > 1 ? out[i - 2].z : i ? out[0].a : null;
    const turn = ref !== null && thick !== k.up && (k.up ? k.z > ref : k.z < ref);
    k.parts = turn ? [[k.a, ref, thick], [ref, k.z, !thick]] : [[k.a, k.z, thick]];
    if (turn) thick = !thick;
    k.thick = thick;
  });
  return out;
}

function pointFigure(days, { box, rev }) {
  const out = [], k0 = Math.round(box.index(days[0][4])); let cur = null;
  const start = (d, from, isUp, lo, hi) => out.push(cur = { d, from, up: isUp, lo, hi });
  for (const [d, , , , c] of days) {
    const q = box.index(c), hi = down(q), lo = up(q);
    if (!cur) { if (hi > k0) start(d, days[0][0], true, k0 + 1, hi); else if (lo < k0) start(d, days[0][0], false, lo, k0 - 1); continue; }
    if (cur.up) {
      if (hi > cur.hi) { cur.hi = hi; cur.d = d; } else if (lo <= cur.hi - rev) start(d, cur.d, false, lo, cur.hi - 1);
    } else if (lo < cur.lo) { cur.lo = lo; cur.d = d; } else if (hi >= cur.lo + rev) start(d, cur.d, true, cur.lo + 1, hi);
  }
  for (const k of out) { k.a = box.level(k.up ? k.lo : k.hi); k.z = box.level(k.up ? k.hi : k.lo); }
  return out;
}

const BUILD = { renko, break: lineBreak, kagi, pf: pointFigure };
/** x：workbench.js 的 makeContext 結果。whole：整段 K 棒，回放時自動大小才不會跟著變 */
export function buildPrice(x, type, opts, whole = x.bars) {
  const box = opts.m ? makeBox(x.bars, type, opts, whole) : null, bars = [], cols = [], seg = [];
  let fresh = false;       // 分割、減資後還沒走出新的一格
  x.seg.forEach((s, i) => {
    const part = BUILD[type](x.bars.slice(s, x.seg[i + 1]), { ...opts, box });
    fresh = i > 0 && !part.length;
    if (!part.length) return;
    seg.push(cols.length); part[0].first = true;
    cols.push(...part);
  });
  for (const k of cols) { k.a = r2(k.a); k.z = r2(k.z); bars.push([k.d, k.a, Math.max(k.a, k.z), Math.min(k.a, k.z), k.z, 0]); }
  return { bars, seg: seg.length ? seg : [0], cols, box, fresh };
}

/** 一句話說明一格代表什麼 */
export function priceNote(type, opts, box) {
  const size = box ? (box.fix ? `${r2(box.fix)} 元` : `${box.pct}%`) : '';
  if (type === 'renko') return `每塊 ${size}`;
  if (type === 'break') return `突破前 ${opts.n} 條才反轉`;
  if (type === 'kagi') return `反向 ${size} 才轉彎`;
  return `每格 ${size}，反向 ${opts.rev} 格換欄`;
}
