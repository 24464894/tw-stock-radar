// 把畫線工具的圖形畫到線圖上 (canvas)。圖形的資料和操作在 drawings.js，後來加的工具長什麼樣子在 drawGeo.js。
import { FIB, NEED, NEEDS_DAYS, lineY } from '../drawings.js';
import { GEO } from '../drawGeo.js';
import { paint, token } from './theme.js';

export function renderDrawings(d, chart) {
  const m = chart.mainPane(); if (!m?.sc) return;
  const { ctx } = chart;
  ctx.save(); ctx.beginPath(); ctx.rect(0, m.top, chart.plotRight, m.bottom - m.top); ctx.clip();
  if (!d.hidden) for (const s of d.shapes) if (!(chart.byPrice && NEEDS_DAYS.includes(s.t)) && !d.cutOff(s)) drawShape(d, chart, s, s.id === d.sel);
  if (d.draft) {
    const f = d.draft, need = NEED[f.t], pts = f.pts.length < need && f.cur ? [...f.pts, f.cur] : f.pts;
    if (need < 0 || pts.length >= 2 || need === 1) drawShape(d, chart, { ...f, pts, t: pts.length < need && (f.t === 'channel' || f.t === 'rr') ? 'trend' : f.t }, true);
  }
  ctx.restore();
}

function drawShape(self, chart, shape, active) {
  const s = self.shown(shape);      // 存的是原始股價，還原股價的線圖要先換算
  const { ctx } = chart, R = chart.plotRight, P = s.pts.map(p => self._xy(chart, p)), [a, b, c] = P;
  const stroke = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
  const label = (text, x, y, align = 'left', bg = null) => {
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    if (bg) { const w = ctx.measureText(text).width + 12, l = align === 'center' ? x - w / 2 : align === 'right' ? x - w + 6 : x - 6; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(l, y - 10, w, 20, 4) : ctx.rect(l, y - 10, w, 20); ctx.fill(); }
    ctx.fillStyle = token('--text'); ctx.fillText(text, x, y);
  };
  ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = 'round'; ctx.setLineDash([]);
  if (GEO[s.t]) drawGeo(ctx, s, GEO[s.t](chart, s, P, self), label);
  else if (['trend', 'ray', 'extend', 'arrow', 'channel'].includes(s.t)) {
    const [p0, p1] = self._ends(s.t, a, b, R);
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
    const up = s.pts[1].p >= s.pts[0].p, col = up ? token('--up') : token('--down');
    ctx.globalAlpha = .13; ctx.fillStyle = col; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.globalAlpha = 1;
    ctx.strokeStyle = col; const mx = (a[0] + b[0]) / 2; stroke(mx, a[1], mx, b[1]); stroke(a[0], b[1], b[0], b[1]);
    const diff = s.pts[1].p - s.pts[0].p, bars = self._idx(chart, s.pts[1]) - self._idx(chart, s.pts[0]);
    label(`${up ? '+' : ''}${diff.toFixed(2)} (${up ? '+' : ''}${(diff / s.pts[0].p * 100).toFixed(2)}%) · ${Math.abs(bars)} ${chart.unit || '根'}`, mx, b[1] + (up ? -16 : 16), 'center', paint('var(--surface-3)/.95'));
  } else if (s.t === 'rr' && c) {
    const w = self._rrW(P), [e, st, tg] = s.pts.map(p => p.p), risk = Math.abs(e - st), gain = Math.abs(tg - e);
    ctx.globalAlpha = .16; for (const q of [b, c]) { ctx.fillStyle = q[1] < a[1] ? token('--up') : token('--down'); ctx.fillRect(a[0], a[1], w, q[1] - a[1]); } ctx.globalAlpha = 1;
    ctx.strokeStyle = token('--text'); ctx.lineWidth = 1; stroke(a[0], a[1], a[0] + w, a[1]);
    label(`目標 ${tg.toFixed(2)} (${((tg / e - 1) * 100).toFixed(1)}%)`, a[0] + 8, c[1] + (c[1] < a[1] ? 12 : -12));
    label(`停損 ${st.toFixed(2)} (${((st / e - 1) * 100).toFixed(1)}%)`, a[0] + 8, b[1] + (b[1] < a[1] ? 12 : -12));
    label(`報酬 : 風險 = ${risk ? (gain / risk).toFixed(2) : '—'} : 1`, a[0] + 8, a[1] - 12, 'left', paint('var(--surface-3)/.9'));
  } else if (s.t === 'avwap') {
    const v = self.avwap(chart, s);
    ctx.beginPath(); let on = false, last = null;
    v.forEach((q, i) => { if (q === null) return; const x = chart.xOf(i), y = chart.yOf(q); if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y); on = true; last = [x, y, q]; });
    ctx.stroke();
    ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(a[0], v.find(q => q !== null) ? chart.yOf(v.find(q => q !== null)) : a[1], 4, 0, 7); ctx.fill();
    if (last) label(`均價 ${last[2].toFixed(2)}`, Math.min(last[0] + 8, R - 78), last[1] - 10);
  } else if (s.t === 'brush') { ctx.lineJoin = 'round'; ctx.beginPath(); P.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.stroke(); } else if (s.t === 'text') {
    ctx.font = `600 13px ${token('--chart-font-cjk')}`; ctx.textAlign = 'left'; ctx.fillStyle = s.c; ctx.fillText(s.s || '文字', a[0], a[1]);
    ctx.font = `11px ${token('--chart-font')}`;
  }
  if (active) for (const q of self.handles(chart, s, P)) { ctx.fillStyle = token('--bg'); ctx.strokeStyle = s.lock ? token('--chart-text') : token('--text'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(q[0], q[1], 4.5, 0, 7); ctx.fill(); ctx.stroke(); }
}

/** 照 drawGeo.js 給的線、塗色和字畫 */
function drawGeo(ctx, s, { paths, texts = [] }, label) {
  ctx.lineJoin = 'round';
  for (const p of paths) {
    ctx.beginPath(); p.pts.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); if (p.close) ctx.closePath();
    if (p.fill) { ctx.globalAlpha = p.fill; ctx.fillStyle = s.c; ctx.fill(); }
    if (!p.bare) { ctx.globalAlpha = p.a ?? 1; ctx.strokeStyle = s.c; ctx.lineWidth = p.w ?? s.w; ctx.setLineDash(p.dash || []); ctx.stroke(); ctx.setLineDash([]); }
    ctx.globalAlpha = 1;
  }
  for (const t of texts) {
    if (t.bold) ctx.font = `600 13px ${token('--chart-font-cjk')}`;
    if (t.own) { ctx.fillStyle = s.c; ctx.textAlign = t.align || 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t.t, t.x, t.y); } else label(t.t, t.x, t.y, t.align || 'left', t.bg ? paint('var(--surface-3)/.95') : null);
    ctx.font = `11px ${token('--chart-font')}`;
  }
}
