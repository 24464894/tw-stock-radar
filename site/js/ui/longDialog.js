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

/**
 * 給第一次接的人看的教學，從註冊到確認成功。資料頁和視窗共用同一份，要改就改這裡。
 * FinMind 的欄位和按鈕名稱：註冊頁、登入頁是 2026-12-28 直接看的；登入後的「api token 金鑰」「更新 token」照它的官方說明
 * (finmind.github.io/login、/update_token)，沒有登入看過。英文版不能有中文，所以用位置說明。
 */
export const tokenGuide = (inDialog = false) => `<p>token 是一長串英文和數字，代表你的 FinMind 帳號，像密碼一樣不要給別人。</p>
  <p class="note" data-hook="fm-not-url"><b>token 不是網址。</b>FinMind 的「API 使用說明」頁上，api.finmindtrade.com 開頭的網址是給寫程式的人用的。尋牛已經接好了，你不用複製它。</p>
  <ol class="tk-guide">
    <li><b>註冊</b>：打開 ${link(longHistory.SIGN_UP, 'FinMind 註冊頁')}，填 User ID、Email 和密碼（至少 8 碼，要填兩次）。看過服務條款，勾選同意，再按「以 Email 建立帳號」。也可以用 Google 帳號註冊。</li>
    <li><b>驗證信箱</b>：到你填的信箱，打開 FinMind 寄來的信，照信裡的說明完成驗證。沒看到信就找一下垃圾郵件。</li>
    <li><b>登入</b>：打開 ${link(longHistory.MY_TOKEN, 'FinMind 使用者資訊頁')}，還沒登入會先請你登入。登入後如果跳到別頁，再點一次這個連結。</li>
    <li><b>複製 token</b>：找到「api token 金鑰」那一欄，把整串複製起來。它下面的「更新 token」不用按，按了會換一個新的，舊的就不能用了。</li>
    ${inDialog ? '<li><b>貼回這裡</b>：貼在上面那一格，按「接上」。</li><li><b>確認成功</b>：這個視窗會關掉，並出現「接上 FinMind 了」。</li>'
    : `<li><b>貼回尋牛</b>：按下面的「接上 FinMind token」，貼上剛才複製的 token，再按「接上」。</li>
    <li><b>確認成功</b>：會出現「接上 FinMind 了」。打開<a href="#/chart/2330">台積電的線圖</a>，下方的起始日期變成 1994 年就對了。</li>`}
  </ol>`;
/** 貼了沒成功怎麼辦，放在資料頁 */
export const tokenHelp = () => `<ul class="muted">
    <li><b>說你貼的是網址</b>：你複製到 API 的網址了。回到第 4 步，複製「api token 金鑰」那一欄。</li>
    <li><b>說看起來不像 token</b>：多半只複製到一部分，請整串重新複製。</li>
    <li><b>說 FinMind 沒有接受</b>：先重新複製一次。還是不行，就關掉擋廣告的外掛，或換個網路再試。</li>
  </ul>`;

/** 接上 token。回傳有沒有接上 */
async function askToken() {
  const yes = await dialog({ title: '接上你的 FinMind token', ok: '接上',
    body: `<p>接上後，線圖、財報、季節性、定期定額、回測、持股和美股都看得到多年歷史。資料由 FinMind 提供，免費註冊就有 token。</p>
      <ol class="tk-steps"><li>到 ${link(longHistory.SIGN_UP, 'FinMind 註冊')}，並到信箱完成驗證。</li><li>登入後，在${link(longHistory.MY_TOKEN, '使用者資訊頁')}複製「api token 金鑰」那一欄。</li><li>貼在下面。要貼的是那一長串 token，不是 API 的網址。</li></ol>
      <input type="password" name="token" class="tk-input" data-hook="fm-token" autocomplete="off" spellcheck="false" placeholder="貼上 FinMind token" aria-label="FinMind token">
      <label class="check"><input type="checkbox" name="keep" data-hook="fm-keep" checked> 記在這個瀏覽器（共用電腦請取消勾選）</label>
      <details class="small tk-more" data-hook="fm-guide"><summary>第一次用？看每一步怎麼做</summary>${tokenGuide(true)}</details>
      <details class="small tk-more" data-hook="fm-more"><summary>token 放在哪裡、有什麼限制</summary><ul class="muted">${SAFE}${USES}</ul></details>`,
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
