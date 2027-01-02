// 我的今天：自選和持股在最近一個交易日的漲跌、法人、公告和快到的除權息。計算在 today.js，股票的清單在 watchlist.js、holdingsBook.js。
import * as T from '../today.js';
import * as B from '../holdingsBook.js';
import * as alerts from '../alerts.js';
import * as longHistory from '../longHistory.js';
import { getList, getUsList, hasOwnList, addTo } from '../watchlist.js';
import { stockHref, isUs } from '../stockPages.js';
import { rates } from '../fx.js';
import { term } from '../i18n.js';
import { has, pct, signed } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { subnav } from './marketView.js';
import { macroLine } from './agendaView.js';
import { iexCredit } from './stockNav.js';
import { dialog, toast } from './widgets.js';
import { askLong, finmindCredit } from './longDialog.js';

const NEWS = 8, DATES = 8, NONE = { by: new Map(), why: null };
let sort = 'mine', drawn = 0;
let long = { key: null, long: new Map() }, insti = { key: null, ...NONE }, busy = '';

const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const week = d => '日 一 二 三 四 五 六'.split(' ')[new Date(`${d}T00:00:00Z`).getUTCDay()];
const color = v => (has(v) ? `<span class="${cls(v)}">${signed(v)}</span>` : '—');
const who = (code, name) => `${logo(code, name, 'sm')}<b>${esc(code)}</b> ${esc(name)}`;
const SEES = 'FinMind 會看到這些股票代號、你的 token 和 IP，看不到你買了多少。查到的只給你自己看。';

/** ctx: { snapshot, byCode, find, events(), news(), usQuotes(), fx() } */
export async function renderToday(root, ctx) {
  const my = ++drawn;
  if (!root.querySelector('[data-hook="today"]')) root.innerHTML = '<div class="wrap"><p class="muted">載入中…</p></div>';
  const [ev, ipo, macro, news, us, fxDoc, , mayAsk, mayLook] = await Promise.all([ctx.events(), ctx.ipo(), ctx.macro(), ctx.news(), ctx.usQuotes(), B.load().rows.some(r => isUs(r.code)) ? ctx.fx() : null, B.refresh(), T.mayAsk(), B.mayLook()]);
  if (my !== drawn || root.hidden) return;
  if (!mayLook) long = { key: null, long: new Map() };
  const x = { ...ctx, ev, ipo, macro, news, us, fx: rates(fxDoc), mayAsk, again: () => { if (!root.hidden) renderToday(root, ctx); } };
  draw(root, x);
  // 在持股頁同意過查歷史的，股數要跟持股頁一樣（以前的配股、分割）。查過的不會再查
  const rows = B.load().rows, key = JSON.stringify(rows.map(r => [r.code, r.d]));
  if (rows.length && mayLook && long.key !== key) {
    const got = await B.loadLong(rows);
    if (my !== drawn || root.hidden) return;
    long = { key, long: got.long }; draw(root, x);
  }
  if (mayAsk) fetchInsti(root, x);
}

const model = x => {
  const { snapshot, byCode, ev, ipo, macro, news, us, fx } = x, state = B.load(), rows = state.rows, own = hasOwnList(), sample = !own && !rows.length;
  const sum = rows.length ? B.summary(state, { byCode, day: snapshot.date, exdiv: ev.exdiv, long: long.long, us, fx }) : null;
  return { ...T.build({ snapshot, byCode, sum, ev, ipo, macro, news, us, watch: own || sample ? getList(byCode) : [], usWatch: getUsList(), insti: x.mayAsk ? insti.by : new Map(), hits: alerts.hitLog(alerts.getAll()) }), sample, any: rows.length > 0 };
};

/** 上市股票的法人：同意過才查 */
async function fetchInsti(root, x, force = false) {
  const { ask, day } = model(x), key = `${day} ${[...ask].sort()}`;
  if (!ask.length || busy === key || (insti.key === key && !force)) return;
  busy = key; draw(root, x);
  const got = await longHistory.getDay(ask, day, (n, of) => { const el = root.querySelector('[data-hook="today-loading"]'); if (el) el.textContent = `查三大法人 ${n} / ${of}`; });
  if (busy !== key) return;
  busy = '';
  if (!T.agreed()) return;            // 查到一半按了「不要再查」
  insti = { key, ...got };
  if (!root.hidden) draw(root, x);
}

const FACT = { limitUp: () => ['漲停', 'up'], limitDown: () => ['跌停', 'down'], high: () => ['60 日新高', ''], low: () => ['60 日新低', ''], stopTo: d => [`處置到 ${md(d)}`, 'warn'], stopFrom: d => [`${md(d)} 起處置`, 'warn'] };
const tag = ([k, d]) => { const [t, c] = FACT[k](d); return `<span class="tag ${c}">${t}</span>`; };

function row(r, hold, loading) {
  const [f, t, d, all] = r.insti || [];
  return `<li data-hook="today-row" data-code="${esc(r.code)}" data-chg="${r.chg ?? ''}" data-held="${r.held ? 1 : 0}" data-insti="${r.insti ? all : ''}">
    <div class="td-who"><a href="${esc(stockHref(r.code))}">${who(r.code, r.name || '沒有資料')}</a>${r.held ? '<span class="tag held">持股</span>' : ''}${r.facts.map(tag).join('')}</div>
    <div class="td-px"><b>${r.close ?? '—'}</b>${r.stale ? `<small>${md(r.stale)} 的價格</small>` : `<em class="${cls(r.chg)}">${pct(r.chg)}</em>`}</div>
    <div class="td-in"><i>三大法人</i>${r.insti ? `<b>${color(all)}</b><small>外資 ${signed(f)}　投信 ${signed(t)}　自營 ${signed(d)}</small>` : `<small>${loading && r.ask ? '查詢中…' : '沒有資料'}</small>`}</div>
    ${hold ? `<div class="td-pl">${r.held ? `<i>持股當天</i><b>${color(r.pl)}</b>` : ''}</div>` : ''}</li>`;
}

/** 上市的法人看不到時，說清楚為什麼，不要看起來像 0 */
function instiNote(m, x) {
  const n = m.ask.length; if (!n) return '';
  const left = m.rows.filter(r => r.ask && !r.insti).length, say = `上櫃的直接看得到；上市的 ${n} 檔，證交所沒有放進免費的開放資料。`;
  const box = body => `<div class="note td-note" data-hook="today-insti" data-left="${left}">${body}</div>`;
  if (!longHistory.hasToken()) return box(`<b>三大法人：</b>${say}接上你自己的 FinMind token（免費註冊就有）就看得到。<button class="btn sm" data-a="ask" data-hook="today-ask">接上 FinMind token</button><small>接上後，你的瀏覽器會直接向 FinMind 查自選和持股裡的上市股票。${SEES}</small>`);
  if (!x.mayAsk) return box(`<b>三大法人：</b>${say}可以用你的 FinMind token 查。<button class="btn sm" data-a="ask" data-hook="today-ask">查這 ${n} 檔</button>`);
  if (busy) return box(`<span data-hook="today-loading">查三大法人…</span>`);
  if (insti.why) return box(`<b>三大法人：</b>還有 ${left} 檔沒查到。${esc(insti.why.message)}。<button class="btn sm" data-a="retry" data-hook="today-retry">再查一次</button>${longHistory.needsToken(insti.why) ? '<button class="btn sm" data-a="token" data-hook="today-token">換一個 token</button>' : ''}`);
  return left === n ? box(`<b>三大法人：</b>FinMind 還沒有 ${md(m.day)} 的上市資料，晚一點再打開看看。`) : '';
}

function draw(root, x) {
  const m = model(x), { byCode } = x, name = c => byCode.get(c)?.name || c, { hold, market } = m, n = m.rows.length;
  const typed = root.querySelector('[data-hook="today-find"]')?.value || '';
  const tile = (hook, k, v, sub, c = '', num = '') => `<div class="tile"><em>${k}</em><b class="${c}" data-hook="${hook}" data-n="${num}">${v}</b><span>${sub}</span></div>`;
  const rest = [m.flat ? `${m.flat} 檔平盤` : '', m.quiet ? `${m.quiet} 檔沒有當天的漲跌` : ''].filter(Boolean).join('、'), todayNews = m.news.today, div = m.nextDiv;
  root.innerHTML = `<div class="wrap td" data-hook="today" data-day="${esc(m.day)}" data-sample="${m.sample ? 1 : 0}" data-n="${n}">${subnav('today')}
    ${!n && !m.us ? start(m) : `${m.sample ? start(m) : ''}
    <section class="td-top"><div class="eyebrow">${m.sample ? '<span class="tag held">範例</span> ' : ''}${esc(m.day)} 週${week(m.day)} 盤後</div>
      ${n ? `<h1 data-hook="today-say" data-up="${m.up}" data-down="${m.down}">${m.up} 檔上漲，${m.down} 檔下跌</h1><p>${rest ? `另外 ${rest}。` : ''}全市場 ${market.up.toLocaleString()} 家上漲、${market.down.toLocaleString()} 家下跌。</p>` : '<h1>這裡還沒有台股</h1>'}</section>
    <section class="tiles">${hold ? tile('today-pl', '持股當天', has(hold.today) ? `${signed(hold.today)}<small> 元</small>` : '—', has(hold.today) ? `${hold.us ? '只算台股，' : ''}${pct(hold.pct)}　市值 ${Math.round(hold.mv).toLocaleString()}` : '沒有當天的漲跌資料', cls(hold.today), hold.today ?? '') : tile('today-pl', '持股當天', '還沒記', '<a href="#/holdings" data-hook="today-hold">記下買賣，就會算賺賠</a>')}
      ${m.top ? tile('today-top', '漲跌最大', esc(name(m.top.code)), `<span class="${cls(m.top.chg)}">${pct(m.top.chg)}</span>　收盤 ${m.top.close}`) : tile('today-top', '漲跌最大', '—', '沒有當天的漲跌資料')}
      ${tile('today-news-n', '當天的公告', `${todayNews.length}<small> 則</small>`, todayNews.length ? `來自 ${new Set(todayNews.map(a => a.code)).size} 家公司` : '這些公司沒有新公告', '', todayNews.length)}
      ${div ? tile('today-div', '最近的除權息', `${md(div.d)}<small> 週${week(div.d)}</small>`, `${esc(name(div.code))}${div.per ? `　每股 ${+div.per.toFixed(4)} 元` : ''}`) : tile('today-div', '最近的除權息', '—', '目前沒有已公布的')}</section>
    ${hold?.early ? `<p class="muted small td-early" data-hook="today-early">有 ${hold.early} 檔持股還沒算進買進以後的配股和分割，賺賠可能跟實際不一樣。<a href="#/holdings">到我的持股看怎麼補</a></p>` : ''}
    <div class="td-main"><div>${list(m, x, hold)}${usCard(m.us)}</div><div>${hitCard(m, byCode)}${dateCard(m, name)}${newsCard(m, name)}</div></div>
    <p class="muted small">漲跌、法人、公告和除權息都是 ${esc(m.day)} 收盤後的資料，每個交易日晚上更新，不是即時行情。${x.mayAsk && longHistory.hasToken() && m.ask.length ? `上市股票的三大法人：${finmindCredit()}。<button class="link-btn" data-a="stop" data-hook="today-stop">不要再查</button>　` : ''}這裡只整理資料，不是投資建議。</p>`}</div>`;
  const input = root.querySelector('[data-hook="today-find"]'); if (input && typed) input.value = typed;
  bind(root, x);
}

const addForm = () => '<form class="td-add" data-hook="today-add"><input name="code" list="td-codes" autocomplete="off" spellcheck="false" placeholder="代號或名稱" aria-label="加一檔到自選" data-hook="today-find" required><datalist id="td-codes"></datalist><button class="btn sm" data-hook="today-add-ok">加自選</button></form>';

/** 還沒有自選，也沒有持股 */
const start = m => `<div class="card td-start" data-hook="today-start"><div><h2>先告訴尋牛你在看哪些股票</h2><p class="muted">以後打開這一頁，就看得到它們當天的漲跌、三大法人、公告和快到的除權息。${m.sample ? `下面先用 ${m.rows.length} 檔常見的股票當範例；加一檔，就會跟這 ${m.rows.length} 檔一起存成你的自選。` : ''}</p></div>
  <div class="td-ways">${addForm()}<a class="btn" href="#/holdings" data-hook="today-hold">我有持股，去記下來</a></div></div>`;

function list(m, x, hold) {
  if (!m.rows.length) return '';
  const opt = T.SORTS.map(([k, t]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${t}</option>`).join('');
  return `<div class="card flush"><header class="row"><h3>${m.sample ? '範例股票' : m.any ? '持股和自選' : '我的自選'} <small class="muted">${m.rows.length} 檔</small></h3><div class="td-tools"><select data-hook="today-sort" aria-label="排序">${opt}</select>${m.sample ? '' : addForm()}</div></header>
    ${instiNote(m, x)}
    <ul class="td-list ${hold ? 'with-pl' : ''}"><li class="td-head" aria-hidden="true"><span>股票</span><span>收盤</span><span>三大法人（張）</span>${hold ? '<span>持股當天（元）</span>' : ''}</li>${T.sorted(m.rows, sort).map(r => row(r, hold, Boolean(busy))).join('')}</ul></div>`;
}
function usCard(us) {
  if (!us) return '';
  return `<div class="card flush" data-hook="today-us"><header class="row"><h3>美股 <small class="muted">${us.date ? `${esc(us.date)} 收盤` : '價格還沒載入'}</small></h3></header><ul class="td-list us">${us.rows.map(r => `<li data-hook="today-us-row" data-code="${esc(r.code)}"><div class="td-who"><a href="${esc(stockHref(r.code))}">${who(r.code, r.name)}</a>${r.held ? '<span class="tag held">持股</span>' : ''}</div><div class="td-px"><b>${has(r.close) ? `${r.close} 美元` : '—'}</b><em class="${cls(r.chg)}">${pct(r.chg)}</em></div></li>`).join('')}</ul><div class="pad-x">${iexCredit()}</div></div>`;
}
const hitCard = (m, byCode) => (m.hits.length ? `<div class="card" data-hook="today-hits" data-n="${m.hits.length}"><header class="row"><h3>觸發的警示 <small class="muted">${m.hits.length} 個</small></h3><a class="btn sm" href="#/alerts" data-hook="today-alerts">看警示</a></header><ul class="td-lines">${m.hits.slice(0, 5).map(h => `<li><a href="${esc(stockHref(h.code))}">${who(h.code, byCode.get(h.code)?.name || '')}</a><p>${esc(alerts.describe(h.a, byCode))}</p></li>`).join('')}</ul></div>` : '');

function dateCard(m, name) {
  const say = e => (e.kind === 'agm' ? '' : e.kind === 'move' ? '從上櫃改到上市買賣，代號不變' : [e.per ? `每股 ${+e.per.toFixed(4)} 元` : '', e.cash ? `約 ${e.cash.toLocaleString()} 元` : '', e.rate ? `配股率 ${+e.rate.toFixed(4)}` : '', e.shares ? `約 ${e.shares.toLocaleString()} 股` : ''].filter(Boolean).join('，') || '金額還沒公布');
  return `<div class="card" data-hook="today-dates" data-n="${m.dates.length}"><header class="row"><h3>接下來的日子</h3><div class="td-tools"><a class="btn sm" href="#/dividends" data-hook="today-divcal">股利月曆</a><a class="btn sm" href="#/calendar" data-hook="today-calendar">行事曆</a></div></header>${m.dates.length ? `<ul class="td-lines">${m.dates.slice(0, DATES).map(e => `<li data-hook="today-date" data-code="${esc(e.code)}" data-cash="${e.cash ?? ''}"><time>${md(e.d)}<small> 週${week(e.d)}</small></time><a href="${esc(stockHref(e.code))}">${who(e.code, name(e.code))}</a><span class="tag">${e.kind === 'div' ? `除${term(e.type)}` : e.kind === 'move' ? '轉上市' : term(e.type)}</span>${say(e) ? `<p>${say(e)}</p>` : ''}</li>`).join('')}</ul>${m.dates.length > DATES ? `<p class="muted small">還有 ${m.dates.length - DATES} 個，到行事曆看。</p>` : ''}` : '<p class="muted">這些股票目前沒有已公布的除權息或股東會。</p>'}${m.soon.length ? `<h4 class="td-sub">大盤這週要看的數據</h4><ul class="td-lines" data-hook="today-macro" data-n="${m.soon.length}">${m.soon.map(macroLine).join('')}</ul>` : ''}</div>`;
}
function newsCard(m, name) {
  const all = [...m.news.today, ...m.news.before], some = all.slice(0, NEWS);
  return `<div class="card" data-hook="today-news-card" data-n="${all.length}"><header class="row"><h3>公告</h3><a class="btn sm" href="#/news" data-hook="today-all-news">全部公告</a></header>${some.length ? `<ul class="td-lines">${some.map(e => `<li data-hook="today-news" data-code="${esc(e.code)}"><time>${md(e.date)}<small> ${esc(e.time)}</small></time><a href="#/fund/${esc(e.code)}">${who(e.code, name(e.code))}</a><p lang="zh-Hant">${esc(e.title)}</p></li>`).join('')}</ul>${all.length > NEWS ? `<p class="muted small">還有 ${all.length - NEWS} 則，到公告頁勾「只看自選」。</p>` : ''}` : '<p class="muted">這些公司最近幾天沒有公告。</p>'}</div>`;
}

function bind(root, x) {
  const pick = root.querySelector('[data-hook="today-sort"]'), form = root.querySelector('[data-hook="today-add"]');
  if (pick) pick.onchange = () => { sort = pick.value; draw(root, x); };
  if (form) {
    form.code.oninput = () => { form.querySelector('datalist').innerHTML = x.find(form.code.value).slice(0, 12).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join(''); };
    form.onsubmit = async e => {
      e.preventDefault();
      const q = form.code.value.trim().toUpperCase(), found = x.find(q), s = found.find(y => y.code === q || y.name.toUpperCase() === q) || (found.length === 1 ? found[0] : null);
      if (!s) { toast(found.length ? '有好幾檔符合，請從清單選一檔' : '找不到這檔股票，請用代號或名稱', true); return; }
      form.code.value = '';
      try { await addTo(x.byCode, s.code); toast(`${s.code} ${s.name} 加入自選了`); } catch (err) { toast(`自選清單沒存成功：${err.message}`, true); }
    };
  }
  root.onclick = async e => {
    const a = e.target.closest('button')?.dataset.a, li = e.target.closest('li[data-hook="today-row"], li[data-hook="today-us-row"]');
    if (!a) { if (li && !e.target.closest('a')) location.hash = stockHref(li.dataset.code); return; }
    if (a === 'ask') {
      // 還沒接 token 的人，按鈕旁邊已經寫了會查什麼，接上就是同意；接過的再問一次，因為一次會查整份自選和持股
      const yes = !longHistory.hasToken() || await dialog({ title: '查上市股票的三大法人', ok: '開始查', body: `<p>你的瀏覽器會用你的 token 直接向 FinMind 查自選和持股裡的上市股票。以後打開這一頁會自動查，每檔每天一次，隨時可以按「不要再查」。</p><p class="muted small">${SEES}</p>` });
      if (yes && await askLong()) { await T.agree(true); x.again(); }
    } else if (a === 'stop') { await T.agree(false); insti = { key: null, ...NONE }; toast('好，之後不會再查'); x.again(); }
    else if (a === 'token') { if (await askLong({ change: true })) fetchInsti(root, x, true); }
    else if (a === 'retry') { longHistory.retry(); fetchInsti(root, x, true); }
  };
}
