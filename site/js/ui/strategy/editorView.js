// 「我寫的策略」：左邊是我的策略和範例，中間寫策略，右邊是語法速查，下面是回測或選股結果。
// 編輯中的內容、草稿、存檔在 strategy/editing.js，這裡只管畫面。
import * as account from '../../account.js';
import * as store from '../../strategy/store.js';
import { Editing, ALL_EXAMPLES } from '../../strategy/editing.js';
import { reference } from '../../strategy/reference.js';
import { isPine, MAX_SOURCE } from '../../strategy/compileAny.js';
import { DEFAULTS } from '../../strategy/backtest.js';
import { EXAMPLES, BLANK, FROM_INDICATOR } from '../../strategy/examples.js';
import { PINE_EXAMPLES, PINE_BLANK, PINE_NOTE } from '../../strategy/pine/examples.js';
import { esc } from '../html.js';
import { createEditor } from './editor.js';
import { createRunPanel } from './runPanel.js';
import { sharePanel } from './sharedView.js';
import { strategyDialog } from '../alertsView.js';
import { kindOf } from '../../indicator/list.js';
import { pickIndicator, drawUsed } from './indicatorPicker.js';

const time = t => new Date(t).toLocaleString('zh-TW', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

let ui = null;

export function renderEditor(root, env) {
  if (ui) { ui.env = env; ui.refresh(); return; }
  ui = build(root, env);
}
export function openCopy(item) { return ui.openCopy(item); }
/** 別頁帶過來的策略。note 是打開之後要說的話 */
export function openFrom(item, note) { return ui.openCopy(item, note); }
/** 直接打開存好的某一個策略（#/strategy?edit=編號） */
export function openSaved(id) { return ui.openSaved(id); }
/** 用一個指標寫新的策略（#/strategy?ind=代號）*/
export function openIndicator(id) { return ui.openIndicator(id); }

function build(root, env) {
  const self = { env }, ed = new Editing();
  let timer = 0, deep = 0, waiting = null, using = null;       // waiting：等清單讀到就要打開的那一個；using：等清單讀到就要拿來寫策略的指標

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
          <a class="btn" id="st-chart" data-hook="st-chart" title="把這個指標加到個股的 K 線圖" hidden>加到 K 線圖</a>
          <button class="btn" id="st-use" data-hook="st-use" title="用這個指標寫一個新的策略" hidden>用在策略裡</button>
          <button class="btn" id="st-alert" data-hook="st-alert" hidden>＋ 警示</button>
          <a class="btn" id="st-sim" data-hook="st-simulate" title="到模擬交易頁，用這個策略選股票和時段" hidden>模擬</a>
          <button class="btn" id="st-ver" data-hook="st-versions-open" hidden>版本</button>
          <button class="btn danger" id="st-del" data-hook="st-delete" hidden>刪除</button>
        </div>
        <div id="st-msg" data-hook="st-msg" role="status"></div>
        <div class="st-tools"><button class="btn sm" id="st-ind" data-hook="st-indicator">＋ 用指標當條件</button><span class="muted small">內建的和你自己寫的都可以選</span></div>
        <div id="st-editor"></div>
        <div id="st-used" data-hook="st-used" class="st-used" hidden></div>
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
    onInput: () => { clearTimeout(timer); timer = setTimeout(check, 250); ed.edit({ text: editor.value }); drawTitle(); },
    onRun: () => panel.run('backtest'), onSave: save,
  });

  const panel = createRunPanel($('#st-panel'), $('#st-result'), {
    getEnv: () => self.env,
    getSource: () => {   // 有錯就不跑，直接跳到錯的地方
      clearTimeout(timer);
      if (check()) return ed.source;
      editor.jump(ed.checked.errors[0]);
      return null;
    },
    onSettings: s => { ed.edit({ settings: s }); drawTitle(); },
  });

  const share = sharePanel($('#st-share'), $('#st-sharebox'), {
    getRow: () => ed.stored, isDirty: () => ed.dirty, isValid: () => Boolean(ed.checked?.ok),
  });

  // ---------------------------------------------------------------- 編輯中的內容

  function message(text, kind = 'ok') { $('#st-msg').innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; }

  /** 打開一個策略。clean = true 代表內容跟存好的一樣 */
  function open(item, { clean = true, row = null, keep = true } = {}) {
    ed.open(item, { clean, row });
    $('#st-name').value = ed.name; editor.set(ed.text);
    $('#st-versions').hidden = true;
    share.close();
    message('');
    panel.set(ed.settings); check(); drawList(); drawTitle();
    if (keep) ed.keep();
  }
  const okToLeave = () => ed.safeToLeave || confirm('目前的修改還沒儲存，要放棄嗎？');

  function check() {
    const { switched, narrowed } = ed.check();
    if (narrowed) panel.set(ed.settings);
    if (switched) { panel.setKind(ed.pine); $('#ref-q').value = ''; drawRef(); }   // 右邊的速查和回測設定跟著換
    clearTimeout(deep);
    if (ed.pine && ed.checked.ok) deep = setTimeout(async () => { if (await ed.checkDeep()) showCheck(); }, 600);
    showCheck();
    return ed.checked.ok;
  }
  function showCheck() {
    const checked = ed.checked;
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
    drawIndicators();
    share.sync();
  }
  $('#st-check').addEventListener('click', e => { const b = e.target.closest('[data-err]'); if (b) editor.jump(ed.checked.errors[+b.dataset.err]); });

  // ---------------------------------------------------------------- 我的策略

  function drawList() {
    const list = store.getState().list;
    $('#st-mine').innerHTML = list.map(s => `<li class="${s.id === ed.row?.id ? 'active' : ''}"><button data-hook="st-row" data-id="${esc(s.id)}">${esc(s.name)}<small>${kindOf(s.source) === 'indicator' ? '指標 · ' : isPine(s.source) ? 'Pine · ' : ''}v${esc(s.version)} · ${esc(time(s.updated_at))}</small></button></li>`).join('')
      || `<li class="empty">${store.getState().loading ? '讀取中…' : '還沒有存過策略'}</li>`;
  }
  function drawTitle() {
    const row = ed.stored, d = ed.dirty;
    $('#st-save').textContent = !row ? '儲存' : d ? '儲存修改' : '已儲存';
    $('#st-save').disabled = Boolean(row) && !d;
    $('#st-del').hidden = $('#st-ver').hidden = !row;
    const kind = row && kindOf(row.source), signal = kind === 'indicator' && ed.checked?.pine?.signal;      // 指標沒有買賣，不能模擬；有寫 alertcondition 才能設警示
    $('#st-sim').hidden = !row || kind === 'indicator'; $('#st-alert').hidden = !row || (kind === 'indicator' && !signal); $('#st-chart').hidden = $('#st-use').hidden = kind !== 'indicator';
    $('.st-tools').hidden = kindOf(ed.source) === 'indicator';
    if (kind === 'indicator') $('#st-chart').href = `#/chart/${encodeURIComponent(ed.settings.code)}?ind=${encodeURIComponent(row.id)}`;
    if (row) $('#st-sim').href = `#/paper/test?s=${encodeURIComponent(`mine:${row.id}`)}`;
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
    const ex = ALL_EXAMPLES[+b.dataset.ex];
    open(ed.example(ex));
    message(`${ex.note} 這是語法範例，不是推薦。`, 'info');
  });
  $('#st-new').onclick = () => { if (okToLeave()) { open({ name: '', source: BLANK, settings: ed.settings }); $('#st-name').focus(); } };
  $('#st-new-pine').onclick = () => { if (okToLeave()) { open({ name: '', source: PINE_BLANK, settings: { ...ed.settings, universe: 'single' } }); message('把 TradingView 的 Pine Script 整份貼上來取代這段範例就可以了。', 'info'); $('#st-name').focus(); } };
  $('#st-name').addEventListener('input', e => { ed.edit({ name: e.target.value }); drawTitle(); });

  async function save() {
    const btn = $('#st-save');
    if (btn.disabled) return;
    const ok = check();
    btn.disabled = true;
    try {
      const row = await ed.save();
      $('#st-name').value = row.name;
      message(`已存「${row.name}」${store.getState().mode === 'cloud' ? '到你的帳號' : '在這台裝置'}${ok ? '' : '。語法還有錯，改好之前不能回測'}`);
      if (!$('#st-versions').hidden) drawVersions();
    } catch (err) { message(store.friendly(err), 'err'); }
    btn.disabled = false;
    drawTitle(); drawList();
  }
  $('#st-save').onclick = save;

  $('#st-del').onclick = async () => {
    if (!ed.row || !confirm(`刪除「${ed.row.name}」和它的所有舊版本？無法復原。`)) return;
    const { name, id } = ed.row;
    try {
      await store.remove(id);
      open({ name: '', source: BLANK, settings: ed.settings });
      message(`已刪除「${name}」`);
    } catch (err) { message(store.friendly(err), 'err'); }
  };

  $('#st-alert').onclick = () => { const row = ed.stored; if (row) strategyDialog({ id: row.id, name: row.name, signal: kindOf(row.source) === 'indicator' }, self.env.date); };

  async function drawVersions() {
    const box = $('#st-versions');
    box.hidden = false;
    box.innerHTML = '<p class="muted">讀取版本中…</p>';
    const id = ed.row?.id;
    try {
      const list = await store.versions(id);
      if (id !== ed.row?.id) return;
      box.innerHTML = `<div class="st-row"><div class="label">歷史版本（留最近 20 個舊版）</div><button class="icon-btn" data-close>關閉</button></div>
        <ul class="st-vers">${list.map((v, i) => `<li><button data-hook="st-version" data-v="${i}">v${esc(v.version)}<small>${esc(time(v.created_at))}${v.version === ed.row.version ? ' · 目前' : ''}</small></button></li>`).join('')}</ul>`;
      box.onclick = e => {
        if (e.target.closest('[data-close]')) { box.hidden = true; return; }
        const v = list[e.target.closest('[data-v]')?.dataset.v];
        if (!v || !okToLeave()) return;
        ed.useVersion(v);
        editor.set(ed.text); panel.set(ed.settings); check(); ed.keep(); drawTitle();
        message(v.version === ed.row.version ? '這是目前的版本' : `已把 v${v.version} 的內容放回編輯器。按「儲存修改」才會變成最新版。`, 'info');
      };
    } catch (err) { box.innerHTML = `<div class="msg err">${esc(store.friendly(err))}</div>`; }
  }
  $('#st-ver').onclick = () => { if ($('#st-versions').hidden) drawVersions(); else $('#st-versions').hidden = true; };

  // ---------------------------------------------------------------- 指標當條件

  /** 換掉整份策略，還沒存。可以按 Ctrl+Z 回到上一步 */
  function rewrite(source) { ed.source = source; editor.replace(ed.text); check(); ed.keep(); drawTitle(); }
  function drawIndicators() {
    drawUsed($('#st-used'), ed.source, { onError: t => message(t, 'err'), onSwap: (source, name) => { rewrite(source); message(`「${name}」換成新的內容了，按「儲存修改」才會存。`, 'info'); } });
  }
  async function useIndicator(want = null) {
    const before = ed.source, got = await pickIndicator(before, want);
    if (!got || ed.source !== before) return Boolean(got);      // 選的時候策略換掉了（登出），就不要寫進去
    rewrite(got.source);
    message(`已加到${got.side === 'buy' ? '買進' : '賣出'}：${got.text}${got.note ? `　${got.note}` : ''}`, got.note ? 'info' : 'ok');
    return true;
  }
  $('#st-ind').onclick = () => useIndicator();
  $('#st-use').onclick = () => { if (ed.row) self.openIndicator(ed.row.id); };

  // ---------------------------------------------------------------- 語法速查

  function drawRef() {
    const q = $('#ref-q').value.trim(), list = reference(q, ed.pine);
    const row = r => `<li>${r.use ? `<button data-hook="ref-insert" data-ins="${esc(r.use)}" title="點一下放進策略">${esc(r.name)}</button>` : `<code>${esc(r.name)}</code>`}<span>${esc(r.doc)}</span></li>`;
    const body = list.map(s => `<h4>${s.title}</h4><ul>${s.rows.map(row).join('')}</ul>`).join('') || '<p class="muted">沒有找到</p>';
    $('#ref').innerHTML = !ed.pine ? body : `${q ? '' : `<p class="muted small">${PINE_NOTE}</p>`}${body}<p class="muted small">用開源的 <a href="https://github.com/LuxAlgo/PineTS" target="_blank" rel="noopener">PineTS</a> 執行。Pine Script 和 TradingView 是 TradingView, Inc. 的商標，本站與 TradingView 沒有關係。</p>`;
  }
  $('#ref-q').addEventListener('input', drawRef);
  $('#ref').addEventListener('click', e => { const b = e.target.closest('[data-ins]'); if (b) editor.insert(b.dataset.ins); });

  // ---------------------------------------------------------------- 開始

  store.onChange(() => {
    // 登出或換人：把上一個人的策略從畫面上清掉
    if (ed.switchUser(account.getState().user?.id ?? null)) { open({ name: '', source: BLANK, settings: DEFAULTS }); panel.clear(); }
    ed.relink();
    openWaiting(); openUsing();
    drawList(); drawTitle(); drawSync(); drawIndicators();
  });
  window.addEventListener('beforeunload', e => { if (!root.hidden && ed.row && ed.dirty) e.preventDefault(); });

  const { item, clean } = ed.first();
  open(item, { clean, keep: clean });
  drawRef();
  store.start();
  ed.relink();
  drawList(); drawTitle(); drawSync();
  self.refresh = () => { panel.set(ed.settings); panel.recheck(); drawSync(); };
  /** 帳號裡的策略可能還沒讀完，先記著，清單來了再打開 */
  function openWaiting() {
    const s = waiting && store.getState().list.find(x => x.id === waiting);
    if (!s) return;
    waiting = null;
    if (ed.row?.id !== s.id && okToLeave()) open(s, { row: s });
  }
  self.openSaved = id => { waiting = id; openWaiting(); };
  /** 開一個新的策略，先選好這個指標。自己的指標可能還沒讀完，清單來了再打開 */
  async function openUsing() {
    const st = store.getState(), id = using; if (!id || st.loading) return;
    using = null;
    if (!okToLeave()) return;
    const back = { name: ed.name, source: ed.source, settings: ed.settings }, was = ed.row, clean = !ed.dirty;
    open({ name: '', source: FROM_INDICATOR, settings: ed.settings }, { keep: false });
    if (await useIndicator(id)) $('#st-name').focus(); else open(back, { row: was, clean });      // 取消：回到剛剛的策略
  }
  self.openIndicator = id => { using = id; openUsing(); };
  /** 從公開策略複製過來：放進編輯器，按儲存才會存 */
  self.openCopy = (item, note = '已複製到編輯器，可以自由修改。按「儲存」就會變成你自己的策略，不會影響原作者。') => {
    if (!okToLeave()) return false;
    open({ ...item, settings: { ...ed.settings, ...item.settings } });
    message(note, 'info');
    return true;
  };
  return self;
}
