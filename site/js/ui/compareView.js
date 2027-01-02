// 股票比一比的畫面：選幾檔、從同一天起算的走勢、並排的數字。計算在 compare.js。
import * as C from '../compare.js';
import * as longHistory from '../longHistory.js';
import { marginNote } from '../chips.js';
import { stockHref } from '../stockPages.js';
import { PAL } from '../colors.js';
import { has, pct } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { toast } from './widgets.js';
import { lineChart } from './strategy/lineChart.js';
import { askLong, aboutLong, openLabel, finmindCredit } from './longDialog.js';

const TITLE = { price: '價格', value: '估值', fin: '最新季報', rev: '月營收', chips: '籌碼', div: '股利' };
const WHY = { data: w => `${w}從那天才有股價`, ref: w => `${w}更早的除權息查不到參考價，不能還原`, base: w => `${w}那天分割、減資或大額除權，更早的價格不能直接比` };
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

// 這次打開網站比過的：從選單再點進來，還是上次那幾檔
let last = [], colors = new Map();
const own = new Map(), long = new Map();       // 代號 → 本站的個股檔；代號 → { doc, fin, fund } 或 { err }，用自己的 token 查來的

/**
 * ctx: { ask: { codes, span, adj } 網址寫的, byCode, rows 當天的股票, day, watch 自選, find, loadStock, events(), refs(), loadAdj(), holdersDate }
 */
export async function renderCompare(root, ctx) {
  const { byCode, day } = ctx, token = root.token = {}, alive = () => root.token === token && !root.hidden;
  const got = C.pick(ctx.ask.codes.length ? ctx.ask.codes : last.length ? last : ctx.watch.slice(0, 3), byCode), codes = last = got.codes;
  const st = { span: C.SPANS.some(s => s[0] === ctx.ask.span) ? ctx.ask.span : C.DEFAULT_SPAN, adj: ctx.ask.adj };
  colors = C.slots(colors, codes);
  const address = () => history.replaceState(null, '', C.href(codes, st)), change = list => { location.hash = C.href(list, st); };
  address();
  if (got.us.length) toast(`${got.us.join('、')} 是美股，這一頁只比台股和 ETF`, true);
  else if (got.unknown.length) toast(`找不到 ${got.unknown.join('、')}`, true);
  else if (got.over) toast(`一次最多比 ${C.MAX} 檔，後面的先不放`, true);

  if (!root.querySelector('[data-hook="compare"]')) {
    root.innerHTML = `<div class="wrap cmp" data-hook="compare"><div class="page-head"><div><h2>股票比一比</h2><p>台股和 ETF 最多 ${C.MAX} 檔並排看：走勢、估值、季報、營收、籌碼和股利。</p></div>
        <div class="head-act"><button type="button" class="btn" data-copy data-hook="cmp-copy">複製這一頁的網址</button></div></div>
      <ul class="cmp-cards" data-hook="cmp-cards"></ul>
      <div class="cmp-add"><form data-hook="cmp-form"><input name="q" list="cmp-codes" autocomplete="off" spellcheck="false" placeholder="再加一檔：代號或名稱" aria-label="再加一檔股票" data-hook="cmp-find"><button class="btn">加入</button><datalist id="cmp-codes"></datalist></form><div data-more></div></div>
      <div class="card" data-chart></div><div class="card flush" data-table></div><div data-foot></div></div>`;
  }
  const box = root.querySelector('[data-hook="compare"]'), $ = k => box.querySelector(`[data-${k}]`), form = box.querySelector('form'), cards = box.querySelector('.cmp-cards');
  box.dataset.codes = codes.join(','); box.dataset.ready = 0;
  const name = c => byCode.get(c)?.name || c, dot = c => `<i class="cmp-dot" style="background:${PAL[colors.get(c)]}"></i>`, people = list => [...new Set(list)].map(c => esc(name(c))).join('、');
  document.title = `${codes.map(name).join('、')} 比一比 · 尋牛 TradeNiu`;

  form.hidden = codes.length >= C.MAX;
  form.onsubmit = e => {
    e.preventDefault();
    const q = form.q.value.trim(), up = q.toUpperCase(), hit = byCode.has(up) ? up : ctx.find(q).find(s => byCode.has(s.code))?.code;
    if (!q) return;
    if (!hit) { toast(`找不到「${q}」，這一頁只有台股和 ETF`, true); return; }
    form.q.value = '';
    if (codes.includes(hit)) toast(`${name(hit)} 已經在裡面了`); else change([...codes, hit]);
  };
  form.q.oninput = () => { form.querySelector('datalist').innerHTML = ctx.find(form.q.value).filter(s => byCode.has(s.code)).slice(0, 12).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join(''); };
  const more = C.suggest(codes, { byCode, rows: ctx.rows, watch: ctx.watch }), plus = (label, list) => (list.length ? `<div class="chips tight"><span class="muted small">${label}</span>${list.map(c => `<button type="button" class="chip-btn" data-add="${esc(c)}" data-hook="cmp-add">＋ ${esc(name(c))}</button>`).join('')}</div>` : '');
  $('more').innerHTML = codes.length >= C.MAX ? `<p class="muted small">已經 ${C.MAX} 檔了。先拿掉一檔，才能再加。</p>` : plus(more.industry === 'ETF' ? '成交值大的 ETF' : `${esc(term(more.industry))}市值大的`, more.peers) + plus('自選', more.watch);

  drawCards(null);
  let site = { ev: { exdiv: [], disposal: [], agm: [] }, refs: null }, adjData = null, linked = false, busy = false;
  const gone = [];
  const list = () => codes.filter(c => own.has(c)).map(c => ({ code: c, doc: own.get(c), long: linked ? long.get(c)?.doc : null, fin: linked ? long.get(c)?.fin : null, fund: linked ? long.get(c)?.fund : null }));

  function drawCards(t) {
    cards.innerHTML = codes.map(c => { const s = byCode.get(c), v = t?.series.find(x => x.code === c)?.last; return `<li data-hook="cmp-stock" data-code="${esc(c)}" data-n="${has(v) ? v.toFixed(4) : ''}"><a href="${esc(stockHref(c))}" data-hook="cmp-chart-link">${logo(c, s.name)}<span><b>${esc(s.name)}</b><small>${esc(c)}</small></span></a><em class="${cls(v)}">${dot(c)}${has(v) ? pct(v) : '—'}</em><button type="button" class="rm" data-rm="${esc(c)}" data-hook="cmp-remove" title="拿掉" aria-label="拿掉 ${esc(s.name)}">✕</button></li>`; }).join('');
  }
  function draw() {
    const all = list(), spans = C.spansFor(linked), span = spans.some(s => s[0] === st.span) ? st.span : 'all', t = C.trend(all.map(x => ({ ...x, doc: x.long || x.doc })), { span, adj: st.adj, refs: site.refs });
    drawCards(t);
    const notes = [], useAdjBtn = '<button type="button" class="link-btn" data-adj data-hook="cmp-use-adj">改用還原股價</button>';
    if (span !== st.span) notes.push('<p data-hook="cmp-short">這麼長的期間要接上 token 才看得到，先看本站有的。</p>');
    if (t?.late.length) { const [l] = t.late; notes.push(`<p data-hook="cmp-late">大家都從 <b>${esc(t.from)}</b> 開始比。${WHY[l.why](people(t.late.map(x => x.code)))}。${l.why === 'base' && !st.adj ? useAdjBtn : ''}</p>`); }
    if (t?.ex.length) notes.push(`<p data-hook="cmp-ex">這段期間${people(t.ex.map(x => x.code))}有除權息。除權息那天股價會少掉一段，看起來跌得比較多。${useAdjBtn}</p>`);
    if (gone.length) notes.push(`<p>${people(gone)}的股價沒有載入，重新整理再試一次。</p>`);
    $('chart').innerHTML = `<header class="row"><h3>從同一天起算，漲跌多少</h3><div class="seg-row"><div class="seg" role="group" aria-label="期間">${spans.map(([k, label]) => `<button type="button" data-span="${k}" data-hook="cmp-span-${k}" class="${k === span ? 'active' : ''}" aria-pressed="${k === span}">${label}</button>`).join('')}</div><label class="check" title="除權息以前的價格換算成現在的基準"><input type="checkbox" data-hook="cmp-adj" ${st.adj ? 'checked' : ''}> 用還原股價</label></div></header>
      <div class="cmp-chart" data-hook="cmp-trend" data-from="${esc(t?.from || '')}" data-to="${esc(t?.to || '')}"></div><div class="cmp-notes">${notes.join('')}</div>${longBox()}`;
    const plot = $('chart').querySelector('.cmp-chart');
    if (t && t.dates.length > 1) lineChart(plot, { dates: t.dates, height: 300, zero: 0, axis: v => `${+v.toFixed(1)}%`, tip: pct, label: '從同一天起算的漲跌，數字在上面', series: t.series.map(s => ({ name: name(s.code), color: PAL[colors.get(s.code)], values: s.values })) });
    else plot.innerHTML = '<div class="chart-note">這段期間的股價不夠，畫不出來。</div>';
    drawTable(all);
    box.dataset.ready = busy ? 1 : 2;
  }

  /** 接了 token、沒接、正在查、查不到，各要說什麼 */
  function longBox() {
    if (!linked) return `<div class="cmp-long" data-hook="cmp-long"><span class="muted">想比 1 年到 10 年，或看上市股票的三大法人和每年的股利，可以接上你自己的 FinMind token。</span><button type="button" class="btn sm" data-connect data-hook="cmp-open-long">${openLabel()}</button></div>`;
    if (busy) return '<p class="muted small" data-hook="cmp-loading">用你的 token 查多年歷史…</p>';
    const bad = codes.filter(c => long.get(c)?.err); if (!bad.length) return '';
    const { err } = long.get(bad[0]);
    return `<div class="cmp-long" data-hook="cmp-error"><span>${people(bad)}的多年歷史沒載入：${esc(err.message)}。先用本站自己的資料。</span><button type="button" class="btn sm" data-retry data-hook="cmp-retry">再試一次</button>${longHistory.needsToken(err) ? '<button type="button" class="btn sm" data-change data-hook="cmp-change">換一個 token</button>' : ''}</div>`;
  }

  function drawTable(all) {
    const table = C.table(all, { byCode, day, adj: st.adj, adjData, ev: site.ev, refs: site.refs, linked }), rows = all.map(x => byCode.get(x.code)), used = linked && all.some(x => x.long || x.fund);
    const say = { price: `${md(day)} 收盤。${st.adj ? '漲跌用還原股價算，跟選股頁的「用還原股價」一樣。' : '漲跌用真正的成交價算，沒有把股利加回去。'}`, value: `用 ${md(day)} 的收盤價算。`, fin: '從年初累計到那一季，來源是公司申報的季報。', rev: '來源是公司申報的月營收。',
      chips: [ctx.holdersDate && `大戶持股是集保 ${md(ctx.holdersDate)} 的。`, marginNote(rows, day) && `${marginNote(rows, day)}。`, !linked && rows.some(s => !s.has_insti && s.market === 'TWSE') && '上市股票的三大法人沒有放進免費的開放資料，接上 token 才看得到。'].filter(Boolean).join(''), div: '殖利率是交易所公布的，用最近一年度的股利算。' };
    const cell = (c, i) => `<td data-hook="cmp-cell" data-code="${esc(all[i].code)}" data-has="${c.text ? 1 : 0}" class="${c.text ? '' : 'no'}"${c.fm ? ' data-fm="1"' : ''}>${c.text ? `<b class="${'sign' in c ? cls(c.sign) : ''}">${esc(c.text)}</b>${c.top ? `<i class="cmp-top ${c.top}">${c.top === 'hi' ? '最高' : '最低'}</i>` : ''}` : `<span>${esc(c.why)}</span>`}${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</td>`;
    $('table').innerHTML = `<div class="table-wrap"><table class="cmp-table" data-n="${all.length}" data-hook="cmp-table">${table.map(g => `<tbody data-hook="cmp-group" data-id="${g.id}"><tr class="cmp-head"><th scope="col">${TITLE[g.id]}</th>${all.map(x => `<th scope="col" title="${esc(name(x.code))}"><span>${dot(x.code)}${esc(name(x.code))}</span></th>`).join('')}</tr>
        ${g.rows.map(r => `<tr data-hook="cmp-row" data-id="${r.id}"><th scope="row"${r.tip ? ` title="${esc(r.tip)}"` : ''}>${esc(r.name)}</th>${r.cells.map(cell).join('')}</tr>`).join('')}
        ${g.id === 'fin' ? `<tr><th scope="row">看更多</th>${all.map((x, i) => g.rows.some(r => r.cells[i].text) ? `<td><a href="#/fund/${esc(x.code)}" data-hook="cmp-fund">財報與估值</a></td>` : `<td class="no"><span>${esc(g.rows[0].cells[i].why)}</span></td>`).join('')}</tr>` : ''}${g.id === 'div' ? `<tr><th scope="row">看更多</th><td colspan="${all.length}"><a href="#/calendar" data-hook="cmp-calendar">全部的除權息預告</a></td></tr>` : ''}
        ${say[g.id] || g.mixed ? `<tr class="cmp-say"><td colspan="${all.length + 1}"><p>${say[g.id]}${g.mixed ? `<b data-hook="cmp-mixed">${g.id === 'fin' ? '每家累計到的季不一樣，不能直接比大小。' : '每家公布到的月份不一樣，不能直接比大小。'}</b>` : ''}</p></td></tr>` : ''}</tbody>`).join('')}</table></div>`;
    $('foot').innerHTML = `<p class="muted small">「最高」「最低」只是這幾檔裡數字最大和最小的，不代表比較好。這裡只整理公開數字，不打分數，也不是買賣建議。</p>${used ? `<p class="muted small">${finmindCredit()}。本站沒有的歷史、上市股票的三大法人和每年的股利，由你的瀏覽器用你的 token 直接查，只給你自己看，分享網址不會帶過去。<button type="button" class="link-btn" data-about data-hook="long-about">說明</button></p>` : ''}`;
  }

  async function loadLong(force = false) {
    linked = await longHistory.isOn(true); if (!alive()) return;
    if (!linked) { long.clear(); draw(); return; }
    const need = codes.filter(c => own.has(c) && (force || !long.has(c) || long.get(c).err)); if (!need.length) { draw(); return; }
    busy = true; draw();
    await Promise.all(need.map(async c => {
      try { const [doc, fin, fund] = await Promise.all([longHistory.extend(own.get(c)), longHistory.getActs(c), longHistory.getFund(c)]); long.set(c, { doc, fin, fund }); } catch (err) { long.set(c, { err }); }
    }));
    busy = false; if (alive()) draw();
  }
  async function useAdj(on) {
    st.adj = on; address();
    if (on && !adjData) { adjData = await ctx.loadAdj(); if (!alive()) return; }
    draw();
  }

  box.onchange = e => { if (e.target.dataset.hook === 'cmp-adj') useAdj(e.target.checked); };
  box.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.rm) { if (codes.length > 1) change(codes.filter(c => c !== d.rm)); else toast('至少要留一檔。先加別的，再拿掉這一檔', true); } else if (d.add) change([...codes, d.add]);
    else if (d.span) { st.span = d.span; address(); draw(); } else if ('adj' in d) useAdj(true);
    else if ('copy' in d) { try { await navigator.clipboard.writeText(location.href); toast('網址已複製，打開就是這幾檔'); } catch { toast(`網址：${location.href}`); } }
    else if ('retry' in d) { longHistory.retry(); loadLong(); }
    else if ('connect' in d) { if (await askLong() && alive()) loadLong(); }
    else if ('change' in d) { if (await askLong({ change: true }) && alive()) loadLong(true); }
    else if ('about' in d) { if (await aboutLong() && alive()) loadLong(); }
  };

  const [ev, refs, adj] = await Promise.all([ctx.events(), ctx.refs(), st.adj ? ctx.loadAdj() : null, ...codes.filter(c => !own.has(c)).map(c => ctx.loadStock(c).then(doc => own.set(c, doc), () => gone.push(c)))]);
  if (!alive()) return;
  site = { ev, refs }; adjData = adj;
  await loadLong();
}
