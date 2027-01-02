// 網站的骨架：依網址顯示哪一頁，和上方選單、自選清單、帳號按鈕。每一頁的內容在各自的 *View.js。
import * as data from '../data.js';
import { parseRoute, parseStrategyRoute } from '../route.js';
import { getList, getUsList } from '../watchlist.js';
import { findStocks, findAll } from '../search.js';
import { isUs, US_CODE } from '../stockPages.js';
import * as alerts from '../alerts.js';
import * as userdata from '../userdata.js';
import * as account from '../account.js';
import { onChange as onStoreChange, isCloud } from '../store.js';
import * as strategyAlerts from '../strategy/alertScan.js';
import { esc } from './html.js';
import { toast } from './widgets.js';
import { bindStockButtons } from './stockNav.js';
import { LANG, ROOT, rememberLang } from '../i18n.js';
import { Workbench } from './workbenchView.js';
import { renderOverview } from './overviewView.js';
import { renderScreener } from './screenerView.js';
import { renderDetails, renderStrip, stockTabs } from './detailsView.js';
import { drawTrade } from './tradeView.js';
import { renderWatchlist, renderLists, renderTape, bindWatchlist } from './watchlistView.js';
import { bindSearch } from './searchView.js';
import { bindNav, markNav, strategyNav } from './navView.js';
import { renderHeatmap, renderBreadth, renderCalendar, renderNews, destroyBreadth } from './marketView.js';
import { renderFund, destroyRiver } from './fundView.js';
import { renderFundUs } from './fundUsView.js';
import { renderSeason } from './seasonView.js';
import { renderDca } from './dcaView.js';
import { renderPaper, destroyPaper } from './paperView.js';
import { renderHoldings, destroyHoldings } from './holdingsView.js';
import { renderRisk } from './holdingsRiskView.js';
import { renderDivCal } from './divCalView.js';
import { paperFrame } from './paperPage.js';
import { renderUs, destroyUs } from './usView.js';
import { renderRecap } from './recapView.js';
import { renderToday } from './todayView.js';
import { renderChips } from './chipsView.js';
import { renderAlerts, priceDialog, strategyDialog } from './alertsView.js';
import { renderMailCard, renderMailPage } from './alertMailView.js';
import { renderAccount, renderAdmin } from './accountView.js';
import { renderAbout } from './aboutView.js';
import { setupTour, startTour, drawInvite } from './tourView.js';

const $ = id => document.getElementById(id);
const views = {
  overview: $('view-overview'), today: $('view-today'), chart: $('view-chart'), screener: $('view-screener'), about: $('view-about'),
  chips: $('view-chips'), alerts: $('view-alerts'), mail: $('view-mail'), heatmap: $('view-heatmap'), breadth: $('view-breadth'), calendar: $('view-calendar'),
  news: $('view-news'), recap: $('view-recap'), fund: $('view-fund'), season: $('view-season'), dca: $('view-dca'), holdings: $('view-holdings'), risk: $('view-risk'), dividends: $('view-dividends'), paper: $('view-paper'), us: $('view-us'),
  account: $('view-account'), admin: $('view-admin'), strategy: $('view-strategy'),
};

let meta = null, snapshot = null, stocks = [], byCode = new Map();
let current = null, screener = null, overviewReady = false, wb = null;
const NAV_OF = { today: 'overview', mail: 'alerts', heatmap: 'overview', breadth: 'overview', calendar: 'overview', news: 'overview', recap: 'overview', fund: 'chart', season: 'chart', dca: 'chart', risk: 'holdings' };   // 這幾頁算在「總覽」或「個股」底下

let refs = null;
const watchCodes = () => getList(byCode);

/** nav：上方選單亮哪一個，沒給就是這一頁自己的 */
function show(name, nav = NAV_OF[name] || name) {
  for (const [k, el] of Object.entries(views)) if (el) el.hidden = k !== name;   // 剛改版時瀏覽器可能還留著舊的 index.html，少一頁不要整站壞掉
  markNav(nav);
  document.querySelectorAll('[data-rail]').forEach(a => a.classList.toggle('active', a.dataset.rail === name));
  if (name !== 'breadth') destroyBreadth();
  if (name !== 'fund') destroyRiver();
  if (name !== 'paper') destroyPaper();
  if (name !== 'holdings') destroyHoldings();
  if (name !== 'us') destroyUs();
}

function workbench() {
  return (wb ||= new Workbench({ toolbar: $('wb-toolbar'), rail: $('wb-rail'), area: $('chart-area'), foot: $('wb-foot') || document.createElement('div'), dock: $('wb-dock') || document.createElement('div') }, {
    byCode, market: data.market, load: data.stock, find: q => findStocks(stocks, q),
    gaps: market => meta?.backfill?.gaps?.[market] || [], refs: () => refs, sources: () => meta?.sources, alertLines: code => alerts.priceLines(code),
    current: () => current || defaultCode(), others: watchCodes, go: code => { if (location.hash === `#/chart/${code}`) openChart(code); else location.hash = `#/chart/${code}`; },
    onActive: (code, doc) => { setCurrent(code); history.replaceState(null, '', `#/chart/${code}`); drawSide(doc); },
    // 多年歷史慢慢載進來時，使用者可能已經到別頁了，不能動網址和標題
    onLong: (code, doc) => { if (!views.chart.hidden && current === code) drawSide(doc); },
    onAlert: openAlert, onSignal: item => strategyDialog(item, snapshot.date),
  }));
}
/** 價位警示對話框，台股、美股都用這個 */
async function openAlert(code, price = null) {
  if (!isUs(code)) { priceDialog(code, price, byCode, snapshot.date); return; }
  const q = await data.usQuotes();
  priceDialog(code, price, q.by, q.date);
}
// 自選裡有美股時才下載美股的價格
let usBy = null;
const lists = () => ({ tabs: $('list-tabs'), note: $('list-note'), watch: $('watchlist'), rank: $('ranklist') });
function drawWatchlist() {
  renderLists(lists(), snapshot.stocks, current);
  renderTape($('tape'), byCode, snapshot.stocks);
  renderWatchlist($('watchlist'), byCode, current, usBy);
  if (!usBy && getUsList().length) data.usQuotes().then(q => { if (q.by.size) { usBy = q.by; drawWatchlist(); } });
}
function setCurrent(code) {
  current = code;
  data.rememberSymbol(code);
  document.querySelector('[data-nav="chart"]').href = `#/chart/${code}`;
  $('stock-tabs').innerHTML = stockTabs(code);
  for (const p of ['fund', 'season', 'dca']) document.querySelector(`[data-rail="${p}"]`).href = `#/${p}/${code}`;
  drawWatchlist();
}
function drawSide(doc) {
  document.title = `${doc.name} ${doc.code} · 尋牛 TradeNiu`;
  renderStrip($('strip'), doc, byCode.get(doc.code));
  renderDetails($('details'), doc, byCode.get(doc.code));
  sideDoc = doc;
  drawOrder();
}
// 個股頁的下單面板和下面的表，跟模擬交易頁是同一本帳
let sideDoc = null;
setupTour(() => sideDoc);
const drawOrder = () => { if (sideDoc) drawTrade($('trade'), $('desk'), { doc: sideDoc, byCode, day: snapshot.date, loadStock: data.stock, exdiv: async () => (await data.events()).exdiv }); };

const defaultCode = () => data.defaultSymbol(byCode, stocks);

async function openChart(code, ind = null) {
  show('chart', ind ? 'indicator' : 'chart');
  if (!byCode.has(code)) { toast(`找不到 ${code}，請用上方搜尋框輸入代號或名稱`, true); if (current) return; code = defaultCode(); }
  setCurrent(code);
  let doc;
  try { doc = await workbench().open(code, watchCodes()); } catch { return; }   // 錯誤訊息畫在線圖上
  if (doc && current === code) drawSide(doc);
  if (ind && !views.chart.hidden && parseRoute(location.hash).page === 'chart') { history.replaceState(null, '', `#/chart/${code}`); wb.arrive(ind); }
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

/** 策略和回測要知道的：資料在哪裡、有哪些股票、歷史從哪天到哪天 */
const strategyEnv = () => ({ base: new URL(data.BASE, document.baseURI).href, byCode, days: Math.max(0, ...snapshot.stocks.map(s => s.days)), since: meta.backfill?.since || {}, last: snapshot.date, date: snapshot.date, usQuotes: data.usQuotes, usDays: data.us, fx: data.fx, sources: meta.sources });
// 策略頁比較大，第一次打開才載入
async function openStrategy() {
  try {
    const { renderStrategy } = await import('./strategy/page.js');
    renderStrategy(views.strategy, strategyEnv());
  } catch (err) {
    views.strategy.innerHTML = `<div class="wrap"><div class="card"><h3>策略頁載入失敗</h3><p class="muted">請重新整理再試一次。${esc(err.message)}</p></div></div>`;
  }
}

function route() {
  document.documentElement.classList.remove('deep');
  const hash = location.hash, { page, code, date, tab, strategy, ind, say, part } = parseRoute(hash);
  if (page === 'tour') { startTour(part); return; }
  if (alerts.waiting(snapshot.date)) checkAlerts();        // 策略警示：剛剛不方便查的，換頁時再查
  document.title = '尋牛 TradeNiu｜台股盤後看盤與選股';   // 個股頁讀完資料會再換成股票名稱
  if (page === 'holdings') { drawHoldings(code); return; }
  if (page === 'chart') { openChart(code || defaultCode(), ind); return; }
  if (page === 'paper') { show('paper'); if (tab === 'manual') drawPaper(code); else openSimulate({ code, strategy }); return; }
  show(page, page === 'strategy' ? strategyNav(parseStrategyRoute(location.hash)) : undefined);
  const root = views[page], ctx = { snapshot, market: data.market, events: data.events, news: data.news, brokers: () => data.brokers(byCode), byCode, watchCodes, holdersDate: meta?.last_run?.holders?.date };
  ({
    overview() {
      if (overviewReady) { drawInvite(root); return; }
      const intro = $('site-intro');             // 網站介紹寫在 index.html，載入前先看得到，之後移到最下面
      renderOverview(root, snapshot); overviewReady = true;
      if (intro) root.querySelector('.ov').append(intro);
      drawInvite(root);
    },
    today() { drawToday(); }, dividends() { drawDivCal(); }, risk() { drawRisk(); },
    screener() {
      screener ||= renderScreener(root, snapshot, meta, { watchCodes, loadAdj: data.adj });
      if (say) { history.replaceState(null, '', '#/screener'); screener.say(say); }       // 句子只用一次，重新整理時不會蓋掉改過的條件
    },
    fund() {
      let c = code || current || defaultCode();
      if (!byCode.has(c) && !US_CODE.test(c)) { toast(`找不到 ${c}`, true); c = defaultCode(); }
      if (!byCode.has(c)) {
        destroyRiver();
        data.usQuotes().then(q => { if (location.hash === hash) renderFundUs(root, { code: c, name: q.by.get(c)?.name || c, quote: { close: q.by.get(c)?.close, date: q.date }, byCode, fin: data.usFin, others: bothLists() }); });
        return;
      }
      renderFund(root, { code: c, byCode, snapshot, loadStock: data.stock, news: data.news, others: watchCodes() });
    },
    season() {
      let c = code || current || defaultCode();
      if (!byCode.has(c) && !US_CODE.test(c)) { toast(`找不到 ${c}`, true); c = defaultCode(); }
      const draw = name => renderSeason(root, { code: c, name, byCode, loadStock: data.stock, others: bothLists() });
      if (byCode.has(c)) draw(byCode.get(c).name);
      else data.usQuotes().then(q => { if (location.hash === hash) draw(q.by.get(c)?.name || c); });
    },
    dca() {
      let c = code || current || defaultCode();
      if (!byCode.has(c) && !US_CODE.test(c)) { toast(`找不到 ${c}`, true); c = defaultCode(); }
      let us = [];
      const draw = name => renderDca(root, { code: c, name, byCode, find: q => findAll(stocks, us, q), loadStock: data.stock, refs: data.refs, fx: data.fx, others: bothLists() });
      if (byCode.has(c)) { draw(byCode.get(c).name); data.usQuotes().then(q => { us = q.list; }); }
      else data.usQuotes().then(q => { us = q.list; if (location.hash === hash) draw(q.by.get(c)?.name || c); });
    },
    us() { renderUs(root, { code, daily: data.us, m30: data.usHalfHours, byCode, watch: getUsList }); },
    alerts() { delete root.dataset.read; drawAlerts(); alerts.markRead(); },
    account() { renderAccount(root); }, admin() { renderAdmin(root, { tab }); }, strategy() { openStrategy(); }, about() { renderAbout(root, meta); },
    mail() { renderMailPage(root, location.hash); }, chips() { renderChips(root, ctx); }, news() { renderNews(root, ctx); }, recap() { renderRecap(root, { ...ctx, date, days: data.recapDays, load: data.recap, loadStock: data.stock, sources: meta?.sources }); },
    heatmap() { renderHeatmap(root, ctx); }, breadth() { renderBreadth(root, ctx); }, calendar() { renderCalendar(root, ctx); },
  })[page]();
}

// 模擬交易：選策略回測（預設）
async function openSimulate(ask) {
  destroyPaper();
  const { sim } = paperFrame(views.paper, 'sim');
  try {
    const { renderSimulate } = await import('./strategy/simulateView.js');
    renderSimulate(sim, strategyEnv(), current || defaultCode(), ask);
  } catch (err) {
    sim.innerHTML = `<div class="wrap"><div class="card"><h3>模擬交易讀取失敗</h3><p class="muted">請重新整理再試一次。${esc(err.message)}</p></div></div>`;
  }
}
// 模擬交易：自己下單
function drawPaper(code = null) {
  const { manual } = paperFrame(views.paper, 'manual');
  renderPaper(manual, { code, byCode, snapshot, find: q => findStocks(stocks, q), loadStock: data.stock, exdiv: async () => (await data.events()).exdiv, usDaily: data.us, usQuotes: data.usQuotes, findUs: findStocks })
    .catch(err => { manual.innerHTML = `<div class="wrap"><div class="card"><h3>模擬交易讀取失敗</h3><p class="muted">${esc(err.message)}</p></div></div>`; });
}
function drawAlerts() {
  let us = [];
  data.usQuotes().then(q => { us = q.list; });
  renderAlerts(views.alerts, { byCode, snapshot, find: q => findAll(stocks, us, q), mailCard: renderMailCard, strategies: strategyAlerts.saved, onStrategies: strategyAlerts.onSaved, us: data.usQuotes, news: data.news });
}
function drawHoldings(code = null) {
  if (code) history.replaceState(null, '', '#/holdings');      // 代號只用來填表單，不留在網址
  show('holdings');
  renderHoldings(views.holdings, { code, byCode, day: snapshot.date, find: q => findStocks(stocks, q), loadStock: data.stock, exdiv: async () => (await data.events()).exdiv, usQuotes: data.usQuotes, fx: data.fx })
    .catch(err => { views.holdings.innerHTML = `<div class="wrap"><div class="card"><h3>我的持股讀取失敗</h3><p class="muted">${esc(err.message)}</p></div></div>`; });
}
function drawToday() {
  renderToday(views.today, { snapshot, byCode, find: q => findStocks(stocks, q), events: data.events, news: data.news, usQuotes: data.usQuotes, fx: data.fx })
    .catch(err => { views.today.innerHTML = `<div class="wrap"><div class="card"><h3>我的今天讀取失敗</h3><p class="muted">${esc(err.message)}</p></div></div>`; });
}
function drawDivCal() {
  renderDivCal(views.dividends, { byCode, day: snapshot.date, events: data.events, usQuotes: data.usQuotes, fx: data.fx })
    .catch(err => { views.dividends.innerHTML = `<div class="wrap"><div class="card"><h3>股利月曆讀取失敗</h3><p class="muted">${esc(err.message)}</p></div></div>`; });
}
userdata.onChange(kind => { if ((kind === 'holdings' || kind === 'status') && snapshot && !views.dividends.hidden) drawDivCal(); });
function drawRisk() {
  renderRisk(views.risk, { snapshot, byCode, day: snapshot.date, events: data.events, usQuotes: data.usQuotes, fx: data.fx, moves: data.moves })
    .catch(err => { views.risk.innerHTML = `<div class="wrap"><div class="card"><h3>持股分析讀取失敗</h3><p class="muted">${esc(err.message)}</p></div></div>`; });
}
userdata.onChange(kind => { if ((kind === 'holdings' || kind === 'status') && snapshot && !views.risk.hidden) drawRisk(); });
// 自選、持股、警示在別的地方改過，或登入後才讀到，這一頁跟著換
const todayChanged = () => { if (snapshot && !views.today.hidden) drawToday(); };
onStoreChange(todayChanged); alerts.onChange(todayChanged); userdata.onChange(kind => { if (kind === 'holdings' || kind === 'status') todayChanged(); });
function drawAlertCount() {
  const n = alerts.unread();
  document.querySelectorAll('[data-alert-n]').forEach(el => { el.textContent = n > 99 ? '99+' : n; el.hidden = !n; el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${n} 個警示還沒看`); });   // 選單收起來時也看得到
}
// 策略警示要跑回測引擎，一次只能跑一個。使用者可能正在回測的時候先不查，免得把他的停掉
const scanStrategy = a => (['strategy', 'paper'].includes(parseRoute(location.hash).page) ? null : strategyAlerts.scan(a, { base: new URL(data.BASE, document.baseURI).href, date: snapshot.date }));
// 檢查警示：開網站時一次，登入後雲端的警示載進來再一次
/** 自選，台股在前、美股在後，給可以直接換一檔的頁面用 */
function bothLists() { return [...watchCodes().slice(0, 10).map(w => ({ code: w, name: byCode.get(w).name })), ...getUsList().slice(0, 10).map(w => ({ code: w, name: w }))]; }
let checking = Promise.resolve();
function checkAlerts() {
  if (!snapshot) return;
  const run = async scan => {
    const usToo = alerts.getAll().some(a => a.on && isUs(a.code)) && await data.usQuotes();
    const n = await alerts.checkAll({ snapshot, byCode, loadStock: data.stock, us: usToo && { date: usToo.date, doc: data.us }, scan, news: data.news, adj: data.adj });
    drawAlertCount();
    if (n) toast(`有 ${n} 個警示觸發了，在「警示」頁`);
  };
  // 跑策略要下載全部歷史，比較慢，所以其他的先查
  checking = checking.then(() => run(null)).then(() => (alerts.waiting(snapshot.date) ? run(scanStrategy) : null)).catch(err => console.error(err));
}
// 登入後策略才從帳號讀進來，讀好再查一次
strategyAlerts.onSaved(() => { if (snapshot && alerts.waiting(snapshot.date)) checkAlerts(); });
alerts.onChange(() => { drawAlertCount(); if (!views.alerts.hidden) drawAlerts(); if (!views.chart.hidden) wb?.refresh(); });
userdata.onChange(kind => {
  if (!snapshot || views.holdings.hidden) return;
  if (kind === 'holdings') drawHoldings();
  if (kind === 'error') toast('雲端沒有存成功，先不要關掉網頁，等一下再改一次會重新上傳', true);
});
// 從別的分頁或裝置回來：別的地方可能改過
document.addEventListener('visibilitychange', () => { if (!document.hidden && snapshot && !views.holdings.hidden && !document.querySelector('dialog[open]')) drawHoldings(); });
userdata.onChange(kind => { if (kind === 'paper' && snapshot && !views.paper.hidden && parseRoute(location.hash).tab === 'manual') drawPaper(); });
userdata.onChange(kind => { if (kind === 'paper' && snapshot && !views.chart.hidden) drawOrder(); });
userdata.onChange(kind => { if (kind === 'status') { drawAlertCount(); checkAlerts(); if (snapshot && !views.alerts.hidden) drawAlerts(); wb?.refresh(); } });
window.addEventListener('pagehide', () => { userdata.flush(); });

account.onAuthChange(() => {
  drawAccountLink();
  const h = location.hash;
  if (h.startsWith('#/account')) renderAccount(views.account);
  if (h.startsWith('#/admin')) renderAdmin(views.admin, { reload: true, tab: parseRoute(h).tab });
  const mc = document.getElementById('al-mail');
  if (mc) renderMailCard(mc);      // 只換寄信那一塊，填到一半的表單不要被清掉
});

bindNav($('main-nav'));

async function init() {
  account.init();  // 不等它，帳號服務慢也不影響看盤
  try {
    ({ meta, snapshot, stocks, byCode } = await data.loadCore());
  } catch (err) {
    show('overview');
    // 介紹留著：搜尋引擎可能只下載資料檔的前面一段，這時還看得到網站在做什麼
    document.documentElement.classList.remove('deep');
    views.overview.insertAdjacentHTML('afterbegin', `<div class="wrap" data-hook="load-error"><div class="note" title="${esc(err.message)}">最新的資料沒有載入，請重新整理再試一次。</div></div>`);
    return;
  }
  $('demo-banner').hidden = !meta.demo;
  $('data-date').textContent = `${meta.latest_trading_date || '—'} 盤後`;
  bindSearch($('search-input'), $('search-results'), stocks, () => data.usQuotes().then(q => q.list));
  bindWatchlist(lists(), byCode, () => current, drawWatchlist);
  drawWatchlist();
  bindStockButtons(byCode, openAlert);
  onStoreChange(() => { drawWatchlist(); drawAccountLink(); if (overviewReady && !views.overview.hidden) drawInvite(views.overview); });      // 登入要等一下才知道，會員不用問
  window.addEventListener('hashchange', route);
  data.refs().then(r => { refs = r; if (!views.chart.hidden) wb?.refresh(); });
  route();
  checkAlerts();
}

// 換語言：記住選擇，停在同一頁。（?. 是因為剛改版時瀏覽器可能還留著舊的 index.html）
$('lang-link')?.addEventListener('click', e => {
  const zh = LANG === 'zh';
  rememberLang(zh ? 'en' : 'zh');
  e.currentTarget.href = (zh ? 'en/' : ROOT) + location.search + location.hash;
});

init();
