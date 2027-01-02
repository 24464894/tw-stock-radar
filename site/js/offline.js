// 裝成 App、沒有網路也能看：跟背景程式 (offline/sw.js) 說話、問有沒有新版。畫面在 ui/offlineView.js。
//
// 背景程式和 version.json 是發佈時才產生的 (offline/build.py)。沒有它們的時候（自己電腦上），這裡什麼都不做，網站照常。
// 要整個關掉：offline/settings.json 改成 false 再發佈。這裡看到 version.json 說關掉，就把這台裝置上的清乾淨。
import { LANG, ROOT } from './i18n.js';

const OFF = 'tw-stock-radar.offline', NAME = `tradeniu-${LANG}-`, AGAIN = 20 * 60e3;
const sw = () => (typeof navigator !== 'undefined' ? navigator.serviceWorker : null);
// 用存好的版本打開時，版本寫在程式的網址裡；直接從網路開的，第一次問到的就是
let mine = import.meta.url.match(/\/_v\/([^/]+)\//)?.[1] || null, asked = 0, last = null;

/** 這台裝置的使用者自己關掉了 */
export const isOff = () => { try { return localStorage.getItem(OFF) === 'off'; } catch { return true; } };
export const supported = () => Boolean(sw() && typeof caches !== 'undefined');

/** 現在網站上是哪一版：{ v, on }。沒有網路是 null，這個網站沒有做離線版是 { on: false, v: null } */
function latest() {
  asked = Date.now();
  last = fetch(`${ROOT}version.json`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : r.status === 404 ? { on: false, v: null } : null)).catch(() => null);
  return last;
}
const home = () => new URL('./', location.href.split(/[?#]/)[0]).href;
/** 這個語言自己的那一支。英文版在中文版的資料夾底下，還沒有自己的時，瀏覽器會給中文版的，那個不算 */
async function registration() {
  const r = supported() ? await sw().getRegistration('./').catch(() => null) : null;
  return r?.scope === home() ? r : null;
}

/** 清掉這台裝置上這個語言存過的東西。自選、持股、token 不在這裡面，不會動到 */
export async function remove() {
  await ask({ ask: 'quit' });                     // 先叫它停手，不然還在下載的會又存回去
  await (await registration())?.unregister();
  for (const k of supported() ? await caches.keys() : []) if (k.startsWith(NAME)) await caches.delete(k);
}
export async function turnOff() { try { localStorage.setItem(OFF, 'off'); } catch { /* 存不了就只清這一次 */ } await remove(); }
export async function turnOn() { try { localStorage.removeItem(OFF); } catch { /* 同上 */ } await start(); await ask({ ask: 'go' }, 300); await repair(); }

/** 網站打開、畫好之後才叫。回傳背景程式在不在 */
export async function start() {
  if (!supported()) return false;
  const now = await latest();
  mine ??= now?.v || null;
  if (!now) return Boolean(await registration());
  if (!now.on || isOff()) { await remove(); return false; }
  if (navigator.connection?.saveData && !await registration()) return false;       // 開著「節省行動數據」的人不要自動多下載
  const r = await sw().register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => null);
  if (!r) return false;
  await r.update().catch(() => {});        // 已經有的時候 register 不會去看有沒有新的，瀏覽器自己看的時間又不一定
  return working(r);
}
/** 等它存好、開始工作。太慢就算了，下次打開再說 */
function working(r) {
  const w = r.installing || r.waiting;
  if (!w || w.state === 'activated') return Boolean(r.active);
  return new Promise(ok => {
    const t = setTimeout(() => ok(Boolean(r.active)), 120e3);
    w.addEventListener('statechange', () => { if (['activated', 'redundant'].includes(w.state)) { clearTimeout(t); ok(Boolean(r.active)); } });
  });
}

/** 裝成 App 的常常好幾天不會真的關掉，所以每次切回來都看一下有沒有新版。有的話回傳 true */
export async function newer() {
  if (!mine) return false;
  const now = await (Date.now() - asked < AGAIN ? last : latest());      // 剛問過的不用再問，還在問的就等它
  if (!now?.v || !now.on || now.v === mine) return false;
  registration().then(r => r?.update()).catch(() => {});
  return true;
}

/** 問背景程式一件事。沒有回就是 null */
async function ask(what, ms = 5000) {
  const to = (await registration())?.active;
  if (!to) return null;
  return new Promise(ok => {
    const c = new MessageChannel(), t = setTimeout(() => ok(null), ms);
    c.port1.onmessage = e => { clearTimeout(t); ok(e.data); };
    to.postMessage(what, [c.port2]);
  });
}
/** 存了什麼：{ date 哪一天盤後, size 位元組, stocks 幾檔個股, ready 是不是都存好了 }；還沒存是 null */
export const status = () => ask({ ask: 'status' });
/** 先把這幾檔的線圖存起來 */
export const keep = async codes => (isOff() ? null : ask({ ask: 'keep', codes: [...new Set(codes)] }, 60000));
/** 收拾：舊版的刪掉，被瀏覽器清掉一部分時補回來 */
export const repair = async () => (isOff() ? null : ask({ ask: 'repair' }, 60000));

/** 這是哪一種裝置，決定安裝說明先寫哪一段 */
export function device(ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0) {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'computer';
}
/** LINE、Facebook 這些 App 裡面的瀏覽器不能安裝 */
export const inApp = (ua = navigator.userAgent) => /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger/.test(ua);
