// 每晚自選日報的開關：每個交易日晚上一封信，整理自己的自選股。跟警示信是分開的兩個開關。
// 算和寄在 mailer/（daily.mjs 用「我的今天」同一份計算、daily.py 排版、send.py 寄），資料表在 supabase/migrations/012_daily_mail.sql。
// 站長還沒跑那份 SQL，或還沒開放時，開關不會出現。畫面在 ui/dailyMailView.js，信裡連結打開的頁面在 alertMail.js。
import * as account from './account.js';
import { getWatchlist } from './store.js';
import { isUs } from './stockPages.js';
import { onAnswer } from './alertMail.js';

let cache = null, asking = null;   // cache：{ uid, status, at }。asking：正在問，同時有兩塊畫面要用時只問一次
const uid = () => account.getState().user?.id || '';
onAnswer(() => { cache = null; });

export async function load(force = false) {
  const id = uid();
  if (!force && cache?.uid === id && Date.now() - cache.at < 60000) return cache.status;
  if (force || asking?.uid !== id) asking = { uid: id, got: account.dailyMail.status().catch(() => null) };      // 還沒跑 SQL 或連不上：當作沒有這個功能
  const mine = asking, status = await mine.got;
  if (asking === mine) asking = null;
  if (uid() === id) cache = { uid: id, status, at: Date.now() };
  return status;
}
/** 手上有的狀態；沒讀過就是 undefined */
export const known = () => (cache?.uid === uid() ? cache.status : undefined);
export async function setDaily(on) { await account.dailyMail.set(on); return load(true); }

/** 信裡會列的自選有幾檔：只有台股 */
export const count = () => (getWatchlist() || []).filter(c => !isUs(c)).length;

/** 開關下面那句話。純函式，方便測試。n 是自選有幾檔台股 */
export function dailyText(s, n) {
  if (!s.on) return s.full ? '現在名額滿了，有人關掉就會空出來。' : '每個交易日晚上一封：每一檔自選的收盤價和漲跌、公司公告、快到的除權息。';
  if (!n) return '你的自選裡還沒有台股，加進去以後才會寄。';
  if (s.confirmed) return `寄到 ${s.email}，目前有 ${n} 檔。當天也有警示符合的話，會合成一封。`;
  if (s.confirm_sent) return `確認信已經寄到 ${s.email}，打開信裡的網址、按「開始收信」，才會開始寄日報。收件匣找不到的話，看看垃圾信匣，並回報為非垃圾郵件。`;
  return `下一次寄信時，會先寄一封確認信到 ${s.email}。打開信裡的網址、按「開始收信」，才會開始寄日報。收件匣找不到的話，看看垃圾信匣。`;
}
