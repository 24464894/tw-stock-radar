// 模擬交易頁的「自己下單」。帳本在 paperBook.js，撮合規則在 paper.js。台股和美股是兩本分開的帳，上面的按鈕切換。
import * as P from '../paper.js';
import * as B from '../paperBook.js';
import { CASH, FEE, START } from '../paperUs.js';
import { isUs, shareHref, stockHref } from '../stockPages.js';
import * as userdata from '../userdata.js';
import { PAL } from '../colors.js';
import { fmt } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { KChart } from './kchart.js';
import { dialog, toast, downloadCSV } from './widgets.js';
import { iexCredit } from './stockNav.js';

let market = 'tw';
const us = () => market === 'us';
const n0 = v => (v === null || v === undefined ? '—' : us() ? v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(v).toLocaleString());
const sg = v => `${v > 0 ? '+' : ''}${n0(v)}`, unit = () => (us() ? '美元' : '元'), pc = v => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const shares = q => (q % P.LOT === 0 && !us() ? `${(q / P.LOT).toLocaleString()} 張` : `${q.toLocaleString()} 股`);
let chart = null, form = { side: 'buy', type: 'open', code: '', qty: 1000, limit: '' }, other = { side: 'buy', type: 'open', code: '', qty: 1, limit: '' }, drawing = 0;
export const destroyPaper = () => { chart?.destroy(); chart = null; };

/** 換一本帳。沒送出的表單各留各的 */
function use(k) { if (k !== market) { market = k; [form, other] = [other, form]; } }
const tabs = () => `<div class="seg" data-hook="paper-market">${[['tw', '台股'], ['us', '美股']].map(([k, t]) => `<button type="button" data-market="${k}" data-hook="paper-market-${k}" class="${k === market ? 'active' : ''}" aria-pressed="${k === market}">${t}</button>`).join('')}</div>`;
/** 開始和重新開始要填的：本金、手續費 */
const rate = v => (us() ? `手續費（%） <input name="disc" type="number" step="any" min="${FEE[0]}" max="${FEE[1]}" value="${v}" required>` : `手續費幾折（60 = 6 折） <input name="disc" type="number" min="0" max="100" value="${v}" required>`);
const limits = () => (us() ? CASH : P.LIMITS.cash);

const wizard = root => {
  root.innerHTML = `<div class="wrap"><div class="page-head"><div><h2>自己下單</h2><p>用假錢練習買賣，成交價是真實的盤後行情。</p></div>${tabs()}</div>
    <div class="card center"><h3>先決定要用多少本金</h3><form class="form inline narrow"><label>${us() ? '本金（美元）' : '本金（元）'}<input name="cash" type="number" min="${limits()[0]}" max="${limits()[1]}" step="${us() ? 100 : 1000}" value="${us() ? START.cash : 1000000}" required></label><label>${rate(us() ? START.fee : 60)}</label><button class="btn primary" data-hook="paper-start">開始</button></form>
      <ul class="muted rules"><li>下單後，最快在下一個交易日成交，不能用已經知道的價格買。</li>${us() ? '<li>這本帳用美元，跟台股的錢分開。</li><li>價格是 IEX 一家交易所的，不是官方的開盤價和收盤價。</li><li>手續費會算進去，股利不會：本站沒有美股的配息資料。</li>' : '<li>手續費、證交稅、除權息都會算進去。</li>'}<li>${userdata.syncStatus('paper') === 'cloud' ? '紀錄存在你的帳號。' : '紀錄存在這台裝置的瀏覽器。'}</li></ul></div>${us() ? iexCredit() : ''}</div>`;
};

export async function renderPaper(root, ctx) {
  const { code } = ctx, my = ++drawing;
  if (code) { use(isUs(code) ? 'us' : 'tw'); if (us() || ctx.byCode.has(code)) form = { ...form, code, side: 'buy' }; }
  const quotes = us() ? await ctx.usQuotes() : null; if (my !== drawing) return;
  const byCode = us() ? quotes.by : ctx.byCode, date = us() ? quotes.date : ctx.snapshot.date, find = us() ? q => ctx.findUs(quotes.list, q) : ctx.find;
  const again = () => { if (!root.closest('[hidden]')) renderPaper(root, { ...ctx, code: null }); };
  const swap = e => { const b = e.target.closest('button[data-market]'); if (b && b.dataset.market !== market) { use(b.dataset.market); again(); } };
  const s0 = B.load(market);
  if (!s0) {
    destroyPaper(); wizard(root); root.onclick = swap;
    root.querySelector('form').onsubmit = e => { e.preventDefault(); const f = e.target; try { B.start(f.cash.value, f.disc.value, market); again(); } catch (err) { toast(err.message, true); } };
    return;
  }
  if (!root.querySelector('.paper')) root.innerHTML = '<div class="wrap"><p class="muted">計算中…</p></div>';
  const r = us() ? await B.runUs(s0, { daily: ctx.usDaily, quotes: ctx.usQuotes }) : await B.run(s0, ctx);
  if (my !== drawing) return;
  destroyPaper();
  const { state: s, book, curve, equity } = r, name = c => byCode.get(c)?.name || c;
  const { pos, wait, hist, ret, trades, float, benchLine: bLine, benchReturn, winRate, drawdown: dd } = B.summary(r, date, market);
  const tile = (k, v, sub, c = '') => `<div class="tile"><em>${k}</em><b class="${c}">${v}</b><span>${sub}</span></div>`;
  const sync = userdata.syncStatus('paper');
  root.innerHTML = `<div class="wrap paper" data-hook="paper-book" data-market="${market}" data-equity="${us() ? equity.toFixed(2) : Math.round(equity)}" data-cash="${us() ? book.cash.toFixed(2) : Math.round(book.cash)}"><div class="page-head"><div><h2>自己下單</h2><p>${esc(B.taipeiDay(s.at))} 開始，本金 ${n0(s.cash)} ${unit()}，算到 ${esc(date)} 收盤。${sync === 'cloud' ? '存在你的帳號。' : '存在這台裝置。'}</p></div>
      <div class="head-act">${tabs()}<button class="btn" data-a="csv" data-hook="paper-csv">匯出紀錄</button><button class="btn" data-a="reset" data-hook="paper-reset">重新開始</button></div></div>
    ${r.bad.length ? `<div class="note">${us() ? '這些股票在 IEX 已經沒有價格，用買進的成本算' : '這些股票讀不到資料，損益可能不準'}：${r.bad.map(esc).join('、')}</div>` : ''}
    <section class="tiles">${tile('總資產', `${n0(equity)}<small> ${unit()}</small>`, `現金 ${n0(book.cash)}`)}${tile('報酬率', pc(ret), benchReturn !== null ? `${us() ? '同期 SPY' : '同期 0050'} ${pc(benchReturn)}（不含息）` : us() ? '含手續費，沒有股利' : '含手續費、稅和股利', cls(ret))}${tile('未實現損益', sg(float), us() ? `已實現 ${sg(book.realized)}` : `已實現 ${sg(book.realized)}　股利 ${n0(book.dividends)}`, cls(float))}${tile('勝率', winRate !== null ? `${winRate}%` : '—', `賣出 ${trades} 次　最大跌幅 ${dd.toFixed(1)}%`)}</section>
    <div class="paper-grid"><div>
      <div class="card"><h3>總資產走勢</h3>${curve.length > 1 ? '<div class="equity"></div>' : '<p class="muted">下一個交易日收盤後就會開始畫。</p>'}</div>
      <div class="card flush"><header><h3>庫存 <small class="muted">${pos.length} 檔</small></h3></header>${pos.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>股票</th><th></th><th>數量</th><th>成本均價</th><th>現價</th><th>市值</th><th>損益</th><th>報酬</th><th></th></tr></thead><tbody>${pos.map(x => `<tr data-hook="paper-pos" data-code="${esc(x.c)}"><td class="nw">${logo(x.c, name(x.c), 'sm')}<b>${esc(x.c)}</b></td><td>${esc(name(x.c))}${x.stale ? '<span class="tag warn">最近沒有交易</span>' : ''}</td><td>${shares(x.p.qty)}</td><td>${fmt(x.p.cost / x.p.qty)}</td><td>${fmt(x.px)}</td><td>${n0(x.mv)}</td><td class="${cls(x.pl)}">${sg(x.pl)}</td><td class="${cls(x.pl)}">${pc(x.pct)}</td><td class="nw">${us() ? '' : `<button class="btn sm" data-share="${esc(x.c)}" data-hook="paper-share">曬單</button> `}<button class="btn sm" data-hook="paper-sell" data-sell="${esc(x.c)}">賣出</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad-x">還沒有庫存。</p>'}</div>
      <div class="card flush"><header><h3>等待成交 <small class="muted">${wait.length} 筆</small></h3></header>${wait.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>股票</th><th></th><th>買賣</th><th>數量</th><th>價格</th><th></th></tr></thead><tbody>${wait.map(o => `<tr data-hook="paper-wait" data-code="${esc(o.code)}"><td><b>${esc(o.code)}</b></td><td>${esc(name(o.code))}</td><td class="${o.side === 'buy' ? 'up' : 'down'}">${o.side === 'buy' ? '買進' : '賣出'}</td><td>${shares(o.qty)}</td><td>${o.type === 'limit' ? `限價 ${fmt(o.limit)}` : P.TYPES[o.type]}</td><td><button class="btn sm" data-hook="paper-cancel" data-cancel="${esc(o.id)}">取消</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad-x">沒有等待中的委託。</p>'}</div>
      <div class="card flush"><header><h3>紀錄</h3></header>${hist.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>日期</th><th>股票</th><th>內容</th><th>數量</th><th>成交價</th><th>費用</th><th>損益</th></tr></thead><tbody>${hist.slice(0, 100).map(({ d, o, v }) => (v
        ? `<tr data-hook="paper-log" data-code="${esc(v.code)}"><td>${esc(d)}</td><td>${esc(v.code)} ${esc(name(v.code))}</td><td>除權息</td><td>${v.shares ? `+${shares(v.shares)}` : ''}</td><td></td><td></td><td class="up">${v.cash ? `股利 ${n0(v.cash)}` : ''}</td></tr>`
        : `<tr data-hook="paper-log" data-code="${esc(o.code)}"><td>${esc(d)}</td><td>${esc(o.code)} ${esc(name(o.code))}</td><td>${o.side === 'buy' ? '買進' : '賣出'}${o.st === 'cancel' ? '（已取消）' : o.st === 'miss' ? '（沒成交）' : ''}${o.note ? `<small class="muted"> ${esc(term(o.note))}</small>` : ''}</td><td>${shares(o.qty)}</td><td>${o.st === 'done' ? fmt(o.px) : ''}</td><td>${o.st === 'done' ? n0(o.fee + o.tax) : ''}</td><td class="${cls(o.pl)}">${o.st === 'done' && o.side === 'sell' && o.pl !== undefined ? `${sg(o.pl)}（${pc(o.plPct)}）` : ''}</td></tr>`)).join('')}</tbody></table></div>${hist.length > 100 ? '<p class="muted small pad-x">只列最近 100 筆，全部的在「匯出紀錄」。</p>' : ''}` : '<p class="muted pad-x">還沒有交易過。</p>'}</div>
    </div>
    <div><div class="card order"><h3>下單</h3><form data-hook="paper-form" class="form" autocomplete="off">
        <div class="seg wide"><button type="button" data-side="buy" data-hook="paper-side-buy">買進</button><button type="button" data-side="sell" data-hook="paper-side-sell">賣出</button></div>
        <label>股票<input name="code" list="pp-codes" placeholder="${us() ? '代號，例如 NVDA' : '代號，例如 2330'}" value="${esc(form.code)}" required><datalist id="pp-codes"></datalist></label><div class="side-note" id="pp-quote"></div>
        <label>怎麼成交<select name="type">${Object.entries({ open: '下一個交易日的開盤價', close: '下一個交易日的收盤價', limit: '限價，碰到才成交' }).map(([k, t]) => `<option value="${k}" ${k === form.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label data-limit>限價<input name="limit" type="number" step="any" min="0.01" value="${esc(form.limit)}"></label>
        <label>${us() ? '股數' : '股數（1 張 = 1000 股）'}<input name="qty" type="number" min="1" step="1" value="${esc(form.qty)}" required></label><div class="chips tight" id="pp-quick"></div>
        <div class="side-note" id="pp-est"></div><div class="form-msg" role="alert"></div><button class="btn primary" data-hook="paper-send">送出委託</button></form></div>
      <div class="note">${us() ? '開盤價和限價單要在美東早上 9 點半前下，收盤價單要在下午 3 點 50 分前下，之後下的單算到再下一個交易日。美東 9 點半是台灣晚上 9 點半，冬天是 10 點半。沒成交的會一直等。拆股會照比例換算，股利沒有算。本站的美股股價只留最近 20 個交易日，超過這麼久沒打開這一頁，等待中的單可能會漏掉。' : '開盤價和限價單要在當天 9 點前下，收盤價單要在下午 1 點 25 分前下，之後下的單算到再下一個交易日。沒成交的會一直等。整天鎖漲停買不到，鎖跌停賣不掉。限價單只看當天最高、最低價有沒有碰到，真實市場不一定買得到。'}</div></div></div>${us() ? iexCredit() : ''}</div>`;

  if (curve.length > 1) {
    const el = root.querySelector('.equity'), n = curve.length, eq = curve.map(c => c[1]), it = (c, t, v) => `<span class="lg-item"><i style="background:${c}"></i>${t}<b>${v}</b></span>`;
    chart = new KChart(el);
    chart.setData(curve.map(([d, v]) => [d, v, v, v, v, 0]), [{ key: 'main', series: [{ type: 'line', values: bLine, color: PAL[0], width: 1.5, connect: true }, { type: 'line', values: eq, color: PAL[3], width: 2.2 }], lastTag: () => ({ value: eq[n - 1], color: 'var(--accent-tag)' }), fmt: v => (us() ? Math.round(v).toLocaleString() : `${(v / 1e4).toFixed(1)}萬`),
      legend: i => `<div class="lg-row">${it(PAL[3], '我的總資產', n0(eq[i]))}${it(PAL[0], us() ? '全部買 SPY' : '全部買 0050', n0(bLine[i]))}<span class="lg-muted">${esc(curve[i][0])}</span></div>` }]);
  }
  bind(root, { s, book, r, byCode, find, again, swap });
}

function bind(root, { s, book, byCode, find, again, swap }) {
  const f = root.querySelector('.order form'), q = x => root.querySelector(x), msg = f.querySelector('.form-msg');
  const sync = () => {
    Object.assign(form, { code: f.code.value.trim().toUpperCase(), type: f.type.value, qty: f.qty.value, limit: f.limit.value });
    f.querySelectorAll('[data-side]').forEach(b => b.classList.toggle('active', b.dataset.side === form.side));
    f.querySelector('[data-limit]').hidden = form.type !== 'limit';
    const x = byCode.get(form.code), { have, quick, est } = B.estimate(s, book, form, x, market);
    q('#pp-quote').textContent = x ? `${us() ? `${x.name || x.code}　IEX 最新價格 ${x.close} 美元` : `${x.name}　最新收盤 ${x.close}`}${have ? `　庫存 ${shares(have)}` : ''}` : '';
    q('#pp-quick').innerHTML = quick.map(([v, t]) => `<button type="button" class="chip-btn" data-q="${v}">${t}</button>`).join('');
    q('#pp-est').innerHTML = est ? `${us() ? `用 ${est.px} 美元估算：${est.buy ? '約付' : '約拿'} ${n0(est.total)} 美元（手續費 ${n0(est.fee)}）` : `用 ${est.px} 元估算：${est.buy ? `約付 ${n0(est.total)} 元（手續費 ${n0(est.fee)}）` : `約拿 ${n0(est.total)} 元（手續費 ${n0(est.fee)}、稅 ${n0(est.tax)}）`}`}${est.tooBig ? '<br><span class="warn-text">超過當天成交量的一成，真實市場很難用這個價格成交。</span>' : ''}${est.short ? '<br><span class="warn-text">現金可能不夠，輪到成交時不夠就會取消。</span>' : ''}` : '';
  };
  sync();
  f.addEventListener('input', () => { sync(); q('#pp-codes').innerHTML = find(f.code.value).slice(0, 12).map(x => `<option value="${esc(x.code)}">${esc(x.name)}</option>`).join(''); });
  f.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.side) { form.side = b.dataset.side; sync(); }
    if (b.dataset.q) { f.qty.value = b.dataset.q; sync(); }
  });
  f.onsubmit = e => {
    e.preventDefault(); msg.innerHTML = '';
    try {
      const o = B.placeOrder(s, book, form, byCode, market);
      toast(`已送出：${o.side === 'buy' ? '買進' : '賣出'} ${byCode.get(o.code).name || o.code} ${shares(o.qty)}`); again();
    } catch (err) { msg.innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
  };
  root.onclick = async e => {
    swap(e);
    const b = e.target.closest('button'), row = e.target.closest('tr[data-code]');
    if (b?.dataset.share) location.hash = shareHref('paper', b.dataset.share);
    else if (b?.dataset.cancel) { B.cancelOrder(s, b.dataset.cancel, market); again(); } else if (b?.dataset.sell) {
      form = { ...form, side: 'sell', code: b.dataset.sell, qty: book.pos.get(b.dataset.sell).qty }; f.code.value = form.code; f.qty.value = form.qty; sync(); f.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else if (b?.dataset.a === 'csv') {
      downloadCSV(us() ? '模擬交易-美股.csv' : '模擬交易.csv', B.csvRows(s, byCode));
    } else if (b?.dataset.a === 'reset') {
      const v = await dialog({ title: '重新開始', ok: '清掉重來', body: `<p>目前的 ${s.orders.length} 筆委託和損益都會清掉，不能復原。要留的話先匯出紀錄。</p><label class="dlg-row">本金 <input name="cash" type="number" min="${limits()[0]}" max="${limits()[1]}" step="${us() ? 100 : 1000}" value="${s.cash}" required></label><label class="dlg-row">${rate(us() ? s.fee : s.discount)}</label>`, collect: x => ({ cash: x.cash.value, disc: x.disc.value }) });
      if (v) { B.start(v.cash, v.disc, market); again(); }
    } else if (row && !b) location.hash = stockHref(row.dataset.code);
  };
}
