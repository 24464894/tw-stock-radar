// 市場總覽底下的頁面：熱力圖 (heatmap)、市場寬度 (breadth)、公告、行事曆 (calendar)。數字在 market.js 算好。
import { treemap, heatColor, SIZE, COLOR, heatRows, heatGroups, industriesOf, breadthSeries, filterNews, deadlines, revenueRank, calendar } from '../market.js';
import { PAL, UP, DOWN, alpha } from '../colors.js';
import { pct } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { paint, token, rgb } from './theme.js';
import { term } from '../i18n.js';
import { KChart } from './kchart.js';
import { toast } from './widgets.js';
import * as alerts from '../alerts.js';
import { MAX, href } from '../compare.js';

export const SUBNAV = [['', '今日'], ['today', '我的今天'], ['recap', '盤後重點'], ['heatmap', '熱力圖'], ['breadth', '市場寬度'], ['calendar', '行事曆'], ['news', '公告']];
export const subnav = on => `<nav class="subnav" aria-label="市場" data-hook="subnav">${SUBNAV.map(([k, t]) => `<a href="#/${k}" data-hook="tab-${k}" class="${k === on ? 'active' : ''}">${t}</a>`).join('')}</nav>`;

// ---------- 熱力圖 ----------
const heat = { size: 'mcap', color: 'chg_pct', ind: '', market: 'all' };

export function renderHeatmap(root, { snapshot }) {
  const rows = heatRows(snapshot), inds = industriesOf(rows);
  const tone = Object.fromEntries(['up', 'mid', 'down', 'none'].map(k => [k, rgb(token(`--heat-${k}`))])), color = (x, max) => heatColor(x, max, tone);
  const font = token('--chart-font-cjk');
  const opt = (list, v) => list.map(x => `<option value="${x[0]}" ${x[0] === v ? 'selected' : ''}>${x[1]}</option>`).join('');
  root.innerHTML = `<div class="wrap wide">${subnav('heatmap')}
    <div class="toolbar heat-bar"><label>方塊大小 <select data-hook="heat-size" data-k="size">${opt(SIZE, heat.size)}</select></label><label>顏色 <select data-hook="heat-color" data-k="color">${opt(COLOR, heat.color)}</select></label>
      <label>市場 <select data-hook="heat-market" data-k="market">${opt([['all', '上市＋上櫃'], ['TWSE', '上市'], ['TPEx', '上櫃']], heat.market)}</select></label>
      <label>產業 <select data-hook="heat-ind" data-k="ind"><option value="">全部</option>${inds.map(i => `<option value="${esc(i)}" ${i === heat.ind ? 'selected' : ''}>${esc(term(i))}</option>`).join('')}</select></label><a class="btn sm" data-hook="heat-compare" hidden>最大的 ${MAX} 檔比一比</a><span class="spacer"></span><span class="heat-legend" id="heat-legend"></span></div>
    ${rows.length ? '<div class="heat"><canvas data-hook="heat-canvas"></canvas><div class="heat-tip" hidden></div></div><p class="muted small">點產業名稱放大，點股票看線圖。每個產業最多畫 40 檔，其餘太小就不畫。</p>' : '<div class="card"><p class="muted">還沒有產業資料，等下一次每日更新後就會出現。</p></div>'}</div>`;
  if (!rows.length) return;
  const box = root.querySelector('.heat'), cv = box.querySelector('canvas'), tip = box.querySelector('.heat-tip'), ctx = cv.getContext('2d');
  let cells = [], heads = [];
  const draw = () => {
    if (!box.isConnected) return;
    const W = box.clientWidth, H = box.clientHeight, dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = token('--bg'); ctx.fillRect(0, 0, W, H);
    const [, , max] = COLOR.find(c => c[0] === heat.color), size = r => r[heat.size] || 0;
    const groups = heatGroups(rows, heat), cmp = root.querySelector('[data-hook="heat-compare"]'), top = heat.ind ? groups[0]?.list.slice(0, MAX).map(r => r.code) || [] : [];
    cmp.hidden = top.length < 2; if (!cmp.hidden) cmp.href = href(top);
    cells = []; heads = [];
    for (const g of treemap(groups, x => x.sum, 0, 0, W, H)) {
      const head = g.w > 46 && g.h > 34 ? 17 : 0;
      if (head) {
        heads.push({ name: g.item.name, x: g.x, y: g.y, w: g.w, h: head });
        ctx.font = `600 11px ${font}`; ctx.fillStyle = token('--text-2'); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(clip(ctx, term(g.item.name), g.w - 8), g.x + 4, g.y + 9);
      }
      for (const c of treemap(g.item.list, size, g.x + 1, g.y + head, g.w - 2, g.h - head - 1)) {
        const v = c.item[heat.color];
        ctx.fillStyle = color(v, max); ctx.fillRect(c.x + .5, c.y + .5, Math.max(0, c.w - 1), Math.max(0, c.h - 1));
        cells.push(c);
        if (c.w > 30 && c.h > 18) {
          const fs = Math.max(10, Math.min(20, c.w / 4.6, c.h / 2.6)), two = c.h > fs * 2.3;
          ctx.textAlign = 'center'; ctx.fillStyle = token('--heat-text'); ctx.font = `700 ${fs}px ${font}`;
          ctx.fillText(clip(ctx, c.item.name, c.w - 6), c.x + c.w / 2, c.y + c.h / 2 - (two ? fs * .5 : 0));
          if (two) { ctx.font = `600 ${Math.max(9, fs * .72)}px sans-serif`; ctx.fillStyle = paint('var(--heat-text)/.88'); ctx.fillText(pct(v), c.x + c.w / 2, c.y + c.h / 2 + fs * .62); }
        }
      }
    }
    root.querySelector('#heat-legend').innerHTML = `${-max}%${[-1, -.6, -.3, 0, .3, .6, 1].map(t => `<i style="background:${color(t * max, max)}"></i>`).join('')}+${max}%`;
  };
  const at = e => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, inside = c => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h; return { x, y, cell: cells.find(inside), head: heads.find(inside) }; };
  cv.onmousemove = e => {
    const { x, y, cell, head } = at(e); cv.style.cursor = cell || head ? 'pointer' : '';
    tip.hidden = !cell; if (!cell) return;
    const s = cell.item, label = COLOR.find(c => c[0] === heat.color)[1];
    tip.innerHTML = `<b>${esc(s.name)} ${esc(s.code)}</b><span>${esc(term(s.industry))}</span><dl><dt>收盤</dt><dd>${s.close}</dd><dt>今日</dt><dd class="${cls(s.chg_pct)}">${pct(s.chg_pct)}</dd>${heat.color !== 'chg_pct' ? `<dt>${label}</dt><dd>${pct(s[heat.color])}</dd>` : ''}<dt>市值</dt><dd>${s.mcap ? `${Math.round(s.mcap).toLocaleString()} 億` : '—'}</dd><dt>成交值</dt><dd>${(s.value || 0).toFixed(1)} 億</dd></dl>`;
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
  const b = breadthSeries(m), last = b.ew.length - 1;
  const it = (l, v, c) => `<span class="lg-item"><i style="background:${c}"></i>${l}<b>${v ?? '—'}</b></span>`, n0 = v => (v === null ? '—' : Math.round(v).toLocaleString());
  const h = 104;
  const tone = v => (v >= 0 ? alpha(UP, .6) : alpha(DOWN, .6));
  breadthChart = new KChart(box);
  breadthChart.setData(b.bars, [
    { key: 'main', series: [{ type: 'candle', style: 'area' }], lastTag: () => ({ value: b.ew[last], color: 'var(--accent-tag)' }), fmt: v => v.toFixed(2),
      legend: i => `<div class="lg-title">全市場等權指數<span>${esc(b.dates[i])}</span></div><div class="lg-row">${it('指數', b.ew[i], 'var(--accent)')}${it('成交值', b.value[i] === null ? '—' : `${n0(b.value[i])} 億`, 'var(--chart-text)')}</div>` },
    { key: 'net', height: h, levels: [0], series: [{ type: 'hist', values: b.net, colors: b.net.map(tone) }], legend: i => `<span class="lg-name">上漲減下跌家數</span><span class="lg-item up">漲 <b>${b.up[i]}</b></span><span class="lg-item down">跌 <b>${b.down[i]}</b></span>` },
    { key: 'above', height: h, fixed: [0, 100], levels: [20, 80], series: [{ type: 'line', values: b.above20, color: PAL[1], width: 1.6 }, { type: 'line', values: b.above60, color: PAL[0], width: 1.6 }], legend: i => `<span class="lg-name">站上均線的股票 %</span>${it('月線', b.above20[i], PAL[1])}${it('季線', b.above60[i], PAL[0])}` },
    { key: 'hl', height: h, levels: [0], series: [{ type: 'hist', values: b.highLow, colors: b.highLow.map(tone) }], legend: i => `<span class="lg-name">60 日新高減新低</span><span class="lg-item up">新高 <b>${b.high[i] ?? '—'}</b></span><span class="lg-item down">新低 <b>${b.low[i] ?? '—'}</b></span>` },
    { key: 'margin', height: h, series: [{ type: 'area', values: b.margin, color: PAL[3], width: 1.5, connect: true, fill: alpha(PAL[3], .2) }], legend: i => `<span class="lg-name">全市場融資餘額</span>${it('張', n0(b.margin[i]), PAL[3])}` },
  ]);
}
export const destroyBreadth = () => { breadthChart?.destroy(); breadthChart = null; };

// ---------- 公告 ----------
const nf = { q: '', watch: false, n: 120 };
export async function renderNews(root, { news, byCode, watchCodes, snapshot }) {
  root.innerHTML = `<div class="wrap">${subnav('news')}<div class="page-head"><div><h2>公司公告</h2><p>上市、上櫃公司最近幾天的重大訊息標題，每個交易日晚上更新。全文請到<a href="https://mops.twse.com.tw/" target="_blank" rel="noopener">公開資訊觀測站</a>查。</p></div></div>
    <div class="toolbar"><input id="nw-q" data-hook="news-find" type="search" placeholder="找代號、名稱或關鍵字，例如 股利" value="${esc(nf.q)}" aria-label="搜尋公告"><label class="check"><input type="checkbox" id="nw-w" data-hook="news-watch" ${nf.watch ? 'checked' : ''}> 只看自選</label><button class="btn sm" data-hook="news-alert">自選有新公告就提醒我</button><span class="spacer"></span><span class="muted" id="nw-n"></span></div><div class="card" id="nw-list"><p class="muted">讀取中…</p></div></div>`;
  const all = (await news()).filter(n => byCode.has(n.code)), box = root.querySelector('#nw-list');
  const draw = () => {
    const l = filterNews(all, nf, byCode, watchCodes());
    root.querySelector('#nw-n').textContent = `${l.length.toLocaleString()} 則`;
    box.innerHTML = l.length ? `<ul class="news wide">${l.slice(0, nf.n).map((n, i) => `${i && l[i - 1].date === n.date ? '' : `<li class="day">${esc(n.date)}</li>`}<li data-hook="news-row" data-code="${esc(n.code)}"><time>${esc(n.time)}</time><a href="#/fund/${esc(n.code)}">${logo(n.code, byCode.get(n.code).name, 'sm')}<b>${esc(n.code)}</b> ${esc(byCode.get(n.code).name)}</a><span lang="zh-Hant">${esc(n.title)}</span></li>`).join('')}</ul>${l.length > nf.n ? '<button class="btn" id="nw-more">看更多</button>' : ''}` : `<p class="muted">${all.length ? '沒有符合的公告。' : '還沒有公告資料，等下一次每日更新後就會出現。'}</p>`;
    const m = box.querySelector('#nw-more'); if (m) m.onclick = () => { nf.n += 200; draw(); };
  };
  root.querySelector('[data-hook="news-alert"]').onclick = () => { try { alerts.addNews('*', '', snapshot.date, { news: all, watch: watchCodes() }); toast('已加入，在「警示」頁可以關掉'); } catch (err) { toast(err.message, true); } };
  root.querySelector('#nw-q').oninput = e => { nf.q = e.target.value; nf.n = 120; draw(); };
  root.querySelector('#nw-w').onchange = e => { nf.watch = e.target.checked; nf.n = 120; draw(); };
  draw();
}

// ---------- 行事曆 ----------
export async function renderCalendar(root, { snapshot, events, byCode, watchCodes }) {
  const ev = await events(), today = snapshot.date;
  const { ym, best, worst } = revenueRank(snapshot);
  const draw = () => {
    const only = root.querySelector('#cal-watch')?.checked, { exdiv, agm, disposal } = calendar(ev, today, only ? watchCodes() : null);
    const link = e => `<a href="#/chart/${esc(e.code)}">${logo(e.code, e.name, 'sm')}<b>${esc(e.code)}</b> ${esc(byCode.get(e.code)?.name || e.name)}</a>`;
    const week = d => '日 一 二 三 四 五 六'.split(' ')[new Date(`${d}T00:00:00Z`).getUTCDay()];
    root.innerHTML = `<div class="wrap">${subnav('calendar')}
      <div class="page-head"><div><h2>行事曆</h2><p>從 ${esc(today)} 起。除權息日是證交所、櫃買中心公布的預告，可能再調整。</p></div><label class="check"><input type="checkbox" id="cal-watch" data-hook="cal-watch" ${only ? 'checked' : ''}> 只看自選</label></div>
      <div class="cal-grid"><div><div class="card"><h3>除權息預告 <small class="muted">${exdiv.n} 檔</small> <a class="btn sm" href="#/dividends" data-hook="cal-divcal">我的股利月曆</a></h3>
        ${exdiv.days.map(({ date: d, list }) => `<div class="cal-day"><time>${Number(d.slice(5, 7))}/${Number(d.slice(8))}<small>週${week(d)}</small></time><ul>${list.map(e => { const c = byCode.get(e.code)?.close; return `<li data-hook="cal-exdiv" data-code="${esc(e.code)}">${link(e)}<span class="tag">除${term(e.type)}</span><span>${e.cash ? `現金 ${+e.cash.toFixed(4)} 元${c ? `<small>約 ${(e.cash / c * 100).toFixed(2)}%</small>` : ''}` : e.type === '息' ? '<small>金額未公告</small>' : ''}${e.stock ? ` 配股率 ${+e.stock.toFixed(4)}` : ''}</span></li>`; }).join('')}</ul></div>`).join('') || '<p class="muted">沒有資料。</p>'}</div>
      ${ym ? `<div class="card"><h3>${Number(ym.slice(5))} 月營收年增最多</h3><p class="muted small">今年和去年同月都有 1 億以上的公司</p><ul class="plain">${best.map(e => `<li>${link(e)}<span class="up">${pct(e.rev_yoy)}</span></li>`).join('')}</ul></div><div class="card"><h3>${Number(ym.slice(5))} 月營收年減最多</h3><ul class="plain">${worst.map(e => `<li>${link(e)}<span class="down">${pct(e.rev_yoy)}</span></li>`).join('')}</ul></div>` : ''}</div>
      <div><div class="card"><h3>財報和營收公布期限</h3><p class="muted small">公司最晚要在這天公告，通常會更早。遇到假日順延到下一個上班日，實際以公告為準。</p><ul class="plain">${deadlines(today).map(d => `<li><span class="dl"><b>${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}</b> ${d.what}</span><span><small>${d.who}</small>${d.left ? `${d.left} 天後` : '今天'}</span></li>`).join('')}</ul></div>
      <div class="card"><h3>股東會 <small class="muted">${agm.n} 場</small></h3>${agm.days.slice(0, 40).map(({ date: d, list }) => `<div class="cal-day"><time>${Number(d.slice(5, 7))}/${Number(d.slice(8))}<small>週${week(d)}</small></time><ul>${list.map(e => `<li data-hook="cal-agm" data-code="${esc(e.code)}">${link(e)}<span class="tag">${term(e.type)}</span><span>${e.elect ? '<small>改選董監</small>' : ''}</span></li>`).join('')}</ul></div>`).join('') || '<p class="muted">目前沒有已公告的股東會。股東常會大多在 5、6 月，公司從 3 月起陸續公告。</p>'}</div>
      <div class="card"><h3>處置股票 <small class="muted">${disposal.length} 檔</small></h3><p class="muted small">短期漲跌或週轉異常，交易所改成分盤撮合的股票，買賣會比較慢。</p>${disposal.length ? `<ul class="plain">${disposal.map(e => `<li data-hook="cal-disposal" data-code="${esc(e.code)}">${link(e)}<span><small>${esc(term(e.reason))}</small>${esc(e.from.slice(5).replace('-', '/'))} 到 ${esc(e.to.slice(5).replace('-', '/'))}</span></li>`).join('')}</ul>` : '<p class="muted">目前沒有。</p>'}</div></div></div></div>`;
    root.querySelector('#cal-watch').onchange = draw;
  };
  draw();
}
