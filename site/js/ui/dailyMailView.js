// 每晚自選日報的開關，放在「警示」和「我的今天」兩頁。狀態和文字在 dailyMail.js。
import { load, known, setDaily, dailyText, count } from '../dailyMail.js';
import * as account from '../account.js';
import { esc } from './html.js';

const day = t => new Date(t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function draw(el, s) {
  if (!el.isConnected) return;
  if (!s?.available) { el.innerHTML = ''; return; }
  const a = s.admin;
  el.innerHTML = `<div class="card"><h3>每晚自選日報</h3>${s.email ? `<label class="mail-row"><span class="switch"><input type="checkbox" data-hook="daily-switch" ${s.on ? 'checked' : ''} ${s.full ? 'disabled' : ''}><i></i></span><b>每晚寄自選日報給我</b></label>
      <p class="muted small" data-hook="daily-say" data-n="${count()}">${esc(dailyText(s, count()))}${s.on && s.last_sent ? `上次寄信：${esc(day(s.last_sent))}。` : ''}</p>
      <p class="muted small">只整理盤後資料，不是買賣建議。打開後，寄信程式每晚會讀你的自選清單，不會讀持股。</p><div class="form-msg" role="alert"></div>
      ${a ? `<p class="muted small mail-admin">管理員：${a.taken} 人打開，最多 ${a.seats} 人。</p>` : ''}`
    : '<p class="muted">登入後，可以每個交易日晚上收一封信，整理你的自選股。</p><a class="btn" href="#/account">登入</a>'}</div>`;
  const box = el.querySelector('input');
  if (box) box.onchange = async () => {
    box.disabled = true;
    try { await setDaily(box.checked); redrawDailyCards(); }
    catch (err) { box.checked = !box.checked; box.disabled = false; el.querySelector('.form-msg').innerHTML = `<div class="msg err">${esc(account.friendlyError(err))}</div>`; }
  };
}

export async function renderDailyCard(el) {
  if (!el || !account.configured()) return;
  const now = known();
  if (now !== undefined) draw(el, now);     // 先畫手上有的，畫面才不會跳
  if (account.getState().ready) draw(el, await load());
}
/** 登入狀態變了，或在其中一頁按了開關：兩頁的都重畫 */
export const redrawDailyCards = () => { for (const el of document.querySelectorAll('[data-daily-card]')) renderDailyCard(el); };
