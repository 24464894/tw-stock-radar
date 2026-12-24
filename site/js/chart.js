// 個股線圖：把資料整理成分窗交給自製的 KChart 引擎，並畫右側個股資訊。
import { sma, kd, macd, rsi, segmentStarts, bySegment } from './indicators.js';
import { esc } from './screener.js';
import { KChart } from './kchart.js';

const UP = '#ff4d5e', DOWN = '#19c39b';
const UP_A = 'rgba(255,77,94,.55)', DOWN_A = 'rgba(25,195,155,.55)';
export const C = { ma5: '#ffb020', ma20: '#b38cff', ma60: '#4fb3ff', k: '#ffb020', d: '#4fb3ff', dif: '#ffb020', dea: '#4fb3ff', rsi6: '#ffb020', rsi14: '#b38cff', margin: '#ffb020', short: '#4fb3ff' };

export const INDICATORS = [
  { key: 'ma', label: '均線', title: '均線 MA5 / MA20 / MA60' },
  { key: 'vol', label: '成交量', title: '成交量' },
  { key: 'kd', label: 'KD', title: 'KD (9)' },
  { key: 'macd', label: 'MACD', title: 'MACD (12, 26, 9)' },
  { key: 'rsi', label: 'RSI', title: 'RSI (6, 14)' },
  { key: 'insti', label: '法人', title: '三大法人買賣超 (張)' },
  { key: 'margin', label: '融資券', title: '融資融券餘額 (張)' },
];
const STORE = 'tw-stock-radar.indicators';
export function getEnabled() { return new Set(JSON.parse(localStorage.getItem(STORE) || 'null') || ['ma', 'vol', 'kd', 'macd']); }
export function setEnabled(set) { localStorage.setItem(STORE, JSON.stringify([...set])); }

const fmt = (v, nd = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toFixed(nd));
const lots = v => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString());
const cls = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const sign = v => (v > 0 ? '+' : '');
const item = (label, value, color) => `<span class="lg-item"><i style="background:${color}"></i>${label}<b style="color:${color}">${value}</b></span>`;

let chart = null;

export function renderChart(area, doc, enabled) {
  if (chart) { chart.destroy(); chart = null; }
  area.innerHTML = '';
  const bars = doc.bars, n = bars.length;
  const times = bars.map(b => b[0]);
  const highs = bars.map(b => b[2]), lows = bars.map(b => b[3]), closes = bars.map(b => b[4]), vols = bars.map(b => b[5]);
  // 官方漲跌；null = 除權息或恢復交易當天，跟前一天不能直接比；沒有這個欄位才用收盤價相減
  const chg = bars.map((b, i) => (b.length > 6 ? b[6] : i > 0 ? b[4] - bars[i - 1][4] : null));
  const seg = segmentStarts(bars);
  const pctAt = i => (chg[i] !== null && bars[i][4] - chg[i] > 0 ? (chg[i] / (bars[i][4] - chg[i])) * 100 : null);
  const ma = p => bySegment(seg, c => sma(c, p), closes);
  const mas = { 5: ma(5), 20: ma(20), 60: ma(60) };
  const market = doc.market === 'TWSE' ? '上市' : doc.market === 'TPEx' ? '上櫃' : '';

  // ---------- 主圖 ----------
  const mainSeries = [{ type: 'candle' }];
  if (enabled.has('ma')) for (const p of [5, 20, 60]) mainSeries.push({ type: 'line', values: mas[p], color: C[`ma${p}`], width: 1.2 });
  if (enabled.has('vol')) mainSeries.push({ type: 'vol', values: vols, colors: bars.map((b, i) => ((chg[i] ?? b[4] - b[1]) < 0 ? DOWN_A : UP_A)) });
  const panes = [{
    key: 'main', series: mainSeries,
    fmt: v => fmt(v, 2),
    lastTag: () => ({ value: closes[n - 1], color: (chg[n - 1] ?? 0) < 0 ? DOWN : UP }),
    legend: i => {
      const b = bars[i], c = cls(chg[i] ?? 0);
      return `<div class="lg-title">${esc(doc.name)}<span>${esc(doc.code)}</span><span class="pill">日線</span><span class="pill">${market}</span></div>
        <div class="lg-ohlc ${c}"><span><em>開</em>${b[1]}</span><span><em>高</em>${b[2]}</span><span><em>低</em>${b[3]}</span><span><em>收</em>${b[4]}</span>
        <span>${chg[i] === null ? '' : `${sign(chg[i])}${fmt(chg[i])} (${sign(chg[i])}${fmt(pctAt(i))}%)`}</span>
        ${enabled.has('vol') ? `<span><em>量</em>${b[5].toLocaleString()} 張</span>` : ''}<span class="date">${esc(b[0])}</span></div>
        ${enabled.has('ma') ? `<div class="lg-row">${item('MA5', fmt(mas[5][i]), C.ma5)}${item('MA20', fmt(mas[20][i]), C.ma20)}${item('MA60', fmt(mas[60][i]), C.ma60)}</div>` : ''}`;
    },
  }];

  // ---------- 指標分窗 ----------
  const subs = ['kd', 'macd', 'rsi', 'insti', 'margin'].filter(k => enabled.has(k));
  const subH = Math.max(78, Math.min(140, Math.round(area.clientHeight * (subs.length > 2 ? 0.15 : 0.19))));
  for (const key of subs) {
    if (key === 'kd') {
      const [k, d] = bySegment(seg, (h, l, c) => kd(h, l, c), highs, lows, closes);
      panes.push({ key, height: subH, fixed: [0, 100], levels: [20, 80], series: [{ type: 'line', values: k, color: C.k }, { type: 'line', values: d, color: C.d }],
        legend: i => `<span class="lg-name">KD 9</span>${item('K', fmt(k[i]), C.k)}${item('D', fmt(d[i]), C.d)}` });
    } else if (key === 'macd') {
      const [dif, dea, osc] = bySegment(seg, c => macd(c), closes);
      panes.push({ key, height: subH, levels: [0], series: [
        { type: 'hist', values: osc, colors: osc.map(v => (v >= 0 ? UP_A : DOWN_A)) },
        { type: 'line', values: dif, color: C.dif }, { type: 'line', values: dea, color: C.dea }],
        legend: i => `<span class="lg-name">MACD 12·26·9</span>${item('DIF', fmt(dif[i], 3), C.dif)}${item('DEA', fmt(dea[i], 3), C.dea)}<span class="lg-item ${cls(osc[i])}">OSC <b>${fmt(osc[i], 3)}</b></span>` });
    } else if (key === 'rsi') {
      const r6 = bySegment(seg, c => rsi(c, 6), closes), r14 = bySegment(seg, c => rsi(c, 14), closes);
      panes.push({ key, height: subH, fixed: [0, 100], levels: [30, 70], series: [{ type: 'line', values: r6, color: C.rsi6 }, { type: 'line', values: r14, color: C.rsi14 }],
        legend: i => `<span class="lg-name">RSI</span>${item('RSI6', fmt(r6[i]), C.rsi6)}${item('RSI14', fmt(r14[i]), C.rsi14)}` });
    } else if (key === 'insti') {
      const by = new Map((doc.insti || []).map(r => [r[0], r]));
      const total = times.map(t => by.get(t)?.[4] ?? null);
      const none = !(doc.insti || []).length;
      panes.push({ key, height: subH, levels: [0], series: [{ type: 'hist', values: total }],
        legend: i => {
          if (none) return `<span class="lg-name">三大法人</span><span class="lg-muted">${doc.market === 'TWSE' ? '上市股票目前沒有合法免費的個股資料來源' : '還沒有資料'}</span>`;
          const r = by.get(times[i]);
          if (!r) return '<span class="lg-name">三大法人 (張)</span><span class="lg-muted">—</span>';
          return `<span class="lg-name">三大法人 (張)</span><span class="lg-item ${cls(r[1])}">外資 <b>${lots(r[1])}</b></span><span class="lg-item ${cls(r[2])}">投信 <b>${lots(r[2])}</b></span><span class="lg-item ${cls(r[3])}">自營 <b>${lots(r[3])}</b></span><span class="lg-item ${cls(r[4])}">合計 <b>${lots(r[4])}</b></span>`;
        } });
    } else if (key === 'margin') {
      const by = new Map((doc.margin || []).map(r => [r[0], r]));
      const m = times.map(t => by.get(t)?.[1] ?? null);
      panes.push({ key, height: subH, series: [{ type: 'area', values: m, color: C.margin, width: 1.5 }],
        legend: i => {
          const r = by.get(times[i]);
          if (!r) return '<span class="lg-name">融資融券 (張)</span><span class="lg-muted">—</span>';
          const mc = r[2] !== null ? r[1] - r[2] : null, sc = r[3] !== null && r[4] !== null ? r[3] - r[4] : null;
          return `<span class="lg-name">融資融券 (張)</span>${item('融資', lots(r[1]), C.margin)}<span class="lg-item ${cls(mc)}">${mc === null ? '' : sign(mc) + lots(mc)}</span>${item('融券', lots(r[3]), C.short)}<span class="lg-item ${cls(sc)}">${sc === null ? '' : sign(sc) + lots(sc)}</span>`;
        } });
    }
  }

  chart = new KChart(area);
  chart.setData(bars, panes);

  if (n < 20) {
    const note = document.createElement('div');
    note.className = 'chart-note';
    note.innerHTML = `<b>資料累積中</b>從 ${esc(times[0])} 開始，目前 ${n} 根 K 線。官方開放資料每天只提供當天，K 線和指標會一天天長出來。`;
    area.appendChild(note);
  }
}

export async function loadStock(base, code) {
  const res = await fetch(`${base}daily/${encodeURIComponent(code)}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${code}: ${res.status}`);
  return res.json();
}

// ---------- 右側個股資訊 ----------
export function renderDetails(el, doc, snap) {
  const b = doc.bars[doc.bars.length - 1];
  const ch = b.length > 6 ? b[6] : doc.bars.length > 1 ? b[4] - doc.bars[doc.bars.length - 2][4] : null;
  const s = snap || {};
  const pct = s.chg_pct ?? null;
  const range = b[2] - b[3];
  const pos = range > 0 ? ((b[4] - b[3]) / range) * 100 : 50;
  const kv = pairs => `<div class="kv">${pairs.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const insti = (doc.insti || []).slice(-5).reverse();
  const margin = (doc.margin || []).slice(-5).reverse();
  const gauge = (label, v, lo, hi) => {
    const p = v === null || v === undefined ? null : Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
    return `<div class="gauge"><span>${label}</span><div class="track">${p === null ? '' : `<i style="left:${p}%"></i>`}</div><b>${fmt(v, 1)}</b></div>`;
  };
  el.innerHTML = `
    <div class="quote">
      <div class="q-name">${esc(doc.name)}<span>${esc(doc.code)} · ${doc.market === 'TWSE' ? '上市' : '上櫃'}</span></div>
      <div class="q-price ${cls(ch)}">${b[4]}<small>${ch === null ? '' : `${sign(ch)}${fmt(ch)}　${pct === null ? '' : `${sign(ch)}${fmt(pct)}%`}`}</small></div>
      <div class="q-asof">${esc(b[0])} 收盤 · 已累積 ${doc.bars.length} 個交易日</div>
      ${s.since ? `<div class="q-asof">${esc(s.since)} 價格基準改變（分割、減資或大額除權），指標從這天重新算</div>` : ''}
      <div class="range"><span>${b[3]}</span><div class="track"><i style="left:${pos}%"></i></div><span>${b[2]}</span></div>
      <div class="range-label"><span>日低</span><span>日高</span></div>
    </div>
    <div class="sec-title">行情</div>
    ${kv([['開盤', b[1]], ['成交量', `${b[5].toLocaleString()} 張`], ['量比', fmt(s.vol_ratio)], ['20日乖離', s.bias20 === null || s.bias20 === undefined ? '—' : `${fmt(s.bias20)}%`], ['MA20', fmt(s.ma20)], ['MA60', fmt(s.ma60)]])}
    <div class="sec-title">動能</div>
    ${gauge('K 值', s.k, 0, 100)}${gauge('RSI14', s.rsi14, 0, 100)}
    <div class="sec-title">三大法人 <em>張</em></div>
    ${insti.length ? `<table class="mini"><thead><tr><th>日期</th><th>外資</th><th>投信</th><th>自營</th><th>合計</th></tr></thead><tbody>${
      insti.map(r => `<tr><td>${esc(r[0].slice(5).replace('-', '/'))}</td>${r.slice(1).map(v => `<td class="${cls(v)}">${lots(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : `<div class="side-note">${doc.market === 'TWSE' ? '上市股票的三大法人個股資料不在政府資料開放平臺上，目前沒有合法免費的來源。' : '還沒有資料。'}</div>`}
    <div class="sec-title">融資融券 <em>張</em></div>
    ${margin.length ? `<table class="mini"><thead><tr><th>日期</th><th>融資</th><th>增減</th><th>融券</th><th>增減</th></tr></thead><tbody>${
      margin.map(r => {
        const mc = r[1] !== null && r[2] !== null ? r[1] - r[2] : null, sc = r[3] !== null && r[4] !== null ? r[3] - r[4] : null;
        return `<tr><td>${esc(r[0].slice(5).replace('-', '/'))}</td><td>${lots(r[1])}</td><td class="${cls(mc)}">${mc === null ? '—' : sign(mc) + lots(mc)}</td><td>${lots(r[3])}</td><td class="${cls(sc)}">${sc === null ? '—' : sign(sc) + lots(sc)}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="side-note">還沒有資料。</div>'}`;
}
