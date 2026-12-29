// 個股頁的下單面板（右邊）和線圖下面的表。跟模擬交易頁的「自己下單」是同一本帳：帳本在 paperBook.js，撮合規則在 paper.js。
import * as P from '../paper.js';
import * as B from '../paperBook.js';
import { fmt, lots as n0, signed as sg, pct as pc } from '../format.js';
import { esc, cls } from './html.js';
import { toast } from './widgets.js';
import { instiTable, marginTable } from './detailsView.js';

const shares = q => (q % P.LOT === 0 ? `${(q / P.LOT).toLocaleString()} 張` : `${q.toLocaleString()} 股`);
const DESK = [['insti', '三大法人'], ['margin', '融資融券'], ['wait', '委託'], ['pos', '庫存']];
let form = { side: 'buy', type: 'open', code: '', qty: 1000, limit: '' }, tab = null, last = null, seq = 0;

/** trade：右邊的面板，desk：線圖下面的表。ctx：{ doc, byCode, day, loadStock, exdiv } */
export async function drawTrade(trade, desk, ctx) {
  const my = ++seq, s = B.load(), { doc, byCode } = ctx, again = () => drawTrade(trade, desk, ctx);
  if (form.code !== doc.code) form = { ...form, code: doc.code, qty: 1000, limit: byCode.get(doc.code)?.close ?? '' };
  if (!s) { last = null; startForm(trade, again); drawDesk(desk, ctx, again); return; }
  if (!last) trade.innerHTML = '<h3>模擬下單</h3><p class="muted">計算中…</p>';
  drawDesk(desk, ctx, again);
  let r;
  try { r = await B.run(s, ctx); } catch (err) { if (my === seq) trade.innerHTML = `<h3>模擬下單</h3><p class="muted">模擬交易讀取失敗：${esc(err.message)}</p>`; return; }
  if (my !== seq) return;
  last = { r, sum: B.summary(r, ctx.day) };
  orderForm(trade, ctx, again); drawDesk(desk, ctx, again);
}

function startForm(el, again) {
  delete el.dataset.code;
  el.innerHTML = `<h3>模擬下單</h3><p class="muted small">用假錢練習買賣，成交價是真實的盤後行情，最快下一個交易日成交。</p>
    <form autocomplete="off"><label class="field">本金<input name="cash" type="number" min="${P.LIMITS.cash[0]}" max="${P.LIMITS.cash[1]}" step="1000" value="1000000" required><b>元</b></label>
      <label class="field">手續費打折<input name="disc" type="number" min="0" max="100" value="60" required><b>%</b></label><button class="send start" data-hook="quick-start">開始模擬交易</button></form>`;
  el.querySelector('form').onsubmit = e => { e.preventDefault(); const f = e.target; try { B.start(f.cash.value, f.disc.value); again(); } catch (err) { toast(err.message, true); } };
}

function orderForm(el, ctx, again) {
  const { r } = last, { doc, byCode } = ctx, x = byCode.get(doc.code);
  if (el.dataset.code !== doc.code || !el.querySelector('[data-hook="quick-form"]')) {
    el.dataset.code = doc.code;
    el.innerHTML = `<h3>模擬下單 <small>假錢，不會真的買賣</small></h3><form data-hook="quick-form" autocomplete="off">
      <div class="bs"><button type="button" class="buy" data-side="buy" data-hook="quick-buy">買進</button><button type="button" class="sell" data-side="sell" data-hook="quick-sell">賣出</button></div>
      <div class="line-tabs">${Object.entries(P.TYPES).map(([k, t]) => `<button type="button" data-type="${k}" data-hook="quick-type-${k}">${t}</button>`).join('')}</div>
      <div class="kv1"><span data-k="have"></span><b data-v="have"></b></div>
      <label class="field" data-limit>價格<input name="limit" type="number" min="0" step="any"><b>元</b></label>
      <label class="field">數量<input name="qty" type="number" min="1" step="1" required><b>股</b></label>
      <input type="range" name="part" min="0" max="100" step="5" value="0" aria-label="用可買賣數量的幾成"><div class="ticks">${[0, 25, 50, 75, 100].map(v => `<button type="button" data-part="${v}">${v}%</button>`).join('')}</div>
      <div class="kv1"><span>手續費和稅</span><b data-v="fee"></b></div><div class="kv1"><span data-k="total"></span><b data-v="total"></b></div>
      <div class="side-note" data-v="warn"></div><div class="form-msg" role="alert"></div><button class="send" data-hook="quick-send"></button></form>`;
  }
  const f = el.querySelector('form'), msg = f.querySelector('.form-msg'), put = (k, v) => { f.querySelector(`[data-v="${k}"]`).textContent = v; }, name = (k, v) => { f.querySelector(`[data-k="${k}"]`).textContent = v; };
  if (document.activeElement !== f.qty) f.qty.value = form.qty;
  if (document.activeElement !== f.limit) f.limit.value = form.limit;
  const sync = () => {
    Object.assign(form, { qty: f.qty.value, limit: f.limit.value });
    const buy = form.side === 'buy', { have, est } = B.estimate(r.state, r.book, form, x);
    f.querySelectorAll('[data-side]').forEach(b => { const on = b.dataset.side === form.side; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    f.querySelectorAll('[data-type]').forEach(b => { const on = b.dataset.type === form.type; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    f.querySelector('[data-limit]').hidden = form.type !== 'limit';
    name('have', buy ? '可用現金' : '庫存'); put('have', buy ? `${n0(r.book.cash)} 元` : shares(have));
    put('fee', est ? `${n0(est.fee + est.tax)} 元` : '—'); name('total', buy ? '約付' : '約拿'); put('total', est ? `${n0(est.total)} 元` : '—');
    put('warn', est?.short ? '現金可能不夠，輪到成交時不夠就會取消。' : est?.tooBig ? '超過當天成交量的一成，真實市場很難用這個價格成交。' : '最快下一個交易日成交，金額用最新收盤價或限價估算。');
    const send = f.querySelector('.send'); send.textContent = `${buy ? '買進' : '賣出'} ${doc.name}`; send.classList.toggle('sell', !buy);
  };
  const part = v => { f.part.value = v; f.qty.value = form.qty = B.portion(B.estimate(r.state, r.book, form, x).max, Number(v)) || ''; sync(); };
  sync();
  f.oninput = e => { if (e.target === f.part) part(f.part.value); else sync(); };
  f.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.side) { form.side = b.dataset.side; f.part.value = 0; sync(); }
    if (b.dataset.type) { form.type = b.dataset.type; sync(); }
    if (b.dataset.part) part(b.dataset.part);
  };
  f.onsubmit = e => {
    e.preventDefault(); msg.innerHTML = '';
    try {
      const o = B.placeOrder(r.state, r.book, form, byCode);
      toast(`已送出：${o.side === 'buy' ? '買進' : '賣出'} ${doc.name} ${shares(o.qty)}`); tab = 'wait'; again();
    } catch (err) { msg.innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
  };
}

function drawDesk(el, ctx, again) {
  const { doc, byCode } = ctx, on = tab || (doc.insti?.length ? 'insti' : 'margin'), snap = byCode.get(doc.code), name = c => byCode.get(c)?.name || c, sum = last?.sum, count = { wait: sum?.wait.length, pos: sum?.pos.length };
  const none = t => `<div class="side-note">${t}</div>`, side = o => `<b class="side-tag ${o.side === 'buy' ? 'up' : 'down'}">${o.side === 'buy' ? '買進' : '賣出'}</b>`;
  const BODY = {
    insti: () => instiTable(doc, snap), margin: () => marginTable(doc, snap),
    wait: () => (sum?.wait.length ? `<table class="mini"><thead><tr><th>股票</th><th>買賣</th><th>數量</th><th>價格</th><th></th></tr></thead><tbody>${sum.wait.map(o => `<tr data-hook="quick-wait" data-code="${esc(o.code)}"><td>${esc(o.code)} ${esc(name(o.code))}</td><td>${side(o)}</td><td>${shares(o.qty)}</td><td>${o.type === 'limit' ? `限價 ${fmt(o.limit)}` : P.TYPES[o.type]}</td><td><button type="button" class="btn sm" data-cancel="${esc(o.id)}" data-hook="quick-cancel">取消</button></td></tr>`).join('')}</tbody></table>` : none('沒有等待中的委託。')),
    pos: () => (sum?.pos.length ? `<table class="mini"><thead><tr><th>股票</th><th>數量</th><th>成本</th><th>現價</th><th>市值</th><th>損益</th><th>報酬</th></tr></thead><tbody>${sum.pos.map(p => `<tr data-hook="quick-pos" data-code="${esc(p.c)}"><td>${esc(p.c)} ${esc(name(p.c))}</td><td>${shares(p.p.qty)}</td><td>${fmt(p.p.cost / p.p.qty)}</td><td>${fmt(p.px)}</td><td>${n0(p.mv)}</td><td class="${cls(p.pl)}">${sg(p.pl)}</td><td class="${cls(p.pl)}">${pc(p.pct)}</td></tr>`).join('')}</tbody></table>` : none('還沒有模擬庫存。')),
  };
  el.innerHTML = `<div class="line-tabs">${DESK.map(([k, t]) => `<button type="button" data-desk="${k}" data-hook="desk-${k}" class="${k === on ? 'active' : ''}" aria-pressed="${k === on}">${t}${count[k] ? ` ${count[k]}` : ''}</button>`).join('')}</div><div class="desk-body">${BODY[on]()}</div>`;
  el.onclick = e => {
    const b = e.target.closest('button'), row = e.target.closest('tr[data-code]');
    if (b?.dataset.desk) { tab = b.dataset.desk; drawDesk(el, ctx, again); } else if (b?.dataset.cancel) { B.cancelOrder(last.r.state, b.dataset.cancel); again(); } else if (row) location.hash = `#/chart/${row.dataset.code}`;
  };
}
