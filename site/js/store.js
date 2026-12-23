// 使用者資料：自選清單 (watchlist) 和存好的選股條件 (saved screens)。
// 沒登入時存在這台裝置的瀏覽器 (localStorage)；登入後存在帳號裡 (雲端)，換裝置也看得到。
// 雲端的讀寫由 account.js 傳進來的 backend 負責，這個檔案本身不認識 Supabase，方便測試。

const LOCAL_WL = 'tw-stock-radar.watchlist';
const LOCAL_SCREENS = 'tw-stock-radar.saved-screens';
export const DEFAULT_WATCHLIST = ['2330', '2317', '2454', '2308', '2382', '2881', '0050', '0056', '6488', '8069', '3529', '5274'];
export const MAX_WATCHLIST = 200;
export const MAX_SCREENS = 50;
const CODE_RE = /^[0-9A-Z]{1,8}$/;

let backend = null;   // 登入中才有
let cloud = null;     // { watchlist: string[], screens: Screen[] }
const listeners = new Set();

function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 無痕模式等存不了就算了 */ }
}
function notify() { for (const fn of listeners) fn(); }

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function isCloud() { return cloud !== null; }

// 只留下格式正確、不重複的代號，最多 MAX_WATCHLIST 檔
export function cleanCodes(list) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const code = String(c).trim().toUpperCase();
    if (CODE_RE.test(code) && !out.includes(code)) out.push(code);
    if (out.length >= MAX_WATCHLIST) break;
  }
  return out;
}

// 第一次登入時雲端還沒存過清單 (null)：帶入這台裝置的清單，沒有的話用預設清單。
// 雲端存過（就算是空的）就以雲端為準。
export function pickWatchlist(cloudCodes, localCodes) {
  if (Array.isArray(cloudCodes)) return { list: cleanCodes(cloudCodes), upload: false };
  return { list: cleanCodes(Array.isArray(localCodes) ? localCodes : DEFAULT_WATCHLIST), upload: true };
}

// 這台裝置存的條件，雲端沒有同名的就帶上去
export function screensToImport(cloudScreens, localScreens) {
  const names = new Set(cloudScreens.map(s => s.name));
  return localScreens.filter(s => s && typeof s.name === 'string' && !names.has(s.name));
}

/** 目前的自選清單；null 代表從沒設定過（顯示預設清單）。 */
export function getWatchlist() {
  if (cloud) return cloud.watchlist;
  const saved = readLocal(LOCAL_WL, null);
  return Array.isArray(saved) ? cleanCodes(saved) : null;
}

export async function setWatchlist(list) {
  const codes = cleanCodes(list);
  if (cloud) {
    const before = cloud.watchlist;
    cloud.watchlist = codes;
    notify();
    try { await backend.saveWatchlist(codes); } catch (err) { cloud.watchlist = before; notify(); throw err; }
  } else {
    writeLocal(LOCAL_WL, codes);
    notify();
  }
}

/** 存好的選股條件，新的在前面。 */
export function getScreens() {
  return cloud ? cloud.screens : readLocal(LOCAL_SCREENS, []);
}

/** 存一組條件；同名就覆蓋。回傳存好的那一筆。 */
export async function saveScreen({ name, conds, market = 'all' }) {
  name = String(name || '').trim().slice(0, 40);
  if (!name) throw new Error('請幫這組條件取個名字');
  const list = getScreens();
  const same = list.find(s => s.name === name);
  if (!same && list.length >= MAX_SCREENS) throw new Error(`最多只能存 ${MAX_SCREENS} 組條件，請先刪掉一些`);
  const data = { name, conds: structuredClone(conds), market };
  let saved;
  if (cloud) {
    saved = same ? await backend.updateScreen(same.id, data) : await backend.insertScreen(data);
    cloud.screens = [saved, ...cloud.screens.filter(s => s.id !== saved.id)];
  } else {
    saved = { ...data, id: same?.id || `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, updated_at: new Date().toISOString() };
    writeLocal(LOCAL_SCREENS, [saved, ...list.filter(s => s.id !== saved.id)]);
  }
  notify();
  return saved;
}

export async function deleteScreen(id) {
  if (cloud) {
    await backend.deleteScreen(id);
    cloud.screens = cloud.screens.filter(s => s.id !== id);
  } else {
    writeLocal(LOCAL_SCREENS, getScreens().filter(s => s.id !== id));
  }
  notify();
}

/**
 * 登入後呼叫：從雲端載入，第一次登入時把這台裝置的資料帶上去。
 * 回傳 { importedCodes, importedScreens } 方便告訴使用者帶了什麼上去。
 */
export async function attach(be) {
  const [cloudCodes, cloudScreens] = await Promise.all([be.loadWatchlist(), be.listScreens()]);
  const result = { importedCodes: 0, importedScreens: 0 };
  const wl = pickWatchlist(cloudCodes, readLocal(LOCAL_WL, null));
  if (wl.upload) {
    await be.saveWatchlist(wl.list);
    result.importedCodes = wl.list.length;
  }
  let screens = cloudScreens;
  const localScreens = readLocal(LOCAL_SCREENS, []);
  const toImport = screensToImport(cloudScreens, localScreens).slice(0, Math.max(0, MAX_SCREENS - cloudScreens.length));
  for (const s of toImport.reverse()) {
    screens = [await be.insertScreen({ name: s.name, conds: s.conds, market: s.market || 'all' }), ...screens];
    result.importedScreens += 1;
  }
  if (localScreens.length) writeLocal(LOCAL_SCREENS, []);  // 已經進到帳號裡了，避免下次重複帶入
  backend = be;
  cloud = { watchlist: wl.list, screens };
  notify();
  return result;
}

/** 登出後呼叫：回到這台裝置的資料。 */
export function detach() {
  backend = null;
  cloud = null;
  notify();
}
