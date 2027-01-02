// 「我的帳號」和「管理後台」兩個頁面。登入、改密碼、刪帳號的動作在 account.js，會員管理在 admin.js。
import * as account from '../account.js';
import { adminStats, filterUsers, changeUser, canHide, hideTargets, setHidden } from '../admin.js';
import { getWatchlist, getScreens } from '../store.js';
import { getAll as getAlerts } from '../alerts.js';
import { release } from '../data.js';
import * as userdata from '../userdata.js';
import { admin as community } from '../communityApi.js';
import { SYNCED } from '../featureMap.js';
import { renderMap } from './featureMapView.js';
import { renderSiteMap } from './siteMapView.js';
import { esc } from './html.js';

const fmtTime = t => t ? new Date(t).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

function msg(el, text, kind = 'ok') {
  el.innerHTML = text ? `<div class="msg ${kind}" data-hook="msg-${kind}">${esc(text)}</div>` : '';
}

// 送出表單時鎖住按鈕、顯示錯誤
async function busy(form, fn) {
  const btns = form.querySelectorAll('button');
  btns.forEach(b => b.disabled = true);
  try { await fn(); } catch (err) { msg(form.querySelector('.form-msg'), account.friendlyError(err), 'err'); }
  finally { btns.forEach(b => b.disabled = false); }
}

// ---------------------------------------------------------------- 我的帳號

let authTab = 'login';

export function renderAccount(root) {
  const st = account.getState();
  let body;
  if (!account.configured()) body = notConfigured();
  else if (!st.ready) body = '<div class="card"><p class="muted">讀取帳號狀態中…</p></div>';
  else if (st.recovering && st.user) body = recoverForm();
  else if (!st.user) body = authForms();
  else { body = profilePage(st); authTab = 'login'; }   // 登出後回到登入分頁

  root.innerHTML = `<div class="wrap narrow">
    <div class="page-head"><div><h2>我的帳號</h2><p>登入後這些會跟著帳號走，換電腦、換手機都看得到：<span data-hook="account-synced">${SYNCED.join('、')}</span>。</p></div></div>
    ${st.error && account.configured() ? `<div class="msg err">${esc(st.error)}</div>` : ''}
    ${body}
  </div>`;
  bindAccount(root, st);
}

function notConfigured() {
  return `<div class="card">
    <h3>會員功能尚未開放</h3>
    <p class="muted">目前自選清單和選股條件存在這台裝置的瀏覽器裡，清除瀏覽器資料就會不見。</p>
    <div class="note">站長：會員功能用 Supabase 免費方案，設定步驟見 repo 的 README「會員帳號」一節。</div>
  </div>`;
}

function authForms() {
  const tab = (k, label) => `<button type="button" class="seg-btn ${authTab === k ? 'active' : ''}" data-tab="${k}" data-hook="account-tab-${k}">${label}</button>`;
  let form;
  if (authTab === 'signup') form = `
    <form id="f-signup" data-hook="form-signup" class="form">
      <label>顯示名稱（選填）<input name="name" maxlength="40" autocomplete="nickname"></label>
      <label>Email<input name="email" type="email" required autocomplete="email"></label>
      <label>密碼（至少 8 個字）<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>再輸入一次密碼<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn primary">註冊</button>
      <div class="form-msg"></div>
    </form>`;
  else if (authTab === 'forgot') form = `
    <form id="f-forgot" data-hook="form-forgot" class="form">
      <p class="muted">輸入註冊時的 Email，我們會寄一封重設密碼的信給你。</p>
      <label>Email<input name="email" type="email" required autocomplete="email"></label>
      <button class="btn primary">寄重設密碼信</button>
      <div class="form-msg"></div>
    </form>`;
  else form = `
    <form id="f-login" data-hook="form-login" class="form">
      <label>Email<input name="email" type="email" required autocomplete="email"></label>
      <label>密碼<input name="password" type="password" required autocomplete="current-password"></label>
      <button class="btn primary">登入</button>
      <button type="button" class="link-btn" data-tab="forgot" data-hook="account-tab-forgot">忘記密碼？</button>
      <div class="form-msg"></div>
    </form>`;
  return `<div class="card">
    <div class="seg-tabs">${tab('login', '登入')}${tab('signup', '註冊')}</div>
    ${form}
    <p class="muted small">還沒登入時，自選清單和條件存在這台裝置；第一次登入會自動帶進帳號。你在「我的持股」記的買賣也一樣，帶進帳號後別的會員看不到，但經營網站的人從資料庫後台看得到。</p>
  </div>`;
}

function recoverForm() {
  return `<div class="card">
    <h3>設定新密碼</h3>
    <form id="f-newpass" data-hook="form-newpass" class="form">
      <label>新密碼（至少 8 個字）<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>再輸入一次<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn primary">更新密碼</button>
      <div class="form-msg"></div>
    </form>
  </div>`;
}

function profilePage(st) {
  const p = st.profile;
  if (!p || p.disabled) {
    return `<div class="card"><h3>${esc(st.user.email)}</h3><button class="btn" id="signout" data-hook="sign-out">登出</button></div>`;
  }
  const wl = getWatchlist();
  const imported = st.imported
    ? `<div class="msg ok">已把這台裝置的${st.imported.importedCodes ? ` ${st.imported.importedCodes} 檔自選` : ''}${st.imported.importedCodes && st.imported.importedScreens ? '和' : ''}${st.imported.importedScreens ? ` ${st.imported.importedScreens} 組選股條件` : ''}存進帳號。</div>` : '';
  return `${imported}
    <div class="card">
      <h3>帳號資料 ${p.role === 'admin' ? '<span class="badge">管理員</span>' : ''}</h3>
      <dl class="kv">
        <dt>Email</dt><dd data-hook="account-email">${esc(st.user.email)}</dd>
        <dt>註冊時間</dt><dd>${fmtTime(p.created_at)}</dd>
        <dt>雲端資料</dt><dd>自選 ${wl ? wl.length : 0} 檔 · 選股條件 ${getScreens().length} 組 · 警示 ${getAlerts().length} 個 · 有畫線的股票 ${userdata.keys('drawings').length} 檔</dd>
      </dl>
      <form id="f-name" data-hook="form-name" class="form inline">
        <label>顯示名稱<input name="name" maxlength="40" value="${esc(p.display_name || '')}"></label>
        <button class="btn">儲存</button>
        <div class="form-msg"></div>
      </form>
      ${p.role === 'admin' ? '<p><a class="btn" href="#/admin" data-hook="open-admin">前往管理後台 →</a></p>' : ''}
    </div>
    <div class="card">
      <h3>變更密碼</h3>
      <form id="f-newpass" data-hook="form-newpass" class="form">
        <label>新密碼（至少 8 個字）<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
        <label>再輸入一次<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label>
        <button class="btn">更新密碼</button>
        <div class="form-msg"></div>
      </form>
    </div>
    <div class="card">
      <h3>登出與刪除帳號</h3>
      <div class="toolbar"><button class="btn" id="signout" data-hook="sign-out">登出</button></div>
      <form id="f-delete" data-hook="form-delete" class="form danger-zone">
        <p class="muted">刪除帳號會一起刪掉雲端的${SYNCED.join('、')}，還有你在交流區的貼文和留言，無法復原。確定的話請輸入「刪除」。</p>
        <label>確認<input name="confirm" autocomplete="off" placeholder="刪除"></label>
        <button class="btn danger">刪除我的帳號</button>
        <div class="form-msg"></div>
      </form>
    </div>`;
}

function bindAccount(root, st) {
  const $ = sel => root.querySelector(sel);
  root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { authTab = b.dataset.tab; renderAccount(root); });
  const login = $('#f-login');
  if (login) login.onsubmit = e => {
    e.preventDefault();
    busy(login, async () => { await account.signIn(login.email.value.trim(), login.password.value); location.hash = '#/account'; });
  };
  const signup = $('#f-signup');
  if (signup) signup.onsubmit = e => {
    e.preventDefault();
    busy(signup, async () => {
      account.checkNewPassword(signup.password.value, signup.password2.value);
      const loggedIn = await account.signUp(signup.email.value.trim(), signup.password.value, signup.name.value.trim());
      if (!loggedIn) msg(signup.querySelector('.form-msg'), '註冊成功！請到信箱點確認信裡的連結，完成後就能登入。（沒收到的話看一下垃圾郵件）');
    });
  };
  const forgot = $('#f-forgot');
  if (forgot) forgot.onsubmit = e => {
    e.preventDefault();
    busy(forgot, async () => {
      await account.sendPasswordReset(forgot.email.value.trim());
      msg(forgot.querySelector('.form-msg'), '如果這個 Email 有註冊，重設密碼的信已經寄出了，請到信箱點連結。');
    });
  };
  const newpass = $('#f-newpass');
  if (newpass) newpass.onsubmit = e => {
    e.preventDefault();
    busy(newpass, async () => {
      account.checkNewPassword(newpass.password.value, newpass.password2.value);
      await account.updatePassword(newpass.password.value);
      newpass.reset();
      msg(newpass.querySelector('.form-msg'), '密碼已更新。');
    });
  };
  const nameForm = $('#f-name');
  if (nameForm) nameForm.onsubmit = e => {
    e.preventDefault();
    busy(nameForm, async () => { await account.updateDisplayName(nameForm.name.value); });
  };
  const del = $('#f-delete');
  if (del) del.onsubmit = e => {
    e.preventDefault();
    busy(del, async () => {
      await account.deleteMyAccount(del.confirm.value);
      location.hash = '#/';
    });
  };
  const out = $('#signout');
  if (out) out.onclick = async () => { await account.signOut(); };
}

// ---------------------------------------------------------------- 管理後台

let users = null, filter = '', withHidden = false, loadError = null, adminTab = 'users';
const picked = new Set();      // 勾選了哪些會員

/** tab：'map' 是網站地圖和連動表，沒給是會員 */
export async function renderAdmin(root, { reload = false, tab = 'users' } = {}) {
  adminTab = tab;
  const st = account.getState();
  if (!account.configured() || !st.ready || !account.isAdmin()) {
    root.innerHTML = `<div class="wrap"><div class="page-head"><div><h2>管理後台</h2></div></div>
      <div class="card"><p class="muted">${!account.configured() ? '會員功能尚未開放。' : !st.ready ? '讀取帳號狀態中…' : '這一頁只有管理員能看。'}</p></div></div>`;
    return;
  }
  if (tab === 'map') { drawMapTab(root); return; }
  if (!users || reload) {
    root.innerHTML = '<div class="wrap"><div class="page-head"><div><h2>管理後台</h2><p>讀取會員列表中…</p></div></div></div>';
    try { users = await account.admin.listUsers(); loadError = null; for (const id of picked) if (!users.some(u => u.id === id)) picked.delete(id); } catch (err) { loadError = account.friendlyError(err); users = []; }
    if (adminTab !== 'users') return;            // 等會員列表的時候換到地圖了
  }
  drawAdmin(root);
}

const adminTabs = tab => `<nav class="seg-tabs adm-tabs" aria-label="管理分頁"><a class="seg-btn ${tab === 'users' ? 'active' : ''}" href="#/admin" data-hook="admin-tab-users">會員</a><a class="seg-btn ${tab === 'map' ? 'active' : ''}" href="#/admin/map" data-hook="admin-tab-map">網站地圖</a></nav>`;
function drawMapTab(root) {
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div><h2>管理後台</h2><p>網站有哪些功能、怎麼分群、互相怎麼連。</p></div>${adminTabs('map')}</div><div id="adm-map"></div></div>`;
  const at = root.querySelector('#adm-map');
  renderSiteMap(at); renderMap(at, release);
}

function drawAdmin(root) {
  const me = account.getState().user.id;
  const s = adminStats(users);
  const hide = canHide(users), rows = filterUsers(users, filter, withHidden);
  const can = u => hide && u.id !== me && u.role !== 'admin';
  root.innerHTML = `<div class="wrap">
    <div class="page-head">
      <div><h2>管理後台</h2><p>會員帳號管理。停用的帳號登入不了，也讀寫不到自己的資料；管理員看不到會員的自選清單、選股條件和策略內容。</p>${hide ? '<p>隱藏就是停用，再加上不列在這一頁、不算進人數。停用或隱藏的人，公開的策略和指標、交流區的貼文和留言別人也看不到，恢復後會再出現。</p>' : ''}</div>
      ${adminTabs('users')}
    </div>
    <div class="toolbar adm-tools"><a class="btn" href="#/strategy/review" data-hook="admin-reports">公開策略檢舉</a><a class="btn" href="#/community/review" data-hook="admin-community">交流區檢舉<span id="adm-cm"></span></a><button class="btn" id="adm-reload" data-hook="admin-reload">重新整理</button></div>
    ${loadError ? `<div class="msg err">${esc(loadError)}</div>` : ''}
    <div class="stat-row">
      <div class="stat"><span>會員</span><b>${s.total}</b></div>
      <div class="stat"><span>近 7 天新註冊</span><b>${s.newWeek}</b></div>
      <div class="stat"><span>近 7 天有登入</span><b>${s.activeWeek}</b></div>
      <div class="stat"><span>管理員</span><b>${s.admins}</b></div>
      <div class="stat"><span>已停用</span><b>${s.disabled}</b></div>
    </div>
    <div class="card" style="padding:0">
      <div class="toolbar pad"><input id="adm-q" data-hook="admin-find" placeholder="搜尋 Email 或名稱" value="${esc(filter)}" style="width:240px"><span class="count">${rows.length} 筆</span>
        ${hide ? `<button class="btn" data-hide="1" data-hook="admin-hide"></button><button class="btn" data-hide="0" data-hook="admin-unhide"></button>
        <label class="check"><input type="checkbox" id="adm-hidden" data-hook="admin-show-hidden" ${withHidden ? 'checked' : ''}> 顯示已隱藏（${s.hidden}）</label>` : loadError ? '' : '<span class="muted small" data-hook="admin-hide-off">要隱藏會員，請先到 Supabase 執行 009_hide_members.sql</span>'}<span id="adm-msg"></span></div>
      <div class="table-wrap"><table class="grid users">
        <thead><tr>${hide ? '<th><input type="checkbox" id="adm-all" data-hook="admin-pick-all" aria-label="全選"></th>' : ''}<th>Email</th><th>名稱</th><th>角色</th><th>狀態</th><th>註冊</th><th>最後登入</th><th>自選</th><th>條件</th><th>操作</th></tr></thead>
        <tbody>${rows.map(u => `<tr data-hook="user-row" data-id="${esc(u.id)}">
          ${hide ? `<td>${can(u) ? `<input type="checkbox" data-pick data-hook="user-pick" aria-label="勾選 ${esc(u.email)}" ${picked.has(u.id) ? 'checked' : ''}>` : ''}</td>` : ''}<td>${esc(u.email)}${u.id === me ? ' <span class="muted">（你）</span>' : ''}</td>
          <td>${esc(u.display_name || '')}</td>
          <td>${u.role === 'admin' ? '<span class="badge">管理員</span>' : '會員'}</td>
          <td>${u.hidden ? '<span class="muted">已隱藏</span>' : u.disabled ? '<span class="up">已停用</span>' : '<span class="down">正常</span>'}</td>
          <td>${fmtTime(u.created_at)}</td><td>${fmtTime(u.last_sign_in_at)}</td>
          <td>${u.watch_count}</td><td>${u.screen_count}</td>
          <td class="actions">${u.id === me ? '<span class="muted">—</span>' : u.hidden ? `
            <button class="btn sm" data-act="unhide" data-hook="user-unhide">取消隱藏</button>
            <button class="btn sm danger" data-act="delete" data-hook="user-delete">刪除</button>` : `
            <button class="btn sm" data-act="role" data-hook="user-role">${u.role === 'admin' ? '取消管理員' : '設為管理員'}</button>
            <button class="btn sm" data-act="disable" data-hook="user-disable">${u.disabled ? '啟用' : '停用'}</button>${can(u) ? '\n            <button class="btn sm" data-act="hide" data-hook="user-hide">隱藏</button>' : ''}
            <button class="btn sm danger" data-act="delete" data-hook="user-delete">刪除</button>`}</td>
        </tr>`).join('') || '<tr><td colspan="10" class="muted">沒有符合的會員</td></tr>'}</tbody>
      </table></div>
    </div>
  </div>`;

  community.waiting().then(n => { const el = root.querySelector('#adm-cm'); if (el && n) el.innerHTML = `<i class="nav-n">${n}</i>`; });
  root.querySelector('#adm-reload').onclick = () => renderAdmin(root, { reload: true });
  const q = root.querySelector('#adm-q');
  q.oninput = () => { filter = q.value; drawAdmin(root); const n = root.querySelector('#adm-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  // 勾選和一次隱藏很多個
  const all = root.querySelector('#adm-all'), show = root.querySelector('#adm-hidden'), boxes = [...root.querySelectorAll('[data-pick]')];
  const shown = () => users.filter(u => rows.includes(u));                 // 只動畫面上看得到的，搜尋掉的不算
  const marks = () => {
    root.querySelectorAll('[data-hide]').forEach(b => {
      const n = hideTargets(shown(), picked, b.dataset.hide === '1', me).length;
      b.textContent = b.dataset.hide === '1' ? `隱藏勾選的（${n}）` : `取消隱藏（${n}）`; b.disabled = !n; b.hidden = b.dataset.hide === '0' && !n;
    });
    if (all) all.checked = boxes.length > 0 && boxes.every(b => b.checked);
  };
  const pick = (b, on) => { const id = b.closest('tr').dataset.id; b.checked = on; if (on) picked.add(id); else picked.delete(id); };
  const hideThem = async (list, value, btn) => {
    const who = list.length === 1 ? list[0].email : `${list.length} 個會員`;
    if (!confirm(value ? `隱藏 ${who}？對方會被停用，公開的策略、指標和交流區的貼文別人就看不到了。之後可以取消隱藏。` : `取消隱藏 ${who}？公開的策略、指標和交流區的貼文會再出現。`)) return;
    btn.disabled = true;
    try {
      const n = await setHidden(list, value); list.forEach(u => picked.delete(u.id));
      await renderAdmin(root, { reload: true });
      msg(root.querySelector('#adm-msg'), value ? `已隱藏 ${n} 個` : `已取消隱藏 ${n} 個`);
    } catch (err) { btn.disabled = false; msg(root.querySelector('#adm-msg'), account.friendlyError(err), 'err'); }
  };
  if (all) all.onchange = () => { const on = all.checked; boxes.forEach(b => pick(b, on)); marks(); };
  boxes.forEach(b => b.onchange = () => { pick(b, b.checked); marks(); });
  if (show) show.onchange = () => { withHidden = show.checked; drawAdmin(root); };
  root.querySelectorAll('[data-hide]').forEach(b => b.onclick = () => { const v = b.dataset.hide === '1'; hideThem(hideTargets(shown(), picked, v, me), v, b); });
  marks();

  root.querySelector('tbody').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const u = users.find(x => x.id === b.closest('tr').dataset.id); if (!u) return;
    const act = b.dataset.act;
    if (act === 'hide' || act === 'unhide') { hideThem([u], act === 'hide', b); return; }
    const ask = {
      role: u.role === 'admin' ? `取消 ${u.email} 的管理員權限？` : `把 ${u.email} 設為管理員？管理員可以停用、刪除其他會員。`,
      disable: u.disabled ? `重新啟用 ${u.email}？` : `停用 ${u.email}？對方會被登出，也無法再登入。`,
      delete: `永久刪除 ${u.email} 和這個帳號的所有資料？無法復原。`,
    }[act];
    if (!confirm(ask)) return;
    b.disabled = true;
    try {
      await changeUser(u, act);
      await renderAdmin(root, { reload: true });
    } catch (err) {
      b.disabled = false;
      msg(root.querySelector('#adm-msg'), account.friendlyError(err), 'err');
    }
  });
}
