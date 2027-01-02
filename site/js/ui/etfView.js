// ETF 專區的畫面：分類、排序、並排比較，和財報頁上 ETF 的那張卡片。計算在 etf.js。
import { GROUPS, KIND, MAX, VIEWS, counts, etfRows, firstDir, groupOf, href, pick, state, versus, viewOf } from '../etf.js';
import { fmt, has, lots, pct } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { toast } from './widgets.js';

const PAGE = 50;
const st = { group: 'all', view: 'price', q: '', watch: false, sort: 'value', dir: -1, more: false, codes: [] };
const md = d => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '');
const ym = m => (m ? `${m.slice(0, 4)} 年 ${+m.slice(5, 7)} 月` : '');
const no = '<span class="muted">—</span>';
const num = (v, n = 2, unit = '') => (has(v) ? `${fmt(v, n)}${unit}` : no);
const sign = (v, n = 2) => (has(v) ? `<span class="${cls(v)}">${pct(v, n)}</span>` : no);
const yi = v => (has(v) ? `${v >= 100 ? Math.round(v).toLocaleString() : fmt(v, v >= 10 ? 1 : 2)} 億` : no);
const cur = r => (r.cur ? ` <small class="muted">${esc(r.cur)}</small>` : '');
const zh = s => `<span lang="zh-Hant">${esc(s)}</span>`;
/** 折溢價不是漲跌，不用紅綠 */
const prem = r => (has(r.prem) ? pct(r.prem) : no);

const COL = {
  close: ['收盤', r => `${r.close}${cur(r)}`], chg_pct: ['漲跌', r => sign(r.chg_pct)], chg5: ['5 日', r => sign(r.chg5)], chg20: ['20 日', r => sign(r.chg20)], chg60: ['60 日', r => sign(r.chg60)],
  value: ['成交值', r => yi(r.value)],
  nav: ['淨值', r => `${num(r.nav)}${has(r.nav) ? ` <small class="muted">${md(r.nav_date)}</small>` : ''}`, '一張受益憑證實際值多少。每一檔公布的日子不一定一樣'],
  prem: ['折溢價', prem, '淨值那一天的收盤價比淨值高多少。正的是溢價，買得比較貴；負的是折價'],
  size: ['規模', r => yi(r.size), '基金的淨資產，每月公布'],
  fee: ['一年費用', r => num(r.fee, 2, '%'), '經理費加保管費，照官方公布的那個月換成一年。已經從淨值裡扣掉，不用另外付'],
  often: ['配息規定', r => (!r.often ? no : /^(雙?月配|半?年配|季配|不配息)$/.test(r.often) ? esc(term(r.often)) : zh(r.often))], paid_date: ['最近除息', r => (r.paid_date ? r.paid_date.slice(2).replaceAll('-', '/') : no)], paid: ['每單位配', r => num(r.paid, 3)],
  paid_pct: ['佔股價', r => num(r.paid_pct, 2, '%'), '最近一次的配息 ÷ 現在的收盤價。只算這一次，不是一年的殖利率'],
  next_date: ['下次除息', r => (r.next_date ? `${md(r.next_date)}${has(r.next_cash) ? ` <small class="muted">${fmt(r.next_cash, 3)}</small>` : ''}` : no), '已經公告的才有'],
  holders_n: ['股東人數', r => lots(r.holders_n), '集保結算所每週公布'], holders_chg: ['比上週', r => sign(r.holders_chg)], retail: ['10 張以下', r => num(r.retail, 1, '%'), '持有 10 張以下的人，合計持有的比例'], big1000: ['千張以上', r => num(r.big1000, 1, '%')],
};
const kindName = r => `${r.kind ? KIND[r.kind] : '還沒有官方分類'}${r.active ? '・主動式' : ''}`;

/** 一檔 ETF 的全部資料：[標題, 內容]。並排比較和財報頁的卡片共用 */
const FACTS = [
  ['分類', r => esc(kindName(r))], ['追蹤的指數', r => (r.index ? zh(r.index) : r.active ? '沒有，由經理人挑' : no)],
  ['收盤', r => `${COL.close[1](r)} ${sign(r.chg_pct)}`], ['5 日・20 日・60 日', r => [r.chg5, r.chg20, r.chg60].map(v => sign(v, 1)).join('・<wbr>')],
  ['淨值', COL.nav[1]], ['折溢價', prem], ['規模', r => `${yi(r.size)}${r.size_date ? ` <small class="muted">${md(r.size_date)}</small>` : ''}`],
  ['一年費用', r => num(r.fee, 2, '%')], ['一個月全部費用', r => (has(r.fee_all) ? `${fmt(r.fee_all, 3)}% <small class="muted">${esc(ym(r.fee_month))}</small>` : no)],
  ['配息規定', COL.often[1]], ['最近一次配息', r => (has(r.paid) ? `${fmt(r.paid, 3)} <small class="muted">${md(r.paid_date)} 除息</small>` : no)], ['下次除息', COL.next_date[1]],
  ['成交值', COL.value[1]], ['股東人數', COL.holders_n[1]], ['成立', r => (r.start ? r.start.replaceAll('-', '/') : no)], ['發行公司', r => (r.co ? zh(r.co) : no)],
];
const LICENSE = '淨值、規模、費用、配息規定和指數名稱來自金管會在政府資料開放平臺的資料';

/** 財報頁：ETF 沒有季報，換成這張卡片 */
export async function etfCard(box, { code, snapshot, loadEtf, events }) {
  const [doc, ev] = await Promise.all([loadEtf(), events()]), r = etfRows(snapshot, doc, ev.exdiv).find(x => x.code === code);
  if (!box.isConnected) return;
  box.innerHTML = r ? `<dl class="etf-facts" data-hook="etf-facts" data-code="${esc(code)}">${FACTS.slice(0, 2).concat(FACTS.slice(4)).map(([k, f]) => `<div><dt>${k}</dt><dd>${f(r)}</dd></div>`).join('')}</dl>
    <p class="muted small">${doc ? `${LICENSE}，每晚更新。` : '官方的淨值和費用還沒抓到，等下一次每晚更新。'}<a href="#/about" data-hook="etf-about">怎麼算</a></p><a class="btn sm" data-hook="open-etf" href="${href({ codes: [code] })}">跟其他 ETF 比</a>` : '<p class="muted">沒有這一檔的資料。</p>';
}

function comparePanel(rows) {
  const list = st.codes.map(c => rows.find(r => r.code === c)).filter(Boolean);
  if (!list.length) return '';
  const all = versus(list.map(r => r.code));
  return `<div class="card flush etf-cmp" data-hook="etf-compare" data-n="${list.length}"><header class="row"><h3>${list.length > 1 ? `${list.length} 檔並排看` : '再選一檔就能比'}</h3><div class="seg-row">${all ? `<a class="btn sm" data-hook="etf-versus" href="${esc(all)}">走勢畫在一起</a>` : ''}<button type="button" class="btn sm" data-clear data-hook="etf-clear">全部拿掉</button></div></header>
    <div class="table-wrap tall"><table class="grid"><thead><tr><th></th>${list.map(r => `<th data-hook="etf-compare-head" data-code="${esc(r.code)}">${logo(r.code, r.name, 'sm')}<a href="#/fund/${esc(r.code)}" title="看這一檔的資料">${esc(r.code)}</a><button type="button" class="link-btn" data-pick="${esc(r.code)}" aria-label="拿掉 ${esc(r.code)}">✕</button><br><span>${esc(r.name)}</span></th>`).join('')}</tr></thead>
    <tbody>${FACTS.map(([k, f]) => `<tr><th>${k}</th>${list.map(r => `<td>${f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

export async function renderEtf(root, { ask, snapshot, loadEtf, events, watchCodes }) {
  const token = root.token = {};
  st.group = groupOf(ask.group).id; st.view = viewOf(ask.view).id;
  const [doc, ev] = await Promise.all([loadEtf(), events()]);
  if (root.token !== token) return;
  const rows = etfRows(snapshot, doc, ev.exdiv), known = new Set(rows.map(r => r.code)), n = counts(rows), s = state(rows, doc);
  st.codes = [...new Set(ask.codes)].filter(c => known.has(c)).slice(0, MAX);
  const fresh = s ? `淨值到 ${md(s.nav) || '—'}${s.older ? `（有 ${s.older} 檔比較早）` : ''}${s.size ? `，規模是 ${md(s.size)} 的` : ''}${s.fee ? `，費用是 ${ym(s.fee)}的` : ''}。` : '';
  root.innerHTML = `<div class="wrap"><div class="page-head"><div><h2>ETF 專區</h2><p>${esc(snapshot.date)} 盤後，${rows.length} 檔台灣掛牌的 ETF。${fresh}</p></div></div>
    ${doc ? '' : '<div class="note etf-wait" data-hook="etf-waiting">官方分類、淨值、規模和費用還沒抓到，下一次每晚更新後就會有。現在先照代號分。</div>'}
    <div class="chips etf-groups" role="group" aria-label="分類">${GROUPS.map(g => `<button type="button" class="chip-btn" data-hook="etf-group-${g.id}" data-group="${g.id}" data-n="${n[g.id]}" ${n[g.id] ? '' : 'disabled'}>${g.name}<small>${n[g.id]}</small></button>`).join('')}</div>
    <p class="muted small" data-hook="etf-note" hidden></p>
    <div data-box="cmp"></div>
    <div class="card flush"><div class="toolbar pad"><div class="seg" role="group" aria-label="看什麼">${VIEWS.map(v => `<button type="button" data-hook="etf-view-${v.id}" data-view="${v.id}">${v.name}</button>`).join('')}</div><span class="spacer"></span>
      <input type="search" data-hook="etf-find" placeholder="名稱、代號、指數" aria-label="在 ETF 裡找" value="${esc(st.q)}"><label class="check"><input type="checkbox" data-hook="etf-watch" ${st.watch ? 'checked' : ''}> 只看自選</label></div>
      <div class="table-wrap tall" data-box="list"></div></div>
    <div class="card etf-how"><h3>這些數字怎麼來</h3><ul class="muted">
      <li>${LICENSE}，只用開放授權的。</li>
      <li>折溢價用淨值那一天的收盤價算。投資海外的，國外收盤比台灣晚，折溢價會包含時間差。期貨 ETF 的官方淨值大約慢兩個星期。</li>
      <li>一年費用是經理費加保管費。買賣成分股的手續費和稅不在裡面，看「一個月全部費用」。期貨 ETF 沒有官方的費用和規模檔案。</li>
      <li>漲跌是股價的漲跌，配息沒有算進去。</li>
      <li>成分股、即時的預估淨值：官方只放在網頁上，使用條款不讓我們公開，所以這裡沒有。</li>
      <li>只是整理資料，不是推薦買賣。<a href="#/about" data-hook="etf-about">資料從哪裡來</a></li></ul></div></div>`;
  const box = k => root.querySelector(`[data-box="${k}"]`), note = root.querySelector('[data-hook="etf-note"]');

  function draw() {
    const g = groupOf(st.group), v = viewOf(st.view);
    if (!v.cols.includes(st.sort) && !['code', 'name'].includes(st.sort)) { st.sort = 'value'; st.dir = -1; }
    const list = pick(rows, { ...st, only: st.watch ? new Set(watchCodes()) : null }), shown = st.more ? list : list.slice(0, PAGE);
    root.querySelectorAll('[data-group]').forEach(b => { b.classList.toggle('active', b.dataset.group === g.id); b.setAttribute('aria-pressed', b.dataset.group === g.id); });
    root.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v.id));
    note.hidden = !g.note; note.textContent = g.note || '';
    const head = (k, t, tip) => `<th data-hook="etf-sort-${k}" data-sort="${k}" title="${esc(tip || '')}" aria-sort="${st.sort === k ? (st.dir > 0 ? 'ascending' : 'descending') : 'none'}">${t}${st.sort === k ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    box('list').innerHTML = list.length ? `<table class="grid etf-list" data-hook="etf-table" data-n="${list.length}"><thead><tr><th aria-label="選來比較"></th>${head('code', 'ETF')}${v.cols.map(k => head(k, COL[k][0], COL[k][2])).join('')}</tr></thead><tbody>${shown.map(r => `<tr data-hook="etf-row" data-code="${esc(r.code)}"><td><input type="checkbox" data-pick="${esc(r.code)}" data-hook="etf-pick" aria-label="選 ${esc(r.name)} 來比較" ${st.codes.includes(r.code) ? 'checked' : ''}></td>
      <td><div class="etf-name">${logo(r.code, r.name, 'sm')}<div><b>${esc(r.code)}</b> <span>${esc(r.name)}</span></div></div></td>${v.cols.map(k => `<td data-k="${k}">${COL[k][1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table>${list.length > shown.length ? `<p class="etf-more"><button type="button" class="btn" data-more data-hook="etf-more">全部 ${list.length} 檔都列出來</button></p>` : ''}`
      : `<p class="muted pad-x" data-hook="etf-none">${st.watch ? '自選裡沒有符合的 ETF。' : '沒有符合的 ETF。'}</p>`;
  }
  const drawCompare = () => { box('cmp').innerHTML = comparePanel(rows); };
  const keep = () => history.replaceState(null, '', href(st));       // 網址可以存起來或傳給別人
  const toggle = code => {
    if (st.codes.includes(code)) st.codes = st.codes.filter(c => c !== code);
    else if (st.codes.length >= MAX) toast(`一次最多比 ${MAX} 檔，先拿掉一檔`, true);
    else st.codes.push(code);
    root.querySelectorAll('input[data-pick]').forEach(i => { i.checked = st.codes.includes(i.dataset.pick); });
    drawCompare(); keep();
  };
  root.onclick = e => {
    const at = k => e.target.closest(`[data-${k}]`), p = at('pick');
    if (p) { toggle(p.dataset.pick); return; }
    if (e.target.closest('a')) return;
    if (at('clear')) { st.codes = []; root.querySelectorAll('input[data-pick]').forEach(i => { i.checked = false; }); drawCompare(); keep(); return; }
    if (at('more')) { st.more = true; draw(); return; }
    const g = at('group'), v = at('view'), s1 = at('sort'), tr = e.target.closest('tr[data-code]');
    if (g) { st.group = g.dataset.group; st.more = false; draw(); keep(); }
    else if (v) { st.view = v.dataset.view; draw(); keep(); }
    else if (s1) { const k = s1.dataset.sort; st.dir = st.sort === k ? -st.dir : firstDir(k); st.sort = k; draw(); }
    else if (tr && e.target.type !== 'checkbox') { if (e.target.closest('td').cellIndex > 0) location.hash = `#/chart/${tr.dataset.code}`; }
  };
  root.querySelector('[data-hook="etf-find"]').oninput = e => { st.q = e.target.value; st.more = false; draw(); };
  root.querySelector('[data-hook="etf-watch"]').onchange = e => { st.watch = e.target.checked; draw(); };
  draw(); drawCompare();
}
