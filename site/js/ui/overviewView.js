// 首頁：市場總覽 (market overview) 的畫面。數字在 overview.js 算好。
import { overview } from '../overview.js';
import { pct, signed as lots } from '../format.js';
import { esc, cls } from './html.js';
import { subnav } from './marketView.js';

function list(title, sub, rows, valueOf, valueFmt, barMax) {
  const max = barMax ?? Math.max(...rows.map(r => Math.abs(valueOf(r)) || 0), 1);
  return `<section class="ov-card">
    <header><h3>${title}</h3><span>${sub}</span></header>
    <ol>${rows.map((r, i) => {
      const v = valueOf(r);
      return `<li data-hook="rank-row" data-code="${esc(r.code)}">
        <span class="rank">${i + 1}</span>
        <span class="sym"><b>${esc(r.code)}</b><span>${esc(r.name)}</span></span>
        <span class="px ${cls(r.chg_pct)}">${r.close}</span>
        <span class="val ${cls(v)}">${valueFmt(v, r)}<i class="bar ${cls(v)}" style="width:${Math.min(100, Math.abs(v) / max * 100)}%"></i></span>
      </li>`;
    }).join('') || '<li class="empty">還沒有資料</li>'}</ol>
  </section>`;
}

export function renderOverview(root, snapshot) {
  const o = overview(snapshot), { all: b, twse, tpex, ranks } = o;
  const seg = (x, t) => (t ? (x / t) * 100 : 0);
  root.innerHTML = `
    <div class="ov">
      ${subnav('')}
      <section class="hero">
        <div class="hero-text">
          <div class="eyebrow">${esc(snapshot.date || '—')} 盤後 · ${o.count.toLocaleString()} 檔</div>
          <h1>${b.up >= b.down ? '<span class="up">漲多跌少</span>' : '<span class="down">跌多漲少</span>'}<br>${b.up.toLocaleString()} 家上漲、${b.down.toLocaleString()} 家下跌</h1>
          <p>用證交所、櫃買中心的免費開放資料，每個交易日晚上自動更新。點任何一檔就能看 K 線、指標和籌碼。</p>
          <a class="btn primary rc-open" href="#/recap" data-hook="open-recap">一分鐘看完盤後重點</a>
        </div>
        <div class="breadth">
          <div class="b-bar"><i class="up" style="width:${seg(b.up, b.total)}%"></i><i class="flat" style="width:${seg(b.flat, b.total)}%"></i><i class="down" style="width:${seg(b.down, b.total)}%"></i></div>
          <div class="b-legend"><span class="up" data-hook="breadth-up" data-n="${b.up}">上漲 ${b.up}</span><span class="muted">平盤 ${b.flat}</span><span class="down" data-hook="breadth-down" data-n="${b.down}">下跌 ${b.down}</span></div>
          <div class="b-split">
            <div><em>上市</em><span class="up">${twse.up}</span>/<span class="down">${twse.down}</span></div>
            <div><em>上櫃</em><span class="up">${tpex.up}</span>/<span class="down">${tpex.down}</span></div>
            <div><em>漲停</em><span class="up">${b.limitUp}</span></div>
            <div><em>跌停</em><span class="down">${b.limitDown}</span></div>
          </div>
        </div>
      </section>

      <section class="tiles">
        <div class="tile"><em>總成交量</em><b>${(o.volume / 1e4).toFixed(1)}<small> 萬張</small></b><span>上市＋上櫃個股與 ETF</span></div>
        <div class="tile"><em>融資餘額增減</em><b class="${cls(o.margin)}">${lots(o.margin)}<small> 張</small></b><span>${o.marginNote || '全市場合計'}</span></div>
        <div class="tile"><em>上櫃三大法人</em><b class="${cls(o.tpexInsti)}">${lots(o.tpexInsti)}<small> 張</small></b><span>${o.tpexInsti >= 0 ? '合計買超' : '合計賣超'}（上市無開放資料）</span></div>
        <div class="tile"><em>最活躍</em><b>${esc(o.busiest?.name || '—')}</b><span>${(o.busiest?.volume || 0).toLocaleString()} 張</span></div>
      </section>

      <div class="ov-grid">
        ${list('漲幅排行', '成交量 ≥ 500 張', ranks.gainers, r => r.chg_pct, v => pct(v), 10)}
        ${list('跌幅排行', '成交量 ≥ 500 張', ranks.losers, r => r.chg_pct, v => pct(v), 10)}
        ${list('成交量排行', '張', ranks.volume, r => r.volume, v => Math.round(v).toLocaleString())}
        ${list('上櫃法人買超', '三大法人合計，張', ranks.insti, r => r.insti_total, v => lots(v))}
        ${list('融資增加', '張', ranks.marginUp, r => r.margin_chg, v => lots(v))}
        ${list('融資減少', '張', ranks.marginDown, r => r.margin_chg, v => lots(v))}
      </div>
    </div>`;
  root.querySelectorAll('li[data-code]').forEach(li => li.addEventListener('click', () => { location.hash = `#/chart/${li.dataset.code}`; }));
}
