// 會員帳號：登入、註冊、密碼、個人資料、管理員功能。後端用 Supabase（免費方案就夠用）。
// 設定在 config.js；沒設定時 configured() 是 false，網站照常運作。
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import * as store from './store.js';
import * as userdata from './userdata.js';
import { term, homeUrl, rememberLang } from './i18n.js';

let sb = null;
const state = { ready: false, user: null, profile: null, recovering: false, error: null, imported: null };
const listeners = new Set();
function notify() { for (const fn of listeners) fn(state); }

export function onAuthChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getState() { return state; }
/** 已登入的 Supabase client，給其他需要存雲端資料的功能用（權限一樣由資料庫把關） */
export function getClient() { return sb; }

/** 這把 key 是不是只能放在伺服器的秘密金鑰 (service_role / secret)？是的話拒用。 */
export function isSecretKey(key) {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  const part = key.split('.')[1];
  if (!part) return false;
  try {
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return json.role === 'service_role';
  } catch { return false; }
}

export function configured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY) && !isSecretKey(SUPABASE_ANON_KEY);
}

// Supabase 的英文錯誤翻成中文
export function friendlyError(err) {
  const code = err?.code || '';
  const msg = String(err?.message || err || '');
  const map = {
    invalid_credentials: '信箱或密碼不對',
    user_already_exists: '這個信箱已經註冊過了，請直接登入',
    email_exists: '這個信箱已經註冊過了，請直接登入',
    email_not_confirmed: '信箱還沒驗證，請先點確認信裡的連結',
    weak_password: '密碼不夠安全，請用更長、更複雜的密碼（至少 8 個字）',
    same_password: '新密碼不能和舊密碼一樣',
    over_email_send_rate_limit: '寄信太頻繁了，請過一陣子再試',
    over_request_rate_limit: '操作太頻繁了，請稍後再試',
    user_banned: '這個帳號已被停用，請聯絡站長',
    email_address_invalid: '信箱格式不對',
    signup_disabled: '目前沒有開放註冊',
  };
  if (map[code]) return map[code];
  if (/Invalid login credentials/i.test(msg)) return map.invalid_credentials;
  if (/already registered/i.test(msg)) return map.user_already_exists;
  if (/Email not confirmed/i.test(msg)) return map.email_not_confirmed;
  if (/rate limit/i.test(msg)) return map.over_request_rate_limit;
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return '連不上會員伺服器，請檢查網路後再試';
  if (/row-level security|permission denied/i.test(msg)) return '沒有權限（帳號可能已被停用）';
  return term(msg) || '發生錯誤';
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`載入 ${src} 失敗`));
    document.head.appendChild(s);
  });
}

function check({ data, error }) {
  if (error) throw error;
  return data;
}

// 給 store.js 用的雲端讀寫
function makeBackend(uid) {
  const cols = 'id, name, conds, market, updated_at';
  return {
    loadWatchlist: async () => check(await sb.from('watchlists').select('codes').eq('user_id', uid).maybeSingle())?.codes ?? null,
    saveWatchlist: async codes => { check(await sb.from('watchlists').upsert({ user_id: uid, codes })); },
    listScreens: async () => check(await sb.from('saved_screens').select(cols).order('updated_at', { ascending: false })),
    insertScreen: async d => check(await sb.from('saved_screens').insert(d).select(cols).single()),
    updateScreen: async (id, d) => check(await sb.from('saved_screens').update(d).eq('id', id).select(cols).single()),
    deleteScreen: async id => { check(await sb.from('saved_screens').delete().eq('id', id)); },
  };
}

// 給 userdata.js 用：畫線、版面、警示、模擬交易、我的持股 (supabase/migrations/002、004、006)
function makeDocsBackend(uid) {
  return {
    load: async kind => { const q = sb.from('user_docs').select('kind, key, data').eq('user_id', uid); return check(await (kind ? q.eq('kind', kind) : q).limit(1000)); },
    save: async (kind, key, data) => { check(await sb.from('user_docs').upsert({ user_id: uid, kind, key, data })); },
    remove: async (kind, key) => { check(await sb.from('user_docs').delete().eq('user_id', uid).eq('kind', kind).eq('key', key)); },
  };
}

let chain = Promise.resolve();   // 一次只處理一個登入狀態變化
async function applySession(session) {
  const user = session?.user || null;
  if (user?.id === state.user?.id && state.profile) { state.user = user; notify(); return; }
  state.user = user;
  state.profile = null;
  state.imported = null;
  if (!user) { store.detach(); userdata.detach(); state.error = null; notify(); return; }
  try {
    state.profile = check(await sb.from('profiles').select('id, email, display_name, role, disabled, created_at').eq('id', user.id).maybeSingle());
    if (!state.profile) throw new Error('找不到會員資料。站長可能還沒在 Supabase 執行 supabase/schema.sql。');
    if (state.profile.disabled) { store.detach(); userdata.detach(); state.error = '這個帳號已被停用，請聯絡站長。'; }
    else {
      const r = await store.attach(makeBackend(user.id));
      if (r.importedCodes || r.importedScreens) state.imported = r;
      await userdata.attach(makeDocsBackend(user.id));   // 資料表還沒建也不會丟錯，會退回存在這台裝置
      state.error = null;
    }
  } catch (err) {
    store.detach(); userdata.detach();
    state.error = friendlyError(err);
  }
  notify();
}

let initDone; const started = new Promise(resolve => { initDone = resolve; });
export async function init() {
  if (!configured()) {
    if (SUPABASE_ANON_KEY && isSecretKey(SUPABASE_ANON_KEY)) {
      console.error('config.js 放的是 service_role / secret key，為了安全不會使用。請換成 anon (publishable) key，並到 Supabase 重新產生 secret key。');
    }
    state.ready = true; initDone();
    notify();
    return;
  }
  try {
    if (!window.supabase) await loadScript(new URL('../vendor/supabase.js', import.meta.url).href);
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    let firstDone;
    const first = new Promise(resolve => { firstDone = resolve; setTimeout(resolve, 10000); });
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { state.recovering = true; location.hash = '#/account'; }
      // 回呼裡不能直接 await Supabase 呼叫（會卡住），排到下一輪做
      setTimeout(() => {
        chain = chain.then(() => applySession(session));
        if (event === 'INITIAL_SESSION') chain.then(firstDone);
      }, 0);
    });
    await first;
  } catch (err) {
    state.error = friendlyError(err);
  }
  // 信件連結回來時網址會帶 ?code=...，處理完就拿掉
  const url = new URL(location.href);
  if (url.searchParams.has('code')) {
    url.searchParams.delete('code');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  state.ready = true; initDone();
  notify();
}

function redirectTo() { rememberLang(); return homeUrl(); }   // 信裡的連結都開網站首頁，再換成現在用的語言

export async function signIn(email, password) {
  check(await sb.auth.signInWithPassword({ email, password }));
}

/** 回傳 true = 已經登入；false = 要去收確認信 */
export async function signUp(email, password, displayName) {
  const data = check(await sb.auth.signUp({
    email, password, options: { data: { display_name: displayName || null }, emailRedirectTo: redirectTo() },
  }));
  return Boolean(data.session);
}

export async function signOut() {
  await userdata.flush();
  await sb.auth.signOut();
  state.recovering = false;
}

export async function sendPasswordReset(email) {
  check(await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() }));
}

export function checkNewPassword(a, b) {
  if (a !== b) throw new Error('兩次輸入的密碼不一樣');
  if (a.length < 8) throw new Error('密碼至少要 8 個字');
}

export async function updatePassword(password) {
  check(await sb.auth.updateUser({ password }));
  state.recovering = false;
  notify();
}

export async function updateDisplayName(name) {
  name = String(name || '').trim().slice(0, 40) || null;
  check(await sb.from('profiles').update({ display_name: name }).eq('id', state.user.id));
  state.profile = { ...state.profile, display_name: name };
  notify();
}

/** typed：使用者在確認欄打的字，要是「刪除」才會動手 */
export async function deleteMyAccount(typed) {
  if (String(typed).trim().toUpperCase() !== '刪除') throw new Error('請在確認欄輸入「刪除」兩個字');
  check(await sb.rpc('delete_my_account'));
  await sb.auth.signOut({ scope: 'local' });
}

// 警示寄信 (supabase/migrations/005_alert_mail.sql)。confirm / off 是信裡的連結用的，不用登入
async function call(name, args) {
  await started;
  if (!sb) throw new Error('連不上會員伺服器，請稍後再試');
  return check(await sb.rpc(name, args));
}
export const mail = {
  status: () => call('mail_status'), set: on => call('mail_set', { p_on: on }),
  confirm: token => call('mail_confirm', { p_token: token }), off: token => call('mail_off', { p_token: token }),
};

/** 每晚自選日報 (supabase/migrations/012_daily_mail.sql)，跟上面那四個一樣的用法 */
export const dailyMail = {
  status: () => call('mail_daily_status'), set: on => call('mail_daily_set', { p_on: on }),
  confirm: token => call('mail_daily_confirm', { p_token: token }), off: token => call('mail_daily_off', { p_token: token }),
};

export function isAdmin() { return state.profile?.role === 'admin' && !state.profile.disabled; }

export const admin = {
  listUsers: async () => check(await sb.rpc('admin_list_users')),
  setRole: async (target, role) => { check(await sb.rpc('admin_set_role', { target, new_role: role })); },
  setDisabled: async (target, value) => { check(await sb.rpc('admin_set_disabled', { target, value })); },
  setHidden: async (targets, value) => check(await sb.rpc('admin_set_hidden', { targets, value })),
  deleteUser: async target => { check(await sb.rpc('admin_delete_user', { target })); },
};
