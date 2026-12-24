// 打開「完整歷史」之前要使用者同意的對話框。線圖和財報頁共用。
import { dialog } from './widgets.js';
import * as longHistory from '../longHistory.js';

export async function askLong() {
  const yes = await dialog({ title: '載入完整歷史', ok: '開啟', body: `<p>打開後，你看哪一檔，瀏覽器就直接向 FinMind 查那一檔的多年日 K、三大法人和融資融券。打開財報頁時，再查季報、月營收、股利和每天的本益比；打開季節性頁時，再查除權息、減資和分割的參考價。</p>
    <ul class="muted small"><li>資料只留在你的瀏覽器，不會存到本站。FinMind 會看到你的 IP 和查詢的股票。</li>
    <li>免費查詢每小時約 300 次，看一檔用 3 次，財報頁再用 4 次，季節性頁再用 3 次。</li>
    <li>FinMind 的免費資料只限個人、非商業使用，<a href="${longHistory.TERMS}" target="_blank" rel="noopener">看條款</a>。</li></ul>` });
  if (yes) await longHistory.setOn(true);
  return Boolean(yes);
}
