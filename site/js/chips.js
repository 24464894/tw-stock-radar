// 籌碼雷達：把集保大戶、融資融券、法人、借券、券商進出放在一起看。TradingView 沒有這些台股資料。
import { esc, freshRows } from './screener.js';
import { PAL, cls } from './studies.js';

const common = r => /^\d{4}$/.test(r.code) && !r.code.startsWith('00');
const pct = (v, nd = 2) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(nd)}%`);
const n0 = v => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString());
const sg = v => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${n0(v)}`);
const TABS = [['quad', '價資四象限'], ['holders', '大戶持股'], ['short', '券資比與借券'], ['insti', '法人（上櫃）'], ['money', '產業資金'], ['brokers', '券商進出']];
const st = { tab: 'quad', span: 5, ind: '', min: 0.5 };

export const QUADS = [
  { key: 'upless', name: '價漲資減', sub: '股價漲，融資在退', test: (p, m) => p > 0 && m < 0 },
  { key: 'upmore', name: '價漲資增', sub: '股價漲，融資也追進', test: (p, m) => p > 0 && m > 0 },
  { key: 'dnmore', name: '價跌資增', sub: '股價跌，融資還在接', test: (p, m) => p < 0 && m > 0 },
  { key: 'dnless', name: '價跌資減', sub: '股價跌，融資在砍', test: (p, m) => p < 0 && m < 0 },
];

/** 融資融券晚上才公布：還在用前一天的數字時，回傳要標在畫面上的說明；都是最新的就回傳空字串 */
export function marginNote(rows, date) {
  const day = mk => rows.filter(r => r.market === mk && r.margin !== null && r.margin !== undefined).reduce((m, r) => { const d = r.margin_date || date; return d > m ? d : m; }, '');
  const a = day('TWSE'), b = day('TPEx'), md = d => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '沒有資料');
  if ((!a || a === date) && (!b || b === date)) return '';
  return a === b || !a || !b ? `融資融券用 ${md(a || b)} 的，當天的晚上才公布` : `融資融券：上市 ${md(a)}、上櫃 ${md(b)}，當天的晚上才公布`;
}

/** 個股籌碼健檢：每一項都列出實際數字和判斷標準。good: 1 偏多、−1 偏空、0 中性、null 沒資料 */
export function chipCheck(s) {
  const has = k => s[k] !== undefined && s[k] !== null, out = [];
  const add = (name, ok, good, text, rule) => out.push({ name, good: ok ? good() : null, text: ok ? text() : '沒有資料', rule });
  add('大戶', has('big1000_chg'), () => Math.sign(Math.abs(s.big1000_chg) >= 0.1 ? s.big1000_chg : 0), () => `千張大戶 ${s.big1000.toFixed(2)}%，比上週 ${s.big1000_chg > 0 ? '+' : ''}${s.big1000_chg.toFixed(2)}`, '千張大戶持股比上週多 0.1 個百分點以上');
  if (out[0].good === null && has('big1000')) Object.assign(out[0], { text: `千張大戶 ${s.big1000.toFixed(2)}%，下週起可比較增減` });
  add('散戶', has('retail_chg'), () => -Math.sign(Math.abs(s.retail_chg) >= 0.1 ? s.retail_chg : 0), () => `10 張以下 ${s.retail.toFixed(2)}%，比上週 ${s.retail_chg > 0 ? '+' : ''}${s.retail_chg.toFixed(2)}`, '10 張以下持股比上週少 0.1 個百分點以上');
  if (out[1].good === null && has('retail')) Object.assign(out[1], { text: `10 張以下 ${s.retail.toFixed(2)}%，下週起可比較增減` });
  add('融資', has('margin_pct_5d'), () => (s.margin_pct_5d <= -3 ? 1 : s.margin_pct_5d >= 5 ? -1 : 0), () => `${s.margin_date ? `到 ${+s.margin_date.slice(5, 7)}/${+s.margin_date.slice(8, 10)}，` : ''}5 日 ${pct(s.margin_pct_5d)}${has('margin_cap') ? `，佔股本 ${s.margin_cap.toFixed(2)}%` : ''}`, '5 日減少 3% 以上算偏多，增加 5% 以上算偏空');
  add('券資比', has('short_ratio'), () => 0, () => `${s.short_ratio.toFixed(2)}%${s.short_ratio >= 30 ? '，偏高' : ''}`, '只提示高低，不計分');
  add('法人', has('insti_5d') && s.volume > 0, () => { const q = s.insti_5d / (s.vol_ma20 || s.volume) / 5 * 100; return q >= 5 ? 1 : q <= -5 ? -1 : 0; }, () => `5 日合計 ${sg(s.insti_5d)} 張${s.insti_streak ? `，連${s.insti_streak > 0 ? '買' : '賣'} ${Math.abs(s.insti_streak)} 天` : ''}`, '5 日買賣超佔均量 5% 以上');
  if (s.market === 'TPEx') add('借券賣出', has('sbl_chg') && s.volume > 0, () => { const q = s.sbl_chg / s.volume * 100; return q >= 3 ? -1 : q <= -3 ? 1 : 0; }, () => `${n0(s.sbl)} 張，當天 ${sg(s.sbl_chg)}`, '當天增減佔成交量 3% 以上');
  return out;
}
export const chipCheckHtml = s => {
  const list = chipCheck(s), up = list.filter(x => x.good > 0).length, dn = list.filter(x => x.good < 0).length;
  return `<div class="sec-title">籌碼健檢 <em>偏多 ${up}・偏空 ${dn}</em></div><ul class="check-list">${list.map(x => `<li title="標準：${esc(x.rule)}"><i class="${x.good > 0 ? 'up' : x.good < 0 ? 'down' : ''}">${x.good > 0 ? '▲' : x.good < 0 ? '▼' : '–'}</i><b>${x.name}</b><span>${esc(x.text)}</span></li>`).join('')}</ul><div class="side-note">只是把數字照固定標準分類，不是買賣建議。</div>`;
};

function table(rows, cols, empty = '沒有符合的股票') {
  return rows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th>${cols.map(c => `<th title="${esc(c.tip || '')}">${c.name}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr data-hook="chips-row" data-code="${esc(r.code)}"><td><b>${esc(r.code)}</b></td><td>${esc(r.name)}${r.market === 'TPEx' ? '<span class="tag">櫃</span>' : ''}</td>${cols.map(c => { const v = r[c.k]; return `<td class="${c.sign ? cls(v) : ''}">${c.f ? c.f(v, r) : n0(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="muted pad-x">${empty}</p>`;
}
const CLOSE = { k: 'close', name: '收盤', f: v => v }, CHG = { k: 'chg_pct', name: '漲跌', f: v => pct(v), sign: 1 };
const P = (k, name, sign = 0, tip = '') => ({ k, name, sign, tip, f: v => (sign ? pct(v) : v === undefined || v === null ? '—' : `${v.toFixed(2)}%`) });

export async function renderChips(root, ctx) {
  const all = freshRows(ctx.snapshot.stocks).filter(common), inds = [...new Set(all.map(r => r.industry).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const note = marginNote(all, ctx.snapshot.date);
  root.innerHTML = `<div class="wrap"><div class="page-head"><div><h2>籌碼雷達</h2><p>${esc(ctx.snapshot.date)} 盤後。誰在買、誰在退，用官方公開的籌碼資料排出來。${note ? `<br>${note}。` : ''}</p></div></div>
    <div class="toolbar"><div class="seg" role="group" aria-label="籌碼類別">${TABS.map(([k, t]) => `<button data-hook="chips-tab-${k}" data-tab="${k}">${t}</button>`).join('')}</div><span class="spacer"></span>
      <label>產業 <select id="ch-ind" data-hook="chips-industry"><option value="">全部</option>${inds.map(i => `<option ${i === st.ind ? 'selected' : ''}>${esc(i)}</option>`).join('')}</select></label>
      <label title="成交太少的股票，籌碼數字容易失真">成交值 <select id="ch-min" data-hook="chips-min">${[[0, '不限'], [0.1, '1 千萬以上'], [0.5, '5 千萬以上'], [2, '2 億以上'], [10, '10 億以上']].map(([v, t]) => `<option value="${v}" ${v === st.min ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div><div id="ch-body" data-hook="chips-body"></div></div>`;
  const body = root.querySelector('#ch-body');
  const pool = () => all.filter(r => (!st.ind || r.industry === st.ind) && (r.value || 0) >= st.min);
  const top = (rows, k, dir = -1, n = 30) => rows.filter(r => r[k] !== undefined && r[k] !== null).sort((a, b) => (a[k] - b[k]) * dir).slice(0, n);
  const card = (title, sub, html) => `<div class="card flush"><header><h3>${title}</h3><p class="muted small">${sub}</p></header>${html}</div>`;

  const VIEW = {
    quad() {
      const pk = st.span === 5 ? 'chg5' : 'chg20', mk = st.span === 5 ? 'margin_pct_5d' : 'margin_pct_20d', rows = pool().filter(r => r[pk] !== undefined && r[mk] !== undefined);
      body.innerHTML = `<div class="quad-grid"><div class="card"><header class="row"><h3>股價漲跌 × 融資增減</h3><div class="seg"><button data-span="5" class="${st.span === 5 ? 'active' : ''}">5 日</button><button data-span="20" class="${st.span === 20 ? 'active' : ''}">20 日</button></div></header><div class="scatter"><canvas data-hook="chips-scatter"></canvas><div class="heat-tip" hidden></div></div><p class="muted small">每個點是一檔股票，越大代表成交值越高。融資是散戶借錢買股票，股價漲、融資減，常被解讀成籌碼變穩定；這是觀察角度，不保證後續漲跌。</p></div>
        <div>${QUADS.map(q => { const l = rows.filter(r => q.test(r[pk], r[mk])); return `<div class="card quad"><h3>${q.name} <small class="muted">${l.length} 檔 · ${q.sub}</small></h3><div class="chips">${l.sort((a, b) => Math.abs(b[pk]) + Math.abs(b[mk]) - Math.abs(a[pk]) - Math.abs(a[mk])).slice(0, 8).map(r => `<a class="chip-btn" href="#/chart/${esc(r.code)}" title="股價 ${pct(r[pk])}，融資 ${pct(r[mk])}">${esc(r.name)} <small class="${cls(r[pk])}">${pct(r[pk], 1)}</small></a>`).join('') || '<span class="muted">沒有</span>'}</div></div>`; }).join('')}</div></div>`;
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
      const N = m.days.length, tot = i => Object.values(m.industries).reduce((s, x) => s + x.line[i][1], 0);
      const share = (x, a, b) => { let s = 0, t = 0; for (let i = Math.max(0, a); i <= b; i++) { s += x.line[i][1]; t += tot(i); } return t ? s / t * 100 : 0; };
      const rows = Object.entries(m.industries).map(([name, x]) => { const c = k => (N > k ? (x.line[N - 1][0] / x.line[N - 1 - k][0] - 1) * 100 : null), now = share(x, N - 5, N - 1), was = share(x, N - 25, N - 6); return { name, n: x.n, d1: c(1), d5: c(5), d20: c(20), now, chg: now - was, line: x.line.slice(-60).map(q => q[0]) }; }).sort((a, b) => b.chg - a.chg);
      const max = Math.max(...rows.map(r => Math.abs(r.chg)), .1);
      body.innerHTML = card('資金往哪個產業移動', '最近 5 天佔全市場成交值的比重，跟再之前 20 天比。漲跌是產業內每檔股票的平均，不看市值大小。點產業可以看成分股。', `<div class="table-wrap tall"><table class="grid money"><thead><tr><th>產業</th><th>檔數</th><th>比重變化</th><th>5 日比重</th><th>今日</th><th>5 日</th><th>20 日</th><th>近 60 天</th></tr></thead><tbody>${rows.map(r => `<tr data-ind="${esc(r.name)}"><td><b>${esc(r.name)}</b></td><td>${r.n}</td><td><div class="diverge"><i class="${r.chg >= 0 ? 'pos' : 'neg'}" style="width:${Math.abs(r.chg) / max * 50}%"></i><span>${r.chg > 0 ? '+' : ''}${r.chg.toFixed(2)}</span></div></td><td>${r.now.toFixed(1)}%</td>${['d1', 'd5', 'd20'].map(k => `<td class="${cls(r[k])}">${pct(r[k])}</td>`).join('')}<td>${spark(r.line)}</td></tr>`).join('')}</tbody></table></div>`);
    },
    async brokers() {
      body.innerHTML = '<p class="muted">讀取中…</p>';
      let list; try { list = await ctx.brokers(); } catch { list = []; }
      if (st.tab !== 'brokers') return;
      body.innerHTML = `<div class="note">櫃買中心每天公布上櫃成交量前 30 名的股票，和每檔進出最多的 10 家券商。上市股票和其他上櫃股票的分點資料要付費，這裡沒有。</div><div class="broker-grid">${list.filter(s => !st.ind || ctx.byCode.get(s.code)?.industry === st.ind).map(s => { const max = Math.max(...s.rows.map(r => Math.abs(r[1] - r[2])), 1); return `<div class="card"><h3><a href="#/chart/${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</a> <small class="muted">${esc(s.date.slice(5).replace('-', '/'))}</small></h3><ul class="brokers">${[...s.rows].sort((a, b) => (b[1] - b[2]) - (a[1] - a[2])).map(r => { const v = r[1] - r[2]; return `<li title="買 ${n0(r[1])} 張、賣 ${n0(r[2])} 張"><span>${esc(r[0])}</span><div class="diverge"><i class="${v >= 0 ? 'pos' : 'neg'}" style="width:${Math.abs(v) / max * 50}%"></i></div><b class="${cls(v)}">${sg(v)}</b></li>`; }).join('')}</ul></div>`; }).join('') || '<div class="card"><p class="muted">還沒有資料。</p></div>'}</div>`;
    },
  };
  const draw = () => { root.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === st.tab)); return VIEW[st.tab](); };
  root.onclick = e => {
    const t = e.target.closest('[data-tab]'), sp = e.target.closest('[data-span]'), tr = e.target.closest('tr[data-code]'), ind = e.target.closest('tr[data-ind]');
    if (t) { st.tab = t.dataset.tab; draw(); } else if (sp) { st.span = +sp.dataset.span; draw(); } else if (tr) location.hash = `#/chart/${tr.dataset.code}`;
    else if (ind) { st.ind = ind.dataset.ind; st.tab = 'quad'; root.querySelector('#ch-ind').value = st.ind; draw(); }
  };
  root.querySelector('#ch-ind').onchange = e => { st.ind = e.target.value; draw(); };
  root.querySelector('#ch-min').onchange = e => { st.min = +e.target.value; draw(); };
  return draw();
}

function spark(v) {
  const lo = Math.min(...v), hi = Math.max(...v), y = q => (hi > lo ? 20 - (q - lo) / (hi - lo) * 18 : 11);
  return `<svg class="spark" viewBox="0 0 90 22" width="90" height="22" aria-hidden="true"><polyline points="${v.map((q, i) => `${(i / (v.length - 1 || 1) * 88 + 1).toFixed(1)},${y(q).toFixed(1)}`).join(' ')}" fill="none" stroke="${PAL[0]}" stroke-width="1.5"/></svg>`;
}

function scatter(box, rows, xk, yk) {
  const cv = box.querySelector('canvas'), tip = box.querySelector('.heat-tip'), g = cv.getContext('2d');
  const q = (k, p) => { const v = rows.map(r => Math.abs(r[k])).sort((a, b) => a - b); return Math.max(3, v[Math.floor(v.length * p)] || 3); };
  const mx = q(xk, .98) * 1.05, my = q(yk, .97) * 1.05, pts = [];
  const draw = () => {
    if (!box.isConnected) return;
    const W = box.clientWidth, H = box.clientHeight, d = devicePixelRatio || 1, L = 46, B = 30;
    cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const X = v => L + (Math.max(-mx, Math.min(mx, v)) + mx) / (2 * mx) * (W - L - 10), Y = v => 10 + (my - Math.max(-my, Math.min(my, v))) / (2 * my) * (H - B - 10);
    g.font = '11px "Noto Sans TC","PingFang TC",sans-serif'; g.fillStyle = '#7d8aa3'; g.strokeStyle = 'rgba(120,140,180,.35)';
    g.beginPath(); g.moveTo(X(0), 10); g.lineTo(X(0), H - B); g.moveTo(L, Y(0)); g.lineTo(W - 10, Y(0)); g.stroke();
    for (const t of [-1, -.5, 0, .5, 1]) { g.textAlign = t === 1 ? 'right' : 'center'; g.fillText(`${(t * mx).toFixed(0)}%`, X(t * mx), H - B + 14); } g.textAlign = 'center';
    g.fillText('股價漲跌 →', L + (W - L) / 2, H - 4);
    g.textAlign = 'right'; g.textBaseline = 'middle'; for (const t of [-1, -.5, 0, .5, 1]) g.fillText(`${(t * my).toFixed(0)}%`, L - 6, Y(t * my)); g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(182,192,212,.75)'; g.font = '600 13px "Noto Sans TC","PingFang TC",sans-serif';
    g.textAlign = 'right'; g.fillText('價漲資增', W - 16, 28); g.fillText('價漲資減', W - 16, H - B - 10); g.textAlign = 'left'; g.fillText('價跌資增', L + 6, 28); g.fillText('價跌資減', L + 6, H - B - 10);
    pts.length = 0;
    for (const r of [...rows].sort((a, b) => b.value - a.value)) {
      const x = X(r[xk]), y = Y(r[yk]), rad = Math.max(2.5, Math.min(13, Math.sqrt(r.value) * .9));
      g.fillStyle = r[xk] >= 0 ? 'rgba(255,77,94,.5)' : 'rgba(25,195,155,.5)'; g.strokeStyle = '#0e1527'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); g.stroke(); pts.push({ x, y, rad, r });
    }
  };
  const near = e => { const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = null, bd = 14; for (const p of pts) { const k = Math.hypot(p.x - x, p.y - y) - p.rad; if (k < bd || (best && k <= 0 && p.rad < best.rad)) { bd = Math.max(k, 0); best = p; } } return best; };
  cv.onmousemove = e => {
    const p = near(e); tip.hidden = !p; cv.style.cursor = p ? 'pointer' : ''; if (!p) return;
    tip.innerHTML = `<b>${esc(p.r.name)} ${esc(p.r.code)}</b><span>${esc(p.r.industry || '')}</span><dl><dt>股價</dt><dd class="${cls(p.r[xk])}">${pct(p.r[xk])}</dd><dt>融資</dt><dd>${pct(p.r[yk])}</dd><dt>成交值</dt><dd>${p.r.value.toFixed(1)} 億</dd></dl>`;
    tip.style.left = `${Math.min(p.x + 14, box.clientWidth - tip.offsetWidth - 6)}px`; tip.style.top = `${Math.max(4, Math.min(p.y - 20, box.clientHeight - tip.offsetHeight - 6))}px`;
  };
  cv.onmouseleave = () => { tip.hidden = true; };
  cv.onclick = e => { const p = near(e); if (p) location.hash = `#/chart/${p.r.code}`; };
  new ResizeObserver(draw).observe(box);
}
