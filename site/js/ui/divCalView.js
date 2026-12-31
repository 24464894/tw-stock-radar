// 股利月曆的畫面：持股的股利排進每個月。計算在 divcal.js，持股和查歷史在 holdingsBook.js。
import * as D from '../divcal.js';
import * as B from '../holdingsBook.js';
import * as alerts from '../alerts.js';
import { isUs, stockHref } from '../stockPages.js';
import { rates } from '../fx.js';
import { has } from '../format.js';
import { esc } from './html.js';
import { logo } from './logo.js';
import { toast } from './widgets.js';
import { finmindCredit } from './longDialog.js';

let basis = 'ex', period = 'next', est = false, drawn = 0, long = { key: null, long: new Map(), bad: [] };
const n0 = v => Math.round(v).toLocaleString(), md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const AHEAD = 7;            // 除息前幾天提醒
const REMIND = { field: 'exdiv_in', op: '<=', value: AHEAD };
const reminded = code => alerts.getAll().some(a => a.kind === 'field' && a.code === code && a.cond.field === 'exdiv_in');

/** ctx: { byCode, day, events(), usQuotes(), fx() } */
export async function renderDivCal(root, ctx) {
  const my = ++drawn, gone = () => my !== drawn || root.hidden;
  if (!root.querySelector('[data-hook="divcal"]')) root.innerHTML = '<div class="wrap"><p class="muted">載入中…</p></div>';
  const [ev, look] = await Promise.all([ctx.events(), B.refresh().then(B.mayLook)]);
  if (gone()) return;
  const { rows } = B.load(), foreign = rows.some(r => isUs(r.code)) ? await Promise.all([ctx.usQuotes(), ctx.fx()]) : [];
  if (gone()) return;
  const x = { ...ctx, ev, look, us: foreign[0], fx: rates(foreign[1]) }, key = JSON.stringify(rows.map(r => [r.code, r.d]));
  if (!look) long = { key: null, long: new Map(), bad: [] };
  draw(root, x, look && long.key !== key);
  // 在持股頁同意過查歷史的才查。跟持股頁用同一份暫存，查過的不會再查
  if (rows.length && look && long.key !== key) {
    const got = await B.loadLong(rows);
    if (gone()) return;
    long = { key, ...got }; draw(root, x);
  }
}

const HEAD = '<h2>股利月曆</h2><p>你的持股，哪個月會領多少現金股利。</p>';
const empty = () => `<div class="wrap dv" data-hook="divcal" data-n="0"><div class="page-head"><div>${HEAD}</div><a class="btn" href="#/calendar" data-hook="dv-calendar">行事曆</a></div>
  <div class="card center"><h3>先記下你有哪些股票</h3><p class="muted">記好股數，這裡就會把公司公告的股利排進每個月。不記得以前每一筆也沒關係，填現在的股數就好。</p><p><a class="btn primary" href="#/holdings" data-hook="dv-holdings">去記持股</a></p></div></div>`;

function draw(root, x, loading = false) {
  const { byCode, day, ev, us, fx } = x, state = B.load();
  if (!state.rows.length) { root.innerHTML = empty(); return; }
  const sum = B.summary(state, { byCode, day, exdiv: ev.exdiv, long: long.long, us, fx });
  const m = D.build({ rows: state.rows, sum, exdiv: ev.exdiv, pays: ev.pay, long: long.long, day }), list = D.periods(m, day);
  if (!list.includes(period)) period = 'next';
  const canEst = m.asked > 0, showEst = est && canEst && period === 'next', a = D.arrange(m, { basis, period, est: showEst, day }), t = a.total, paying = basis === 'pay';
  const name = c => byCode.get(c)?.name || us?.by.get(c)?.name || c, names = l => [...new Set(l)].map(c => esc(name(c))).join('、');
  const seg = (attr, l, on, label) => `<div class="seg" role="group" aria-label="${label}">${l.map(([k, s]) => `<button type="button" data-${attr}="${k}" data-hook="dv-${attr}-${k}" class="${k === on ? 'active' : ''}" aria-pressed="${k === on}">${s}</button>`).join('')}</div>`;
  const usd = m.items.some(i => isUs(i.code)), heldUs = sum.held.some(s => s.usd), early = sum.gaps.find(g => g.k === 'long')?.codes.length || 0;
  const tile = (hook, k, v, sub) => `<div class="tile"><em>${k}</em><b data-hook="${hook}" data-n="${Math.round(v)}">${n0(v)}<small> 元</small></b><span>${sub}</span></div>`;
  root.innerHTML = `<div class="wrap dv" data-hook="divcal" data-n="${m.items.length}" data-basis="${basis}">
    <div class="page-head"><div>${HEAD}</div><div class="head-act"><a class="btn" href="#/holdings" data-hook="dv-holdings">我的持股</a><a class="btn" href="#/calendar" data-hook="dv-calendar">行事曆</a></div></div>
    <div class="dv-bar">${seg('basis', D.BASIS, basis, '照哪一天排')}${seg('period', list.slice(0, 6).map(p => [p, p === 'next' ? '接下來 12 個月' : p]), period, '哪一段時間')}${canEst && period === 'next' ? `<label class="check"><input type="checkbox" data-hook="dv-est" ${est ? 'checked' : ''}> 也放還沒公告的，照前一年推估</label>` : ''}</div>
    <p class="dv-say">${paying ? '照公司公告的現金股利發放日排，就是錢進來的月份。' : '照除息日排。錢不是除息那天進來，通常晚幾個星期，要看發放日。'}</p>
    <section class="tiles">${period !== 'next' ? tile('dv-year', `${period} 年的現金股利`, t.done, paying ? '照發放日算' : '照除息日算') : paying ? tile('dv-paying', '會發放的現金股利', t.done + t.coming, '都已經公告，從這個月算起') : tile('dv-coming', '公告了，還沒除息', t.coming, '用現在的股數算') + (t.done ? tile('dv-done', '這個月已經除息', t.done, '除息前一天有的股數') : '')}
      ${showEst ? tile('dv-est-sum', '還沒公告，照前一年推估', t.est, '沒有加進前面的數字') : ''}${paying && a.missing.items.length ? tile('dv-missing-sum', '查不到發放日', a.missing.done + a.missing.coming + a.missing.est, '列在最下面，沒有排進月份') : ''}</section>
    ${notes(x, m, { loading, early, names, heldUs })}
    <div class="dv-grid">${a.months.map(mo => month(mo, a.max, name, day, x)).join('')}</div>
    ${paying && a.missing.items.length ? `<div class="card" data-hook="dv-missing" data-n="${a.missing.items.length}"><h3>查不到發放日 <small class="muted">${a.missing.items.length} 筆</small></h3><p class="muted small">公司還沒公告，或是公告裡找不到。先列在這裡，不猜是哪個月。</p><ul class="dv-list">${a.missing.items.map(i => item(i, name, day, x)).join('')}</ul></div>` : ''}
    ${m.unknown.length ? `<div class="card" data-hook="dv-unknown"><h3>要除息，金額還沒公布</h3><ul class="dv-list">${m.unknown.map(u => `<li><a href="${esc(stockHref(u.code))}">${logo(u.code, name(u.code), 'sm')}<b>${esc(u.code)}</b> ${esc(name(u.code))}</a><span class="dv-day">${md(u.ex)} 除息</span></li>`).join('')}</ul></div>` : ''}
    <p class="muted small">算到 ${esc(day)} 收盤。除息日前一天手上有幾股就算幾股，跟我的持股同一個算法；沒有扣匯費和二代健保補充保費，實際入帳會少一點。公司決定要發、但還沒訂除息日的，訂好才會出現。除息日和發放日以公司公告為準，可能再調整。${usd ? '美股的股利照除息那天的匯率換成台幣，先扣 30% 的稅。' : ''}${long.long.size ? `部分日期和以前的股利：${finmindCredit()}。` : ''}這裡只整理資料，不是投資建議。</p></div>`;
  bind(root, x);
}

function notes(x, m, { loading, early, names, heldUs }) {
  const out = [];
  if (loading) out.push('<span data-hook="dv-loading">查發放日和以前的股利…</span>');
  else if (!x.look) out.push(`<b>還能看到更多：</b>用你自己的 FinMind token（免費註冊就有）查，就有更多發放日、以前領過的股利，也能照前一年推估還沒公告的月份。<a class="btn sm" href="#/holdings" data-hook="dv-long">到我的持股打開</a>`);
  else if (long.bad.length) out.push(`${names(long.bad)} 沒查到歷史資料，發放日和以前的股利可能不完整。<a class="btn sm" href="#/holdings">到我的持股再查一次</a>`);
  if (early && x.look && !loading && !long.bad.length) out.push(`有 ${early} 檔還沒算進買進以後的配股和分割，股數可能不對。`);
  if (heldUs) out.push('<span data-hook="dv-us">美股沒有「還沒除息」的公告可以查，所以只列已經除息的。</span>');
  if (m.nofx.length) out.push(`${names(m.nofx)} 查不到匯率，沒有算進來。`);
  return out.length ? `<div class="note dv-note" data-hook="dv-note">${out.map(s => `<p>${s}</p>`).join('')}</div>` : '';
}

function month(mo, max, name, day, x) {
  const cash = mo.done + mo.coming + mo.est, now = mo.ym === day.slice(0, 7), w = k => (max ? mo[k] / max * 100 : 0);
  const bar = ['done', 'coming', 'est'].filter(k => mo[k] > 0).map(k => `<i class="${k}" style="width:${w(k).toFixed(1)}%"></i>`).join('');
  // 有推估的分開寫，不加成一個數字
  const sure = mo.done + mo.coming, amount = mo.items.length ? `<b>${sure ? `${n0(sure)}<small> 元</small>` : ''}</b>${mo.est ? `<em>推估 ${n0(mo.est)}</em>` : ''}` : '';
  return `<section class="card dv-month ${mo.items.length ? '' : 'none'} ${now ? 'now' : ''}" data-hook="dv-month" data-ym="${mo.ym}" data-cash="${Math.round(sure)}" data-est="${Math.round(mo.est)}"><header><h3>${Number(mo.ym.slice(5))} 月<small>${mo.ym.slice(0, 4)}</small>${now ? '<small>這個月</small>' : ''}</h3>${amount || '<span class="muted">沒有</span>'}</header>${cash ? `<div class="dv-meter" aria-hidden="true">${bar}</div>` : ''}${mo.items.length ? `<ul class="dv-list">${mo.items.map(i => item(i, name, day, x)).join('')}</ul>` : ''}</section>`;
}

const STATE = { done: '已除息', coming: '已公告', est: '照前一年推估' };
function item(i, name, day, x) {
  const got = [i.cash ? `${n0(i.cash)} 元` : '', i.shares ? `配 ${n0(i.shares)} 股` : ''].filter(Boolean).join('＋'), verb = i.cash ? '除息' : '除權';
  const when = [i.state === 'est' ? `上次 ${i.last.slice(0, 4)}/${md(i.last)} 除息` : `${md(i.ex)} ${verb}`, i.cash && i.state !== 'est' ? (i.pay ? `${md(i.pay)} 發放` : '發放日查不到') : i.pay ? `約 ${md(i.pay)} 發放` : ''].filter(Boolean).join(' · ');
  const how = i.own ? '自己記的' : i.per ? `每股 ${+i.per.toFixed(4)} 元${i.qty ? ` × ${n0(i.qty)} 股` : ''}` : '', bell = i.state === 'coming' && x.byCode.has(i.code) && (Date.parse(i.ex) - Date.parse(day)) / 864e5 > AHEAD;      // 七天內就除息的，提醒也沒用了
  return `<li data-hook="dv-item" data-code="${esc(i.code)}" data-ex="${i.ex}" data-pay="${i.pay || ''}" data-state="${i.state}" data-cash="${Math.round(i.cash || 0)}"><a href="${esc(stockHref(i.code))}">${logo(i.code, name(i.code), 'sm')}<b>${esc(i.code)}</b> ${esc(name(i.code))}</a><b class="dv-got">${got}</b>
    <span class="dv-day">${when}</span><span class="tag ${i.state}">${STATE[i.state]}</span>${how || i.guess || bell ? `<small>${how ? `<span>${how}</span>` : ''}${i.guess ? '<span>金額是推算的</span>' : ''}${bell ? `<button class="link-btn" data-remind="${esc(i.code)}" data-hook="dv-remind" ${reminded(i.code) ? 'disabled' : ''}>${reminded(i.code) ? '已設提醒' : `除息前 ${AHEAD} 天提醒我`}</button>` : ''}</small>` : ''}</li>`;
}

function bind(root, x) {
  root.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (has(b.dataset.basis)) { basis = b.dataset.basis; draw(root, x); }
    else if (has(b.dataset.period)) { period = b.dataset.period; draw(root, x); }
    else if (b.dataset.remind) {
      const code = b.dataset.remind;
      try { alerts.add({ kind: 'field', code, note: '', created: x.day, cond: REMIND }); toast('加好了，在「警示」頁可以關掉'); draw(root, x); } catch (err) { toast(err.message, true); }
    }
  };
  const box = root.querySelector('[data-hook="dv-est"]'); if (box) box.onchange = () => { est = box.checked; draw(root, x); };
}
