import { renderScreener, esc } from './screener.js';
import { renderChart, renderDetails, loadStock, INDICATORS, getEnabled, setEnabled } from './chart.js';
import { renderWatchlist, bindWatchlist } from './watchlist.js';
import { bindSearch } from './search.js';

// 網址加 ?demo=1 就讀示範資料 (python -m fetcher.demo 產生)
const BASE = new URLSearchParams(location.search).has('demo') ? 'demo-data/' : 'data/';
const LAST = 'tw-stock-radar.last-symbol';

const $ = id => document.getElementById(id);
const views = { chart: $('view-chart'), screener: $('view-screener'), about: $('view-about') };

let meta = null, snapshot = null, stocks = [], byCode = new Map();
let current = null, currentDoc = null, screenerReady = false;
let enabled = getEnabled();

async function getJSON(path) {
  const res = await fetch(BASE + path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === name));
}

function drawToggles() {
  $('ind-toggles').innerHTML = INDICATORS.map(i =>
    `<button class="tb-btn ${enabled.has(i.key) ? 'on' : ''}" data-ind="${i.key}" title="${i.title}">${i.label}</button>`).join('');
}
$('ind-toggles').addEventListener('click', e => {
  const b = e.target.closest('[data-ind]'); if (!b) return;
  const k = b.dataset.ind;
  enabled.has(k) ? enabled.delete(k) : enabled.add(k);
  setEnabled(enabled);
  drawToggles();
  if (currentDoc) renderChart($('chart-area'), currentDoc, enabled);
});

async function openChart(code) {
  show('chart');
  if (!byCode.has(code)) {
    $('chart-area').innerHTML = `<div class="chart-note">找不到 ${esc(code)}。請用左上角搜尋代號或名稱。</div>`;
    return;
  }
  current = code;
  localStorage.setItem(LAST, code);
  renderWatchlist($('watchlist'), byCode, current);
  try {
    currentDoc = await loadStock(BASE, code);
  } catch (err) {
    $('chart-area').innerHTML = `<div class="chart-note">讀取 ${esc(code)} 失敗：${esc(err.message)}</div>`;
    return;
  }
  if (current !== code) return; // 使用者已經切到別檔
  document.title = `${currentDoc.name} ${code} · 台股選股雷達`;
  renderChart($('chart-area'), currentDoc, enabled);
  renderDetails($('details'), currentDoc, byCode.get(code));
}

function renderAbout() {
  const runs = meta?.last_run ? Object.entries(meta.last_run).map(([k, s]) =>
    `<li>${esc(k)}：${s.ok ? (s.skipped ? `略過（${esc(s.skipped)}）` : `成功 ${s.rows} 筆`) : `失敗（${esc(s.error)}）`}</li>`).join('') : '';
  views.about.innerHTML = `
    <div class="card">
      <h2>資料來源與使用說明</h2>
      <p>本站只使用政府資料開放平臺上的盤後開放資料，依「<a href="${esc(meta?.license?.url || 'https://data.gov.tw/license')}" target="_blank" rel="noopener">${esc(meta?.license?.name || '政府資料開放授權條款-第1版')}</a>」使用：</p>
      <ul>${(meta?.sources || []).map(s => `<li>${esc(s.name)}（<a href="${esc(s.dataset)}" target="_blank" rel="noopener">${esc(s.dataset)}</a>）</li>`).join('')}</ul>
      <div class="note">${esc(meta?.coverage?.note || '')}</div>
      <p>技術指標（MA、KD、MACD、RSI）由本站用每日收盤資料自行計算，公式可能與其他看盤軟體略有差異。</p>
      <p>最新交易日：${esc(meta?.latest_trading_date || '—')}；產生時間：${esc(meta?.generated_at || '—')}</p>
      ${runs ? `<h3>最近一次抓資料</h3><ul>${runs}</ul>` : ''}
    </div>
    <div class="card">
      <h3>圖表元件</h3>
      <p>線圖使用 <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a> 開發的開源元件 TradingView Lightweight Charts™（Apache License 2.0）。Copyright © TradingView, Inc.（<a href="vendor/LIGHTWEIGHT-CHARTS-LICENSE.txt" target="_blank">授權條款</a>）。本站與 TradingView 無關聯。</p>
    </div>
    <div class="card">
      <h3>免責聲明</h3>
      <p>本網站僅為公開資訊整理與技術分析工具，所有內容<strong>不構成投資建議</strong>，亦非證券投資顧問服務；不保證資料正確、完整或即時。投資前請自行判斷並承擔風險。</p>
    </div>`;
}

function route() {
  const h = location.hash || '#/';
  const m = h.match(/^#\/(?:chart|stock)\/([^/?]+)/);
  if (m) return openChart(decodeURIComponent(m[1]).toUpperCase());
  if (h.startsWith('#/screener')) {
    show('screener');
    if (!screenerReady) { renderScreener(views.screener, snapshot, meta); screenerReady = true; }
    return;
  }
  if (h.startsWith('#/about')) { show('about'); renderAbout(); return; }
  const last = localStorage.getItem(LAST);
  const code = (last && byCode.has(last)) ? last : byCode.has('2330') ? '2330' : stocks[0]?.code;
  return openChart(code);
}

async function init() {
  drawToggles();
  try {
    [meta, snapshot, stocks] = await Promise.all([getJSON('meta.json'), getJSON('snapshot.json'), getJSON('stocks.json')]);
  } catch (err) {
    show('chart');
    $('chart-area').innerHTML = `<div class="chart-note">還沒有資料。請先執行 python -m fetcher.fetch_daily，或用 python -m fetcher.demo 產生示範資料後在網址加上 ?demo=1。<br><span class="muted">${esc(err.message)}</span></div>`;
    return;
  }
  byCode = new Map(snapshot.stocks.map(s => [s.code, s]));
  $('demo-banner').hidden = !meta.demo;
  $('status-date').textContent = `資料日期 ${meta.latest_trading_date || '—'}`;
  bindSearch($('search-input'), $('search-results'), stocks);
  bindWatchlist($('watchlist'), $('wl-add'), byCode, () => current, () => renderWatchlist($('watchlist'), byCode, current));
  window.addEventListener('hashchange', route);
  route();
}

init();
