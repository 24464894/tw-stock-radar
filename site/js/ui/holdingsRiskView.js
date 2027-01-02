// 持股分析的畫面（「我的持股」的第二個分頁）。計算在 holdingsRisk.js，持股和查歷史在 holdingsBook.js。
// 持股是私人的：這一頁沒有分享圖，也沒有匯出。
import * as R from '../holdingsRisk.js';
import * as B from '../holdingsBook.js';
import { PAL } from '../colors.js';
import { has } from '../format.js';
import { term } from '../i18n.js';
import { freshRows } from '../screener.js';
import { isUs, stockHref } from '../stockPages.js';
import { rates } from '../fx.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { miniChart } from './miniChart.js';
import { finmindCredit } from './longDialog.js';
import { iexCredit } from './stockNav.js';

const OTC_SINCE = '2026-11-16';        // 上櫃從這天起有官方的除權息參考價 (data/refs.json)
const SHOW = 10;        // 長條最多列幾檔，其他的合在一起
let drawn = 0, long = { key: null, long: new Map(), bad: [] };
const n0 = v => (Math.round(v) || 0).toLocaleString(), p1 = v => (has(v) ? `${(Math.round(v * 10) / 10 || 0).toFixed(1)}%` : '—'), p2 = v => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`, ymd = d => `${d.slice(0, 4)}/${md(d)}`;

/** 「我的持股」上面的兩個分頁，兩頁共用 */
export const holdTabs = on => `<nav class="seg-tabs rk-tabs" aria-label="我的持股分頁"><a class="seg-btn ${on === 'holdings' ? 'active' : ''}" href="#/holdings" data-hook="tab-holdings">庫存和損益</a><a class="seg-btn ${on === 'risk' ? 'active' : ''}" href="#/holdings/analysis" data-hook="tab-risk">持股分析</a></nav>`;

/** ctx: { snapshot, byCode, day, events(), usQuotes(), fx(), moves() } */
export async function renderRisk(root, ctx) {
  const my = ++drawn, gone = () => my !== drawn || root.hidden;
  if (!root.querySelector('[data-hook="risk"]')) root.innerHTML = '<div class="wrap"><p class="muted">載入中…</p></div>';
  const [ev, look] = await Promise.all([ctx.events(), B.refresh().then(B.mayLook)]);
  if (gone()) return;
  const { rows } = B.load();
  if (!rows.length) { root.innerHTML = empty(); return; }
  const [doc, ...foreign] = await Promise.all([ctx.moves(), ...(rows.some(r => isUs(r.code)) ? [ctx.usQuotes(), ctx.fx()] : [])]);
  if (gone()) return;
  const x = { ...ctx, ev, look, doc, us: foreign[0], fx: rates(foreign[1]) }, key = JSON.stringify(rows.map(r => [r.code, r.d]));
  if (!look) long = { key: null, long: new Map(), bad: [] };
  draw(root, x, look && long.key !== key);
  // 在持股頁同意過查歷史的才查。跟持股頁用同一份暫存，查過的不會再查
  if (look && long.key !== key) {
    const got = await B.loadLong(rows);
    if (gone()) return;
    long = { key, ...got }; draw(root, x);
  }
}

const HEAD = '<h2>持股分析</h2><p>錢集中在哪裡、跟大盤比晃得多大。只描述現在的樣子，不打分數，也不是買賣建議。</p>';
const empty = () => `<div class="wrap rk" data-hook="risk" data-n="0">${holdTabs('risk')}<div class="page-head"><div>${HEAD}</div></div>
  <div class="card center"><h3>先記下你有哪些股票</h3><p class="muted">不記得以前每一筆也沒關係，填現在的股數就能分析。</p><p><a class="btn primary" href="#/holdings" data-hook="rk-holdings">去記持股</a></p></div></div>`;

const GROUP = { etf: 'ETF', bond: '債券 ETF', geared: '槓桿和反向 ETF', us: '美股', none: '沒有產業資料' };
const groupName = k => GROUP[k] || term(k);

function draw(root, x, loading = false) {
  const { byCode, day, ev, us, fx, doc, snapshot } = x, sum = B.summary(B.load(), { byCode, day, exdiv: ev.exdiv, long: long.long, us, fx });
  const name = c => byCode.get(c)?.name || us?.by.get(c)?.name || c, names = l => `${l.slice(0, 5).map(c => esc(name(c))).join('、')}${l.length > 5 ? ` 等 ${l.length} 檔` : ''}`;
  const s = R.spread(sum.held, byCode, R.marketShares(freshRows(snapshot.stocks)));
  if (!s.n) {
    root.innerHTML = `<div class="wrap rk" data-hook="risk" data-n="0">${holdTabs('risk')}<div class="page-head"><div>${HEAD}</div></div><div class="card center"><h3>現在沒有可以分析的庫存</h3><p class="muted">${s.off.length ? `${names(s.off)} 查不到現價或匯率。` : '記的股票都賣光了。'}</p><p><a class="btn" href="#/holdings" data-hook="rk-holdings">回我的持股</a></p></div></div>`;
    return;
  }
  const r = R.risk(sum.held, { doc, long: long.long, fx }), early = sum.gaps.find(g => g.k === 'long')?.codes || [];
  const tile = (hook, k, v, sub, n) => `<div class="tile"><em>${k}</em><b data-hook="${hook}" data-n="${n}">${v}</b><span>${sub}</span></div>`;
  root.innerHTML = `<div class="wrap rk" data-hook="risk" data-n="${s.n}" data-ok="${r.ok}">${holdTabs('risk')}
    <div class="page-head"><div>${HEAD}</div></div>
    <section class="tiles">${tile('rk-top', '最大的一檔', p1(s.top.w), esc(name(s.top.code)), s.top.w.toFixed(2))}
      ${tile('rk-top3', '前三大合計', p1(s.top3), `總共 ${s.n} 檔，市值 ${n0(s.mv)} 元`, s.top3.toFixed(2))}
      ${tile('rk-even', '集中的程度', `約 ${s.even.toFixed(1)}<small> 檔</small>`, '相當於平均分在這麼多檔', s.even.toFixed(3))}
      ${r.ok ? tile('rk-move', '平均一天漲或跌', p1(r.me.move), `約 ${n0(r.mv * r.me.move / 100)} 元，0050 是 ${p1(r.bench.move)}`, r.me.move.toFixed(3)) : tile('rk-move', '平均一天漲或跌', '—', '資料不夠，還不能算', '')}</section>
    ${notes({ s, r, x, early, names, loading })}
    ${spreadCard(s, name, fx)}
    ${r.ok ? swingCard(r, names, r.from < OTC_SINCE && r.rows.some(u => byCode.get(u.code)?.market === 'TPEx' && !long.long.has(u.code))) + partCard(r, name) + pairCard(r, name) : ''}
    <p class="muted small">算到 ${esc(day)} 收盤，計算都在你的瀏覽器裡做。佔比是市值除以全部庫存的市值。產業和總市值用本站每天更新的官方資料；ETF 裡面裝了哪些股票，本站沒有資料，所以分開列，沒有拆進各個產業。過去的波動不代表以後。這裡只整理數字，不是投資建議。${r.fm && r.ok ? `一部分股價來自：${finmindCredit()}。` : ''}</p>${s.usd ? iexCredit() : ''}</div>`;
  const box = root.querySelector('.rk-line');
  if (box) miniChart(box, { title: '照現在的比例往回算', sub: '含股利，從 0% 開始', type: 'line', labels: r.days.map(md), height: 220, fmt: v => `${Math.round(v)}%`, series: [{ name: '你的持股', values: r.me.line, color: PAL[3] }, { name: '0050', values: r.bench.line, color: PAL[0] }] });
}

const WHY = { us: '美股，本站免費的股價只有最近幾天', new: `股價資料不到 ${R.MIN_DAYS} 天`, none: '沒有股價資料' };
function notes({ s, r, x, early, names, loading }) {
  const out = [], why = Object.entries(WHY).map(([k, t]) => { const l = r.left.filter(o => o.why === k).map(o => o.code); return l.length ? `${names(l)}（${t}）` : ''; }).filter(Boolean).join('、');
  if (s.off.length) out.push(`<span data-hook="rk-off">${names(s.off)} 查不到現價或匯率，整頁都沒有算進去。</span>`);
  if (loading) out.push('<span data-hook="rk-loading">用你的 FinMind token 查歷史股價…</span>');
  else if (!r.ok) out.push(`<span data-hook="rk-thin">${x.doc ? `能算波動的只佔市值 ${p1(r.cover)}，太少了，所以先不算跟 0050 比的部分。` : '每天漲跌的資料還沒準備好，所以先不算跟 0050 比的部分。明天再來看看。'}${why && x.doc ? `沒有算進去的：${why}。` : ''}</span>`);
  else if (why) out.push(`<span data-hook="rk-left">下面的波動只算到市值的 ${p1(r.cover)}。沒有算進去的：${why}。</span>`);
  if (!loading && r.left.some(o => o.why !== 'none') && !x.look) out.push('用你自己的 FinMind token（免費註冊就有）查，美股和本站資料太短的股票也能算。<a class="btn sm" href="#/holdings" data-hook="rk-long">到我的持股打開</a>');
  if (!loading && x.look && long.bad.length) out.push(`${names(long.bad)} 沒查到歷史資料。<a class="btn sm" href="#/holdings">到我的持股再查一次</a>`);
  if (early.length && !loading) out.push(`<span data-hook="rk-early">${names(early)} 買進以後的配股和分割還沒算進去，股數和佔比可能不對。<a href="#/holdings">到我的持股看怎麼補</a></span>`);
  return out.length ? `<div class="note dv-note" data-hook="rk-note">${out.map(t => `<p>${t}</p>`).join('')}</div>` : '';
}

/** 一條長條，整條就是 100%。mark：對照的位置，畫一條短線 */
const bar = ({ hook, key, label, w, sub = '', href = '', mark = null }) => `<li data-hook="${hook}" data-key="${esc(key)}" data-w="${w.toFixed(2)}"><span class="rk-name">${href ? `<a href="${esc(href)}">${label}</a>` : label}</span><i><u style="width:${Math.max(0.5, w).toFixed(2)}%"></u>${has(mark) ? `<s style="left:${mark.toFixed(2)}%"></s>` : ''}</i><b>${p1(w)}</b>${sub ? `<small>${sub}</small>` : ''}</li>`;
function spreadCard(s, name, fx) {
  const top = s.rows.slice(0, SHOW), rest = s.rows.slice(SHOW), restW = rest.reduce((a, r) => a + r.w, 0), usd = s.mv * s.usd / 100;
  return `<div class="card"><h3>錢放在哪裡</h3><div class="rk-two">
    <div><h4>每一檔</h4><ul class="rk-bars">${top.map(r => bar({ hook: 'rk-stock', key: r.code, label: `${logo(r.code, r.name, 'sm')}${esc(name(r.code))}`, w: r.w, href: stockHref(r.code) })).join('')}${rest.length ? bar({ hook: 'rk-rest', key: 'rest', label: `其他 ${rest.length} 檔`, w: restW }) : ''}</ul></div>
    <div><h4>產業</h4><ul class="rk-bars">${s.groups.map(g => bar({ hook: 'rk-group', key: g.key, label: `${esc(groupName(g.key))} <em>${g.codes.length} 檔</em>`, w: g.w, mark: g.market, sub: has(g.market) ? `白線：佔台股總市值 ${p1(g.market)}` : '' })).join('')}</ul></div></div>
    ${s.usd ? `<p class="muted" data-hook="rk-usd" data-n="${s.usd.toFixed(2)}">用美元計價的佔 ${p1(s.usd)}。${fx?.now ? `美元每漲或跌 1 元台幣，市值大約差 ${n0(usd / fx.now[1])} 元。` : ''}</p>` : ''}</div>`;
}

function swingCard(r, names, otc) {
  const same = r.beta >= 0, cash = Math.abs(r.beta) / 100 * r.mv;
  const fall = d => (d.to ? `最多跌過 ${p1(-d.pct)}（${d.from ? ymd(d.from) : ymd(r.from)} 到 ${md(d.to)}）` : '這段時間沒有跌過');
  const col = (hook, t, a) => `<div data-hook="${hook}" data-vol="${a.vol.toFixed(2)}" data-dd="${a.dd.pct.toFixed(2)}"><em>${t}</em><b>${p1(a.move)}</b><span>平均一天漲或跌</span><span>年化波動率 ${p1(a.vol)}</span><span>${fall(a.dd)}</span></div>`;
  return `<div class="card" data-hook="rk-swing" data-from="${esc(r.from)}" data-days="${r.n}"><h3>跟 0050 比，晃得多大</h3>
    <p class="hd-say" data-hook="rk-beta" data-n="${r.beta.toFixed(3)}">0050 漲跌 1% 的日子，你的持股平均${same ? '同方向' : '反方向'}動 <b>${Math.abs(r.beta).toFixed(2)}%</b>，現在大約是 ${n0(cash)} 元。</p>
    <div class="hd-two-col rk-col">${col('rk-me', '你的持股', r.me)}${col('rk-bench', '0050', r.bench)}</div><div class="rk-line" data-hook="rk-line"></div>
    <p class="muted small">用 ${ymd(r.from)} 到 ${ymd(r.to)} 的 ${r.n} 個交易日算。${r.short.length ? `從這天開始，是因為 ${names(r.short)} 的股價資料只到這裡。` : ''}這是假設這段時間每天都照你現在的比例持有，不是你真的賺賠。跟 0050 的同步程度是 ${r.corr === null ? '—' : r.corr.toFixed(2)}（1 是完全一起動，0 是沒有關係），越低，上面那句話越不準。漲跌把股利加回來算${r.skipped ? `，有 ${r.skipped} 天因為除權息或缺資料算不準，沒有放進來` : ''}。${otc ? '上櫃股票在 2026 年 11 月以前的除息看不出來，那天會多算成下跌。' : ''}</p></div>`;
}

function partCard(r, name) {
  return `<div class="card flush"><header><h3>每一檔讓整體晃多少</h3></header><div class="table-wrap"><table class="grid rk-part"><thead><tr><th>股票</th><th>佔市值</th><th>佔波動</th><th>平均一天</th><th>0050 動 1%</th></tr></thead><tbody>${r.rows.map(u => `<tr data-hook="rk-part" data-code="${esc(u.code)}" data-part="${has(u.part) ? u.part.toFixed(2) : ''}"><td><a href="${esc(stockHref(u.code))}">${logo(u.code, u.name, 'sm')}${esc(name(u.code))}</a></td><td>${p1(u.w)}</td><td><b>${p1(u.part)}</b></td><td>${p1(u.move)}</td><td>${has(u.beta) ? p2(u.beta) : '—'}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small pad-x">「佔波動」比「佔市值」高，代表這一檔讓整體晃得比它的份量多。負的代表它常跟其他持股反方向，讓整體晃得少一點。${r.cover < 99.95 ? '這裡的佔市值只在能算波動的股票裡面分，所以跟上面的不一樣。' : ''}</p></div>`;
}

function pairCard(r, name) {
  const top = r.pairs.slice(0, 3), low = r.pairs.length > 3 ? r.pairs.at(-1) : null, two = (p, hook) => `<li data-hook="${hook}" data-a="${esc(p.a)}" data-b="${esc(p.b)}"><b>${esc(name(p.a))}</b>和<b>${esc(name(p.b))}</b><span>${p.corr.toFixed(2)}</span></li>`;
  const days = `<div><h4>跌最多的幾天</h4>${r.worst.length ? `<ul class="plain rk-days">${r.worst.map(w => `<li data-hook="rk-worst" data-d="${esc(w.d)}"><b>${ymd(w.d)}</b><span><b class="${cls(w.me)}">${p2(w.me)}</b><small>約 ${n0(w.cash)} 元，0050 ${p2(w.bench)}</small></span></li>`).join('')}</ul><p class="muted small">金額照現在的市值換算，是同樣的事今天再發生一次會差多少。</p>` : '<p class="muted">這段時間沒有跌的日子。</p>'}</div>`;
  return `<div class="card"><div class="rk-two">${r.pairs.length ? `<div><h4>最常一起漲跌</h4><ul class="plain" data-hook="rk-pairs">${top.map(p => two(p, 'rk-pair')).join('')}</ul>${low ? `<h4 class="rk-low">最不一起動</h4><ul class="plain">${two(low, 'rk-pair-low')}</ul>` : ''}<p class="muted small">數字是同步程度：1 是每天一起漲跌，0 是沒有關係，負的是常反方向。</p></div>` : ''}${days}</div></div>`;
}
