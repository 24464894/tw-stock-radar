// 美股頁（試用）的畫面：左邊排行和篩選，右邊線圖。st.want 是使用者想看的來源：接了 FinMind 就先看多年歷史，按過 IEX 就留在 IEX。計算在 us.js。使用者自己的歷史資料在 usOwnView.js。
import { rows, pick, dayBars, halfHours, firstCode, SORTS, LIMIT, CREDIT, CREDIT_LINK, TERMS, yahoo, events } from '../us.js';
import { fmt, pct, has } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls, legendHtml } from './html.js';
import { logo } from './logo.js';
import { KChart } from './kchart.js';
import { Drawings } from '../drawings.js';
import * as book from '../drawingsBook.js';
import { renderDrawings } from './drawingsView.js';
import { DrawRail, shapeBar, showHint } from './drawRail.js';
import { onChange as onStore } from '../store.js';
import { onChange as onDocs } from '../userdata.js';
import { popover, askText, toast } from './widgets.js';
import { starButton, alertButton, stockLinks } from './stockNav.js';
import { renderOwn } from './usOwnView.js';
import { ownData, finmindOwn, toDoc, PROVIDERS } from '../usOwn.js';
import { isOn, needsToken, CREDIT as FM_CREDIT } from '../longHistory.js';
import { makeContext, buildStudies, SPANS, spanBars, TF } from '../workbench.js';
import { STUDIES } from '../studies.js';
import { mine as myIndicators, onMine } from '../indicator/list.js';
import { Live } from '../indicator/live.js';
import { paint, token } from './theme.js';

const st = { sort: 'amt', tf: 'm30', src: 'iex', want: 'finmind', ownTf: 'D', studies: ['ma', 'vol', 'kd'], f: { q: '', chg: '', price: '', amt: '' }, watch: false };
let chart = null, live = null, repaint = null, list = null, mine = () => [], redraw = null;
onStore(() => { if (st.watch) redraw?.(); });      // 加入或移除自選時，「只看自選」的清單馬上跟著變
const dropChart = () => { chart?.destroy(); chart = null; live?.close(); live = null; repaint = null; };
onMine(() => repaint?.());         // 帳號裡的指標讀進來了
let lines = null;                  // 這一檔的畫線：{ draw, rail, el }。換來源、換週期時線圖會重做，畫線留著
onDocs(kind => { if (kind === 'drawings' && lines && !lines.saving) { lines.draw.load(book.read(lines.code)); lines.show(); } });
document.addEventListener('keydown', e => {
  if (!lines?.el.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  if (lines.rail.key(e)) e.preventDefault();
});
export const destroyUs = () => { dropChart(); redraw = null; lines = null; };

// 30 分 K 的時間軸：每天標一次日期，其他標時間
class UsChart extends KChart {
  /** 拆股和原因不明的跳動，標在那天第一根的下方。marks：Map(第幾根 → { kind, text }) */
  _drawMarks(from, to) {
    const { ctx } = this, y = this.h - 24;
    for (const [i, m] of this.marks || []) {
      if (i < from || i > to) continue;
      const x = this.xOf(i), split = m.kind === 'split', color = token(split ? '--blue' : '--accent');
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y - 12, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = token(split ? '--on-color' : '--on-accent'); ctx.textAlign = 'center'; ctx.fillText(split ? '拆' : '？', x, y - 8);
    }
  }
  _drawTimeAxis(from, to) {
    this._drawMarks(from, to);
    if (this.own) { super._drawTimeAxis(from, to); return; }
    const { ctx } = this, y = this.h - 24; let last = -Infinity, day = null;
    ctx.fillStyle = token('--chart-sep'); ctx.fillRect(0, y, this.w, 1); ctx.fillStyle = token('--chart-text'); ctx.textAlign = 'center';
    for (let i = from; i <= to; i++) {
      const [d, t] = this.times[i].split(' '), x = this.xOf(i), first = d !== day; day = d;
      if (!first || x - last < 44 || x < 16 || x > this.plotRight - 10) continue;
      ctx.fillText(`${Number(d.slice(5, 7))}/${Number(d.slice(8))}`, x, y + 12);
      if (t) { ctx.strokeStyle = token('--chart-grid'); ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, y); ctx.stroke(); }
      last = x;
    }
  }
}

const money = v => (v >= 1e8 ? `${(v / 1e8).toFixed(1)} 億` : `${Math.round(v / 1e4).toLocaleString()} 萬`);

/** watch()：自選裡的美股 */
export async function renderUs(root, { code, daily, m30, byCode, watch, onAlert }) {
  destroyUs(); mine = watch;
  const tk = root.token = {}, alive = () => root.token === tk;
  document.title = '美股（試用）· 尋牛 TradeNiu';
  let doc;
  try { doc = await daily(); } catch (err) {
    if (alive()) root.innerHTML = `<div class="wrap"><div class="card center"><h3>美股資料讀不到</h3><p class="muted">${esc(err.message)}</p></div></div>`;
    return;
  }
  if (!alive()) return;
  list = rows(doc);
  const by = new Map(list.map(r => [r.code, r])), lost = code && !by.has(code) ? code : null, now = by.get(code) || by.get(firstCode(list));
  const input = (k, label, unit) => `<label>${label} <input name="${k}" data-hook="us-min-${k}" type="number" step="any" placeholder="不限" value="${esc(st.f[k])}"> ${unit}</label>`;
  root.innerHTML = `<div class="wrap us">
    <div class="page-head"><div><h2>美股 <span class="tag warn">試用</span></h2><p>${doc.days[0]} 到 ${doc.days.at(-1)}，${list.length.toLocaleString()} 檔 IEX 上常成交的股票和 ETF</p></div></div>
    <p class="us-note" data-hook="us-note"><b>只有 IEX 一家交易所的成交，僅供參考，不能當作買賣依據。</b>價格是 IEX 的最後成交價，不是官方收盤價，可能差一點。成交量也只有 IEX 的，不是全市場。</p>
    <div class="us-main">
      <div class="card us-side">
        <form class="us-form" data-hook="us-form"><input name="q" data-hook="us-q" type="search" placeholder="代號或中文名稱" value="${esc(st.f.q)}" autocomplete="off" aria-label="搜尋美股">
          <div class="us-min">${input('chg', '今天漲跌至少', '%')}${input('price', '股價至少', '美元')}${input('amt', 'IEX 成交值至少', '百萬美元')}</div>
          <label class="check"><input type="checkbox" name="watch" data-hook="us-watch" ${st.watch ? 'checked' : ''}> 只看自選</label></form>
        <div class="seg us-sort">${SORTS.map(([k, t]) => `<button type="button" data-sort="${k}" data-hook="us-sort-${k}">${t}</button>`).join('')}</div>
        <p class="muted small" data-hook="us-count"></p>
        <div class="table-wrap us-list"><table class="grid"><thead><tr><th>股票</th><th>價格</th><th>漲跌</th><th>${+doc.days[0].slice(5, 7)}/${+doc.days[0].slice(8)} 起</th></tr></thead><tbody data-hook="us-rows"></tbody></table></div>
      </div>
      <div class="card us-chart">
        ${lost ? `<p class="warn-text" data-hook="us-lost">${esc(lost)} 在 IEX 成交太少，或不是美股代號，先給你看 ${esc(now.code)}。</p>` : ''}
        <header class="row"><div class="with-logo">${logo(now.code, now.name, 'lg')}<div><h3>${esc(now.code)} <small class="muted">${esc(now.name)}</small></h3>
          <div class="q-price ${cls(now.diff)}" data-hook="us-price" data-code="${esc(now.code)}">${fmt(now.close)}<small>${has(now.diff) ? `${now.diff > 0 ? '+' : ''}${fmt(now.diff)}　${pct(now.chg)}` : ''}</small></div></div></div>
          <div class="us-tools">${starButton(byCode, now.code)}${alertButton(now.code)}${stockLinks(now.code, 'us')}<div class="seg" data-hook="us-src"></div><div class="seg" data-hook="us-tfs"></div><button type="button" class="tb" data-a="studies" data-hook="us-studies" hidden><b>＋</b> 指標</button></div></header>
        <div class="draw-rail flat" data-hook="us-rail" role="toolbar" aria-label="畫線工具"></div>
        <div class="us-canvas" data-hook="us-canvas"></div>
        <div class="us-spans seg" data-hook="us-spans" hidden>${SPANS.map(([k, t, n]) => `<button type="button" data-span="${n}" data-hook="us-span-${k}">${t}</button>`).join('')}</div>
        <p class="muted small" data-hook="us-tip"></p>
        <ul class="us-events small" data-hook="us-events" hidden></ul>
        ${yahoo(now.code) ? `<p class="small"><a href="${yahoo(now.code)}" target="_blank" rel="noopener noreferrer" data-hook="us-yahoo">到雅虎財經看 ${esc(now.code)} 更早的走勢 ↗</a></p>` : ''}
        <div class="kv">${[['開', fmt(now.open)], ['高', fmt(now.high)], ['低', fmt(now.low)], ['IEX 成交值中位數', `${money(now.amt)}美元`]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      </div>
    </div>
    <div data-hook="us-own-box"></div>
    <p class="muted small" data-hook="us-credit">${CREDIT}<a href="${TERMS}" target="_blank" rel="noopener">${CREDIT_LINK}</a>.</p></div>`;
  lines = drawLines(root, now.code, onAlert);
  drawList(root, now.code); redraw = () => drawList(root, now.code);
  const form = root.querySelector('form');
  form.onsubmit = e => e.preventDefault();
  form.oninput = e => { if (e.target.name === 'watch') st.watch = e.target.checked; else st.f[e.target.name] = e.target.value; drawList(root, now.code); };
  const own = root.querySelector('[data-hook="us-own-box"]'), at = { doc, m30, code: now.code, name: now.name, alive };
  /** 自己的資料有變動：kind 是要切過去看的來源，null 就不換 */
  let fm = { state: 'off' }, turn = 0;
  const changed = async kind => {
    if (kind) st.want = kind;
    at.own = { ...await ownData(now.code), finmind: fm.got }; if (!alive()) return;
    st.src = at.own[st.want] ? st.want : 'iex';
    renderOwn(own, { code: now.code, name: now.name, own: at.own, fm, src: st.src, changed, reload: load });
    await drawChart(root, at);
    if (kind && kind !== 'iex' && alive()) root.querySelector('[data-hook="us-canvas"]').scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  /** 用使用者的 FinMind token 查這一檔。先畫 IEX，查到了再換上去 */
  const load = async show => {
    if (show) st.want = 'finmind';
    const my = ++turn, still = () => alive() && my === turn;
    fm = { state: await isOn(true) ? 'loading' : 'off' }; if (!still()) return;
    await changed(null); if (fm.state === 'off' || !still()) return;
    try { const got = await finmindOwn(now.code); if (!still()) return; fm = got ? { state: 'on', got } : { state: 'off' }; } catch (err) { if (!still()) return; fm = { state: 'failed', error: err.message, needsToken: needsToken(err) }; }
    await changed(null);
  };
  // 線圖外框也有 data-tf、data-src（給測試看的），所以只認按鈕，不然拖完線圖一放開就會重畫、彈回原位
  root.onclick = e => {
    const s = e.target.closest('[data-sort]'), t = e.target.closest('button[data-tf]'), r = e.target.closest('[data-us]'), q = e.target.closest('button[data-src]'), p = e.target.closest('[data-span]'), a = e.target.closest('[data-a="studies"]');
    if (s) { st.sort = s.dataset.sort; drawList(root, now.code); }
    if (t) { st[st.src === 'iex' ? 'tf' : 'ownTf'] = t.dataset.tf; drawChart(root, at); }
    if (r) location.hash = `#/us/${encodeURIComponent(r.dataset.us)}`;
    if (q) changed(q.dataset.src);
    if (p) chart?.showLast(spanBars(chart.times, Number(p.dataset.span)));
    if (a) studyMenu(a, () => drawChart(root, at));
  };
  root.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset?.us) location.hash = `#/us/${encodeURIComponent(e.target.dataset.us)}`; };
  await load();
}

/** 畫線：跟台股線圖同一套工具，存在同一個地方 */
function drawLines(root, code, onAlert) {
  const el = root.querySelector('[data-hook="us-canvas"]'), me = { code, el, saving: false, show() { el.dataset.shapes = me.draw.shapes.length; chart?.draw(); } };
  me.draw = new Drawings({
    onChange: shapes => { try { me.saving = true; book.write(code, shapes); } catch (err) { toast(err.message, true); } finally { me.saving = false; } me.show(); },
    onSelect: s => shapeBar(el, me.draw, s, { redraw: me.show, alert: price => onAlert(code, Math.round(price * 100) / 100) }), askText,
    onStep: () => me.rail.sync(), onDone: msg => { if (msg) toast(msg, true); me.rail.sync(); me.show(); },
  });
  me.rail = new DrawRail(root.querySelector('[data-hook="us-rail"]'), { draws: () => [me.draw], active: () => me.draw, name: () => code, hint: text => showHint(el, text), redraw: me.show });
  me.draw.load(book.read(code)); me.rail.sync(); me.show();
  return me;
}
/** 線圖重做以後，把畫線接上去。since 是這張圖從哪天開始 */
function attachLines(since) {
  if (!lines) return;                // 資料慢慢讀進來時，使用者已經到別頁了
  const { draw } = lines; draw.since = since.slice(0, 10); draw.draft = null;
  chart.overlay = draw; chart.drawOverlay = c => renderDrawings(draw, c);
  draw.select(null); lines.rail.sync();
}

function drawList(root, code) {
  const got = pick(list, { ...st.f, only: st.watch ? new Set(mine()) : null }, st.sort);
  root.querySelectorAll('[data-sort]').forEach(b => { b.classList.toggle('active', b.dataset.sort === st.sort); b.setAttribute('aria-pressed', b.dataset.sort === st.sort); });
  const n = root.querySelector('[data-hook="us-count"]'); n.dataset.n = got.length;
  n.textContent = got.length > LIMIT ? `符合 ${got.length.toLocaleString()} 檔，列出前 ${LIMIT} 檔` : `符合 ${got.length} 檔`;
  root.querySelector('[data-hook="us-rows"]').innerHTML = got.slice(0, LIMIT).map(r => `<tr data-us="${esc(r.code)}" data-hook="us-row" data-code="${esc(r.code)}" tabindex="0" class="${r.code === code ? 'on' : ''}"><td>${logo(r.code, r.name, 'sm')}<b>${esc(r.code)}</b> <small class="muted">${esc(r.name)}</small></td><td>${fmt(r.close)}</td><td class="${cls(r.chg)}">${pct(r.chg)}</td><td class="${cls(r.total)}">${pct(r.total)}</td></tr>`).join('');
}

/** 籌碼、除權息是台股才有的資料，不列出來 */
const OK = STUDIES.filter(s => s.group !== '籌碼' && s.key !== 'events');
function studyMenu(anchor, redraw) {
  const box = (k, name) => `<label class="check"><input type="checkbox" value="${esc(k)}" data-hook="us-study-${esc(k)}" ${st.studies.includes(k) ? 'checked' : ''}> ${esc(name)}</label>`;
  popover(anchor, el => {
    el.innerHTML = `<fieldset class="us-study"><legend>自己寫的指標</legend>${myIndicators().map(m => box(m.key, m.name)).join('') || '<span class="muted small">還沒有。先到台股的線圖上按「寫指標」。</span>'}</fieldset>` + [...new Set(OK.map(s => s.group))].map(g => `<fieldset class="us-study"><legend>${g}</legend>${OK.filter(s => s.group === g).map(s => box(s.key, s.label)).join('')}</fieldset>`).join('');
    el.onchange = e => { const k = e.target.value; st.studies = e.target.checked ? [...st.studies, k] : st.studies.filter(x => x !== k); redraw(); };
  });
}
const seg = (root, hook, attr, items, on) => { const el = root.querySelector(`[data-hook="${hook}"]`); el.innerHTML = items.map(([k, t]) => `<button type="button" data-${attr}="${k}" data-hook="us-${attr}-${k}" aria-pressed="${k === on}" class="${k === on ? 'active' : ''}">${t}</button>`).join(''); el.hidden = items.length < 2; };

async function drawChart(root, at) {
  const { doc, m30, code, name, alive } = at, mine = at.own?.[st.src];
  const $ = h => root.querySelector(`[data-hook="${h}"]`), box = $('us-canvas'), tip = $('us-tip'), notes = $('us-events');
  seg(root, 'us-src', 'src', [['iex', 'IEX'], ...(at.own?.finmind ? [['finmind', 'FinMind']] : []), ...(at.own?.key ? [['key', PROVIDERS[at.own.key.id].name]] : []), ...(at.own?.file ? [['file', '我的檔案']] : [])], st.src);
  $('us-studies').hidden = $('us-spans').hidden = !mine;
  if (mine) {
    seg(root, 'us-tfs', 'tf', TF, st.ownTf);
    notes.hidden = true;
    tip.textContent = `這張圖用的是你自己的資料：${mine.label}。${term(mine.note)}。${mine.kind === 'finmind' ? FM_CREDIT : ''}`;
    drawOwn(box, mine, name);
    return;
  }
  let bars = [], note = '';
  if (st.tf === 'm30') {
    try { bars = halfHours(await m30(), code); note = bars.length ? '每根 30 分鐘，美東時間。' : '30 分 K 只做 IEX 成交最多的 300 檔，這檔先看日 K。'; }
    catch { note = '30 分 K 讀不到，先看日 K。'; }
    if (!alive()) return;
  }
  const used = bars.length ? 'm30' : 'day';
  if (used === 'day') bars = dayBars(doc, code);
  seg(root, 'us-tfs', 'tf', [['m30', '30 分'], ['day', '日']], used);
  tip.textContent = `${note}拆股查到公司公告才還原，股利沒有還原。`;
  const marks = events(doc, code);
  notes.hidden = !marks.length;
  notes.innerHTML = marks.map(m => (m.kind === 'split' ? `<li data-kind="split"><b>${m.day} 拆股：</b>${m.text}，之前的價格已還原。${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">看公司公告 ↗</a>` : ''}</li>`
    : `<li data-kind="jump"><b>${m.day} 原因不明的大跳動：</b>${m.text}。沒有查到拆股公告，價格照原樣顯示。</li>`)).join('');
  dropChart();
  box.dataset.tf = used; box.dataset.n = bars.length; box.dataset.src = 'iex'; box.dataset.marks = marks.length;
  chart = new UsChart(box, { free: true });
  attachLines(bars[0]?.[0] || '');
  chart.marks = new Map(marks.map(m => [bars.findIndex(b => b[0].startsWith(m.day)), m]));
  const up = paint('var(--up)/.5'), down = paint('var(--down)/.5');
  const legend = i => { const b = bars[i]; return b ? `<div class="lg-ohlc"><span class="date">${esc(b[0])}</span><span><em>開</em>${fmt(b[1])}</span><span><em>高</em>${fmt(b[2])}</span><span><em>低</em>${fmt(b[3])}</span><span class="${cls(b[4] - b[1])}"><em>收</em>${fmt(b[4])}</span><span><em>IEX 量</em>${b[5].toLocaleString()} 股</span></div>` : ''; };
  chart.setData(bars, [{ key: 'main', weight: 1, legend, series: [
    { type: 'vol', values: bars.map(b => b[5]), colors: bars.map(b => (b[4] >= b[1] ? up : down)) },
    { type: 'candle', style: 'candle', bars: null }] }]);
}

/** 使用者自己的資料：日、週、月 K 加指標，跟台股線圖用同一套指標 */
function drawOwn(box, own, name) {
  const x = makeContext(toDoc(own, name), st.ownTf);
  dropChart();
  box.dataset.tf = st.ownTf; box.dataset.n = x.bars.length; box.dataset.src = own.kind; box.dataset.marks = 0;
  chart = new UsChart(box, { free: true }); chart.own = true; attachLines(x.day[0]?.[0] || '');
  live = new Live(() => repaint?.()); repaint = () => { if (live) paintOwn(box, x, true); };
  paintOwn(box, x);
  chart.showLast(spanBars(x.times, 12));
}
function paintOwn(box, x, keepView = false) {
  const { overlays, panes, paint: bars } = buildStudies(x, st.studies.map(key => ({ key, p: {}, name: myIndicators().find(m => m.key === key)?.name })), false, 'candle', live);
  box.dataset.mine = panes.concat(overlays).filter(q => q.mine).map(q => q.mine).join(' ');
  const height = Math.max(64, Math.min(110, Math.round(box.clientHeight * 0.5 / Math.max(1, panes.length))));
  const row = q => i => `<div class="lg-row"><span class="lg-name">${esc(q.label)}</span>${legendHtml(q.legend(i))}</div>`, rows = overlays.filter(q => q.legend).map(row);
  const legend = i => { const b = x.bars[i], g = x.chg[i]; return b ? `<div class="lg-ohlc"><span class="date">${b[0]}</span><span><em>開</em>${fmt(b[1])}</span><span><em>高</em>${fmt(b[2])}</span><span><em>低</em>${fmt(b[3])}</span><span class="${cls(g)}"><em>收</em>${fmt(b[4])}${g === null ? '' : ` (${pct(x.pct(i))})`}</span><span><em>量</em>${Math.round(b[5]).toLocaleString()} 股</span></div>${rows.map(r => r(i)).join('')}` : ''; };
  chart.setData(x.bars, [{ key: 'main', legend, series: [{ type: 'candle', style: 'candle', bars: null, colors: bars }, ...overlays.flatMap(q => q.series)] },
    ...panes.map(q => ({ key: q.key, height: q.height || Math.max(height, Math.min(q.need || 0, Math.round(box.clientHeight * 0.4))), fixed: q.fixed, levels: q.levels, series: q.series, legend: i => `<span class="lg-name">${esc(q.label)}</span>${legendHtml(q.legend(i))}` }))], { keepView });
}
