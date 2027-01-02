// 畫線工具。圖形存的是「日期 + 價格」，所以換週期、縮放、隔天多一根 K 棒，位置都不會跑掉。
// 這裡只管圖形的資料、滑鼠點到哪一個、復原和存檔；怎麼畫在 ui/drawingsView.js。
// 一個圖形：{ id, t: 工具, pts: [{ d: 'YYYY-MM-DD', f: 在最後一根之後幾格（負的是第一根之前）, p: 價格 }], c: 顏色, w: 粗細, s: 文字, lock }
// 後來加的工具長什麼樣子在 drawGeo.js。存在哪裡在 drawingsBook.js。
import { avwap } from './ta.js';
import { GEO, lineY, textBox } from './drawGeo.js';

export { lineY };
/** 分組：[代號, 名稱]。工具選單照這個順序列 */
export const GROUPS = [['line', '線'], ['channel', '通道和收斂'], ['fib', '黃金分割和時間'], ['pattern', '型態和波浪'], ['measure', '量測和成交量'], ['shape', '圖形和手繪'], ['note', '文字和標記']];
/** [代號, 名稱, 要點幾下（-1 是按住拖）, 哪一組, 做什麼用] */
export const TOOLS = [
  ['cursor', '選取 / 移動', 0, '', ''],
  ['trend', '趨勢線', 2, 'line', '連兩個高點或低點'], ['hline', '水平線', 1, 'line', '整張圖同一個價位'], ['hray', '水平射線', 1, 'line', '從那一天往右，看支撐壓力'], ['ray', '射線', 2, 'line', '趨勢線往右一直延伸'], ['extend', '延伸線', 2, 'line', '趨勢線往兩邊延伸'], ['vline', '垂直線', 1, 'line', '標出某一天'], ['arrow', '箭頭', 2, 'line', '從這裡指到那裡'],
  ['channel', '平行通道', 3, 'channel', '兩條平行線夾住股價'], ['regress', '迴歸通道', 2, 'channel', '選一段期間，自動畫出通道'], ['tri', '三角收斂', 4, 'channel', '上緣和下緣越來越近'], ['pitch', '音叉線', 3, 'channel', '一條中線、兩條平行線'],
  ['fib', '黃金分割', 2, 'fib', '拉回可能停在哪裡'], ['fibext', '黃金分割擴展', 3, 'fib', '下一段可能走到哪裡'], ['fibtime', '費氏轉折日', 1, 'fib', '第 5、8、13、21… 根'],
  ['wm', 'W 底、M 頭', 3, 'pattern', '畫頸線，算等幅滿足'], ['hs', '頭肩頂、頭肩底', 5, 'pattern', '畫頸線，算等幅滿足'], ['wave5', '波浪 12345', 6, 'pattern', '標出五波'], ['wave3', '波浪 ABC', 4, 'pattern', '標出修正三波'],
  ['range', '量漲跌幅', 2, 'measure', '差多少元、幾 %、幾根'], ['rr', '風險報酬', 3, 'measure', '進場、停損、目標'], ['avwap', '定錨均價', 1, 'measure', '從那天起的平均成本'], ['frvp', '區間分價量', 2, 'measure', '那段期間哪個價位成交最多'],
  ['rect', '矩形', 2, 'shape', '框出整理區間'], ['ellipse', '圓圈', 2, 'shape', '圈出要注意的地方'], ['brush', '手繪', -1, 'shape', '自由畫'], ['marker', '螢光筆', -1, 'shape', '半透明的粗線'],
  ['text', '文字', 1, 'note', '寫一段字'], ['plabel', '價格標籤', 1, 'note', '指著價位寫多少錢'], ['up', '向上箭頭', 1, 'note', '例如買進的那一天'], ['down', '向下箭頭', 1, 'note', '例如賣出的那一天'],
];
export const NEED = Object.fromEntries(TOOLS.map(t => [t[0], t[2]]));
export const TOOL = Object.fromEntries(TOOLS.map(([id, name, need, group, what]) => [id, { id, name, need, group, what }]));
export const HINT = {
  trend: '點兩下決定起點和終點', ray: '點兩下，線會往右延伸', extend: '點兩下，線會往兩邊延伸', arrow: '點起點，再點箭頭',
  hline: '點一下放水平線', hray: '點一下，從那裡往右畫', vline: '點一下放垂直線', channel: '先點兩下畫第一條，再點一下決定寬度', regress: '點開始和結束的那兩天', fib: '從波段起點點到終點', fibtime: '點波段的高點或低點，從下一根開始數',
  rect: '點兩個對角', ellipse: '點兩個對角', range: '點兩下，量漲跌幅、天數', rr: '依序點：進場價、停損價、目標價', avwap: '點一根 K 棒，從那天起算平均成本', frvp: '點開始和結束的那兩天', brush: '按住拖曳', marker: '按住拖曳', text: '點要放文字的位置',
  plabel: '點要標的價位', up: '點一下，箭頭放在下面往上指', down: '點一下，箭頭放在上面往下指',
};
/** 要點好幾下的，每一下點哪裡 */
export const STEPS = {
  tri: ['上緣第一個高點', '下緣第一個低點', '上緣第二個高點', '下緣第二個低點'], pitch: ['起點', '下一個高點（低點）', '再下一個低點（高點）'], fibext: ['第一段的起點', '第一段的終點', '拉回的終點'],
  wm: ['第一個底（頭）', '中間的轉折，就是頸線', '第二個底（頭）'], hs: ['左肩', '左肩和頭中間的轉折', '頭', '頭和右肩中間的轉折', '右肩'],
  wave5: ['起點', '第 1 波的終點', '第 2 波的終點', '第 3 波的終點', '第 4 波的終點', '第 5 波的終點'], wave3: ['起點', 'A 波的終點', 'B 波的終點', 'C 波的終點'],
};
/** 可以寫字的。文字一定要有字，其他可以不寫 */
export const WRITES = ['text', 'plabel', 'up', 'down'];
const FREE = ['brush', 'marker'];
/** 快速鍵：Alt 加一個字母。單按字母是搜尋股票 */
export const KEYS = { KeyT: 'trend', KeyH: 'hline', KeyJ: 'hray', KeyV: 'vline', KeyF: 'fib' };
export const toolKey = e => (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && KEYS[e.code]) || null;
export const keyOf = tool => { const k = Object.keys(KEYS).find(x => KEYS[x] === tool); return k ? `Alt+${k.slice(3)}` : ''; };
export const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618];
// 這幾個色碼會跟著圖形存進使用者的資料。可以在後面加，不要改或拿掉，不然以前畫的線會變色。
export const COLORS = ['#e8edf7', '#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
export const MAX_SHAPES = 200;
/** 要知道每一格是哪一天、成交多少的，磚形圖、圈叉圖這種不看時間的線圖用不到 */
export const NEEDS_DAYS = ['avwap', 'regress', 'fibtime', 'frvp'];
const HIT = 7;

const num = v => typeof v === 'number' && Number.isFinite(v);
/** 從瀏覽器或雲端讀回來的圖形，只留下看得懂的 */
export function cleanShapes(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(s => s && NEED[s.t] && Array.isArray(s.pts) && (NEED[s.t] < 0 ? s.pts.length > 1 && s.pts.length <= 600 : s.pts.length === NEED[s.t])
      && s.pts.every(p => /^\d{4}-\d\d-\d\d$/.test(p?.d) && num(p.p) && (p.f === undefined || num(p.f))))
    .slice(0, MAX_SHAPES * 2)          // 舊的頁面只看得到一部分，兩邊合起來可能超過；超過時不能再加，但不能弄丟
    .map((s, i) => ({ id: typeof s.id === 'string' ? s.id.slice(0, 20) : `s${i}`, t: s.t, pts: s.pts.map(p => ({ d: p.d, p: p.p, ...(p.f ? { f: p.f } : {}), ...(/^\d\d:\d\d$/.test(p.m) ? { m: p.m } : {}) })),
      c: COLORS.includes(s.c) ? s.c : COLORS[1], w: [1, 2, 3].includes(s.w) ? s.w : 1, ...(s.s ? { s: String(s.s).slice(0, 120) } : {}), ...(s.lock ? { lock: true } : {}) }));
}

function segDist(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
}

export class Drawings {
  /** onChange(shapes)：要存檔時呼叫；onSelect(shape|null)；onStep()：點了一下，還沒畫完；onDone()：畫完一個；askText(預設文字) → Promise<string|null> */
  constructor({ onChange, onSelect, onStep, onDone, askText }) {
    Object.assign(this, { onChange, onSelect, onStep, onDone, askText });
    this.shapes = []; this.tool = 'cursor'; this.draft = null; this.sel = null;
    this.magnet = true; this.hidden = false; this.color = COLORS[1]; this.width = 2;
    this.undoStack = []; this.redoStack = []; this.drag = null;
    this.basis = null;          // 線圖畫還原股價時：{ factorAt(日期), from 還原價從哪天開始 }，見 adjust.js
    this.since = null; this.upto = null;      // 線圖現在從哪天畫到哪天（回放時只到那一天）
  }

  // 存的一律是原始股價。線圖切到還原股價時，畫的時候才換算，所以線會跟著那幾根 K 棒走，切回來也在原位。
  // 水平線例外：它是「現在的某個價位」，兩種畫法都在同一個價錢。
  _k(t, d) { return t === 'hline' || !this.basis ? 1 : this.basis.factorAt(d); }
  /** 圖形現在該畫在哪些價位 */
  shown(s) { return this.basis ? { ...s, pts: s.pts.map(p => ({ ...p, p: p.p * this._k(s.t, p.d) })), ...(s.cur ? { cur: { ...s.cur, p: s.cur.p * this._k(s.t, s.cur.d) } } : {}) } : s; }
  /** 有一點不在現在的圖上（還原價或資料沒有那麼早、回放還沒走到），整個先不畫，不然會擠到最邊邊、斜率也不對。水平的線早一點開始沒關係 */
  cutOff(s) {
    if (s.t === 'hline') return false;
    return s.pts.some(p => Boolean(this.basis && p.d < this.basis.from) || Boolean(this.upto && p.d > this.upto) || Boolean(this.since && s.t !== 'hray' && p.d < this.since));
  }
  /** 現在該告訴使用者點哪裡 */
  hint() {
    const steps = STEPS[this.tool], n = this.draft?.pts.length || 0;
    return steps ? `${n + 1}/${steps.length}　${steps[n]}` : HINT[this.tool];
  }
  /** 這個圖形代表的水平價位，可以拿來設警示；不是水平的就是 null */
  level(s) { const at = { hline: 0, hray: 0, plabel: 0, wm: 1 }[s.t]; return at === undefined ? null : this.shown(s).pts[at].p; }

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
  _pt(chart, x, y, snap = this.magnet, t = this.tool) {
    const n = chart.bars.length, i = chart.indexAt(x);
    let p = chart.priceAt(y);
    if (snap && i >= 0 && i < n) {     // 磁鐵：靠近開高低收 8px 內就吸過去
      const b = chart.bars[i], best = [b[1], b[2], b[3], b[4]].map(v => [Math.abs(chart.yOf(v) - y), v]).sort((a, c) => a[0] - c[0])[0];
      if (best[0] <= 8) p = best[1];
    }
    const when = this._when(chart, i);
    return { ...when, p: round(p / this._k(t, when.d)) };
  }
  /** 第 i 根是哪一天。在最後一根之後、第一根之前的空白，記離那一根幾格 (f) */
  _when(chart, i) { const n = chart.bars.length, k = Math.max(0, Math.min(n - 1, i)); return { ...day(chart.times[k]), ...(i === k ? {} : { f: i - k }) }; }
  _idx(chart, p) {
    let i = chart.indexOfTime(p.m && chart.times[0]?.length > 10 ? `${p.d} ${p.m}` : p.d);
    if (i === null) return chart.bars.length - 1 + (p.f || 0);
    // 磚形圖同一天可能有好幾塊，挑價格最近的那一塊
    const off = k => { const b = chart.bars[k]; return Math.max(0, b[3] - p.p, p.p - b[2]); };
    for (let k = i + 1; chart.times[k] === chart.times[i]; k++) if (off(k) < off(i)) i = k;
    return i + (p.f || 0);
  }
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
    if (FREE.includes(this.tool)) { this.draft = { ...this._new(), pts: [this._pt(chart, x, y, false)] }; return true; }
    if (!this.draft) this.draft = { ...this._new(), pts: [pt], cur: pt };
    else { this.draft.pts.push(pt); this.draft.cur = pt; }
    if (this.draft.pts.length >= NEED[this.tool]) this._finish(); else this.onStep?.();
    return true;
  }
  move(chart, x, y) {
    if (this.drag) {
      const s = this.shapes.find(q => q.id === this.drag.shape.id); if (!s) { this.drag = null; return true; }
      if (this.drag.handle !== null) s.pts[this.drag.handle] = this._pt(chart, x, y, this.magnet, s.t);
      else {
        const di = chart.indexAt(x) - chart.indexAt(this.drag.x), y0 = this.drag.y;
        s.pts = this.drag.orig.map(p => {
          const when = this._when(chart, this._idx(chart, { ...p, p: p.p * this._k(s.t, p.d) }) + di), { d } = when;
          return { ...when, p: round(chart.priceAt(chart.yOf(p.p * this._k(s.t, p.d)) + y - y0) / this._k(s.t, d)) };
        });
      }
      return true;
    }
    if (this.draft) {
      if (FREE.includes(this.tool)) { const l = this.draft.pts, p = this._pt(chart, x, y, false); if (l.length < 600 && (l[l.length - 1].d !== p.d || l[l.length - 1].p !== p.p || p.f)) l.push(p); } else this.draft.cur = this._pt(chart, x, y);
      return true;
    }
    this.hot = this.tool === 'cursor' && !this.hidden && Boolean(this._hit(chart, x, y));
    return false;
  }
  up() {
    if (this.drag) { const { before } = this.drag; this.drag = null; if (JSON.stringify(this.shapes) !== before) this._commit(before); }
    if (FREE.includes(this.tool) && this.draft) { if (this.draft.pts.length > 1) this._finish(); else this.draft = null; }
  }
  dbl(chart, x, y) {
    if (this.tool !== 'cursor') return true;
    const hit = this._hit(chart, x, y);
    if (WRITES.includes(hit?.shape.t)) this.editText();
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
    if (text !== null) { if (text || s.t !== 'text') this.update(s.id, { s: text.slice(0, 120) || undefined }); else this.remove(s.id); }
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
      const s = this.shapes[k]; if (this.cutOff(s)) continue;
      const v = this.shown(s), P = v.pts.map(p => this._xy(chart, p));
      if (this.sel === s.id && !(chart.byPrice && NEEDS_DAYS.includes(s.t))) { const h = this.handles(chart, v, P).findIndex(q => Math.hypot(q[0] - x, q[1] - y) <= HIT + 2); if (h >= 0) return { shape: s, handle: h }; }
      if (this._near(chart, v, P, x, y)) return { shape: s, handle: null };
    }
    return null;
  }
  /** 選起來時可以拖的圓點 */
  handles(chart, v, P) { return FREE.includes(v.t) ? [] : GEO[v.t]?.(chart, v, P, this).handles || P; }
  _near(chart, s, P, x, y) {
    if (GEO[s.t]) {
      if (chart.byPrice && NEEDS_DAYS.includes(s.t)) return false;
      const { paths, texts = [] } = GEO[s.t](chart, s, P, this);
      return paths.some(q => !q.soft && (q.close ? [...q.pts, q.pts[0]] : q.pts).some((p, i, l) => i && segDist(x, y, ...l[i - 1], ...p) <= Math.max(HIT, (q.w || 0) / 2)))
        || (WRITES.includes(s.t) && texts.some(t => { const b = textBox(t); return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; }));
    }
    const R = chart.plotRight, [a, b, c] = P;
    if (s.t === 'hline') return Math.abs(y - a[1]) <= HIT;
    if (s.t === 'vline') return Math.abs(x - a[0]) <= HIT;
    if (s.t === 'text') { const w = (s.s || '').length * 13 + 12; return x >= a[0] - 4 && x <= a[0] + w && Math.abs(y - a[1]) <= 12; }
    if (s.t === 'brush') return P.some((q, i) => i && segDist(x, y, ...P[i - 1], ...q) <= HIT);
    if (s.t === 'avwap') { if (chart.byPrice) return false; const v = this.avwap(chart, s), i = chart.indexAt(x); return Math.hypot(a[0] - x, a[1] - y) <= HIT + 2 || (v && v[i] !== null && v[i] !== undefined && Math.abs(chart.yOf(v[i]) - y) <= HIT); }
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
  /** 從定錨那根起算的平均成本，一根 K 棒一個值 */
  avwap(chart, s) { const B = chart.bars; return avwap(B.map(q => q[2]), B.map(q => q[3]), B.map(q => q[4]), B.map(q => q[5]), Math.max(0, this._idx(chart, s.pts[0]))); }
  _rrW(P) { return Math.max(60, Math.abs(P[2][0] - P[0][0]), Math.abs(P[1][0] - P[0][0])); }
  _ends(t, a, b, R) {
    if (t !== 'ray' && t !== 'extend') return [a, b];
    const at = x => [x, lineY(a, b, x)], dir = b[0] >= a[0];
    if (a[0] === b[0]) return [t === 'ray' ? a : [a[0], -5000], [a[0], b[1] >= a[1] ? 9000 : -5000]];
    return [t === 'ray' ? a : at(dir ? 0 : R), at(dir ? R : 0)];
  }
}

const round = v => Math.round(v * 100) / 100;
/** 線圖的時間 → 圖形存的日期。美股 30 分 K 多存幾點幾分 */
const day = t => (t.length > 10 ? { d: t.slice(0, 10), m: t.slice(11) } : { d: t });
const newId = () => Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 6);
