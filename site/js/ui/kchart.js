// 尋牛 TradeNiu 自製的 K 線圖引擎 (canvas)。
// 一張 canvas 畫全部分窗，所以時間軸天生對齊；支援十字線、滑鼠滾輪縮放、拖曳平移、觸控、鍵盤左右鍵。
// free: true 的圖，主圖上下也能拖；拖過以後範圍固定 (priceRange.js)，右下角出現「自動」，按了就回到自己找高低點。
//
// 分窗 (pane) 設定：
//   { key, weight | height, fixed: [min, max], levels: [..], legend(i) => html, series: [...] }
// series 的 type：
//   candle  主 K 線。style 是線圖類型 (workbench.js 的 TYPES)；bars 可換成別的 K 棒 (平均 K 線)
//           renko / break / kagi / pf 只看價格：一格不是一天，cols 是每一格的細節 (priceCharts.js)
//   line / area / hist / vol / dots     values, colors, color, width, dash；values 可以比 K 棒長 (往未來延伸)
//           line 給 colors 就一段一段換色（null 不畫），step 是階梯；hist 的 base 是從哪個數字長出來，thin 是細線
//   band    兩條線之間塗色：a, b, colorUp, colorDown；colors 是每一根的顏色
//   bg      整條底色：colors，每一根一個，null 不塗
//   marks   K 棒上下的小標記：items: [{ i, text, label, color, below, at: 'top' | 'bottom' | 'at' 畫在 y 那個數字 }]
//   profile 右側分價量：calc(from, to) => { lo, step, up, down, total, poc }
//   compare 比較用的另一檔：values (收盤價)。主圖會強制用百分比座標
//   hline   水平線：value, color, label, dash；fit 代表座標要包含它
//   shapes / paths / tags / tables  Pine 指標畫的框、線、標籤、表格 (indicator/objects.js)，畫法在 objectsView.js
//   gap     本站缺資料的日子，在兩根 K 棒中間畫虛線：items: [{ i 缺口後面那一根, text }]
// 主圖座標 scaleMode：'linear' | 'log' | 'pct'。overlay 是畫線工具 (drawings.js)。
import { paint, token } from './theme.js';
import { LAYER, drawObjects, drawTables, objectSpan, tagRoom } from './objectsView.js';
import { grab, shift, stretch, keepIn, axis, upDown } from '../priceRange.js';

// 顏色和字型都在 css/theme.css
const THEME = Object.fromEntries(Object.entries({
  bg: '--surface', grid: '--chart-grid', axisText: '--chart-text', sep: '--chart-sep', cross: '--chart-cross', tagBg: '--chart-tag', tagText: '--chart-tag-text',
  up: '--up', down: '--down', level: '--chart-level', accent: '--accent', volMa: '--chart-vol-ma',
}).map(([k, name]) => [k, token(name)]));
const AXIS_W = 66, TIME_H = 24, PAD_TOP = 8;
const FONT = `11px ${token('--chart-font')}`;
const soft = (name, a) => paint(`var(${name})/${a}`);

function niceStep(range, target) {
  const raw = range / Math.max(target, 1);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}
function fmtNum(v, step) {
  const a = Math.abs(v);
  if (a >= 1e8) return `${(v / 1e8).toFixed(1)}億`;
  if (a >= 1e4 && step >= 1000) return `${(v / 1e4).toFixed(a >= 1e5 ? 0 : 1)}萬`;
  const nd = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return v.toFixed(nd);
}

const firstValue = (v, from, to) => { for (let i = from; i <= to; i++) if (v[i]) return v[i]; return null; };
const pctText = (v, base) => { const q = (v / base - 1) * 100; return `${q > 0 ? '+' : ''}${q.toFixed(2)}%`; };

const LINE_STYLES = ['line', 'markers', 'step', 'area', 'hlc', 'baseline'];

export class KChart {
  constructor(container, { onHover, onView, onPaneResize, ratio, free = false } = {}) {
    this.el = container;
    this.ratio = ratio;      // 放大幾倍畫，平常跟螢幕一樣；分享圖要固定大小
    this.onHover = onHover;
    this.onView = onView;
    this.onPaneResize = onPaneResize;
    this.scaleMode = 'linear';
    this.yZoom = 1;          // 拖曳價格軸：>1 壓扁、<1 拉高
    this.free = free;        // 主圖能不能上下拖
    this.range = null;       // 上下拖過以後固定看的價格範圍，null 是自動
    this.tips = [];          // 滑鼠移上去要出現說明的地方：[x, y, 寬, 高, 文字]
    this.overlay = null;     // 畫線工具：接手滑鼠和觸控 (drawings.js)
    this.drawOverlay = null; // 把畫線工具的圖形畫出來 (drawingsView.js)
    this.syncTime = null;    // 其他圖的十字線停在哪一天
    this.at = null;          // 說明文字固定寫第幾根，平常是滑鼠指到的或最後一根
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'kchart-canvas'; this.canvas.dataset.hook = 'chart-canvas';
    this.legendLayer = document.createElement('div');
    this.legendLayer.className = 'kchart-legends';
    container.append(this.canvas, this.legendLayer);
    if (free) {
      this.autoBtn = document.createElement('button');
      Object.assign(this.autoBtn, { type: 'button', className: 'kchart-auto', hidden: true, textContent: '↕ 自動', title: '上下回到自動的位置。在右邊的價格上點兩下也可以' });
      this.autoBtn.dataset.hook = 'chart-auto';
      this.autoBtn.onclick = () => { this.autoRange(); this.draw(); };
      container.append(this.autoBtn);
    }
    this.ctx = this.canvas.getContext('2d');
    this.spacing = 9;
    this.end = 0;
    this.hover = null; // {x, y}
    this.panes = [];
    this.times = [];
    this.bars = [];
    this._raf = 0;
    this._bind();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
  }

  destroy() { this.ro.disconnect(); this._unbind(); this.el.innerHTML = ''; }

  /** keepView：重算指標、切換週期以外的更新時，不要把使用者捲到的位置重設 */
  setData(bars, panes, { keepView = false } = {}) {
    const offset = this.bars.length ? this.end - (this.bars.length - 1) : null;
    this.bars = bars;
    this.times = bars.map(b => b[0]);
    this.panes = panes;
    this.legendLayer.innerHTML = '';
    for (const p of panes) {
      p.legendEl = document.createElement('div');
      p.legendEl.className = `kchart-legend ${p.key === 'main' ? 'main' : ''}`; p.legendEl.dataset.hook = `legend-${p.key}`;
      this.legendLayer.appendChild(p.legendEl);
    }
    this.resize();
    if (keepView && offset !== null) { this.end = bars.length - 1 + offset; this.draw(); } else this.resetView();
  }

  resetView() {
    const n = this.bars.length;
    const plotW = Math.max(50, (this.w || 800) - AXIS_W);
    this.spacing = Math.max(4, Math.min(26, plotW / Math.min(Math.max(n + 6, this.byPrice ? 16 : 36), 140)));
    this.end = n - 1 + 3;
    this.autoRange();
    this.draw();
  }

  /** 只看最後 n 根，剛好填滿畫面 */
  showLast(n) {
    const plotW = Math.max(50, (this.w || 800) - AXIS_W), room = Math.max(1, Math.round(n * 0.02));
    this.spacing = Math.min(40, plotW / (n + room + 0.5));
    this.end = this.bars.length - 1 + room;
    this.autoRange();
    this.draw();
  }

  /** 剛好看第 from 根到第 to 根 */
  showRange(from, to) {
    this.spacing = Math.min(40, Math.max(50, (this.w || 800) - AXIS_W) / (to - from + 1));
    this.end = to;
    this.autoRange();
    this.draw();
  }
  /** 上下回到自動：不拉高、不壓扁，也不固定範圍 */
  autoRange() { this.yZoom = 1; this.range = null; }
  /** 不等下一個畫面，馬上畫好。說明文字換行後會變高，圖要再讓開一次 */
  flush() { for (let i = 0; i < 3; i++) { cancelAnimationFrame(this._raf); this._raf = 0; this._draw(); } }

  resize() {
    const r = this.el.getBoundingClientRect();
    this.w = Math.max(100, r.width); this.h = Math.max(120, r.height);
    const dpr = this.ratio || window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = `${this.w}px`; this.canvas.style.height = `${this.h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  // ---------- 座標 ----------
  get plotRight() { return this.w - AXIS_W; }
  xOf(i) { return this.plotRight - (this.end - i + 0.5) * this.spacing; }
  indexAt(x) { return Math.round(this.end + 0.5 - (this.plotRight - x) / this.spacing); }
  visibleRange() {
    const n = this.bars.length;
    const from = Math.max(0, Math.floor(this.end - this.plotRight / this.spacing));
    const to = Math.min(n - 1, Math.ceil(this.end));
    return [from, to];
  }
  clampView() {
    const n = this.bars.length;
    const visibleBars = this.plotRight / this.spacing;
    this.end = Math.min(this.end, n - 1 + visibleBars * 0.6);
    this.end = Math.max(this.end, Math.min(n - 1, visibleBars * 0.3));
  }

  layout() {
    const total = this.h - TIME_H;
    const fixed = this.panes.filter(p => p.height).reduce((s, p) => s + p.height, 0);
    let y = 0;
    for (const p of this.panes) {
      const h = p.height || Math.max(80, total - fixed);
      p.top = y; p.bottom = y + h; y += h;
    }
  }

  // ---------- 繪圖 ----------
  draw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
  }

  _draw() {
    const { ctx } = this;
    if (!this.w) return;
    if (!this.panes.length) { ctx.fillStyle = THEME.bg; ctx.fillRect(0, 0, this.w, this.h); return; }
    this.clampView();
    this.layout();
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = THEME.bg; ctx.fillRect(0, 0, this.w, this.h);
    ctx.font = FONT; ctx.textBaseline = 'middle';
    const [from, to] = this.visibleRange();
    this.tips = [];

    for (const p of this.panes) this._drawPane(p, from, to);
    if (this.autoBtn) this.autoBtn.hidden = !this.range && this.yZoom === 1;
    this._drawTimeAxis(from, to);
    this.drawOverlay?.(this);
    this._drawCrosshair();
    this._updateLegends();
    if (this.onView && (from !== this._vf || to !== this._vt)) { this._vf = from; this._vt = to; this.onView(from, to); }
  }

  mainPane() { return this.panes.find(p => p.key === 'main'); }
  /** 主圖：價格 → y、y → 價格 */
  yOf(price) { return this.mainPane()?.sc?.y(price) ?? 0; }
  priceAt(y) { const v = this.mainPane()?.sc?.inv(y); return v === undefined ? 0 : Math.max(v, 0.01); }

  _scale(p, from, to) {
    let lo = Infinity, hi = -Infinity;
    if (p.fixed) [lo, hi] = p.fixed;
    else {
      for (const s of p.series) {
        if (s.type === 'candle') {
          const src = s.bars || this.bars;
          for (let i = from; i <= to; i++) { const b = src[i]; if (b[3] < lo) lo = b[3]; if (b[2] > hi) hi = b[2]; }
          if (s.style === 'pf') for (let i = from; i <= to; i++) { const k = s.cols[i]; lo = Math.min(lo, s.level(k.lo - 0.5)); hi = Math.max(hi, s.level(k.hi + 0.5)); }   // X、O 有高度
          continue;
        }
        if (s.type === 'compare') {               // 換算成主圖的價格，座標才會一致
          const own = this._base(from, to), ref = firstValue(s.values, from, to);
          s.k = own && ref ? own / ref : null;
          if (s.k) for (let i = from; i <= to; i++) { const v = s.values[i]; if (v === null || v === undefined) continue; lo = Math.min(lo, v * s.k); hi = Math.max(hi, v * s.k); }
          continue;
        }
        if (s.type === 'hline' && s.fit) { lo = Math.min(lo, s.value); hi = Math.max(hi, s.value); continue; }
        if (!s.values || s.type === 'vol' || s.noScale) continue;
        for (let i = from; i <= to; i++) {
          const v = s.values[i];
          if (v === null || v === undefined) continue;
          if (v < lo) lo = v; if (v > hi) hi = v;
        }
        if (s.type === 'hist' && lo !== Infinity) { const b = s.base || 0; lo = Math.min(lo, b); hi = Math.max(hi, b); }
      }
      const far = (hi - lo) * 0.35, [a, z] = p.key === 'main' ? objectSpan(p.series, from, to, lo - far, hi + far) : objectSpan(p.series, from, to);
      if (a <= z) { lo = Math.min(lo, a); hi = Math.max(hi, z); }
      if (lo === Infinity) { lo = 0; hi = 1; }
      if (lo === hi) { const d = Math.abs(lo) * 0.02 || 1; lo -= d; hi += d; }
      const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
      if (p.key === 'main' && this.yZoom !== 1) { const m = (lo + hi) / 2, d = (hi - lo) / 2 * this.yZoom; lo = m - d; hi = m + d; }
      if (p.key === 'main') lo = Math.max(lo, 0.01);
    }
    let top = p.top + PAD_TOP + (p.key === 'main' ? this._headroom(p) : 18); const bottom = p.bottom - (p.key === 'main' ? 6 : 4);
    const volBand = p.series.some(s => s.type === 'vol') ? (bottom - top) * 0.2 : 0;
    let bot = bottom - volBand;
    if (p.key === 'main' && this.range && this.range.log !== (this.scaleMode === 'log')) this.range = null;      // 普通和對數座標的範圍不能互換
    if (p.key === 'main' && this.range) return this._fixed(p, from, to, { head: top, foot: bot, bottom, volBand });
    if (p.key === 'main' || p.series.some(s => s.type === 'tags')) [top, bot] = this._markRoom(p, from, to, lo, hi, top, bot);
    if (p.key === 'main' && this.scaleMode === 'log') {
      const a = Math.log(lo), z = Math.log(hi);
      return { lo, hi, top, bot: bottom, priceBot: bot, volBand,
        y: v => bot - (Math.log(Math.max(v, 1e-6)) - a) / (z - a) * (bot - top), inv: yy => Math.exp(a + (bot - yy) / (bot - top) * (z - a)) };
    }
    const base = p.key === 'main' && this.scaleMode === 'pct' ? this._base(from, to) : null;
    return { lo, hi, top, bot: bottom, priceBot: bot, volBand, base,
      y: v => bot - (v - lo) / (hi - lo) * (bot - top), inv: yy => lo + (bot - yy) / (bot - top) * (hi - lo) };
  }

  /** 畫面上的 K 棒最低和最高到哪裡 */
  _span(p, from, to) {
    let lo = Infinity, hi = -Infinity;
    const src = p.series.find(s => s.type === 'candle')?.bars || this.bars;
    for (let i = from; i <= to; i++) { lo = Math.min(lo, src[i][3]); hi = Math.max(hi, src[i][2]); }
    return [lo, hi];
  }
  /** 上下拖過的主圖：用固定的範圍，從最上緣畫到最下緣，K 棒可以移到說明文字和成交量的位置 */
  _fixed(p, from, to, { head, foot, bottom, volBand }) {
    const top = p.top + PAD_TOP, range = keepIn(this.range, ...this._span(p, from, to)), { y, inv } = axis(range, p.top, bottom);
    return { lo: inv(bottom), hi: inv(top), top, head, foot, bot: bottom, priceBot: bottom, volBand, base: this.scaleMode === 'pct' ? this._base(from, to) : null, range, y, inv };
  }
  /** 現在看到的價格範圍，用來接著拖 */
  _grab() { const p = this.mainPane(), { sc } = p; return sc.range || grab(sc.inv, p.top, sc.bot, this.scaleMode === 'log'); }

  /** K 棒上下的標記和標籤也要留位置：上面的不碰到說明文字，下面的不碰到成交量。各最多讓四分之一 */
  _markRoom(p, from, to, lo, hi, top0, bot0) {
    const log = this.scaleMode === 'log', f = v => (log ? Math.log(Math.max(v, 1e-6)) : v), a = f(lo), z = f(hi), most = (bot0 - top0) / 4, need = new Map();
    for (const s of p.series) {
      if (s.type === 'tags') for (const [k, m] of s.items.entries()) {
        const r = m.i >= from && m.i <= to + 30 && tagRoom(this, m); if (r) { need.set(`t${k}h`, [r[0], r[1], true]); need.set(`t${k}l`, [r[0], r[2], false]); }
      }
      if (s.type !== 'marks') continue;
      for (const m of s.items) {
        if (m.i < from || m.i > to || m.at && m.at !== 'above' && m.at !== 'below') continue;
        const key = `${m.i} ${m.below ? 'l' : 'h'}`; need.set(key, [this.bars[m.i][m.below ? 3 : 2], (need.get(key)?.[1] || 6) + (m.label ? 24 : 12), !m.below]);
      }
    }
    let top = top0, bot = bot0;
    for (let n = 0; need.size && n < 3; n++) for (const [v, px, up] of need.values()) {
      const r = (f(v) - a) / (z - a);
      if (!(r > 0 && r < 1)) continue;             // 上下縮放到畫面外的不管
      if (up) top = Math.min(top0 + most, Math.max(top, (top0 + px - bot * (1 - r)) / r));
      else bot = Math.max(bot0 - most, Math.min(bot, (bot0 - px - top * r) / (1 - r)));
    }
    return [top, bot];
  }

  // 左上角說明文字佔的高度。指標開得多、或手機上換行時會變高，要讓開才不會蓋到圖；最多讓四成
  _headroom(p) { return Math.max(44, Math.min(this._legendH || 0, (p.bottom - p.top) * 0.42)); }

  // 百分比座標的基準：畫面上第一根的收盤價
  _base(from, to) { for (let i = from; i <= to; i++) if (this.bars[i]?.[4]) return this.bars[i][4]; return null; }

  _drawPane(p, from, to) {
    const { ctx } = this;
    const sc = this._scale(p, from, to);
    p.sc = sc;
    const L = 0, R = this.plotRight;

    // 分隔線
    if (p.top > 0) { ctx.fillStyle = THEME.sep; ctx.fillRect(0, p.top, this.w, 1); }

    // 格線與價格刻度
    const want = Math.max(2, Math.floor((sc.priceBot - sc.top) / 42));
    ctx.fillStyle = THEME.axisText; ctx.textAlign = 'left';
    let lastY = Infinity;
    const tick = (v, text) => {
      const yy = Math.round(sc.y(v)) + 0.5;
      if (yy < sc.top - 4 || yy > sc.priceBot + 2 || lastY - yy < 14 || (sc.range && v < 0)) return;      // 股價沒有負的；對數座標上面會擠在一起
      lastY = yy;
      ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(R, yy); ctx.stroke();
      ctx.fillText(text, R + 8, yy);
    };
    if (sc.base) {
      const pl = (sc.lo / sc.base - 1) * 100, ph = (sc.hi / sc.base - 1) * 100, step = niceStep(ph - pl, want);
      for (let q = Math.ceil(pl / step) * step; q <= ph; q += step) tick(sc.base * (1 + q / 100), `${q > 0 ? '+' : ''}${fmtNum(Math.abs(q) < 1e-9 ? 0 : q, step)}%`);
    } else {
      const step = niceStep(sc.hi - sc.lo, want);
      for (let v = Math.ceil(sc.lo / step) * step; v <= sc.hi; v += step) tick(v, fmtNum(v, step));
    }
    // 參考線 (例如 KD 20/80)
    for (const lv of p.levels || []) {
      const yy = Math.round(sc.y(lv)) + 0.5;
      ctx.strokeStyle = THEME.level; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(R, yy); ctx.stroke(); ctx.setLineDash([]);
    }

    ctx.save();
    ctx.beginPath(); ctx.rect(0, p.top + 1, R, p.bottom - p.top - 1); ctx.clip();
    const bw = Math.max(1, Math.min(this.spacing * 0.7, this.spacing - 1.5));
    const under = { bg: 0, profile: 1, band: 1, vol: 1, ...LAYER }, order = [...p.series].sort((a, b) => (under[a.type] ?? 2) - (under[b.type] ?? 2));
    for (const s of order) {
      if (this._drawExtra(s, sc, from, to, bw)) continue;
      if (s.type === 'vol') {
        let vmax = 0;
        for (let i = from; i <= to; i++) vmax = Math.max(vmax, s.values[i] || 0);
        for (let i = from; i <= to; i++) {
          const v = s.values[i]; if (!v || !vmax) continue;
          const hgt = v / vmax * (sc.volBand - 4);
          ctx.fillStyle = paint(s.colors[i]);
          ctx.fillRect(Math.round(this.xOf(i) - bw / 2), sc.bot - hgt, Math.max(1, Math.round(bw)), hgt);
        }
        if (s.ma && vmax) {
          ctx.strokeStyle = THEME.volMa; ctx.lineWidth = 1; ctx.beginPath();
          let on = false;
          for (let i = from; i <= to; i++) {
            const v = s.ma[i]; if (v === null || v === undefined) { on = false; continue; }
            const y = sc.bot - Math.min(1, v / vmax) * (sc.volBand - 4);
            if (on) ctx.lineTo(this.xOf(i), y); else ctx.moveTo(this.xOf(i), y);
            on = true;
          }
          ctx.stroke();
        }
      } else if (s.type === 'candle') {
        const src = s.bars || this.bars, style = s.style || 'candle';
        if (LINE_STYLES.includes(style)) { this._drawCloseLine(src, style, sc, from, to); continue; }
        if (style === 'columns' || style === 'highlow') { this._drawColumns(src, style, sc, from, to, bw); continue; }
        if (style === 'renko' || style === 'break') { this._drawBricks(src, sc, from, to); continue; }
        if (style === 'kagi') { this._drawKagi(s.cols, sc, from, to); continue; }
        if (style === 'pf') { this._drawPointFigure(s.cols, s.level, sc, from, to); continue; }
        let vmax = 0;
        if (style === 'volcandle') for (let i = from; i <= to; i++) vmax = Math.max(vmax, src[i][5] || 0);
        for (let i = from; i <= to; i++) {
          const b = src[i], w = vmax ? Math.max(1, (this.spacing - 1) * Math.sqrt((b[5] || 0) / vmax)) : bw;
          const up = s.dir ? s.dir[i] >= 0 : b[4] >= b[1];
          const col = s.colors?.[i] ? paint(s.colors[i]) : up ? THEME.up : THEME.down;
          const x = Math.round(this.xOf(i)) + 0.5;
          ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, Math.round(sc.y(b[2]))); ctx.lineTo(x, Math.round(sc.y(b[3]))); ctx.stroke();
          const yo = sc.y(b[1]), yc = sc.y(b[4]);
          const top = Math.round(Math.min(yo, yc)), hgt = Math.max(1, Math.round(Math.abs(yc - yo)));
          const left = Math.round(x - w / 2), wid = Math.max(1, Math.round(w));
          if (style === 'bar') {
            ctx.fillRect(left, Math.round(yo), Math.round(x - left), 1); ctx.fillRect(Math.round(x), Math.round(yc), Math.round(x - left), 1);
          } else if (style === 'hollow' && b[4] >= b[1] && wid > 2) {
            ctx.fillStyle = THEME.bg; ctx.fillRect(left, top, wid, hgt);
            ctx.strokeRect(left + 0.5, top + 0.5, wid - 1, Math.max(1, hgt - 1));
          } else ctx.fillRect(left, top, wid, hgt);
        }
      } else if (s.type === 'hist') {
        const y0 = sc.y(s.base || 0), w = s.thin ? Math.min(bw, s.thin) : bw;
        for (let i = from; i <= to; i++) {
          const v = s.values[i]; if (v === null || v === undefined || (s.colors && !s.colors[i])) continue;
          ctx.fillStyle = s.colors ? paint(s.colors[i]) : (v >= 0 ? THEME.up : THEME.down);
          const y1 = sc.y(v);
          ctx.fillRect(Math.round(this.xOf(i) - w / 2), Math.min(y0, y1), Math.max(1, Math.round(w)), Math.max(1, Math.abs(y1 - y0)));
        }
      } else if (s.type === 'line' && (s.colors || s.step)) this._drawSteps(s, sc, from, to);
      else if (s.type === 'line' || s.type === 'area') {
        ctx.strokeStyle = paint(s.color); ctx.lineWidth = s.width || 1.25; ctx.lineJoin = 'round';
        if (s.dash) ctx.setLineDash(s.dash);
        ctx.beginPath();
        let started = false, firstX = 0, lastX = 0;
        const last = s.values.length > this.bars.length && to >= this.bars.length - 1 ? s.values.length - 1 : Math.min(this.bars.length - 1, to + 1);
        for (let i = Math.max(0, from - 1); i <= last; i++) {
          const v = s.values[i];
          if (v === null || v === undefined) { if (!s.connect) started = false; continue; }
          const x = this.xOf(i), yy = sc.y(v);
          if (!started) { ctx.moveTo(x, yy); started = true; firstX = x; } else ctx.lineTo(x, yy);
          lastX = x;
        }
        ctx.stroke(); ctx.setLineDash([]);
        if (s.type === 'area' && started) {
          ctx.lineTo(lastX, sc.priceBot); ctx.lineTo(firstX, sc.priceBot); ctx.closePath();
          const g = ctx.createLinearGradient(0, sc.top, 0, sc.priceBot);
          g.addColorStop(0, s.fill ? paint(s.fill) : soft('--accent', 0.18)); g.addColorStop(1, soft('--accent', 0));
          ctx.fillStyle = g; ctx.fill();
        }
        // 單點資料畫成圓點，否則看不到
        const pts = []; for (let i = from; i <= to; i++) if (s.values[i] !== null && s.values[i] !== undefined) pts.push(i);
        if (pts.length === 1) { ctx.fillStyle = paint(s.color); ctx.beginPath(); ctx.arc(this.xOf(pts[0]), sc.y(s.values[pts[0]]), 2.5, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    ctx.restore();

    // 最新價標籤
    if (p.lastTag) {
      const { value, color } = p.lastTag();
      if (value !== null && value !== undefined) {
        const yy = Math.max(sc.top, Math.min(sc.priceBot, sc.y(value)));
        ctx.strokeStyle = paint(color); ctx.globalAlpha = 0.5; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(0, Math.round(yy) + 0.5); ctx.lineTo(R, Math.round(yy) + 0.5); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        this._tag(R + 1, yy, sc.base ? pctText(value, sc.base) : p.fmt ? p.fmt(value) : String(value), paint(color), token('--chart-tag-strong'));
      }
    }
    ctx.save(); ctx.beginPath(); ctx.rect(0, p.top + 1, R, p.bottom - p.top - 1); ctx.clip();
    drawTables(this, p);
    ctx.restore();
  }

  // 一段一段換顏色的線、階梯線。每一段用它右邊那一根的顏色
  _drawSteps(s, sc, from, to) {
    const { ctx } = this, end = s.values.length > this.bars.length && to >= this.bars.length - 1 ? s.values.length - 1 : Math.min(this.bars.length - 1, to + 1);
    ctx.lineWidth = s.width || 1.25; ctx.lineJoin = 'round'; if (s.dash) ctx.setLineDash(s.dash);
    let px = null, py = null, pen = null;
    const lift = () => { if (pen) ctx.stroke(); pen = null; };
    for (let i = Math.max(0, from - 1); i <= end; i++) {
      const v = s.values[i];
      if (v === null || v === undefined) { if (!s.connect) { lift(); px = null; } continue; }
      const x = this.xOf(i), y = sc.y(v), c = s.colors ? s.colors[i] : s.color;
      if (px !== null && c) {
        if (pen !== c) { lift(); ctx.strokeStyle = paint(c); ctx.beginPath(); ctx.moveTo(px, py); pen = c; }
        if (s.step) ctx.lineTo(x, py);
        ctx.lineTo(x, y);
      } else lift();
      px = x; py = y;
    }
    lift(); ctx.setLineDash([]);
  }

  // 收盤線、圓點、階梯、面積、高低收、基準線（以畫面第一根收盤為基準，上紅下綠）
  _drawCloseLine(src, style, sc, from, to) {
    const { ctx } = this, a = Math.max(0, from - 1), z = Math.min(src.length - 1, to + 1);
    const path = () => {
      ctx.beginPath();
      for (let i = a; i <= z; i++) {
        const x = this.xOf(i), y = sc.y(src[i][4]);
        if (i === a) { ctx.moveTo(x, y); continue; }
        if (style === 'step') ctx.lineTo(x, sc.y(src[i - 1][4]));
        ctx.lineTo(x, y);
      }
    };
    if (style === 'hlc') {
      ctx.beginPath();
      for (let i = a; i <= z; i++) { const x = this.xOf(i), y = sc.y(src[i][2]); if (i === a) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      for (let i = z; i >= a; i--) ctx.lineTo(this.xOf(i), sc.y(src[i][3]));
      ctx.closePath(); ctx.fillStyle = soft('--accent', .2); ctx.fill();
    }
    ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    if (style === 'baseline') {
      const y0 = sc.y(this._base(from, to) || src[a][4]);
      for (const [top, h, col, fill] of [[0, y0, THEME.up, soft('--up', .14)], [y0, this.h - y0, THEME.down, soft('--down', .14)]]) {
        ctx.save(); ctx.beginPath(); ctx.rect(0, top, this.plotRight, Math.max(0, h)); ctx.clip();
        path(); ctx.strokeStyle = col; ctx.stroke();
        ctx.lineTo(this.xOf(z), y0); ctx.lineTo(this.xOf(a), y0); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = THEME.level; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(this.plotRight, y0); ctx.stroke(); ctx.setLineDash([]);
      return;
    }
    path(); ctx.strokeStyle = THEME.accent; ctx.stroke();
    if (style === 'markers') {
      const r = Math.max(1.6, Math.min(4, this.spacing / 4));
      ctx.fillStyle = THEME.accent;
      for (let i = a; i <= z; i++) { ctx.beginPath(); ctx.arc(this.xOf(i), sc.y(src[i][4]), r, 0, Math.PI * 2); ctx.fill(); }
    }
    if (style === 'area') {
      ctx.lineTo(this.xOf(z), sc.priceBot); ctx.lineTo(this.xOf(a), sc.priceBot); ctx.closePath();
      const g = ctx.createLinearGradient(0, sc.top, 0, sc.priceBot);
      g.addColorStop(0, soft('--accent', .28)); g.addColorStop(1, soft('--accent', 0));
      ctx.fillStyle = g; ctx.fill();
    }
  }

  // 柱狀圖（從底部長到收盤價）、高低區間（只畫最低到最高）
  _drawColumns(src, style, sc, from, to, bw) {
    const { ctx } = this, w = Math.max(1, Math.round(bw));
    for (let i = from; i <= to; i++) {
      const b = src[i], prev = i ? src[i - 1][4] : b[1], left = Math.round(this.xOf(i) - bw / 2);
      ctx.fillStyle = style === 'highlow' ? THEME.accent : b[4] >= prev ? soft('--up', .5) : soft('--down', .5);   // 淡一點，均線才看得到
      const y0 = Math.round(sc.y(style === 'highlow' ? b[2] : b[4])), y1 = style === 'highlow' ? Math.round(sc.y(b[3])) : sc.priceBot;
      ctx.fillRect(left, y0, w, Math.max(1, y1 - y0));
    }
  }

  // 磚形圖、新價線：從起點畫到終點，沒有上下影線
  _drawBricks(src, sc, from, to) {
    const { ctx } = this, gap = this.spacing > 5 ? 1 : 0, w = Math.max(1, this.spacing - gap);
    for (let i = from; i <= to; i++) {
      const b = src[i], y0 = Math.round(sc.y(b[2])), y1 = Math.round(sc.y(b[3]));
      ctx.fillStyle = b[4] >= b[1] ? THEME.up : THEME.down;
      ctx.fillRect(Math.round(this.xOf(i) - w / 2), y0, Math.round(w), Math.max(1, y1 - y0 - (y1 - y0 > 4 ? 1 : 0)));
    }
  }

  // 卡吉圖：一條折線，粗紅線是漲過前高，細綠線是跌破前低
  _drawKagi(cols, sc, from, to) {
    const { ctx } = this;
    const pen = thick => { ctx.strokeStyle = thick ? THEME.up : THEME.down; ctx.lineWidth = thick ? 3.5 : 1.5; };
    ctx.lineCap = 'square';
    for (let i = Math.max(0, from - 1); i <= Math.min(cols.length - 1, to + 1); i++) {
      const k = cols[i], x = this.xOf(i), y0 = sc.y(k.a);
      if (i && !k.first) { pen(cols[i - 1].thick); ctx.beginPath(); ctx.moveTo(this.xOf(i - 1), y0); ctx.lineTo(x, y0); ctx.stroke(); }
      for (const [a, z, thick] of k.parts) { pen(thick); ctx.beginPath(); ctx.moveTo(x, sc.y(a)); ctx.lineTo(x, sc.y(z)); ctx.stroke(); }
    }
    ctx.lineCap = 'butt';
  }

  // 圈叉圖：漲的一欄打 X，跌的一欄畫 O。格子太小就只畫直條
  _drawPointFigure(cols, level, sc, from, to) {
    const { ctx } = this;
    for (let i = from; i <= to; i++) {
      const c = cols[i], x = this.xOf(i), col = c.up ? THEME.up : THEME.down;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.5;
      for (let k = c.lo; k <= c.hi; k++) {
        const y1 = sc.y(level(k + 0.5)), y0 = sc.y(level(k - 0.5)), h = y0 - y1, y = (y0 + y1) / 2;
        const rx = Math.min(9, (this.spacing - 2) / 2), ry = Math.min(9, (h - 1.5) / 2, rx * 1.5);
        if (rx < 1.5 || ry < 1.5) { ctx.fillRect(x - Math.max(0.5, rx), y1, Math.max(1, rx * 2), Math.max(1, h)); continue; }
        ctx.beginPath();
        if (c.up) { ctx.moveTo(x - rx, y - ry); ctx.lineTo(x + rx, y + ry); ctx.moveTo(x + rx, y - ry); ctx.lineTo(x - rx, y + ry); } else ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // 後來加的幾種 series。畫了就回 true。
  _drawExtra(s, sc, from, to, bw) {
    const { ctx } = this;
    if (drawObjects(this, s, sc)) return true;
    if (s.type === 'gap') {
      ctx.strokeStyle = THEME.axisText; ctx.fillStyle = THEME.axisText; ctx.lineWidth = 1; ctx.textAlign = 'center';
      for (const { i, text } of s.items) {
        if (i <= from || i > to) continue;
        const x = Math.round(this.xOf(i) - this.spacing / 2) + 0.5;
        ctx.globalAlpha = 0.6; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(x, (sc.head ?? sc.top) + 14); ctx.lineTo(x, sc.bot); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        if (this.spacing >= 3) ctx.fillText(text, x, (sc.head ?? sc.top) + 6);
      }
      return true;
    }
    if (s.type === 'dots') {
      for (let i = from; i <= to; i++) {
        const v = s.values[i]; if (v === null || v === undefined) continue;
        if (s.colors && !s.colors[i]) continue;
        ctx.fillStyle = paint(s.colors ? s.colors[i] : s.color);
        ctx.beginPath(); ctx.arc(this.xOf(i), sc.y(v), Math.min(2.2 + (s.size || 1) - 1, Math.max(1.2, this.spacing / 5)), 0, Math.PI * 2); ctx.fill();
      }
      return true;
    }
    if (s.type === 'bg') {
      for (let i = from; i <= Math.min(s.colors.length - 1, to >= this.bars.length - 1 ? s.colors.length - 1 : to); i++) {
        const c = s.colors[i]; if (!c) continue;
        const x0 = Math.round(this.xOf(i) - this.spacing / 2), x1 = Math.round(this.xOf(i) + this.spacing / 2);     // 靠齊像素，相鄰兩根中間才不會有縫
        ctx.fillStyle = paint(c); ctx.fillRect(x0, sc.top - PAD_TOP - 60, x1 - x0, sc.bot - sc.top + PAD_TOP + 70);
      }
      return true;
    }
    if (s.type === 'band') {
      const last = Math.max(s.a.length, s.b.length) > this.bars.length && to >= this.bars.length - 1 ? s.a.length - 1 : Math.min(this.bars.length - 1, to + 1);
      for (let i = Math.max(1, from); i <= last; i++) {
        const a0 = s.a[i - 1], a1 = s.a[i], b0 = s.b[i - 1], b1 = s.b[i];
        if ([a0, a1, b0, b1].some(v => v === null || v === undefined)) continue;
        if (s.colors && !s.colors[i]) continue;
        const x0 = this.xOf(i - 1), x1 = this.xOf(i);
        ctx.fillStyle = paint(s.colors ? s.colors[i] : a1 >= b1 ? s.colorUp : (s.colorDown || s.colorUp));
        ctx.beginPath(); ctx.moveTo(x0, sc.y(a0)); ctx.lineTo(x1, sc.y(a1)); ctx.lineTo(x1, sc.y(b1)); ctx.lineTo(x0, sc.y(b0)); ctx.closePath(); ctx.fill();
      }
      return true;
    }
    if (s.type === 'compare') {
      if (!s.k) return true;
      ctx.strokeStyle = paint(s.color); ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.beginPath();
      let on = false, lastV = null;
      for (let i = Math.max(0, from - 1); i <= Math.min(this.bars.length - 1, to + 1); i++) {
        const v = s.values[i]; if (v === null || v === undefined) continue;   // 缺的日子直接連過去
        const x = this.xOf(i), y = sc.y(v * s.k);
        if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        on = true; if (i <= to) lastV = v * s.k;
      }
      ctx.stroke();
      s.last = lastV;
      return true;
    }
    if (s.type === 'marks') {
      ctx.textAlign = 'center';
      const seen = {};
      for (const m of s.items) {
        if (m.i < from || m.i > to) continue;
        const b = this.bars[m.i], key = `${m.i}${m.at || m.below}`, k = seen[key] = (seen[key] || 0) + 1, x = this.xOf(m.i);
        const y = m.at === 'at' ? sc.y(m.y) : m.at === 'top' ? (sc.head ?? sc.top) + 12 * k - 4 : m.at === 'bottom' ? (sc.foot ?? sc.priceBot) - 12 * k + 4 : m.below ? sc.y(b[3]) + 12 * k : sc.y(b[2]) - 12 * k;
        ctx.font = `bold 10px ${token('--chart-font-cjk')}`; ctx.fillStyle = paint(m.color);
        ctx.fillText(m.text, x, y);
        if (m.label) { seen[key]++; ctx.fillText(m.label, x, m.at === 'bottom' || m.at === 'above' ? y - 12 : m.at === 'at' || m.at === 'top' || m.below ? y + 12 : y - 12); }
      }
      ctx.font = FONT;
      return true;
    }
    if (s.type === 'hline') {
      const y = Math.round(sc.y(s.value)) + 0.5;
      ctx.strokeStyle = paint(s.color); ctx.lineWidth = 1; ctx.setLineDash(s.dash === null ? [] : s.dash || [6, 4]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.plotRight, y); ctx.stroke(); ctx.setLineDash([]);
      if (s.label) { ctx.fillStyle = paint(s.color); ctx.textAlign = 'right'; ctx.fillText(s.label, this.plotRight - 6, y - 8); }
      return true;
    }
    if (s.type === 'profile') {
      const p = s.calc(from, to); if (!p) return true;
      const max = Math.max(...p.total, 1), W = this.plotRight * 0.22;
      for (let r = 0; r < p.total.length; r++) {
        const y1 = sc.y(p.lo + p.step * (r + 1)), y0 = sc.y(p.lo + p.step * r), hgt = Math.max(1, y0 - y1 - 1);
        const wu = p.up[r] / max * W, wd = p.down[r] / max * W, dim = r === p.poc ? .42 : .2;
        ctx.fillStyle = soft('--up', dim); ctx.fillRect(this.plotRight - wu, y1, wu, hgt);
        ctx.fillStyle = soft('--down', dim); ctx.fillRect(this.plotRight - wu - wd, y1, wd, hgt);
      }
      return true;
    }
    return false;
  }

  _tag(x, y, text, bg, fg) {
    const { ctx } = this;
    const w = AXIS_W - 4, h = 18;
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y - h / 2, w, h, 3) : ctx.rect(x, y - h / 2, w, h); ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.fillText(text, x + 6, y);
  }

  _drawTimeAxis(from, to) {
    const { ctx } = this;
    const y = this.h - TIME_H;
    ctx.fillStyle = THEME.sep; ctx.fillRect(0, y, this.w, 1);
    ctx.fillStyle = THEME.axisText; ctx.textAlign = 'center';
    const minGap = 70;
    let lastX = -Infinity, lastMonth = null;
    const years = to > from ? this.times[to].slice(0, 4) - this.times[from].slice(0, 4) : 0;   // 看好幾年時只標年份
    for (let i = from; i <= to; i++) {
      const t = this.times[i]; const m = t.slice(0, 7);
      const x = this.xOf(i);
      const monthChange = years >= 3 ? lastMonth !== null && m.slice(0, 4) !== lastMonth.slice(0, 4) : m !== lastMonth;
      lastMonth = m;
      const sparse = (to - from) < 25;
      if (!(monthChange || sparse) || x - lastX < minGap || x < 20 || x > this.plotRight - 10) continue;
      const label = monthChange && !sparse
        ? (years >= 3 || t.slice(5, 7) === '01' ? `${t.slice(0, 4)}` : `${Number(t.slice(5, 7))}月`)
        : `${Number(t.slice(5, 7))}/${Number(t.slice(8, 10))}`;
      ctx.fillText(label, x, y + TIME_H / 2);
      ctx.strokeStyle = THEME.grid; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, y); ctx.stroke();
      lastX = x;
    }
  }

  _drawCrosshair() {
    const { ctx } = this;
    if (!this.hover && this.syncTime && this.bars.length) {   // 其他圖正在移動十字線：這裡只畫直線
      const i = this.indexOfTime(this.syncTime);
      if (i !== null) {
        const x = Math.round(this.xOf(i)) + 0.5;
        if (x > 0 && x < this.plotRight) {
          ctx.strokeStyle = THEME.cross; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.h - TIME_H); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }
    const tip = this.hover ? this.tips.findLast(([x, y, w, h]) => this.hover.x >= x && this.hover.x <= x + w && this.hover.y >= y && this.hover.y <= y + h)?.[4] || '' : '';
    if (this.canvas.title !== tip) this.canvas.title = tip;       // 標籤和表格自己的說明 (tooltip)，只當文字
    if (!this.hover || !this.bars.length) return;
    const { x, y } = this.hover;
    if (x > this.plotRight || y > this.h - TIME_H) return;
    const i = Math.max(0, Math.min(this.bars.length - 1, this.indexAt(x)));
    const cx = Math.round(this.xOf(i)) + 0.5;
    ctx.strokeStyle = THEME.cross; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, this.h - TIME_H); ctx.stroke();
    const yy = Math.round(y) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(this.plotRight, yy); ctx.stroke();
    ctx.setLineDash([]);
    // 價格標籤
    const p = this.panes.find(q => y >= q.top && y < q.bottom);
    if (p && p.sc) {
      const sc = p.sc;
      const v = sc.inv(y);
      if (y <= sc.priceBot && !(sc.range && v < 0)) this._tag(this.plotRight + 1, y, sc.base ? pctText(v, sc.base) : fmtNum(v, niceStep(sc.hi - sc.lo, 6) / 10), THEME.tagBg, THEME.tagText);
    }
    // 日期標籤
    const t = this.times[i];
    ctx.font = FONT; const tw = ctx.measureText(t).width + 16;
    const ty = this.h - TIME_H + 3;
    ctx.fillStyle = THEME.tagBg;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - tw / 2, ty, tw, 18, 3) : ctx.rect(cx - tw / 2, ty, tw, 18); ctx.fill();
    ctx.fillStyle = THEME.tagText; ctx.textAlign = 'center'; ctx.fillText(t, cx, ty + 9);
  }

  /** 第一根日期 >= t 的 K 棒；t 在最後一根之後就是 null */
  indexOfTime(t) {
    let a = 0, z = this.times.length;
    while (a < z) { const m = (a + z) >> 1; if (this.times[m] < t) a = m + 1; else z = m; }
    return a < this.times.length ? a : null;
  }

  /** 畫面上的樣子整張存成 PNG，只給使用者自己看。要公開的用 shareView.js */
  toImage(caption) {
    const dpr = window.devicePixelRatio || 1, head = 34, out = document.createElement('canvas');
    out.width = this.canvas.width; out.height = this.canvas.height + head * dpr;
    const c = out.getContext('2d');
    c.scale(dpr, dpr); c.fillStyle = THEME.bg; c.fillRect(0, 0, this.w, this.h + head);
    c.font = `600 14px ${FONT.slice(5)}`; c.fillStyle = token('--text'); c.textBaseline = 'middle';
    c.fillText(caption, 12, head / 2);
    c.font = FONT; c.fillStyle = THEME.axisText; c.textAlign = 'right';
    c.fillText('尋牛 TradeNiu · 盤後資料 · 不構成投資建議', this.w - 12, head / 2);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.canvas, 0, head * dpr);
    return out;
  }

  hoverIndex() {
    if (this.at !== null) return this.at;
    if (!this.hover && this.syncTime) { const i = this.indexOfTime(this.syncTime); if (i !== null) return i; }
    if (!this.hover || this.hover.x > this.plotRight) return this.bars.length - 1;
    return Math.max(0, Math.min(this.bars.length - 1, this.indexAt(this.hover.x)));
  }

  _updateLegends() {
    const i = this.hoverIndex();
    for (const p of this.panes) {
      if (!p.legendEl) continue;
      p.legendEl.style.top = `${p.top + (p.key === 'main' ? 8 : 4)}px`;
      const html = p.legend ? p.legend(i) : '';
      if (p._lastLegend !== html) { p.legendEl.innerHTML = html; p._lastLegend = html; }
      if (p.key === 'main') { const h = p.legendEl.offsetHeight + 4; if (h !== this._legendH) { this._legendH = h; this.draw(); } }
    }
    if (this.onHover && this.hover) this.onHover(i, this.times[i]);
  }

  // ---------- 互動 ----------
  _bind() {
    const c = this.canvas;
    let drag = null, pinch = null;
    this._h = {
      move: e => {
        const r = c.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        if (drag?.sep) {              // 拖分隔線：調整下面那個分窗的高度
          drag.sep.height = Math.max(48, Math.min(this.h * 0.6, drag.h + drag.y - y));
        } else if (drag?.axis) {      // 拖價格軸：拉高或壓扁主圖
          const k = Math.exp((y - drag.y) / 160);
          if (drag.range) { const m = this.mainPane(); if (m?.sc) this.range = stretch(drag.range, k, ...this._span(m, ...this.visibleRange())); } else this.yZoom = Math.max(0.2, Math.min(8, drag.z * k));
        } else if (drag) this._pan(drag, x, y); else if (this.overlay?.move(this, x, y, e)) { /* 畫線工具接手 */ }
        c.style.cursor = drag ? '' : this._sepAt(y) && x < this.plotRight ? 'row-resize' : x > this.plotRight ? 'ns-resize' : this.overlay?.cursor || '';
        this.hover = { x, y };
        this.draw();
      },
      leave: () => { this.hover = null; if (this.onHover) this.onHover(null, null); this.draw(); },
      down: e => {
        if (e.button !== 0) return;
        const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        const sep = this._sepAt(y);
        if (sep && x < this.plotRight && !this.overlay?.busy) { drag = { sep, y, h: sep.height }; return; }
        if (x > this.plotRight) { const m = this.mainPane(); if (m && y < m.bottom) drag = { axis: true, y, z: this.yZoom, range: this.range && this._grab() }; return; }
        if (this.overlay?.down(this, x, y, e)) { this.draw(); return; }
        drag = this._hold(x, y); c.classList.add('grabbing');
      },
      up: () => {
        if (drag?.sep && this.onPaneResize) this.onPaneResize(drag.sep.key, drag.sep.height);
        drag = null; c.classList.remove('grabbing');
        this.overlay?.up(this);
      },
      wheel: e => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        const x = Math.min(e.clientX - r.left, this.plotRight);
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { this.end += e.deltaX / this.spacing; this.draw(); return; }
        this._zoom(x, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      },
      dbl: e => {
        const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        if (x > this.plotRight) { this.autoRange(); this.draw(); return; }
        if (this.overlay?.dbl(this, x, y)) return;
        this.resetView();
      },
      key: e => {
        if (!this.hover || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
        if (e.key === 'ArrowLeft') { this.end -= 1; this.draw(); }
        if (e.key === 'ArrowRight') { this.end += 1; this.draw(); }
        if (e.key === 'ArrowUp') this._zoom(this.plotRight, 1.15);
        if (e.key === 'ArrowDown') this._zoom(this.plotRight, 1 / 1.15);
      },
      tstart: e => {
        const r = c.getBoundingClientRect();
        if (e.touches.length === 1) {
          const x = e.touches[0].clientX - r.left, y = e.touches[0].clientY - r.top;
          if (this.overlay?.down(this, x, y, e)) { this._touchDraw = true; e.preventDefault(); this.hover = { x, y }; this.draw(); return; }
          drag = this._hold(x, y);
        }
        if (e.touches.length === 2) { pinch = { d: Math.abs(e.touches[0].clientX - e.touches[1].clientX), s: this.spacing }; drag = null; }
      },
      tmove: e => {
        const r = c.getBoundingClientRect();
        if (this._touchDraw && e.touches.length === 1) {
          e.preventDefault();
          const x = e.touches[0].clientX - r.left, y = e.touches[0].clientY - r.top;
          this.overlay?.move(this, x, y, e); this.hover = { x, y }; this.draw(); return;
        }
        if (pinch && e.touches.length === 2) {
          e.preventDefault();
          const d = Math.abs(e.touches[0].clientX - e.touches[1].clientX);
          const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
          this._zoomTo(Math.min(mid, this.plotRight), pinch.s * d / (pinch.d || 1));
        } else if (drag && e.touches.length === 1) {
          e.preventDefault();
          const x = e.touches[0].clientX - r.left, y = e.touches[0].clientY - r.top;
          this._pan(drag, x, y);
          this.hover = { x, y };
          this.draw();
        }
      },
      tend: () => { drag = null; pinch = null; if (this._touchDraw) { this._touchDraw = false; this.overlay?.up(this); this.draw(); } },
    };
    c.addEventListener('mousemove', this._h.move);
    c.addEventListener('mouseleave', this._h.leave);
    c.addEventListener('mousedown', this._h.down);
    window.addEventListener('mouseup', this._h.up);
    c.addEventListener('wheel', this._h.wheel, { passive: false });
    c.addEventListener('dblclick', this._h.dbl);
    window.addEventListener('keydown', this._h.key);
    c.addEventListener('touchstart', this._h.tstart, { passive: false });
    c.addEventListener('touchmove', this._h.tmove, { passive: false });
    c.addEventListener('touchend', this._h.tend);
  }

  _unbind() {
    window.removeEventListener('mouseup', this._h.up);
    window.removeEventListener('keydown', this._h.key);
  }

  // 抓住圖：左右一定能拖；從主圖抓的，上下也能拖
  _hold(x, y) { const m = this.mainPane(); return { x, y, end: this.end, upDown: Boolean(this.free && m?.sc && this.bars.length && y < m.bottom), range: null }; }
  _pan(drag, x, y) {
    this.end = drag.end + (drag.x - x) / this.spacing;
    const m = this.mainPane();
    if (!drag.upDown || !m?.sc) return;      // 拖到一半資料換了、還沒重畫
    if (!drag.range) {             // 還沒開始上下拖：只是左右拖的時候晃到就不算
      const over = upDown(x - drag.x, y - drag.y);
      if (!over) return;
      drag.range = this._grab(); drag.y = y - over;
    }
    this.range = shift(drag.range, y - drag.y, m.sc.bot - m.top);
  }

  // 滑鼠是不是在某個副圖的上緣 (分隔線)；只有固定高度的分窗能拖
  _sepAt(y) { return this.panes.find(p => p.height && p.top > 0 && Math.abs(y - p.top) <= 4) || null; }

  _zoom(x, factor) { this._zoomTo(x, this.spacing * factor); }
  _zoomTo(x, spacing) {
    const idx = this.end - (this.plotRight - x) / this.spacing;
    const whole = this.plotRight / (this.bars.length * 1.02 + 0.5);                       // 最小縮到剛好看完整走勢
    this.spacing = Math.max(Math.min(2, whole), Math.min(40, spacing));
    this.end = idx + (this.plotRight - x) / this.spacing;
    this.draw();
  }
}
