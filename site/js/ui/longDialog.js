// 「完整歷史」：接上自己的 FinMind token、說明、關掉、移除。線圖、財報、季節性、回測、美股、資料頁共用。
import { dialog, toast } from './widgets.js';
import * as longHistory from '../longHistory.js';
import { tokenState } from '../finmindToken.js';

const link = (url, t) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${t}</a>`;
/** FinMind 要求的來源標示，用到它的資料的地方都放這一段 */
export const finmindCredit = () => `<span data-hook="finmind-credit">${longHistory.CREDIT}</span>`;

const USES = '<li>看一檔台股用 6 次查詢（股價、法人、融資融券，和三種除權息參考價），財報頁再用 4 次，美股一檔用 1 次。看過的 6 小時內不用再查。FinMind 寫免費會員每小時 600 次。</li>';
const SAFE = `<li>token 只放在你的瀏覽器，查詢時直接送給 FinMind。尋牛收不到，也不會跟著帳號、匯出檔或分享的策略出去。</li>
    <li>瀏覽器查詢時，token 會寫在送給 FinMind 的網址裡，所以請不要把開發者工具的網路紀錄或 HAR 檔給別人。同一個瀏覽器的外掛也可能讀得到。</li>
    <li>懷疑 token 外流，就到 FinMind 的使用者資訊頁更新，舊的會馬上失效。</li>
    <li>查到的資料只給你自己看，請不要轉給別人。${link(longHistory.TERMS, '看 FinMind 的條款')}</li>`;

/** 接上 token。回傳有沒有接上 */
async function askToken() {
  const yes = await dialog({ title: '接上你的 FinMind token', ok: '接上',
    body: `<p>接上後，線圖、財報、季節性、回測、持股和美股都看得到多年歷史。資料由 FinMind 提供，免費註冊就有 token。</p>
      <ol class="tk-steps"><li>到 ${link(longHistory.SIGN_UP, 'FinMind 註冊')}，並到信箱完成驗證。</li><li>登入後，在${link(longHistory.MY_TOKEN, '使用者資訊頁')}複製 API token。</li><li>貼在下面。</li></ol>
      <input type="password" name="token" class="tk-input" data-hook="fm-token" autocomplete="off" spellcheck="false" placeholder="貼上 FinMind token" aria-label="FinMind token">
      <label class="check"><input type="checkbox" name="keep" data-hook="fm-keep" checked> 記在這個瀏覽器（共用電腦請取消勾選）</label>
      <details class="small tk-more"><summary>token 放在哪裡、有什麼限制</summary><ul class="muted">${SAFE}${USES}</ul></details>`,
    collect: async f => {
      const ok = f.querySelector('[data-hook=dialog-ok]'), msg = f.querySelector('.dlg-msg');
      ok.disabled = true; msg.textContent = '正在跟 FinMind 確認…';
      try { await longHistory.connect(f.token.value, f.keep.checked); } finally { ok.disabled = false; }
      return true;
    } });
  if (yes) toast('接上 FinMind 了');
  return Boolean(yes);
}

/** 還沒接就請使用者接，接了但關掉的直接打開。change：已經有 token，但要換一個。回傳現在能不能查 */
export async function askLong({ change = false } = {}) {
  if (change || !longHistory.hasToken()) return askToken();
  await longHistory.setOn(true);
  return true;
}
/** 按鈕要寫什麼 */
export const openLabel = () => (longHistory.hasToken() ? '打開完整歷史' : '接上 FinMind token');

/** 已經接上的人看說明，也可以從這裡關掉、換 token、移除。回傳有沒有變（要重畫） */
export async function aboutLong() {
  let act = null;
  const act1 = (k, t, hook) => `<button type="button" class="btn" data-act="${k}" data-hook="${hook}">${t}</button>`;
  await dialog({ title: '多年歷史從哪裡來', ok: '知道了',
    body: `<p>你看哪一檔，瀏覽器就用你的 token 直接向 FinMind 查那一檔。${finmindCredit()}。</p>
      <p data-hook="fm-state" data-state="${tokenState()}">${tokenState() === 'device' ? 'token 記在這個瀏覽器裡。' : 'token 只用到關掉這個分頁。'}</p>
      <ul class="muted small">${SAFE}${USES}</ul>
      <div class="tk-acts">${act1('off', '先關掉完整歷史', 'long-off')}${act1('change', '換一個 token', 'fm-change')}${act1('drop', '移除 token', 'fm-remove')}</div>`,
    onReady: (d, done) => { d.querySelector('[data-hook=dialog-cancel]').remove(); d.querySelector('.tk-acts').onclick = e => { act = e.target.dataset.act || null; if (act) done(null); }; } });
  if (act === 'off') { await longHistory.setOn(false); toast('已關掉完整歷史'); return true; }
  if (act === 'drop') { await longHistory.disconnect(); toast('token 移除了，暫存的歷史也清掉了'); return true; }
  return act === 'change' ? askToken() : false;
}
