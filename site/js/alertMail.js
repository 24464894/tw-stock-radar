// 警示寄信的開關，和信裡「確認信箱」「停止寄信」兩個連結打開的頁面。
// 真正寄信的是 mailer/send.py（每晚在 GitHub Actions 跑），資料表和權限在 supabase/migrations/005_alert_mail.sql 和 007_mail_strategies.sql。
// 站長還沒跑那份 SQL，或還沒開放時，開關不會出現。畫面在 ui/alertMailView.js。
import * as account from './account.js';
import * as userdata from './userdata.js';

let cache = null;   // { uid, status, at }
const uid = () => account.getState().user?.id || '';

export async function load(force = false) {
  const id = uid();
  if (!force && cache?.uid === id && Date.now() - cache.at < 60000) return cache.status;
  let status = null;
  try { status = await account.mail.status(); } catch { /* 還沒跑 SQL 或連不上：當作沒有這個功能 */ }
  if (uid() === id) cache = { uid: id, status, at: Date.now() };
  return status;
}

/** 策略警示寄不寄，要讓人知道寄信程式會讀策略的內容 */
export const scriptText = s => (s.scripts ? '設了警示的策略和指標，寄信程式每晚會讀它的內容來檢查，一晚最多 10 個。' : '策略和指標的警示還不會寄，只在打開網站時檢查。');
/** 開關下面那句話。純函式，方便測試。 */
export function mailText(s) {
  if (!s.on) return '每個交易日晚上最多一封，列出當天符合的警示。沒有符合就不寄。';
  if (s.confirmed) return `寄到 ${s.email}。每個交易日晚上最多一封，沒有符合就不寄。`;
  if (s.confirm_sent) return `確認信已經寄到 ${s.email}，打開信裡的網址、按「開始收信」，才會開始寄警示。收件匣找不到的話，看看垃圾信匣，並回報為非垃圾郵件。`;
  return `下一次寄信時，會先寄一封確認信到 ${s.email}。打開信裡的網址、按「開始收信」，才會開始寄警示。收件匣找不到的話，看看垃圾信匣。`;
}
/** 手上有的狀態；沒讀過就是 undefined */
export const known = () => (cache?.uid === uid() ? cache.status : undefined);
/** 策略和指標的警示會不會寄。站長跑過 007 那份 SQL 才會 */
export const mailsScripts = () => Boolean(known()?.scripts);
/** 警示已經存進帳號，寄信程式才看得到 */
export const synced = () => userdata.syncStatus('alerts') === 'cloud';
/** 打開或關掉每晚寄信，回傳新的狀態 */
export async function setMail(on) { await userdata.flush(); await account.mail.set(on); return load(true); }

const PAGES = {
  'mail-on': { title: '開始收警示信', ask: '按下面的按鈕，之後每個交易日晚上最多寄一封，列出當天符合的警示。', button: '開始收信',
    ok: '好了，下一次有警示符合時就會寄信給你。', bad: '這個連結已經用過，或是過期了。請到「警示」頁看目前的狀態。', call: t => account.mail.confirm(t) },
  'mail-off': { title: '停止警示信', ask: '按下面的按鈕，我們就不再寄警示信給你。網站上的警示會留著。', button: '停止寄信',
    ok: '已經停止寄信。想再收的話，到「警示」頁打開就好。', bad: '找不到這個連結。請從最近一封信打開，或到「警示」頁關掉。', call: t => account.mail.off(t) },
};
export const isMailPage = h => Object.hasOwn(PAGES, h.slice(2).split('?')[0]);

/** 信裡的連結 → { page 頁面文字, token, valid 連結格式對不對 } */
export function mailPage(hash) {
  const [name, query = ''] = hash.slice(2).split('?'), token = new URLSearchParams(query).get('t') || '';
  return { page: PAGES[name], token, valid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token) };
}
/** 按下信裡連結的按鈕。回傳有沒有成功 */
export async function answerMail(page, token) { const ok = await page.call(token); cache = null; return ok; }
