// 季節性頁的畫面：每個月過去漲跌的分布圖、單月摘要、統計表、逐年表。計算在 seasonality.js。
// 要多年日 K，所以跟線圖、財報一樣，由瀏覽器直接向 FinMind 查（要接上使用者自己的 token）。
import { monthly, monthlyUs, recent, byMonth, byYear, summary, MIN_YEARS, FEW_YEARS } from '../seasonality.js';
import * as longHistory from '../longHistory.js';
import { has } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { ticks } from './miniChart.js';
import { askLong, aboutLong, openLabel, finmindCredit } from './longDialog.js';
import { stockLinks, starButton, alertButton } from './stockNav.js';
import { isUs } from '../stockPages.js';
import { dashSymbol } from '../us.js';

// years: 20 年可以避開除權息紀錄不全的早年，每個月的年數也一樣多；0 = 全部
const st = { key: 'adj', years: 20, month: null };
const pc = (v, d = 1) => { if (!has(v)) return '—'; const r = Math.round(v * 10 ** d) / 10 ** d || 0; return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(d)}%`; };
const colored = (v, d) => `<span class="${cls(v)}">${pc(v, d)}</span>`;
const share = v => (has(v) ? `${Math.round(v)}%` : '—');
const zh = ym => `${ym.slice(0, 4)} 年 ${Number(ym.slice(5))} 月`;

/** name：這一檔的名稱；others：上面列出來可以直接換的 [{ code, name }] */
export function renderSeason(root, { code, name, byCode, loadStock, others }) {
  const s = { name }, token = root.token = {};
  document.title = `${s.name} ${code} 季節性 · 尋牛 TradeNiu`;
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div class="with-logo">${logo(code, s.name, 'lg')}<div><h2>${esc(s.name)} <small class="muted">${esc(code)}</small></h2><p>過去每一年，各個月份漲還是跌、漲跌多少</p></div></div>
      <div class="head-act">${starButton(byCode, code)}${alertButton(code)}${stockLinks(code, 'season')}</div></div>
    <div class="chips" data-hook="season-others">${others.filter(o => o.code !== code).map(o => `<a class="chip-btn" href="#/season/${esc(encodeURIComponent(o.code))}">${esc(o.name)}</a>`).join('')}</div>
    <div id="sn-body" data-hook="season-body" data-code="${esc(code)}"></div></div>`;
  load(root, token, { code, us: isUs(code), loadStock });
}

async function load(root, token, x) {
  const box = root.querySelector('#sn-body'), alive = () => root.token === token;
  if (!await longHistory.isOn(true)) {
    if (!alive()) return;
    box.innerHTML = `<div class="card center"><h3>要有多年股價才看得出季節性</h3><p class="muted">${x.us ? '本站自己的美股股價只有最近幾天' : '本站自己的股價只有最近幾個月'}。接上你自己的 FinMind token，你的瀏覽器就能直接查這一檔多年的股價，馬上算給你看。</p><button class="btn primary" data-hook="season-open-long">${openLabel()}</button></div>`;
    box.querySelector('button').onclick = async () => { if (await askLong() && alive()) load(root, token, x); };
    return;
  }
  if (!alive()) return;
  box.innerHTML = '<div class="card"><p class="muted" data-hook="season-loading">載入多年股價…</p></div>';
  let months;
  try {
    if (x.us) {
      const symbol = dashSymbol(x.code); if (!symbol) throw new Error(`FinMind 查不了 ${x.code} 這種代號`);
      months = monthlyUs(await longHistory.getUs(symbol));
    } else {
      const [doc, acts] = await Promise.all([x.loadStock(x.code).then(longHistory.extend), longHistory.getActs(x.code)]);
      months = monthly(doc.bars, acts);
    }
  } catch (err) {
    if (!alive()) return;
    box.innerHTML = `<div class="card center" data-hook="season-error"><h3>多年股價沒載入</h3><p class="muted">${esc(err.message)}。</p><button class="btn" data-hook="season-retry">再試一次</button>${longHistory.needsToken(err) ? ' <button class="btn" data-change data-hook="season-change">換一個 token</button>' : ''}</div>`;
    box.querySelector('button').onclick = () => { longHistory.retry(); load(root, token, x); };
    const change = box.querySelector('[data-change]'); if (change) change.onclick = async () => { if (await askLong({ change: true }) && alive()) load(root, token, x); };
    return;
  }
  if (!alive()) return;
  if (!months.some(m => has(m.adj))) { box.innerHTML = '<div class="card center"><h3>還沒有完整的月份</h3><p class="muted">這檔的股價太短，至少要有一個從頭到尾都過完的月份才能算。</p></div>'; return; }
  box.reload = () => { if (alive()) load(root, token, x); };
  draw(box, months, x.us);
}

function draw(box, months, us) {
  const spans = [10, 20].filter(y => months.length > y * 12);
  const years = spans.includes(st.years) ? st.years : 0;       // 上市不夠久就用全部，換到別檔再回到原本選的
  st.month ??= Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).slice(5, 7));
  const list = recent(months, years), stats = byMonth(list, st.key), sum = summary(stats);
  const seg = (k, now, opts) => `<div class="seg" data-seg="${k}">${opts.map(([v, t]) => `<button data-hook="season-${k}-${v}" data-v="${v}" class="${now === v ? 'active' : ''}" aria-pressed="${now === v}">${t}</button>`).join('')}</div>`;
  const say = m => `<b>${m.month} 月</b>：${m.n} 年有 <b>${m.up}</b> 年上漲，中位數 ${colored(m.median)}`;
  const head = sum.best ? `<p class="sn-say" data-hook="season-say" data-best="${sum.best.month}" data-worst="${sum.worst.month}"><span>最常漲的是 ${say(sum.best)}</span><span>最少漲的是 ${say(sum.worst)}</span></p>${sum.years < FEW_YEARS ? `<p class="warn-text" data-hook="season-few">只有 ${sum.years === sum.most ? sum.years : `${sum.years}～${sum.most}`} 年，差一兩年比例就會變很多。</p>` : ''}`
    : `<p class="warn-text" data-hook="season-few">年數太少（有的月份只有 ${sum.years} 年，至少要 ${MIN_YEARS} 年），看不出哪個月常漲。下面的數字先當紀錄看。</p>`;
  box.innerHTML = `
    <div class="card"><header class="row"><h3>哪幾個月常漲 <small class="muted" data-hook="season-span">${zh(list[0].ym)}到 ${zh(list.at(-1).ym)}</small></h3><div class="seg-row">${seg('key', st.key, [['adj', '含股利'], ['raw', '不含股利']])}${spans.length ? seg('years', years, [...spans.map(y => [y, `${y} 年`]), [0, '全部']]) : ''}</div></header>
      ${head}
      <div class="sn-top"><div class="sn-chart"><div class="sn-plot" data-hook="season-chart"><svg role="img" aria-label="每個月過去各年的漲跌分布，數字在下面的表格"></svg><div class="heat-tip" hidden></div></div>
        <div class="sn-months" role="group" aria-label="選一個月份">${stats.map(m => `<button data-hook="season-month" data-m="${m.month}" aria-label="${m.month} 月，${m.n} 年有 ${m.up} 年上漲"><span>${m.month}月</span><b>${share(m.share)}</b></button>`).join('')}</div>
        <p class="muted small sn-key">每一點是一年，橫線是中位數，空心的點漲跌太大、畫在邊上。月份下面的百分比是上漲的年數占幾成。</p></div>
        <div class="sn-one" data-hook="season-one"></div></div>
      <p class="muted small">${us ? (st.key === 'adj' ? '<b>含股利：</b>用連股利也還原的收盤價算，股利是稅前的。漲跌是美元的，沒有算匯率。' : '<b>不含股利：</b>只看收盤價，除息當天的缺口會變成下跌；拆股已經換算。漲跌是美元的，沒有算匯率。') : st.key === 'adj' ? '<b>含股利：</b>除權息、分割、減資都照交易所公布的參考價換算，股利算在漲跌裡。' : '<b>不含股利：</b>照原始股價算，除權息當天的缺口會變成下跌；分割、減資仍然有換算。'}這個月還沒過完，不算進去。這是過去的統計，不代表以後會一樣，也不是買賣建議。</p></div>
    <div class="card"><h3>每個月的統計</h3><div class="table-wrap sn-table"><table class="grid" data-hook="season-stats"><thead><tr><th>月份</th><th>年數</th><th>上漲</th><th>上漲比例</th><th>平均</th><th>中位數</th><th>最好</th><th>最差</th></tr></thead><tbody>${stats.map(m => `<tr data-hook="season-stat" data-m="${m.month}" data-years="${m.n}" data-up="${m.up}" data-avg="${has(m.avg) ? m.avg.toFixed(4) : ''}" data-median="${has(m.median) ? m.median.toFixed(4) : ''}"><td>${m.month} 月</td><td>${m.n}</td><td>${m.up}</td><td>${share(m.share)}</td><td>${colored(m.avg)}</td><td>${colored(m.median)}</td><td>${m.best ? `${colored(m.best.v)} <small>${m.best.year}</small>` : '—'}</td><td>${m.worst ? `${colored(m.worst.v)} <small>${m.worst.year}</small>` : '—'}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h3>每一年 <small class="muted">單位是 %，左右可以捲動</small></h3><div class="table-wrap sn-table sn-years"><table class="grid" data-hook="season-years"><thead><tr><th>年</th>${stats.map(m => `<th>${m.month}月</th>`).join('')}<th>全年</th></tr></thead><tbody>${byYear(list, st.key).map(r => `<tr data-hook="season-year" data-year="${r.year}"><th scope="row">${r.year}</th>${r.cells.map(heat).join('')}<td class="sn-total">${has(r.total) ? num(r.total) : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">${us ? '空白是還沒過完、還沒上市，或不在選的期間裡。「—」是前一個月整月沒有交易，或沒有還原價，所以不算進去。' : '空白是還沒過完、還沒上市，或不在選的期間裡。「—」是那個月股價換過基準，停牌過，或那時還在興櫃，查不到參考價，所以不算進去。'}</p></div>
    <p class="muted small">${finmindCredit()}。${us ? '由你的瀏覽器用你的 token 直接查，只給你自己看。' : '原始來源是證交所、櫃買中心，由你的瀏覽器用你的 token 直接查，只給你自己看。本站的數字從 1994 年 11 月起算。'}<button class="link-btn" data-about data-hook="long-about">說明</button></p>`;
  box.querySelector('[data-about]').onclick = async () => { if (await aboutLong()) box.reload(); };
  drawPlot(box.querySelector('.sn-plot'), stats);
  pickMonth(box, stats, st.month);
  box.onclick = e => {
    const m = e.target.closest('.sn-months button'); if (m) { pickMonth(box, stats, Number(m.dataset.m)); return; }
    const b = e.target.closest('[data-seg] button'); if (!b) return;
    const k = b.parentElement.dataset.seg, hook = b.dataset.hook;
    st[k] = k === 'years' ? Number(b.dataset.v) : b.dataset.v;
    draw(box, months, us);
    box.querySelector(`[data-hook="${hook}"]`).focus();      // 用鍵盤操作時不要跳回最上面
  };
}

const num = v => { const r = Math.round(v * 10) / 10 || 0; return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}`; };
// 逐年表的一格：顏色越深漲跌越多，15% 以上一樣深
function heat(v) {
  if (v === undefined) return '<td></td>';
  if (v === null) return '<td class="muted" title="查不到參考價，不算進去">—</td>';
  const a = Math.min(1, Math.abs(v) / 15) * 0.5;
  return `<td data-v="${v.toFixed(4)}" style="background:rgba(var(--${v >= 0 ? 'up' : 'down'}-rgb),${a.toFixed(2)})">${num(v)}</td>`;
}

function pickMonth(box, stats, month) {
  st.month = month;
  const m = stats[month - 1], one = box.querySelector('.sn-one'), kv = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  box.querySelectorAll('.sn-months button').forEach(b => { const on = Number(b.dataset.m) === month; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
  box.querySelectorAll('.sn-plot [data-col]').forEach(r => r.classList.toggle('on', Number(r.dataset.col) === month));
  one.dataset.m = month;
  one.innerHTML = `<div class="sn-big"><b>${month} 月</b><strong>${share(m.share)}</strong><span>${m.n ? `${m.n} 年有 ${m.up} 年上漲` : '沒有資料'}</span></div>
    <div class="kv">${kv('平均', colored(m.avg))}${kv('中位數', colored(m.median))}${kv('最好', m.best ? `${colored(m.best.v)} <small>${m.best.year}</small>` : '—')}${kv('最差', m.worst ? `${colored(m.worst.v)} <small>${m.worst.year}</small>` : '—')}</div>
    <p class="muted small">${m.n && m.avg > 0 !== m.median > 0 ? '平均和中位數一正一負，代表平均被少數幾年拉走，看中位數比較準。' : '中位數是一半的年份比它好、一半比它差，比平均不怕極端的年份。'}</p>`;
}

/** 分布圖：12 欄，每一點是一年。太遠的點貼在邊上，用空心表示 */
function drawPlot(plot, stats) {
  const svg = plot.querySelector('svg'), tip = plot.querySelector('.heat-tip'), H = 300, R = 44, T = 12, B = 8;
  const all = stats.flatMap(m => m.list.map(x => x.v)).sort((a, b) => a - b), at = q => all[Math.round((all.length - 1) * q)];
  // 頭尾各 1.5% 的極端值不拉開座標，不然其他年會擠成一團
  let lo = Math.min(0, at(0.015)), hi = Math.max(0, at(0.985)); const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  let dots = [];
  const paint = () => {
    const W = plot.clientWidth; if (!W) return;
    const w = (W - R) / 12, r = w > 44 ? 4 : 3, y = v => T + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo) * (H - T - B);
    let g = stats.map((m, k) => `<rect data-col="${m.month}" class="sn-col ${m.month === st.month ? 'on' : ''}" x="${(w * k + 1).toFixed(1)}" y="0" width="${(w - 2).toFixed(1)}" height="${H}" rx="6"/>`).join('');
    g += ticks(lo, hi, 5).map(v => `<line x1="0" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'zero' : 'grid'}"/><text x="${W - R + 6}" y="${y(v) + 4}">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%</text>`).join('');
    dots = [];
    stats.forEach((m, k) => {
      const cx = w * (k + 0.5), room = w / 2 - r - 2, put = [];
      for (const p of [...m.list].sort((a, b) => a.v - b.v)) {           // 高度太近的點往左右錯開
        const py = y(p.v); let dx = 0;
        for (let t = 0; t < 40; t++) {
          dx = Math.ceil(t / 2) * (t % 2 ? 1 : -1) * (r + 0.5);
          if (Math.abs(dx) > room) { dx = 0; break; }
          if (!put.some(o => (o.x - cx - dx) ** 2 + (o.y - py) ** 2 < (2 * r + 0.5) ** 2)) break;
        }
        const d = { x: cx + dx, y: py, year: p.year, month: m.month, v: p.v, far: p.v < lo || p.v > hi }; put.push(d); dots.push(d);
        g += `<circle cx="${d.x.toFixed(1)}" cy="${py.toFixed(1)}" r="${r}" class="${p.v > 0 ? 'up' : p.v < 0 ? 'down' : 'flat'}${d.far ? ' far' : ''}"/>`;
      }
      if (m.n) g += `<line x1="${(cx - Math.min(18, w * 0.42)).toFixed(1)}" x2="${(cx + Math.min(18, w * 0.42)).toFixed(1)}" y1="${y(m.median)}" y2="${y(m.median)}" class="mid"/>`;
    });
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.innerHTML = g;
  };
  plot.style.height = `${H}px`;
  plot.onpointermove = e => {
    const b = plot.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    const d = dots.reduce((a, o) => { const q = (o.x - px) ** 2 + (o.y - py) ** 2; return q < 400 && (!a || q < a.q) ? { ...o, q } : a; }, null);
    if (!d) { tip.hidden = true; return; }
    tip.innerHTML = `<b>${d.year} 年 ${d.month} 月</b><span class="${cls(d.v)}">${pc(d.v)}</span>`; tip.hidden = false;
    tip.style.left = `${d.x + 14 + tip.offsetWidth > b.width ? Math.max(0, d.x - 14 - tip.offsetWidth) : d.x + 14}px`; tip.style.top = `${Math.max(0, Math.min(H - tip.offsetHeight, d.y - 20))}px`;
  };
  plot.onpointerleave = () => { tip.hidden = true; };
  plot.onclick = e => { const k = Math.floor((e.clientX - plot.getBoundingClientRect().left) / ((plot.clientWidth - R) / 12)); if (k >= 0 && k < 12) plot.parentElement.querySelectorAll('.sn-months button')[k].click(); };
  new ResizeObserver(paint).observe(plot);
  paint();
}
