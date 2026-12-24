// 首頁：市場總覽 (market overview)，全部由 snapshot.json 算出來。
import { esc, freshRows } from './screener.js';
import { subnav } from './market.js';
import { marginNote } from './chips.js';

const pct = v => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const lots = v => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString()}`);
const cls = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const isStock = s => /^\d{4}$/.test(s.code); // 排除 ETF

function breadth(rows) {
  let up = 0, down = 0, flat = 0, limitUp = 0, limitDown = 0;
  for (const r of rows) {
    if (r.chg_pct === null) continue;
    if (r.chg_pct > 0) up++; else if (r.chg_pct < 0) down++; else flat++;
    if (r.chg_pct >= 9.5) limitUp++;
    if (r.chg_pct <= -9.5) limitDown++;
  }
  return { up, down, flat, limitUp, limitDown, total: up + down + flat };
}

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

export function renderOverview(root, snapshot, meta) {
  const all = freshRows(snapshot.stocks);
  const stocks = all.filter(isStock);
  const liquid = stocks.filter(r => r.volume >= 500 && r.chg_pct !== null);
  const b = breadth(stocks);
  const twse = breadth(stocks.filter(r => r.market === 'TWSE'));
  const tpex = breadth(stocks.filter(r => r.market === 'TPEx'));
  const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const hasMargin = all.some(r => r.margin_chg !== null && r.margin_chg !== undefined), marginNet = hasMargin ? sum(all, 'margin_chg') : null;
  const tpexInsti = sum(all.filter(r => r.market === 'TPEx'), 'insti_total');
  const totalVol = sum(all, 'volume');
  const by = (k, dir = -1) => (a, c) => ((a[k] ?? -Infinity) > (c[k] ?? -Infinity) ? dir : (a[k] ?? -Infinity) < (c[k] ?? -Infinity) ? -dir : 0);
  const top = (rows, k, dir, n = 8) => [...rows].filter(r => r[k] !== null && r[k] !== undefined).sort(by(k, dir)).slice(0, n);

  const seg = (x, t) => (t ? (x / t) * 100 : 0);
  root.innerHTML = `
    <div class="ov">
      ${subnav('')}
      <section class="hero">
        <div class="hero-text">
          <div class="eyebrow">${esc(snapshot.date || '—')} 盤後 · ${all.length.toLocaleString()} 檔</div>
          <h1>${b.up >= b.down ? '<span class="up">漲多跌少</span>' : '<span class="down">跌多漲少</span>'}<br>${b.up.toLocaleString()} 家上漲、${b.down.toLocaleString()} 家下跌</h1>
          <p>用證交所、櫃買中心的免費開放資料，每個交易日晚上自動更新。點任何一檔就能看 K 線、指標和籌碼。</p>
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
        <div class="tile"><em>總成交量</em><b>${(totalVol / 1e4).toFixed(1)}<small> 萬張</small></b><span>上市＋上櫃個股與 ETF</span></div>
        <div class="tile"><em>融資餘額增減</em><b class="${cls(marginNet)}">${lots(marginNet)}<small> 張</small></b><span>${marginNote(all, snapshot.date) || '全市場合計'}</span></div>
        <div class="tile"><em>上櫃三大法人</em><b class="${cls(tpexInsti)}">${lots(tpexInsti)}<small> 張</small></b><span>${tpexInsti >= 0 ? '合計買超' : '合計賣超'}（上市無開放資料）</span></div>
        <div class="tile"><em>最活躍</em><b>${esc(top(stocks, 'volume', -1, 1)[0]?.name || '—')}</b><span>${(top(stocks, 'volume', -1, 1)[0]?.volume || 0).toLocaleString()} 張</span></div>
      </section>

      <div class="ov-grid">
        ${list('漲幅排行', '成交量 ≥ 500 張', top(liquid, 'chg_pct', -1), r => r.chg_pct, v => pct(v), 10)}
        ${list('跌幅排行', '成交量 ≥ 500 張', top(liquid, 'chg_pct', 1), r => r.chg_pct, v => pct(v), 10)}
        ${list('成交量排行', '張', top(all, 'volume', -1), r => r.volume, v => Math.round(v).toLocaleString())}
        ${list('上櫃法人買超', '三大法人合計，張', top(all.filter(r => r.market === 'TPEx'), 'insti_total', -1), r => r.insti_total, v => lots(v))}
        ${list('融資增加', '張', top(all, 'margin_chg', -1), r => r.margin_chg, v => lots(v))}
        ${list('融資減少', '張', top(all, 'margin_chg', 1), r => r.margin_chg, v => lots(v))}
      </div>
    </div>`;
  root.querySelectorAll('li[data-code]').forEach(li => li.addEventListener('click', () => { location.hash = `#/chart/${li.dataset.code}`; }));
}
