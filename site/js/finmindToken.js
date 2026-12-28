// 使用者自己的 FinMind token：放在哪裡、怎麼拿、怎麼移除。查資料的程式在 longHistory.js。
//
// token 的規矩（跟 usOwn.js 的金鑰一樣）：
//   * 只放在這個瀏覽器。勾「記在這個瀏覽器」放 localStorage，沒勾就放 sessionStorage，關掉分頁就沒了。
//   * 名稱故意不用 tw-stock-radar 開頭：雲端同步和版面存檔只認那個開頭，不會帶到 token。
//   * 只送給 FinMind。瀏覽器只能用網址參數 token= 帶（FinMind 文件寫的方式之一；標頭會被瀏覽器的跨網域規則擋下，2026-12-28 實測）。
//     查詢網址不能寫進錯誤訊息、紀錄或匯出檔。
//   * 會員寫的策略在背景執行緒裡只當文字解析，Pine 在隔離的 iframe 跑，兩邊都讀不到。
// 背景執行緒沒有 localStorage，由 strategy/runner.js 把 token 交給它，只留在記憶體。

const SLOT = 'private.finmind-token';
const guard = (fn, other = null) => { try { return fn(); } catch { return other; } };      // 無痕模式可能整個不能用
let kept = null;                                 // 背景執行緒收到的，或存不進瀏覽器時的，只留在記憶體
const read = store => guard(() => globalThis[store]?.getItem(SLOT)) || null;

/** token 本身。只有查 FinMind 的程式和交給背景執行緒時會用到，不要拿去顯示 */
export const getToken = () => read('sessionStorage') || read('localStorage') || kept;
/** 記到什麼時候：'device' 記在這個瀏覽器、'tab' 到關掉分頁、null 還沒接。不回傳 token 本身 */
export const tokenState = () => (read('sessionStorage') ? 'tab' : read('localStorage') ? 'device' : kept ? 'tab' : null);
/** 背景執行緒用：主畫面交過來的 token */
export const lendToken = token => { kept = token || null; };

/** 貼上的文字整理成 token；看起來不像就回傳 null */
export function cleanToken(text) {
  const t = String(text ?? '').trim().replace(/^bearer\s+/i, '').replace(/^["'“”]+|["'“”]+$/g, '');
  return /^[\x21-\x7e]{16,4000}$/.test(t) ? t : null;
}
/** 貼上的是網址，不是 token。最常見的錯：從 FinMind 的 API 說明頁複製到查詢網址 */
export const isAddress = text => /:\/\/|finmindtrade\.com/i.test(String(text ?? ''));
export function saveToken(token, remember) {
  dropToken();
  if (!guard(() => { globalThis[remember ? 'localStorage' : 'sessionStorage'].setItem(SLOT, token); return true; })) kept = token;
}
export function dropToken() { kept = null; for (const s of ['sessionStorage', 'localStorage']) guard(() => globalThis[s]?.removeItem(SLOT)); }
