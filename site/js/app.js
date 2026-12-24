import { renderScreener, esc } from './screener.js';
import { renderDetails, loadStock } from './chart.js';
import { Workbench } from './workbench.js';
import { renderWatchlist, bindWatchlist, getList } from './watchlist.js';
import { bindSearch, findStocks } from './search.js';
import { renderHeatmap, renderBreadth, renderCalendar, renderNews, destroyBreadth } from './market.js';
import { renderFund, destroyRiver } from './fundamentals.js';
import { renderPaper, destroyPaper } from './paperView.js';
import { renderChips } from './chips.js';
import * as alerts from './alerts.js';
import { renderMailCard, renderMailPage, isMailPage } from './alertMail.js';
import { toast } from './ui.js';
import * as userdata from './userdata.js';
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
  chips: $('view-chips'), alerts: $('view-alerts'), mail: $('view-mail'), heatmap: $('view-heatmap'), breadth: $('view-breadth'), calendar: $('view-calendar'),
  news: $('view-news'), fund: $('view-fund'), paper: $('view-paper'),
  account: $('view-account'), admin: $('view-admin'), strategy: $('view-strategy'),
};

let meta = null, snapshot = null, stocks = [], byCode = new Map();
let current = null, screenerReady = false, overviewReady = false, wb = null;
const NAV_OF = { mail: 'alerts', heatmap: 'overview', breadth: 'overview', calendar: 'overview', news: 'overview', fund: 'chart' };   // 這幾頁算在「總覽」底下

async function getJSON(path) {
  const res = await fetch(BASE + path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

// 只有用到才下載的檔案，下載一次就記著。還沒產生（剛改版、還沒跑過每日更新）時由各頁自己說明。
const lazy = {};
const once = path => (lazy[path] ||= getJSON(path).catch(err => { delete lazy[path]; throw err; }));
const market = () => once('market.json');
const events = () => once('events.json').catch(() => ({ exdiv: [], disposal: [], agm: [] }));
const news = () => once('news.json').catch(() => []);
let exdivOf = new Map();
const watchCodes = () => getList(byCode);

function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  const nav = NAV_OF[name] || name;
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === nav));
  if (name !== 'breadth') destroyBreadth();
  if (name !== 'fund') destroyRiver();
  if (name !== 'paper') destroyPaper();
}

function workbench() {
  return (wb ||= new Workbench({ toolbar: $('wb-toolbar'), rail: $('wb-rail'), area: $('chart-area') }, {
    byCode, market, load: code => loadStock(BASE, code), find: q => findStocks(stocks, q),
    exdiv: code => exdivOf.get(code) || [], alertLines: code => alerts.priceLines(code),
    current: () => current || defaultCode(), others: watchCodes, go: code => { if (location.hash === `#/chart/${code}`) openChart(code); else location.hash = `#/chart/${code}`; },
    onActive: (code, doc) => { setCurrent(code); history.replaceState(null, '', `#/chart/${code}`); drawSide(doc); },
    onAlert: (code, price) => alerts.priceDialog(code, price, byCode, snapshot.date),
  }));
}
function setCurrent(code) {
  current = code;
  localStorage.setItem(LAST, code);
  document.querySelector('[data-nav="chart"]').href = `#/chart/${code}`;
  renderWatchlist($('watchlist'), byCode, current);
}
function drawSide(doc) {
  document.title = `${doc.name} ${doc.code} · 尋牛 TradeNiu`;
  renderDetails($('details'), doc, byCode.get(doc.code));
}

function defaultCode() {
  const last = localStorage.getItem(LAST);
  if (last && byCode.has(last)) return last;
  return byCode.has('2330') ? '2330' : stocks[0]?.code;
}

async function openChart(code) {
  show('chart');
  if (!byCode.has(code)) { toast(`找不到 ${code}，請用上方搜尋框輸入代號或名稱`, true); if (current) return; code = defaultCode(); }
  setCurrent(code);
  let doc;
  try { doc = await workbench().open(code, watchCodes()); } catch { return; }   // 錯誤訊息畫在線圖上
  if (doc && current === code) drawSide(doc);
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
    <p class="muted">更早的歷史和上市股票的三大法人，可以在線圖上方打開「完整歷史」：由你的瀏覽器直接向 <a href="https://finmind.github.io/" target="_blank" rel="noopener">FinMind</a> 查詢，資料不會經過或存在本站，限個人非商業使用。</p>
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
            <p class="muted">全部指標都由本站用每日資料自行計算，線圖也是本站自己繪製，公式可能與其他看盤軟體略有差異。分價量、成交量加權均價和成交值是用日資料估算的。</p>
            <p class="muted">K 線是<b>未還原</b>的原始股價，除息、除權當天會有缺口，均線和 KD、MACD 也會受影響。遇到分割、減資或大額除權，指標會從那一天重新算。</p>
          </div>
        </div>
        <div>
          <div class="card">
            <h3>免責聲明</h3>
            <p class="muted">本網站僅為公開資訊整理與技術分析工具，所有內容<strong style="color:var(--accent)">不構成投資建議</strong>，亦非證券投資顧問服務；不保證資料正確、完整或即時。投資前請自行判斷並承擔風險。</p>
          </div>
          <div class="card">
            <h3>聯絡我們</h3>
            <p class="muted">資料有錯、帳號問題或其他建議，請寄到 <a href="mailto:tradeniu@gmail.com">tradeniu@gmail.com</a>。</p>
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
  document.title = '尋牛 TradeNiu｜台股盤後看盤與選股';   // 個股頁讀完資料會再換成股票名稱
  if (h.startsWith('#/account')) { show('account'); renderAccount(views.account); return; }
  if (h.startsWith('#/admin')) { show('admin'); renderAdmin(views.admin); return; }
  const m = h.match(/^#\/(?:chart|stock)\/([^/?]+)/);
  if (m) return openChart(decodeURIComponent(m[1]).toUpperCase());
  if (h.startsWith('#/chart')) return openChart(defaultCode());
  if (h.startsWith('#/screener')) {
    show('screener');
    if (!screenerReady) { renderScreener(views.screener, snapshot, meta, { watchCodes }); screenerReady = true; }
    return;
  }
  if (h.startsWith('#/strategy')) { show('strategy'); openStrategy(); return; }
  if (h.startsWith('#/about')) { show('about'); renderAbout(); return; }
  const ctx = { snapshot, market, events, byCode, watchCodes, holdersDate: meta?.last_run?.holders?.date,
    brokers: async () => (await once('brokers.json')).map(s => ({ ...s, name: byCode.get(s.code)?.name || '' })) };
  const fm = h.match(/^#\/fund(?:\/([^/?]+))?/);
  if (fm) {
    let code = fm[1] ? decodeURIComponent(fm[1]).toUpperCase() : current || defaultCode();
    if (!byCode.has(code)) { toast(`找不到 ${code}`, true); code = defaultCode(); }
    show('fund'); renderFund(views.fund, { code, byCode, snapshot, loadStock: c => loadStock(BASE, c), news, others: watchCodes() }); return;
  }
  if (h.startsWith('#/paper')) { drawPaper(new URLSearchParams(h.split('?')[1] || '').get('code')); return; }
  if (h.startsWith('#/news')) { show('news'); renderNews(views.news, { ...ctx, news }); return; }
  if (h.startsWith('#/chips')) { show('chips'); renderChips(views.chips, ctx); return; }
  if (isMailPage(h)) { show('mail'); renderMailPage(views.mail, h); return; }
  if (h.startsWith('#/alerts')) { show('alerts'); delete views.alerts.dataset.read; drawAlerts(); alerts.markRead(); return; }
  if (h.startsWith('#/heatmap')) { show('heatmap'); renderHeatmap(views.heatmap, ctx); return; }
  if (h.startsWith('#/breadth')) { show('breadth'); renderBreadth(views.breadth, ctx); return; }
  if (h.startsWith('#/calendar')) { show('calendar'); renderCalendar(views.calendar, ctx); return; }
  show('overview');
  if (!overviewReady) { renderOverview(views.overview, snapshot, meta); overviewReady = true; }
}

function drawPaper(code = null) {
  show('paper');
  renderPaper(views.paper, { code, byCode, snapshot, find: q => findStocks(stocks, q), loadStock: c => loadStock(BASE, c), exdiv: async () => (await events()).exdiv })
    .catch(err => { views.paper.innerHTML = `<div class="wrap"><div class="card"><h3>模擬交易讀取失敗</h3><p class="muted">${esc(err.message)}</p></div></div>`; });
}
function drawAlerts() { renderAlerts(views.alerts, { byCode, snapshot, find: q => findStocks(stocks, q), mailCard: renderMailCard }); }
const { renderAlerts } = alerts;
function drawAlertCount() {
  const n = alerts.unread(), el = $('alert-n');
  el.textContent = n > 99 ? '99+' : n; el.hidden = !n;
}
// 檢查警示：開網站時一次，登入後雲端的警示載進來再一次
let checking = Promise.resolve();
function checkAlerts() {
  if (!snapshot) return;
  checking = checking.then(async () => {
    const n = await alerts.checkAll({ snapshot, byCode, loadStock: code => loadStock(BASE, code) });
    drawAlertCount();
    if (n) toast(`有 ${n} 個警示觸發了，在「警示」頁`);
  }).catch(err => console.error(err));
}
alerts.onChange(() => { drawAlertCount(); if (!views.alerts.hidden) drawAlerts(); if (!views.chart.hidden) wb?.refresh(); });
userdata.onChange(kind => { if (kind === 'paper' && snapshot && !views.paper.hidden) drawPaper(); });
userdata.onChange(kind => { if (kind === 'status') { drawAlertCount(); checkAlerts(); if (snapshot && !views.alerts.hidden) drawAlerts(); wb?.refresh(); } });
window.addEventListener('pagehide', () => { userdata.flush(); });

account.onAuthChange(() => {
  drawAccountLink();
  const h = location.hash;
  if (h.startsWith('#/account')) renderAccount(views.account);
  if (h.startsWith('#/admin')) renderAdmin(views.admin, { reload: true });
  const mc = document.getElementById('al-mail');
  if (mc) renderMailCard(mc);      // 只換寄信那一塊，填到一半的表單不要被清掉
});

async function init() {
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
  events().then(ev => {
    for (const e of ev.exdiv) exdivOf.set(e.code, [...(exdivOf.get(e.code) || []), e.date]);
    if (!views.chart.hidden) wb?.refresh();
  });
  route();
  checkAlerts();
}

init();
