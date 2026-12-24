// 財報頁用的小圖 (SVG)：一張圖只有一個座標軸；滑過或用鍵盤移動會顯示那一期的數字。
import { esc } from './screener.js';

const nice = (lo, hi, n = 4) => {
  const raw = (hi - lo) / n || 1, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(m => m * mag >= raw) * mag;
  const out = []; for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
};
export const ticks = nice;
const has = v => v !== null && v !== undefined && Number.isFinite(v);
const short = v => (Math.abs(v) >= 1e4 ? `${+(v / 1e4).toFixed(1)}萬` : `${+v.toFixed(2)}`);

/**
 * labels: 每一期的名稱；series: [{ name, values, color }]；type: 'bar' | 'line'；fmt: 數字格式；
 * highlight: 第幾期用亮色（bar 才有用）
 */
export function miniChart(box, { title, sub = '', labels, series, type = 'bar', fmt = short, height = 190, tipExtra }) {
  box.classList.add('mini-chart');
  box.innerHTML = `<div class="mc-head"><b>${esc(title)}</b><small>${sub}</small><span class="mc-legend">${series.length > 1 ? series.map(s => `<i style="background:${s.color}"></i>${esc(s.name)}`).join('') : ''}</span></div>
    <div class="mc-plot" tabindex="0" role="img" aria-label="${esc(title)}，${esc(labels[0] || '')} 到 ${esc(labels.at(-1) || '')}"><svg></svg><div class="heat-tip" hidden></div></div>`;
  const plot = box.querySelector('.mc-plot'), svg = plot.querySelector('svg'), tip = plot.querySelector('.heat-tip');
  plot.style.height = `${height}px`;
  let hover = null, geo = null;
  const draw = () => {
    const W = plot.clientWidth, H = height, L = 4, R = 46, T = 10, B = 22; if (!W) return;
    const all = series.flatMap(s => s.values).filter(has); if (!all.length) { svg.innerHTML = ''; return; }
    let lo = Math.min(...all), hi = Math.max(...all);
    if (type === 'bar') { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } else { const p = (hi - lo) * 0.1 || 1; lo -= p; hi += p; }
    if (lo === hi) hi = lo + 1;
    const x0 = L, w = (W - L - R) / labels.length, y = v => T + (hi - v) / (hi - lo) * (H - T - B), cx = i => x0 + w * (i + 0.5);
    geo = { w, cx, W };
    const every = Math.max(1, Math.ceil(54 / w)), n = labels.length;
    let g = nice(lo, hi).map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 && type === 'bar' ? 'zero' : 'grid'}"/><text x="${W - R + 6}" y="${y(v) + 4}">${fmt(v)}</text>`).join('');
    g += labels.map((t, i) => ((n - 1 - i) % every === 0 ? `<text x="${cx(i)}" y="${H - 6}" text-anchor="middle">${esc(t)}</text>` : '')).join('');
    if (hover !== null) g += `<rect x="${x0 + w * hover}" y="${T}" width="${w}" height="${H - T - B}" class="hot"/>`;
    for (const s of series) {
      if (type === 'bar') {
        const bw = Math.max(1, Math.min(30, w - 2)), r = Math.min(3, bw / 3);
        g += s.values.map((v, i) => {
          if (!has(v)) return '';
          const a = y(0), b = y(v), h = Math.max(1, Math.abs(a - b)), x = cx(i) - bw / 2, k = Math.min(r, h);
          return v >= 0 ? `<path d="M${x} ${a}v${-(h - k)}q0 ${-k} ${k} ${-k}h${bw - 2 * k}q${k} 0 ${k} ${k}v${h - k}z" fill="${s.color}"/>` : `<path d="M${x} ${a}v${h - k}q0 ${k} ${k} ${k}h${bw - 2 * k}q${k} 0 ${k} ${-k}v${-(h - k)}z" fill="${s.color}"/>`;
        }).join('');
      } else {
        let d = '', on = false;
        s.values.forEach((v, i) => { if (!has(v)) { on = false; return; } d += `${on ? 'L' : 'M'}${cx(i).toFixed(1)} ${y(v).toFixed(1)}`; on = true; });
        g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
        const e = hover ?? s.values.findLastIndex(has);
        if (has(s.values[e])) g += `<circle cx="${cx(e)}" cy="${y(s.values[e])}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`;
      }
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.innerHTML = g;
  };
  const show = i => {
    hover = i === null ? null : Math.max(0, Math.min(labels.length - 1, i));
    draw();
    if (hover === null) { tip.hidden = true; return; }
    tip.innerHTML = `<b>${esc(labels[hover])}</b><dl>${series.map(s => `<dt>${esc(s.name)}</dt><dd>${has(s.values[hover]) ? fmt(s.values[hover]) : '—'}</dd>`).join('')}${tipExtra ? tipExtra(hover) : ''}</dl>`;
    tip.hidden = false;
    const x = geo.cx(hover);
    tip.style.top = '6px'; tip.style.left = `${x + 12 + tip.offsetWidth > geo.W ? Math.max(0, x - 12 - tip.offsetWidth) : x + 12}px`;
  };
  plot.addEventListener('pointermove', e => { const i = Math.floor((e.clientX - plot.getBoundingClientRect().left - 4) / geo.w); if (i !== hover) show(i); });
  plot.addEventListener('pointerleave', () => show(null));
  plot.addEventListener('blur', () => show(null));
  plot.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show((hover ?? labels.length) + (e.key === 'ArrowLeft' ? -1 : hover === null ? -1 : 1)); } });
  new ResizeObserver(draw).observe(plot);
}
