import { renderScreener, esc } from './screener.js';
import { renderStock } from './chart.js';

// 網址加 ?demo=1 就讀示範資料 (python -m fetcher.demo 產生)
const BASE = new URLSearchParams(location.search).has('demo') ? 'demo-data/' : 'data/';

const views = {
  screener: document.getElementById('view-screener'),
  stock: document.getElementById('view-stock'),
  about: document.getElementById('view-about'),
};

async function getJSON(path) {
  const res = await fetch(BASE + path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

let meta = null, snapshot = null, stocks = [];

function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === name));
}

function renderAbout() {
  const runs = meta?.last_run ? Object.entries(meta.last_run).map(([k, s]) =>
    `<li>${esc(k)}：${s.ok ? (s.skipped ? `略過（${esc(s.skipped)}）` : `成功 ${s.rows} 筆`) : `失敗（${esc(s.error)}）`}</li>`).join('') : '';
  views.about.innerHTML = `
    <div class="panel">
      <h2>資料來源與使用說明</h2>
      <p>本站只使用政府資料開放平臺上的盤後開放資料，依「<a href="${esc(meta?.license?.url || 'https://data.gov.tw/license')}" target="_blank" rel="noopener">${esc(meta?.license?.name || '政府資料開放授權條款-第1版')}</a>」使用：</p>
      <ul>${(meta?.sources || []).map(s => `<li>${esc(s.name)}（<a href="${esc(s.dataset)}" target="_blank" rel="noopener">${esc(s.dataset)}</a>）</li>`).join('')}</ul>
      <div class="note">${esc(meta?.coverage?.note || '')}</div>
      <p>技術指標（MA、KD、MACD、RSI）由本站用每日收盤資料自行計算，公式可能與其他看盤軟體略有差異。</p>
      <p>最新交易日：${esc(meta?.latest_trading_date || '—')}；產生時間：${esc(meta?.generated_at || '—')}</p>
      ${runs ? `<h3>最近一次抓資料</h3><ul>${runs}</ul>` : ''}
      <h3>免責聲明</h3>
      <p>本網站僅為公開資訊整理與技術分析工具，所有內容<strong>不構成投資建議</strong>，亦非證券投資顧問服務；不保證資料正確、完整或即時。投資前請自行判斷並承擔風險。</p>
    </div>`;
}

async function route() {
  const h = location.hash || '#/';
  const m = h.match(/^#\/stock\/([^/?]+)/);
  if (m) { show('stock'); await renderStock(views.stock, decodeURIComponent(m[1]), BASE); return; }
  if (h.startsWith('#/about')) { show('about'); renderAbout(); return; }
  show('screener');
}

async function init() {
  try {
    [meta, snapshot, stocks] = await Promise.all([getJSON('meta.json'), getJSON('snapshot.json'), getJSON('stocks.json')]);
  } catch (err) {
    views.screener.innerHTML = `<div class="panel">還沒有資料。請先執行 <code>python -m fetcher.fetch_daily</code>，或用 <code>python -m fetcher.demo</code> 產生示範資料後在網址加上 <code>?demo=1</code>。<p class="muted">${esc(err.message)}</p></div>`;
    route();
    return;
  }
  document.getElementById('demo-banner').hidden = !meta.demo;
  document.getElementById('updated').textContent = `資料日期 ${meta.latest_trading_date || '—'}`;
  document.getElementById('stock-list').innerHTML = stocks.map(s => `<option value="${esc(s.code)} ${esc(s.name)}">`).join('');
  document.getElementById('search').onsubmit = e => {
    e.preventDefault();
    const q = document.getElementById('search-input').value.trim();
    if (!q) return;
    const first = q.split(/\s+/)[0];
    const hit = stocks.find(s => s.code === first) || stocks.find(s => s.name.includes(q)) || stocks.find(s => s.code.startsWith(first));
    location.hash = `#/stock/${hit ? hit.code : first}`;
  };
  renderScreener(views.screener, snapshot, meta);
  route();
}

window.addEventListener('hashchange', route);
init();
