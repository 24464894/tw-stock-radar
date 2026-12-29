// 籌碼雷達的畫面。排行、分類、判斷標準都在 chips.js。
import { chipCheck, marginNote, chipUniverse, chipPool, topBy, quadrants, axisMax, moneyFlow, brokerFlows } from '../chips.js';
import { PAL, UP, DOWN, alpha } from '../colors.js';
import { pct, lots as n0, signed as sg } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { paint, token } from './theme.js';

const TABS = [['quad', '價資四象限'], ['holders', '大戶持股'], ['short', '券資比與借券'], ['insti', '法人（上櫃）'], ['money', '產業資金'], ['brokers', '券商進出']];
const st = { tab: 'quad', span: 5, ind: '', min: 0.5, watch: false };

export const chipCheckHtml = s => {
  const list = chipCheck(s), up = list.filter(x => x.good > 0).length, dn = list.filter(x => x.good < 0).length;
  return `<div class="sec-title">籌碼健檢 <em>偏多 ${up}・偏空 ${dn}</em></div><ul class="check-list">${list.map(x => `<li title="標準：${esc(x.rule)}"><i class="${x.good > 0 ? 'up' : x.good < 0 ? 'down' : ''}">${x.good > 0 ? '▲' : x.good < 0 ? '▼' : '–'}</i><b>${x.name}</b><span>${esc(x.text)}</span></li>`).join('')}</ul><div class="side-note">只是把數字照固定標準分類，不是買賣建議。</div>`;
};

function table(rows, cols, empty = '沒有符合的股票') {
  return rows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th>${cols.map(c => `<th title="${esc(c.tip || '')}">${c.name}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr data-hook="chips-row" data-code="${esc(r.code)}"><td class="nw">${logo(r.code, r.name, 'sm')}<b>${esc(r.code)}</b></td><td>${esc(r.name)}${r.market === 'TPEx' ? '<span class="tag">櫃</span>' : ''}</td>${cols.map(c => { const v = r[c.k]; return `<td class="${c.sign ? cls(v) : ''}">${c.f ? c.f(v, r) : n0(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="muted pad-x">${empty}</p>`;
}
const CLOSE = { k: 'close', name: '收盤', f: v => v }, CHG = { k: 'chg_pct', name: '漲跌', f: v => pct(v), sign: 1 };
const P = (k, name, sign = 0, tip = '') => ({ k, name, sign, tip, f: v => (sign ? pct(v) : v === undefined || v === null ? '—' : `${v.toFixed(2)}%`) });

export async function renderChips(root, ctx) {
  const { rows: all, industries: inds } = chipUniverse(ctx.snapshot);
  const note = marginNote(all, ctx.snapshot.date);
  root.innerHTML = `<div class="wrap"><div class="page-head"><div><h2>籌碼雷達</h2><p>${esc(ctx.snapshot.date)} 盤後。誰在買、誰在退，用官方公開的籌碼資料排出來。${note ? `<br>${note}。` : ''}</p></div></div>
    <div class="toolbar"><div class="seg" role="group" aria-label="籌碼類別">${TABS.map(([k, t]) => `<button data-hook="chips-tab-${k}" data-tab="${k}">${t}</button>`).join('')}</div><span class="spacer"></span>
      <label>產業 <select id="ch-ind" data-hook="chips-industry"><option value="">全部</option>${inds.map(i => `<option value="${esc(i)}" ${i === st.ind ? 'selected' : ''}>${esc(term(i))}</option>`).join('')}</select></label>
      <label title="成交太少的股票，籌碼數字容易失真">成交值 <select id="ch-min" data-hook="chips-min">${[[0, '不限'], [0.1, '1 千萬以上'], [0.5, '5 千萬以上'], [2, '2 億以上'], [10, '10 億以上']].map(([v, t]) => `<option value="${v}" ${v === st.min ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="ch-watch" data-hook="chips-watch" ${st.watch ? 'checked' : ''}> 只看自選</label></div><div id="ch-body" data-hook="chips-body"></div></div>`;
  const body = root.querySelector('#ch-body');
  const only = () => (st.watch ? new Set(ctx.watchCodes()) : null), pool = () => chipPool(all, { ...st, min: st.watch ? 0 : st.min, only: only() }), top = topBy;   // 只看自選時不管成交值，免得自己的股票不見
  const card = (title, sub, html) => `<div class="card flush"><header><h3>${title}</h3><p class="muted small">${sub}</p></header>${html}</div>`;

  const VIEW = {
    quad() {
      const { px: pk, mg: mk, rows, groups } = quadrants(pool(), st.span);
      body.innerHTML = `<div class="quad-grid"><div class="card"><header class="row"><h3>股價漲跌 × 融資增減</h3><div class="seg"><button data-span="5" class="${st.span === 5 ? 'active' : ''}">5 日</button><button data-span="20" class="${st.span === 20 ? 'active' : ''}">20 日</button></div></header><div class="scatter"><canvas data-hook="chips-scatter"></canvas><div class="heat-tip" hidden></div></div><p class="muted small">每個點是一檔股票，越大代表成交值越高。融資是散戶借錢買股票，股價漲、融資減，常被解讀成籌碼變穩定；這是觀察角度，不保證後續漲跌。</p></div>
        <div>${groups.map(q => `<div class="card quad"><h3>${q.name} <small class="muted">${q.count} 檔 · ${q.sub}</small></h3><div class="chips">${q.top.map(r => `<a class="chip-btn" href="#/chart/${esc(r.code)}" title="股價 ${pct(r[pk])}，融資 ${pct(r[mk])}">${esc(r.name)} <small class="${cls(r[pk])}">${pct(r[pk], 1)}</small></a>`).join('') || '<span class="muted">沒有</span>'}</div></div>`).join('')}</div></div>`;
      scatter(body.querySelector('.scatter'), rows, pk, mk);
    },
    holders() {
      const rows = pool(), day = ctx.holdersDate, weekly = rows.some(r => r.big1000_chg !== undefined);
      const H = [CLOSE, CHG, P('big1000', '千張大戶', 0, '持有 1000 張以上的股東合計持股比例'), P('big400', '400 張以上'), P('retail', '10 張以下'), { k: 'holders_n', name: '股東人數' }];
      const W = [{ k: 'big1000_chg', name: '大戶週增減', sign: 1, f: v => (v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`) }];
      body.innerHTML = `<div class="note">集保結算所每週公布一次，這份是 ${esc(day || '—')} 的資料，上市、上櫃都有。${weekly ? '' : '本站剛開始累積，下一週的資料進來後，就會多出「大戶增加最多」的排行。'}大戶包含董監、集團母公司和外資保管帳戶，比例高不等於主力在買。</div>
        ${weekly ? `<div class="two-col">${card('大戶增加最多', '跟上一週比，單位是百分點', table(top(rows, 'big1000_chg'), [...W, ...H]))}${card('大戶減少最多', '跟上一週比', table(top(rows, 'big1000_chg', 1), [...W, ...H]))}</div>` : ''}
        <div class="two-col">${card('千張大戶持股最高', '持股越集中，市面上流通的越少', table(top(rows, 'big1000'), H))}${card('小股東持股最高', '10 張以下股東合計持股比例', table(top(rows, 'retail'), H))}</div>`;
    },
    short() {
      const rows = pool();
      const S = [CLOSE, CHG, P('chg5', '5 日漲跌', 1), P('short_ratio', '券資比'), { k: 'short', name: '融券 (張)' }, { k: 'short_chg', name: '增減', sign: 1, f: sg }, P('margin_cap', '融資佔股本')];
      const B = [CLOSE, CHG, { k: 'sbl', name: '借券賣出 (張)' }, { k: 'sbl_chg', name: '當天增減', sign: 1, f: sg }];
      body.innerHTML = `<div class="two-col">${card('券資比最高', '融券 ÷ 融資。比例高又遇到股價上漲，放空的人可能被迫買回', table(top(rows, 'short_ratio'), S))}${card('融券增加最多', '當天新增放空的張數', table(top(rows, 'short_chg'), S))}</div>
        <div class="two-col">${card('借券賣出增加（上櫃）', '法人借股票來放空', table(top(rows, 'sbl_chg').filter(r => r.sbl_chg > 0), B, '還沒有資料'))}${card('借券賣出減少（上櫃）', '空單回補', table(top(rows, 'sbl_chg', 1).filter(r => r.sbl_chg < 0), B, '還沒有資料'))}</div>`;
    },
    insti() {
      const rows = pool().filter(r => r.market === 'TPEx');
      const I = [CLOSE, CHG, { k: 'insti_total', name: '今日合計', sign: 1, f: sg }, P('insti_pct', '佔成交量', 1), { k: 'insti_streak', name: '連買賣天數', sign: 1, f: sg }, { k: 'insti_20d', name: '20 日合計', sign: 1, f: sg }];
      body.innerHTML = `<div class="note">上市股票的三大法人個股明細不在政府開放資料裡，所以這頁只有上櫃股票。</div><div class="two-col">${card('買超佔成交量最高', '比看張數更能看出買盤力道', table(top(rows, 'insti_pct'), I))}${card('賣超佔成交量最高', '', table(top(rows, 'insti_pct', 1), I))}</div><div class="two-col">${card('連續買超最多天', '', table(top(rows, 'insti_streak'), I))}${card('20 日累計買超最多', '單位是張', table(top(rows, 'insti_20d'), I))}</div>`;
    },
    async money() {
      let m; try { m = await ctx.market(); } catch { m = null; }
      if (!m || !Object.keys(m.industries).length) { body.innerHTML = '<div class="card"><p class="muted">還沒有產業資料，等下一次每日更新後就會出現。</p></div>'; return; }
      if (st.tab !== 'money') return;
      const rows = moneyFlow(m);
      const max = Math.max(...rows.map(r => Math.abs(r.chg)), .1);
      body.innerHTML = card('資金往哪個產業移動', '最近 5 天佔全市場成交值的比重，跟再之前 20 天比。漲跌是產業內每檔股票的平均，不看市值大小。點產業可以看成分股。', `<div class="table-wrap tall"><table class="grid money"><thead><tr><th>產業</th><th>檔數</th><th>比重變化</th><th>5 日比重</th><th>今日</th><th>5 日</th><th>20 日</th><th>近 60 天</th></tr></thead><tbody>${rows.map(r => `<tr data-ind="${esc(r.name)}"><td><b>${esc(term(r.name))}</b></td><td>${r.n}</td><td><div class="diverge"><i class="${r.chg >= 0 ? 'pos' : 'neg'}" style="width:${Math.abs(r.chg) / max * 50}%"></i><span>${r.chg > 0 ? '+' : ''}${r.chg.toFixed(2)}</span></div></td><td>${r.now.toFixed(1)}%</td>${['d1', 'd5', 'd20'].map(k => `<td class="${cls(r[k])}">${pct(r[k])}</td>`).join('')}<td>${spark(r.line)}</td></tr>`).join('')}</tbody></table></div>`);
    },
    async brokers() {
      body.innerHTML = '<p class="muted">讀取中…</p>';
      let list; try { list = await ctx.brokers(); } catch { list = []; }
      if (st.tab !== 'brokers') return;
      body.innerHTML = `<div class="note">櫃買中心每天公布上櫃成交量前 30 名的股票，和每檔進出最多的 10 家券商。上市股票和其他上櫃股票的分點資料要付費，這裡沒有。</div><div class="broker-grid">${brokerFlows(list, st.ind, ctx.byCode).filter(s => !st.watch || only().has(s.code)).map(s => `<div class="card"><h3><a href="#/chart/${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</a> <small class="muted">${esc(s.date.slice(5).replace('-', '/'))}</small></h3><ul class="brokers">${s.rows.map(r => `<li title="買 ${n0(r.buy)} 張、賣 ${n0(r.sell)} 張"><span>${esc(term(r.name))}</span><div class="diverge"><i class="${r.net >= 0 ? 'pos' : 'neg'}" style="width:${Math.abs(r.net) / s.max * 50}%"></i></div><b class="${cls(r.net)}">${sg(r.net)}</b></li>`).join('')}</ul></div>`).join('') || '<div class="card"><p class="muted">還沒有資料。</p></div>'}</div>`;
    },
  };
  const draw = () => { root.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === st.tab)); return VIEW[st.tab](); };
  root.onclick = e => {
    const t = e.target.closest('[data-tab]'), sp = e.target.closest('[data-span]'), tr = e.target.closest('tr[data-code]'), ind = e.target.closest('tr[data-ind]');
    if (t) { st.tab = t.dataset.tab; draw(); } else if (sp) { st.span = +sp.dataset.span; draw(); } else if (tr) location.hash = `#/chart/${tr.dataset.code}`;
    else if (ind) { st.ind = ind.dataset.ind; st.tab = 'quad'; root.querySelector('#ch-ind').value = st.ind; draw(); }
  };
  root.querySelector('#ch-ind').onchange = e => { st.ind = e.target.value; draw(); };
  root.querySelector('#ch-watch').onchange = e => { st.watch = e.target.checked; draw(); };
  root.querySelector('#ch-min').onchange = e => { st.min = +e.target.value; draw(); };
  return draw();
}

function spark(v) {
  const lo = Math.min(...v), hi = Math.max(...v), y = q => (hi > lo ? 20 - (q - lo) / (hi - lo) * 18 : 11);
  return `<svg class="spark" viewBox="0 0 90 22" width="90" height="22" aria-hidden="true"><polyline points="${v.map((q, i) => `${(i / (v.length - 1 || 1) * 88 + 1).toFixed(1)},${y(q).toFixed(1)}`).join(' ')}" fill="none" stroke="${PAL[0]}" stroke-width="1.5"/></svg>`;
}

function scatter(box, rows, xk, yk) {
  const cv = box.querySelector('canvas'), tip = box.querySelector('.heat-tip'), g = cv.getContext('2d');
  const mx = axisMax(rows, xk, .98), my = axisMax(rows, yk, .97), pts = [], font = token('--chart-font-cjk');
  const draw = () => {
    if (!box.isConnected) return;
    const W = box.clientWidth, H = box.clientHeight, d = devicePixelRatio || 1, L = 46, B = 30;
    cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const X = v => L + (Math.max(-mx, Math.min(mx, v)) + mx) / (2 * mx) * (W - L - 10), Y = v => 10 + (my - Math.max(-my, Math.min(my, v))) / (2 * my) * (H - B - 10);
    g.font = `11px ${font}`; g.fillStyle = token('--chart-text'); g.strokeStyle = token('--chart-axis');
    g.beginPath(); g.moveTo(X(0), 10); g.lineTo(X(0), H - B); g.moveTo(L, Y(0)); g.lineTo(W - 10, Y(0)); g.stroke();
    for (const t of [-1, -.5, 0, .5, 1]) { g.textAlign = t === 1 ? 'right' : 'center'; g.fillText(`${(t * mx).toFixed(0)}%`, X(t * mx), H - B + 14); } g.textAlign = 'center';
    g.fillText('股價漲跌 →', L + (W - L) / 2, H - 4);
    g.textAlign = 'right'; g.textBaseline = 'middle'; for (const t of [-1, -.5, 0, .5, 1]) g.fillText(`${(t * my).toFixed(0)}%`, L - 6, Y(t * my)); g.textBaseline = 'alphabetic';
    g.fillStyle = paint('var(--text-2)/.75'); g.font = `600 13px ${font}`;
    g.textAlign = 'right'; g.fillText('價漲資增', W - 16, 28); g.fillText('價漲資減', W - 16, H - B - 10); g.textAlign = 'left'; g.fillText('價跌資增', L + 6, 28); g.fillText('價跌資減', L + 6, H - B - 10);
    pts.length = 0;
    for (const r of [...rows].sort((a, b) => b.value - a.value)) {
      const x = X(r[xk]), y = Y(r[yk]), rad = Math.max(2.5, Math.min(13, Math.sqrt(r.value) * .9));
      g.fillStyle = paint(r[xk] >= 0 ? alpha(UP, .5) : alpha(DOWN, .5)); g.strokeStyle = token('--surface'); g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); g.stroke(); pts.push({ x, y, rad, r });
    }
  };
  const near = e => { const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = null, bd = 14; for (const p of pts) { const k = Math.hypot(p.x - x, p.y - y) - p.rad; if (k < bd || (best && k <= 0 && p.rad < best.rad)) { bd = Math.max(k, 0); best = p; } } return best; };
  cv.onmousemove = e => {
    const p = near(e); tip.hidden = !p; cv.style.cursor = p ? 'pointer' : ''; if (!p) return;
    tip.innerHTML = `<b>${esc(p.r.name)} ${esc(p.r.code)}</b><span>${esc(term(p.r.industry) || '')}</span><dl><dt>股價</dt><dd class="${cls(p.r[xk])}">${pct(p.r[xk])}</dd><dt>融資</dt><dd>${pct(p.r[yk])}</dd><dt>成交值</dt><dd>${p.r.value.toFixed(1)} 億</dd></dl>`;
    tip.style.left = `${Math.min(p.x + 14, box.clientWidth - tip.offsetWidth - 6)}px`; tip.style.top = `${Math.max(4, Math.min(p.y - 20, box.clientHeight - tip.offsetHeight - 6))}px`;
  };
  cv.onmouseleave = () => { tip.hidden = true; };
  cv.onclick = e => { const p = near(e); if (p) location.hash = `#/chart/${p.r.code}`; };
  new ResizeObserver(draw).observe(box);
}
