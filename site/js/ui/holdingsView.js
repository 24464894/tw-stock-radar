// 我的持股頁的畫面。計算在 holdings.js，存檔和查資料在 holdingsBook.js。
import * as H from '../holdings.js';
import * as B from '../holdingsBook.js';
import * as longHistory from '../longHistory.js';
import { PAL } from '../colors.js';
import { fmt, has } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { KChart } from './kchart.js';
import { miniChart } from './miniChart.js';
import { dialog, toast, downloadCSV } from './widgets.js';
import { askLong, finmindCredit } from './longDialog.js';
import { findStocks } from '../search.js';
import { addMany } from '../watchlist.js';
import { isUs, stockHref } from '../stockPages.js';
import { iexCredit } from './stockNav.js';
import { rates } from '../fx.js';
import { MAX, href } from '../compare.js';

const n0 = v => (has(v) ? (Math.round(v) || 0).toLocaleString() : '—'), sg = v => `${Math.round(v) > 0 ? '+' : ''}${n0(v)}`;
const pc = v => (has(v) && Number.isFinite(v) ? `${v >= 0.005 ? '+' : ''}${(Math.round(v * 100) / 100 || 0).toFixed(2)}%` : '—');
const money = v => (has(v) ? `<span class="${cls(Math.round(v))}">${sg(v)}</span>` : '—');
const shares = q => (q && q % 1000 === 0 ? `${(q / 1000).toLocaleString()} 張` : `${q.toLocaleString()} 股`);
// 美股用美元，到分
const d2 = v => (has(v) ? `$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'), cent = v => Math.round(v * 100);
const usd = v => (has(v) ? `<span class="${cls(cent(v))}">${cent(v) > 0 ? '+' : cent(v) < 0 ? '−' : ''}${d2(v)}</span>` : '—');
const usQty = q => `${(+q.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 })} 股`;
const FIRST = 20;       // 紀錄先列幾筆
const NO_LONG = { long: new Map(), bad: [], why: null };

let chart = null, long = { key: null, ...NO_LONG }, busy = null, on = false, all = false, drawn = 0;
export const destroyHoldings = () => { chart?.destroy(); chart = null; };

const SHOWN = '別的會員看不到，但經營網站的人從資料庫後台看得到。';
const saved = () => ({ cloud: `存在你的帳號，換裝置登入也有。${SHOWN}`, local: `存在這台裝置的瀏覽器，沒有上傳；清掉瀏覽器資料就會不見，記得匯出備份。登入後會存到你的帳號：${SHOWN}` }[B.where()] || '帳號同步還沒開通，先存在這台裝置的瀏覽器。清掉瀏覽器資料就會不見，記得匯出備份。');

/** ctx: { byCode, day, find, exdiv(), loadStock, usQuotes(), fx(), code }。美股的價格和匯率有記美股才下載 */
export async function renderHoldings(root, ctx) {
  const my = ++drawn;
  if (!root.querySelector('[data-hook="holdings"]')) root.innerHTML = '<div class="wrap"><p class="muted">載入中…</p></div>';
  const [exdiv, isOn] = await Promise.all([ctx.exdiv(), B.refresh().then(B.mayLook)]);
  if (my !== drawn || root.hidden) return;
  on = isOn; if (!on) long = { key: null, ...NO_LONG };
  const foreign = () => Promise.all([ctx.usQuotes(), ctx.fx()]).then(([us, doc]) => ({ us, fx: rates(doc) }));
  const more = B.load().rows.some(r => isUs(r.code)) ? await foreign() : {};
  if (my !== drawn || root.hidden) return;
  const x = { ...ctx, ...more, foreign, exdiv, again: () => { if (!root.hidden) renderHoldings(root, { ...ctx, code: null }); } };
  draw(root, x);
  if (ctx.code) entry(x, { code: ctx.code });
  fetchLong(root, x);
}

/** 同意過的話，在背景查，查好再重畫 */
async function fetchLong(root, x, force = false) {
  const s = B.load(); if (!s.rows.length || !on) return;
  const key = JSON.stringify([...new Set(s.rows.map(r => r.code))].sort().map(c => [c, s.rows.find(r => r.code === c).d]));
  if (busy === key || (long.key === key && !force)) return;
  busy = key; draw(root, x);
  const got = await B.loadLong(s.rows, (n, of) => { const el = root.querySelector('[data-hook="holdings-loading"]'); if (el) el.textContent = `查股利和歷史股價 ${n} / ${of}`; });
  if (busy !== key) return;
  busy = null; long = { key, ...got };
  if (!root.hidden) draw(root, x);
}

const empty = () => `<div class="wrap" data-hook="holdings" data-n="0"><div class="page-head"><div><h2>我的持股</h2><p>記下自己的買賣，就會算出成本、損益、股利，還有贏大盤多少。台股、美股都可以記。</p></div></div>
  <div class="card center"><h3>先記第一筆</h3><p class="muted">不記得以前每一筆也沒關係，選「已經持有」，填現在的股數和平均成本就好。</p>
    <div class="hd-start"><button class="btn primary" data-a="add" data-hook="holdings-add">記一筆買賣</button><button class="btn" data-a="import" data-hook="holdings-import">從檔案匯入</button></div>
    <ul class="muted rules"><li>${saved()}</li><li>這裡只是記帳，不會連到你的券商，也不會幫你下單。</li></ul></div></div>`;

const GAP = {
  short: () => '賣出的股數比算得到的庫存多，多的部分沒有算進損益。可能漏記買進，或有配股、分割沒算到',
  price: () => '沒有現價，市值和未實現損益沒有算進去',
  long: g => `${g.since} 以前的股利、配股、減資和分割還沒算進去，股數和損益可能差很多`,
  div: () => '2003 年 5 月以前的股利和配股查不到，2011 年以前的減資也查不到，要自己補',
  cut: () => '2011 年以前的減資查不到，要自己補',
  whole: () => '2005 年以前的除權息查不到配了幾股，先整筆當成現金，實際股數會比較多，要自己補',
  guess: () => '有減資或配股的股數是用官方參考價推算的，可能和實際差一點，股價接近 10 元的減資會差比較多。紀錄裡標「推算」的那筆，可以按「修改」換成實際數字',
  fx: () => '查不到匯率，沒有換成台幣，也沒有加進上面的合計。可以按「修改」自己填匯率',
  usLong: () => '美股的股利還沒算進去，買進以後如果有拆股，股數也還沒換算',
  usDiv: () => '查到的還原股價對不起來，美股的股利沒有算進去，要自己補',
  usSplit: () => '買進以後有拆股，已經換算成現在的股數。倍數是用股價推算的，不對的話，按紀錄裡的「修改」檢查成交價',
  usOff: () => '成交價跟那天的股價差很多，先照你填的算，請再看一次',
  rights: () => '有過現金增資。有認購的話，請自己記一筆買進',
};
const names = (codes, nameOf) => `${codes.slice(0, 6).map(c => esc(nameOf(c))).join('、')}${codes.length > 6 ? ` 等 ${codes.length} 檔` : ''}`;

function draw(root, x) {
  const { byCode, day, exdiv, us, fx } = x, state = B.load(), usBy = us?.by;
  destroyHoldings();
  if (!state.rows.length) { root.innerHTML = empty(); bind(root, x, state, null); return; }
  const sum = B.summary(state, { byCode, day, exdiv, long: long.long, us, fx });
  const { held, gone, log } = sum, name = c => byCode.get(c)?.name || usBy?.get(c)?.name || c, tw = held.filter(s => !s.usd), ours = held.filter(s => s.usd), mixed = [...held, ...gone].some(s => s.usd), md = d => esc(d.slice(5).replace('-', '/')), rate = fx?.now;
  const tile = (hook, k, v, sub, c = '', n = null) => `<div class="tile"><em>${k}</em><b class="${c}" data-hook="${hook}" data-n="${n ?? ''}">${v}</b><span>${sub}</span></div>`;
  const td = (l, v, c = '') => `<td data-l="${l}" class="${c}">${v}</td>`;
  const list = all ? log : log.slice(0, FIRST);
  const gaps = sum.gaps.filter(g => !['long', 'usLong'].includes(g.k) || !busy), early = new Set(gaps.find(g => g.k === 'long')?.codes);
  root.innerHTML = `<div class="wrap holdings" data-hook="holdings" data-n="${state.rows.length}"><div class="page-head"><div><h2>我的持股</h2><p>算到 ${esc(day)} 收盤。${saved()}</p></div>
      <div class="head-act"><a class="btn" href="#/today" data-hook="holdings-today">我的今天</a><button class="btn primary" data-a="add" data-hook="holdings-add">記一筆</button><button class="btn" data-a="import" data-hook="holdings-import">匯入</button><button class="btn" data-a="csv" data-hook="holdings-csv">匯出</button></div></div>
    <section class="tiles">${tile('hd-mv', '市值', `${n0(sum.mv)}<small> 元</small>`, has(sum.today) ? `${mixed ? '台股 ' : ''}${md(day)} 當天 ${money(sum.today)}（${pc(sum.todayPct)}）` : mixed && rate ? `1 美元算 ${rate[1]} 元` : '沒有當天的漲跌資料', '', Math.round(sum.mv))}
      ${tile('hd-float', '未實現損益', sg(sum.float), `${pc(sum.floatPct)}　成本 ${n0(sum.cost)}`, cls(sum.float), Math.round(sum.float))}
      ${tile('hd-divs', '領到的股利', n0(sum.divs), `已實現損益 ${money(sum.realized)}`, '', Math.round(sum.divs))}
      ${tile('hd-total', '總損益', sg(sum.total), `報酬率 ${pc(sum.ret)}　最多投入 ${n0(sum.base)}`, cls(sum.total), Math.round(sum.total))}</section>
    ${gaps.length ? `<div class="note hd-gaps" data-hook="holdings-gaps">${gaps.map(g => `<p data-k="${g.k}"><b>${names(g.codes, name)}</b>：${GAP[g.k](g)}。${['long', 'usLong'].includes(g.k) && !on ? '<button class="btn sm" data-a="long">幫我查</button>' : ''}</p>`).join('')}</div>` : ''}
    ${tw.length || !ours.length ? `<div class="card flush"><header class="row"><h3>${mixed ? '台股庫存' : '庫存'} <small class="muted">${tw.length} 檔</small></h3>${tw.length ? `<span>${tw.length > 1 ? `<a class="btn sm" href="${href([...tw].sort((a, b) => (b.mv || 0) - (a.mv || 0)).filter(s => byCode.has(s.code)).slice(0, MAX).map(s => s.code))}" data-hook="holdings-compare">${tw.length > MAX ? `最大的 ${MAX} 檔比一比` : '比一比'}</a> ` : ''}<button class="btn sm" data-a="watch" data-hook="holdings-watch">全部加進自選</button></span>` : ''}</header>${tw.length ? `<div class="table-wrap tall" data-hook="hd-list"><table class="grid hd-pos"><thead><tr><th>股票</th><th></th><th>數量</th><th>均價</th><th>現價</th><th>當天</th><th>市值</th><th>未實現</th><th>股利</th><th>總損益</th><th></th></tr></thead><tbody>${tw.map(s => `<tr data-hook="hd-pos" data-code="${esc(s.code)}" data-qty="${s.qty}" data-total="${has(s.total) ? Math.round(s.total) : ''}"><td class="hd-code nw">${logo(s.code, s.name, 'sm')}<b>${esc(s.code)}</b></td><td class="hd-name">${esc(s.name || '沒有資料')}${early.has(s.code) ? '<span class="tag warn">還沒算分割和股利</span>' : ''}${s.stale ? '<span class="tag warn">最近沒有交易</span>' : ''}</td>
        ${td('數量', shares(s.qty))}${td('均價', fmt(s.cost / s.qty))}${td('現價', fmt(s.price))}${td('當天', money(s.today))}${td('市值', `${n0(s.mv)}${has(s.weight) ? ` <small>${s.weight.toFixed(0)}%</small>` : ''}`)}${td('未實現', `${money(s.float)} <small>${pc(s.floatPct)}</small>`)}${td('股利', n0(s.divs))}${td('總損益', money(s.total))}<td class="hd-act">${byCode.has(s.code) ? `<button class="btn sm" data-bell="${esc(s.code)}" data-hook="hd-alert">警示</button>` : ''}<button class="btn sm" data-hook="hd-sell" data-sell="${esc(s.code)}">賣出</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted pad-x">現在沒有庫存。</p>'}</div>` : ''}
    ${usCard(ours, x, td, tw.length === 0)}
    ${versusCard(sum, name)}
    ${divCard(sum, name)}
    ${gone.length ? `<div class="card flush"><header><h3>已經賣光 <small class="muted">${gone.length} 檔</small></h3></header><div class="table-wrap"><table class="grid"><thead><tr><th>股票</th><th></th><th>已實現</th><th>股利</th><th>總損益</th></tr></thead><tbody>${gone.map(s => `<tr data-hook="hd-gone" data-code="${esc(s.code)}"><td><b>${esc(s.code)}</b></td><td>${esc(s.name)}</td>${s.nofx ? `<td>${usd(s.usd.realized)}</td><td>${d2(s.usd.divs)}</td><td>${usd(s.usd.total)}</td>` : `<td>${money(s.realized)}</td><td>${n0(s.divs)}</td><td>${money(s.total)}</td>`}</tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="card flush"><header class="row"><h3>紀錄 <small class="muted">自己記的 ${state.rows.length} 筆</small></h3><button class="btn sm danger" data-a="clear" data-hook="holdings-clear">全部刪除</button></header><div class="table-wrap tall"><table class="grid hd-log"><thead><tr><th>日期</th><th>股票</th><th>內容</th><th>股數</th><th>價格</th><th>費用</th><th>結果</th><th></th></tr></thead><tbody>${list.map(l => logRow(l, name)).join('')}</tbody></table></div>${log.length > list.length ? `<p class="pad-x"><button class="btn sm" data-a="all" data-hook="hd-all">顯示全部 ${log.length} 筆</button></p>` : ''}</div>
    <p class="muted small">成本用平均成本法，買進手續費算在成本裡。未實現損益還沒扣賣出時的手續費和稅。股利在除息那天就算進來，沒有扣匯費和二代健保補充保費。沒有算融資利息，也不支援融券。${mixed ? `美股用美元記，買賣和除息照那天的匯率換成台幣，市值用${rate ? ` ${esc(rate[0])} ` : '最新'}的匯率。股利先扣美國 30% 的稅，ADR 的稅率不同，可以按「修改」換成實際領到的。沒有算台灣的海外所得稅。匯率來自中央銀行和期交所的開放資料。` : ''}${on ? `以前的股價和股利：${finmindCredit()}。FinMind 看得到你查了哪些股票代號，看不到股數和金額。<button class="link-btn" data-a="nolook" data-hook="holdings-nolook">不要再查</button>　` : ''}這裡只是記帳，不是投資建議。</p>${mixed ? iexCredit() : ''}</div>`;
  drawVersus(root, sum.versus);
  const years = root.querySelector('.hd-years');
  if (years) miniChart(years, { title: '每年領到的股利', sub: '元', labels: sum.byYear.map(y => String(y[0])), series: [{ name: '股利', values: sum.byYear.map(y => y[1]), color: PAL[3] }], fmt: v => (v >= 1e4 ? `${+(v / 1e4).toFixed(1)}萬` : n0(v)), height: 170 });
  bind(root, x, state, sum);
}

/** 美股庫存：美元一欄一欄列，最後的總損益是台幣，下面拆出匯率賺賠 */
function usCard(list, { fx, us }, td, button) {
  if (!list.length) return '';
  const tag = t => `<span class="tag warn">${t}</span>`;
  return `<div class="card flush" data-hook="hd-us"><header class="row"><h3>美股庫存 <small class="muted">${list.length} 檔${fx?.now ? `，美元匯率 <span data-hook="hd-rate">${fx.now[1]}</span>` : ''}</small></h3>${button ? '<button class="btn sm" data-a="watch" data-hook="holdings-watch">全部加進自選</button>' : ''}</header>
    <div class="table-wrap tall"><table class="grid hd-pos"><thead><tr><th>股票</th><th></th><th>數量</th><th>均價（美元）</th><th>現價（美元）</th><th>當天</th><th>市值</th><th>未實現</th><th>股利（稅後）</th><th>總損益（台幣）</th><th></th></tr></thead><tbody>${list.map(s => { const u = s.usd; return `<tr data-hook="hd-pos" data-code="${esc(s.code)}" data-qty="${+u.qty.toFixed(6)}" data-usd="${has(u.total) ? u.total.toFixed(2) : ''}" data-total="${has(s.total) ? Math.round(s.total) : ''}" data-fx="${has(s.move) ? Math.round(s.move) : ''}"><td class="hd-code nw">${logo(s.code, s.name, 'sm')}<b>${esc(s.code)}</b></td><td class="hd-name">${esc(s.name)}${s.split ? tag('已換算拆股') : ''}${!s.checked && s.first < (u.date ?? '') ? tag('還沒算股利') : ''}</td>
        ${td('數量', usQty(u.qty))}${td('均價', d2(u.cost / u.qty))}${td('現價', has(u.price) ? d2(u.price) : '—')}${td('當天', usd(u.today))}${td('市值', `${d2(u.mv)}${has(s.weight) ? ` <small>${s.weight.toFixed(0)}%</small>` : ''}${has(s.mv) ? `<br><small>約 ${n0(s.mv)} 元</small>` : ''}`)}${td('未實現', `${usd(u.float)} <small>${pc(u.floatPct)}</small>`)}${td('股利', d2(u.divs))}${td('總損益（台幣）', `${money(s.total)}${has(s.move) ? `<br><small>匯率 ${sg(s.move)}</small>` : ''}`)}<td class="hd-act">${us?.by.has(s.code) ? `<button class="btn sm" data-bell="${esc(s.code)}" data-hook="hd-alert">警示</button>` : ''}<button class="btn sm" data-hook="hd-sell" data-sell="${esc(s.code)}">賣出</button></td></tr>`; }).join('')}</tbody></table></div>
    <p class="muted small pad-x">總損益是換成台幣以後的，「匯率」是其中美元漲跌造成的部分。</p></div>`;
}

const EV = { cut: '減資', split: '分割' }, evName = l => (l.e.kind !== 'div' ? EV[l.e.kind] : l.e.rights && !l.cash && !l.shares ? '現金增資' : l.cash && l.shares ? '除權息' : l.shares ? '除權' : '除息');
function logRow(l, name) {
  const who = `<td>${esc(l.d)}</td><td>${esc(l.code)} ${esc(name(l.code) === l.code ? '' : name(l.code))}</td>`, btn = (a, t) => `<button class="btn sm" data-log="${a}" data-hook="hd-${a}">${t}</button>`;
  if (l.e && isUs(l.code)) return `<tr data-hook="hd-log" data-auto="1" data-code="${esc(l.code)}" data-d="${esc(l.d)}">${who}<td>除息<span class="tag warn">推算</span></td><td></td><td>每股 $${+l.e.gross.toFixed(4)}</td><td></td><td class="up">股利 ${d2(l.cash)} <small>扣稅 30%</small></td><td>${btn('fix', '修改')}</td></tr>`;
  if (l.e) {
    const got = [l.cash ? `股利 ${n0(l.cash)}` : '', l.back ? `退回 ${n0(l.back)}` : ''].filter(Boolean).join('，');
    return `<tr data-hook="hd-log" data-auto="1" data-code="${esc(l.code)}" data-d="${esc(l.d)}">${who}<td>${evName(l)}${l.e.guess || l.e.whole ? '<span class="tag warn">推算</span>' : ''}</td><td>${l.shares ? `${l.shares > 0 ? '+' : ''}${l.shares.toLocaleString()} 股` : ''}</td><td>${l.e.cash ? `每股 ${+l.e.cash.toFixed(4)}` : ''}</td><td></td><td class="${got ? 'up' : ''}">${got}</td><td>${btn('fix', '修改')}</td></tr>`;
  }
  const r = l.r, adj = r.k === 'a';
  if (isUs(l.code)) return `<tr data-hook="hd-log" data-k="${r.k}" data-code="${esc(l.code)}" data-d="${esc(l.d)}" data-pl="${has(l.pl) ? l.pl.toFixed(2) : ''}">${who}<td class="${{ b: 'up', s: 'down' }[r.k] || ''}">${H.KINDS[r.k]}</td><td>${adj && !r.qty ? '' : `${adj && r.qty > 0 ? '+' : ''}${usQty(r.qty)}`}${l.k ? `<span class="tag warn">現在 ${usQty(r.qty * l.k)}</span>` : ''}</td><td>${adj ? '' : d2(r.px)}${r.fx ? ` <small>匯率 ${r.fx}</small>` : ''}</td><td data-l="費用">${r.fee + r.tax ? d2(r.fee + r.tax) : ''}</td><td>${adj ? (r.px ? `<span class="up">股利 ${d2(r.px)}</span>` : '') : has(l.pl) ? `${usd(l.pl)} <small>${pc(l.plPct)}</small>` : ''}${l.short > 1e-7 ? `<span class="tag warn">多賣 ${usQty(l.short)}</span>` : ''}</td><td class="hd-two">${btn('edit', '修改')}${btn('del', '刪除')}</td></tr>`;
  return `<tr data-hook="hd-log" data-k="${r.k}" data-code="${esc(l.code)}" data-d="${esc(l.d)}" data-pl="${has(l.pl) ? Math.round(l.pl) : ''}">${who}<td class="${{ b: 'up', s: 'down' }[r.k] || ''}">${H.KINDS[r.k]}</td><td>${adj ? (r.qty ? `${r.qty > 0 ? '+' : ''}${r.qty.toLocaleString()} 股` : '') : shares(r.qty)}</td><td>${adj ? '' : fmt(r.px)}</td><td data-l="費用">${r.fee + r.tax ? n0(r.fee + r.tax) : ''}</td><td>${adj ? (r.px ? `<span class="up">股利 ${n0(r.px)}</span>` : '') : has(l.pl) ? `${money(l.pl)} <small>${pc(l.plPct)}</small>` : ''}${l.short ? `<span class="tag warn">多賣 ${l.short.toLocaleString()} 股</span>` : ''}</td><td class="hd-two">${btn('edit', '修改')}${btn('del', '刪除')}</td></tr>`;
}

const WHY = { init: '用「已經持有」記的，不知道當初哪天買', short: '賣出比庫存多', data: '沒有歷史股價或現價', old: '買的時候還沒有 0050' };
const SEES = 'FinMind 會看到你記過的股票代號、你的 token 和 IP，看不到股數、成本和金額。';
function versusCard(sum, nameOf) {
  const v = sum.versus, card = body => `<div class="card" data-hook="hd-versus"><h3>同樣的錢，如果都買 0050</h3>${body}</div>`;
  if (!on && !longHistory.hasToken()) return card(`<p class="muted">要接上你自己的 FinMind token（免費註冊就有），用它查你記過的股票多年的股價和股利才能算。查好以後，以前的股利、配股、減資和分割也會自動算進來。</p><p class="muted small">${SEES}</p><button class="btn primary" data-a="long" data-hook="holdings-long">接上 FinMind token</button>`);
  if (!on) return card(`<p class="muted">要先用你的 FinMind token 查你記過的股票多年的股價和股利才能算。查好以後，以前的股利、配股、減資和分割也會自動算進來。</p><button class="btn primary" data-a="long" data-hook="holdings-long">查股利和歷史股價</button>`);
  if (busy) return card('<p class="muted" data-hook="holdings-loading">查股利和歷史股價…</p>');
  const failed = long.bad.length ? `<p class="warn-text" data-hook="holdings-bad">${names(long.bad, nameOf)} 沒查到歷史資料${long.why ? `：${esc(long.why.message)}` : ''}。<button class="btn sm" data-a="retry" data-hook="holdings-retry">再查一次</button>${longHistory.needsToken(long.why) ? '<button class="btn sm" data-a="token" data-hook="holdings-token">換一個 token</button>' : ''}</p>` : '';
  if (!v) return card(failed || '<p class="muted">0050 的歷史股價沒查到，先不能比。</p>');
  const left = v.left.length ? `<p class="muted small">沒放進來比的：${Object.entries(WHY).map(([k, t]) => { const l = v.left.filter(s => s.why === k); return l.length ? `${names(l.map(s => s.code), nameOf)}（${t}）` : ''; }).filter(Boolean).join('；')}。</p>` : '';
  if (!v.use) return card(`${failed}<p class="muted">還沒有可以比的買賣。</p>${left}`);
  const d = v.me.pl - v.bench.pl, col = (t, r, hook) => `<div data-hook="${hook}" data-pl="${Math.round(r.pl)}"><em>${t}</em><b class="${cls(Math.round(r.pl))}">${sg(r.pl)}</b><span>報酬率 ${pc(r.ret)}${has(r.year) ? `　年化 ${pc(r.year)}` : ''}</span></div>`;
  return card(`${failed}<p class="hd-say">從 ${esc(v.from)} 到現在，你比 0050 <b class="${cls(Math.round(d))}">${d >= 0 ? '多賺' : '少賺'} ${n0(Math.abs(d))} 元</b>。</p>
    <div class="hd-two-col">${col('我的', v.me, 'hd-me')}${col('都買 0050', v.bench, 'hd-bench')}</div>${v.days.length > 1 ? '<div class="equity" data-hook="hd-chart"></div>' : ''}
    <p class="muted small">你每買一筆，就當成同一天用同樣的錢、照收盤價買 0050；你賣掉幾成，0050 也賣掉幾成。兩邊都含股利、手續費和稅，股利沒有再投入。報酬率是損益除以投入最多時的本金 ${n0(v.base)} 元。</p>${left}`);
}
function drawVersus(root, v) {
  const el = root.querySelector('.equity'); if (!el) return;
  // 整段都要看得到：日子太多就隔幾天取一點，最後一天一定在
  const it = (c, t, x) => `<span class="lg-item"><i style="background:${c}"></i>${t}<b>${sg(x)}</b></span>`, room = Math.max(30, Math.min(130, Math.floor((el.clientWidth - 70) / 4) - 8)), step = Math.ceil(v.days.length / room);
  const pick = l => l.filter((_, i) => (l.length - 1 - i) % step === 0), days = pick(v.days), mine = pick(v.mine), other = pick(v.other), n = days.length;
  chart = new KChart(el);
  chart.setData(days.map((d, i) => { const m = mine[i]; return [d, m, m, m, m, 0]; }), [{ key: 'main', series: [{ type: 'line', values: other, color: PAL[0], width: 1.5, connect: true }, { type: 'line', values: mine, color: PAL[3], width: 2.2 }], lastTag: () => ({ value: mine[n - 1], color: 'var(--accent-tag)' }), fmt: y => (Math.abs(y) >= 1e4 ? `${(y / 1e4).toFixed(1)}萬` : n0(y)),
    legend: i => `<div class="lg-row lg-wrap">${it(PAL[3], '我的損益', mine[i])}${it(PAL[0], '都買 0050', other[i])}<span class="lg-muted">${esc(days[i])}</span></div>` }]);
}

function divCard(sum, name) {
  if (!sum.byYear.length && !sum.coming.length) return '';
  const per = c => [c.per ? `每股 ${+c.per.toFixed(4)} 元，約 ${n0(c.cash)} 元` : '', c.stock ? `配股約 ${n0(c.shares)} 股` : '', !c.per && !c.stock ? '金額還沒公布' : ''].filter(Boolean).join('，');
  return `<div class="card"><h3>股利</h3><div class="hd-div">${sum.byYear.length ? '<div class="hd-years" data-hook="hd-years"></div>' : ''}<div><b>接下來除權息</b> <a class="btn sm" href="#/dividends" data-hook="hd-divcal">股利月曆</a> <a class="btn sm" href="#/calendar" data-hook="hd-calendar">行事曆</a>${sum.coming.length ? `<ul class="plain" data-hook="hd-coming">${sum.coming.slice(0, 8).map(c => `<li><b>${esc(c.d.slice(5).replace('-', '/'))}</b> ${esc(name(c.code))} <span>${per(c)}</span></li>`).join('')}</ul>` : '<p class="muted">手上的股票最近沒有公布除權息。</p>'}</div></div></div>`;
}

// ---------- 記一筆 ----------
const KIND_BTN = [['b', '買進'], ['s', '賣出'], ['i', '已經持有'], ['a', '股利調整']];
const KIND_SAY = { i: '不記得每一筆的話，用現在的股數和平均成本記一筆，日期填今天。這種沒有辦法跟 0050 比。', a: '實際領到的跟算的不一樣時用。同一天自動算的那筆會換成你填的，填 0 就是不算。' };
/** BRK-B 換成本站的寫法 BRK.B */
const siteCode = (text, us) => { const c = text.trim().toUpperCase(), dot = c.replace('-', '.'); return isUs(c) && us && !us.by.has(c) && us.by.has(dot) ? dot : c; };
const US_SAY = { a: '美股請填扣完稅、實際領到的美元。', i: '匯率空著就用這一天的，知道當初平均的匯率可以自己填。' };
function entry(x, init = {}, old = null) {
  const { byCode, find, exdiv, loadStock, foreign } = x, state = B.load(), f0 = { k: 'b', d: B.today(), code: '', qty: '', px: '', fee: '', tax: '', fx: '', ...old, ...init };
  let abroad = {}, asked = false;       // 打了美股代號才下載美股的價格和匯率
  let k = f0.k, bar = null, barKey = '', ownFee = Boolean(old), ownTax = Boolean(old);
  const read = f => ({ k, d: f.d.value, code: siteCode(f.code.value, abroad.us), qty: f.qty.value, px: f.px.value, fee: f.fee.value, tax: isUs(f.code.value.trim().toUpperCase()) ? '' : f.tax.value, fx: f.fx.value, discount: f.discount.value === '' ? 60 : Number(f.discount.value), old });
  const store = async (f, again) => { const v = read(f), row = await B.put(v, old); toast(old ? '改好了' : `記好了：${H.KINDS[row.k]} ${byCode.get(row.code)?.name || abroad.us?.by.get(row.code)?.name || row.code}`); if (again) x.again(); return row; };
  return dialog({
    title: old ? '修改這一筆' : '記一筆', ok: old ? '存好' : '記下來', extra: old || init.lock ? '' : '<button type="button" class="btn" data-next data-hook="hd-next">記下來，再記一筆</button>',
    body: `<div class="hd-form" data-hook="hd-form"><div class="seg wide hd-kind">${KIND_BTN.map(([v, t]) => `<button type="button" data-kind="${v}" data-hook="hd-kind-${v}">${t}</button>`).join('')}</div>
      <div class="dlg-grid"><label>日期<input name="d" type="date" min="1990-01-01" max="${B.today()}" value="${esc(f0.d)}" required></label><label>股票代號<input name="code" list="hd-codes" autocomplete="off" placeholder="例如 2330 或 NVDA" value="${esc(f0.code)}" required><datalist id="hd-codes"></datalist></label>
      <label><span data-qty></span><input name="qty" type="number" step="1" value="${esc(f0.qty)}"></label><label><span data-px></span><input name="px" type="number" step="any" min="0" value="${esc(f0.px)}"></label>
      <label data-cost><span data-fee></span><input name="fee" type="number" step="any" min="0" value="${esc(f0.fee)}"></label><label data-tax>證交稅<input name="tax" type="number" step="any" min="0" value="${esc(f0.tax)}"></label><label data-fx hidden>匯率（1 美元換多少台幣）<input name="fx" type="number" step="any" min="10" max="100" value="${esc(f0.fx)}" data-hook="hd-fx"></label><label data-cost data-cut>手續費幾折（60 = 6 折）<input name="discount" type="number" min="0" max="100" value="${state.discount}"></label></div>
      <div class="side-note hd-est" data-hook="hd-est"></div></div>`,
    collect: async f => { const r = await store(f, false); return r; },
    onReady(d, done) {
      const f = d.querySelector('form'), q = s => d.querySelector(s);
      const sync = () => {
        const v = read(f), code = v.code.trim().toUpperCase(), adj = k === 'a', trade = k === 'b' || k === 's', us = isUs(code);
        if (us && !asked) { asked = true; foreign().then(got => { abroad = got; list(); sync(); }); }
        d.querySelectorAll('[data-kind]').forEach(b => { b.classList.toggle('active', b.dataset.kind === k); b.setAttribute('aria-pressed', b.dataset.kind === k); });
        d.querySelectorAll('[data-cost]').forEach(el => { el.hidden = !trade; }); q('[data-tax]').hidden = k !== 's' || us; q('[data-fx]').hidden = !us; if (us) q('[data-cut]').hidden = true;
        f.qty.step = us ? 'any' : '1'; q('[data-fee]').textContent = us ? '手續費（美元）' : '手續費';
        q('[data-qty]').textContent = adj ? '股數增減（減少填負的）' : us ? '股數（可以有小數）' : '股數（1 張 = 1000 股）';
        q('[data-px]').textContent = us ? (adj ? '總共領到的現金（美元）' : k === 'i' ? '平均成本（一股，美元）' : '成交價（一股，美元）') : adj ? '總共領到的現金（元）' : k === 'i' ? '平均成本（一股）' : '成交價（一股）';
        const est = B.estimate(state, v, { byCode, bar, ...abroad, known: k === 's' && byCode.has(code) ? B.stockOn(state, code, v.d, { exdiv, long: long.long, old }) : null });
        f.fx.placeholder = us && abroad.fx?.at(v.d) ? `空著就用 ${abroad.fx.at(v.d)}` : '';
        if (us && !ownFee) f.fee.value = '';
        if (trade && !us) { if (!ownFee) f.fee.value = est.fee || ''; if (!ownTax) f.tax.value = k === 's' ? est.tax : ''; }
        const fee = trade ? Number(f.fee.value) || 0 : 0, tax = k === 's' && !us ? Number(f.tax.value) || 0 : 0;
        const sum = est.amount && !adj ? est.amount + (k === 's' ? -fee - tax : fee) : null, both = us && sum ? `${d2(sum)}${est.rate ? `，約 ${n0(sum * est.rate)} 元` : ''}` : `${n0(sum)} 元`;
        q('.hd-est').innerHTML = [est.name ? `<b>${esc(est.name)}</b>${bar ? `　那天收盤 ${bar[4]}` : ''}` : '', sum ? (k === 's' ? `約拿 ${both}` : `約付 ${both}`) : '', KIND_SAY[k] || '', us ? US_SAY[k] || '' : '', ...est.warn.map(w => `<span class="warn-text">${esc(w)}</span>`)].filter(Boolean).join('<br>');
        const key = `${code} ${v.d}`;
        if (key !== barKey) { barKey = key; bar = null; if (byCode.has(code)) loadStock(code).then(s => { if (barKey === key) { bar = s.bars.find(b => b[0] === v.d) ?? null; if (bar) sync(); } }).catch(() => {}); }
      };
      const list = () => { q('#hd-codes').innerHTML = [...find(f.code.value), ...(abroad.us && f.code.value.trim() ? findStocks(abroad.us.list, f.code.value) : [])].slice(0, 12).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join(''); };
      f.addEventListener('input', e => {
        if (e.target === f.fee) ownFee = f.fee.value !== ''; if (e.target === f.tax) ownTax = f.tax.value !== '';
        if (e.target === f.code) list();
        sync();
      });
      f.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.kind) { k = b.dataset.kind; ownFee = ownTax = false; sync(); }
        if ('next' in b.dataset) {
          if (!f.reportValidity()) return;
          try { await store(f, true); f.qty.value = f.px.value = f.fee.value = f.tax.value = f.fx.value = ''; ownFee = ownTax = false; d.querySelector('.dlg-msg').textContent = ''; Object.assign(state, B.load()); sync(); f.code.select(); } catch (err) { d.querySelector('.dlg-msg').textContent = err.message; }
        }
      });
      sync();
    },
  }).then(row => { if (row) x.again(); });
}

async function importFile(x) {
  const got = await dialog({ title: '匯入買賣紀錄', ok: '看看內容', body: `<p>選一個 CSV 檔。第一列要有欄位名稱：<b>日期、代號、買賣、股數、成交價</b>；手續費和交易稅可以沒有，台股會幫你估。美股代號寫 NVDA 這樣，金額用美元。</p><p class="muted small">這裡匯出的檔案可以直接匯入。券商的 Excel 檔請先另存成 CSV。檔案只在你的瀏覽器裡讀，不會上傳。</p><input name="file" type="file" accept=".csv,.txt,text/csv,text/plain" data-hook="hd-file" required>`,
    collect: async f => H.importRows(B.decode(await f.file.files[0].arrayBuffer()), { known: c => x.byCode.has(c), discount: B.load().discount, today: B.today() }) });
  if (!got) return;
  if (got.rows.some(r => r.code.includes('-'))) { const { us } = await x.foreign(); for (const r of got.rows) r.code = siteCode(r.code, us); }
  const n = got.rows.length, now = B.load().rows.length;
  if (!n) { toast(got.bad.length ? `沒有看得懂的紀錄。第 ${got.bad[0][0]} 行：${got.bad[0][1]}` : '檔案裡沒有買賣紀錄', true); return; }
  const how = await dialog({ title: `找到 ${n} 筆`, ok: '匯入', body: `<p data-hook="hd-found" data-n="${n}" data-bad="${got.bad.length}">${esc(got.rows[0].d)} 到 ${esc(got.rows.reduce((a, r) => (r.d > a ? r.d : a), ''))}，${new Set(got.rows.map(r => r.code)).size} 檔股票。</p>${got.bad.length ? `<div class="note">${got.bad.length} 行沒有匯入：<br>${got.bad.slice(0, 5).map(([l, w]) => `第 ${l} 行：${esc(w)}`).join('<br>')}${got.bad.length > 5 ? '<br>…' : ''}</div>` : ''}
    ${now ? `<label class="dlg-row"><input type="radio" name="how" value="merge" checked style="flex:none"> 加到現在的 ${now} 筆裡，一樣的不重複加</label><label class="dlg-row"><input type="radio" name="how" value="replace" style="flex:none"> 換掉現在的 ${now} 筆</label>` : ''}`, collect: f => f.how?.value || 'merge' });
  if (!how) return;
  try { const k = await B.add(got.rows, how === 'replace'); toast(k ? `匯入了 ${k} 筆` : '這些紀錄本來就有了'); x.again(); } catch (err) { toast(err.message, true); }
}

function bind(root, x, state, sum) {
  root.onclick = async e => {
    const b = e.target.closest('button'), row = e.target.closest('tr[data-code]'), a = b?.dataset.a;
    try {
      if (a === 'add') await entry(x);
      else if (a === 'import') await importFile(x);
      else if (a === 'csv') {
        downloadCSV('我的持股.csv', H.csvRows(sum, c => x.byCode.get(c)?.name || x.us?.by.get(c)?.name || ''));
        if (H.leftOut(sum)) toast('檔案裡沒有從 FinMind 查來的除權息，那些不能下載');
      } else if (a === 'watch') {
        const n = await addMany(x.byCode, sum.held.map(s => s.code));
        toast(n ? `加了 ${n} 檔到自選。選股、籌碼、行事曆、公告、警示和回測都能只看自選` : '持股都已經在自選裡了');
      }
      else if (a === 'long') {
        // 還沒接 token 的人，卡片上已經寫了會查什麼，接上就是同意；接過的再問一次，因為持股清單比單看一檔更私密
        const yes = !longHistory.hasToken() || await dialog({ title: '查股利和歷史股價', ok: '開始查', body: `<p>你的瀏覽器會用你的 token 直接向 FinMind 查你記過的每一檔，和比較用的 0050。</p><ul class="muted small"><li>${SEES}</li><li>台股一檔用 5 次查詢，美股 1 次。查過的 6 小時內不用再查。FinMind 寫免費會員每小時 600 次。</li><li>查到的資料只給你自己看，<a href="${longHistory.TERMS}" target="_blank" rel="noopener">看 FinMind 的條款</a>。</li></ul>` });
        if (yes && await askLong()) { await B.setLook(true); x.again(); }
      } else if (a === 'nolook') { await B.setLook(false); toast('好，之後不會再查'); x.again(); }
      else if (a === 'token') { if (await askLong({ change: true })) fetchLong(root, x, true); }
      else if (a === 'retry') { longHistory.retry(); fetchLong(root, x, true); }
      else if (a === 'all') { all = true; draw(root, x); }
      else if (a === 'clear') {
        if (await dialog({ title: '全部刪除', ok: '刪除', body: `<p>自己記的 ${state.rows.length} 筆買賣都會刪掉${B.where() === 'cloud' ? '，帳號裡的也會' : ''}，不能復原。要留的話先匯出。</p>` })) { await B.clear(); x.again(); }
      } else if (b?.dataset.sell) await entry(x, { k: 's', code: b.dataset.sell, qty: sum.held.find(s => s.code === b.dataset.sell).qty });
      else if (b?.dataset.log) {
        const l = (all ? sum.log : sum.log.slice(0, FIRST))[[...row.parentElement.children].indexOf(row)];
        if (b.dataset.log === 'edit') await entry(x, {}, clean(l.r));
        else if (b.dataset.log === 'fix') await entry(x, { k: 'a', d: l.d, code: l.code, qty: l.shares, px: l.cash + l.back, lock: true });
        else if (await dialog({ title: '刪除這一筆', ok: '刪除', body: `<p>${esc(l.d)} ${H.KINDS[l.r.k]} ${esc(l.code)} ${esc(x.byCode.get(l.code)?.name || x.us?.by.get(l.code)?.name || '')}</p>` })) { await B.remove(clean(l.r)); x.again(); }
      } else if (row && !b && (x.byCode.has(row.dataset.code) || x.us?.by.has(row.dataset.code))) location.hash = stockHref(row.dataset.code);
    } catch (err) { toast(err.message, true); }
  };
}
const clean = ({ i, ...r }) => r;
