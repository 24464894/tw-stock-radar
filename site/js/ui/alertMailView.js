// 警示寄信的開關，和信裡兩個連結打開的頁面。狀態和文字在 alertMail.js。
import { load, known, synced, setMail, mailText, scriptText, mailPage, answerMail } from '../alertMail.js';
import * as account from '../account.js';
import { esc } from './html.js';

const day = t => new Date(t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function draw(el, s) {
  if (!el.isConnected) return;
  if (!s?.available) { el.innerHTML = ''; return; }
  let body;
  if (!s.email) body = '<p class="muted">登入後，可以每晚收一封信，列出當天符合的警示。</p><a class="btn" href="#/account">登入</a>';
  else if (!synced()) body = '<p class="muted">警示還沒存進你的帳號，所以還不能寄信。請重新整理再試一次。</p>';
  else {
    const a = s.admin;
    body = `<label class="mail-row"><span class="switch"><input type="checkbox" id="mail-on" data-hook="mail-switch" ${s.on ? 'checked' : ''}><i></i></span><b>每晚寄信給我</b></label>
      <p class="muted small">${esc(mailText(s))}${s.on && s.last_sent ? `上次寄信：${esc(day(s.last_sent))}。` : ''}</p><p class="muted small" data-hook="mail-scripts">${scriptText(s)}</p><div class="form-msg" role="alert"></div>
      ${a ? `<p class="muted small mail-admin">管理員：${a.key ? (a.last_run ? `寄信程式上次執行 ${esc(day(a.last_run))}` : '寄信程式還沒跑過') : '還沒產生寄信金鑰'}，${a.open ? '已開放給所有會員' : '目前只有管理員能用'}。${a.members} 人打開，今天寄了 ${a.sent_today}／${a.cap} 封。</p>` : ''}`;
  }
  el.innerHTML = `<div class="card"><h3>寄信通知</h3>${body}</div>`;
  const box = el.querySelector('#mail-on');
  if (box) box.onchange = async () => {
    box.disabled = true;
    try { draw(el, await setMail(box.checked)); }
    catch (err) { box.checked = !box.checked; box.disabled = false; el.querySelector('.form-msg').innerHTML = `<div class="msg err">${esc(account.friendlyError(err))}</div>`; }
  };
}

export async function renderMailCard(el) {
  if (!account.configured()) return;
  const now = known();
  if (now !== undefined) draw(el, now);     // 先畫手上有的，畫面才不會跳
  if (account.getState().ready) draw(el, await load());
}

/** 要按按鈕才會生效：有些信箱會自動先打開信裡的連結做安全檢查，不能因此就幫人關掉或打開。 */
export function renderMailPage(root, hash) {
  const { page: p, token, daily, valid } = mailPage(hash);
  root.innerHTML = `<div class="wrap narrow"><div class="card"><h2>${p.title}</h2><div id="mp-body" data-hook="mail-page" data-state="ask">${valid
    ? `<p>${p.ask}</p><button class="btn primary" data-hook="mail-page-go">${p.button}</button><div class="form-msg" role="alert"></div>` : `<p>${p.bad}</p><a class="btn" href="#/alerts">到警示頁</a>`}</div></div></div>`;
  const b = root.querySelector('button'); if (!b) return;
  b.onclick = async () => {
    b.disabled = true;
    try {
      const ok = await answerMail(p, token, daily);
      root.querySelector('#mp-body').dataset.state = ok ? 'done' : 'bad'; root.querySelector('#mp-body').innerHTML = `<p>${ok ? p.ok : p.bad}</p><a class="btn" href="#/alerts">到警示頁</a>`;
    } catch (err) { b.disabled = false; root.querySelector('.form-msg').innerHTML = `<div class="msg err">${esc(account.friendlyError(err))}</div>`; }
  };
}
