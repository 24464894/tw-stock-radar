// 市場總覽底下的三頁：熱力圖 (heatmap)、市場寬度 (breadth)、行事曆 (calendar)。
import { esc, freshRows } from './screener.js';
import { KChart } from './kchart.js';
import { PAL, UP, DOWN, cls } from './studies.js';

export const SUBNAV = [['', '今日'], ['heatmap', '熱力圖'], ['breadth', '市場寬度'], ['calendar', '行事曆'], ['news', '公告']];
export const subnav = on => `<nav class="subnav" aria-label="市場">${SUBNAV.map(([k, t]) => `<a href="#/${k}" class="${k === on ? 'active' : ''}">${t}</a>`).join('')}</nav>`;
const pct = v => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const has = v => v !== null && v !== undefined;
const common = r => /^\d{4}$/.test(r.code) && !r.code.startsWith('00');

// ---------- 熱力圖 ----------
/** squarified treemap：items 要由大到小，回傳 [{ item, x, y, w, h }] */
export function treemap(items, size, x, y, w, h) {
  const total = items.reduce((s, i) => s + size(i), 0), out = [];
  if (!(total > 0) || w <= 0 || h <= 0) return out;
  const k = w * h / total;
  let i = 0;
  while (i < items.length && w > 0.5 && h > 0.5) {
    const side = Math.min(w, h);
    let row = [], sum = 0, worst = Infinity;
    while (i < items.length) {
      const a = size(items[i]) * k, s = sum + a, t = s / side;
      const min = Math.min(a, ...row.map(r => r.a)), max = Math.max(a, ...row.map(r => r.a));
      const ratio = Math.max(t * t / min, max / (t * t));
      if (row.length && ratio > worst) break;
      row.push({ item: items[i], a }); sum = s; worst = ratio; i++;
    }
    const thick = sum / side;
    let p = 0;
    for (const r of row) {
      const len = r.a / thick;
      out.push(w >= h ? { item: r.item, x, y: y + p, w: thick, h: len } : { item: r.item, x: x + p, y, w: len, h: thick });
      p += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
  return out;
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
export function heatColor(v, max) {
  if (v === null || v === undefined) return 'rgb(30,38,56)';
  const t = Math.min(1, Math.abs(v) / max) ** 0.8, mid = [42, 51, 73];
  return `rgb(${mix(mid, v >= 0 ? [214, 48, 66] : [14, 142, 110], t).join(',')})`;
}

const SIZE = [['mcap', '市值'], ['value', '成交值']];
const COLOR = [['chg_pct', '今日漲跌', 5], ['chg5', '5 日漲跌', 12], ['chg20', '20 日漲跌', 25], ['chg60', '60 日漲跌', 40], ['margin_pct_5d', '融資 5 日增減', 15], ['insti_pct', '法人買賣超佔量（上櫃）', 20], ['rev_yoy', '營收年增', 60], ['from_high60', '離 60 日高點', 40]];
const heat = { size: 'mcap', color: 'chg_pct', ind: '', market: 'all' };

export function renderHeatmap(root, { snapshot }) {
  const rows = freshRows(snapshot.stocks).filter(r => common(r) && r.industry);
  const inds = [...new Set(rows.map(r => r.industry))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const opt = (list, v) => list.map(x => `<option value="${x[0]}" ${x[0] === v ? 'selected' : ''}>${x[1]}</option>`).join('');
  root.innerHTML = `<div class="wrap wide">${subnav('heatmap')}
    <div class="toolbar heat-bar"><label>方塊大小 <select data-hook="heat-size" data-k="size">${opt(SIZE, heat.size)}</select></label><label>顏色 <select data-hook="heat-color" data-k="color">${opt(COLOR, heat.color)}</select></label>
      <label>市場 <select data-hook="heat-market" data-k="market">${opt([['all', '上市＋上櫃'], ['TWSE', '上市'], ['TPEx', '上櫃']], heat.market)}</select></label>
      <label>產業 <select data-hook="heat-ind" data-k="ind"><option value="">全部</option>${inds.map(i => `<option ${i === heat.ind ? 'selected' : ''}>${esc(i)}</option>`).join('')}</select></label><span class="spacer"></span><span class="heat-legend" id="heat-legend"></span></div>
    ${rows.length ? '<div class="heat"><canvas data-hook="heat-canvas"></canvas><div class="heat-tip" hidden></div></div><p class="muted small">點產業名稱放大，點股票看線圖。每個產業最多畫 40 檔，其餘太小就不畫。</p>' : '<div class="card"><p class="muted">還沒有產業資料，等下一次每日更新後就會出現。</p></div>'}</div>`;
  if (!rows.length) return;
  const box = root.querySelector('.heat'), cv = box.querySelector('canvas'), tip = box.querySelector('.heat-tip'), ctx = cv.getContext('2d');
  let cells = [], heads = [];
  const draw = () => {
    if (!box.isConnected) return;
    const W = box.clientWidth, H = box.clientHeight, dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, W, H);
    const [, , max] = COLOR.find(c => c[0] === heat.color), size = r => r[heat.size] || 0;
    const use = rows.filter(r => size(r) > 0 && (heat.market === 'all' || r.market === heat.market) && (!heat.ind || r.industry === heat.ind));
    const groups = Object.entries(Object.groupBy ? Object.groupBy(use, r => r.industry) : use.reduce((m, r) => ((m[r.industry] ||= []).push(r), m), {}))
      .map(([name, list]) => { list.sort((a, b) => size(b) - size(a)); return { name, list: list.slice(0, heat.ind ? 200 : 40), sum: list.reduce((s, r) => s + size(r), 0) }; }).sort((a, b) => b.sum - a.sum);
    cells = []; heads = [];
    for (const g of treemap(groups, x => x.sum, 0, 0, W, H)) {
      const head = g.w > 46 && g.h > 34 ? 17 : 0;
      if (head) {
        heads.push({ name: g.item.name, x: g.x, y: g.y, w: g.w, h: head });
        ctx.font = '600 11px "Noto Sans TC","PingFang TC",sans-serif'; ctx.fillStyle = '#b6c0d4'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(clip(ctx, g.item.name, g.w - 8), g.x + 4, g.y + 9);
      }
      for (const c of treemap(g.item.list, size, g.x + 1, g.y + head, g.w - 2, g.h - head - 1)) {
        const v = c.item[heat.color];
        ctx.fillStyle = heatColor(v, max); ctx.fillRect(c.x + .5, c.y + .5, Math.max(0, c.w - 1), Math.max(0, c.h - 1));
        cells.push(c);
        if (c.w > 30 && c.h > 18) {
          const fs = Math.max(10, Math.min(20, c.w / 4.6, c.h / 2.6)), two = c.h > fs * 2.3;
          ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = `700 ${fs}px "Noto Sans TC","PingFang TC",sans-serif`;
          ctx.fillText(clip(ctx, c.item.name, c.w - 6), c.x + c.w / 2, c.y + c.h / 2 - (two ? fs * .5 : 0));
          if (two) { ctx.font = `600 ${Math.max(9, fs * .72)}px sans-serif`; ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillText(pct(v), c.x + c.w / 2, c.y + c.h / 2 + fs * .62); }
        }
      }
    }
    root.querySelector('#heat-legend').innerHTML = `${-max}%${[-1, -.6, -.3, 0, .3, .6, 1].map(t => `<i style="background:${heatColor(t * max, max)}"></i>`).join('')}+${max}%`;
  };
  const at = e => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, inside = c => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h; return { x, y, cell: cells.find(inside), head: heads.find(inside) }; };
  cv.onmousemove = e => {
    const { x, y, cell, head } = at(e); cv.style.cursor = cell || head ? 'pointer' : '';
    tip.hidden = !cell; if (!cell) return;
    const s = cell.item, label = COLOR.find(c => c[0] === heat.color)[1];
    tip.innerHTML = `<b>${esc(s.name)} ${esc(s.code)}</b><span>${esc(s.industry)}</span><dl><dt>收盤</dt><dd>${s.close}</dd><dt>今日</dt><dd class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</dd>${heat.color !== 'chg_pct' ? `<dt>${label}</dt><dd>${pct(s[heat.color])}</dd>` : ''}<dt>市值</dt><dd>${s.mcap ? `${Math.round(s.mcap).toLocaleString()} 億` : '—'}</dd><dt>成交值</dt><dd>${(s.value || 0).toFixed(1)} 億</dd></dl>`;
    tip.style.left = `${Math.min(x + 14, box.clientWidth - tip.offsetWidth - 6)}px`; tip.style.top = `${Math.min(y + 14, box.clientHeight - tip.offsetHeight - 6)}px`;
  };
  cv.onmouseleave = () => { tip.hidden = true; };
  cv.onclick = e => { const { cell, head } = at(e); if (cell) location.hash = `#/chart/${cell.item.code}`; else if (head) { heat.ind = heat.ind ? '' : head.name; root.querySelector('[data-k=ind]').value = heat.ind; draw(); } };
  root.querySelector('.heat-bar').onchange = e => { heat[e.target.dataset.k] = e.target.value; draw(); };
  new ResizeObserver(draw).observe(box);
}
function clip(ctx, t, w) { if (ctx.measureText(t).width <= w) return t; while (t.length > 1 && ctx.measureText(`${t}…`).width > w) t = t.slice(0, -1); return t.length > 1 ? `${t}…` : ''; }

// ---------- 市場寬度 ----------
let breadthChart = null;
export async function renderBreadth(root, { market }) {
  root.innerHTML = `<div class="page-fill">${subnav('breadth')}<div class="breadth-chart"></div><p class="muted small pad-x">等權指數：全部普通股每天漲跌幅平均後累乘，起點 100，不受權值股影響。站上均線、創高創低只算普通股，資料滿 20 / 60 天才開始。</p></div>`;
  const box = root.querySelector('.breadth-chart');
  let m;
  try { m = await market(); } catch { box.innerHTML = '<div class="chart-note"><b>還沒有市場統計</b>等下一次每日更新後就會出現。</div>'; return; }
  breadthChart?.destroy();
  const K = Object.fromEntries(m.columns.map((c, i) => [c, i])), D = m.days, col = k => D.map(d => d[K[k]]);
  const ew = col('ew'), bars = D.map((d, i) => [d[0], ew[i], ew[i], ew[i], ew[i], 0]);
  const it = (l, v, c) => `<span class="lg-item"><i style="background:${c}"></i>${l}<b>${v ?? '—'}</b></span>`, n0 = v => (v === null ? '—' : Math.round(v).toLocaleString());
  const net = D.map(d => d[K.up] - d[K.down]), a20 = col('above20'), a60 = col('above60'), hi = col('high60'), lo = col('low60'), mg = col('margin'), val = col('value');
  const nl = hi.map((v, i) => (v === null ? null : v - lo[i])), h = 104;
  const tone = v => (v >= 0 ? 'rgba(255,77,94,.6)' : 'rgba(25,195,155,.6)');
  breadthChart = new KChart(box);
  breadthChart.setData(bars, [
    { key: 'main', series: [{ type: 'candle', style: 'area' }], lastTag: () => ({ value: ew[ew.length - 1], color: '#d28e05' }), fmt: v => v.toFixed(2),
      legend: i => `<div class="lg-title">全市場等權指數<span>${esc(D[i][0])}</span></div><div class="lg-row">${it('指數', ew[i], '#ffb020')}${it('成交值', val[i] === null ? '—' : `${n0(val[i])} 億`, '#7d8aa3')}</div>` },
    { key: 'net', height: h, levels: [0], series: [{ type: 'hist', values: net, colors: net.map(tone) }], legend: i => `<span class="lg-name">上漲減下跌家數</span><span class="lg-item up">漲 <b>${D[i][K.up]}</b></span><span class="lg-item down">跌 <b>${D[i][K.down]}</b></span>` },
    { key: 'above', height: h, fixed: [0, 100], levels: [20, 80], series: [{ type: 'line', values: a20, color: PAL[1], width: 1.6 }, { type: 'line', values: a60, color: PAL[0], width: 1.6 }], legend: i => `<span class="lg-name">站上均線的股票 %</span>${it('月線', a20[i], PAL[1])}${it('季線', a60[i], PAL[0])}` },
    { key: 'hl', height: h, levels: [0], series: [{ type: 'hist', values: nl, colors: nl.map(tone) }], legend: i => `<span class="lg-name">60 日新高減新低</span><span class="lg-item up">新高 <b>${hi[i] ?? '—'}</b></span><span class="lg-item down">新低 <b>${lo[i] ?? '—'}</b></span>` },
    { key: 'margin', height: h, series: [{ type: 'area', values: mg, color: PAL[3], width: 1.5, connect: true, fill: 'rgba(210,142,5,.2)' }], legend: i => `<span class="lg-name">全市場融資餘額</span>${it('張', n0(mg[i]), PAL[3])}` },
  ]);
}
export const destroyBreadth = () => { breadthChart?.destroy(); breadthChart = null; };

// ---------- 公告 ----------
const nf = { q: '', watch: false, n: 120 };
export async function renderNews(root, { news, byCode, watchCodes }) {
  root.innerHTML = `<div class="wrap">${subnav('news')}<div class="page-head"><div><h2>公司公告</h2><p>上市、上櫃公司最近幾天的重大訊息標題，每個交易日晚上更新。全文請到<a href="https://mops.twse.com.tw/" target="_blank" rel="noopener">公開資訊觀測站</a>查。</p></div></div>
    <div class="toolbar"><input id="nw-q" data-hook="news-find" type="search" placeholder="找代號、名稱或關鍵字，例如 股利" value="${esc(nf.q)}" aria-label="搜尋公告"><label class="check"><input type="checkbox" id="nw-w" data-hook="news-watch" ${nf.watch ? 'checked' : ''}> 只看自選</label><span class="spacer"></span><span class="muted" id="nw-n"></span></div><div class="card" id="nw-list"><p class="muted">讀取中…</p></div></div>`;
  const all = (await news()).filter(n => byCode.has(n.code)), box = root.querySelector('#nw-list');
  const draw = () => {
    const q = nf.q.trim().toLowerCase(), w = new Set(watchCodes()), l = all.filter(n => (!nf.watch || w.has(n.code)) && (!q || `${n.code} ${byCode.get(n.code).name} ${n.title}`.toLowerCase().includes(q)));
    root.querySelector('#nw-n').textContent = `${l.length.toLocaleString()} 則`;
    box.innerHTML = l.length ? `<ul class="news wide">${l.slice(0, nf.n).map((n, i) => `${i && l[i - 1].date === n.date ? '' : `<li class="day">${esc(n.date)}</li>`}<li data-hook="news-row" data-code="${esc(n.code)}"><time>${esc(n.time)}</time><a href="#/fund/${esc(n.code)}"><b>${esc(n.code)}</b> ${esc(byCode.get(n.code).name)}</a><span>${esc(n.title)}</span></li>`).join('')}</ul>${l.length > nf.n ? '<button class="btn" id="nw-more">看更多</button>' : ''}` : `<p class="muted">${all.length ? '沒有符合的公告。' : '還沒有公告資料，等下一次每日更新後就會出現。'}</p>`;
    const m = box.querySelector('#nw-more'); if (m) m.onclick = () => { nf.n += 200; draw(); };
  };
  root.querySelector('#nw-q').oninput = e => { nf.q = e.target.value; nf.n = 120; draw(); };
  root.querySelector('#nw-w').onchange = e => { nf.watch = e.target.checked; nf.n = 120; draw(); };
  draw();
}

// ---------- 行事曆 ----------
/** 法定公告期限。季報、年報依證交所公布的 2026 年期限；遇週末順延（國定假日沒有算） */
export function deadlines(today, days = 130) {
  const y = Number(today.slice(0, 4)), out = [];
  const add = (date, what, who) => {
    const d = new Date(`${date}T00:00:00Z`), w = d.getUTCDay(); if (w === 6 || w === 0) d.setUTCDate(d.getUTCDate() + (w === 6 ? 2 : 1));
    const iso = d.toISOString().slice(0, 10), left = Math.round((d - new Date(`${today}T00:00:00Z`)) / 864e5);
    if (left >= 0 && left <= days) out.push({ date: iso, what, who, left });
  };
  for (const k of [y, y + 1]) {
    for (let m = 1; m <= 12; m++) add(`${k}-${String(m).padStart(2, '0')}-10`, `${m === 1 ? 12 : m - 1} 月營收`, '全部公司');
    add(`${k}-03-16`, `${k - 1} 年報`, '股本 100 億以上、金融保險業'); add(`${k}-03-31`, `${k - 1} 年報`, '其他公司');
    add(`${k}-05-15`, '第 1 季財報', '金控以外'); add(`${k}-05-30`, '第 1 季財報', '金控');
    add(`${k}-08-14`, '第 2 季財報', '一般公司'); add(`${k}-08-31`, '第 2 季財報', '金融保險業、KY 股');
    add(`${k}-11-14`, '第 3 季財報', '金控以外'); add(`${k}-11-29`, '第 3 季財報', '金控');
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export async function renderCalendar(root, { snapshot, events, byCode, watchCodes }) {
  const ev = await events(), today = snapshot.date;
  const revRows = freshRows(snapshot.stocks).filter(r => common(r) && has(r.rev_yoy) && r.rev >= 1 && r.rev / (1 + r.rev_yoy / 100) >= 1);
  const ym = revRows.reduce((m, r) => (r.rev_ym > m ? r.rev_ym : m), '');
  const top = dir => revRows.filter(r => r.rev_ym === ym).sort((a, b) => (b.rev_yoy - a.rev_yoy) * dir).slice(0, 10);
  const draw = () => {
    const only = root.querySelector('#cal-watch')?.checked, w = new Set(watchCodes()), ok = e => !only || w.has(e.code);
    const ag = (ev.agm || []).filter(e => e.date >= today && ok(e)), agBy = {}; for (const e of ag) (agBy[e.date] ||= []).push(e);
    const ex = ev.exdiv.filter(e => e.date >= today && ok(e)), pu = ev.disposal.filter(e => e.to >= today && ok(e));
    const by = {}; for (const e of ex) (by[e.date] ||= []).push(e);
    const link = e => `<a href="#/chart/${esc(e.code)}"><b>${esc(e.code)}</b> ${esc(byCode.get(e.code)?.name || e.name)}</a>`;
    const week = d => '日一二三四五六'[new Date(`${d}T00:00:00Z`).getUTCDay()];
    root.innerHTML = `<div class="wrap">${subnav('calendar')}
      <div class="page-head"><div><h2>行事曆</h2><p>從 ${esc(today)} 起。除權息日是證交所、櫃買中心公布的預告，可能再調整。</p></div><label class="check"><input type="checkbox" id="cal-watch" data-hook="cal-watch" ${only ? 'checked' : ''}> 只看自選</label></div>
      <div class="cal-grid"><div><div class="card"><h3>除權息預告 <small class="muted">${ex.length} 檔</small></h3>
        ${Object.keys(by).sort().map(d => `<div class="cal-day"><time>${Number(d.slice(5, 7))}/${Number(d.slice(8))}<small>週${week(d)}</small></time><ul>${by[d].map(e => { const c = byCode.get(e.code)?.close; return `<li data-hook="cal-exdiv" data-code="${esc(e.code)}">${link(e)}<span class="tag">除${e.type}</span><span>${e.cash ? `現金 ${+e.cash.toFixed(4)} 元${c ? `<small>約 ${(e.cash / c * 100).toFixed(2)}%</small>` : ''}` : e.type === '息' ? '<small>金額未公告</small>' : ''}${e.stock ? ` 配股率 ${+e.stock.toFixed(4)}` : ''}</span></li>`; }).join('')}</ul></div>`).join('') || '<p class="muted">沒有資料。</p>'}</div>
      ${ym ? `<div class="card"><h3>${Number(ym.slice(5))} 月營收年增最多</h3><p class="muted small">今年和去年同月都有 1 億以上的公司</p><ul class="plain">${top(1).map(e => `<li>${link(e)}<span class="up">${pct(e.rev_yoy)}</span></li>`).join('')}</ul></div><div class="card"><h3>${Number(ym.slice(5))} 月營收年減最多</h3><ul class="plain">${top(-1).map(e => `<li>${link(e)}<span class="down">${pct(e.rev_yoy)}</span></li>`).join('')}</ul></div>` : ''}</div>
      <div><div class="card"><h3>財報和營收公布期限</h3><p class="muted small">公司最晚要在這天公告，通常會更早。遇到假日順延到下一個上班日，實際以公告為準。</p><ul class="plain">${deadlines(today).map(d => `<li><span class="dl"><b>${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}</b> ${d.what}</span><span><small>${d.who}</small>${d.left ? `${d.left} 天後` : '今天'}</span></li>`).join('')}</ul></div>
      <div class="card"><h3>股東會 <small class="muted">${ag.length} 場</small></h3>${Object.keys(agBy).sort().slice(0, 40).map(d => `<div class="cal-day"><time>${Number(d.slice(5, 7))}/${Number(d.slice(8))}<small>週${week(d)}</small></time><ul>${agBy[d].map(e => `<li data-hook="cal-agm" data-code="${esc(e.code)}">${link(e)}<span class="tag">${e.type}</span><span>${e.elect ? '<small>改選董監</small>' : ''}</span></li>`).join('')}</ul></div>`).join('') || '<p class="muted">目前沒有已公告的股東會。股東常會大多在 5、6 月，公司從 3 月起陸續公告。</p>'}</div>
      <div class="card"><h3>處置股票 <small class="muted">${pu.length} 檔</small></h3><p class="muted small">短期漲跌或週轉異常，交易所改成分盤撮合的股票，買賣會比較慢。</p>${pu.length ? `<ul class="plain">${pu.map(e => `<li data-hook="cal-disposal" data-code="${esc(e.code)}">${link(e)}<span><small>${esc(e.reason)}</small>${esc(e.from.slice(5).replace('-', '/'))} 到 ${esc(e.to.slice(5).replace('-', '/'))}</span></li>`).join('')}</ul>` : '<p class="muted">目前沒有。</p>'}</div></div></div></div>`;
    root.querySelector('#cal-watch').onchange = draw;
  };
  draw();
}
export { UP, DOWN };
