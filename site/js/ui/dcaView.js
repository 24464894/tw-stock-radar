// 定期定額試算頁的畫面。計算在 dca.js。
// 用過去股價算要多年日 K，所以跟季節性一樣，由瀏覽器直接向 FinMind 查（要接上使用者自己的 token）。沒接的人可以自己填年報酬率試算。
import { prices, usPrices, backtest, assume, take, LIMITS, US_FEE } from '../dca.js';
import { rates } from '../fx.js';
import { dashSymbol } from '../us.js';
import { isUs } from '../stockPages.js';
import { finSource, ownSource } from '../adjust.js';
import * as longHistory from '../longHistory.js';
import { PAL } from '../colors.js';
import { has } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { lineChart } from './strategy/lineChart.js';
import { askLong, aboutLong, openLabel, finmindCredit } from './longDialog.js';
import { stockLinks, starButton, alertButton } from './stockNav.js';

// 換一檔股票時，填過的數字留著。mode：past 用過去股價，rate 自己填報酬率；null 是還沒選，有接 token 就用過去股價
const st = { amount: '5000', years: '10', day: '6', rate: '5', mode: null };
const QUICK = { amount: [1000, 3000, 5000, 10000], years: [3, 5, 10, 20] };
const n0 = v => (Math.round(v) || 0).toLocaleString(), sg = v => `${Math.round(v) > 0 ? '+' : ''}${n0(v)}`;
const pc = v => { if (!has(v)) return '—'; const r = Math.round(v * 10) / 10 || 0; return `${r > 0 ? '+' : ''}${r.toLocaleString(undefined, { minimumFractionDigits: 1 })}%`; };
const axis = v => (Math.abs(v) >= 1e8 ? `${+(v / 1e8).toFixed(2)}億` : Math.abs(v) >= 1e4 ? `${+(v / 1e4).toFixed(1)}萬` : n0(v));
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });

/** ctx: { code, name, byCode, find, loadStock, refs, fx, others: [{ code, name }] } */
export async function renderDca(root, x) {
  const { code, byCode, others, find } = x, s = { name: x.name }, us = isUs(code), token = root.token = {}, alive = () => root.token === token;
  document.title = `${s.name === code ? '' : `${s.name} `}${code} 定期定額試算 · 尋牛 TradeNiu`;
  const linked = await longHistory.isOn(true);
  if (!alive()) return;
  const quick = (k, text) => `<span class="chips tight">${QUICK[k].map(v => `<button type="button" class="chip-btn" data-quick="${k}" data-v="${v}" data-hook="dca-${k}-${v}">${text(v)}</button>`).join('')}</span>`;
  const box = (k, label, unit, more = '') => `<label class="dca-in">${label}<span><input name="${k}" type="number" inputmode="${k === 'rate' ? 'text' : 'numeric'}" min="${LIMITS[k][0]}" max="${LIMITS[k][1]}" step="${k === 'rate' ? 'any' : 1}" value="${esc(st[k])}" data-hook="dca-${k}"><i>${unit}</i></span></label>${more}`;
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div class="with-logo">${logo(code, s.name, 'lg')}<div><h2>${s.name === code ? esc(code) : `${esc(s.name)} <small class="muted">${esc(code)}</small>`}</h2><p>定期定額試算：每個月固定買一點，會變成多少</p></div></div>
      <div class="head-act">${starButton(byCode, code)}${alertButton(code)}${stockLinks(code, 'dca')}</div></div>
    <div class="chips" data-hook="dca-others">${others.filter(o => o.code !== code).map(o => `<a class="chip-btn" href="#/dca/${esc(o.code)}">${esc(o.name)}</a>`).join('')}</div>
    <div class="card" data-hook="dca-body" data-code="${esc(code)}">
      <div class="seg dca-mode" role="group" aria-label="怎麼算"><button type="button" data-mode="past" data-hook="dca-mode-past">用過去的股價</button><button type="button" data-mode="rate" data-hook="dca-mode-rate">自己填報酬率</button></div>
      <form class="dca-form" novalidate>
        <div><label class="dca-in">股票<span><input name="code" list="dca-codes" value="${esc(code)}" autocomplete="off" spellcheck="false" data-hook="dca-code"></span></label><datalist id="dca-codes"></datalist></div>
        <div>${box('amount', us ? '每個月買多少（台幣）' : '每個月買多少', '元', quick('amount', v => v.toLocaleString()))}</div>
        <div>${box('years', '買幾年', '年', quick('years', v => `${v} 年`))}</div>
        <div data-for="past"><label class="dca-in">每個月幾號買<span><select name="day" data-hook="dca-day">${Array.from({ length: LIMITS.day[1] }, (_, i) => `<option value="${i + 1}"${String(i + 1) === st.day ? ' selected' : ''}>${i + 1} 號</option>`).join('')}</select></span></label></div>
        <div data-for="rate">${box('rate', '假設每年報酬率', '%')}</div>
      </form></div>
    <div data-hook="dca-result"></div></div>`;
  const form = root.querySelector('form'), out = root.querySelector('[data-hook=dca-result]');
  let hist = null;             // 這一檔的股價，載一次就好，改金額和年數不用再查

  const mode = () => st.mode ?? (linked ? 'past' : 'rate');
  const draw = () => {
    const m = mode();
    root.querySelectorAll('[data-mode]').forEach(b => { const on = b.dataset.mode === m; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    root.querySelectorAll('[data-for]').forEach(e => { e.hidden = e.dataset.for !== m; });
    root.querySelectorAll('[data-quick]').forEach(b => b.classList.toggle('on', st[b.dataset.quick] === b.dataset.v));
    const v = Object.fromEntries(['amount', 'years', 'day', 'rate'].map(k => [k, take(k, st[k])]));
    const bad = ['amount', 'years', m === 'rate' ? 'rate' : 'day'].find(k => v[k] === null);
    if (bad) { out.innerHTML = `<div class="card center"><p class="warn-text" data-hook="dca-bad" data-k="${bad}">${{ amount: `每個月的金額請填 ${n0(LIMITS.amount[0])} 到 ${n0(LIMITS.amount[1])} 的整數`, years: `年數請填 ${LIMITS.years[0]} 到 ${LIMITS.years[1]} 的整數`, rate: `報酬率請填 ${LIMITS.rate[0]} 到 ${LIMITS.rate[1]}`, day: '請選每個月幾號買' }[bad]}。</p></div>`; return; }
    if (m === 'rate') drawRate(v); else if (!linked) out.innerHTML = connect(true); else if (hist) drawPast(v); else load();
  };
  const connect = big => `<div class="card${big ? ' center' : ' dca-more'}"><div><h3>想看${esc(s.name)}以前真的這樣買會怎樣？</h3><p class="muted">${us ? '本站自己的美股股價只有最近幾天，不夠算。' : '本站自己的股價只有最近幾個月，不夠算。'}接上你自己的 FinMind token（免費註冊就有），你的瀏覽器就能直接查這一檔多年的股價和股利，馬上算給你看。</p></div><button type="button" class="btn primary" data-connect data-hook="dca-open-long">${openLabel()}</button></div>`;

  async function load() {
    out.innerHTML = '<div class="card"><p class="muted" data-hook="dca-loading">載入多年股價…</p></div>';
    try {
      if (us) {
        const symbol = dashSymbol(code); if (!symbol) throw new Error(`FinMind 查不了 ${code} 這種代號`);
        const [bars, doc] = await Promise.all([longHistory.getUs(symbol), x.fx()]), fx = rates(doc);
        if (!fx.now) throw new Error('匯率沒載入，算不出台幣');
        hist = { ...usPrices(bars, fx), fx };
      } else { const [doc, acts, refs] = await Promise.all([x.loadStock(code).then(longHistory.extend), longHistory.getActs(code), x.refs()]);
      hist = prices(doc.bars, [finSource(acts), ownSource(refs, code, doc.market)]); }
    } catch (err) {
      if (!alive() || mode() !== 'past') return;
      out.innerHTML = `<div class="card center" data-hook="dca-error"><h3>多年股價沒載入</h3><p class="muted">${esc(err.message)}。</p><button type="button" class="btn" data-retry data-hook="dca-retry">再試一次</button>${longHistory.needsToken(err) ? ' <button type="button" class="btn" data-change data-hook="dca-change">換一個 token</button>' : ''}</div>`;
      return;
    }
    if (alive()) draw();
  }

  const big = r => `<b class="${cls(Math.round(r.profit))}">${n0(r.value)}</b>`;
  function drawPast(v) {
    const r = backtest(hist.days, us ? { ...v, fee: US_FEE } : v), stop = hist.stop;
    if (!r) { out.innerHTML = '<div class="card center" data-hook="dca-none"><h3>還沒有可以算的月份</h3><p class="muted">這檔能用的股價太短，還沒遇到你選的買進日。</p></div>'; return; }
    const why = !r.short ? '' : `<p class="warn-text" data-hook="dca-short">不到 ${v.years} 年：這檔可以算的股價從 ${esc(hist.days[0][0])} 開始${stop?.fx ? '，更早的匯率查不到' : stop && !stop.early ? '，更早的除權息或減資查不到參考價，不拿不準的數字湊' : ''}。</p>`;
    const cost = us ? hist.fx.at(r.from) : null;
    show(r, {
      say: `每個月 ${v.day} 號買 <b>${n0(v.amount)}</b> 元的${esc(s.name)}，從 ${esc(r.from)} 買到現在，一共 <b>${r.n}</b> 次。投入 <b>${n0(r.paid)}</b> 元，現在值 ${big(r)} 元。`, why,
      now: ['現在值', `算到 ${esc(r.to)} 收盤`], last: ['年化報酬率', pc(r.year), r.year === null ? '不到一年，不換算' : '把每次買進的時間算進去', cls(r.year ?? 0)],
      extra: `<div class="dca-facts">${us ? `<p data-hook="dca-fx">匯率：第一次買的時候 1 美元換 <b>${cost}</b> 元，現在是 <b>${hist.fx.now[1]}</b> 元，漲跌都算在裡面。</p>` : ''}<p data-hook="dca-worst" data-ret="${r.worst.ret.toFixed(4)}">帳面最難看的時候是 ${esc(r.worst.date)}，報酬率 <b>${pc(r.worst.ret)}</b>。</p>${hist.noDiv ? '<p data-hook="dca-nodiv">這檔的股利查不出來，所以都沒有算股利。</p>' : `<p data-hook="dca-plain" data-n="${Math.round(r.plain)}">不算股利的話，現在值 <b>${n0(r.plain)}</b> 元，股利再買進差了 <b>${n0(r.value - r.plain)}</b> 元。</p>`}</div>`,
      head: '年度', year: y => y.year,
      note: us ? `每個月用同樣的台幣，照那天的匯率換成美元，用收盤價買；沒開盤就買下一個有成交的日子。匯率是中央銀行公布的銀行間收盤匯率，跟你換到的會差一點。手續費先用 ${US_FEE * 100}% 算，各家複委託不一樣。股利從還原價反推，先扣美國 30% 的稅，再買進同一檔；太小的股利看不出來，會漏掉。拆股已經換算。沒有扣賣出的手續費和海外所得的稅。`
        : `每個月照那天的收盤價買，沒開盤就買下一個有成交的日子。手續費用 0.1425% 算，沒有算券商折扣和最低收費。股利在除權息那天照參考價再買進同一檔，分割和減資也換算過。為了好算，股數可以有小數，真的買只能買整股，所以會差一點。沒有扣股利的稅和補充保費，也沒有扣最後賣出的手續費和稅。`,
      foot: `<p class="muted small">${finmindCredit()}。${us ? '' : '原始來源是證交所、櫃買中心，'}由你的瀏覽器用你的 token 直接查，只給你自己看。<button type="button" class="link-btn" data-about data-hook="long-about">說明</button></p>` });
  }
  function drawRate(v) {
    const r = assume({ ...v, start: today() });
    show(r, {
      say: `每個月存 <b>${n0(v.amount)}</b> 元，存 <b>${v.years}</b> 年，假設每年報酬率都是 <b>${v.rate}%</b>。投入 <b>${n0(r.paid)}</b> 元，最後是 ${big(r)} 元。`, why: '',
      now: [`${v.years} 年後`, '照你填的報酬率算'], last: ['每年報酬率', `${v.rate}%`, '你自己填的假設', ''],
      extra: '', head: '第幾年', year: y => `第 ${y.year} 年`,
      note: '這是用你填的數字算的，跟選哪一檔股票沒有關係，也不是預測。一開始的 5% 只是例子。真的股價每年都不一樣，也可能賠錢。每個月初存、月底算，沒有算手續費、稅和物價上漲。',
      foot: linked ? '' : connect(false) });
  }

  function show(r, t) {
    const tile = (hook, k, v, sub, c = '', n = '') => `<div class="tile"><em>${k}</em><b class="${c}" data-hook="${hook}" data-n="${n}">${v}</b><span>${sub}</span></div>`;
    out.innerHTML = `<div class="card"><p class="dca-say" data-hook="dca-say" aria-live="polite">${t.say}</p>${t.why}
      <section class="tiles">${tile('dca-paid', '投入', n0(r.paid), '元', '', Math.round(r.paid))}${tile('dca-value', t.now[0], n0(r.value), t.now[1], '', Math.round(r.value))}${tile('dca-profit', '賺或賠', sg(r.profit), `總報酬率 ${pc(r.ret)}`, cls(Math.round(r.profit)), Math.round(r.profit))}${tile('dca-year', t.last[0], t.last[1], t.last[2], t.last[3], has(r.year) ? r.year.toFixed(4) : '')}</section>
      <div data-hook="dca-chart"></div>${t.extra}
      <p class="muted small">${t.note}</p><p class="muted small"><b>過去的結果不代表以後會一樣，這裡也不是在推薦哪一檔。</b></p></div>
      <div class="card"><h3>${r.worst ? '每年年底' : '每一年'} <small class="muted">${r.worst ? '最新的在上面，今年算到最近一次收盤' : '最新的在上面'}</small></h3><div class="table-wrap sn-table"><table class="grid dca-years" data-hook="dca-table"><thead><tr><th>${t.head}</th><th>投入</th><th>值多少</th><th>賺或賠</th><th>報酬率</th></tr></thead><tbody>${r.byYear.map(y => `<tr data-hook="dca-row" data-year="${y.year}" data-paid="${Math.round(y.paid)}" data-value="${Math.round(y.value)}"><td>${t.year(y)}</td><td>${n0(y.paid)}</td><td>${n0(y.value)}</td><td class="${cls(Math.round(y.value - y.paid))}">${sg(y.value - y.paid)}</td><td class="${cls(y.ret)}">${pc(y.ret)}</td></tr>`).join('')}</tbody></table></div></div>${t.foot}`;
    lineChart(out.querySelector('[data-hook=dca-chart]'), { dates: r.path.map(p => p[0]), height: 280, axis, tip: v => `${n0(v)} 元`, label: '投入和市值的走勢，數字在下面的表格',
      series: [{ name: '值多少', color: PAL[3], values: r.path.map(p => p[2]), area: true }, { name: '投入', color: PAL[0], values: r.path.map(p => p[1]) }] });
  }

  form.onsubmit = e => { e.preventDefault(); form.code.dispatchEvent(new Event('change')); };
  form.oninput = e => {
    const k = e.target.name;
    if (k === 'code') { form.querySelector('datalist').innerHTML = find(e.target.value).slice(0, 12).map(q => `<option value="${esc(q.code)}">${esc(q.name)}</option>`).join(''); return; }
    st[k] = e.target.value; draw();
  };
  form.code.onchange = () => {
    const q = form.code.value.trim(), up = q.toUpperCase(), found = find(q), hit = byCode.has(up) || found.some(f => f.code === up) ? up : found[0]?.code;
    if (!q || !hit) { form.code.value = code; return; }
    if (hit !== code) location.hash = `#/dca/${hit}`; else form.code.value = code;
  };
  root.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.quick) { st[b.dataset.quick] = b.dataset.v; form[b.dataset.quick].value = b.dataset.v; draw(); }
    else if (b.dataset.mode) { st.mode = b.dataset.mode; draw(); }
    else if ('retry' in b.dataset) { longHistory.retry(); draw(); }
    else if ('connect' in b.dataset) { if (await askLong() && alive()) { st.mode = 'past'; renderDca(root, x); } }
    else if ('change' in b.dataset) { if (await askLong({ change: true }) && alive()) renderDca(root, x); }
    else if ('about' in b.dataset) { if (await aboutLong() && alive()) { st.mode = null; renderDca(root, x); } }
  };
  draw();
}
