// 美股頁（試用）的畫面：左邊排行和篩選，右邊線圖。計算在 us.js。
import { rows, pick, dayBars, halfHours, firstCode, SORTS, LIMIT, CREDIT, CREDIT_LINK, TERMS, yahoo } from '../us.js';
import { fmt, pct, has } from '../format.js';
import { esc, cls } from './html.js';
import { KChart } from './kchart.js';
import { paint, token } from './theme.js';

const st = { sort: 'amt', tf: 'm30', f: { q: '', chg: '', price: '', amt: '' } };
let chart = null, list = null;
export const destroyUs = () => { chart?.destroy(); chart = null; };

// 30 分 K 的時間軸：每天標一次日期，其他標時間
class UsChart extends KChart {
  _drawTimeAxis(from, to) {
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

export async function renderUs(root, { code, daily, m30 }) {
  destroyUs();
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
          <div class="us-min">${input('chg', '今天漲跌至少', '%')}${input('price', '股價至少', '美元')}${input('amt', 'IEX 成交值至少', '百萬美元')}</div></form>
        <div class="seg us-sort">${SORTS.map(([k, t]) => `<button type="button" data-sort="${k}" data-hook="us-sort-${k}">${t}</button>`).join('')}</div>
        <p class="muted small" data-hook="us-count"></p>
        <div class="table-wrap us-list"><table class="grid"><thead><tr><th>股票</th><th>價格</th><th>漲跌</th><th>${+doc.days[0].slice(5, 7)}/${+doc.days[0].slice(8)} 起</th></tr></thead><tbody data-hook="us-rows"></tbody></table></div>
      </div>
      <div class="card us-chart">
        ${lost ? `<p class="warn-text" data-hook="us-lost">${esc(lost)} 在 IEX 成交太少，或不是美股代號，先給你看 ${esc(now.code)}。</p>` : ''}
        <header class="row"><div><h3>${esc(now.code)} <small class="muted">${esc(now.name)}</small></h3>
          <div class="q-price ${cls(now.diff)}" data-hook="us-price" data-code="${esc(now.code)}">${fmt(now.close)}<small>${has(now.diff) ? `${now.diff > 0 ? '+' : ''}${fmt(now.diff)}　${pct(now.chg)}` : ''}</small></div></div>
          <div class="seg">${[['m30', '30 分'], ['day', '日']].map(([k, t]) => `<button type="button" data-tf="${k}" data-hook="us-tf-${k}">${t}</button>`).join('')}</div></header>
        <div class="us-canvas" data-hook="us-canvas"></div>
        <p class="muted small" data-hook="us-tip"></p>
        ${yahoo(now.code) ? `<p class="small"><a href="${yahoo(now.code)}" target="_blank" rel="noopener noreferrer" data-hook="us-yahoo">到雅虎財經看 ${esc(now.code)} 更早的走勢 ↗</a></p>` : ''}
        <div class="kv">${[['開', fmt(now.open)], ['高', fmt(now.high)], ['低', fmt(now.low)], ['IEX 成交值中位數', `${money(now.amt)}美元`]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      </div>
    </div>
    <p class="muted small" data-hook="us-credit">${CREDIT}<a href="${TERMS}" target="_blank" rel="noopener">${CREDIT_LINK}</a>.</p></div>`;
  drawList(root, now.code);
  const form = root.querySelector('form');
  form.onsubmit = e => e.preventDefault();
  form.oninput = e => { st.f[e.target.name] = e.target.value; drawList(root, now.code); };
  root.onclick = e => {
    const s = e.target.closest('[data-sort]'), t = e.target.closest('[data-tf]'), r = e.target.closest('[data-us]');
    if (s) { st.sort = s.dataset.sort; drawList(root, now.code); }
    if (t) { st.tf = t.dataset.tf; drawChart(root, { doc, m30, code: now.code, alive }); }
    if (r) location.hash = `#/us/${encodeURIComponent(r.dataset.us)}`;
  };
  root.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset?.us) location.hash = `#/us/${encodeURIComponent(e.target.dataset.us)}`; };
  await drawChart(root, { doc, m30, code: now.code, alive });
}

function drawList(root, code) {
  const got = pick(list, st.f, st.sort);
  root.querySelectorAll('[data-sort]').forEach(b => { b.classList.toggle('active', b.dataset.sort === st.sort); b.setAttribute('aria-pressed', b.dataset.sort === st.sort); });
  const n = root.querySelector('[data-hook="us-count"]'); n.dataset.n = got.length;
  n.textContent = got.length > LIMIT ? `符合 ${got.length.toLocaleString()} 檔，列出前 ${LIMIT} 檔` : `符合 ${got.length} 檔`;
  root.querySelector('[data-hook="us-rows"]').innerHTML = got.slice(0, LIMIT).map(r => `<tr data-us="${esc(r.code)}" data-hook="us-row" data-code="${esc(r.code)}" tabindex="0" class="${r.code === code ? 'on' : ''}"><td><b>${esc(r.code)}</b> <small class="muted">${esc(r.name)}</small></td><td>${fmt(r.close)}</td><td class="${cls(r.chg)}">${pct(r.chg)}</td><td class="${cls(r.total)}">${pct(r.total)}</td></tr>`).join('');
}

async function drawChart(root, { doc, m30, code, alive }) {
  let bars = [], note = '';
  if (st.tf === 'm30') {
    try { bars = halfHours(await m30(), code); note = bars.length ? '每根 30 分鐘，美東時間。價格沒有還原分割和股利。' : '30 分 K 只做 IEX 成交最多的 300 檔，這檔先看日 K。'; }
    catch { note = '30 分 K 讀不到，先看日 K。'; }
    if (!alive()) return;
  }
  const used = bars.length ? 'm30' : 'day';
  if (used === 'day') { bars = dayBars(doc, code); note ||= '價格沒有還原分割和股利。'; }
  root.querySelectorAll('[data-tf]').forEach(b => { b.classList.toggle('active', b.dataset.tf === used); b.setAttribute('aria-pressed', b.dataset.tf === used); });
  root.querySelector('[data-hook="us-tip"]').textContent = note;
  destroyUs();
  const box = root.querySelector('[data-hook="us-canvas"]'); box.dataset.tf = used; box.dataset.n = bars.length;
  chart = new UsChart(box);
  const up = paint('var(--up)/.5'), down = paint('var(--down)/.5');
  const legend = i => { const b = bars[i]; return b ? `<div class="lg-ohlc">${esc(b[0])}　開 ${fmt(b[1])}　高 ${fmt(b[2])}　低 ${fmt(b[3])}　收 <b class="${cls(b[4] - b[1])}">${fmt(b[4])}</b>　IEX 量 ${b[5].toLocaleString()} 股</div>` : ''; };
  chart.setData(bars, [{ key: 'main', weight: 1, legend, series: [
    { type: 'vol', values: bars.map(b => b[5]), colors: bars.map(b => (b[4] >= b[1] ? up : down)) },
    { type: 'candle', style: 'candle', bars: null }] }]);
}
