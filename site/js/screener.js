import { FIELDS, FIELD, PRESETS, COLUMN_SETS } from './fields.js';
import * as store from './store.js';
import { downloadCSV } from './ui.js';

const OPS = ['>', '>=', '<', '<=', '='];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const STORE_KEY = 'tw-stock-radar.conditions';
const COLS_KEY = 'tw-stock-radar.screener-columns';

// 「產業」不是數字欄位，用特別的條件存：{ field: '_industry', value: '半導體業' }
export const INDUSTRY = '_industry';

/** 把一個條件寫成人看得懂的字 */
export function condText(c) {
  if (c.field === INDUSTRY) return `產業是${c.value}`;
  const f = FIELD[c.field]; if (!f) return '';
  return f.type === 'bool' ? f.label : `${f.label} ${c.op || '>'} ${c.rhsField ? FIELD[c.rhsField]?.label : c.value}`;
}

// 判斷一檔股票是否符合一個條件。資料缺漏 (null) 一律算不符合。
export function matches(row, c) {
  if (c.field === INDUSTRY) return row.industry === c.value;
  const f = FIELD[c.field];
  if (!f) return false;
  const lhs = row[c.field];
  if (f.type === 'bool') return lhs === true;
  if (lhs === null || lhs === undefined) return false;
  const rhs = c.rhsField ? row[c.rhsField] : Number(c.value);
  if (rhs === null || rhs === undefined || Number.isNaN(rhs)) return false;
  switch (c.op) {
    case '>': return lhs > rhs;
    case '>=': return lhs >= rhs;
    case '<': return lhs < rhs;
    case '<=': return lhs <= rhs;
    case '=': return lhs === rhs;
    default: return false;
  }
}

// 從瀏覽器或雲端讀回來的條件可能是舊版或被改過的，只留下看得懂的
export function cleanConds(conds) {
  if (!Array.isArray(conds)) return [];
  const out = [];
  for (const c of conds) {
    if (c?.field === INDUSTRY && typeof c.value === 'string') { out.push({ field: INDUSTRY, value: c.value.slice(0, 20) }); continue; }
    if (!c || typeof c !== 'object' || !FIELD[c.field]) continue;
    if (FIELD[c.field].type === 'bool') { out.push({ field: c.field }); continue; }
    const op = OPS.includes(c.op) ? c.op : '>';
    if (c.rhsField && FIELD[c.rhsField]?.type === 'num') out.push({ field: c.field, op, rhsField: c.rhsField });
    else if (Number.isFinite(Number(c.value))) out.push({ field: c.field, op, value: Number(c.value) });
  }
  return out.slice(0, 30);
}

// 只留下「該市場最新交易日」的股票。停牌或當天沒成交的股票停在舊的日期，不該混進當天的排行和選股。
export function freshRows(rows) {
  const latest = {};
  for (const r of rows) if (!latest[r.market] || r.date > latest[r.market]) latest[r.market] = r.date;
  return rows.filter(r => r.date === latest[r.market]);
}

export function screen(rows, conds, market = 'all') {
  return rows.filter(r => (market === 'all' || r.market === market) && conds.every(c => matches(r, c)));
}

function fmt(v, key) {
  if (v === null || v === undefined) return '<span class="muted">—</span>';
  if (typeof v === 'boolean') return v ? '✓' : '';
  if (typeof v === 'string') return esc(v);
  if (['rev_yoy', 'rev_mom', 'rev_cum_yoy', 'chg5', 'chg20', 'chg60', 'margin_pct_5d', 'margin_pct_20d', 'big1000_chg', 'big400_chg', 'retail_chg', 'insti_pct'].includes(key)) {
    return `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${v.toFixed(2)}${key.endsWith('_chg') ? '' : '%'}</span>`;
  }
  if (['yield', 'big1000', 'big400', 'retail', 'margin_cap', 'short_ratio', 'atr_pct', 'from_high60', 'gm', 'om', 'nm', 'roe'].includes(key)) return `${v.toFixed(2)}%`;
  if (key === 'mcap') return Math.round(v).toLocaleString();
  if (key === 'chg_pct') {
    const cls = v > 0 ? 'up' : v < 0 ? 'down' : '';
    return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(2)}%</span>`;
  }
  if (['volume', 'insti_total', 'trust', 'foreign', 'dealer', 'margin_chg', 'margin_chg_5d', 'insti_5d', 'insti_20d', 'foreign_5d', 'trust_5d', 'short_chg', 'sbl_chg'].includes(key)) {
    const cls = key === 'volume' ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '';
    return `<span class="${cls}">${Math.round(v).toLocaleString()}</span>`;
  }
  return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);
}

function fieldOptions(selected, filter = () => true) {
  let html = '', group = '';
  for (const f of FIELDS.filter(filter)) {
    if (f.group !== group) { if (group) html += '</optgroup>'; html += `<optgroup label="${f.group}">`; group = f.group; }
    html += `<option value="${f.key}" ${f.key === selected ? 'selected' : ''}>${f.label}</option>`;
  }
  return html + '</optgroup>';
}

export function renderScreener(root, snapshot, meta, { watchCodes = () => [] } = {}) {
  const rows = freshRows(snapshot.stocks);
  // 大多數股票累積了幾個交易日 (取中位數)
  const dayCounts = rows.map(r => r.days).sort((a, b) => a - b);
  const days = dayCounts.length ? dayCounts[Math.floor(dayCounts.length / 2)] : 0;
  const usable = PRESETS.filter(p => p.needs <= days);
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { /* 壞掉就用範例 */ }
  let conds = draft ? cleanConds(draft) : structuredClone((usable[0] || PRESETS[0]).conds);
  let sortKey = 'chg_pct', sortDir = -1, results = [];
  let colSet = COLUMN_SETS.some(c => c.key === localStorage.getItem(COLS_KEY)) ? localStorage.getItem(COLS_KEY) : 'base';
  const industries = [...new Set(rows.map(r => r.industry).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const twseInstiMissing = meta?.coverage && meta.coverage.twse_insti === false;

  root.innerHTML = `
    <div class="wrap">
      <div class="page-head">
        <div><h2>條件選股</h2><p>用 ${esc(snapshot.date || '—')} 收盤後的資料篩選，條件之間是「而且」。點任何一列就能看線圖。</p></div>
      </div>
      <div class="card">
        <div class="label">快速範例</div>
        <div class="chips">${PRESETS.map((p, i) => p.needs <= days
          ? `<button data-hook="screen-preset" data-preset="${i}" class="chip-btn">${p.name}</button>`
          : `<button data-hook="screen-preset" data-preset="${i}" class="chip-btn later" title="要累積 ${p.needs} 個交易日才有意義，目前 ${days} 天">${p.name}<small>需 ${p.needs} 天</small></button>`).join('')}</div>
        <div class="label">我的條件</div>
        <div id="conds"></div>
        <div class="toolbar">
          <button id="add" data-hook="cond-add" class="btn">＋ 加條件</button>
          <select id="market" data-hook="screen-market" aria-label="市場"><option value="all">上市＋上櫃</option><option value="TWSE">只看上市</option><option value="TPEx">只看上櫃</option></select>
          <select id="industry" data-hook="screen-industry" aria-label="產業"><option value="">全部產業</option>${industries.map(x => `<option>${esc(x)}</option>`).join('')}</select>
          <label class="check"><input type="checkbox" id="only-watch" data-hook="screen-only-watch"> 只看自選</label>
          <button id="run" data-hook="screen-run" class="btn primary">開始選股</button>
          <span id="count" data-hook="screen-count" class="count"></span>
        </div>
        <div class="label" style="margin-top:18px">已存的條件</div>
        <div class="toolbar saved-bar">
          <input id="screen-name" data-hook="screen-name" maxlength="40" placeholder="幫目前的條件取個名字" style="width:200px">
          <button id="save-screen" data-hook="screen-save" class="btn">儲存條件</button>
          <span id="save-msg" class="muted small"></span>
        </div>
        <div id="saved" class="chips"></div>
        ${days < 60 ? `<div class="note">目前資料只累積了 ${days} 個交易日（官方開放資料每天只給當天）。漲跌幅、成交量、當日籌碼現在就能篩；均線、KD、MACD、RSI 這類條件要等資料累積夠才會有結果。</div>` : ''}
        ${twseInstiMissing ? '<div class="note">上市股票目前沒有三大法人個股資料（找不到合法免費的開放資料來源），用三大法人條件時只會篩到上櫃股票。</div>' : ''}
      </div>
      <div class="card" style="padding:0">
        <div class="toolbar pad"><div class="seg" id="colsets" role="group" aria-label="表格欄位">${COLUMN_SETS.map(c => `<button data-hook="screen-cols-${c.key}" data-cols="${c.key}">${c.name}</button>`).join('')}</div><span class="spacer"></span><button id="export" data-hook="screen-csv" class="btn sm">下載 CSV</button></div>
        <div class="table-wrap"><table id="results" data-hook="screen-results" class="grid"></table></div>
      </div>
    </div>`;

  const condsEl = root.querySelector('#conds');

  function drawConds() {
    root.querySelector('#industry').value = conds.find(c => c.field === INDUSTRY)?.value || '';
    condsEl.innerHTML = conds.map((c, i) => {
      if (c.field === INDUSTRY) return `<div class="cond" data-hook="cond" data-i="${i}"><span class="and">${i === 0 ? '條件' : '而且'}</span><span>產業是 <b>${esc(c.value)}</b></span><button data-hook="cond-remove" class="remove" data-k="remove" title="刪除">✕</button></div>`;
      const f = FIELD[c.field] || FIELDS[0];
      const isBool = f.type === 'bool';
      const rhsMode = c.rhsField ? 'field' : 'value';
      return `<div class="cond" data-hook="cond" data-i="${i}">
        <span class="and">${i === 0 ? '條件' : '而且'}</span>
        <select data-hook="cond-field" data-k="field">${fieldOptions(c.field)}</select>
        ${isBool ? '<span class="muted">成立</span>' : `
          <select data-hook="cond-op" data-k="op">${OPS.map(o => `<option ${o === (c.op || '>') ? 'selected' : ''}>${o}</option>`).join('')}</select>
          <select data-hook="cond-rhsMode" data-k="rhsMode"><option value="value" ${rhsMode === 'value' ? 'selected' : ''}>數值</option><option value="field" ${rhsMode === 'field' ? 'selected' : ''}>欄位</option></select>
          ${rhsMode === 'field'
            ? `<select data-hook="cond-rhsField" data-k="rhsField">${fieldOptions(c.rhsField, x => x.type === 'num')}</select>`
            : `<input data-hook="cond-value" data-k="value" type="number" step="any" value="${c.value ?? 0}" style="width:110px">`}`}
        <button data-hook="cond-remove" class="remove" data-k="remove" title="刪除">✕</button>
      </div>`;
    }).join('') || '<p class="muted">沒有條件時會列出全部股票。</p>';
  }

  condsEl.addEventListener('change', e => {
    const row = e.target.closest('.cond'); if (!row) return;
    const c = conds[+row.dataset.i], k = e.target.dataset.k, v = e.target.value;
    if (k === 'field') { c.field = v; if (FIELD[v].type === 'num' && !c.op) { c.op = '>'; c.value = 0; } }
    if (k === 'op') c.op = v;
    if (k === 'value') c.value = Number(v);
    if (k === 'rhsField') c.rhsField = v;
    if (k === 'rhsMode') { if (v === 'field') c.rhsField = 'ma20'; else { delete c.rhsField; c.value = c.value ?? 0; } }
    drawConds();
  });
  condsEl.addEventListener('click', e => {
    if (e.target.dataset.k !== 'remove') return;
    conds.splice(+e.target.closest('.cond').dataset.i, 1);
    drawConds();
  });
  root.querySelector('#add').onclick = () => { conds.push({ field: 'rsi14', op: '<', value: 30 }); drawConds(); };
  root.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    conds = structuredClone(PRESETS[+b.dataset.preset].conds);
    drawConds(); run();
  });
  root.querySelector('#run').onclick = run;
  root.querySelector('#market').onchange = run;
  root.querySelector('#only-watch').onchange = run;
  root.querySelector('#industry').onchange = e => {
    conds = conds.filter(c => c.field !== INDUSTRY);
    if (e.target.value) conds.push({ field: INDUSTRY, value: e.target.value });
    drawConds(); run();
  };
  root.querySelector('#colsets').onclick = e => {
    const k = e.target.dataset.cols; if (!k) return;
    colSet = k; localStorage.setItem(COLS_KEY, k); drawTable();
  };
  root.querySelector('#export').onclick = () => {
    const cols = columns();
    downloadCSV(`選股_${snapshot.date}.csv`, [['代號', '名稱', '市場', ...cols.map(k => label(k))], ...sortedRows().map(r => [r.code, r.name, r.market === 'TPEx' ? '上櫃' : '上市', ...cols.map(k => r[k])]),
      [], ['資料來源：臺灣證券交易所、證券櫃檯買賣中心、臺灣集中保管結算所、金管會證期局，依政府資料開放授權條款-第1版使用']]);
  };

  // 已存的條件：沒登入存在這台裝置，登入後存在帳號
  const savedEl = root.querySelector('#saved'), saveMsg = root.querySelector('#save-msg');
  function drawSaved() {
    const list = store.getScreens();
    savedEl.innerHTML = list.map(s => `<span class="saved-chip"><button class="chip-btn" data-hook="saved-load" data-load="${esc(s.id)}" title="${esc(s.conds.length)} 個條件">${esc(s.name)}</button><button class="x" data-hook="saved-delete" data-del="${esc(s.id)}" title="刪除這組條件">✕</button></span>`).join('')
      || `<span class="muted small">還沒有存過。${store.isCloud() ? '' : '<a href="#/account">登入</a>後條件會存在帳號裡，換電腦也看得到。'}</span>`;
  }
  savedEl.addEventListener('click', async e => {
    const load = e.target.closest('[data-load]'), del = e.target.closest('[data-del]');
    const item = store.getScreens().find(s => s.id === (load || del)?.dataset[load ? 'load' : 'del']);
    if (!item) return;
    if (load) {
      conds = cleanConds(item.conds);
      root.querySelector('#market').value = ['all', 'TWSE', 'TPEx'].includes(item.market) ? item.market : 'all';
      root.querySelector('#screen-name').value = item.name;
      drawConds(); run();
    } else if (confirm(`刪除「${item.name}」？`)) {
      try { await store.deleteScreen(item.id); } catch (err) { saveMsg.textContent = `刪除失敗：${err.message}`; }
    }
  });
  root.querySelector('#save-screen').onclick = async () => {
    const name = root.querySelector('#screen-name').value;
    try {
      const s = await store.saveScreen({ name, conds, market: root.querySelector('#market').value });
      saveMsg.textContent = `已存「${s.name}」${store.isCloud() ? '到帳號' : '在這台裝置'}`;
    } catch (err) { saveMsg.textContent = err.message; }
  };
  store.onChange(drawSaved);
  drawSaved();

  const label = k => ({ code: '代號', name: '名稱', industry: '產業' })[k] || FIELD[k].label;
  // 條件裡用到的數字欄位也要看得到
  function columns() {
    const base = COLUMN_SETS.find(c => c.key === colSet).cols;
    const used = conds.flatMap(c => [c.field, c.rhsField]).filter(k => FIELD[k]?.type === 'num' && !base.includes(k));
    return [...base.slice(0, 2), ...new Set(used), ...base.slice(2)];
  }
  function sortedRows() {
    return [...results].sort((a, b) => {
      const x = a[sortKey], y = b[sortKey];
      if (x === y) return 0; if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
      return (x > y ? 1 : -1) * sortDir;
    });
  }
  function drawTable() {
    const shown = columns(), cols = ['code', 'name', ...shown], sorted = sortedRows();
    root.querySelectorAll('[data-cols]').forEach(b => b.classList.toggle('active', b.dataset.cols === colSet));
    root.querySelector('#results').innerHTML = `
      <thead><tr>${cols.map(k => `<th data-hook="sort-${k}" data-sort="${k}">${label(k)}${k === sortKey ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${sorted.slice(0, 500).map(r => `<tr data-hook="screen-row" data-code="${esc(r.code)}">
        <td><b>${esc(r.code)}</b></td><td>${esc(r.name)}${r.market === 'TPEx' ? '<span class="tag">櫃</span>' : ''}${r.disposal ? '<span class="tag warn">處置</span>' : ''}</td>
        ${shown.map(k => `<td>${fmt(r[k], k)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }
  root.querySelector('#results').addEventListener('click', e => {
    const th = e.target.closest('th');
    if (th) { const k = th.dataset.sort; sortDir = k === sortKey ? -sortDir : -1; sortKey = k; drawTable(); return; }
    const tr = e.target.closest('tr[data-code]');
    if (tr) location.hash = `#/chart/${tr.dataset.code}`;
  });

  function run() {
    localStorage.setItem(STORE_KEY, JSON.stringify(conds));
    const only = root.querySelector('#only-watch').checked ? new Set(watchCodes()) : null;
    results = screen(rows, conds, root.querySelector('#market').value).filter(r => !only || only.has(r.code));
    root.querySelector('#count').dataset.n = results.length;
    root.querySelector('#count').textContent = `符合 ${results.length} 檔${results.length > 500 ? '（表格只顯示前 500 檔）' : ''}`;
    drawTable();
  }

  drawConds();
  run();
}
