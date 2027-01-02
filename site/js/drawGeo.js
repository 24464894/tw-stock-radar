// 後來加的畫線工具：每一種把使用者點的幾個點，換成要畫的線、塗色和字。只算位置，不碰網頁。
// 畫出來的是 ui/drawingsView.js，滑鼠點到哪一個是 drawings.js，兩邊都用這一份，所以看得到的地方就點得到。
//
// GEO[工具](chart, s, P, self) → { paths, texts, handles? }
//   chart  線圖 (kchart.js)。只用 xOf、yOf、priceAt、bars、plotRight、mainPane()，所以縮放、上下拖、對數座標、還原股價都對
//   s      圖形，價格已經換算成現在看到的那一種；P 是每個點的 [x, y]。還沒點完時點數會比較少，也要畫得出來
//   paths  { pts: [[x, y], …], close, dash, w 粗細, a 透明度, fill 塗色的透明度, bare 不畫框線, soft 點到不算 }
//   texts  { t, x, y, align, bg 墊底色, own 用圖形自己的顏色 }
//   handles 選起來時的圓點，沒寫就是 P
import { volumeProfile } from './ta.js';

export const lineY = (a, b, x) => (b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]));
/** 黃金分割擴展的倍數：第一段漲（跌）了多少，從第三點再走幾倍 */
export const EXT = [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618];
/** 費氏數列：從那一根的下一根開始數，第幾根畫線 */
export const FIB_DAYS = [5, 8, 13, 21, 34, 55, 89, 144];
const ROWS = 30, DASH = [5, 4];

const num = v => v.toFixed(2);
const pct = (v, from) => { const q = (v / from - 1) * 100; return `${q > 0 ? '+' : ''}${q.toFixed(1)}%`; };
const poly = (pts, more = {}) => ({ pts, ...more });
const flat = (x0, x1, y, more) => poly([[x0, y], [x1, y]], more);
/** 從 p 往 (dx, dy) 一直畫到圖的邊邊 */
function toEdge(p, dx, dy, R) {
  if (Math.abs(dx) < 0.5) return [p[0], p[1] + (dy >= 0 ? 9000 : -9000)];
  const x = dx > 0 ? Math.max(R, p[0]) : Math.min(0, p[0]);
  return [x, p[1] + dy * (x - p[0]) / dx];
}
/** 兩個點落在第幾根到第幾根，左邊的在前 */
function span(chart, s, self) {
  const n = chart.bars.length - 1, at = p => Math.max(0, Math.min(n, self._idx(chart, p)));
  return [at(s.pts[0]), at(s.pts[1])].sort((a, b) => a - b);
}
/** 型態突破頸線以後，照型態的高度再走一段。到 0 元以下就不畫 */
function measured(chart, neck, tip, x, R) {
  const t = neck * 2 - tip; if (!(t > 0.01)) return { paths: [], texts: [] };
  const y = chart.yOf(t);
  return { paths: [flat(x, Math.max(R, x), y, { dash: DASH })], texts: [{ t: `等幅滿足 ${num(t)}（${pct(t, neck)}）`, x: R - 8, y: y + (t > neck ? -10 : 12), align: 'right' }] };
}
/** 波浪：一段一段連起來，轉折的地方寫編號 */
const waves = names => (chart, s, P) => ({ paths: [poly(P)], texts: P.flatMap((p, i) => (i && names[i - 1] ? [{ t: names[i - 1], x: p[0], y: p[1] + (p[1] <= P[i - 1][1] ? -13 : 14), align: 'center', own: true, bold: true }] : [])) });
/** 箭頭：up 是 1 就放在那一點下面往上指，-1 放在上面往下指 */
const mark = up => (chart, s, [a]) => {
  const at = (x, y) => [a[0] + x, a[1] + up * (y + 4)];
  return { paths: [poly([at(0, 0), at(8, 10), at(3, 10), at(3, 20), at(-3, 20), at(-3, 10), at(-8, 10)], { close: true, fill: 1, w: 1 })], texts: s.s ? [{ t: s.s, x: a[0], y: a[1] + up * 34, align: 'center', own: true, bold: true }] : [] };
};

export const GEO = {
  hray: (chart, s, [a]) => ({ paths: [flat(a[0], Math.max(chart.plotRight, a[0]), a[1])], texts: [{ t: num(s.pts[0].p), x: chart.plotRight - 8, y: a[1] - 10, align: 'right' }] }),

  /** 迴歸通道：那段期間收盤價最貼近的一條直線，上下各兩個標準差。用畫面上的高度算，所以對數座標時是等比例的 */
  regress(chart, s, P, self) {
    if (P.length < 2) return { paths: [] };
    const [i0, i1] = span(chart, s, self), n = i1 - i0 + 1, mid = (i0 + i1) / 2, ys = Array.from({ length: n }, (_, k) => chart.yOf(chart.bars[i0 + k][4]));
    const mean = ys.reduce((t, y) => t + y, 0) / n;
    let up = 0, down = 0; ys.forEach((y, k) => { const d = i0 + k - mid; up += d * (y - mean); down += d * d; });
    const slope = down ? up / down : 0, at = i => mean + slope * (i - mid), sd = Math.sqrt(ys.reduce((t, y, k) => t + (y - at(i0 + k)) ** 2, 0) / n);
    const a = [chart.xOf(i0), at(i0)], b = [chart.xOf(i1), at(i1)], off = d => [[a[0], a[1] + d], [b[0], b[1] + d]], [hi, lo] = [off(-2 * sd), off(2 * sd)];
    return { paths: [poly([...hi, lo[1], lo[0]], { close: true, fill: 0.08, bare: true, soft: true }), poly(hi), poly(lo), poly([a, b], { dash: DASH, w: 1 })], handles: self._idx(chart, s.pts[0]) <= self._idx(chart, s.pts[1]) ? [a, b] : [b, a] };
  },
  /** 音叉線：從第一點往後兩點的正中間畫中線，兩邊各一條平行線 */
  pitch(chart, s, P) {
    const [a, b, c] = P; if (!c) return { paths: [poly(P)] };
    const m = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], dx = m[0] - a[0], dy = m[1] - a[1], go = p => toEdge(p, dx, dy, chart.plotRight), [e1, e2] = [go(b), go(c)];
    return { paths: [poly([b, e1, e2, c], { close: true, fill: 0.08, bare: true, soft: true }), poly([b, e1]), poly([c, e2]), poly([a, go(a)], { dash: DASH }), poly([b, c], { w: 1 })] };
  },
  /** 三角收斂：第一、三點一條線，第二、四點一條線，畫到碰在一起的地方 */
  tri(chart, s, [a, b, c, d]) {
    if (!b) return { paths: [] };
    if (!c) return { paths: [poly([a, b], { dash: DASH, w: 1 })] };
    if (!d) return { paths: [poly([a, c]), poly([b, c], { dash: DASH, w: 1 })] };
    const k = (p, q) => (q[0] === p[0] ? 0 : (q[1] - p[1]) / (q[0] - p[0])), [k1, k2] = [k(a, c), k(b, d)], xs = [a, b, c, d].map(p => p[0]), last = Math.max(...xs), wide = last - Math.min(...xs);
    const meet = k1 === k2 ? Infinity : a[0] + (b[1] - a[1] + k2 * (a[0] - b[0])) / (k1 - k2), end = meet > last && meet < last + wide * 2.5 ? meet : last + wide * 0.15;
    const e1 = [end, lineY(a, c, end)], e2 = [end, lineY(b, d, end)];
    return { paths: [poly([a, e1, e2, b], { close: true, fill: 0.1, bare: true, soft: true }), poly([a, e1]), poly([b, e2])] };
  },

  fibext(chart, s, P) {
    const [a, b, c] = P; if (!c) return { paths: [poly(P, { dash: DASH, w: 1 })] };
    const R = chart.plotRight, x = Math.min(b[0], c[0]), [pa, pb, pc] = s.pts.map(p => p.p), rows = EXT.map(f => [f, pc + (pb - pa) * f]).filter(([, v]) => v > 0.01);
    return { paths: [poly([a, b, c], { dash: [3, 4], w: 1 }), ...rows.map(([f, v]) => flat(x, Math.max(R, x), chart.yOf(v), { w: 1, a: f === 1 || f === 1.618 ? 1 : 0.65 }))], texts: rows.map(([f, v]) => ({ t: `${f}  ${num(v)}`, x: x + 6, y: chart.yOf(v) - 8 })) };
  },
  /** 費氏轉折日：直線只畫著看，要選的話點起點或下面的數字，不然拖線圖時會一直拖到它 */
  fibtime(chart, s, [a], self) {
    const { top, bottom } = chart.mainPane(), i = self._idx(chart, s.pts[0]), on = FIB_DAYS.map(n => [n, chart.xOf(i + n)]).filter(([, x]) => x > -10 && x < chart.plotRight + 10);
    return { paths: [poly([[a[0], top], [a[0], bottom]]), ...on.map(([, x]) => poly([[x, top], [x, bottom - 24]], { dash: DASH, w: 1, a: 0.7, soft: true })), ...on.map(([, x]) => poly([[x, bottom - 6], [x, bottom]], { w: 1 }))], texts: on.map(([n, x]) => ({ t: `${n}`, x, y: bottom - 15, align: 'center', own: true })) };
  },

  /** W 底、M 頭：頸線是水平的，目標從比較遠的那個底（頭）量 */
  wm(chart, s, P) {
    const [a, b, c] = P; if (!c) return { paths: [poly(P)] };
    const R = chart.plotRight, [p0, neck, p2] = s.pts.map(p => p.p), tip = neck * 2 >= p0 + p2 ? Math.min(p0, p2) : Math.max(p0, p2), x = Math.min(a[0], c[0]), goal = measured(chart, neck, tip, c[0], R);
    return { paths: [poly([a, b, c], { close: true, fill: 0.1, bare: true, soft: true }), poly([a, b, c]), flat(x, Math.max(R, x), b[1], { w: 1 }), ...goal.paths], texts: [{ t: `頸線 ${num(neck)}`, x: R - 8, y: b[1] + (tip < neck ? 12 : -10), align: 'right' }, ...goal.texts] };
  },
  /** 頭肩頂、頭肩底：頸線可以是斜的，目標從右肩那裡的頸線量 */
  hs(chart, s, P) {
    const [a, b, c, d, e] = P, name = (t, p, up) => ({ t, x: p[0], y: p[1] + (up ? -13 : 14), align: 'center', own: true });
    if (!e) return { paths: [poly(P)] };
    const R = chart.plotRight, at = x => lineY(b, d, x), up = c[1] < at(c[0]), y = at(e[0]), neck = chart.priceAt(y), head = s.pts[2].p, tip = neck + head - chart.priceAt(at(c[0])), goal = measured(chart, neck, tip, e[0], R);
    return { paths: [poly([b, c, d], { close: true, fill: 0.12, bare: true, soft: true }), poly(P), poly([[a[0], at(a[0])], [Math.max(R, e[0]), at(Math.max(R, e[0]))]], { w: 1 }), ...goal.paths], texts: [name('左肩', a, up), name('頭', c, up), name('右肩', e, up), { t: '頸線', x: a[0] + 4, y: at(a[0]) + (up ? 12 : -10) }, ...goal.texts] };
  },
  wave5: waves(['1', '2', '3', '4', '5']),
  wave3: waves(['A', 'B', 'C']),

  /** 區間分價量：把每天的成交量平均分到那天的高低之間，只能當估計 */
  frvp(chart, s, P, self) {
    if (P.length < 2) return { paths: [] };
    const [i0, i1] = span(chart, s, self), half = (chart.xOf(1) - chart.xOf(0)) / 2, x0 = chart.xOf(i0) - half, x1 = chart.xOf(i1) + half, v = volumeProfile(chart.bars, i0, i1, ROWS), max = v ? v.total[v.poc] : 0;
    if (!max) return { paths: [poly(P, { dash: DASH, w: 1 })] };
    const W = Math.max(60, (x1 - x0) * 0.6), y = r => chart.yOf(v.lo + v.step * r), price = v.lo + v.step * (v.poc + 0.5), top = y(ROWS), low = y(0), R = chart.plotRight;
    return { paths: [poly([[x0, top], [x1, top], [x1, low], [x0, low]], { close: true, dash: DASH, w: 1, a: 0.6 }), ...v.total.map((t, r) => poly([[x0, y(r + 1)], [x0 + t / max * W, y(r + 1)], [x0 + t / max * W, y(r) - 1], [x0, y(r) - 1]], { close: true, bare: true, soft: true, fill: r === v.poc ? 0.55 : 0.25 })), flat(x0, Math.max(R, x1), chart.yOf(price), { w: 1, dash: DASH, soft: true })],
      texts: [{ t: `最大量 ${num(price)}`, x: Math.min(x0 + W + 6, Math.max(x0, R - 90)), y: chart.yOf(price) - 10 }], handles: [[chart.xOf(self._idx(chart, s.pts[0])), P[0][1]], [chart.xOf(self._idx(chart, s.pts[1])), P[1][1]]] };
  },

  ellipse(chart, s, [a, b]) {
    if (!b) return { paths: [] };
    const [x, y, rx, ry] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2];
    return { paths: [poly(Array.from({ length: 48 }, (_, k) => [x + rx * Math.cos(k * Math.PI / 24), y + ry * Math.sin(k * Math.PI / 24)]), { close: true, fill: 0.12 })] };
  },
  marker: (chart, s, P) => ({ paths: [poly(P, { w: 6 + s.w * 4, a: 0.35 })], handles: [] }),

  /** 價格標籤：指著那個價位寫多少錢，可以再加字 */
  plabel(chart, s, [a]) {
    const left = a[0] > chart.plotRight - 120, x = a[0] + (left ? -16 : 16);
    return { paths: [poly([a, [x, a[1] - 20]], { w: 1 }), poly([[a[0], a[1]], [a[0], a[1]]], { w: 5 })], texts: [{ t: `${num(s.pts[0].p)}${s.s ? `　${s.s}` : ''}`, x: x + (left ? -6 : 6), y: a[1] - 22, align: left ? 'right' : 'left', bg: true, bold: true }] };
  },
  up: mark(1),
  down: mark(-1),
};
/** 字大概佔多大：[左, 上, 右, 下] */
export function textBox({ t, x, y, align }) {
  const w = [...t].reduce((n, c) => n + (c.codePointAt(0) > 255 ? 12 : 7), 8), l = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  return [l - 4, y - 10, l + w, y + 10];
}
