// 「完整歷史」的說明和開關。線圖、財報、季節性共用。
import { dialog } from './widgets.js';
import * as longHistory from '../longHistory.js';

const ABOUT = `<p>你看哪一檔，瀏覽器就直接向 FinMind 查那一檔的多年日 K、三大法人和融資融券。打開財報頁時，再查季報、月營收、股利和每天的本益比；打開季節性頁時，再查除權息、減資和分割的參考價。</p>
    <ul class="muted small"><li>資料只留在你的瀏覽器，不會存到本站。FinMind 會看到你的 IP 和查詢的股票。</li>
    <li>免費查詢每小時約 300 次，看一檔用 3 次，財報頁再用 4 次，季節性頁再用 3 次。看過的 6 小時內不用再查。</li>
    <li>FinMind 的免費資料只限個人、非商業使用，<a href="${longHistory.TERMS}" target="_blank" rel="noopener">看條款</a>。</li></ul>`;

/** 關掉的人要再打開。回傳有沒有打開 */
export async function askLong() {
  const yes = await dialog({ title: '載入完整歷史', ok: '開啟', body: ABOUT });
  if (yes) await longHistory.setOn(true);
  return Boolean(yes);
}

/** 已經打開的人看說明，也可以從這裡關掉。回傳有沒有關掉 */
export async function aboutLong() {
  let off = false;
  await dialog({ title: '完整歷史從哪裡來', ok: '知道了', body: ABOUT, extra: '<button type="button" class="btn" data-off data-hook="long-off">關掉完整歷史</button>',
    onReady: (d, done) => { d.querySelector('[data-hook=dialog-cancel]').remove(); d.querySelector('[data-off]').onclick = () => { off = true; done(null); }; } });
  if (off) await longHistory.setOn(false);
  return off;
}
