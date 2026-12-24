// 畫線工具。圖形存的是「日期 + 價格」，所以換週期、縮放、隔天多一根 K 棒，位置都不會跑掉。
// 一個圖形：{ id, t: 工具, pts: [{ d: 'YYYY-MM-DD', f: 超出最後一根幾格, p: 價格 }], c: 顏色, w: 粗細, s: 文字, lock }
import { avwap } from './ta.js';
import { PAL } from './studies.js';

export const TOOLS = [
  ['cursor', '選取 / 移動', 0], ['trend', '趨勢線', 2], ['ray', '射線', 2], ['extend', '延伸線', 2], ['arrow', '箭頭', 2],
  ['hline', '水平線', 1], ['vline', '垂直線', 1], ['channel', '平行通道', 3], ['fib', '黃金分割', 2], ['rect', '矩形', 2],
  ['range', '量漲跌幅', 2], ['rr', '風險報酬', 3], ['avwap', '定錨均價', 1], ['brush', '手繪', -1], ['text', '文字', 1],
];
const NEED = Object.fromEntries(TOOLS.map(t => [t[0], t[2]]));
export const HINT = {
  trend: '點兩下決定起點和終點', ray: '點兩下，線會往右延伸', extend: '點兩下，線會往兩邊延伸', arrow: '點起點，再點箭頭',
  hline: '點一下放水平線', vline: '點一下放垂直線', channel: '先點兩下畫第一條，再點一下決定寬度', fib: '從波段起點點到終點',
  rect: '點兩個對角', range: '點兩下，量漲跌幅、天數', rr: '依序點：進場價、停損價、目標價', avwap: '點一根 K 棒，從那天起算平均成本', brush: '按住拖曳', text: '點要放文字的位置',
};
export const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618];
export const COLORS = ['#e8edf7', ...PAL];
export const MAX_SHAPES = 200;
const HIT = 7;

const num = v => typeof v === 'number' && Number.isFinite(v);
/** 從瀏覽器或雲端讀回來的圖形，只留下看得懂的 */
export function cleanShapes(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(s => s && NEED[s.t] && Array.isArray(s.pts) && (NEED[s.t] < 0 ? s.pts.length > 1 && s.pts.length <= 600 : s.pts.length === NEED[s.t])
      && s.pts.every(p => /^\d{4}-\d\d-\d\d$/.test(p?.d) && num(p.p) && (p.f === undefined || num(p.f))))
    .slice(0, MAX_SHAPES)
    .map((s, i) => ({ id: typeof s.id === 'string' ? s.id.slice(0, 20) : `s${i}`, t: s.t, pts: s.pts.map(p => ({ d: p.d, p: p.p, ...(p.f ? { f: p.f } : {}) })),
      c: COLORS.includes(s.c) ? s.c : COLORS[1], w: [1, 2, 3].includes(s.w) ? s.w : 1, ...(s.s ? { s: String(s.s).slice(0, 120) } : {}), ...(s.lock ? { lock: true } : {}) }));
}

function segDist(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
}

export class Drawings {
  /** onChange(shapes)：要存檔時呼叫；onSelect(shape|null)；onDone()：畫完一個；askText(預設文字) → Promise<string|null> */
  constructor({ onChange, onSelect, onDone, askText }) {
    Object.assign(this, { onChange, onSelect, onDone, askText });
    this.shapes = []; this.tool = 'cursor'; this.draft = null; this.sel = null;
    this.magnet = true; this.hidden = false; this.color = COLORS[1]; this.width = 2;
    this.undoStack = []; this.redoStack = []; this.drag = null;
  }

  get busy() { return this.tool !== 'cursor' || Boolean(this.drag); }
  get cursor() { return this.tool !== 'cursor' ? 'crosshair' : this.hot ? 'pointer' : ''; }

  load(shapes) { this.shapes = cleanShapes(shapes); this.undoStack = []; this.redoStack = []; this.draft = null; this.select(null); }
  setTool(t) { this.tool = t; this.draft = null; if (t !== 'cursor') this.select(null); }
  select(id) { this.sel = id; this.onSelect?.(this.shapes.find(s => s.id === id) || null); }
  selected() { return this.shapes.find(s => s.id === this.sel) || null; }

  _commit(before) {
    this.undoStack.push(before); if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.onChange?.(this.shapes);
  }
  mutate(fn) { const before = JSON.stringify(this.shapes); fn(); if (JSON.stringify(this.shapes) !== before) this._commit(before); this.select(this.sel); }
  undo() { this._step(this.undoStack, this.redoStack); }
  redo() { this._step(this.redoStack, this.undoStack); }
  _step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(this.shapes));
    this.shapes = JSON.parse(from.pop());
    this.select(this.shapes.some(s => s.id === this.sel) ? this.sel : null);
    this.onChange?.(this.shapes);
  }
  remove(id = this.sel) { if (!id) return; this.mutate(() => { this.shapes = this.shapes.filter(s => s.id !== id || s.lock); }); this.select(null); }
  clear() { this.mutate(() => { this.shapes = this.shapes.filter(s => s.lock); }); this.select(null); }
  update(id, patch) { this.mutate(() => { const s = this.shapes.find(x => x.id === id); if (s) Object.assign(s, patch); }); }
  duplicate() {
    const s = this.selected(); if (!s || this.shapes.length >= MAX_SHAPES) return;
    const copy = structuredClone(s); copy.id = newId(); delete copy.lock;
    copy.pts.forEach(p => { p.p = round(p.p * 1.01); });
    this.mutate(() => this.shapes.push(copy)); this.select(copy.id);
  }

  // ---------- 座標 ----------
  _pt(chart, x, y, snap = this.magnet) {
    const n = chart.bars.length, i = chart.indexAt(x);
    let p = chart.priceAt(y);
    if (snap && i >= 0 && i < n) {     // 磁鐵：靠近開高低收 8px 內就吸過去
      const b = chart.bars[i], best = [b[1], b[2], b[3], b[4]].map(v => [Math.abs(chart.yOf(v) - y), v]).sort((a, c) => a[0] - c[0])[0];
      if (best[0] <= 8) p = best[1];
    }
    const k = Math.max(0, Math.min(n - 1, i));
    return { d: chart.times[k], p: round(p), ...(i > n - 1 ? { f: i - n + 1 } : {}) };
  }
  _idx(chart, p) { const i = chart.indexOfTime(p.d); return (i === null ? chart.bars.length - 1 : i) + (p.f || 0); }
  _xy(chart, p) { return [chart.xOf(this._idx(chart, p)), chart.yOf(p.p)]; }

  // ---------- 滑鼠 / 觸控，回傳 true 代表畫線工具接手 ----------
  down(chart, x, y) {
    const main = chart.mainPane();
    if (!main || y > main.bottom || this.hidden && this.tool === 'cursor') return false;
    if (this.tool === 'cursor') {
      const hit = this._hit(chart, x, y);
      if (!hit) { if (this.sel) this.select(null); return false; }
      this.select(hit.shape.id);
      if (!hit.shape.lock) this.drag = { ...hit, start: this._pt(chart, x, y, false), x, y, orig: structuredClone(hit.shape.pts), before: JSON.stringify(this.shapes) };
      return true;
    }
    if (this.shapes.length >= MAX_SHAPES) { this.setTool('cursor'); this.onDone?.(`一檔最多 ${MAX_SHAPES} 個圖形`); return true; }
    const pt = this._pt(chart, x, y);
    if (this.tool === 'brush') { this.draft = { ...this._new(), pts: [this._pt(chart, x, y, false)] }; return true; }
    if (!this.draft) this.draft = { ...this._new(), pts: [pt], cur: pt };
    else { this.draft.pts.push(pt); this.draft.cur = pt; }
    if (this.draft.pts.length >= NEED[this.tool]) this._finish();
    return true;
  }
  move(chart, x, y) {
    if (this.drag) {
      const s = this.shapes.find(q => q.id === this.drag.shape.id); if (!s) { this.drag = null; return true; }
      if (this.drag.handle !== null) s.pts[this.drag.handle] = this._pt(chart, x, y);
      else {
        const di = chart.indexAt(x) - chart.indexAt(this.drag.x), n = chart.bars.length;
        const y0 = this.drag.y;
        s.pts = this.drag.orig.map(p => {
          const i = Math.max(0, this._idx(chart, p) + di);
          return { d: chart.times[Math.min(i, n - 1)], p: round(chart.priceAt(chart.yOf(p.p) + y - y0)), ...(i > n - 1 ? { f: i - n + 1 } : {}) };
        });
      }
      return true;
    }
    if (this.draft) {
      if (this.tool === 'brush') { const l = this.draft.pts, p = this._pt(chart, x, y, false); if (l.length < 600 && (l[l.length - 1].d !== p.d || l[l.length - 1].p !== p.p || p.f)) l.push(p); } else this.draft.cur = this._pt(chart, x, y);
      return true;
    }
    this.hot = this.tool === 'cursor' && !this.hidden && Boolean(this._hit(chart, x, y));
    return false;
  }
  up() {
    if (this.drag) { const { before } = this.drag; this.drag = null; if (JSON.stringify(this.shapes) !== before) this._commit(before); }
    if (this.tool === 'brush' && this.draft) { if (this.draft.pts.length > 1) this._finish(); else this.draft = null; }
  }
  dbl(chart, x, y) {
    if (this.tool !== 'cursor') return true;
    const hit = this._hit(chart, x, y);
    if (hit?.shape.t === 'text') this.editText();
    return Boolean(hit);
  }
  /** 回傳 true 代表這個按鍵用掉了 */
  key(e) {
    if (e.key === 'Escape' && (this.draft || this.tool !== 'cursor')) { this.setTool('cursor'); this.onDone?.(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel) { this.remove(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { if (e.shiftKey) this.redo(); else this.undo(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { this.redo(); return true; }
    return false;
  }
  async editText() {
    const s = this.selected(); if (!s) return;
    const text = await this.askText(s.s || '');
    if (text !== null) { if (text) this.update(s.id, { s: text.slice(0, 120) }); else this.remove(s.id); }
  }

  _new() { return { id: newId(), t: this.tool, c: this.color, w: this.width }; }
  async _finish() {
    const { cur, ...s } = this.draft;
    this.draft = null; this.tool = 'cursor';
    if (s.t === 'text') {
      const text = await this.askText('');
      if (!text) { this.onDone?.(); return; }
      s.s = text.slice(0, 120);
    }
    this.mutate(() => this.shapes.push(s));
    this.select(s.id);
    this.onDone?.();
  }

  // ---------- 點到哪個圖形 ----------
  _hit(chart, x, y) {
    if (this.hidden) return null;
    for (let k = this.shapes.length - 1; k >= 0; k--) {
      const s = this.shapes[k], P = s.pts.map(p => this._xy(chart, p));
      if (this.sel === s.id && s.t !== 'brush') { const h = P.findIndex(q => Math.hypot(q[0] - x, q[1] - y) <= HIT + 2); if (h >= 0) return { shape: s, handle: h }; }
      if (this._near(chart, s, P, x, y)) return { shape: s, handle: null };
    }
    return null;
  }
  _near(chart, s, P, x, y) {
    const R = chart.plotRight, [a, b, c] = P;
    if (s.t === 'hline') return Math.abs(y - a[1]) <= HIT;
    if (s.t === 'vline') return Math.abs(x - a[0]) <= HIT;
    if (s.t === 'text') { const w = (s.s || '').length * 13 + 12; return x >= a[0] - 4 && x <= a[0] + w && Math.abs(y - a[1]) <= 12; }
    if (s.t === 'brush') return P.some((q, i) => i && segDist(x, y, ...P[i - 1], ...q) <= HIT);
    if (s.t === 'avwap') { const v = this._vw?.[s.id], i = chart.indexAt(x); return Math.hypot(a[0] - x, a[1] - y) <= HIT + 2 || (v && v[i] !== null && v[i] !== undefined && Math.abs(chart.yOf(v[i]) - y) <= HIT); }
    if (s.t === 'rect' || s.t === 'range') {
      const [x0, x1] = [a[0], b[0]].sort((m, n) => m - n), [y0, y1] = [a[1], b[1]].sort((m, n) => m - n);
      if (x < x0 - HIT || x > x1 + HIT || y < y0 - HIT || y > y1 + HIT) return false;
      return s.t === 'range' || x < x0 + HIT || x > x1 - HIT || y < y0 + HIT || y > y1 - HIT;
    }
    if (s.t === 'fib') return FIB.some(f => { const yy = chart.yOf(s.pts[1].p + (s.pts[0].p - s.pts[1].p) * f); return Math.abs(y - yy) <= 5 && x >= Math.min(a[0], b[0]) && x <= R; });
    if (s.t === 'rr') return x >= a[0] - HIT && x <= a[0] + this._rrW(P) + HIT && y >= Math.min(a[1], b[1], c[1]) && y <= Math.max(a[1], b[1], c[1]);
    const [p0, p1] = this._ends(s.t, a, b, R);
    if (segDist(x, y, ...p0, ...p1) <= HIT) return true;
    if (s.t === 'channel') { const dy = c[1] - lineY(a, b, c[0]); return segDist(x, y, a[0], a[1] + dy, b[0], b[1] + dy) <= HIT; }
    return false;
  }
  _rrW(P) { return Math.max(60, Math.abs(P[2][0] - P[0][0]), Math.abs(P[1][0] - P[0][0])); }
  _ends(t, a, b, R) {
    if (t !== 'ray' && t !== 'extend') return [a, b];
    const at = x => [x, lineY(a, b, x)], dir = b[0] >= a[0];
    if (a[0] === b[0]) return [t === 'ray' ? a : [a[0], -5000], [a[0], b[1] >= a[1] ? 9000 : -5000]];
    return [t === 'ray' ? a : at(dir ? 0 : R), at(dir ? R : 0)];
  }

  // ---------- 畫 ----------
  render(chart) {
    const m = chart.mainPane(); if (!m?.sc) return;
    const { ctx } = chart;
    ctx.save(); ctx.beginPath(); ctx.rect(0, m.top, chart.plotRight, m.bottom - m.top); ctx.clip();
    if (!this.hidden) for (const s of this.shapes) this._draw(chart, s, s.id === this.sel);
    if (this.draft) {
      const d = this.draft, need = NEED[d.t], pts = d.pts.length < need && d.cur ? [...d.pts, d.cur] : d.pts;
      if (need < 0 || pts.length >= 2 || need === 1) this._draw(chart, { ...d, pts, t: pts.length < need && (d.t === 'channel' || d.t === 'rr') ? 'trend' : d.t }, true);
    }
    ctx.restore();
  }

  _draw(chart, s, active) {
    const { ctx } = chart, R = chart.plotRight, P = s.pts.map(p => this._xy(chart, p)), [a, b, c] = P;
    const stroke = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
    const label = (text, x, y, align = 'left', bg = null) => {
      ctx.textAlign = align; ctx.textBaseline = 'middle';
      if (bg) { const w = ctx.measureText(text).width + 12, l = align === 'center' ? x - w / 2 : align === 'right' ? x - w + 6 : x - 6; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(l, y - 10, w, 20, 4) : ctx.rect(l, y - 10, w, 20); ctx.fill(); }
      ctx.fillStyle = '#e8edf7'; ctx.fillText(text, x, y);
    };
    ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = 'round'; ctx.setLineDash([]);
    if (['trend', 'ray', 'extend', 'arrow', 'channel'].includes(s.t)) {
      const [p0, p1] = this._ends(s.t, a, b, R);
      stroke(...p0, ...p1);
      if (s.t === 'arrow') { const t = Math.atan2(b[1] - a[1], b[0] - a[0]); for (const k of [2.6, -2.6]) stroke(b[0], b[1], b[0] + 11 * Math.cos(t + k), b[1] + 11 * Math.sin(t + k)); }
      if (s.t === 'channel' && c) {
        const dy = c[1] - lineY(a, b, c[0]);
        stroke(a[0], a[1] + dy, b[0], b[1] + dy);
        ctx.setLineDash([4, 4]); ctx.lineWidth = 1; stroke(a[0], a[1] + dy / 2, b[0], b[1] + dy / 2); ctx.setLineDash([]);
        ctx.globalAlpha = .1; ctx.fillStyle = s.c; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(b[0], b[1] + dy); ctx.lineTo(a[0], a[1] + dy); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
      }
    } else if (s.t === 'hline') { stroke(0, a[1], R, a[1]); label(s.pts[0].p.toFixed(2), R - 8, a[1] - 10, 'right'); } else if (s.t === 'vline') { stroke(a[0], 0, a[0], chart.h); label(s.pts[0].d.slice(5).replace('-', '/'), a[0] + 5, chart.mainPane().bottom - 14); } else if (s.t === 'rect') {
      ctx.globalAlpha = .12; ctx.fillStyle = s.c; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.globalAlpha = 1; ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    } else if (s.t === 'fib') {
      const x0 = Math.min(a[0], b[0]); ctx.lineWidth = 1;
      FIB.forEach((f, k) => {
        const v = s.pts[1].p + (s.pts[0].p - s.pts[1].p) * f, y = chart.yOf(v);
        ctx.globalAlpha = f === 0 || f === 1 ? 1 : .7; ctx.strokeStyle = s.c; stroke(x0, y, R, y); ctx.globalAlpha = 1;
        if (k % 2 && k < FIB.length - 1) { const y2 = chart.yOf(s.pts[1].p + (s.pts[0].p - s.pts[1].p) * FIB[k + 1]); ctx.globalAlpha = .05; ctx.fillStyle = s.c; ctx.fillRect(x0, y, R - x0, y2 - y); ctx.globalAlpha = 1; }
        label(`${f}  ${v.toFixed(2)}`, x0 + 6, y - 8);
      });
      ctx.setLineDash([3, 4]); stroke(...a, ...b); ctx.setLineDash([]);
    } else if (s.t === 'range') {
      const up = s.pts[1].p >= s.pts[0].p, col = up ? '#ff4d5e' : '#19c39b';
      ctx.globalAlpha = .13; ctx.fillStyle = col; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.globalAlpha = 1;
      ctx.strokeStyle = col; const mx = (a[0] + b[0]) / 2; stroke(mx, a[1], mx, b[1]); stroke(a[0], b[1], b[0], b[1]);
      const diff = s.pts[1].p - s.pts[0].p, bars = this._idx(chart, s.pts[1]) - this._idx(chart, s.pts[0]);
      label(`${up ? '+' : ''}${diff.toFixed(2)} (${up ? '+' : ''}${(diff / s.pts[0].p * 100).toFixed(2)}%) · ${Math.abs(bars)} 根`, mx, b[1] + (up ? -16 : 16), 'center', 'rgba(24,35,60,.95)');
    } else if (s.t === 'rr' && c) {
      const w = this._rrW(P), [e, st, tg] = s.pts.map(p => p.p), risk = Math.abs(e - st), gain = Math.abs(tg - e);
      ctx.globalAlpha = .16; ctx.fillStyle = '#19c39b'; ctx.fillRect(a[0], a[1], w, b[1] - a[1]); ctx.fillStyle = '#ff4d5e'; ctx.fillRect(a[0], a[1], w, c[1] - a[1]); ctx.globalAlpha = 1;
      ctx.strokeStyle = '#e8edf7'; ctx.lineWidth = 1; stroke(a[0], a[1], a[0] + w, a[1]);
      label(`目標 ${tg.toFixed(2)} (${((tg / e - 1) * 100).toFixed(1)}%)`, a[0] + 8, c[1] + (c[1] < a[1] ? 12 : -12));
      label(`停損 ${st.toFixed(2)} (${((st / e - 1) * 100).toFixed(1)}%)`, a[0] + 8, b[1] + (b[1] < a[1] ? 12 : -12));
      label(`報酬 : 風險 = ${risk ? (gain / risk).toFixed(2) : '—'} : 1`, a[0] + 8, a[1] - 12, 'left', 'rgba(24,35,60,.9)');
    } else if (s.t === 'avwap') {
      const B = chart.bars, v = avwap(B.map(q => q[2]), B.map(q => q[3]), B.map(q => q[4]), B.map(q => q[5]), this._idx(chart, s.pts[0]));
      (this._vw ||= {})[s.id] = v;
      ctx.beginPath(); let on = false, last = null;
      v.forEach((q, i) => { if (q === null) return; const x = chart.xOf(i), y = chart.yOf(q); if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y); on = true; last = [x, y, q]; });
      ctx.stroke();
      ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(a[0], v.find(q => q !== null) ? chart.yOf(v.find(q => q !== null)) : a[1], 4, 0, 7); ctx.fill();
      if (last) label(`均價 ${last[2].toFixed(2)}`, Math.min(last[0] + 8, R - 78), last[1] - 10);
    } else if (s.t === 'brush') { ctx.lineJoin = 'round'; ctx.beginPath(); P.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.stroke(); } else if (s.t === 'text') {
      ctx.font = '600 13px "Noto Sans TC", "PingFang TC", sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = s.c; ctx.fillText(s.s || '文字', a[0], a[1]);
      ctx.font = '11px -apple-system, "Segoe UI", "Noto Sans TC", "PingFang TC", sans-serif';
    }
    if (active && s.t !== 'brush') for (const q of P) { ctx.fillStyle = '#070b14'; ctx.strokeStyle = s.lock ? '#7d8aa3' : '#e8edf7'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(q[0], q[1], 4.5, 0, 7); ctx.fill(); ctx.stroke(); }
  }
}

const lineY = (a, b, x) => (b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]));
const round = v => Math.round(v * 100) / 100;
const newId = () => Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 6);
