// 財報頁：跟同產業比、季報、月營收、股利、本益比區間圖。
// 最新一季和估值來自政府開放資料；多年歷史要使用者打開「完整歷史」，由瀏覽器直接向 FinMind 查。
import { esc, freshRows } from './screener.js';
import { PAL, cls, fmt } from './studies.js';
import { KChart } from './kchart.js';
import { miniChart } from './miniChart.js';
import { askLong } from './longDialog.js';
import * as longHistory from './longHistory.js';

const has = v => v !== null && v !== undefined && Number.isFinite(v);
const common = r => /^\d{4}$/.test(r.code) && !r.code.startsWith('00');
const BAND = ['#338ced', '#6d95c4', '#97a2b8', '#c08a63', '#e76624'];   // 便宜 → 貴，中間是灰色
const QS = [0.1, 0.3, 0.5, 0.7, 0.9];
const st = { q: 12, years: 5, val: 'pe' };
let river = null;
export const destroyRiver = () => { river?.destroy(); river = null; };

export const quantile = (sorted, q) => {
  if (!sorted.length) return null;
  const p = (sorted.length - 1) * q, i = Math.floor(p);
  return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (p - i);
};

/** 區間圖的數字。per: [日期, 本益比, 淨值比]，closes: Map(日期 → 收盤)。每條線 = 固定倍數 × 當天的每股盈餘（或淨值） */
export function bands(per, closes, key = 'pe', from = '') {
  const k = key === 'pb' ? 2 : 1, rows = per.filter(r => r[0] >= from && closes.has(r[0]));
  const got = rows.filter(r => has(r[k])).map(r => r[k]).sort((a, b) => a - b);
  if (got.length < 60) return null;
  const mult = QS.map(q => quantile(got, q)), now = rows.at(-1)?.[k] ?? null;
  const base = rows.map(r => (has(r[k]) ? closes.get(r[0]) / r[k] : null));
  return { dates: rows.map(r => r[0]), close: rows.map(r => closes.get(r[0])), base, mult, now, lines: mult.map(m => base.map(b => (b === null ? null : b * m))),
    below: now === null ? null : Math.round(got.filter(v => v < now).length / got.length * 100), days: got.length };
}

// 數值 → 橫條上的位置 (0~100)。兩端各 5% 的極端值擠在邊上，其他公司才分得開
function spot(sorted) {
  const a = quantile(sorted, 0.05), b = quantile(sorted, 0.95);
  return v => (b > a ? Math.max(0, Math.min(100, (v - a) / (b - a) * 100)) : 50);
}

/** 在同產業裡的位置：由低到高排第幾、共幾家、中位數 */
export function rankIn(rows, key, code) {
  const l = rows.filter(r => has(r[key])).sort((a, b) => a[key] - b[key]), i = l.findIndex(r => r.code === code);
  return i < 0 || l.length < 3 ? null : { rank: i + 1, n: l.length, mid: quantile(l.map(r => r[key]), 0.5), list: l, at: spot(l.map(r => r[key])) };
}

const PEER = [['pe', '本益比', '倍', '越低代表股價相對獲利越便宜'], ['pb', '股價淨值比', '倍', ''], ['yield', '殖利率', '%', ''], ['roe', '近四季 ROE', '%', '股東的錢一年賺多少，用淨值比 ÷ 本益比算'], ['gm', '毛利率', '%', ''], ['om', '營業利益率', '%', '本業賺錢的能力'], ['nm', '稅後純益率', '%', ''], ['rev_cum_yoy', '今年累計營收年增', '%', '']];

function peers(s, rows) {
  const out = PEER.map(([k, name, unit, tip]) => {
    if (!has(s[k])) return `<li><span title="${tip}">${name}</span><b>—</b><em></em><small>${k === 'pe' || k === 'roe' ? '虧損或無資料' : '無資料'}</small></li>`;
    const r = rankIn(rows, k, s.code), v = `${fmt(s[k])}${unit === '%' ? '%' : ''}`;
    if (!r) return `<li><span title="${tip}">${name}</span><b>${v}</b><em></em><small>同產業家數太少</small></li>`;
    const dots = r.list.map(x => `<i style="left:${r.at(x[k]).toFixed(1)}%"></i>`).join('');
    return `<li><span title="${tip}">${name}</span><b>${v}</b><em class="strip" title="每個點是一家公司，越右邊數字越大">${dots}<i class="me" style="left:${r.at(s[k]).toFixed(1)}%"></i></em><small>由高到低第 ${r.n - r.rank + 1} / ${r.n}　中位數 ${fmt(r.mid)}${unit === '%' ? '%' : ''}</small></li>`;
  });
  return `<ul class="peers" data-hook="fund-peers">${out.join('')}</ul>`;
}

const qName = q => `${q.slice(0, 4)} 年第 ${q.slice(5)} 季`;
function latest(doc, s) {
  const f = doc.fin?.at(-1);
  if (!f) return '<p class="muted">這檔沒有季報資料，ETF 沒有季報。</p>';
  const yi = v => (has(v) ? `${(v / 1e5).toLocaleString(undefined, { maximumFractionDigits: 2 })} 億` : '—'), p = v => (has(v) ? `${fmt(v)}%` : '—');
  return `<p class="muted small">${esc(qName(f[0]))}，從年初累計到這一季。來源是公司申報的季報。</p><div class="kv">${[['營收', yi(f[1])], ['營業利益', yi(f[2])], ['稅後淨利', yi(f[3])], ['每股盈餘', has(f[4]) ? `${fmt(f[4])} 元` : '—'], ['毛利率', p(f[5])], ['營業利益率', p(f[6])], ['稅後純益率', p(f[7])], ['近四季 EPS', has(s.eps_ttm) ? `約 ${fmt(s.eps_ttm)} 元` : '—']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
    <p class="muted small">近四季 EPS 用官方本益比反推，虧損的公司沒有。</p>`;
}

export async function renderFund(root, { code, byCode, snapshot, loadStock, news, others }) {
  destroyRiver();
  const s = byCode.get(code), token = root.token = {};
  document.title = `${s.name} ${code} 財報 · 尋牛 TradeNiu`;
  const rows = freshRows(snapshot.stocks).filter(r => common(r) && r.industry === s.industry);
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div><h2>${esc(s.name)} <small class="muted">${esc(code)}</small></h2><p>${s.industry ? `${esc(s.industry)}　` : ''}收盤 <b>${s.close}</b> <span class="${cls(s.chg_pct)}">${has(s.chg_pct) ? `${s.chg_pct > 0 ? '+' : ''}${fmt(s.chg_pct)}%` : ''}</span>　${has(s.mcap) ? `市值 ${Math.round(s.mcap).toLocaleString()} 億` : ''}</p></div>
      <div class="head-act"><a class="btn" href="#/chart/${esc(code)}">看線圖</a><a class="btn" href="#/paper?code=${esc(code)}">模擬下單</a></div></div>
    <div class="chips">${others.filter(c => c !== code).slice(0, 10).map(c => `<a class="chip-btn" href="#/fund/${esc(c)}">${esc(byCode.get(c)?.name || c)}</a>`).join('')}</div>
    <div class="fund-top"><div class="card"><h3>跟${common(s) && s.industry ? `${esc(s.industry)}其他公司` : '同產業'}比</h3>${common(s) ? peers(s, rows) : '<p class="muted">ETF 沒有同產業比較。</p>'}</div>
      <div><div class="card"><h3>最新季報</h3><div id="fd-latest" data-hook="fund-latest"><p class="muted">讀取中…</p></div></div><div class="card"><h3>最近的公司公告</h3><div id="fd-news" data-hook="fund-news"><p class="muted">讀取中…</p></div></div></div></div>
    <div id="fd-long"></div></div>`;
  loadStock(code).then(doc => {
    if (root.token !== token) return;
    root.querySelector('#fd-latest').innerHTML = latest(doc, s);
    drawLong(root, token, { code, s, doc });
  }).catch(err => { if (root.token === token) root.querySelector('#fd-latest').innerHTML = `<p class="muted">讀取失敗：${esc(err.message)}</p>`; });
  news().then(list => {
    if (root.token !== token) return;
    const mine = list.filter(n => n.code === code).slice(0, 8);
    root.querySelector('#fd-news').innerHTML = mine.length ? `<ul class="news">${mine.map(n => `<li><time>${esc(n.date.slice(5).replace('-', '/'))}</time><span>${esc(n.title)}</span></li>`).join('')}</ul>` : '<p class="muted">最近幾天沒有重大訊息。</p>';
  });
}

async function drawLong(root, token, x) {
  const box = root.querySelector('#fd-long');
  if (!common(x.s)) return;
  if (!await longHistory.isOn(true)) {
    box.innerHTML = `<div class="card center"><h3>多年季報、月營收、股利和本益比區間圖</h3><p class="muted">官方開放資料只提供最新一季。更早的歷史，打開「完整歷史」後由你的瀏覽器直接向 FinMind 查。</p><button class="btn primary" data-hook="fund-open-long">打開完整歷史</button></div>`;
    box.querySelector('button').onclick = async () => { if (await askLong() && root.token === token) drawLong(root, token, x); };
    return;
  }
  box.innerHTML = '<div class="card"><p class="muted">載入多年歷史…</p></div>';
  let f, bars;
  try { [f, bars] = await Promise.all([longHistory.getFund(x.code), longHistory.extend(x.doc).then(d => d.bars)]); } catch (err) {
    if (root.token === token) box.innerHTML = `<div class="card"><h3>多年歷史沒載入</h3><p class="muted">${esc(err.message)}。上面的官方資料不受影響。</p></div>`;
    return;
  }
  if (root.token !== token) return;
  const seg = (k, list) => `<div class="seg" data-seg="${k}">${list.map(([v, t]) => `<button data-hook="fund-${k}-${v}" data-v="${v}" class="${String(st[k]) === String(v) ? 'active' : ''}">${t}</button>`).join('')}</div>`;
  box.innerHTML = `
    <div class="card"><header class="row"><h3>股價落在歷史估值的哪裡</h3><div class="seg-row">${seg('val', [['pe', '本益比'], ['pb', '淨值比']])}${seg('years', [[3, '3 年'], [5, '5 年'], [10, '10 年']])}</div></header><p id="rv-say" data-hook="fund-say"></p><div class="river" data-hook="fund-river"></div>
      <p class="muted small">每條線是一個固定倍數 × 當天的每股盈餘或淨值。倍數取自這段期間：最下面那條，只有 10% 的日子比它便宜；最上面那條，90% 的日子比它便宜。這是跟自己的過去比，不代表合理價。</p></div>
    <div class="card"><header class="row"><h3>季報</h3>${seg('q', [[8, '2 年'], [12, '3 年'], [20, '5 年'], [60, '全部']])}</header><div class="mc-grid"><div data-hook="fund-chart-rev" data-c="rev"></div><div data-hook="fund-chart-eps" data-c="eps"></div><div data-hook="fund-chart-mar" data-c="mar"></div><div data-hook="fund-chart-mon" data-c="mon"></div></div><div data-hook="fund-table" class="table-wrap fin-table"></div></div>
    <div class="card"><h3>股利</h3><div data-hook="fund-chart-div" data-c="div"></div></div>
    <p class="muted small">這一區的資料由 FinMind 提供，原始來源是公開資訊觀測站和證交所、櫃買中心，限個人非商業使用。單季數字，金額單位是億元。</p>`;
  const closes = new Map(bars.map(b => [b[0], b[4]]));
  const drawRiver = () => {
    destroyRiver();
    const end = f.per.at(-1)?.[0] || '', from = end ? `${Number(end.slice(0, 4)) - st.years}${end.slice(4)}` : '', b = bands(f.per, closes, st.val, from), el = box.querySelector('.river'), name = st.val === 'pe' ? '本益比' : '淨值比';
    if (!b) { el.innerHTML = '<div class="chart-note">這段期間的資料不夠，或一直虧損，畫不出區間。</div>'; box.querySelector('#rv-say').textContent = ''; return; }
    el.innerHTML = '';
    box.querySelector('#rv-say').innerHTML = b.now === null ? `目前沒有${name}（近四季虧損）。` : `目前${name} <b>${fmt(b.now)}</b> 倍。過去 ${st.years} 年有${name}的 ${b.days.toLocaleString()} 個交易日裡，<b>${b.below}%</b> 比現在低。`;
    const n = b.dates.length, tag = (c, t, v) => `<span class="lg-item"><i style="background:${c}"></i>${t}<b>${v}</b></span>`;
    river = new KChart(el);
    river.setData(b.dates.map((d, i) => [d, b.close[i], b.close[i], b.close[i], b.close[i], 0]), [{ key: 'main',
      series: [...b.lines.map((v, i) => ({ type: 'line', values: v, color: BAND[i], width: 1.4 })), { type: 'line', values: b.close, color: '#e8edf7', width: 2 }],
      lastTag: () => ({ value: b.close[n - 1], color: '#56627a' }), fmt: v => fmt(v),
      legend: i => `<div class="lg-title">${esc(x.s.name)}<span>${esc(b.dates[i])}</span></div><div class="lg-row">${tag('#e8edf7', '收盤', fmt(b.close[i]))}</div><div class="lg-row">${b.mult.map((m, k) => tag(BAND[k], `${m.toFixed(1)} 倍`, fmt(b.lines[k][i]))).join('')}</div>` }]);
    river.spacing = Math.max(0.5, (el.clientWidth - 70) / (n + 4)); river.end = n + 2; river.draw();
  };
  const drawQ = () => {
    const c = k => box.querySelector(`[data-c=${k}]`), q = f.fin.slice(-st.q), lab = q.map(r => `${r[0].slice(2, 4)}Q${r[0].slice(5)}`), m = i => q.map(r => (has(r[i]) && r[1] ? r[i] / r[1] * 100 : null));
    const pc = v => `${+v.toFixed(1)}%`, yoy = (i, k) => { const j = f.fin.length - q.length + i, p = f.fin.findIndex(r => r[0] === `${Number(f.fin[j][0].slice(0, 4)) - 1}${f.fin[j][0].slice(4)}`); return p >= 0 && f.fin[p][k] > 0 && has(f.fin[j][k]) ? (f.fin[j][k] / f.fin[p][k] - 1) * 100 : null; };
    const yt = k => i => { const v = yoy(i, k); return has(v) ? `<dt>比去年同季</dt><dd class="${cls(v)}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</dd>` : ''; };
    miniChart(c('rev'), { title: '單季營收', sub: '億元', labels: lab, series: [{ name: '營收', values: q.map(r => r[1]), color: PAL[0] }], tipExtra: yt(1) });
    miniChart(c('eps'), { title: '單季每股盈餘', sub: '元', labels: lab, series: [{ name: 'EPS', values: q.map(r => r[5]), color: PAL[3] }], tipExtra: yt(5) });
    const gross = m(2).some(has), sers = [...(gross ? [{ name: '毛利率', values: m(2), color: PAL[0] }, { name: '營業利益率', values: m(3), color: PAL[1] }] : []), { name: '淨利率', values: m(4), color: PAL[2] }];
    miniChart(c('mar'), { title: gross ? '三率' : '淨利率', sub: '%', type: 'line', labels: lab, fmt: pc, series: sers });
    const mon = f.rev.slice(-Math.min(60, st.q * 3));
    miniChart(c('mon'), { title: '月營收', sub: '億元', labels: mon.map(r => r[0].slice(2).replace('-', '/')), series: [{ name: '營收', values: mon.map(r => r[1]), color: PAL[0] }], tipExtra: i => (has(mon[i][2]) ? `<dt>年增</dt><dd class="${cls(mon[i][2])}">${mon[i][2] > 0 ? '+' : ''}${mon[i][2].toFixed(1)}%</dd>` : '') });
    const n2 = v => (has(v) ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '—'), rev = [...q.keys()].reverse();
    box.querySelector('.fin-table').innerHTML = `<table class="grid"><thead><tr><th>季</th><th>營收</th><th>年增</th><th>毛利率</th><th>營業利益率</th><th>淨利率</th><th>稅後淨利</th><th>EPS</th></tr></thead><tbody>${rev.map(i => { const r = q[i], y = yoy(i, 1), p = v => (has(v) ? pc(v) : '—'); return `<tr><td>${esc(r[0])}</td><td>${n2(r[1])}</td><td class="${cls(y)}">${has(y) ? `${y > 0 ? '+' : ''}${(Math.round(y * 10) / 10 || 0).toFixed(1)}%` : '—'}</td><td>${p(m(2)[i])}</td><td>${p(m(3)[i])}</td><td>${p(m(4)[i])}</td><td>${n2(r[4])}</td><td class="${r[5] < 0 ? 'down' : ''}">${n2(r[5])}</td></tr>`; }).join('')}</tbody></table>`;
  };
  if (f.per.length) drawRiver();
  if (f.fin.length) drawQ(); else box.querySelector('.mc-grid').innerHTML = '<p class="muted">FinMind 沒有這檔的季報。</p>';
  const dv = f.div.slice(-12), dc = box.querySelector('[data-c=div]');
  if (dv.length) miniChart(dc, { title: '每年現金股利', sub: '元 / 股，按獲利年度，最近一年可能還沒發完', height: 170, labels: dv.map(r => String(r[0])), series: [{ name: '現金股利', values: dv.map(r => r[1]), color: PAL[2] }], tipExtra: i => `${dv[i][2] ? `<dt>股票股利</dt><dd>${fmt(dv[i][2])}</dd>` : ''}<dt>發放次數</dt><dd>${dv[i][3]}</dd>` });
  else dc.innerHTML = '<p class="muted">沒有查到股利紀錄。</p>';
  box.onclick = e => {
    const b = e.target.closest('[data-seg] button'); if (!b) return;
    const k = b.parentElement.dataset.seg; st[k] = k === 'val' ? b.dataset.v : Number(b.dataset.v);
    b.parentElement.querySelectorAll('button').forEach(y => y.classList.toggle('active', y === b));
    if (k === 'q') drawQ(); else drawRiver();
  };
}
