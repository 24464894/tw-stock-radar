// 回測結果用的折線圖 (SVG)。滑鼠移上去會顯示當天的數字；線太多點也不會慢，因為一天只有一個點。
import { esc } from '../screener.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

function ticks(lo, hi, count) {
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

/**
 * series: [{ name, color, values: (number|null)[] , area }]，markers: [{ i, v, kind: 'buy'|'sell', text }]
 * zero = 要畫的基準線數值
 */
export function lineChart(root, { dates, series, height = 240, axis, tip = axis, zero = null, markers = [], label }) {
  root.classList.add('lc');
  root.innerHTML = '';
  if (series.length > 1) {
    root.insertAdjacentHTML('beforeend', `<div class="lc-legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`);
  }
  const box = document.createElement('div'); box.className = 'lc-box'; box.style.height = `${height}px`;
  const tipEl = document.createElement('div'); tipEl.className = 'lc-tip'; tipEl.hidden = true;
  root.append(box); box.append(tipEl);
  const n = dates.length, L = 6, R = 62, T = 10, B = 24;
  const years = n > 1 && Date.parse(dates[n - 1]) - Date.parse(dates[0]) > 400 * 864e5;   // 超過一年就標年份
  let svg = null, X, Y, cross, dots;

  function draw() {
    const W = box.clientWidth; if (!W) return;
    svg?.remove();
    svg = el('svg', { width: W, height, role: 'img', 'aria-label': label || series.map(s => s.name).join('、') });
    box.prepend(svg);
    const all = series.flatMap(s => s.values.filter(v => v !== null)); if (zero !== null) all.push(zero);
    let lo = Math.min(...all), hi = Math.max(...all);
    if (lo === hi) { lo -= Math.abs(lo) * 0.01 || 1; hi += Math.abs(hi) * 0.01 || 1; }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += zero === hi ? 0 : pad;
    X = i => L + (n === 1 ? 0.5 : i / (n - 1)) * (W - L - R);
    Y = v => T + (hi - v) / (hi - lo) * (height - T - B);
    for (const v of ticks(lo, hi, Math.max(2, Math.floor(height / 55)))) {
      svg.append(el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: v === zero ? 'lc-zero' : 'lc-grid' }));
      svg.append(el('text', { x: W - R + 8, y: Y(v) + 4, class: 'lc-tick' }, axis(v)));
    }
    if (zero !== null) svg.append(el('line', { x1: L, x2: W - R, y1: Y(zero), y2: Y(zero), class: 'lc-zero' }));
    const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - R) / 90))));
    for (let i = 0; i < n; i += step) {
      if (n - 1 - i < step * 0.6 && i !== n - 1 && i > 0) continue;
      svg.append(el('text', { x: X(i), y: height - 6, class: 'lc-tick', 'text-anchor': i === 0 ? 'start' : 'middle' }, years ? dates[i].slice(0, 7).replace('-', '/') : dates[i].slice(5).replace('-', '/')));
    }
    for (const s of [...series].reverse()) {   // 第一條畫在最上面
      let d = '', pen = false;
      s.values.forEach((v, i) => { if (v === null) return;   // 缺資料的日子直接連過去
        d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
      if (s.area && d && s.values[0] !== null) svg.append(el('path', { d: `${d}L${X(n - 1)} ${Y(zero ?? lo)}L${X(0)} ${Y(zero ?? lo)}Z`, fill: s.color, 'fill-opacity': 0.12 }));
      svg.append(el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    }
    for (const m of markers) {
      const x = X(m.i), y = Y(m.v), up = m.kind === 'buy';
      const g = el('path', { d: up ? `M${x} ${y + 6}l6 11h-12z` : `M${x} ${y - 6}l6 -11h-12z`, class: `lc-mark ${m.kind}` });
      g.append(el('title', {}, m.text));
      svg.append(g);
    }
    cross = el('line', { y1: T, y2: height - B, class: 'lc-cross', visibility: 'hidden' });
    dots = series.map(s => el('circle', { r: 4, fill: s.color, class: 'lc-dot', visibility: 'hidden' }));
    svg.append(cross, ...dots);
  }

  function hover(e) {
    const r = box.getBoundingClientRect(), W = box.clientWidth;
    const i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - L) / (W - L - R) * (n - 1))));
    if (!cross) return;
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      const v = s.values[i];
      dots[k].setAttribute('visibility', v === null ? 'hidden' : 'visible');
      if (v !== null) { dots[k].setAttribute('cx', X(i)); dots[k].setAttribute('cy', Y(v)); }
    });
    const here = markers.filter(m => m.i === i);
    tipEl.innerHTML = `<b>${esc(dates[i])}</b>${series.map(s => `<div><i style="background:${s.color}"></i>${esc(s.name)}<em>${s.values[i] === null ? '—' : esc(tip(s.values[i]))}</em></div>`).join('')}${here.map(m => `<div>${esc(m.text)}</div>`).join('')}`;
    tipEl.hidden = false;
    const w = tipEl.offsetWidth, x = X(i);
    tipEl.style.left = `${x + 14 + w > W ? x - w - 14 : x + 14}px`;
  }
  function leave() { tipEl.hidden = true; cross?.setAttribute('visibility', 'hidden'); dots?.forEach(d => d.setAttribute('visibility', 'hidden')); }
  box.addEventListener('pointermove', hover);
  box.addEventListener('pointerdown', hover);
  box.addEventListener('pointerleave', leave);
  const ro = new ResizeObserver(draw); ro.observe(box);
  draw();
}
