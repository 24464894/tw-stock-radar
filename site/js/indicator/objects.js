// Pine 的圖形物件：標籤 (label)、線 (line)、折線 (polyline)、兩線塗色 (linefill)、框 (box)、表格 (table)。
// 隔離區 (strategy/pine/guest.js 的 objectsOf) 算好送回來 → 線圖看得懂的 series，畫在 ui/objectsView.js。
// 位置一律是 [第幾根 K 棒, 數字]，照線圖的座標畫，所以拖曳、縮放、對數座標會自己跟著走。
//   shapes  塗滿的東西，在 K 棒下面：框 { top, bot, ext, fill, line, text }、兩線塗色 { top, bot, ext, fill }、有塗色的折線 { pts, … }
//   paths   線，在 K 棒上面：{ pts, ext: 'l' | 'r' | 'b', color, w, dash, tips: [左箭頭, 右箭頭], closed, curved }
//   tags    標籤：{ i, y, at: 'at' | 'above' | 'below', look, text, fill, color, … }
//   tables  表格，固定在角落：{ pos, cols, rows, bg, frame, border, cells }
import { PAL } from '../colors.js';
import { arr, lines, real, clamp, isColor, text } from './safe.js';

/** 跟 TradingView 一樣的上限，超過時 Pine 引擎會先刪掉最早的 */
export const MAX = { labels: 500, lines: 500, fills: 500, boxes: 500, polys: 100, tables: 9, points: 4000, cells: 600 };
const WORDS = 600, ROWS = 40, FAR = 5000;                       // 一段文字最多幾個字、幾行；可以畫到 K 棒外面幾根
const KINDS = ['shapes', 'paths', 'tags', 'tables'];
export const isObjects = s => KINDS.includes(s.type);

/** null 是 na（不畫），空白是程式沒指定 */
const hue = (c, unset) => (c === null || c === undefined ? null : isColor(c) ? c : unset);
const DASH = { style_dashed: [6, 4], style_dotted: [2, 3] }, EXT = { l: 'l', r: 'r', b: 'b' };
const SIZE = { auto: 0, tiny: 9, small: 10, normal: 12, large: 16, huge: 24 };      // 0：自己找放得下的大小
const sizeOf = v => (real(v) ? Math.min(40, Math.max(8, v)) : Object.hasOwn(SIZE, v) ? SIZE[v] : 12);
const oneOf = (list, v, def) => (list.includes(v) ? v : def);
const SIDE = ['left', 'center', 'right'], LEVEL = ['top', 'center', 'bottom'];
const LOOK = ['label_down', 'label_up', 'label_left', 'label_right', 'label_lower_left', 'label_lower_right', 'label_upper_left', 'label_upper_right', 'label_center',
  'circle', 'square', 'diamond', 'flag', 'arrowup', 'arrowdown', 'cross', 'xcross', 'triangleup', 'triangledown', 'none', 'text_outline'];
const words = (o, size = sizeOf(o.size)) => ({ text: lines(o.text, WORDS, ROWS), size, bold: /bold/.test(o.fmt), italic: /italic/.test(o.fmt), mono: o.mono === true });

/** 表格：合併的格子算成一格大的 */
function tableOf(t) {
  const cols = clamp(t.cols, 1, 100, 0), rows = clamp(t.rows, 1, 200, 0), cells = [], hidden = new Set(), merged = new Map(), whole = v => Number.isInteger(v) && v >= 0;
  for (const m of arr(t.merges).slice(0, 100)) {
    if (!Array.isArray(m) || !m.slice(0, 4).every(whole)) continue;
    const [c0, r0, c1, r1] = m; if (c1 >= cols || r1 >= rows || c1 < c0 || r1 < r0) continue;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (r !== r0 || c !== c0) hidden.add(`${c} ${r}`);
    merged.set(`${c0} ${r0}`, [c1 - c0 + 1, r1 - r0 + 1]);
  }
  for (const q of arr(t.cells).slice(0, MAX.cells)) {
    if (!whole(q?.c) || !whole(q?.r) || q.c >= cols || q.r >= rows || hidden.has(`${q.c} ${q.r}`)) continue;
    const [cs, rs] = merged.get(`${q.c} ${q.r}`) || [1, 1];
    cells.push({ c: q.c, r: q.r, cs, rs, ...words(q), color: isColor(q.color) ? q.color : null, bg: isColor(q.bg) ? q.bg : null, h: oneOf(SIDE, q.h, 'center'), v: oneOf(LEVEL, q.v, 'center'),
      w: clamp(q.w, 0, 100, 0), tall: clamp(q.tall, 0, 100, 0), tip: text(q.tip, 300) });
  }
  const edge = (c, w) => (isColor(c) && w > 0 ? { color: c, w: clamp(w, 1, 6, 1) } : null);
  return cells.length ? { pos: /^(top|middle|bottom)_(left|center|right)$/.test(t.pos) ? t.pos : 'top_right', cols, rows, bg: isColor(t.bg) ? t.bg : null, frame: edge(t.fc, t.fw), border: edge(t.bc, t.bw), cells } : null;
}

/**
 * d：隔離區送回來的；n：線圖有幾根；factor：每一根的還原倍數，沒有就是 null。回傳 { over, own } 兩組 series。
 * 跨過分割那一天的線和框，在那裡折一下，兩邊才都對得到沒還原的 K 棒。
 */
export function cleanObjects(d, n, factor) {
  const got = { over: {}, own: {} }, put = (over, type, item) => (got[over === true ? 'over' : 'own'][type] ||= []).push(item);
  const bar = v => (real(v) && v > -FAR && v < n + FAR ? Math.round(v) : null), cuts = [];
  if (factor) for (let i = 1; i < n; i++) if (factor[i] !== factor[i - 1]) cuts.push(i);
  const at = (i, y, over) => [i, over === true && factor ? y / factor[Math.min(n - 1, Math.max(0, i))] : y];
  const list = (k, ok) => arr(d?.[k]).slice(-MAX[k]).filter(o => o && typeof o === 'object' && ok(o));
  /** 兩點之間的路徑。沒有跨過分割就是兩個點 */
  const way = (i1, y1, i2, y2, over) => {
    const mid = over === true ? cuts.filter(b => b > Math.min(i1, i2) && b <= Math.max(i1, i2)).flatMap(b => [b - 1, b]) : [];
    if (i1 > i2) mid.reverse();
    return [[i1, y1], ...mid.filter(i => i !== i1 && i !== i2).map(i => [i, y1 + (y2 - y1) * (i - i1) / (i2 - i1)]), [i2, y2]].map(([i, y]) => at(i, y, over));
  };
  const stroke = (o, w = clamp(o.w, 1, 10, 1)) => ({ w, dash: DASH[o.style] || null });
  const lineOf = o => {
    const i1 = bar(o.x1), i2 = bar(o.x2); if (i1 === null || i2 === null || !real(o.y1) || !real(o.y2)) return null;
    return { pts: way(i1, o.y1, i2, o.y2, o.over), ext: EXT[o.ext] || '' };
  };

  for (const o of list('fills', q => q.a && q.b)) {
    const a = lineOf({ ...o.a, over: o.over }), b = lineOf({ ...o.b, over: o.over }), fill = hue(o.color, null);
    if (a && b && fill) put(o.over, 'shapes', { top: a.pts, bot: b.pts, ext: a.ext, ext2: b.ext, fill });
  }
  for (const o of list('boxes', q => real(q.top) && real(q.bot))) {
    const l = bar(o.l), r = bar(o.r); if (l === null || r === null) continue;
    const a = Math.min(l, r), z = Math.max(l, r), line = o.bw > 0 ? hue(o.bc, PAL[0]) : null, fill = hue(o.bg, PAL[0]), w = words(o);
    if (line || fill || w.text.length) put(o.over, 'shapes', { top: way(a, Math.max(o.top, o.bot), z, Math.max(o.top, o.bot), o.over), bot: way(a, Math.min(o.top, o.bot), z, Math.min(o.top, o.bot), o.over), ext: EXT[o.ext] || '', flat: true, fill, line, ...stroke({ style: o.style, w: o.bw }),
      ...w, color: isColor(o.color) ? o.color : null, h: oneOf(SIDE, o.h, 'center'), v: oneOf(LEVEL, o.v, 'center'), wrap: o.wrap === true });
  }
  let room = MAX.points;
  for (const o of list('polys', q => Array.isArray(q.pts)).reverse()) {                // 點太多時留最新的
    const raw = o.pts.slice(0, room).filter(p => Array.isArray(p) && bar(p[0]) !== null && real(p[1])).map(p => [bar(p[0]), p[1]]), color = hue(o.color, PAL[0]), fill = hue(o.fill, null);
    room -= raw.length; if (raw.length < 2 || (!color && !fill)) continue;
    const pts = o.curved === true ? raw.map(p => at(...p, o.over)) : raw.flatMap((p, k) => (k ? way(...raw[k - 1], ...p, o.over).slice(1) : [at(...p, o.over)]));
    put(o.over, fill ? 'shapes' : 'paths', { pts, ext: '', closed: o.closed === true, curved: o.curved === true, fill, line: color, color, ...stroke(o), tips: [] });
  }
  for (const o of list('lines', () => true)) {
    const p = lineOf(o), color = hue(o.color, PAL[0]); if (!p || !color) continue;
    put(o.over, 'paths', { ...p, color, ...stroke(o), tips: [/arrow_(left|both)/.test(o.style), /arrow_(right|both)/.test(o.style)] });
  }
  for (const o of list('labels', () => true)) {
    const i = bar(o.x), by = o.over === true && i >= 0 && i < n && { ab: 'above', bl: 'below' }[o.yloc], place = by || 'at';
    if (i === null || (place === 'at' && !real(o.y))) continue;
    put(o.over, 'tags', { i, y: real(o.y) ? at(i, o.y, o.over)[1] : null, at: place, look: oneOf(LOOK, String(o.style).replace(/^style_/, ''), 'label_down'), ...words(o),
      fill: hue(o.color, PAL[0]), color: o.tc === null ? 'none' : isColor(o.tc) ? o.tc : null, h: oneOf(SIDE, o.h, 'center'), tip: text(o.tip, 300) });
  }
  const spots = new Map();
  for (const t of list('tables', () => true)) { const it = tableOf(t); if (it) spots.set(`${t.over === true} ${it.pos}`, [t.over, it]); }      // 同一個角落只留最新的，跟 TradingView 一樣
  for (const [over, it] of spots.values()) put(over, 'tables', it);
  const out = side => KINDS.filter(k => got[side][k]).map(type => ({ type, items: got[side][type] }));
  return { over: out('over'), own: out('own') };
}

/**
 * 結果是上一次算的（多了一天、正在回放）：照日期搬到現在的 K 棒。
 * to(第幾根) 是現在的第幾根，那天現在不在圖上就是 undefined；same 是最後一天還在，表格才留著。
 * 有一點不在圖上就整個先不畫：回放時才不會看到後來才知道的東西。
 */
export function moveObjects(s, to, same) {
  if (s.type === 'tables') return same ? s : { ...s, items: [] };
  const all = pts => { const out = pts.map(([i, y]) => [to(i), y]); return out.some(p => p[0] === undefined) ? null : out; };
  return { ...s, items: s.items.flatMap(o => {
    if (s.type === 'tags') { const i = to(o.i); return i === undefined ? [] : [{ ...o, i }]; }
    if (o.pts) { const pts = all(o.pts); return pts ? [{ ...o, pts }] : []; }
    const top = all(o.top), bot = all(o.bot); return top && bot ? [{ ...o, top, bot }] : [];
  }) };
}

/** 自己分窗的表格要多高才放得下 (px)，沒有表格是 0 */
export function tableHeight(series) {
  let most = 0;
  for (const s of series) if (s.type === 'tables') for (const t of s.items) { const rows = []; for (const c of t.cells) rows[c.r] = Math.max(rows[c.r] || 0, (c.size || 11) * 1.35 * Math.max(1, c.text.length) + 7); most = Math.max(most, rows.reduce((a, b) => a + (b || 0), 0) + 30); }
  return Math.round(most);
}
