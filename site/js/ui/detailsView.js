// 個股頁：上面的報價列、右邊的個股資訊、下面的法人和融資券表。數字在 chart.js 算好。
import { details, priceLevels } from '../chart.js';
import { has, fmt, lots } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { chipCheckHtml } from './chipsView.js';
import { STOCK_PAGES } from '../stockPages.js';
import { stockLinks } from './stockNav.js';

const sign = v => (v > 0 ? '+' : '');

function fundamentals(s) {
  if (!has(s.mcap) && !has(s.pe) && !has(s.rev)) return '';
  const p = v => (has(v) ? `<span class="${cls(v)}">${sign(v)}${fmt(v)}%</span>` : '—');
  const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  return `<div class="sec-title">基本面${s.industry ? ` <em>${esc(term(s.industry))}</em>` : ''}</div><div class="kv">
    ${row('市值', has(s.mcap) ? `${Math.round(s.mcap).toLocaleString()} 億` : '—')}${row('本益比', has(s.pe) ? fmt(s.pe) : '虧損或無')}${row('殖利率', has(s.yield) ? `${fmt(s.yield)}%` : '—')}${row('淨值比', fmt(s.pb))}
    ${row(s.rev_ym ? `${Number(s.rev_ym.slice(5))} 月營收` : '月營收', has(s.rev) ? `${fmt(s.rev)} 億` : '—')}${row('年增', p(s.rev_yoy))}${row('月增', p(s.rev_mom))}${row('累計年增', p(s.rev_cum_yoy))}</div>
    ${s.exdiv_date ? `<div class="side-note">${esc(s.exdiv_date)} 除權息${s.exdiv_in > 0 ? `，還有 ${s.exdiv_in} 天` : '，就是最新交易日'}</div>` : ''}`;
}

// ---------- 右側個股資訊 ----------
export function renderDetails(el, doc, snap) {
  const d = details(doc, snap), { s } = d;
  const kv = pairs => `<div class="kv">${pairs.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const gauge = (label, v, lo, hi) => {
    const p = v === null || v === undefined ? null : Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
    return `<div class="gauge"><span>${label}</span><div class="track">${p === null ? '' : `<i style="left:${p}%"></i>`}</div><b>${fmt(v, 1)}</b></div>`;
  };
  const lv = priceLevels(doc);
  el.innerHTML = `
    ${lv.length ? `<div class="sec-title">價位分布 <em>近 60 日，張，用日資料估算</em></div><ul class="levels" data-hook="price-levels">${lv.map(x => `<li class="${x.now ? 'now' : ''}"${x.now ? ' title="最新收盤價在這一格"' : ''}><i style="width:${x.share}%"></i><b>${fmt(x.price)}</b><span>${x.volume.toLocaleString()}</span></li>`).join('')}</ul>` : ''}
    ${chipCheckHtml(s)}
    <div class="sec-title">動能</div>
    ${gauge('K 值', s.k, 0, 100)}${gauge('RSI14', s.rsi14, 0, 100)}${gauge('RS 60日', s.rs60, 0, 100)}
    ${kv([['20日乖離', s.bias20 === null || s.bias20 === undefined ? '—' : `${fmt(s.bias20)}%`], ['量比', fmt(s.vol_ratio)], ['MA20', fmt(s.ma20)], ['MA60', fmt(s.ma60)]])}
    ${fundamentals(s)}
    <div class="side-note">${esc(d.from.slice(0, 7))} 起 ${d.days.toLocaleString()} 個交易日</div>
    ${s.since ? `<div class="side-note">${esc(s.since)} 價格基準改變（分割、減資或大額除權），指標從這天重新算</div>` : ''}`;
}

/** 線圖上面那排分頁：現在這一頁，再接這檔股票的其他頁 */
export const stockTabs = code => { const me = STOCK_PAGES.find(p => p.id === 'chart'); return `<a href="${esc(me.href(code))}" class="active" aria-current="page">${me.label}</a>${stockLinks(code, me.id, '')}`; };

/** 線圖上面那一列報價 */
export function renderStrip(el, doc, snap) {
  const d = details(doc, snap), { s, change: ch, pct } = d, it = (k, v, c = '') => `<dl><dt>${k}</dt><dd class="${c}">${v}</dd></dl>`;
  el.innerHTML = `${logo(doc.code, doc.name, 'lg')}<div class="q-name">${esc(doc.name)}${s.disposal ? '<b class="tag warn">處置股票</b>' : ''}<span>${esc(doc.code)} · ${doc.market === 'TWSE' ? '上市' : '上櫃'}</span></div>
    <div data-hook="quote-price" class="q-price ${cls(ch)}">${d.close}<small>${ch === null ? '' : `${sign(ch)}${fmt(ch)}　${pct === null ? '' : `${sign(ch)}${fmt(pct)}%`}`}</small></div>
    ${it('開盤', d.open)}${it('日高', d.high, 'up')}${it('日低', d.low, 'down')}${it('成交量', `${d.volume.toLocaleString()} 張`)}${has(s.value) ? it('成交值', `${fmt(s.value)} 億`) : ''}${it('本益比', has(s.pe) ? fmt(s.pe) : '—')}${has(s.yield) ? it('殖利率', `${fmt(s.yield)}%`) : ''}${it('收盤日', esc(d.date.slice(5).replace('-', '/')))}`;
}

export function instiTable(doc, snap) {
  const { insti } = details(doc, snap);
  return `${insti.length ? `<table class="mini"><thead><tr><th>日期</th><th>外資</th><th>投信</th><th>自營</th><th>合計</th></tr></thead><tbody>${
      insti.map(r => `<tr><td>${esc(r[0].slice(5).replace('-', '/'))}</td>${r.slice(1).map(v => `<td class="${cls(v)}">${lots(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : `<div class="side-note">${doc.market === 'TWSE' ? '上市股票的三大法人不在政府開放資料裡。按線圖上方的「完整歷史」，接上自己的 FinMind token 就能看。' : '還沒有資料。'}</div>`}`;
}
export function marginTable(doc, snap) {
  const { margin } = details(doc, snap);
  return `${margin.length ? `<table class="mini"><thead><tr><th>日期</th><th>融資</th><th>增減</th><th>融券</th><th>增減</th></tr></thead><tbody>${
      margin.map(r => {
        const mc = r.marginChg, sc = r.shortChg;
        return `<tr><td>${esc(r.date.slice(5).replace('-', '/'))}</td><td>${lots(r.margin)}</td><td class="${cls(mc)}">${mc === null ? '—' : sign(mc) + lots(mc)}</td><td>${lots(r.short)}</td><td class="${cls(sc)}">${sc === null ? '—' : sign(sc) + lots(sc)}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="side-note">還沒有資料。</div>'}`;
}
