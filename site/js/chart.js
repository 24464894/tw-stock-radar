import { sma, kd, macd, rsi } from './indicators.js';
import { esc } from './screener.js';

const UP = '#ef5350', DOWN = '#26a69a';   // 台灣習慣：紅漲綠跌
const COLORS = { ma5: '#f0b90b', ma20: '#ab47bc', ma60: '#42a5f5', k: '#f0b90b', d: '#42a5f5', dif: '#f0b90b', dea: '#42a5f5', rsi6: '#f0b90b', rsi14: '#42a5f5' };

let charts = [];

function baseOptions(el, height) {
  return {
    width: el.clientWidth, height,
    layout: { background: { color: 'transparent' }, textColor: '#8a96a6' },
    grid: { vertLines: { color: '#1f2833' }, horzLines: { color: '#1f2833' } },
    rightPriceScale: { borderColor: '#2a3441' },
    timeScale: { borderColor: '#2a3441' },
    crosshair: { mode: 0 },
    localization: { locale: 'zh-TW' },
  };
}

const line = (times, vals) => vals.map((v, i) => (v === null ? null : { time: times[i], value: v })).filter(Boolean);

function syncTimeScales(list) {
  let busy = false;
  for (const c of list) {
    c.timeScale().subscribeVisibleLogicalRangeChange(range => {
      if (busy || !range) return;
      busy = true;
      for (const o of list) if (o !== c) o.timeScale().setVisibleLogicalRange(range);
      busy = false;
    });
  }
}

function fmtLots(v) { return v === null || v === undefined ? '—' : Math.round(v).toLocaleString(); }
function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : ''; }

export async function renderStock(root, code, base) {
  charts.forEach(c => c.remove()); charts = [];
  root.innerHTML = '<p class="muted">載入中…</p>';
  let doc;
  try {
    const res = await fetch(`${base}daily/${encodeURIComponent(code)}.json`);
    if (!res.ok) throw new Error(res.status);
    doc = await res.json();
  } catch {
    root.innerHTML = `<div class="panel">找不到 ${esc(code)} 的資料。請確認代號，或資料還沒抓到這檔。</div>`;
    return;
  }
  const bars = doc.bars;
  const times = bars.map(b => b[0]);
  const highs = bars.map(b => b[2]), lows = bars.map(b => b[3]), closes = bars.map(b => b[4]);
  const last = bars[bars.length - 1], prev = bars[bars.length - 2];
  // 優先用官方漲跌（除權息日也正確），沒有才用前一天收盤算
  const chg = last.length > 6 && last[6] !== null ? last[6] : prev ? last[4] - prev[4] : null;
  const chgPct = chg !== null && last[4] - chg > 0 ? (chg / (last[4] - chg)) * 100 : null;
  const isTwse = doc.market === 'TWSE';

  root.innerHTML = `
    <div class="panel">
      <div class="stock-head">
        <h1>${esc(doc.name)} <span class="muted">${esc(doc.code)} · ${isTwse ? '上市' : '上櫃'}</span></h1>
        <span class="price ${cls(chg)}">${last[4]}</span>
        <span class="${cls(chg)}">${chg === null ? '' : `${chg > 0 ? '+' : ''}${chg.toFixed(2)} (${chgPct.toFixed(2)}%)`}</span>
        <span class="muted">${esc(last[0])} 收盤 · 量 ${last[5].toLocaleString()} 張 · 共 ${bars.length} 個交易日</span>
      </div>
      ${bars.length < 60 ? `<div class="note">目前只累積了 ${bars.length} 個交易日。官方開放資料每天只提供當天，歷史會從開始抓的那天慢慢累積，MA60 需要 60 天、MACD 也要一段時間才會穩定。</div>` : ''}
      <div class="legend" id="lg-main"></div>
      <div class="chart main" id="c-main"></div>
      <div class="legend">KD (9) <span style="color:${COLORS.k}">K</span><span style="color:${COLORS.d}">D</span></div>
      <div class="chart sub" id="c-kd"></div>
      <div class="legend">MACD (12, 26, 9) <span style="color:${COLORS.dif}">DIF</span><span style="color:${COLORS.dea}">DEA</span><span>柱狀體 OSC</span></div>
      <div class="chart sub" id="c-macd"></div>
      <div class="legend">RSI <span style="color:${COLORS.rsi6}">RSI6</span><span style="color:${COLORS.rsi14}">RSI14</span></div>
      <div class="chart sub" id="c-rsi"></div>
    </div>
    <div class="grid2">
      <div class="panel">
        <h3>三大法人買賣超 (張)</h3>
        ${doc.insti && doc.insti.length ? '<div class="chart sub" id="c-insti"></div><div class="table-wrap" id="t-insti"></div>'
          : `<p class="muted">${isTwse ? '上市股票的三大法人個股資料不在政府資料開放平臺上，第一版還沒有合法免費的來源，所以先不顯示。' : '還沒有資料。'}</p>`}
      </div>
      <div class="panel">
        <h3>融資融券餘額 (張)</h3>
        ${doc.margin && doc.margin.length ? '<div class="chart sub" id="c-margin"></div><div class="table-wrap" id="t-margin"></div>' : '<p class="muted">還沒有資料。</p>'}
      </div>
    </div>`;

  const LC = window.LightweightCharts;
  if (!LC) { root.insertAdjacentHTML('afterbegin', '<div class="note">圖表元件載入失敗（需要連到 unpkg.com）。</div>'); return; }

  // 主圖：K 線 + 均線 + 成交量
  const elMain = root.querySelector('#c-main');
  const main = LC.createChart(elMain, baseOptions(elMain, 380));
  const candles = main.addCandlestickSeries({ upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN });
  candles.setData(bars.map(b => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] })));
  const mas = {};
  for (const n of [5, 20, 60]) {
    const s = main.addLineSeries({ color: COLORS[`ma${n}`], lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    mas[n] = sma(closes, n);
    s.setData(line(times, mas[n]));
  }
  const vol = main.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
  main.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  vol.setData(bars.map((b, i) => ({ time: b[0], value: b[5], color: (i ? b[4] < bars[i - 1][4] : b[4] < b[1]) ? 'rgba(38,166,154,.45)' : 'rgba(239,83,80,.45)' })));
  const lg = root.querySelector('#lg-main');
  const showLegend = i => {
    const b = bars[i]; if (!b) return;
    const ma = n => (mas[n][i] === null ? '—' : mas[n][i].toFixed(2));
    lg.innerHTML = `${esc(b[0])} 開 ${b[1]} 高 ${b[2]} 低 ${b[3]} 收 ${b[4]} 量 ${b[5].toLocaleString()} 張 ` +
      `<span style="color:${COLORS.ma5}">MA5 ${ma(5)}</span><span style="color:${COLORS.ma20}">MA20 ${ma(20)}</span><span style="color:${COLORS.ma60}">MA60 ${ma(60)}</span>`;
  };
  showLegend(bars.length - 1);
  main.subscribeCrosshairMove(p => { const i = p.logical === undefined ? -1 : Math.round(p.logical); showLegend(i >= 0 && i < bars.length ? i : bars.length - 1); });

  // 副圖
  const sub = (id, build) => { const el = root.querySelector(id); const c = LC.createChart(el, baseOptions(el, 140)); build(c); return c; };
  const [k, d] = kd(highs, lows, closes);
  const cKd = sub('#c-kd', c => {
    c.addLineSeries({ color: COLORS.k, lineWidth: 1 }).setData(line(times, k));
    c.addLineSeries({ color: COLORS.d, lineWidth: 1 }).setData(line(times, d));
  });
  const [dif, dea, osc] = macd(closes);
  const cMacd = sub('#c-macd', c => {
    c.addHistogramSeries({ priceLineVisible: false }).setData(times.map((t, i) => ({ time: t, value: osc[i], color: osc[i] >= 0 ? UP : DOWN })));
    c.addLineSeries({ color: COLORS.dif, lineWidth: 1 }).setData(line(times, dif));
    c.addLineSeries({ color: COLORS.dea, lineWidth: 1 }).setData(line(times, dea));
  });
  const cRsi = sub('#c-rsi', c => {
    c.addLineSeries({ color: COLORS.rsi6, lineWidth: 1 }).setData(line(times, rsi(closes, 6)));
    c.addLineSeries({ color: COLORS.rsi14, lineWidth: 1 }).setData(line(times, rsi(closes, 14)));
  });
  charts = [main, cKd, cMacd, cRsi];
  syncTimeScales(charts);
  if (bars.length > 120) main.timeScale().setVisibleLogicalRange({ from: bars.length - 120, to: bars.length });

  // 籌碼
  if (doc.insti && doc.insti.length) {
    charts.push(sub('#c-insti', c => {
      c.addHistogramSeries({ priceLineVisible: false }).setData(doc.insti.filter(r => r[4] !== null).map(r => ({ time: r[0], value: r[4], color: r[4] >= 0 ? UP : DOWN })));
    }));
    root.querySelector('#t-insti').innerHTML = `<table><thead><tr><th>日期</th><th>外資</th><th>投信</th><th>自營商</th><th>合計</th></tr></thead><tbody>${
      doc.insti.slice(-20).reverse().map(r => `<tr><td>${esc(r[0])}</td>${r.slice(1).map(v => `<td class="${cls(v)}">${fmtLots(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  if (doc.margin && doc.margin.length) {
    charts.push(sub('#c-margin', c => {
      c.addLineSeries({ color: UP, lineWidth: 1, title: '融資' }).setData(doc.margin.filter(r => r[1] !== null).map(r => ({ time: r[0], value: r[1] })));
      c.addLineSeries({ color: DOWN, lineWidth: 1, title: '融券', priceScaleId: 'left' }).setData(doc.margin.filter(r => r[3] !== null).map(r => ({ time: r[0], value: r[3] })));
      c.applyOptions({ leftPriceScale: { visible: true, borderColor: '#2a3441' } });
    }));
    root.querySelector('#t-margin').innerHTML = `<table><thead><tr><th>日期</th><th>融資餘額</th><th>融資增減</th><th>融券餘額</th><th>融券增減</th></tr></thead><tbody>${
      doc.margin.slice(-20).reverse().map(r => {
        const mc = r[1] !== null && r[2] !== null ? r[1] - r[2] : null, sc = r[3] !== null && r[4] !== null ? r[3] - r[4] : null;
        return `<tr><td>${esc(r[0])}</td><td>${fmtLots(r[1])}</td><td class="${cls(mc)}">${fmtLots(mc)}</td><td>${fmtLots(r[3])}</td><td class="${cls(sc)}">${fmtLots(sc)}</td></tr>`;
      }).join('')}</tbody></table>`;
  }

  window.onresize = () => charts.forEach(c => { const el = c.chartElement().parentElement; c.applyOptions({ width: el.clientWidth }); });
}
