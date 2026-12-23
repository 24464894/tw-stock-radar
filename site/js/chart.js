// 線圖區：主圖 (K 線 + 均線 + 成交量) 加上可開關的指標分窗，十字線跨窗同步。
import { sma, kd, macd, rsi } from './indicators.js';
import { esc } from './screener.js';

const UP = '#ef5350', DOWN = '#26a69a';   // 台灣習慣：紅漲綠跌
const C = { ma5: '#f0b90b', ma20: '#c77dff', ma60: '#4ea8ff', k: '#f0b90b', d: '#4ea8ff', dif: '#f0b90b', dea: '#4ea8ff', rsi6: '#f0b90b', rsi14: '#c77dff', margin: '#ef9a50', short: '#4ea8ff' };

export const INDICATORS = [
  { key: 'ma', label: 'MA', title: '均線 MA5 / MA20 / MA60' },
  { key: 'vol', label: '量', title: '成交量' },
  { key: 'kd', label: 'KD', title: 'KD (9)' },
  { key: 'macd', label: 'MACD', title: 'MACD (12, 26, 9)' },
  { key: 'rsi', label: 'RSI', title: 'RSI (6, 14)' },
  { key: 'insti', label: '法人', title: '三大法人買賣超 (張)' },
  { key: 'margin', label: '融資券', title: '融資融券餘額 (張)' },
];
const STORE = 'tw-stock-radar.indicators';
export function getEnabled() {
  return new Set(JSON.parse(localStorage.getItem(STORE) || 'null') || ['ma', 'vol', 'kd', 'macd']);
}
export function setEnabled(set) { localStorage.setItem(STORE, JSON.stringify([...set])); }

const fmt = (v, nd = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toFixed(nd));
const lots = v => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString());
const cls = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const sign = v => (v > 0 ? '+' : '');
const toLine = (times, vals) => vals.map((v, i) => (v === null || v === undefined ? null : { time: times[i], value: v })).filter(Boolean);

function chartOptions(showTime, logo) {
  return {
    autoSize: true,
    layout: { background: { color: '#0b0e14' }, textColor: '#7c8698', fontSize: 11, attributionLogo: logo },
    grid: { vertLines: { color: '#151b26' }, horzLines: { color: '#151b26' } },
    rightPriceScale: { borderColor: '#232a37', minimumWidth: 72 },
    timeScale: { borderColor: '#232a37', visible: showTime, rightOffset: 6, barSpacing: 8, minBarSpacing: 2 },
    crosshair: { mode: 0, vertLine: { color: '#566074', labelBackgroundColor: '#2c3443' }, horzLine: { color: '#566074', labelBackgroundColor: '#2c3443' } },
    localization: { locale: 'zh-TW', dateFormat: 'yyyy-MM-dd' },
    handleScale: { axisPressedMouseMove: { time: true, price: true } },
  };
}

let panes = [];
function destroy() { panes.forEach(p => p.chart.remove()); panes = []; }

export function renderChart(area, doc, enabled) {
  destroy();
  area.innerHTML = '';
  const bars = doc.bars;
  const n = bars.length;
  const times = bars.map(b => b[0]);
  const opens = bars.map(b => b[1]), highs = bars.map(b => b[2]), lows = bars.map(b => b[3]), closes = bars.map(b => b[4]), vols = bars.map(b => b[5]);
  const chgAt = i => {
    const b = bars[i];
    if (b.length > 6 && b[6] !== null) return b[6];
    return i > 0 ? b[4] - bars[i - 1][4] : null;
  };

  const subs = ['kd', 'macd', 'rsi', 'insti', 'margin'].filter(k => enabled.has(k));
  const LC = window.LightweightCharts;
  if (!LC) { area.innerHTML = '<div class="chart-note">圖表元件載入失敗。</div>'; return; }

  const makePane = (kind, isLast) => {
    const el = document.createElement('div');
    el.className = `pane ${kind === 'main' ? 'main' : 'sub'}`;
    el.innerHTML = '<div class="pane-chart"></div><div class="legend"></div>';
    area.appendChild(el);
    const chart = LC.createChart(el.querySelector('.pane-chart'), chartOptions(isLast, kind === 'main'));
    // 每個分窗都放一條只有日期、沒有數值的隱形序列，讓所有分窗的時間軸對齊 (指標前幾天沒有值也一樣)
    chart.addLineSeries({ visible: false, priceScaleId: 'anchor', priceLineVisible: false, lastValueVisible: false }).setData(times.map(t => ({ time: t })));
    const pane = { kind, el, chart, legend: el.querySelector('.legend'), primary: null, valueAt: new Map(), legendAt: () => '' };
    panes.push(pane);
    return pane;
  };

  // ---------- 主圖 ----------
  const main = makePane('main', subs.length === 0);
  const candles = main.chart.addCandlestickSeries({ upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN });
  candles.setData(bars.map(b => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] })));
  main.primary = candles;
  bars.forEach(b => main.valueAt.set(b[0], b[4]));
  const mas = { 5: sma(closes, 5), 20: sma(closes, 20), 60: sma(closes, 60) };
  if (enabled.has('ma')) {
    for (const p of [5, 20, 60]) {
      main.chart.addLineSeries({ color: C[`ma${p}`], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
        .setData(toLine(times, mas[p]));
    }
  }
  if (enabled.has('vol')) {
    const vol = main.chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
    main.chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(bars.map((b, i) => ({ time: b[0], value: b[5], color: ((chgAt(i) ?? (b[4] - b[1])) < 0 ? 'rgba(38,166,154,.5)' : 'rgba(239,83,80,.5)') })));
  }
  const market = doc.market === 'TWSE' ? '上市' : doc.market === 'TPEx' ? '上櫃' : '';
  main.legendAt = i => {
    const b = bars[i];
    const ch = chgAt(i), pct = ch !== null && b[4] - ch > 0 ? (ch / (b[4] - ch)) * 100 : null;
    const c = cls(ch ?? 0);
    return `<div class="title">${esc(doc.name)} <span class="sub">${esc(doc.code)} · 1D · ${market}</span></div>
      <div class="ohlc"><span><b>開</b><i class="${c}">${b[1]}</i></span><span><b>高</b><i class="${c}">${b[2]}</i></span><span><b>低</b><i class="${c}">${b[3]}</i></span><span><b>收</b><i class="${c}">${b[4]}</i></span>
      <span class="${c}">${ch === null ? '' : `${sign(ch)}${fmt(ch)} (${sign(ch)}${fmt(pct)}%)`}</span>
      ${enabled.has('vol') ? `<span><b>量</b>${b[5].toLocaleString()} 張</span>` : ''}<span class="muted">${esc(b[0])}</span></div>
      ${enabled.has('ma') ? `<div class="row"><span style="color:${C.ma5}">MA5 ${fmt(mas[5][i])}</span><span style="color:${C.ma20}">MA20 ${fmt(mas[20][i])}</span><span style="color:${C.ma60}">MA60 ${fmt(mas[60][i])}</span></div>` : ''}`;
  };

  // ---------- 指標分窗 ----------
  subs.forEach((key, idx) => {
    const p = makePane(key, idx === subs.length - 1);
    const line = (color, vals, extra = {}) => {
      const s = p.chart.addLineSeries({ color, lineWidth: 1, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, ...extra });
      s.setData(toLine(times, vals));
      return s;
    };
    if (key === 'kd') {
      const [k, d] = kd(highs, lows, closes);
      p.primary = line(C.k, k); line(C.d, d);
      times.forEach((t, i) => p.valueAt.set(t, k[i]));
      p.legendAt = i => `<span class="pane-label">KD 9</span><span style="color:${C.k}">K ${fmt(k[i])}</span> <span style="color:${C.d}">D ${fmt(d[i])}</span>`;
    } else if (key === 'macd') {
      const [dif, dea, osc] = macd(closes);
      const h = p.chart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
      h.setData(times.map((t, i) => ({ time: t, value: osc[i], color: osc[i] >= 0 ? 'rgba(239,83,80,.7)' : 'rgba(38,166,154,.7)' })));
      p.primary = line(C.dif, dif); line(C.dea, dea);
      times.forEach((t, i) => p.valueAt.set(t, dif[i]));
      p.legendAt = i => `<span class="pane-label">MACD 12 26 9</span><span style="color:${C.dif}">DIF ${fmt(dif[i], 3)}</span> <span style="color:${C.dea}">DEA ${fmt(dea[i], 3)}</span> <span class="${cls(osc[i])}">OSC ${fmt(osc[i], 3)}</span>`;
    } else if (key === 'rsi') {
      const r6 = rsi(closes, 6), r14 = rsi(closes, 14);
      p.primary = line(C.rsi6, r6); line(C.rsi14, r14);
      times.forEach((t, i) => p.valueAt.set(t, r6[i]));
      p.legendAt = i => `<span class="pane-label">RSI</span><span style="color:${C.rsi6}">RSI6 ${fmt(r6[i])}</span> <span style="color:${C.rsi14}">RSI14 ${fmt(r14[i])}</span>`;
    } else if (key === 'insti') {
      const rows = (doc.insti || []).filter(r => r[4] !== null);
      const byDay = new Map(rows.map(r => [r[0], r]));
      const h = p.chart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'volume' } });
      h.setData(rows.map(r => ({ time: r[0], value: r[4], color: r[4] >= 0 ? UP : DOWN })));
      p.primary = h;
      rows.forEach(r => p.valueAt.set(r[0], r[4]));
      p.legendAt = i => {
        const r = byDay.get(times[i]);
        if (!rows.length) return `<span class="pane-label">三大法人</span><span class="muted">${doc.market === 'TWSE' ? '上市股票目前沒有合法免費的個股資料來源' : '還沒有資料'}</span>`;
        if (!r) return '<span class="pane-label">三大法人 (張)</span><span class="muted">—</span>';
        return `<span class="pane-label">三大法人 (張)</span><span class="${cls(r[1])}">外資 ${lots(r[1])}</span> <span class="${cls(r[2])}">投信 ${lots(r[2])}</span> <span class="${cls(r[3])}">自營 ${lots(r[3])}</span> <span class="${cls(r[4])}">合計 ${lots(r[4])}</span>`;
      };
    } else if (key === 'margin') {
      const rows = (doc.margin || []).filter(r => r[1] !== null);
      const byDay = new Map(rows.map(r => [r[0], r]));
      const m = p.chart.addLineSeries({ color: C.margin, lineWidth: 2, priceLineVisible: false });
      m.setData(rows.map(r => ({ time: r[0], value: r[1] })));
      const s = p.chart.addLineSeries({ color: C.short, lineWidth: 1, priceLineVisible: false, priceScaleId: 'left' });
      s.setData(rows.filter(r => r[3] !== null).map(r => ({ time: r[0], value: r[3] })));
      p.chart.applyOptions({ leftPriceScale: { visible: true, borderColor: '#232a37' } });
      p.primary = m;
      rows.forEach(r => p.valueAt.set(r[0], r[1]));
      p.legendAt = i => {
        const r = byDay.get(times[i]);
        if (!r) return '<span class="pane-label">融資融券 (張)</span><span class="muted">—</span>';
        const mc = r[2] !== null ? r[1] - r[2] : null, sc = r[3] !== null && r[4] !== null ? r[3] - r[4] : null;
        return `<span class="pane-label">融資融券 (張)</span><span style="color:${C.margin}">融資 ${lots(r[1])}</span> <span class="${cls(mc)}">${mc === null ? '' : sign(mc) + lots(mc)}</span>　<span style="color:${C.short}">融券 ${lots(r[3])}</span> <span class="${cls(sc)}">${sc === null ? '' : sign(sc) + lots(sc)}</span>`;
      };
    }
  });

  // 分窗高度：主圖吃剩下的空間
  const sizeSubs = () => {
    const h = area.clientHeight;
    const subH = Math.max(80, Math.min(160, Math.round(h * (subs.length > 2 ? 0.15 : 0.2))));
    panes.filter(p => p.kind !== 'main').forEach(p => { p.el.style.flexBasis = `${subH}px`; p.el.style.height = `${subH}px`; });
  };
  sizeSubs();
  window.onresize = sizeSubs;

  // 說明：歷史還很短
  if (n < 20) {
    const note = document.createElement('div');
    note.className = 'chart-note';
    note.innerHTML = `資料從 ${esc(times[0])} 開始累積，目前 ${n} 根 K 線。<br>官方開放資料每天只提供當天，K 線和指標會一天天長出來。`;
    main.el.appendChild(note);
  }

  // ---------- 十字線同步 + 圖例 ----------
  const showLegends = i => panes.forEach(p => { p.legend.innerHTML = p.legendAt(i); });
  showLegends(n - 1);
  let syncing = false;
  panes.forEach(src => {
    src.chart.subscribeCrosshairMove(param => {
      if (syncing) return;
      syncing = true;
      const i = param.logical === undefined ? -1 : Math.round(param.logical);
      const idx = i >= 0 && i < n ? i : n - 1;
      showLegends(idx);
      panes.forEach(dst => {
        if (dst === src) return;
        const v = param.time !== undefined ? dst.valueAt.get(param.time) : undefined;
        if (v === undefined || v === null || !dst.primary) dst.chart.clearCrosshairPosition();
        else dst.chart.setCrosshairPosition(v, param.time, dst.primary);
      });
      syncing = false;
    });
    src.chart.timeScale().subscribeVisibleLogicalRangeChange(range => {
      if (syncing || !range) return;
      syncing = true;
      panes.forEach(o => { if (o !== src) o.chart.timeScale().setVisibleLogicalRange(range); });
      syncing = false;
    });
  });
  const range = n > 150 ? { from: n - 150, to: n + 5 } : null;
  requestAnimationFrame(() => {
    const r = range || main.chart.timeScale().getVisibleLogicalRange();
    if (r) panes.forEach(p => p.chart.timeScale().setVisibleLogicalRange(r));
  });
}

export async function loadStock(base, code) {
  const res = await fetch(`${base}daily/${encodeURIComponent(code)}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${code}: ${res.status}`);
  return res.json();
}

// ---------- 右側個股資訊 ----------
export function renderDetails(el, doc, snap) {
  const b = doc.bars[doc.bars.length - 1];
  const ch = b.length > 6 && b[6] !== null ? b[6] : doc.bars.length > 1 ? b[4] - doc.bars[doc.bars.length - 2][4] : null;
  const pct = snap?.chg_pct ?? null;
  const s = snap || {};
  const kv = pairs => `<div class="kv">${pairs.map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>`;
  const insti = (doc.insti || []).slice(-5).reverse();
  const margin = (doc.margin || []).slice(-5).reverse();
  el.innerHTML = `
    <div class="quote">
      <div class="name">${esc(doc.name)}<span>${esc(doc.code)} · ${doc.market === 'TWSE' ? '上市' : '上櫃'}</span></div>
      <div><span class="last ${cls(ch)}">${b[4]}</span><span class="chg ${cls(ch)}">${ch === null ? '' : `${sign(ch)}${fmt(ch)} (${sign(ch)}${fmt(pct)}%)`}</span></div>
      <div class="asof">${esc(b[0])} 收盤 · 共 ${doc.bars.length} 個交易日</div>
    </div>
    <div class="kv-title">行情</div>
    ${kv([['開盤', b[1]], ['最高', b[2]], ['最低', b[3]], ['成交量', `${b[5].toLocaleString()} 張`], ['量比', fmt(s.vol_ratio)], ['20日乖離', s.bias20 === null || s.bias20 === undefined ? '—' : `${fmt(s.bias20)}%`]])}
    <div class="kv-title">技術指標</div>
    ${kv([['MA5', fmt(s.ma5)], ['MA20', fmt(s.ma20)], ['MA60', fmt(s.ma60)], ['K / D', `${fmt(s.k, 1)} / ${fmt(s.d, 1)}`], ['RSI14', fmt(s.rsi14, 1)], ['MACD', fmt(s.osc, 3)]])}
    <div class="kv-title">三大法人 (張)</div>
    ${insti.length ? `<table class="mini"><thead><tr><th>日期</th><th>外資</th><th>投信</th><th>自營</th><th>合計</th></tr></thead><tbody>${
      insti.map(r => `<tr><td>${esc(r[0].slice(5))}</td>${r.slice(1).map(v => `<td class="${cls(v)}">${lots(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : `<div class="side-note">${doc.market === 'TWSE' ? '上市股票的三大法人個股資料不在政府資料開放平臺上，目前沒有合法免費的來源。' : '還沒有資料。'}</div>`}
    <div class="kv-title">融資融券 (張)</div>
    ${margin.length ? `<table class="mini"><thead><tr><th>日期</th><th>融資</th><th>增減</th><th>融券</th><th>增減</th></tr></thead><tbody>${
      margin.map(r => {
        const mc = r[1] !== null && r[2] !== null ? r[1] - r[2] : null, sc = r[3] !== null && r[4] !== null ? r[3] - r[4] : null;
        return `<tr><td>${esc(r[0].slice(5))}</td><td>${lots(r[1])}</td><td class="${cls(mc)}">${lots(mc)}</td><td>${lots(r[3])}</td><td class="${cls(sc)}">${lots(sc)}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="side-note">還沒有資料。</div>'}`;
}
