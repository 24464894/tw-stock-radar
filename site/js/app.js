import { renderScreener, esc } from './screener.js';
import { renderChart, renderDetails, loadStock, INDICATORS, getEnabled, setEnabled } from './chart.js';
import { renderWatchlist, bindWatchlist } from './watchlist.js';
import { bindSearch } from './search.js';
import { renderOverview } from './overview.js';
import * as account from './account.js';
import { onChange as onStoreChange, isCloud } from './store.js';
import { renderAccount, renderAdmin } from './accountView.js';

// 網址加 ?demo=1 就讀示範資料 (python -m fetcher.demo 產生)
const BASE = new URLSearchParams(location.search).has('demo') ? 'demo-data/' : 'data/';
const LAST = 'tw-stock-radar.last-symbol';

const $ = id => document.getElementById(id);
const views = {
  overview: $('view-overview'), chart: $('view-chart'), screener: $('view-screener'), about: $('view-about'),
  account: $('view-account'), admin: $('view-admin'), strategy: $('view-strategy'),
};

let meta = null, snapshot = null, stocks = [], byCode = new Map();
let current = null, currentDoc = null, screenerReady = false, overviewReady = false;
const enabled = getEnabled();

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
    `<button class="${enabled.has(i.key) ? 'on' : ''}" data-ind="${i.key}" title="${i.title}">${i.label}</button>`).join('');
}
$('ind-toggles').addEventListener('click', e => {
  const b = e.target.closest('[data-ind]'); if (!b) return;
  const k = b.dataset.ind;
  if (enabled.has(k)) enabled.delete(k); else enabled.add(k);
  setEnabled(enabled);
  drawToggles();
  if (currentDoc) renderChart($('chart-area'), currentDoc, enabled);
});

function defaultCode() {
  const last = localStorage.getItem(LAST);
  if (last && byCode.has(last)) return last;
  return byCode.has('2330') ? '2330' : stocks[0]?.code;
}

async function openChart(code) {
  show('chart');
  document.querySelector('[data-nav="chart"]').href = `#/chart/${code}`;
  if (!byCode.has(code)) {
    $('chart-area').innerHTML = `<div class="chart-note"><b>找不到 ${esc(code)}</b>請用上方搜尋框輸入代號或名稱。</div>`;
    return;
  }
  current = code;
  localStorage.setItem(LAST, code);
  renderWatchlist($('watchlist'), byCode, current);
  try {
    currentDoc = await loadStock(BASE, code);
  } catch (err) {
    $('chart-area').innerHTML = `<div class="chart-note"><b>讀取失敗</b>${esc(err.message)}</div>`;
    return;
  }
  if (current !== code) return; // 使用者已經切到別檔
  document.title = `${currentDoc.name} ${code} · 台股選股雷達`;
  renderChart($('chart-area'), currentDoc, enabled);
  renderDetails($('details'), currentDoc, byCode.get(code));
}

function renderBackfill() {
  const b = meta?.backfill;
  if (!b) return '';
  const market = { TWSE: '上市', TPEx: '上櫃' };
  const gaps = Object.entries(b.gaps || {}).filter(([, d]) => d.length).map(([m, d]) => `${market[m] || esc(m)} ${d.map(esc).join('、')}`);
  return `<div class="card">
    <h3>歷史資料</h3>
    <p class="muted">官方開放資料每天只提供當天。${esc(b.first_date)} 到本站開始抓資料之前的部分，來自其他人每天保存、同樣以政府資料開放授權條款釋出的官方檔案：</p>
    <ul>${(b.archives || []).map(a => `<li><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a></li>`).join('')}</ul>
    ${gaps.length ? `<div class="note">這幾天沒有存檔，所以線圖少一根 K 線：${gaps.join('；')}。</div>` : ''}
  </div>`;
}

function renderAbout() {
  const runs = meta?.last_run ? Object.entries(meta.last_run).map(([k, s]) =>
    `<li>${esc(k)}：${s.ok ? (s.skipped ? `略過（${esc(s.skipped)}）` : `成功 ${s.rows} 筆`) : `失敗（${esc(s.error)}）`}</li>`).join('') : '';
  views.about.innerHTML = `
    <div class="wrap">
      <div class="page-head"><div><h2>資料來源與說明</h2><p>最新交易日 ${esc(meta?.latest_trading_date || '—')}，產生時間 ${esc(meta?.generated_at || '—')}</p></div></div>
      <div class="about-grid">
        <div>
          <div class="card">
            <h3>開放資料</h3>
            <p class="muted">只使用政府資料開放平臺上的盤後開放資料，依「<a href="${esc(meta?.license?.url || 'https://data.gov.tw/license')}" target="_blank" rel="noopener">${esc(meta?.license?.name || '政府資料開放授權條款-第1版')}</a>」使用：</p>
            <ul>${(meta?.sources || []).map(s => `<li>${esc(s.name)}（<a href="${esc(s.dataset)}" target="_blank" rel="noopener">${esc(s.dataset)}</a>）</li>`).join('')}</ul>
            <div class="note">${esc(meta?.coverage?.note || '')}</div>
          </div>
          ${renderBackfill()}
          <div class="card">
            <h3>技術指標怎麼算</h3>
            <p class="muted">MA、KD (9)、MACD (12, 26, 9)、RSI (6, 14) 都由本站用每日收盤資料自行計算，線圖也是本站自己繪製。公式可能與其他看盤軟體略有差異。</p>
            <p class="muted">K 線是<b>未還原</b>的原始股價，除息、除權當天會有缺口，均線和 KD、MACD 也會受影響。遇到分割、減資或大額除權，指標會從那一天重新算。</p>
          </div>
        </div>
        <div>
          <div class="card">
            <h3>免責聲明</h3>
            <p class="muted">本網站僅為公開資訊整理與技術分析工具，所有內容<strong style="color:var(--accent)">不構成投資建議</strong>，亦非證券投資顧問服務；不保證資料正確、完整或即時。投資前請自行判斷並承擔風險。</p>
          </div>
          ${runs ? `<div class="card"><h3>最近一次抓資料</h3><ul>${runs}</ul></div>` : ''}
        </div>
      </div>
    </div>`;
}

// 右上角的帳號按鈕
function drawAccountLink() {
  const st = account.getState(), a = $('account-link');
  if (!st.user) { a.textContent = account.configured() ? '登入' : '帳號'; a.title = ''; }
  else {
    const name = st.profile?.display_name || st.user.email.split('@')[0];
    a.textContent = name.length > 12 ? name.slice(0, 11) + '…' : name;
    a.title = st.user.email;
  }
  $('admin-link').hidden = !account.isAdmin();
  $('wl-sync').hidden = !isCloud();
}

// 策略頁比較大，第一次打開才載入
async function openStrategy() {
  try {
    const { renderStrategy } = await import('./strategy/page.js');
    renderStrategy(views.strategy, { base: new URL(BASE, document.baseURI).href, byCode, days: Math.max(0, ...snapshot.stocks.map(s => s.days)) });
  } catch (err) {
    views.strategy.innerHTML = `<div class="wrap"><div class="card"><h3>策略頁載入失敗</h3><p class="muted">請重新整理再試一次。${esc(err.message)}</p></div></div>`;
  }
}

function route() {
  const h = location.hash || '#/';
  if (h.startsWith('#/account')) { show('account'); renderAccount(views.account); return; }
  if (h.startsWith('#/admin')) { show('admin'); renderAdmin(views.admin); return; }
  const m = h.match(/^#\/(?:chart|stock)\/([^/?]+)/);
  if (m) return openChart(decodeURIComponent(m[1]).toUpperCase());
  if (h.startsWith('#/chart')) return openChart(defaultCode());
  if (h.startsWith('#/screener')) {
    show('screener');
    if (!screenerReady) { renderScreener(views.screener, snapshot, meta); screenerReady = true; }
    return;
  }
  if (h.startsWith('#/strategy')) { show('strategy'); openStrategy(); return; }
  if (h.startsWith('#/about')) { show('about'); renderAbout(); return; }
  show('overview');
  if (!overviewReady) { renderOverview(views.overview, snapshot, meta); overviewReady = true; }
}

account.onAuthChange(() => {
  drawAccountLink();
  const h = location.hash;
  if (h.startsWith('#/account')) renderAccount(views.account);
  if (h.startsWith('#/admin')) renderAdmin(views.admin, { reload: true });
});

async function init() {
  drawToggles();
  account.init();  // 不等它，帳號服務慢也不影響看盤
  try {
    [meta, snapshot, stocks] = await Promise.all([getJSON('meta.json'), getJSON('snapshot.json'), getJSON('stocks.json')]);
  } catch (err) {
    show('overview');
    views.overview.innerHTML = `<div class="wrap"><div class="card"><h3>還沒有資料</h3><p class="muted">請先執行 python -m fetcher.fetch_daily，或用 python -m fetcher.demo 產生示範資料後在網址加上 ?demo=1。</p><p class="muted">${esc(err.message)}</p></div></div>`;
    return;
  }
  byCode = new Map(snapshot.stocks.map(s => [s.code, s]));
  $('demo-banner').hidden = !meta.demo;
  $('data-date').textContent = `${meta.latest_trading_date || '—'} 盤後`;
  bindSearch($('search-input'), $('search-results'), stocks);
  const redrawWatchlist = () => renderWatchlist($('watchlist'), byCode, current);
  bindWatchlist($('watchlist'), $('wl-add'), byCode, () => current, redrawWatchlist);
  onStoreChange(() => { redrawWatchlist(); drawAccountLink(); });
  window.addEventListener('hashchange', route);
  route();
}

init();
