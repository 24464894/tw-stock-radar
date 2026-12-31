// 公開策略的畫面：清單、單一策略、作者的「公開」面板、管理員處理檢舉。
// 名稱、說明、作者、策略內容都是別人寫的，放進網頁前一律用 esc() 處理，網址也不會變成可以點的連結。
import { esc } from '../html.js';
import * as account from '../../account.js';
import { highlight } from './editor.js';
import { createRunPanel } from './runPanel.js';
import { isPine } from '../../strategy/compileAny.js';
import * as api from '../../strategy/shared.js';
import { isIndicator, adopt } from '../../indicator/list.js';

const day = t => new Date(t).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
const DISCLAIMER = '公開策略是會員自己寫的規則，沒有經過審核，也不是買賣建議。過去的回測結果不保證未來。', IND_DISCLAIMER = '公開指標是會員自己寫的程式，沒有經過審核，也不是買賣建議。';

// 換頁很快時，舊的回應晚到不要蓋掉新的畫面
let turn = 0;

// ---------------------------------------------------------------- 清單

let search = '', page = 0, last = null;
// 還沒有人公開時，說怎麼讓自己的出現在這裡
const EMPTY = {
  strategy: '還沒有人公開策略。登入後寫好自己的策略並儲存，按「公開」就會出現在這裡。<a href="#/strategy">寫策略</a>',
  indicator: '還沒有人公開指標。登入後在線圖旁邊寫好指標並儲存，按「更多」、「到策略頁」，再按「公開」，就會出現在這裡。<a href="#/chart?ind=new" data-hook="shared-write">寫指標</a>',
};

/** kind：'strategy' 只列策略，'indicator' 只列指標 */
export async function renderBrowse(root, kind) {
  const my = ++turn, ind = kind === 'indicator';
  if (kind !== last) { last = kind; search = ''; page = 0; }
  root.innerHTML = `<div class="note st-note">${ind ? IND_DISCLAIMER : DISCLAIMER}</div>
    <form class="toolbar sh-search"><input id="sh-q" data-hook="shared-find" maxlength="40" placeholder="搜尋名稱或說明" aria-label="${ind ? '搜尋公開指標' : '搜尋公開策略'}" value="${esc(search)}"><button class="btn">搜尋</button></form>
    <div id="sh-list"><p class="muted">讀取中…</p></div>`;
  root.querySelector('form').onsubmit = e => { e.preventDefault(); search = root.querySelector('#sh-q').value.trim(); page = 0; load(); };
  async function load() {
    const box = root.querySelector('#sh-list');
    try {
      const { rows, more, capped } = await api.listKind(kind, search, page);
      if (my !== turn) return;
      box.innerHTML = rows.length ? `<div class="sh-grid">${rows.map(s => `<a data-hook="shared-card" class="card sh-card" href="#/strategy/public/${esc(s.id)}">
          <h3>${esc(s.name)}${s.mine ? '<span class="badge">我的</span>' : ''}</h3>
          <p>${esc(s.description) || '<span class="muted">作者沒有寫說明</span>'}</p>
          <small><bdi>${esc(s.author)}</bdi> · ${esc(day(s.updated_at))}</small></a>`).join('')}</div>
        <div class="toolbar">${page > 0 ? '<button class="btn" data-go="-1">上一頁</button>' : ''}${more ? '<button class="btn" data-go="1">下一頁</button>' : ''}</div>${capped && !more ? `<p class="muted small">只找了最新公開的 ${capped} 個，要找更早的請用搜尋。</p>` : ''}`
        : `<div class="card" data-hook="shared-empty"><p class="muted">${search ? (ind ? '沒有符合的公開指標。' : '沒有符合的公開策略。') : page ? '沒有更多了。' : EMPTY[kind]}</p></div>`;
      box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { page += +b.dataset.go; load(); });
    } catch (err) {
      if (my === turn) box.innerHTML = `<div class="card"><p class="muted">${esc(api.friendly(err))}</p></div>`;
    }
  }
  await load();
}

// ---------------------------------------------------------------- 看一個公開策略

/** onKind(kind)：讀到內容，知道是策略還是指標了 */
export async function renderDetail(root, env, id, onCopy, onKind) {
  const my = ++turn;
  root.innerHTML = '<div class="card"><p class="muted">讀取中…</p></div>';
  let back = '<p><a href="#/strategy/public">← 回公開策略</a></p>';
  let s;
  try { s = await api.get(id); } catch (err) {
    if (my === turn) root.innerHTML = `${back}<div class="card"><p class="muted">${esc(api.friendly(err))}</p></div>`;
    return;
  }
  if (my !== turn) return;
  if (!s) { root.innerHTML = `${back}<div class="card"><h3>找不到這個策略</h3><p class="muted">作者可能已經取消公開，或被下架了。</p></div>`; return; }
  const c = s.checked, plots = c.ok && isIndicator(s.source), admin = account.isAdmin();
  if (plots) back = '<p><a href="#/indicators" data-hook="shared-back">← 回公開指標</a></p>';
  onKind(plots ? 'indicator' : 'strategy');
  root.innerHTML = `${back}
    <div class="card">
      <div class="st-row"><h3 class="sh-title">${esc(s.name)}${isPine(s.source) ? '<span class="badge">Pine Script</span>' : ''}${plots ? '<span class="badge">指標</span>' : ''}</h3><span class="muted small"><bdi>${esc(s.author)}</bdi> · ${esc(day(s.updated_at))}</span></div>
      ${s.status === 'removed' ? '<div class="msg err">已下架，只有管理員看得到。</div>' : ''}
      ${s.status === 'hidden' ? '<div class="msg err" data-hook="shared-hidden">作者已停用或隱藏，別人看不到這一頁，只有管理員看得到。</div>' : ''}
      ${s.description ? `<p class="sh-desc">${esc(s.description)}</p>` : ''}
      <pre data-hook="shared-code" class="sh-code" tabindex="0" aria-label="策略內容">${highlight(s.source, c.errors)}</pre>
      ${c.ok ? c.warnings.map(w => `<div class="st-warn">⚠ ${esc(w)}</div>`).join('') : `<div class="msg err">這個策略目前的語法有錯，不能執行。第 ${c.errors[0].line} 行：${esc(c.errors[0].message)}</div>`}
      <div class="note">${plots ? IND_DISCLAIMER : DISCLAIMER}</div>
      <div id="sh-panel"></div>
      <div class="toolbar">
        ${plots ? '<button class="btn primary" id="sh-chart" data-hook="shared-chart">加到 K 線圖</button>' : ''}
        <button class="btn" id="sh-copy" data-hook="shared-copy">複製到我的策略</button>
        <button class="btn" id="sh-link">複製網址</button>
        ${s.mine ? '<span class="muted small">這是你公開的策略，要修改請到「我的策略」。</span>' : s.status === 'public' ? '<button class="link-btn" id="sh-report" data-hook="shared-report">檢舉</button>' : ''}
        ${admin && s.status === 'public' ? '<button class="btn danger" id="sh-remove" data-hook="shared-remove">下架</button>' : ''}
        <span id="sh-msg" class="muted" role="status"></span>
      </div>
      <form id="sh-report-form" data-hook="shared-report-form" class="form" hidden>
        <label>檢舉原因（站長會看到原因，不會看到是誰檢舉的）<input name="reason" maxlength="300" required placeholder="例如：廣告、拉群組、冒充別人"></label>
        <button class="btn">送出檢舉</button>
      </form>
    </div>
    <div id="sh-result"></div>`;
  const $ = q => root.querySelector(q), say = t => { const el = $('#sh-msg'); if (el) el.textContent = t; };      // 等伺服器的時候可能已經換頁
  if (c.ok) { const p = createRunPanel($('#sh-panel'), $('#sh-result'), { getEnv: () => env, getSource: () => s.source, getName: () => `${s.name}（${s.author}）` }); p.setKind(Boolean(c.pine)); p.set(s.settings); }
  $('#sh-copy').onclick = () => onCopy(api.copyOf(s));
  // 指標：複製一份成自己的，直接打開線圖看
  if (plots) $('#sh-chart').onclick = async () => {
    try { location.hash = `#/chart?ind=${encodeURIComponent(await adopt(api.copyOf(s)))}`; } catch (err) { say(err.message); }
  };
  $('#sh-link').onclick = async () => {
    try { await navigator.clipboard.writeText(api.linkOf(s.id)); say('網址已複製'); } catch { say(`網址：${api.linkOf(s.id)}`); }
  };
  const form = $('#sh-report-form'), rep = $('#sh-report');
  if (rep) rep.onclick = () => {
    if (!account.getState().user) { say('請先登入才能檢舉'); return; }
    form.hidden = !form.hidden;
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const b = form.querySelector('button'); b.disabled = true;
    try { await api.report(s.id, form.reason.value); form.hidden = true; say('已送出檢舉，謝謝'); } catch (err) { say(api.friendly(err)); }
    b.disabled = false;
  };
  const rm = $('#sh-remove');
  if (rm) rm.onclick = () => takedown(s, () => renderDetail(root, env, id, onCopy, onKind), say);
}

async function takedown(s, done, say) {
  const reason = prompt(`下架「${s.name}」。作者會看到這個原因：`, '');
  if (reason === null) return;
  try { await api.adminRemove(s.id, true, reason); done(); } catch (err) { say(api.friendly(err)); }
}

// ---------------------------------------------------------------- 作者：公開、更新、取消

/** 編輯器裡的「公開」按鈕和面板 */
export function sharePanel(btn, box, { getRow, isDirty, isValid }) {
  let shared = new Map(), loadedFor = null, busy = false;

  async function refresh() {
    try { shared = new Map((await api.mine()).map(s => [s.strategy_id, s])); } catch { shared = new Map(); }
    sync();
  }
  function sync() {
    const user = account.getState().user?.id ?? null;
    if (user !== loadedFor) { loadedFor = user; shared = new Map(); if (user) refresh(); }
    const row = getRow(), s = row && shared.get(row.id);
    btn.textContent = !s ? '公開' : s.status === 'removed' ? '已下架' : s.version < row.version ? '公開中（有新版）' : '公開中';
    const go = box.querySelector('#pb-go');
    if (go) go.disabled = busy || isDirty() || !isValid();
    const why = box.querySelector('#pb-why');
    if (why) why.textContent = isDirty() ? '有還沒儲存的修改，請先儲存。' : !isValid() ? '語法還有錯，改好才能公開。' : '';
  }
  function draw(msg = '') {
    const row = getRow(); if (!row) { box.hidden = true; return; }
    const s = shared.get(row.id), shown = api.authorName(account.getState().profile?.display_name);
    box.hidden = false;
    box.innerHTML = `<div data-hook="share-box" data-state="${s ? s.status : 'private'}" class="st-row"><div class="label">公開這個策略</div><button class="icon-btn" data-x>關閉</button></div>
      ${s?.status === 'removed' ? `<div class="msg err">這個策略已被管理員下架${s.removed_reason ? `，原因：${esc(s.removed_reason)}` : ''}。你自己的這份還在，只是不能公開。</div>` : `
      <p class="muted">任何人（沒登入也可以）都能看到名稱、說明和完整的策略內容，也能複製一份去改。會顯示作者「<b>${esc(shown)}</b>」，不會顯示 Email 和本金。名字可以到<a href="#/account">我的帳號</a>改。</p>
      <p class="muted">公開的是現在這一版。之後的修改要再按一次更新才會公開，也可以隨時取消，但別人已經複製走的收不回來。</p>
      <label class="pb-label">說明（最多 500 字，請寫規則的想法，不要寫保證獲利或叫人買賣）<textarea id="pb-desc" data-hook="share-desc" maxlength="500" rows="3">${esc(s?.description ?? '')}</textarea></label>
      <div class="toolbar"><button class="btn primary" id="pb-go" data-hook="share-go">${s ? '更新公開內容' : '確定公開'}</button>
        ${s ? `<a class="btn" href="#/strategy/public/${esc(s.id)}">看公開頁</a><button class="btn danger" id="pb-stop" data-hook="share-stop">取消公開</button>` : ''}
        <span id="pb-why" class="muted"></span></div>`}
      <div class="muted" role="status">${esc(msg)}</div>`;
    box.querySelector('[data-x]').onclick = () => { box.hidden = true; };
    const act = async (fn, okText) => {
      busy = true; sync();
      let text = okText;
      const desc = box.querySelector('#pb-desc')?.value;
      try { await fn(); await refresh(); } catch (err) { text = api.friendly(err); }
      busy = false;
      if (getRow()?.id !== row.id || box.hidden) return;
      draw(text);
      if (text !== okText && desc !== undefined && box.querySelector('#pb-desc')) box.querySelector('#pb-desc').value = desc;
    };
    const go = box.querySelector('#pb-go'), stop = box.querySelector('#pb-stop');
    if (go) go.onclick = () => act(() => api.publish(row.id, box.querySelector('#pb-desc').value), s ? '已更新公開內容' : '已公開');
    if (stop) stop.onclick = () => { if (confirm('取消公開？別人就看不到了。')) act(() => api.unpublish(row.id), '已取消公開'); };
    sync();
  }
  btn.onclick = () => { if (box.hidden) draw(); else box.hidden = true; };
  return { sync, close: () => { box.hidden = true; } };
}

// ---------------------------------------------------------------- 管理員：處理檢舉

export async function renderReview(root) {
  const my = ++turn;
  const st = account.getState();
  if (!st.ready || !account.isAdmin()) {
    root.innerHTML = `<div class="card"><p class="muted">${st.ready ? '這一頁只有管理員能看。' : '讀取帳號狀態中…'}</p></div>`;
    if (!st.ready) { const off = account.onAuthChange(s => { if (s.ready) { off(); if (my === turn) renderReview(root); } }); }
    return;
  }
  root.innerHTML = '<div class="card"><p class="muted">讀取中…</p></div>';
  let rows;
  try { rows = await api.adminList(); } catch (err) { if (my === turn) root.innerHTML = `<div class="card"><p class="muted">${esc(api.friendly(err))}</p></div>`; return; }
  if (my !== turn) return;
  root.innerHTML = `<div class="note st-note">這裡只有「被檢舉」和「已下架」的公開策略。會員沒有公開的策略，管理員看不到。</div><div id="rv-msg" class="muted" role="status"></div>
    ${rows.map(s => `<div class="card" data-id="${esc(s.id)}">
      <div class="st-row"><h3><a href="#/strategy/public/${esc(s.id)}">${esc(s.name)}</a></h3><span class="muted small"><bdi>${esc(s.author)}</bdi>（${esc(s.author_email)}）</span></div>
      <p>${s.status === 'removed' ? `<span class="up">已下架</span>${s.removed_reason ? `：${esc(s.removed_reason)}` : ''}` : `被檢舉 ${s.report_count} 次`}</p>
      ${s.reasons?.length ? `<ul class="sh-desc">${s.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="toolbar">${s.status === 'removed' ? '<button class="btn" data-act="restore" data-hook="review-restore">恢復公開</button>' : '<button class="btn danger" data-act="remove" data-hook="review-remove">下架</button><button class="btn" data-act="dismiss" data-hook="review-dismiss">沒問題，清掉檢舉</button>'}</div>
    </div>`).join('') || '<div class="card"><p class="muted">目前沒有檢舉。</p></div>'}`;
  const say = t => { const el = root.querySelector('#rv-msg'); if (el) el.textContent = t; };
  root.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const s = rows.find(x => x.id === b.closest('[data-id]').dataset.id);
    if (b.dataset.act === 'remove') { takedown(s, () => renderReview(root), say); return; }
    try { await api.adminRemove(s.id, false); renderReview(root); } catch (err) { say(api.friendly(err)); }
  });
}
