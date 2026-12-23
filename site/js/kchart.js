// 選股雷達自製的 K 線圖引擎 (canvas)。
// 一張 canvas 畫全部分窗，所以時間軸天生對齊；支援十字線、滑鼠滾輪縮放、拖曳平移、觸控、鍵盤左右鍵。
//
// 分窗 (pane) 設定：
//   { key, weight | height, fixed: [min, max], levels: [..], legend(i) => html,
//     series: [{ type: 'candle' | 'line' | 'hist' | 'vol' | 'area', values, colors, color, width, dash }] }

const THEME = {
  bg: '#070b14', grid: 'rgba(120,140,180,0.07)', axis: '#56627a', axisText: '#7d8aa3', sep: '#1a2334',
  cross: 'rgba(200,210,235,0.45)', tagBg: '#26324a', tagText: '#e6ebf5',
  up: '#ff4d5e', down: '#19c39b', level: 'rgba(160,175,205,0.22)',
};
const AXIS_W = 66, TIME_H = 24, PAD_TOP = 8;
const FONT = '11px -apple-system, "Segoe UI", "Noto Sans TC", "PingFang TC", sans-serif';

function niceStep(range, target) {
  const raw = range / Math.max(target, 1);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}
function fmtNum(v, step) {
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toFixed(1) + '億';
  if (a >= 1e4 && step >= 1000) return (v / 1e4).toFixed(a >= 1e5 ? 0 : 1) + '萬';
  const nd = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return v.toFixed(nd);
}

export class KChart {
  constructor(container, { onHover } = {}) {
    this.el = container;
    this.onHover = onHover;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'kchart-canvas';
    this.legendLayer = document.createElement('div');
    this.legendLayer.className = 'kchart-legends';
    container.append(this.canvas, this.legendLayer);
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

  setData(bars, panes) {
    this.bars = bars;
    this.times = bars.map(b => b[0]);
    this.panes = panes;
    this.legendLayer.innerHTML = '';
    for (const p of panes) {
      p.legendEl = document.createElement('div');
      p.legendEl.className = `kchart-legend ${p.key === 'main' ? 'main' : ''}`;
      this.legendLayer.appendChild(p.legendEl);
    }
    this.resize();
    this.resetView();
  }

  resetView() {
    const n = this.bars.length;
    const plotW = Math.max(50, (this.w || 800) - AXIS_W);
    this.spacing = Math.max(4, Math.min(14, plotW / Math.min(Math.max(n, 30), 140)));
    this.end = n - 1 + 3;
    this.draw();
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    this.w = Math.max(100, r.width); this.h = Math.max(120, r.height);
    const dpr = window.devicePixelRatio || 1;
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
    if (!this.w || !this.panes.length) return;
    this.clampView();
    this.layout();
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = THEME.bg; ctx.fillRect(0, 0, this.w, this.h);
    ctx.font = FONT; ctx.textBaseline = 'middle';
    const [from, to] = this.visibleRange();

    for (const p of this.panes) this._drawPane(p, from, to);
    this._drawTimeAxis(from, to);
    this._drawCrosshair();
    this._updateLegends();
  }

  _scale(p, from, to) {
    let lo = Infinity, hi = -Infinity;
    if (p.fixed) [lo, hi] = p.fixed;
    else {
      for (const s of p.series) {
        if (s.type === 'vol') continue;
        for (let i = from; i <= to; i++) {
          if (s.type === 'candle') { const b = this.bars[i]; if (b[3] < lo) lo = b[3]; if (b[2] > hi) hi = b[2]; continue; }
          const v = s.values[i];
          if (v === null || v === undefined) continue;
          if (v < lo) lo = v; if (v > hi) hi = v;
        }
        if (s.type === 'hist') { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      }
      if (lo === Infinity) { lo = 0; hi = 1; }
      if (lo === hi) { const d = Math.abs(lo) * 0.02 || 1; lo -= d; hi += d; }
      const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    }
    const top = p.top + PAD_TOP + (p.key === 'main' ? 44 : 18), bottom = p.bottom - (p.key === 'main' ? 6 : 4);
    const volBand = p.series.some(s => s.type === 'vol') ? (bottom - top) * 0.2 : 0;
    const bot = bottom - volBand;
    const y = v => bot - (v - lo) / (hi - lo) * (bot - top);
    return { lo, hi, top, bot: bottom, priceBot: bot, y, volBand };
  }

  _drawPane(p, from, to) {
    const { ctx } = this;
    const sc = this._scale(p, from, to);
    p.sc = sc;
    const L = 0, R = this.plotRight;

    // 分隔線
    if (p.top > 0) { ctx.fillStyle = THEME.sep; ctx.fillRect(0, p.top, this.w, 1); }

    // 格線與價格刻度
    const step = niceStep(sc.hi - sc.lo, Math.max(2, Math.floor((sc.priceBot - sc.top) / 42)));
    ctx.fillStyle = THEME.axisText; ctx.textAlign = 'left';
    for (let v = Math.ceil(sc.lo / step) * step; v <= sc.hi; v += step) {
      const yy = Math.round(sc.y(v)) + 0.5;
      if (yy < sc.top - 4 || yy > sc.priceBot + 2) continue;
      ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(R, yy); ctx.stroke();
      ctx.fillText(fmtNum(v, step), R + 8, yy);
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
    for (const s of p.series) {
      if (s.type === 'vol') {
        let vmax = 0;
        for (let i = from; i <= to; i++) vmax = Math.max(vmax, s.values[i] || 0);
        for (let i = from; i <= to; i++) {
          const v = s.values[i]; if (!v || !vmax) continue;
          const hgt = v / vmax * (sc.volBand - 4);
          ctx.fillStyle = s.colors[i];
          ctx.fillRect(Math.round(this.xOf(i) - bw / 2), sc.bot - hgt, Math.max(1, Math.round(bw)), hgt);
        }
      } else if (s.type === 'candle') {
        for (let i = from; i <= to; i++) {
          const b = this.bars[i];
          const up = s.dir ? s.dir[i] >= 0 : b[4] >= b[1];
          const col = up ? THEME.up : THEME.down;
          const x = Math.round(this.xOf(i)) + 0.5;
          ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, Math.round(sc.y(b[2]))); ctx.lineTo(x, Math.round(sc.y(b[3]))); ctx.stroke();
          const yo = sc.y(b[1]), yc = sc.y(b[4]);
          const top = Math.round(Math.min(yo, yc)), hgt = Math.max(1, Math.round(Math.abs(yc - yo)));
          const left = Math.round(x - bw / 2);
          ctx.fillRect(left, top, Math.max(1, Math.round(bw)), hgt);
        }
      } else if (s.type === 'hist') {
        const y0 = sc.y(0);
        for (let i = from; i <= to; i++) {
          const v = s.values[i]; if (v === null || v === undefined) continue;
          ctx.fillStyle = s.colors ? s.colors[i] : (v >= 0 ? THEME.up : THEME.down);
          const y1 = sc.y(v);
          ctx.fillRect(Math.round(this.xOf(i) - bw / 2), Math.min(y0, y1), Math.max(1, Math.round(bw)), Math.max(1, Math.abs(y1 - y0)));
        }
      } else if (s.type === 'line' || s.type === 'area') {
        ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.25; ctx.lineJoin = 'round';
        if (s.dash) ctx.setLineDash(s.dash);
        ctx.beginPath();
        let started = false, firstX = 0, lastX = 0;
        for (let i = Math.max(0, from - 1); i <= Math.min(this.bars.length - 1, to + 1); i++) {
          const v = s.values[i];
          if (v === null || v === undefined) { started = false; continue; }
          const x = this.xOf(i), yy = sc.y(v);
          if (!started) { ctx.moveTo(x, yy); started = true; firstX = x; } else ctx.lineTo(x, yy);
          lastX = x;
        }
        ctx.stroke(); ctx.setLineDash([]);
        if (s.type === 'area' && started) {
          ctx.lineTo(lastX, sc.priceBot); ctx.lineTo(firstX, sc.priceBot); ctx.closePath();
          const g = ctx.createLinearGradient(0, sc.top, 0, sc.priceBot);
          g.addColorStop(0, s.fill || 'rgba(255,176,32,0.18)'); g.addColorStop(1, 'rgba(255,176,32,0)');
          ctx.fillStyle = g; ctx.fill();
        }
        // 單點資料畫成圓點，否則看不到
        const pts = []; for (let i = from; i <= to; i++) if (s.values[i] !== null && s.values[i] !== undefined) pts.push(i);
        if (pts.length === 1) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(this.xOf(pts[0]), sc.y(s.values[pts[0]]), 2.5, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    ctx.restore();

    // 最新價標籤
    if (p.lastTag) {
      const { value, color } = p.lastTag();
      if (value !== null && value !== undefined) {
        const yy = Math.max(sc.top, Math.min(sc.priceBot, sc.y(value)));
        ctx.strokeStyle = color; ctx.globalAlpha = 0.5; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(0, Math.round(yy) + 0.5); ctx.lineTo(R, Math.round(yy) + 0.5); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        this._tag(R + 1, yy, p.fmt ? p.fmt(value) : String(value), color, '#fff');
      }
    }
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
    for (let i = from; i <= to; i++) {
      const t = this.times[i]; const m = t.slice(0, 7);
      const x = this.xOf(i);
      const monthChange = m !== lastMonth;
      lastMonth = m;
      const sparse = (to - from) < 25;
      if (!(monthChange || sparse) || x - lastX < minGap || x < 20 || x > this.plotRight - 10) continue;
      const label = monthChange && !sparse
        ? (t.slice(5, 7) === '01' ? `${t.slice(0, 4)}` : `${Number(t.slice(5, 7))}月`)
        : `${Number(t.slice(5, 7))}/${Number(t.slice(8, 10))}`;
      ctx.fillText(label, x, y + TIME_H / 2);
      ctx.strokeStyle = THEME.grid; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, y); ctx.stroke();
      lastX = x;
    }
  }

  _drawCrosshair() {
    if (!this.hover || !this.bars.length) return;
    const { ctx } = this;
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
      const v = sc.lo + (sc.priceBot - y) / (sc.priceBot - sc.top) * (sc.hi - sc.lo);
      if (y <= sc.priceBot) this._tag(this.plotRight + 1, y, fmtNum(v, niceStep(sc.hi - sc.lo, 6) / 10), THEME.tagBg, THEME.tagText);
    }
    // 日期標籤
    const t = this.times[i];
    ctx.font = FONT; const tw = ctx.measureText(t).width + 16;
    const ty = this.h - TIME_H + 3;
    ctx.fillStyle = THEME.tagBg;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - tw / 2, ty, tw, 18, 3) : ctx.rect(cx - tw / 2, ty, tw, 18); ctx.fill();
    ctx.fillStyle = THEME.tagText; ctx.textAlign = 'center'; ctx.fillText(t, cx, ty + 9);
  }

  hoverIndex() {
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
    }
    if (this.onHover) this.onHover(i);
  }

  // ---------- 互動 ----------
  _bind() {
    const c = this.canvas;
    let drag = null, pinch = null;
    this._h = {
      move: e => {
        const r = c.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        if (drag) { this.end = drag.end + (drag.x - x) / this.spacing; }
        this.hover = { x, y };
        this.draw();
      },
      leave: () => { this.hover = null; drag = null; this.draw(); },
      down: e => { if (e.button !== 0) return; const r = c.getBoundingClientRect(); drag = { x: e.clientX - r.left, end: this.end }; c.classList.add('grabbing'); },
      up: () => { drag = null; c.classList.remove('grabbing'); },
      wheel: e => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        const x = Math.min(e.clientX - r.left, this.plotRight);
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { this.end += e.deltaX / this.spacing; this.draw(); return; }
        this._zoom(x, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      },
      dbl: () => this.resetView(),
      key: e => {
        if (!this.hover) return;
        if (e.key === 'ArrowLeft') { this.end -= 1; this.draw(); }
        if (e.key === 'ArrowRight') { this.end += 1; this.draw(); }
        if (e.key === 'ArrowUp') this._zoom(this.plotRight, 1.15);
        if (e.key === 'ArrowDown') this._zoom(this.plotRight, 1 / 1.15);
      },
      tstart: e => {
        const r = c.getBoundingClientRect();
        if (e.touches.length === 1) drag = { x: e.touches[0].clientX - r.left, end: this.end };
        if (e.touches.length === 2) { pinch = { d: Math.abs(e.touches[0].clientX - e.touches[1].clientX), s: this.spacing }; drag = null; }
      },
      tmove: e => {
        const r = c.getBoundingClientRect();
        if (pinch && e.touches.length === 2) {
          e.preventDefault();
          const d = Math.abs(e.touches[0].clientX - e.touches[1].clientX);
          const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
          this._zoomTo(Math.min(mid, this.plotRight), pinch.s * d / (pinch.d || 1));
        } else if (drag && e.touches.length === 1) {
          e.preventDefault();
          const x = e.touches[0].clientX - r.left;
          this.end = drag.end + (drag.x - x) / this.spacing;
          this.hover = { x, y: e.touches[0].clientY - r.top };
          this.draw();
        }
      },
      tend: () => { drag = null; pinch = null; },
    };
    c.addEventListener('mousemove', this._h.move);
    c.addEventListener('mouseleave', this._h.leave);
    c.addEventListener('mousedown', this._h.down);
    window.addEventListener('mouseup', this._h.up);
    c.addEventListener('wheel', this._h.wheel, { passive: false });
    c.addEventListener('dblclick', this._h.dbl);
    window.addEventListener('keydown', this._h.key);
    c.addEventListener('touchstart', this._h.tstart, { passive: true });
    c.addEventListener('touchmove', this._h.tmove, { passive: false });
    c.addEventListener('touchend', this._h.tend);
  }

  _unbind() {
    window.removeEventListener('mouseup', this._h.up);
    window.removeEventListener('keydown', this._h.key);
  }

  _zoom(x, factor) { this._zoomTo(x, this.spacing * factor); }
  _zoomTo(x, spacing) {
    const idx = this.end - (this.plotRight - x) / this.spacing;
    this.spacing = Math.max(2, Math.min(40, spacing));
    this.end = idx + (this.plotRight - x) / this.spacing;
    this.draw();
  }
}
