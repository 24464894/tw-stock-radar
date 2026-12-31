// 使用者自己做的東西：畫線 (drawings)、線圖版面 (layout)、警示 (alerts)、模擬交易 (paper)、我的持股 (holdings)。
// 沒登入存在這台裝置；登入後存在帳號的 user_docs 資料表。
// 資料表還沒建立（站長還沒跑 supabase/migrations/002_user_docs.sql）時，自動退回存在這台裝置。
// 模擬交易要再跑 004_paper_trading.sql，我的持股要再跑 006_holdings.sql；沒跑的話那一種留在這台裝置，其他照常同步。
// 每份文件是 (kind, key) → JSON。這個檔案不認識 Supabase，方便測試。

const PREFIX = 'tw-stock-radar.doc.';
export const MAX_BYTES = 60000;
const ROOM = { paper: 80000 };       // 台股、美股兩本帳放在一起，要多一點。資料庫最多收 100000 個字（它存的時候會多一些空格）
export const LIMITS = { layout: 20, drawings: 300, alerts: 1, paper: 1, holdings: 1 };
const LATER = new Set(['paper', 'holdings']);     // 後來才加的種類，資料庫可能還不認得

let backend = null, cloud = null, status = 'local';   // local | cloud | no-table
const listeners = new Set(), pending = new Map(), mergers = new Map();
const stay = new Set();              // 雲端還不收的種類，留在這台裝置
const uploaded = new Set();          // 這次登入期間，雲端收過的種類
const saving = new Set(), failed = new Set();   // 正在上傳的、上傳失敗還沒補的
const removing = new Map();          // 正在刪的：每種份數有上限，同一種要等刪完才存新的
const id = (kind, key) => `${kind}/${key}`;
const notify = kind => { for (const fn of listeners) fn(kind); };

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
/** 登入時這台裝置和帳號裡都有的話怎麼合併：fn(帳號裡的, 這台裝置的) → 合起來的。沒有登記的種類以帳號裡的為準。 */
export const onMerge = (kind, fn) => { mergers.set(kind, fn); };
/** 給種類的話，回答那一種存在哪裡 */
export const syncStatus = kind => (kind && status === 'cloud' && stay.has(kind) ? 'no-table' : status);
const inCloud = kind => cloud && !stay.has(kind);

function localKeys(kind) {
  const p = `${PREFIX}${kind}/`, out = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(p)) out.push(k.slice(p.length)); }
  return out.sort();
}
function readLocal(kind, key) {
  try { return JSON.parse(localStorage.getItem(PREFIX + id(kind, key)) || 'null'); } catch { return null; }
}

export function get(kind, key) { return inCloud(kind) ? cloud.get(id(kind, key)) ?? null : readLocal(kind, key); }
export function keys(kind) {
  if (!inCloud(kind)) return localKeys(kind);
  return [...cloud.keys()].filter(k => k.startsWith(`${kind}/`)).map(k => k.slice(kind.length + 1)).sort();
}

/** 存一份文件；data 是 null 就刪掉。畫線會連續存很多次，所以上傳合併成停手 0.6 秒後一次。 */
export function set(kind, key, data, { silent = false } = {}) {
  key = String(key).slice(0, 60);
  if (data !== null && JSON.stringify(data).length > (ROOM[kind] ?? MAX_BYTES)) throw new Error('內容太多了，請刪掉一些再存');
  if (data !== null && get(kind, key) === null && keys(kind).length >= LIMITS[kind]) throw new Error(`最多只能存 ${LIMITS[kind]} 份，請先刪掉一些`);
  if (inCloud(kind)) {
    if (data === null) cloud.delete(id(kind, key)); else cloud.set(id(kind, key), data);
    queue(kind, key);
  } else if (data === null) localStorage.removeItem(PREFIX + id(kind, key));
  else {
    try { localStorage.setItem(PREFIX + id(kind, key), JSON.stringify(data)); } catch { throw new Error('這台裝置的瀏覽器空間滿了，沒有存成功'); }
  }
  if (!silent) notify(kind);
}

let lastError = null;
export const getError = () => lastError;
function queue(kind, key) {
  const k = id(kind, key), be = backend;
  clearTimeout(pending.get(k)?.timer);
  const run = async () => {
    pending.delete(k);
    const data = cloud?.get(k) ?? null;
    saving.add(k);
    try {
      if (data === null) { const gone = be.remove(kind, key); removing.set(kind, Promise.resolve(gone).catch(() => {})); await gone; } else { if (removing.has(kind)) await removing.get(kind); await be.save(kind, key, data); uploaded.add(kind); }
      lastError = null; failed.delete(k);
    } catch (err) {
      if (LATER.has(kind) && data !== null && !uploaded.has(kind) && cloud) {   // 資料庫還不認得這一種：改存這台裝置，不要弄丟
        stay.add(kind); cloud.delete(k);
        try { localStorage.setItem(PREFIX + k, JSON.stringify(data)); } catch { /* 空間滿了 */ }
        notify(kind); return;
      }
      lastError = err.message || String(err); if (cloud) failed.add(k); notify('error');
    } finally { saving.delete(k); }
  };
  pending.set(k, { timer: setTimeout(run, 600), run });
}
/** 把還沒上傳的馬上送出（登出、關頁面前） */
export async function flush() {
  const jobs = [...pending.values()];
  jobs.forEach(j => clearTimeout(j.timer));
  await Promise.all(jobs.map(j => j.run()));
}

/** 別台裝置可能改過：重新讀一種。還有沒上傳的就先不讀，免得蓋掉；上次沒傳成功的再傳一次。讀不到就用手上的。 */
export async function refresh(kind) {
  const mine = k => k.startsWith(`${kind}/`), dirty = () => [...pending.keys(), ...saving, ...failed].some(mine);
  if (!inCloud(kind)) return;
  if (dirty()) { for (const k of failed) if (mine(k)) queue(kind, k.slice(kind.length + 1)); return; }
  const be = backend; let rows;
  try { rows = (await be.load(kind)).filter(r => r.kind === kind); } catch { return; }
  if (backend !== be || dirty()) return;
  for (const k of [...cloud.keys()]) if (k.startsWith(`${kind}/`)) cloud.delete(k);
  for (const r of rows) cloud.set(id(r.kind, r.key), r.data);
}

/** 登入後呼叫。回傳從這台裝置帶進帳號的份數。 */
export async function attach(be) {
  let rows;
  try { rows = await be.load(); } catch (err) {
    status = 'no-table'; lastError = err.message || String(err); notify('status');
    return 0;
  }
  const map = new Map(rows.map(r => [id(r.kind, r.key), r.data]));
  let imported = 0;
  stay.clear(); uploaded.clear(); failed.clear();
  for (const r of rows) uploaded.add(r.kind);
  for (const kind of Object.keys(LIMITS)) {
    for (const key of localKeys(kind)) {
      const k = id(kind, key), data = readLocal(kind, key);
      if (data !== null && !map.has(k)) {
        try { await be.save(kind, key, data); uploaded.add(kind); } catch { if (LATER.has(kind)) stay.add(kind); continue; }   // 帶不上去就留在這台裝置，不要弄丟
        map.set(k, data); imported++;
      } else if (data !== null && mergers.has(kind)) {
        try { const both = mergers.get(kind)(map.get(k), data); await be.save(kind, key, both); map.set(k, both); imported++; } catch { continue; }   // 合併沒存成功，這台裝置的先不要刪
      }
      localStorage.removeItem(PREFIX + k);
    }
  }
  backend = be; cloud = map; status = 'cloud'; lastError = null;
  for (const kind of Object.keys(LIMITS)) notify(kind);
  notify('status');
  return imported;
}

export function detach() {
  for (const j of pending.values()) { clearTimeout(j.timer); }
  pending.clear(); stay.clear(); uploaded.clear(); failed.clear();
  backend = null; cloud = null; status = 'local';
  for (const kind of Object.keys(LIMITS)) notify(kind);
  notify('status');
}
