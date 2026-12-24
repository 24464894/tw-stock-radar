// 模擬交易頁。計算在 paper.js，這裡只管讀資料、存檔和畫面。
import { esc } from './screener.js';
import { PAL, cls, fmt } from './studies.js';
import { KChart } from './kchart.js';
import { dialog, toast, downloadCSV } from './ui.js';
import * as P from './paper.js';
import * as userdata from './userdata.js';

const KEY = 'main', BENCH = '0050';
const n0 = v => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString());
const sg = v => `${v > 0 ? '+' : ''}${n0(v)}`, pc = v => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const shares = q => (q % P.LOT === 0 ? `${(q / P.LOT).toLocaleString()} 張` : `${q.toLocaleString()} 股`);
let chart = null, form = { side: 'buy', type: 'open', code: '', qty: 1000, limit: '' }, drawing = 0;
export const destroyPaper = () => { chart?.destroy(); chart = null; };

export const load = () => { const s = userdata.get('paper', KEY); return s ? P.clean(s) : null; };
function save(s) {
  const slim = { ...s, orders: s.orders.map(({ pl, plPct, ...o }) => o) };
  userdata.set('paper', KEY, slim, { silent: true });
}

/** 讀需要的個股資料，把該成交的成交、存檔 */
async function run(s, { loadStock, exdiv }) {
  const codes = [...new Set([BENCH, ...s.orders.filter(o => o.st === 'done' || o.st === 'wait').map(o => o.code)])], docs = new Map(), bad = [];
  for (let i = 0; i < codes.length; i += 8) await Promise.all(codes.slice(i, i + 8).map(async c => { try { docs.set(c, await loadStock(c)); } catch { bad.push(c); } }));
  const r = P.settle(s, docs, await exdiv());
  if (r.changed && !bad.length) save(r.state);     // 有資料讀不到時先不存，免得把沒算到的當成事實
  return { ...r, docs, bad };
}

const wizard = root => {
  root.innerHTML = `<div class="wrap"><div class="page-head"><div><h2>模擬交易</h2><p>用假錢練習買賣，成交價是真實的盤後行情。</p></div></div>
    <div class="card center"><h3>先決定要用多少本金</h3><form class="form inline narrow"><label>本金（元）<input name="cash" type="number" min="${P.LIMITS.cash[0]}" max="${P.LIMITS.cash[1]}" step="1000" value="1000000" required></label><label>手續費幾折（60 = 6 折）<input name="disc" type="number" min="0" max="100" value="60" required></label><button class="btn primary" data-hook="paper-start">開始</button></form>
      <ul class="muted rules"><li>下單後，最快在下一個交易日成交，不能用已經知道的價格買。</li><li>手續費、證交稅、除權息都會算進去。</li><li>${userdata.syncStatus('paper') === 'cloud' ? '紀錄存在你的帳號。' : '紀錄存在這台裝置的瀏覽器。'}</li></ul></div></div>`;
};

export async function renderPaper(root, ctx) {
  const { byCode, find, snapshot, code } = ctx, my = ++drawing;
  if (code && byCode.has(code)) form = { ...form, code, side: 'buy' };
  const again = () => { if (!root.hidden) renderPaper(root, { ...ctx, code: null }); };
  const s0 = load();
  if (!s0) {
    destroyPaper(); wizard(root);
    root.querySelector('form').onsubmit = e => { e.preventDefault(); const f = e.target; try { save(P.fresh(Number(f.cash.value), Number(f.disc.value))); again(); } catch (err) { toast(err.message, true); } };
    return;
  }
  if (!root.querySelector('.paper')) root.innerHTML = '<div class="wrap"><p class="muted">計算中…</p></div>';
  const r = await run(s0, ctx);
  if (my !== drawing) return;
  destroyPaper();
  const { state: s, book, curve, equity } = r, wait = s.orders.filter(o => o.st === 'wait'), name = c => byCode.get(c)?.name || c;
  const ret = (equity / s.cash - 1) * 100, trades = book.wins + book.losses, dd = P.drawdown(curve);
  const pos = [...book.pos].map(([c, p]) => { const px = r.prices.get(c) ?? p.cost / p.qty, mv = px * p.qty, pl = mv - p.cost; return { c, p, px, mv, pl, pct: (pl / p.cost) * 100, stale: r.docs.get(c)?.bars.at(-1)[0] < snapshot.date }; }).sort((a, b) => b.mv - a.mv);
  const float = pos.reduce((a, x) => a + x.pl, 0);
  const bench = r.docs.get(BENCH), bm = bench && new Map(bench.bars.map(b => [b[0], b[4]])), b0 = curve.length && bm ? bm.get(curve[0][0]) : null, bLine = curve.map(c => (b0 && bm.has(c[0]) ? bm.get(c[0]) / b0 * s.cash : null)), bLast = bLine.at(-1);
  const hist = [...s.orders.filter(o => o.st !== 'wait').map(o => ({ d: o.d || new Date(o.at + 8 * 3600e3).toISOString().slice(0, 10), o })), ...s.divs.map(v => ({ d: v.d, v }))].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  const tile = (k, v, sub, c = '') => `<div class="tile"><em>${k}</em><b class="${c}">${v}</b><span>${sub}</span></div>`;
  const sync = userdata.syncStatus('paper');
  root.innerHTML = `<div class="wrap paper" data-hook="paper-book" data-equity="${Math.round(equity)}" data-cash="${Math.round(book.cash)}"><div class="page-head"><div><h2>模擬交易</h2><p>${esc(new Date(s.at + 8 * 3600e3).toISOString().slice(0, 10))} 開始，本金 ${n0(s.cash)} 元，算到 ${esc(snapshot.date)} 收盤。${sync === 'cloud' ? '存在你的帳號。' : '存在這台裝置。'}</p></div>
      <div class="head-act"><button class="btn" data-a="csv" data-hook="paper-csv">匯出紀錄</button><button class="btn" data-a="reset" data-hook="paper-reset">重新開始</button></div></div>
    ${r.bad.length ? `<div class="note">這些股票讀不到資料，損益可能不準：${r.bad.map(esc).join('、')}</div>` : ''}
    <section class="tiles">${tile('總資產', `${n0(equity)}<small> 元</small>`, `現金 ${n0(book.cash)}`)}${tile('報酬率', pc(ret), bLast ? `同期 0050 ${pc((bLast / s.cash - 1) * 100)}（不含息）` : '含手續費、稅和股利', cls(ret))}${tile('未實現損益', sg(float), `已實現 ${sg(book.realized)}　股利 ${n0(book.dividends)}`, cls(float))}${tile('勝率', trades ? `${Math.round(book.wins / trades * 100)}%` : '—', `賣出 ${trades} 次　最大跌幅 ${dd.toFixed(1)}%`)}</section>
    <div class="paper-grid"><div>
      <div class="card"><h3>總資產走勢</h3>${curve.length > 1 ? '<div class="equity"></div>' : '<p class="muted">下一個交易日收盤後就會開始畫。</p>'}</div>
      <div class="card flush"><header><h3>庫存 <small class="muted">${pos.length} 檔</small></h3></header>${pos.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>股票</th><th></th><th>數量</th><th>成本均價</th><th>現價</th><th>市值</th><th>損益</th><th>報酬</th><th></th></tr></thead><tbody>${pos.map(x => `<tr data-hook="paper-pos" data-code="${esc(x.c)}"><td><b>${esc(x.c)}</b></td><td>${esc(name(x.c))}${x.stale ? '<span class="tag warn">最近沒有交易</span>' : ''}</td><td>${shares(x.p.qty)}</td><td>${fmt(x.p.cost / x.p.qty)}</td><td>${fmt(x.px)}</td><td>${n0(x.mv)}</td><td class="${cls(x.pl)}">${sg(x.pl)}</td><td class="${cls(x.pl)}">${pc(x.pct)}</td><td><button class="btn sm" data-hook="paper-sell" data-sell="${esc(x.c)}">賣出</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad-x">還沒有庫存。</p>'}</div>
      <div class="card flush"><header><h3>等待成交 <small class="muted">${wait.length} 筆</small></h3></header>${wait.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>股票</th><th></th><th>買賣</th><th>數量</th><th>價格</th><th></th></tr></thead><tbody>${wait.map(o => `<tr data-hook="paper-wait" data-code="${esc(o.code)}"><td><b>${esc(o.code)}</b></td><td>${esc(name(o.code))}</td><td class="${o.side === 'buy' ? 'up' : 'down'}">${o.side === 'buy' ? '買進' : '賣出'}</td><td>${shares(o.qty)}</td><td>${o.type === 'limit' ? `限價 ${fmt(o.limit)}` : P.TYPES[o.type]}</td><td><button class="btn sm" data-hook="paper-cancel" data-cancel="${esc(o.id)}">取消</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad-x">沒有等待中的委託。</p>'}</div>
      <div class="card flush"><header><h3>紀錄</h3></header>${hist.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>日期</th><th>股票</th><th>內容</th><th>數量</th><th>成交價</th><th>費用</th><th>損益</th></tr></thead><tbody>${hist.slice(0, 100).map(({ d, o, v }) => (v
        ? `<tr data-hook="paper-log" data-code="${esc(v.code)}"><td>${esc(d)}</td><td>${esc(v.code)} ${esc(name(v.code))}</td><td>除權息</td><td>${v.shares ? `+${shares(v.shares)}` : ''}</td><td></td><td></td><td class="up">${v.cash ? `股利 ${n0(v.cash)}` : ''}</td></tr>`
        : `<tr data-hook="paper-log" data-code="${esc(o.code)}"><td>${esc(d)}</td><td>${esc(o.code)} ${esc(name(o.code))}</td><td>${o.side === 'buy' ? '買進' : '賣出'}${o.st === 'cancel' ? '（已取消）' : o.st === 'miss' ? '（沒成交）' : ''}${o.note ? `<small class="muted"> ${esc(o.note)}</small>` : ''}</td><td>${shares(o.qty)}</td><td>${o.st === 'done' ? fmt(o.px) : ''}</td><td>${o.st === 'done' ? n0(o.fee + o.tax) : ''}</td><td class="${cls(o.pl)}">${o.st === 'done' && o.side === 'sell' && o.pl !== undefined ? `${sg(o.pl)}（${pc(o.plPct)}）` : ''}</td></tr>`)).join('')}</tbody></table></div>${hist.length > 100 ? '<p class="muted small pad-x">只列最近 100 筆，全部的在「匯出紀錄」。</p>' : ''}` : '<p class="muted pad-x">還沒有交易過。</p>'}</div>
    </div>
    <div><div class="card order"><h3>下單</h3><form data-hook="paper-form" class="form" autocomplete="off">
        <div class="seg wide"><button type="button" data-side="buy" data-hook="paper-side-buy">買進</button><button type="button" data-side="sell" data-hook="paper-side-sell">賣出</button></div>
        <label>股票<input name="code" list="pp-codes" placeholder="代號，例如 2330" value="${esc(form.code)}" required><datalist id="pp-codes"></datalist></label><div class="side-note" id="pp-quote"></div>
        <label>怎麼成交<select name="type">${Object.entries({ open: '下一個交易日的開盤價', close: '下一個交易日的收盤價', limit: '限價，碰到才成交' }).map(([k, t]) => `<option value="${k}" ${k === form.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label data-limit>限價<input name="limit" type="number" step="any" min="0.01" value="${esc(form.limit)}"></label>
        <label>股數（1 張 = 1000 股）<input name="qty" type="number" min="1" step="1" value="${esc(form.qty)}" required></label><div class="chips tight" id="pp-quick"></div>
        <div class="side-note" id="pp-est"></div><div class="form-msg" role="alert"></div><button class="btn primary" data-hook="paper-send">送出委託</button></form></div>
      <div class="note">開盤價和限價單要在當天 9 點前下，收盤價單要在下午 1 點 25 分前下，之後下的單算到再下一個交易日。沒成交的會一直等。整天鎖漲停買不到，鎖跌停賣不掉。限價單只看當天最高、最低價有沒有碰到，真實市場不一定買得到。</div></div></div></div>`;

  if (curve.length > 1) {
    const el = root.querySelector('.equity'), n = curve.length, eq = curve.map(c => c[1]), it = (c, t, v) => `<span class="lg-item"><i style="background:${c}"></i>${t}<b>${v}</b></span>`;
    chart = new KChart(el);
    chart.setData(curve.map(([d, v]) => [d, v, v, v, v, 0]), [{ key: 'main', series: [{ type: 'line', values: bLine, color: PAL[0], width: 1.5, connect: true }, { type: 'line', values: eq, color: PAL[3], width: 2.2 }], lastTag: () => ({ value: eq[n - 1], color: '#8a6310' }), fmt: v => `${(v / 1e4).toFixed(1)}萬`,
      legend: i => `<div class="lg-row">${it(PAL[3], '我的總資產', n0(eq[i]))}${it(PAL[0], '全部買 0050', n0(bLine[i]))}<span class="lg-muted">${esc(curve[i][0])}</span></div>` }]);
  }
  bind(root, { s, book, r, byCode, find, again });
}

function bind(root, { s, book, byCode, find, again }) {
  const f = root.querySelector('.order form'), q = x => root.querySelector(x), msg = f.querySelector('.form-msg');
  const sync = () => {
    Object.assign(form, { code: f.code.value.trim().toUpperCase(), type: f.type.value, qty: f.qty.value, limit: f.limit.value });
    f.querySelectorAll('[data-side]').forEach(b => b.classList.toggle('active', b.dataset.side === form.side));
    f.querySelector('[data-limit]').hidden = form.type !== 'limit';
    const x = byCode.get(form.code), have = book.pos.get(form.code)?.qty || 0;
    q('#pp-quote').textContent = x ? `${x.name}　最新收盤 ${x.close}${have ? `　庫存 ${shares(have)}` : ''}` : '';
    const px = form.type === 'limit' && Number(form.limit) > 0 ? Number(form.limit) : x?.close, qty = Math.floor(Number(form.qty));
    const max = px ? Math.floor(book.cash / (px * (1 + P.FEE * s.discount / 100))) : 0, quick = form.side === 'buy' ? [[1000, '1 張'], [5000, '5 張'], [Math.floor(max * 0.25), '現金 1/4'], [max, '全部現金']] : [[Math.floor(have / 2), '一半'], [have, '全部']];
    q('#pp-quick').innerHTML = x ? quick.filter(([v]) => v > 0).map(([v, t]) => `<button type="button" class="chip-btn" data-q="${v}">${t}</button>`).join('') : '';
    if (x && qty > 0) {
      const c = P.costs(form.side, form.code, qty, px, s.discount), amt = qty * px, vol = x.volume * 1000;
      q('#pp-est').innerHTML = `用 ${px} 元估算：${form.side === 'buy' ? `約付 ${n0(amt + c.fee)} 元（手續費 ${n0(c.fee)}）` : `約拿 ${n0(amt - c.fee - c.tax)} 元（手續費 ${n0(c.fee)}、稅 ${n0(c.tax)}）`}${vol && qty > vol * 0.1 ? '<br><span class="warn-text">超過當天成交量的一成，真實市場很難用這個價格成交。</span>' : ''}${form.side === 'buy' && amt + c.fee > book.cash ? '<br><span class="warn-text">現金可能不夠，輪到成交時不夠就會取消。</span>' : ''}`;
    } else q('#pp-est').textContent = '';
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
      const o = P.makeOrder(s, book, form, byCode);
      save({ ...s, orders: [...s.orders, o] });
      toast(`已送出：${o.side === 'buy' ? '買進' : '賣出'} ${byCode.get(o.code).name} ${shares(o.qty)}`); again();
    } catch (err) { msg.innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
  };
  root.onclick = async e => {
    const b = e.target.closest('button'), row = e.target.closest('tr[data-code]');
    if (b?.dataset.cancel) { save({ ...s, orders: s.orders.map(o => (o.id === b.dataset.cancel ? { ...o, st: 'cancel' } : o)) }); again(); } else if (b?.dataset.sell) {
      form = { ...form, side: 'sell', code: b.dataset.sell, qty: book.pos.get(b.dataset.sell).qty }; f.code.value = form.code; f.qty.value = form.qty; sync(); f.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else if (b?.dataset.a === 'csv') {
      downloadCSV('模擬交易.csv', [['日期', '代號', '名稱', '內容', '股數', '成交價', '手續費', '證交稅', '損益', '備註'],
        ...s.orders.map(o => [o.d || '', o.code, byCode.get(o.code)?.name || '', `${o.side === 'buy' ? '買進' : '賣出'}${{ wait: '（等待中）', cancel: '（取消）', miss: '（沒成交）' }[o.st] || ''}`, o.qty, o.px ?? null, o.fee ?? null, o.tax ?? null, o.pl ?? null, o.note || '']),
        ...s.divs.map(d => [d.d, d.code, byCode.get(d.code)?.name || '', '除權息', d.shares || null, null, null, null, d.cash, ''])]);
    } else if (b?.dataset.a === 'reset') {
      const v = await dialog({ title: '重新開始', ok: '清掉重來', body: `<p>目前的 ${s.orders.length} 筆委託和損益都會清掉，不能復原。要留的話先匯出紀錄。</p><label class="dlg-row">本金 <input name="cash" type="number" min="${P.LIMITS.cash[0]}" max="${P.LIMITS.cash[1]}" step="1000" value="${s.cash}" required></label><label class="dlg-row">手續費幾折 <input name="disc" type="number" min="0" max="100" value="${s.discount}" required></label>`, collect: x => ({ cash: Number(x.cash.value), disc: Number(x.disc.value) }) });
      if (v) { save(P.fresh(v.cash, v.disc)); again(); }
    } else if (row && !b) location.hash = `#/chart/${row.dataset.code}`;
  };
}
