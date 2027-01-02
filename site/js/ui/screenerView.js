// 選股頁的畫面。條件判斷、排序、存檔都在 screener.js 的 Screener，這裡只畫出來、把按鈕接上去。
import { Screener, OPS, INDUSTRY, QUICK, fieldLabel, columnLabel, kindOf, pickable, quarterName, reportPeriods } from '../screener.js';
import { FIELDS, FIELD, COLUMN_SETS } from '../fields.js';
import * as store from '../store.js';
import { term } from '../i18n.js';
import * as alerts from '../alerts.js';
import { fromScreen } from '../strategy/fromScreen.js';
import { send } from '../strategy/handoff.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { downloadCSV, toast } from './widgets.js';
import { plainBox } from './plainView.js';
import { MAX, href } from '../compare.js';

function fmt(v, key) {
  if (v === null || v === undefined) return '<span class="muted">—</span>';
  if (typeof v === 'boolean') return v ? '✓' : '';
  if (typeof v === 'string') return esc(v);
  const kind = kindOf(key), signed = text => `<span class="${cls(v)}">${text}</span>`;
  if (kind === 'change') return signed(`${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
  if (kind === 'points') return signed(`${v > 0 ? '+' : ''}${v.toFixed(2)}`);
  if (kind === 'percent') return `${v.toFixed(2)}%`;
  if (kind === 'money') return Math.round(v).toLocaleString();
  if (kind === 'flow') return signed(Math.round(v).toLocaleString());
  if (kind === 'count') return `<span class="">${Math.round(v).toLocaleString()}</span>`;
  return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);
}

/** 季報和營收的數字算到什麼時候。公布期間每家公司快慢不同，幾種期別都要寫出來 */
function periodNote(rows) {
  const { fin, rev, gm } = reportPeriods(rows), n = v => v.toLocaleString();
  if (!fin.length) return '';
  const f = fin.slice(0, 3).map(([q, c]) => `${quarterName(q)}（${n(c)} 檔）`).join('、');
  const r = rev.slice(0, 2).map(([ym, c]) => `${ym.slice(0, 4)} 年 1 到 ${Number(ym.slice(5))} 月跟去年同期比（${n(c)} 檔）`).join('、');
  return `EPS 和毛利率是<b>從年初累計</b>，不是單季：${f}。${r ? `營收成長是 ${r}。` : ''}銀行、金控、保險、證券沒有毛利率，填了毛利率就不會出現（有毛利率的 ${n(gm)} 檔）。`;
}

function fieldOptions(rows, selected, filter = () => true) {
  let html = '', group = '';
  for (const f of pickable(rows, selected).filter(filter)) {
    if (f.group !== group) { if (group) html += '</optgroup>'; html += `<optgroup label="${f.group}">`; group = f.group; }
    html += `<option value="${f.key}" ${f.key === selected ? 'selected' : ''}>${f.label}</option>`;
  }
  return html + '</optgroup>';
}

export function renderScreener(root, snapshot, meta, opts) {
  const s = new Screener(snapshot, meta, opts), { days } = s;

  root.innerHTML = `
    <div class="wrap">
      <div class="page-head">
        <div><h2>條件選股</h2><p>用 ${esc(snapshot.date || '—')} 收盤後的資料篩選，條件之間是「而且」。點任何一列就能看線圖。</p></div>
        <a class="btn tour-open" href="#/tour/screener" data-hook="open-tour">教我怎麼用</a>
      </div>
      <div class="card">
        <div id="plain" data-hook="plain-box"></div>
        <div class="label">季報選股</div>
        <form id="quick" data-hook="quick" class="toolbar quick">
          ${QUICK.map(q => `<label>${q.name} 至少 <input name="${q.key}" data-hook="quick-${q.key}" type="number" step="any" placeholder="不限"> ${q.unit}</label>`).join('')}
          <button class="btn primary" data-hook="quick-run">找股票</button>
        </form>
        <p class="muted small" data-hook="quick-note">${periodNote(s.rows)}</p>
        <div class="label">快速範例</div>
        <div class="chips">${s.presets.map((p, i) => p.ready
          ? `<button data-hook="screen-preset" data-preset="${i}" class="chip-btn">${p.name}</button>`
          : `<button data-hook="screen-preset" data-preset="${i}" class="chip-btn later" title="要累積 ${p.needs} 個交易日才有意義，目前 ${days} 天">${p.name}<small>需 ${p.needs} 天</small></button>`).join('')}</div>
        <div class="label">我的條件</div>
        <div id="conds"></div>
        <div class="toolbar">
          <button id="add" data-hook="cond-add" class="btn">＋ 加條件</button>
          <select id="market" data-hook="screen-market" aria-label="市場"><option value="all">上市＋上櫃</option><option value="TWSE">只看上市</option><option value="TPEx">只看上櫃</option></select>
          <select id="industry" data-hook="screen-industry" aria-label="產業"><option value="">全部產業</option>${s.industries.map(x => `<option value="${esc(x)}">${esc(term(x))}</option>`).join('')}</select>
          <label class="check"><input type="checkbox" id="only-watch" data-hook="screen-only-watch"> 只看自選</label>
          <label class="check" title="除權息以前的價格換算成現在的基準，再算均線、KD 這些"><input type="checkbox" id="adj" data-hook="screen-adj"> 用還原股價</label>
          <button id="run" data-hook="screen-run" class="btn primary">開始選股</button>
          <span id="count" data-hook="screen-count" class="count"></span>
        </div>
        <p class="muted small" id="adj-note" data-hook="screen-adj-note" role="status" hidden></p>
        <div class="label" style="margin-top:var(--gap-8)">已存的條件</div>
        <div class="toolbar saved-bar">
          <input id="screen-name" data-hook="screen-name" maxlength="40" placeholder="幫目前的條件取個名字" style="width:200px">
          <button id="save-screen" data-hook="screen-save" class="btn">儲存條件</button>
          <button id="screen-alert" data-hook="screen-alert" class="btn">有新股票就提醒我</button>
          <button id="screen-test" data-hook="screen-test" class="btn">拿這些條件去回測</button>
          <span id="save-msg" data-hook="screen-msg" class="muted small" role="status"></span>
        </div>
        <div id="saved" class="chips"></div>
        ${days < 60 ? `<div class="note">目前資料只累積了 ${days} 個交易日（官方開放資料每天只給當天）。漲跌幅、成交量、當日籌碼現在就能篩；均線、KD、MACD、RSI 這類條件要等資料累積夠才會有結果。</div>` : ''}
        ${s.twseInstiMissing ? '<div class="note">上市股票目前沒有三大法人個股資料（找不到合法免費的開放資料來源），用三大法人條件時只會篩到上櫃股票。</div>' : ''}
      </div>
      <div class="card" style="padding:0">
        <div class="toolbar pad"><div class="seg" id="colsets" role="group" aria-label="表格欄位">${COLUMN_SETS.map(c => `<button data-hook="screen-cols-${c.key}" data-cols="${c.key}">${c.name}</button>`).join('')}</div><span class="spacer"></span><a class="btn sm" id="compare" data-hook="screen-compare" title="用現在的排序">前 ${MAX} 檔比一比</a><button id="export" data-hook="screen-csv" class="btn sm">下載 CSV</button></div>
        <div class="table-wrap" data-hook="screen-table"><table id="results" data-hook="screen-results" class="grid"></table></div>
      </div>
    </div>`;

  const condsEl = root.querySelector('#conds');

  function drawConds() {
    root.querySelector('#industry').value = s.industry;
    const now = s.quick(), quick = root.querySelector('#quick');
    for (const q of QUICK) quick.elements[q.key].value = now[q.key];
    condsEl.innerHTML = s.conds.map((c, i) => {
      if (c.field === INDUSTRY) return `<div class="cond" data-hook="cond" data-i="${i}"><span class="and">${i === 0 ? '條件' : '而且'}</span><span>產業是 <b>${esc(term(c.value))}</b></span><button data-hook="cond-remove" class="remove" data-k="remove" title="刪除">✕</button></div>`;
      const f = FIELD[c.field] || FIELDS[0];
      const isBool = f.type === 'bool';
      const rhsMode = c.rhsField ? 'field' : 'value';
      return `<div class="cond" data-hook="cond" data-i="${i}">
        <span class="and">${i === 0 ? '條件' : '而且'}</span>
        <select data-hook="cond-field" data-k="field">${fieldOptions(s.rows, c.field)}</select>
        ${isBool ? '<span class="muted">成立</span>' : `
          <select data-hook="cond-op" data-k="op">${OPS.map(o => `<option ${o === (c.op || '>') ? 'selected' : ''}>${o}</option>`).join('')}</select>
          <select data-hook="cond-rhsMode" data-k="rhsMode"><option value="value" ${rhsMode === 'value' ? 'selected' : ''}>數值</option><option value="field" ${rhsMode === 'field' ? 'selected' : ''}>欄位</option></select>
          ${rhsMode === 'field'
            ? `<select data-hook="cond-rhsField" data-k="rhsField">${fieldOptions(s.rows, c.rhsField, x => x.type === 'num')}</select>`
            : `<input data-hook="cond-value" data-k="value" type="number" step="any" value="${c.value ?? 0}" style="width:110px">`}`}
        <button data-hook="cond-remove" class="remove" data-k="remove" title="刪除">✕</button>
      </div>`;
    }).join('') || '<p class="muted">沒有條件時會列出全部股票。</p>';
  }

  condsEl.addEventListener('change', e => {
    const row = e.target.closest('.cond'); if (!row) return;
    s.editCond(+row.dataset.i, e.target.dataset.k, e.target.value); plain.clear();
    drawConds();
  });
  condsEl.addEventListener('click', e => {
    if (e.target.dataset.k !== 'remove') return;
    s.removeCond(+e.target.closest('.cond').dataset.i); plain.clear();
    drawConds();
  });
  root.querySelector('#add').onclick = () => { s.addCond(); plain.clear(); drawConds(); };
  root.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    s.usePreset(+b.dataset.preset); plain.clear();
    drawConds(); run();
  });
  root.querySelector('#quick').onsubmit = e => {
    e.preventDefault();
    s.useQuick(Object.fromEntries(QUICK.map(q => [q.key, e.target.elements[q.key].value]))); plain.clear();
    drawConds(); run();
  };
  root.querySelector('#run').onclick = run;
  root.querySelector('#market').onchange = run;
  root.querySelector('#only-watch').onchange = run;
  /** 用還原股價：第一次打開才下載。讀不到就關掉，不會偷偷用原始股價 */
  const adjBox = root.querySelector('#adj'), adjNote = root.querySelector('#adj-note');
  async function useAdj() {
    if (s.adj && !s.adjRows) {
      adjNote.hidden = false; adjNote.textContent = '正在讀還原股價…';
      if (!s.setAdj(await opts.loadAdj())) { s.adj = false; toast('還原股價的資料還沒準備好，先用原始股價', true); }
      drawAdj(); if (s.adj) run();
    }
    drawAdj();
  }
  function drawAdj() {
    adjBox.checked = s.adj; adjNote.hidden = !s.adj || !s.adjRows; if (adjNote.hidden) return;
    const n = s.lacking('ma60');
    adjNote.textContent = `均線、KD、漲跌幅這些改用還原股價算，跟線圖的「還原股價」一樣。${n ? `除權息參考價本站從 ${Object.values(s.adjSince || {}).sort().at(-1)} 開始存，有 ${n.toLocaleString()} 檔還不夠 60 天，60 日的條件先當作不符合；MACD 要 35 天。` : ''}`;
  }
  adjBox.onchange = () => { s.adj = adjBox.checked; run(); useAdj(); };
  root.querySelector('#industry').onchange = e => {
    s.industry = e.target.value; plain.clear();
    drawConds(); run();
  };
  root.querySelector('#colsets').onclick = e => {
    const k = e.target.dataset.cols; if (!k) return;
    s.setColumns(k); drawTable();
  };
  root.querySelector('#export').onclick = () => {
    const { name, rows } = s.csv();
    downloadCSV(name, rows);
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
      s.useSaved(item); plain.clear();
      root.querySelector('#market').value = s.market;
      root.querySelector('#screen-name').value = item.name;
      drawConds(); run(); useAdj();
    } else if (confirm(`刪除「${item.name}」？`)) {
      try { await store.deleteScreen(item.id); } catch (err) { saveMsg.textContent = `刪除失敗：${err.message}`; }
    }
  });
  root.querySelector('#save-screen').onclick = async () => {
    const name = root.querySelector('#screen-name').value;
    try {
      s.market = root.querySelector('#market').value;
      const saved = await s.save(name);
      saveMsg.textContent = `已存「${saved.name}」${store.isCloud() ? '到帳號' : '在這台裝置'}`;
    } catch (err) { saveMsg.textContent = err.message; }
  };
  /** 警示記的是存好的那一組，所以先存再加 */
  root.querySelector('#screen-alert').onclick = async () => {
    try {
      s.market = root.querySelector('#market').value;
      const saved = await s.save(root.querySelector('#screen-name').value);
      alerts.addScreen(saved, '', snapshot.date);
      saveMsg.textContent = ''; toast(`已加入：「${saved.name}」出現新的股票就提醒你，在「警示」頁可以關掉`);
    } catch (err) { saveMsg.textContent = err.message; }
  };
  root.querySelector('#screen-test').onclick = () => {
    try {
      const { skipped, ...item } = fromScreen({ name: root.querySelector('#screen-name').value, conds: s.saving, market: root.querySelector('#market').value, onlyWatch: root.querySelector('#only-watch').checked });
      send(item, `選股條件已經換成策略，按「開始回測」就能跑。什麼時候賣是先幫你填的，請改成你要的。${skipped.length ? `這些條件沒有每天的歷史，回測沒有算進去：${skipped.join('、')}。` : ''}`);
      location.hash = '#/strategy';
    } catch (err) { saveMsg.textContent = err.message; }
  };
  store.onChange(drawSaved);
  drawSaved();

  function drawTable() {
    const shown = s.columns(), cols = ['code', 'name', ...shown], sorted = s.sorted(), cmp = root.querySelector('#compare');
    cmp.hidden = sorted.length < 2; cmp.href = href(sorted.slice(0, MAX).map(r => r.code));
    root.querySelectorAll('[data-cols]').forEach(b => b.classList.toggle('active', b.dataset.cols === s.colSet));
    root.querySelector('#results').innerHTML = `
      <thead><tr>${cols.map(k => `<th data-hook="sort-${k}" data-sort="${k}" title="${fieldLabel(k)}">${columnLabel(k)}${k === s.sortKey ? (s.sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${sorted.slice(0, 500).map(r => `<tr data-hook="screen-row" data-code="${esc(r.code)}">
        <td class="nw">${logo(r.code, r.name, 'sm')}<b>${esc(r.code)}</b></td><td>${esc(r.name)}${r.market === 'TPEx' ? '<span class="tag">櫃</span>' : ''}${r.disposal ? '<span class="tag warn">處置</span>' : ''}</td>
        ${shown.map(k => `<td>${fmt(r[k], k)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }
  root.querySelector('#results').addEventListener('click', e => {
    const th = e.target.closest('th');
    if (th) { s.sortBy(th.dataset.sort); drawTable(); return; }
    const tr = e.target.closest('tr[data-code]');
    if (tr) location.hash = `#/chart/${tr.dataset.code}`;
  });

  function run() {
    s.market = root.querySelector('#market').value; s.onlyWatch = root.querySelector('#only-watch').checked;
    s.run();
    const n = s.results.length;
    root.querySelector('#count').dataset.n = n;
    root.querySelector('#count').textContent = `符合 ${n} 檔${n > 500 ? '（表格只顯示前 500 檔）' : ''}`;
    drawTable();
  }

  // 白話選股：條件設好後，上面的選單、名稱和表格跟著換
  const nameEl = root.querySelector('#screen-name'); let named = '';
  const plain = plainBox(root.querySelector('#plain'), s, text => {
    root.querySelector('#market').value = s.market; root.querySelector('#only-watch').checked = s.onlyWatch;
    if (!nameEl.value || nameEl.value === named) nameEl.value = named = text.slice(0, 40);        // 存起來、設提醒、拿去回測時的名字
    drawConds(); run();
    return s.results.length;
  }, () => root.querySelector('#results').closest('.table-wrap').scrollIntoView({ block: 'start', behavior: 'smooth' }));

  drawConds();
  run();
  useAdj();
  return { say: plain.say };
}
