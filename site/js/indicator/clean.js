// 隔離區 (strategy/pine/guest.js 的 job.chart) 送回來的圖形 → 線圖 (ui/kchart.js) 看得懂的 series。
// 送回來的東西當作不可信：數字要合理、顏色要是色碼、文字截短，放進網頁前還要 esc()。
import { PAL, alpha } from '../colors.js';

const MAX_PLOTS = 24, MAX_INPUTS = 60;
const arr = v => (Array.isArray(v) ? v : []);
const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n) : '');
const real = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e15;
const clamp = (v, a, b, def) => (real(v) ? Math.min(b, Math.max(a, v)) : def);
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i, RGB = /^rgba?\([\d.,%\s]{5,40}\)$/;
/** 沒指定顏色時 Pine 一律用同一種藍（小寫），這裡照順序換成網站的線色，才分得出來 */
const UNSET = /^#2962f{2}$/;
const tint = (c, i) => (typeof c !== 'string' || UNSET.test(c) ? PAL[i % PAL.length] : HEX.test(c) || RGB.test(c) ? c : PAL[i % PAL.length]);

/** 面積圖下面的淡色 */
const faint = c => (c.startsWith('var(') ? alpha(c, .22) : HEX.test(c) ? `${c.slice(0, 7)}38` : c);

/** 色票加編號 → { color 整條同色, colors 每一根的顏色（null 是不畫） } */
function paintOf(x, n, i) {
  const pal = arr(x?.pal).slice(0, 400).map(c => tint(c, i));
  if (!pal.length) return { color: null, colors: null };
  if (!Array.isArray(x.ci)) return { color: pal[0], colors: null };
  const colors = new Array(n).fill(null);
  for (let k = 0; k < Math.min(n, x.ci.length); k++) colors[k] = pal[x.ci[k]] ?? null;
  return { color: pal[x.ci.findLast(k => k >= 0)] ?? pal[0], colors };
}
/** offset：往右移就會伸到最新一根的後面 */
function shift(values, off) {
  off = Math.round(clamp(off, -500, 500, 0));
  if (!off) return values;
  return off > 0 ? [...new Array(off).fill(null), ...values] : [...values.slice(-off), ...new Array(-off).fill(null)];
}

const GLYPH = { shape_triangle_up: '▲', shape_triangle_down: '▼', shape_arrow_up: '↑', shape_arrow_down: '↓', shape_circle: '●', shape_square: '■', shape_diamond: '◆', shape_cross: '＋', shape_xcross: '✕', shape_flag: '⚑', shape_label_up: '▲', shape_label_down: '▼' };
const PLACE = { AboveBar: 'above', BelowBar: 'below', Top: 'top', Bottom: 'bottom', Absolute: 'at' };
const LINES = { line: ['line', true], linebr: ['line', false], stepline: ['step', true], steplinebr: ['step', false], stepline_diamond: ['step', true], area: ['area', true], areabr: ['area', false],
  histogram: ['thin', false], columns: ['hist', false], circles: ['dots', false], cross: ['dots', false], hline: ['hline', false] };

/**
 * row：隔離區送回來的一筆；n：線圖有幾根；factor：每一根的還原倍數，畫在股價上的線要除回去，才會對到沒還原的 K 線。
 * 回傳 { title, over 疊在股價上的 series, own 自己分窗的 series, bar 每根 K 棒的顏色, items 說明列要列的線, other 畫不出來的有幾個 }
 */
export function cleanChart(row, n, factor) {
  const out = { title: text(row?.title, 40), over: [], own: [], bar: null, items: [], other: clamp(row?.other, 0, 999, 0), warnings: arr(row?.w).slice(0, 5).map(w => text(w, 200)) };
  const toPrice = values => (factor ? values.map((v, i) => (v === null || factor[i] === 1 ? v : v / factor[i])) : values);
  const plots = arr(row?.plots).slice(0, 40).map((p, i) => {
    const v = arr(p?.v), values = new Array(n).fill(null);
    for (let k = 0; k < Math.min(n, v.length); k++) if (real(v[k])) values[k] = v[k];
    const over = p?.over === true;
    return { title: text(p?.title, 40), kind: LINES[p?.style] || LINES.line, over, values: over ? toPrice(values) : values, base: clamp(p?.base, -1e12, 1e12, 0), off: p?.off, w: clamp(p?.w, 1, 6, 1), dash: p?.dash, hide: p?.hide === true, ...paintOf(p, n, i) };
  });
  const put = (over, s) => (over ? out.over : out.own).push(s);

  for (const b of arr(row?.bgs).slice(0, 8)) {
    const { color, colors } = paintOf(b, n, 0);
    if (color) put(b.over === true, { type: 'bg', colors: shift(colors || new Array(n).fill(color), b.off) });
  }
  for (const f of arr(row?.fills).slice(0, 12)) {
    const a = plots[f?.a], b = plots[f?.b], { color, colors } = paintOf(f, n, 0);
    if (a && b && color) put(a.over, { type: 'band', a: shift(a.values, a.off), b: shift(b.values, b.off), colorUp: color, colors: colors && shift(colors, a.off) });
  }
  let drawnN = 0;
  for (const p of plots) {
    const flat = p.values.find(v => v !== null);
    if (p.hide || flat === undefined) continue;
    if (++drawnN > MAX_PLOTS) { out.other++; continue; }
    const [kind, connect] = p.kind, look = { color: p.color, colors: p.colors && shift(p.colors, p.off) }, values = shift(p.values, p.off);
    if (kind === 'hline') { put(p.over, { type: 'hline', value: flat, color: p.color, dash: /solid/.test(p.dash) ? null : /dotted/.test(p.dash) ? [2, 3] : [6, 4], fit: !p.over }); continue; }
    if (kind === 'hist' || kind === 'thin') put(p.over, { type: 'hist', values, ...look, colors: look.colors || new Array(values.length).fill(p.color), base: p.base, thin: kind === 'thin' ? p.w : 0 });
    else if (kind === 'dots') put(p.over, { type: 'dots', values, ...look, size: p.w });
    else put(p.over, { type: kind === 'area' ? 'area' : 'line', step: kind === 'step', values, ...look, width: 0.6 + p.w * 0.7, connect, fill: kind === 'area' ? faint(p.color) : undefined, dash: /dashed/.test(p.dash) ? [6, 4] : /dotted/.test(p.dash) ? [2, 3] : undefined });
    out.items.push({ title: p.title, values, ...look, over: p.over });
  }
  arr(row?.marks).slice(0, 12).forEach((m, k) => {
    const items = arr(m?.items).slice(-3000).filter(q => Array.isArray(q) && Number.isInteger(q[0]) && q[0] >= 0 && q[0] < n).map(([i, shape, place, c, label, y]) => {
      const over = m.over === true, at = PLACE[place] || 'above', char = GLYPH[shape] || text(shape, 4) || '✕';
      return { i, text: char, label: text(label, 24), color: tint(c, k), below: at === 'below', at: over || !['above', 'below'].includes(at) ? at : at === 'above' ? 'top' : 'bottom', y: real(y) ? (over && factor ? y / factor[i] : y) : null };
    });
    if (items.length) put(m.over === true, { type: 'marks', items });
  });
  if (row?.bar) { const { color, colors } = paintOf(row.bar, n, 0); if (color) out.bar = colors || new Array(n).fill(color); }
  return out;
}

const TYPES = ['int', 'float', 'price', 'bool', 'string', 'text_area', 'source', 'color', 'timeframe'];
/** 程式裡的 input.*() → 設定視窗要列的欄位：[{ k 存檔用的名字, label, type, def, options, min, max, step, group, tip }] */
export function cleanSettings(list) {
  const seen = new Set();
  return arr(list).slice(0, MAX_INPUTS).flatMap(m => {
    const type = TYPES.includes(m?.type) ? m.type : null, id = text(m?.id, 20); if (!type || !id) return [];
    const k = [text(m.varId, 60), text(m.title, 60)].find(x => x && x !== '__proto__' && !seen.has(x)) || id; seen.add(k);
    const num = ['int', 'float', 'price'].includes(type), def = num ? (real(m.defval) ? m.defval : 0) : type === 'bool' ? m.defval === true : text(m.defval, 200);
    const options = arr(m.options).filter(o => (num ? real(o) : typeof o === 'string')).map(o => (num ? o : text(o, 200)));
    return [{ k, label: text(m.title, 60) || text(m.name, 60) || k, type, num, def, group: text(m.group, 60), tip: text(m.tooltip, 300), ...(options.length ? { options } : {}),
      ...(real(m.minval) ? { min: m.minval } : {}), ...(real(m.maxval) ? { max: m.maxval } : {}), step: type === 'int' ? Math.max(1, Math.round(clamp(m.step, 1, 1e9, 1))) : real(m.step) && m.step > 0 ? m.step : 'any' }];
  });
}
/** 設定視窗填的值 → 只留跟程式預設不同的 */
export function changedInputs(fields, get) {
  const out = {};
  for (const f of fields) {
    let v = get(f.k);
    if (f.num) {
      v = v === '' || v === null ? f.def : Number(v); if (!Number.isFinite(v)) v = f.def;
      if (f.type === 'int') v = Math.round(v);
      v = Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, v));
    } else if (f.type === 'bool') v = Boolean(v); else v = String(v ?? '').slice(0, 200);
    if (f.options && !f.options.includes(v)) v = f.def;
    if (v !== f.def) out[f.k] = v;
  }
  return out;
}
