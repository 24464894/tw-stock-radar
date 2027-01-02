// 把 Pine 指標的標籤、線、框、表格畫到線圖的 canvas 上。東西在 indicator/objects.js 檢查過；文字一律用 fillText 畫，不會變成網頁內容。
// chart 是 KChart，sc 是那個分窗的座標 (kchart.js 的 _scale)，所以拖曳、縮放、對數座標、回放都照目前的座標重畫。
import { paint, rgb, token } from './theme.js';
import { wrap } from './shareView.js';

const FAR = 1e5, LINE = 1.3, TIP = 6;                     // 座標太遠時截在這裡；行高；標籤的尖角
const near = v => Math.max(-FAR, Math.min(FAR, v));
const font = (o, px) => `${o.italic ? 'italic ' : ''}${o.bold ? 700 : 500} ${px}px ${o.mono ? 'monospace' : token('--chart-font')}`;

// ---------- 顏色：看不清楚的字換一個顏色 ----------
const alphaOf = c => (c[0] === '#' ? (c.length > 7 ? parseInt(c.slice(7), 16) / 255 : 1) : /^rgba/.test(c) ? Number(c.match(/[\d.]+/g)[3] ?? 1) : 1);
const over = (c, under) => { const a = alphaOf(c), q = rgb(c); return q.map((v, i) => v * a + under[i] * (1 - a)); };
const light = q => { const [r, g, b] = q.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/**
 * 字的顏色。程式沒指定，或很多指標是照白底圖寫的、黑字在這裡看不到，就照底色換成白的或黑的。
 * 故意設成透明的照樣不畫。fills 由下到上是字底下的顏色
 */
function ink(color, ...fills) {
  const under = fills.filter(Boolean).reduce((q, c) => over(paint(c), q), rgb(token('--surface')));
  if (color && alphaOf(color) < 0.1) return null;
  if (color && contrast(over(color, under), under) >= 2.5) return color;
  return light(under) > 0.3 ? token('--surface') : token('--text');
}

// ---------- 路徑 ----------
/** [第幾根, 數字] → 畫面上的點，照 extend 往左右延伸到圖外。flat：框一律水平延伸 */
function place(chart, sc, pts, ext, flat = false) {
  const q = pts.map(([i, y]) => [near(chart.xOf(i)), near(sc.y(y))]);
  if (!ext) return q;
  const L = -40, R = chart.plotRight + 40, flip = q[0][0] > q.at(-1)[0]; if (flip) q.reverse();
  const go = ([x0, y0], [x1, y1], x) => [x, near(flat || x1 === x0 ? y0 : y0 + (y1 - y0) * (x - x0) / (x1 - x0))];
  const a = q[0], z = q.at(-1);
  if (!flat && a[0] === z[0]) return [[a[0], -FAR], [a[0], FAR]];                       // 直的線：上下延伸
  if (ext !== 'r' && a[0] > L) q.unshift(go(a, q[1], L));
  if (ext !== 'l' && z[0] < R) q.push(go(z, q.at(-2), R));
  return flip ? q.reverse() : q;
}
function trace(ctx, pts, { closed = false, curved = false } = {}) {
  ctx.beginPath(); ctx.moveTo(...pts[0]);
  if (!curved || pts.length < 3) for (const p of pts.slice(1)) ctx.lineTo(...p);
  else {                                                   // 通過每一點的平滑曲線
    const n = pts.length, at = i => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      ctx.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
    }
  }
  if (closed) ctx.closePath();
}
function stroke(ctx, o, color) { ctx.strokeStyle = paint(color); ctx.lineWidth = o.w; ctx.lineJoin = 'round'; ctx.setLineDash((o.dash || []).map(v => v * Math.max(1, o.w / 2))); ctx.stroke(); ctx.setLineDash([]); }
const outside = (pts, right) => pts.every(p => p[0] < -60) || pts.every(p => p[0] > right + 60);

function arrow(ctx, [x0, y0], [x, y], o) {
  const a = Math.atan2(y - y0, x - x0), r = 6 + o.w * 2;
  ctx.fillStyle = paint(o.color); ctx.beginPath(); ctx.moveTo(x, y);
  for (const s of [-1, 1]) ctx.lineTo(x - r * Math.cos(a + s * 0.45), y - r * Math.sin(a + s * 0.45));
  ctx.closePath(); ctx.fill();
}
function drawPath(chart, sc, o) {
  const { ctx } = chart, pts = place(chart, sc, o.pts, o.ext); if (outside(pts, chart.plotRight)) return;
  trace(ctx, pts, o); stroke(ctx, o, o.color);
  const own = o.pts.map(([i, y]) => [near(chart.xOf(i)), near(sc.y(y))]), flip = own[0][0] > own.at(-1)[0];        // 左箭頭在左邊那一端
  if (o.tips[flip ? 1 : 0]) arrow(ctx, own[1], own[0], o);
  if (o.tips[flip ? 0 : 1]) arrow(ctx, own.at(-2), own.at(-1), o);
}

// ---------- 塗滿的：框、兩線塗色、有塗色的折線 ----------
function drawShape(chart, sc, o) {
  const { ctx } = chart;
  if (o.pts) {
    const pts = place(chart, sc, o.pts, ''); if (outside(pts, chart.plotRight)) return;
    trace(ctx, pts, { ...o, closed: true }); ctx.fillStyle = paint(o.fill); ctx.fill();
    if (o.line) { trace(ctx, pts, o); stroke(ctx, o, o.line); }
    return;
  }
  const top = place(chart, sc, o.top, o.ext, o.flat), bot = place(chart, sc, o.bot, o.ext2 ?? o.ext, o.flat), all = [...top, ...[...bot].reverse()];
  if (outside(all, chart.plotRight)) return;
  trace(ctx, all, { closed: true });
  if (o.fill) { ctx.fillStyle = paint(o.fill); ctx.fill(); }
  if (o.line) stroke(ctx, o, o.line);
  if (o.text?.length) boxText(chart, o, [Math.max(top[0][0], -20), Math.min(top.at(-1)[0], chart.plotRight + 20), top.at(-1)[1], bot.at(-1)[1]]);
}
function boxText({ ctx }, o, [x0, x1, y0, y1]) {
  const w = x1 - x0 - 8, h = y1 - y0 - 4, color = ink(o.color, o.fill); if (!color) return;
  const set = px => { ctx.font = font(o, px); return o.wrap && w > px ? o.text.flatMap(t => wrap(ctx, t, w)) : o.text; };
  const fits = (px, rows) => rows.length * px * LINE <= h && rows.every(t => ctx.measureText(t).width <= w);
  let px = o.size, rows;
  if (px) rows = set(px);
  else { for (px = 14; px >= 8; px--) { rows = set(px); if (fits(px, rows)) break; } if (px < 8) return; }       // 自動大小：塞不進去就先不寫，放大就會出現
  const tall = rows.length * px * LINE, x = o.h === 'left' ? x0 + 4 : o.h === 'right' ? x1 - 4 : (x0 + x1) / 2, y = o.v === 'top' ? y0 + 3 : o.v === 'bottom' ? y1 - 3 - tall : (y0 + y1 - tall) / 2;
  ctx.fillStyle = color; ctx.textAlign = o.h; rows.forEach((t, k) => ctx.fillText(t, x, y + (k + 0.5) * px * LINE));
}

// ---------- 標籤 ----------
const SIDE = { label_down: [0, -1], label_up: [0, 1], label_left: [1, 0], label_right: [-1, 0], label_lower_left: [1, -1], label_lower_right: [-1, -1], label_upper_left: [1, 1], label_upper_right: [-1, 1] };   // 字在那一點的哪一邊
/** 標籤的字多寬多高。字型沒變就不重算 */
function measure(ctx, o) {
  if (o.box) return o.box;
  ctx.font = font(o, o.size || 12); const px = o.size || 12, w = Math.max(0, ...o.text.map(t => ctx.measureText(t).width));
  return (o.box = { px, tw: w, w: Math.max(12, w + 10), h: Math.max(1, o.text.length) * px * LINE + 4 });
}
/** 標籤碰到的 K 棒高低點往外要留多少空間：[數字, 上面 px, 下面 px] */
export function tagRoom(chart, o) {
  const { h, px } = measure(chart.ctx, o), b = chart.bars[o.i], [, up] = SIDE[o.look] || [0, 0], v = o.at === 'above' ? b?.[2] : o.at === 'below' ? b?.[3] : o.y, all = h + TIP + 4;
  if (v === null || v === undefined) return null;
  if (!SIDE[o.look]) return [v, px + (o.text.length ? h : 0), px + (o.text.length ? h : 0)];
  return [v, up < 0 ? all : up ? 2 : h / 2 + 2, up > 0 ? all : up ? 2 : h / 2 + 2];
}
function drawTag(chart, sc, o) {
  const { ctx } = chart, x = chart.xOf(o.i), m = measure(ctx, o); if (x < -m.w - 20 || x > chart.plotRight + m.w + 20) return;
  const b = chart.bars[o.i], y = near(o.at === 'above' ? sc.y(b[2]) - 3 : o.at === 'below' ? sc.y(b[3]) + 3 : sc.y(o.y)), side = SIDE[o.look], fill = o.fill && paint(o.fill);
  const solid = side || o.look === 'label_center', color = o.color === 'none' ? null : ink(o.color, solid ? o.fill : null);
  let cx = x, cy = y;
  if (solid) {
    const [sx, sy] = side || [0, 0], corner = sx && sy, gap = side && !corner ? TIP : 0;
    cx = x + sx * (m.w / 2 + gap); cy = y + sy * (m.h / 2 + gap);
    if (fill) {
      const l = cx - m.w / 2, t = cy - m.h / 2, r = 3;
      ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(l, t, m.w, m.h, corner ? [sx > 0 && sy > 0 ? 0 : r, sx < 0 && sy > 0 ? 0 : r, sx < 0 && sy < 0 ? 0 : r, sx > 0 && sy < 0 ? 0 : r] : r);      // 斜的：那一角不圓，尖的就指著那一點
      if (gap && sy) { ctx.moveTo(x, y); ctx.lineTo(x - TIP, y + sy * (TIP + 0.5)); ctx.lineTo(x + TIP, y + sy * (TIP + 0.5)); ctx.closePath(); }
      if (gap && sx) { ctx.moveTo(x, y); ctx.lineTo(x + sx * (TIP + 0.5), y - TIP); ctx.lineTo(x + sx * (TIP + 0.5), y + TIP); ctx.closePath(); }
      ctx.fill('nonzero');
    }
  } else if (!['none', 'text_outline'].includes(o.look)) {
    const r = Math.max(3.5, m.px * 0.5), shift = r + 2, down = /down$/.test(o.look); cy = y + (o.at === 'above' ? -shift : o.at === 'below' ? shift : 0);
    if (fill) glyph(ctx, o.look, x, cy, r, fill);
    const inside = ['circle', 'square', 'diamond'].includes(o.look) && m.tw <= r * 2; if (!inside) cy += (down || o.at === 'above' ? -1 : 1) * (r + m.h / 2);
  } else if (o.at !== 'at') cy += (o.at === 'above' ? -1 : 1) * m.h / 2;
  if (o.text.length && color) {
    ctx.font = font(o, m.px); ctx.textAlign = o.h;
    const tx = o.h === 'left' ? cx - m.tw / 2 : o.h === 'right' ? cx + m.tw / 2 : cx, t0 = cy - o.text.length * m.px * LINE / 2;
    o.text.forEach((t, k) => {
      const ty = t0 + (k + 0.5) * m.px * LINE;
      if (o.look === 'text_outline' && fill) { ctx.strokeStyle = fill; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(t, tx, ty); }
      ctx.fillStyle = color; ctx.fillText(t, tx, ty);
    });
  }
  if (o.tip) chart.tips.push([cx - m.w / 2, cy - m.h / 2, m.w, m.h + TIP, o.tip]);
}
function glyph(ctx, look, x, y, r, fill) {
  const go = (...pts) => { ctx.beginPath(); pts.forEach(([a, b], k) => ctx[k ? 'lineTo' : 'moveTo'](x + a * r, y + b * r)); ctx.closePath(); ctx.fill(); };
  ctx.fillStyle = fill; ctx.strokeStyle = fill; ctx.lineWidth = Math.max(1.5, r / 3);
  if (look === 'circle') { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  if (look === 'square') ctx.fillRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  if (look === 'diamond') go([0, -1.1], [1.1, 0], [0, 1.1], [-1.1, 0]);
  if (look === 'triangleup') go([0, -1], [1, 0.8], [-1, 0.8]);
  if (look === 'triangledown') go([0, 1], [1, -0.8], [-1, -0.8]);
  if (look === 'arrowup') go([0, -1.1], [0.9, 0], [0.35, 0], [0.35, 1.1], [-0.35, 1.1], [-0.35, 0], [-0.9, 0]);
  if (look === 'arrowdown') go([0, 1.1], [0.9, 0], [0.35, 0], [0.35, -1.1], [-0.35, -1.1], [-0.35, 0], [-0.9, 0]);
  if (look === 'flag') go([-0.8, -1.1], [0.9, -0.55], [-0.5, 0], [-0.5, 1.1], [-0.8, 1.1]);
  if (look === 'cross' || look === 'xcross') { const k = look === 'cross' ? [[-1, 0, 1, 0], [0, -1, 0, 1]] : [[-0.75, -0.75, 0.75, 0.75], [-0.75, 0.75, 0.75, -0.75]]; ctx.beginPath(); for (const [a, b, c, d] of k) { ctx.moveTo(x + a * r, y + b * r); ctx.lineTo(x + c * r, y + d * r); } ctx.stroke(); }
}

// ---------- 表格 ----------
/** 每一欄多寬、每一列多高。k 是縮小幾倍，h 是分窗多高（格子可以指定佔幾 %） */
function grid(ctx, t, k, W, H) {
  const px = c => Math.max(8, Math.round((c.size || 12) * k)), cols = new Array(t.cols).fill(0), rows = new Array(t.rows).fill(0), wide = [];
  for (const c of t.cells) {
    ctx.font = font(c, px(c));
    const w = Math.max(c.text.length || c.w ? 0 : 4, c.w / 100 * W, ...c.text.map(s => ctx.measureText(s).width + 10)), h = Math.max(c.text.length ? c.text.length * px(c) * LINE + 5 : 5, c.tall / 100 * H);
    if (c.cs > 1 || c.rs > 1) wide.push([c, w, h]);
    if (c.cs === 1) cols[c.c] = Math.max(cols[c.c], w);
    if (c.rs === 1) rows[c.r] = Math.max(rows[c.r], h);
  }
  const grow = (list, from, n, need) => { const have = list.slice(from, from + n).reduce((a, b) => a + b, 0); if (need > have) for (let i = from; i < from + n; i++) list[i] += (need - have) / n; };
  for (const [c, w, h] of wide) { if (c.cs > 1) grow(cols, c.c, c.cs, w); if (c.rs > 1) grow(rows, c.r, c.rs, h); }
  const sum = v => v.reduce((a, b) => a + b, 0);
  return { px, cols, rows, w: sum(cols), h: sum(rows) };
}
const fit = (ctx, s, w) => { if (ctx.measureText(s).width <= w) return s; while (s && ctx.measureText(`${s}…`).width > w) s = s.slice(0, -1); return `${s}…`; };

/** 表格固定在分窗的角落，不跟著 K 棒跑。放不下就縮小，再放不下就把最寬的欄切短、說還有幾列 */
function drawTable(chart, p, t, slots) {
  const { ctx } = chart, [v, h] = t.pos.split('_'), W = chart.plotRight - 12, full = p.bottom - p.top, H = full - 12, small = chart.plotRight < 420 ? 0.85 : 1;
  let g; for (const k of [1, 0.9, 0.8, 0.7]) { g = grid(ctx, t, k * small, W, H); if (g.w <= W && g.h <= H) break; }
  while (g.w > W + 0.5) { const most = Math.max(...g.cols), next = Math.max(0, ...g.cols.filter(c => c < most - 0.5)), n = g.cols.filter(c => c >= most - 0.5).length, cut = Math.max(next, most - (g.w - W) / n, 16); if (most - cut < 0.01) break; g.cols = g.cols.map(c => (c >= most - 0.5 ? cut : c)); g.w = g.cols.reduce((a, b) => a + b, 0); }
  const right = h === 'left' ? 6 : h === 'center' ? (chart.plotRight - g.w) / 2 : chart.plotRight - g.w - 6, x0 = Math.max(4, right);
  const head = Math.max(6, v === 'top' ? legendFoot(p, x0) + 6 : 0),      // 會碰到說明文字就往下讓
    used = slots[t.pos] || 0;
  let rows = t.rows, tall = g.h; const most = full - head - 6 - (v === 'top' ? used : 0);
  while (rows > 1 && tall + (rows < t.rows ? 16 : 0) > most) { rows--; tall -= g.rows[rows]; }
  const hidden = g.rows.slice(rows).filter(Boolean).length, height = tall + (hidden ? 16 : 0);
  const y0 = Math.round(v === 'top' ? p.top + head + used : v === 'bottom' ? p.bottom - 6 - used - height : Math.max(p.top + 6, (p.top + p.bottom - height) / 2)); slots[t.pos] = used + height + 6;
  const X = g.cols.reduce((a, w) => [...a, a.at(-1) + w], [x0]), Y = g.rows.reduce((a, w) => [...a, a.at(-1) + w], [y0]), backing = token('--surface-70');
  ctx.fillStyle = backing; ctx.fillRect(x0, y0, g.w, height);                         // 沒有底色的表格疊在 K 棒上會看不清楚，墊一層
  if (t.bg) { ctx.fillStyle = t.bg; ctx.fillRect(x0, y0, g.w, height); }
  for (const c of t.cells) {
    if (c.r >= rows) continue;
    const x = X[c.c], y = Y[c.r], w = X[c.c + c.cs] - x, hh = Y[Math.min(rows, c.r + c.rs)] - y, px = g.px(c);
    if (c.bg) { ctx.fillStyle = c.bg; ctx.fillRect(x, y, w, hh); }
    if (t.border) { ctx.strokeStyle = t.border.color; ctx.lineWidth = Math.min(2, t.border.w); ctx.strokeRect(x, y, w, hh); }
    const color = ink(c.color, t.bg, c.bg);
    if (color && c.text.length) {
      const all = c.text.length * px * LINE, tx = c.h === 'left' ? x + 5 : c.h === 'right' ? x + w - 5 : x + w / 2, ty = c.v === 'top' ? y + 2 : c.v === 'bottom' ? y + hh - all - 2 : y + (hh - all) / 2;
      ctx.font = font(c, px); ctx.fillStyle = color; ctx.textAlign = c.h;
      c.text.forEach((s, k) => { const at = ty + (k + 0.5) * px * LINE; if (at < y + hh + px / 2) ctx.fillText(fit(ctx, s, w - 6), tx, at); });
    }
    if (c.tip) chart.tips.push([x, y, w, hh, c.tip]);
  }
  if (hidden) { ctx.font = font({}, 10); ctx.fillStyle = token('--muted'); ctx.textAlign = 'center'; ctx.fillText(`還有 ${hidden} 列，把圖拉高就看得到`, x0 + g.w / 2, y0 + tall + 8); }
  if (t.frame) { ctx.strokeStyle = t.frame.color; ctx.lineWidth = t.frame.w; ctx.strokeRect(x0, y0, g.w, height); }
}
/** 左上角的說明文字，會碰到 x0 右邊的那幾行到多低。十字線移動時數字會變長變短，只記每一行最寬的，表格才不會跳來跳去 */
function legendFoot(p, x0) {
  if (!p.legendEl) return 0;
  const box = p.legendEl.getBoundingClientRect(), left = p.legendEl.parentElement.getBoundingClientRect().left, wide = p.legendWide ||= []; let foot = 0;
  [...p.legendEl.children].forEach((row, k) => {
    for (const q of row.children.length ? row.children : [row]) wide[k] = Math.max(wide[k] || 0, Math.min(box.right, q.getBoundingClientRect().right) - left);
    if (wide[k] + 10 > x0) foot = row.getBoundingClientRect().bottom - box.top + p.legendEl.offsetTop - p.top;
  });
  return foot;
}

// ---------- 給 kchart.js 用的 ----------
/** 疊在第幾層：塗滿的在 K 棒下面，線和標籤在上面 */
export const LAYER = { shapes: 1, paths: 2, tags: 3, tables: 4 };
export function drawObjects(chart, s, sc) {
  const { ctx } = chart, draw = { shapes: drawShape, paths: drawPath, tags: drawTag }[s.type]; if (!draw) return s.type === 'tables';
  ctx.save(); ctx.textBaseline = 'middle'; for (const o of s.items) draw(chart, sc, o); ctx.restore();
  return true;
}
/** 一個分窗的表格，畫在最上面 */
export function drawTables(chart, p) {
  if (p.legend && !p._lastLegend && p.series.some(s => s.type === 'tables')) chart._updateLegends();      // 剛換資料時說明還沒寫上去，表格不知道要讓多少
  const slots = {}; for (const s of p.series) if (s.type === 'tables' && s.items.length) { chart.ctx.save(); chart.ctx.textBaseline = 'middle'; for (const t of s.items) drawTable(chart, p, t, slots); chart.ctx.restore(); }
}
/** 畫面上這些東西的最低和最高。超出 [lo, hi] 的不算：很遠的目標價不能把 K 棒壓扁 */
export function objectSpan(series, from, to, lo = -Infinity, hi = Infinity) {
  let a = Infinity, z = -Infinity; const take = v => { if (v >= lo && v <= hi) { a = Math.min(a, v); z = Math.max(z, v); } };
  for (const s of series) {
    if (s.type === 'tags') { for (const o of s.items) if (o.at === 'at' && o.i >= from && o.i <= to + 30) take(o.y); continue; }
    if (s.type !== 'paths' && s.type !== 'shapes') continue;
    for (const o of s.items) for (const pts of o.pts ? [o.pts] : [o.top, o.bot]) {
      const i0 = Math.min(pts[0][0], pts.at(-1)[0]), i1 = Math.max(pts[0][0], pts.at(-1)[0]); if ((i1 < from && !/[rb]/.test(o.ext)) || i0 > to + 30) continue;
      if (o.pts && o.pts.length > 2) { for (const [i, y] of pts) if (i >= from) take(y); continue; }
      const [[xa, ya], [xb, yb]] = [pts[0], pts.at(-1)], at = i => (xa === xb ? yb : ya + (yb - ya) * (Math.min(Math.max(i, i0), i1) - xa) / (xb - xa));      // 只看畫面上那一段
      take(at(from)); take(at(to + 30));
    }
  }
  return [a, z];
}
