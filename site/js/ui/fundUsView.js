// 美股財報頁的畫面 (#/fund/NVDA)。計算在 fundUs.js，資料是 SEC 的公開申報，不用接 token。
import { table, trailing, filings } from '../fundUs.js';
import { isNum as has } from '../fundamentals.js';
import { fmt } from '../format.js';
import { PAL } from '../colors.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { miniChart } from './miniChart.js';
import { stockLinks, starButton, alertButton, iexCredit } from './stockNav.js';

const st = { k: 'q' };
const yi = v => (has(v) ? `${(v / 1e8).toLocaleString(undefined, { maximumFractionDigits: Math.abs(v) < 1e9 ? 2 : 0 })} 億` : '—');
const p1 = v => (has(v) ? `${(Math.round(v * 10) / 10 || 0).toFixed(1)}%` : '—'), sg = v => (has(v) ? `${v > 0 ? '+' : ''}${p1(v)}` : '—');
const WHY = { loss: '最近四季合起來是虧損', many: '這家公司有好幾種股票，每股盈餘不一定是這一種的', split: '最後一次季報以後拆過股，等下一次季報', short: '湊不滿四季' };

/** ctx: { code, name, quote: { close, date }, byCode, fin(代號), others: [{ code, name }] } */
export async function renderFundUs(root, { code, name, quote, byCode, fin, others }) {
  const token = root.token = {}, title = name === code ? '' : `${name} `;
  document.title = `${title}${code} 財報 · 尋牛 TradeNiu`;
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div class="with-logo">${logo(code, name, 'lg')}<div><h2>${name === code ? esc(code) : `${esc(name)} <small class="muted">${esc(code)}</small>`}</h2><p>美股財報${quote?.close ? `　IEX 價格 <b>${fmt(quote.close)}</b> 美元（${esc(quote.date)}）` : ''}</p></div></div>
      <div class="head-act">${starButton(byCode, code)}${alertButton(code)}${stockLinks(code, 'fund')}</div></div>
    <div class="chips" data-hook="fund-others">${others.filter(o => o.code !== code).map(o => `<a class="chip-btn" href="#/fund/${esc(o.code)}">${esc(o.name)}</a>`).join('')}</div>
    <div data-hook="fund-us" data-code="${esc(code)}"><div class="card"><p class="muted">讀取中…</p></div></div>${quote?.close ? iexCredit() : ''}</div>`;
  const box = root.querySelector('[data-hook="fund-us"]');
  let doc = null, failed = '';
  try { doc = await fin(code); } catch (err) { failed = err.message; }
  if (root.token !== token) return;
  if (!doc) {
    box.dataset.state = failed ? 'error' : 'none';
    box.innerHTML = failed ? `<div class="card center"><h3>財報沒載入</h3><p class="muted">${esc(failed)}</p></div>`
      : `<div class="card center"><h3>沒有 ${esc(code)} 的財報</h3><p class="muted">這裡只有用美國會計準則、美元申報的公司。ETF 沒有財報；台積電 ADR 這種外國公司用的是另一種格式，也沒有。</p></div>`;
    return;
  }
  const t = trailing(doc, quote?.close), tile = (hook, k, v, sub, n) => `<div class="tile"><em>${k}</em><b data-hook="${hook}" data-n="${n ?? ''}">${v}</b><span>${sub}</span></div>`;
  box.dataset.state = 'ok';
  box.innerHTML = `<section class="tiles">${tile('fus-rev', '近四季營收', yi(t.rev), '美元', t.rev)}${tile('fus-net', '近四季淨利', yi(t.net), '美元', t.net)}${tile('fus-eps', '近四季每股盈餘', has(t.eps) ? fmt(t.eps) : '—', '美元', t.eps)}
      ${tile('fus-pe', '本益比', has(t.pe) ? `${t.pe.toFixed(1)}<small> 倍</small>` : '—', t.why ? WHY[t.why] : '用 IEX 的價格算', t.pe)}${tile('fus-roe', '近四季 ROE', p1(t.roe), '淨利 ÷ 最近一季的股東權益', t.roe)}</section>
    <div class="card"><header class="row"><h3>財報</h3><div class="seg">${[['q', '單季'], ['y', '全年']].map(([k, x]) => `<button type="button" data-k="${k}" data-hook="fus-${k}">${x}</button>`).join('')}</div></header>
      <div class="mc-grid"><div data-c="rev" data-hook="fus-chart-rev"></div><div data-c="eps"></div><div data-c="mar"></div></div><div class="table-wrap fin-table" data-hook="fus-table"></div>
      <p class="muted small" data-hook="fus-note">每家公司的會計年度不一樣，所以用季底的日期，不寫第幾季。標「推算」的那一季，公司只申報全年，是用全年減掉前三季算的。公司事後更正的話，用最後一次申報的數字。</p></div>
    <p class="muted small" data-hook="fus-source">資料來源：美國證管會（SEC）EDGAR 的公開申報，本站 ${esc(doc.date)} 整理，大約一個星期更新一次。SEC 沒有審查或推薦本站。<a href="${filings(doc)}" target="_blank" rel="noopener noreferrer" data-hook="fus-filings">看原始申報 ↗</a></p>`;
  const draw = () => {
    box.querySelectorAll('[data-k]').forEach(b => { const on = b.dataset.k === st.k; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    const rows = table(doc, st.k, st.k === 'q' ? 9 : 6), lab = rows.map(r => (st.k === 'q' ? r.end.slice(2, 7).replace('-', '/') : r.end.slice(0, 7).replace('-', '/'))), c = k => box.querySelector(`[data-c=${k}]`), one = st.k === 'q' ? '單季' : '全年';
    if (!rows.length) { box.querySelector('.fin-table').innerHTML = '<p class="muted">沒有這種期間的數字。</p>'; for (const k of ['rev', 'eps', 'mar']) c(k).innerHTML = ''; return; }
    const yt = i => (has(rows[i].yoy) ? `<dt>比一年前</dt><dd class="${cls(rows[i].yoy)}">${sg(rows[i].yoy)}</dd>` : '');
    miniChart(c('rev'), { title: `${one}營收`, sub: '億美元', labels: lab, series: [{ name: '營收', values: rows.map(r => (has(r.rev) ? r.rev / 1e8 : null)), color: PAL[0] }], tipExtra: yt });
    miniChart(c('eps'), { title: `${one}每股盈餘`, sub: '美元', labels: lab, series: [{ name: 'EPS', values: rows.map(r => r.eps), color: PAL[3] }] });
    const sers = [['毛利率', 'gm', 0], ['營業利益率', 'om', 1], ['淨利率', 'nm', 2]].filter(([, k]) => rows.some(r => has(r[k]))).map(([n, k, i]) => ({ name: n, values: rows.map(r => r[k]), color: PAL[i] }));
    if (sers.length) miniChart(c('mar'), { title: sers.length > 1 ? '獲利比率' : sers[0].name, sub: '%', type: 'line', labels: lab, fmt: v => `${+v.toFixed(1)}%`, series: sers }); else c('mar').innerHTML = '';
    box.querySelector('.fin-table').innerHTML = `<table class="grid"><thead><tr><th>${st.k === 'q' ? '季底' : '年底'}</th><th>營收</th><th>年增</th><th>毛利率</th><th>營業利益率</th><th>淨利率</th><th>淨利</th><th>EPS</th></tr></thead><tbody>${[...rows].reverse().map(r => `<tr data-hook="fus-row" data-end="${esc(r.end)}"><td>${esc(r.end)}${r.est ? ' <small class="muted">推算</small>' : ''}</td><td>${yi(r.rev)}</td><td class="${cls(r.yoy)}">${sg(r.yoy)}</td><td>${p1(r.gm)}</td><td>${p1(r.om)}</td><td>${p1(r.nm)}</td><td>${yi(r.net)}</td><td>${has(r.eps) ? fmt(r.eps) : '—'}</td></tr>`).join('')}</tbody></table>`;
  };
  box.onclick = e => { const b = e.target.closest('button[data-k]'); if (b) { st.k = b.dataset.k; draw(); } };
  draw();
}
