// 首頁：市場總覽 (market overview) 的畫面。數字在 overview.js 算好。
import { overview } from '../overview.js';
import { pct, signed as lots } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { subnav } from './marketView.js';

function list(title, sub, rows, valueOf, valueFmt) {
  return `<section class="ov-card">
    <header><h3>${title}</h3><span>${sub}</span></header>
    <ol>${rows.map((r, i) => `<li data-hook="rank-row" data-code="${esc(r.code)}">
        <span class="rank">${i + 1}</span>
        <span class="sym">${logo(r.code, r.name, 'sm')}<b>${esc(r.code)}</b><span>${esc(r.name)}</span></span>
        <span class="px">${r.close}</span>
        <span class="val ${cls(valueOf(r))}">${valueFmt(valueOf(r))}</span>
      </li>`).join('') || '<li class="empty">還沒有資料</li>'}</ol>
  </section>`;
}

/** 漲跌分布圖。n 是 overview.js 的 distribution()：左邊跌、中間平盤、右邊漲 */
function distChart(n) {
  const max = Math.max(...n, 1), tick = { 0: '−10%', 5: '−5%', 10: '平盤', 15: '+5%', 20: '+10%' };
  const range = i => { const k = Math.abs(i - 10); return k ? `${i > 10 ? '漲' : '跌'} ${k === 10 ? '9% 以上' : `${k - 1}～${k}%`}` : '平盤'; };
  return `<div class="dist-cols" role="img" aria-label="漲跌幅分布：${n.map((v, i) => `${range(i)} ${v} 家`).join('，')}">${n.map((v, i) =>
    `<div title="${range(i)}：${v} 家"><span>${v}</span><i class="${i > 10 ? 'up' : i < 10 ? 'down' : ''}" style="height:calc((100% - 16px) * ${v / max})"></i></div>`).join('')}</div>
    <div class="dist-axis" aria-hidden="true">${n.map((_, i) => `<span>${tick[i] || ''}</span>`).join('')}</div>`;
}

export function renderOverview(root, snapshot) {
  const o = overview(snapshot), { all: b, twse, tpex, ranks } = o;
  root.innerHTML = `
    <div class="ov">
      ${subnav('')}
      <section class="hero">
        <div class="hero-text">
          <div class="eyebrow">${esc(snapshot.date || '—')} 盤後</div>
          <h1>${b.up.toLocaleString()} 家上漲，<br>${b.down.toLocaleString()} 家下跌</h1>
          <p>漲停 ${b.limitUp} 家、跌停 ${b.limitDown} 家。上市 ${twse.up} 漲 ${twse.down} 跌，上櫃 ${tpex.up} 漲 ${tpex.down} 跌。</p>
          <div class="ov-go"><a class="btn primary rc-open" href="#/recap" data-hook="open-recap">一分鐘看完盤後重點</a><a class="btn rc-open" href="#/today" data-hook="open-today">看我的自選和持股</a></div>
        </div>
        <figure class="dist">
          <figcaption><b>漲跌幅分布</b><span>家數，每格 1%</span></figcaption>
          ${distChart(o.dist)}
          <div class="b-legend"><span class="down" data-hook="breadth-down" data-n="${b.down}">下跌 ${b.down}</span><span class="muted">平盤 ${b.flat}</span><span class="up" data-hook="breadth-up" data-n="${b.up}">上漲 ${b.up}</span></div>
        </figure>
      </section>

      <section class="tiles">
        <div class="tile"><em>總成交量</em><b>${(o.volume / 1e4).toFixed(1)}<small> 萬張</small></b><span>上市＋上櫃個股與 ETF</span></div>
        <div class="tile"><em>融資餘額增減</em><b class="${cls(o.margin)}">${lots(o.margin)}<small> 張</small></b><span>${o.marginNote || '全市場合計'}</span></div>
        <div class="tile"><em>上櫃三大法人</em><b class="${cls(o.tpexInsti)}">${lots(o.tpexInsti)}<small> 張</small></b><span>${o.tpexInsti >= 0 ? '合計買超' : '合計賣超'}（上市無開放資料）</span></div>
        <div class="tile"><em>最活躍</em><b>${esc(o.busiest?.name || '—')}</b><span>${(o.busiest?.volume || 0).toLocaleString()} 張</span></div>
      </section>

      <div class="ov-grid">
        ${list('漲幅排行', '成交量 ≥ 500 張', ranks.gainers, r => r.chg_pct, v => pct(v))}
        ${list('跌幅排行', '成交量 ≥ 500 張', ranks.losers, r => r.chg_pct, v => pct(v))}
        ${list('成交量排行', '張', ranks.volume, r => r.volume, v => Math.round(v).toLocaleString())}
        ${list('上櫃法人買超', '三大法人合計，張', ranks.insti, r => r.insti_total, v => lots(v))}
        ${list('融資增加', '張', ranks.marginUp, r => r.margin_chg, v => lots(v))}
        ${list('融資減少', '張', ranks.marginDown, r => r.margin_chg, v => lots(v))}
      </div>
    </div>`;
  root.querySelectorAll('li[data-code]').forEach(li => li.addEventListener('click', () => { location.hash = `#/chart/${li.dataset.code}`; }));
}
