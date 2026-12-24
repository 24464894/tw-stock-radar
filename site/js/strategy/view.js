// 「我寫的策略」：左邊是我的策略和範例，中間寫策略，右邊是語法速查，下面是回測或選股結果。
import { esc } from '../screener.js';
import * as account from '../account.js';
import { SERIES, FUNCS, RULES } from './lang.js';
import { compileAny, isPine, MAX_SOURCE } from './compileAny.js';
import { cleanSettings, DEFAULTS } from './backtest.js';
import { EXAMPLES, BLANK } from './examples.js';
import { PINE_EXAMPLES, PINE_BLANK, PINE_REF, PINE_NOTE } from './pine/examples.js';
import { tryCompile } from './pine/runner.js';
import { createEditor } from './editor.js';
import { createRunPanel } from './runPanel.js';
import { sharePanel } from './sharedView.js';
import * as store from './store.js';

const DRAFT = 'tw-stock-radar.strategy-draft';   // 放 sessionStorage：重新整理不會不見，關掉分頁就清掉
const time = t => new Date(t).toLocaleString('zh-TW', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

const ALL = [...PINE_EXAMPLES, ...EXAMPLES];
let ui = null;

export function renderEditor(root, env) {
  if (ui) { ui.env = env; ui.refresh(); return; }
  ui = build(root, env);
}
export function openCopy(item) { return ui.openCopy(item); }

function build(root, env) {
  const self = { env };
  let current = null;                     // 正在編輯的那一筆（還沒存過就是 null）
  let saved = { name: '', source: '', settings: '' };   // 上次存好的樣子，用來判斷有沒有改過
  let settings = { ...DEFAULTS };
  let checked = null, timer = 0, deep = 0, mode = 'local', signedInAs = null, wasPine = null;

  root.innerHTML = `
    <div id="st-sync"></div>
    <div class="st-grid">
      <aside class="card st-list">
        <div class="st-row"><div class="label">我的策略</div><span><button class="icon-btn" id="st-new-pine" data-hook="st-new-pine" title="貼上或自己寫 Pine Script">＋ 新增</button></span></div>
        <ul id="st-mine" data-hook="st-mine"></ul>
        <div class="label st-gap">Pine Script 範例</div>
        <ul class="st-ex">${PINE_EXAMPLES.map((e, i) => `<li><button data-hook="st-example-pine" data-ex="${i}" title="${esc(e.note)}">${esc(e.name)}</button></li>`).join('')}</ul>
        <details class="st-gap" id="st-zh" data-hook="st-zh"><summary>不會 Pine？用中文寫</summary>
          <button class="icon-btn" id="st-new" data-hook="st-new">＋ 用中文新增</button>
          <ul class="st-ex">${EXAMPLES.map((e, i) => `<li><button data-hook="st-example" data-ex="${PINE_EXAMPLES.length + i}" title="${esc(e.note)}">${esc(e.name)}</button></li>`).join('')}</ul>
        </details>
      </aside>
      <section class="card st-main">
        <div class="st-row st-title">
          <input id="st-name" data-hook="st-name" maxlength="40" placeholder="策略名稱" aria-label="策略名稱">
          <button class="btn primary" id="st-save" data-hook="st-save">儲存</button>
          <button class="btn" id="st-share" data-hook="st-share" hidden>公開</button>
          <button class="btn" id="st-ver" data-hook="st-versions-open" hidden>版本</button>
          <button class="btn danger" id="st-del" data-hook="st-delete" hidden>刪除</button>
        </div>
        <div id="st-msg" data-hook="st-msg" role="status"></div>
        <div id="st-editor"></div>
        <div id="st-check" data-hook="st-check" class="st-check" role="status"></div>
        <div id="st-versions" data-hook="st-versions" hidden></div>
        <div id="st-sharebox" hidden></div>
        <div id="st-panel"></div>
      </section>
      <aside class="card st-ref">
        <div class="label">語法速查</div>
        <input id="ref-q" data-hook="ref-find" placeholder="找語法，例如 均線、投信" aria-label="搜尋語法">
        <div id="ref" data-hook="ref-list"></div>
      </aside>
    </div>
    <div id="st-result"></div>`;
  const $ = s => root.querySelector(s);

  const editor = createEditor($('#st-editor'), {
    maxLength: MAX_SOURCE,
    onInput: () => { clearTimeout(timer); timer = setTimeout(check, 250); keepDraft(); drawTitle(); },
    onRun: () => panel.run('backtest'), onSave: save,
  });

  const panel = createRunPanel($('#st-panel'), $('#st-result'), {
    getEnv: () => self.env,
    getSource: () => {   // 有錯就不跑，直接跳到錯的地方
      clearTimeout(timer);
      if (check()) return editor.value;
      editor.jump(checked.errors[0]);
      return null;
    },
    onSettings: s => { settings = s; keepDraft(); drawTitle(); },
  });

  const share = sharePanel($('#st-share'), $('#st-sharebox'), {
    getRow: () => current && store.getState().list.find(s => s.id === current.id),
    isDirty: () => dirty(), isValid: () => Boolean(checked?.ok),
  });

  // ---------------------------------------------------------------- 編輯中的內容

  const snapshot = () => ({ name: $('#st-name').value.trim(), source: editor.value, settings: JSON.stringify(settings) });
  const dirty = () => { const s = snapshot(); return s.name !== saved.name || s.source !== saved.source || s.settings !== saved.settings; };
  function keepDraft() {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ ...snapshot(), settings, id: current?.id ?? null, version: current?.version ?? null })); } catch { /* 存不了就算了 */ }
  }
  function message(text, kind = 'ok') { $('#st-msg').innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; }

  /** 打開一個策略。clean = true 代表內容跟存好的一樣 */
  function open(item, { clean = true, row = null, keep = true } = {}) {
    current = row;
    settings = cleanSettings(item.settings);
    $('#st-name').value = item.name || '';
    editor.set(item.source);
    saved = clean ? snapshot() : { name: '', source: '', settings: '' };
    $('#st-versions').hidden = true;
    share.close();
    message('');
    panel.set(settings); check(); drawList(); drawTitle();
    if (keep) keepDraft();
  }
  const okToLeave = () => !dirty() || !editor.value.trim() || confirm('目前的修改還沒儲存，要放棄嗎？');

  function check() {
    checked = compileAny(editor.value);
    const pine = isPine(editor.value);
    if (pine !== wasPine) {   // 換了一種寫法：右邊的速查和回測設定跟著換
      // 剛貼上 Pine 時先用單一股票跑，跟 TradingView 一樣一次看一檔
      if (pine && wasPine === false && !current && settings.universe === 'all') { settings = { ...settings, universe: 'single' }; panel.set(settings); }
      wasPine = pine; panel.setKind(pine); $('#ref-q').value = ''; drawRef();
    }
    clearTimeout(deep);
    if (pine && checked.ok) deep = setTimeout(checkDeep, 600);
    showCheck();
    return checked.ok;
  }
  // Pine 還要真的試編譯一次才知道有沒有錯，在隔離區做，晚一點才會有結果
  async function checkDeep() {
    const source = editor.value, mine = checked;
    let err;
    try { err = await tryCompile(source); } catch { return; }
    if (err === undefined || mine !== checked || source !== editor.value) return;
    checked = err ? { ...checked, ok: false, prog: null, errors: [{ line: 1, pos: 0, len: 1, ...err }] } : { ...checked, deep: true };
    showCheck();
  }
  function showCheck() {
    editor.setErrors(checked.errors);
    $('#st-check').dataset.ok = checked.ok; $('#st-check').dataset.deep = Boolean(checked.deep);
    const days = self.env.days;
    if (!checked.ok) {
      $('#st-check').innerHTML = checked.errors.map((e, i) => `<button class="st-err" data-err="${i}"><b>第 ${e.line} 行</b>${esc(e.message)}</button>`).join('');
    } else {
      const need = checked.prog.need, tooLong = days && need >= days;
      $('#st-check').innerHTML = `<div class="st-ok">✓ ${checked.pine ? `Pine v${checked.pine.version}${checked.deep ? '，試跑過沒有問題' : '，檢查中…'}` : '語法正確'}${need > 1 ? `，每檔要先有 ${need} 天資料才有訊號${tooLong ? `，目前歷史只有 ${days} 天，還不夠` : ''}` : ''}</div>`
        + checked.warnings.map(w => `<div class="st-warn">⚠ ${esc(w)}</div>`).join('');
    }
    share.sync();
  }
  $('#st-check').addEventListener('click', e => { const b = e.target.closest('[data-err]'); if (b) editor.jump(checked.errors[+b.dataset.err]); });

  // ---------------------------------------------------------------- 我的策略

  function drawList() {
    const list = store.getState().list;
    $('#st-mine').innerHTML = list.map(s => `<li class="${s.id === current?.id ? 'active' : ''}"><button data-hook="st-row" data-id="${esc(s.id)}">${esc(s.name)}<small>${isPine(s.source) ? 'Pine · ' : ''}v${esc(s.version)} · ${esc(time(s.updated_at))}</small></button></li>`).join('')
      || `<li class="empty">${store.getState().loading ? '讀取中…' : '還沒有存過策略'}</li>`;
  }
  function drawTitle() {
    const row = current && store.getState().list.find(s => s.id === current.id);
    const d = dirty();
    $('#st-save').textContent = !row ? '儲存' : d ? '儲存修改' : '已儲存';
    $('#st-save').disabled = Boolean(row) && !d;
    $('#st-del').hidden = $('#st-ver').hidden = !row;
    $('#st-share').hidden = !row || store.getState().mode !== 'cloud';
    share.sync();
  }
  function drawSync() {
    const st = store.getState(), user = account.getState().user;
    let html;
    if (st.mode === 'cloud') html = `<div class="note st-note">☁ 已同步到你的帳號。沒有按「公開」的策略，網站上只有你讀得到，其他會員和管理後台都看不到內容。<span class="muted">（資料庫由站長維護，站長從資料庫後台技術上仍讀得到，請不要在策略裡寫密碼或個資。）</span></div>`;
    else if (user || st.reason) html = `<div class="note st-note">${esc(st.reason || '讀取你的策略中…')}</div>`;
    else html = `<div class="note st-note">策略目前存在這台裝置的瀏覽器裡。${account.configured() ? '<a href="#/account">登入</a>後會存進你的帳號，換電腦也看得到。' : ''}</div>`;
    if (st.mode === 'cloud' && st.reason) html += `<div class="note st-note">${esc(st.reason)}</div>`;
    if (st.imported) html += `<div class="msg ok">已把這台裝置的 ${st.imported} 個策略存進你的帳號。</div>`;
    $('#st-sync').innerHTML = html;
  }

  $('#st-mine').addEventListener('click', e => {
    const id = e.target.closest('[data-id]')?.dataset.id, s = store.getState().list.find(x => x.id === id);
    if (s && okToLeave()) open(s, { row: s });
  });
  root.querySelector('.st-list').addEventListener('click', e => {
    const b = e.target.closest('[data-ex]'); if (!b || !okToLeave()) return;
    const ex = ALL[+b.dataset.ex];
    open({ name: ex.name, source: ex.source, settings: PINE_EXAMPLES.includes(ex) ? { ...settings, universe: 'single' } : settings });
    message(`${ex.note} 這是語法範例，不是推薦。`, 'info');
  });
  $('#st-new').onclick = () => { if (okToLeave()) { open({ name: '', source: BLANK, settings }); $('#st-name').focus(); } };
  $('#st-new-pine').onclick = () => { if (okToLeave()) { open({ name: '', source: PINE_BLANK, settings: { ...settings, universe: 'single' } }); message('把 TradingView 的 Pine Script 整份貼上來取代這段範例就可以了。', 'info'); $('#st-name').focus(); } };
  $('#st-name').addEventListener('input', () => { keepDraft(); drawTitle(); });

  async function save() {
    const btn = $('#st-save');
    if (btn.disabled) return;
    const ok = check();
    btn.disabled = true;
    try {
      const row = await store.save(current, { name: $('#st-name').value, source: editor.value, settings });
      current = row;
      $('#st-name').value = row.name;
      saved = snapshot(); keepDraft();
      message(`已存「${row.name}」${store.getState().mode === 'cloud' ? '到你的帳號' : '在這台裝置'}${ok ? '' : '。語法還有錯，改好之前不能回測'}`);
      if (!$('#st-versions').hidden) drawVersions();
    } catch (err) {
      message(store.friendly(err), 'err');
      if (err.conflict) current = null;   // 之後再按儲存就是存成新的一份
    }
    btn.disabled = false;
    drawTitle(); drawList();
  }
  $('#st-save').onclick = save;

  $('#st-del').onclick = async () => {
    if (!current || !confirm(`刪除「${current.name}」和它的所有舊版本？無法復原。`)) return;
    const name = current.name;
    try {
      await store.remove(current.id);
      open({ name: '', source: BLANK, settings });
      message(`已刪除「${name}」`);
    } catch (err) { message(store.friendly(err), 'err'); }
  };

  async function drawVersions() {
    const box = $('#st-versions');
    box.hidden = false;
    box.innerHTML = '<p class="muted">讀取版本中…</p>';
    const id = current?.id;
    try {
      const list = await store.versions(id);
      if (id !== current?.id) return;
      box.innerHTML = `<div class="st-row"><div class="label">歷史版本（留最近 20 個舊版）</div><button class="icon-btn" data-close>關閉</button></div>
        <ul class="st-vers">${list.map((v, i) => `<li><button data-hook="st-version" data-v="${i}">v${esc(v.version)}<small>${esc(time(v.created_at))}${v.version === current.version ? ' · 目前' : ''}</small></button></li>`).join('')}</ul>`;
      box.onclick = e => {
        if (e.target.closest('[data-close]')) { box.hidden = true; return; }
        const v = list[e.target.closest('[data-v]')?.dataset.v];
        if (!v || !okToLeave()) return;
        settings = cleanSettings(v.settings);
        editor.set(v.source); panel.set(settings); check(); keepDraft(); drawTitle();
        message(v.version === current.version ? '這是目前的版本' : `已把 v${v.version} 的內容放回編輯器。按「儲存修改」才會變成最新版。`, 'info');
      };
    } catch (err) { box.innerHTML = `<div class="msg err">${esc(store.friendly(err))}</div>`; }
  }
  $('#st-ver').onclick = () => { if ($('#st-versions').hidden) drawVersions(); else $('#st-versions').hidden = true; };

  // ---------------------------------------------------------------- 語法速查

  function drawRef() {
    const q = $('#ref-q').value.trim().toLowerCase();
    const hit = (k, d) => !q || [k, ...d.zh, d.doc].some(x => x.toLowerCase().includes(q));
    const row = (use, name, doc) => `<li><button data-hook="ref-insert" data-ins="${esc(use)}" title="點一下放進策略">${esc(name)}</button><span>${esc(doc)}</span></li>`;
    const part = (title, rows) => (rows.length ? `<h4>${title}</h4><ul>${rows.join('')}</ul>` : '');
    const entries = t => Object.entries(t).filter(([k, d]) => hit(k, d));
    if (wasPine) {
      const list = PINE_REF.map(([title, rows]) => [title, rows.filter(r => !q || r.some(x => x.toLowerCase().includes(q)))]);
      $('#ref').innerHTML = (q ? '' : `<p class="muted small">${PINE_NOTE}</p>`) + (list.map(([title, rows]) => part(title, rows.map(r => row(...r)))).join('') || '<p class="muted">沒有找到</p>')
        + '<p class="muted small">用開源的 <a href="https://github.com/LuxAlgo/PineTS" target="_blank" rel="noopener">PineTS</a> 執行。Pine Script 和 TradingView 是 TradingView, Inc. 的商標，本站與 TradingView 沒有關係。</p>';
      return;
    }
    const both = (k, d) => (d.zh[0] ? `${d.zh[0]}  ${k}` : k);
    $('#ref').innerHTML =
      part('每行開頭的規則', entries(RULES).map(([k, d]) => row(`${d.zh[0]}: `, `${d.zh[0]}  ${k}`, d.doc)))
      + (q ? '' : `<h4>連接與比較</h4><ul>
          ${row('而且', '而且  and', '兩邊都要成立')}${row('或', '或  or', '有一邊成立就算')}${row('不是', '不是  not', '反過來')}
          <li><code>&gt; &gt;= &lt; &lt;= == !=</code><span>比大小；相等是兩個等號</span></li>
          <li><code>收盤[1]</code><span>昨天的收盤，[2] 是前天</span></li>
          <li><code>名字 = 算式</code><span>先算好取個名字，下面就能重複用</span></li>
          <li><code># 文字</code><span>註解，不會被執行</span></li></ul>`)
      + part('每天的資料', entries(SERIES).map(([k, d]) => row(d.zh[0], both(k, d), d.doc)))
      + part('指標和計算', entries(FUNCS).map(([k, d]) => row(d.use, both(k, d), d.doc)))
      || '<p class="muted">沒有找到</p>';
  }
  $('#ref-q').addEventListener('input', drawRef);
  $('#ref').addEventListener('click', e => { const b = e.target.closest('[data-ins]'); if (b) editor.insert(b.dataset.ins); });

  // ---------------------------------------------------------------- 開始

  store.onChange(st => {
    const user = account.getState().user?.id ?? null;
    // 登出或換人：把上一個人的策略從畫面上清掉
    if (signedInAs && user !== signedInAs) { open({ name: '', source: BLANK, settings: DEFAULTS }); panel.clear(); }
    signedInAs = user;
    // 存在這台裝置的那一筆被帶進帳號後，換成帳號裡的那一筆
    if (st.mode !== mode) {
      mode = st.mode;
      if (current) { const same = st.list.find(s => s.name === current.name && s.source === current.source); current = same || null; }
    }
    relink();
    drawList(); drawTitle(); drawSync();
  });
  // 重新整理後，找回草稿原本是哪一筆策略。版本用草稿當時的，別處改過的話儲存時會提醒。
  function relink() {
    const d = self.draft, st = store.getState();
    if (!d?.id || current || st.loading) return;
    const row = st.list.find(s => s.id === d.id);
    if (!row) return;
    current = { ...row, version: d.version };
    saved = { name: row.name, source: row.source, settings: JSON.stringify(cleanSettings(row.settings)) };
    self.draft = null;
  }
  window.addEventListener('beforeunload', e => { if (!root.hidden && current && dirty()) e.preventDefault(); });

  try { self.draft = JSON.parse(sessionStorage.getItem(DRAFT) || 'null'); } catch { self.draft = null; }
  if (self.draft?.source) open(self.draft, { clean: false, keep: false });
  else open({ name: PINE_EXAMPLES[0].name, source: PINE_EXAMPLES[0].source, settings: { ...settings, universe: 'single' } });
  drawRef();
  store.start();
  relink();
  drawList(); drawTitle(); drawSync();
  self.refresh = () => { panel.set(settings); drawSync(); };
  /** 從公開策略複製過來：放進編輯器，按儲存才會存 */
  self.openCopy = item => {
    if (!okToLeave()) return false;
    open({ ...item, settings: { ...settings, ...item.settings } });
    message('已複製到編輯器，可以自由修改。按「儲存」就會變成你自己的策略，不會影響原作者。', 'info');
    return true;
  };
  return self;
}
