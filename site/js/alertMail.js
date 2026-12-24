// 警示寄信的開關，和信裡「確認信箱」「停止寄信」兩個連結打開的頁面。
// 真正寄信的是 mailer/send.py（每晚在 GitHub Actions 跑），資料表和權限在 supabase/migrations/005_alert_mail.sql。
// 站長還沒跑那份 SQL，或還沒開放時，開關不會出現。
import * as account from './account.js';
import * as userdata from './userdata.js';
import { esc } from './screener.js';

let cache = null;   // { uid, status, at }
const uid = () => account.getState().user?.id || '';
const day = t => new Date(t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

async function load(force = false) {
  const id = uid();
  if (!force && cache?.uid === id && Date.now() - cache.at < 60000) return cache.status;
  let status = null;
  try { status = await account.mail.status(); } catch { /* 還沒跑 SQL 或連不上：當作沒有這個功能 */ }
  if (uid() === id) cache = { uid: id, status, at: Date.now() };
  return status;
}

/** 開關下面那句話。純函式，方便測試。 */
export function mailText(s) {
  if (!s.on) return '每個交易日晚上最多一封，列出當天符合的警示。沒有符合就不寄。';
  if (s.confirmed) return `寄到 ${s.email}。每個交易日晚上最多一封，沒有符合就不寄。`;
  if (s.confirm_sent) return `確認信已經寄到 ${s.email}，按過信裡的連結才會開始寄。找不到的話，看看垃圾郵件。`;
  return `下一次寄信時，會先寄一封確認信到 ${s.email}。按過信裡的連結，才會開始寄警示。`;
}

function draw(el, s) {
  if (!el.isConnected) return;
  if (!s?.available) { el.innerHTML = ''; return; }
  let body;
  if (!s.email) body = '<p class="muted">登入後，可以每晚收一封信，列出當天符合的警示。</p><a class="btn" href="#/account">登入</a>';
  else if (userdata.syncStatus('alerts') !== 'cloud') body = '<p class="muted">警示還沒存進你的帳號，所以還不能寄信。請重新整理再試一次。</p>';
  else {
    const a = s.admin;
    body = `<label class="mail-row"><span class="switch"><input type="checkbox" id="mail-on" data-hook="mail-switch" ${s.on ? 'checked' : ''}><i></i></span><b>每晚寄信給我</b></label>
      <p class="muted small">${esc(mailText(s))}${s.on && s.last_sent ? `上次寄信：${esc(day(s.last_sent))}。` : ''}</p><div class="form-msg" role="alert"></div>
      ${a ? `<p class="muted small mail-admin">管理員：${a.key ? (a.last_run ? `寄信程式上次執行 ${esc(day(a.last_run))}` : '寄信程式還沒跑過') : '還沒產生寄信金鑰'}，${a.open ? '已開放給所有會員' : '目前只有管理員能用'}。${a.members} 人打開，今天寄了 ${a.sent_today}／${a.cap} 封。</p>` : ''}`;
  }
  el.innerHTML = `<div class="card"><h3>寄信通知</h3>${body}</div>`;
  const box = el.querySelector('#mail-on');
  if (box) box.onchange = async () => {
    box.disabled = true;
    try { await userdata.flush(); await account.mail.set(box.checked); draw(el, await load(true)); }
    catch (err) { box.checked = !box.checked; box.disabled = false; el.querySelector('.form-msg').innerHTML = `<div class="msg err">${esc(account.friendlyError(err))}</div>`; }
  };
}

export async function renderMailCard(el) {
  if (!account.configured()) return;
  if (cache?.uid === uid()) draw(el, cache.status);     // 先畫手上有的，畫面才不會跳
  if (account.getState().ready) draw(el, await load());
}

const PAGES = {
  'mail-on': { title: '開始收警示信', ask: '按下面的按鈕，之後每個交易日晚上最多寄一封，列出當天符合的警示。', button: '開始收信',
    ok: '好了，下一次有警示符合時就會寄信給你。', bad: '這個連結已經用過，或是過期了。請到「警示」頁看目前的狀態。', call: t => account.mail.confirm(t) },
  'mail-off': { title: '停止警示信', ask: '按下面的按鈕，我們就不再寄警示信給你。網站上的警示會留著。', button: '停止寄信',
    ok: '已經停止寄信。想再收的話，到「警示」頁打開就好。', bad: '找不到這個連結。請從最近一封信打開，或到「警示」頁關掉。', call: t => account.mail.off(t) },
};
export const isMailPage = h => Object.hasOwn(PAGES, h.slice(2).split('?')[0]);

/** 要按按鈕才會生效：有些信箱會自動先打開信裡的連結做安全檢查，不能因此就幫人關掉或打開。 */
export function renderMailPage(root, hash) {
  const [name, query = ''] = hash.slice(2).split('?'), p = PAGES[name], token = new URLSearchParams(query).get('t') || '';
  const valid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token);
  root.innerHTML = `<div class="wrap narrow"><div class="card"><h2>${p.title}</h2><div id="mp-body" data-hook="mail-page" data-state="ask">${valid
    ? `<p>${p.ask}</p><button class="btn primary" data-hook="mail-page-go">${p.button}</button><div class="form-msg" role="alert"></div>` : `<p>${p.bad}</p><a class="btn" href="#/alerts">到警示頁</a>`}</div></div></div>`;
  const b = root.querySelector('button'); if (!b) return;
  b.onclick = async () => {
    b.disabled = true;
    try {
      const ok = await p.call(token); cache = null;
      root.querySelector('#mp-body').dataset.state = ok ? 'done' : 'bad'; root.querySelector('#mp-body').innerHTML = `<p>${ok ? p.ok : p.bad}</p><a class="btn" href="#/alerts">到警示頁</a>`;
    } catch (err) { b.disabled = false; root.querySelector('.form-msg').innerHTML = `<div class="msg err">${esc(account.friendlyError(err))}</div>`; }
  };
}
