// 使用者自己做的東西：畫線 (drawings)、線圖版面 (layout)、警示 (alerts)、模擬交易 (paper)。
// 沒登入存在這台裝置；登入後存在帳號的 user_docs 資料表。
// 資料表還沒建立（站長還沒跑 supabase/migrations/002_user_docs.sql）時，自動退回存在這台裝置。
// 模擬交易要再跑 003_paper_trading.sql；只跑過 002 的話，模擬交易留在這台裝置，其他照常同步。
// 每份文件是 (kind, key) → JSON。這個檔案不認識 Supabase，方便測試。

const PREFIX = 'tw-stock-radar.doc.';
export const MAX_BYTES = 60000;      // 跟資料庫的限制一樣
export const LIMITS = { layout: 20, drawings: 300, alerts: 1, paper: 1 };

let backend = null, cloud = null, status = 'local';   // local | cloud | no-table
const listeners = new Set(), pending = new Map();
const stay = new Set();              // 雲端還不收的種類，留在這台裝置
const uploaded = new Set();          // 這次登入期間，雲端收過的種類
const id = (kind, key) => `${kind}/${key}`;
const notify = kind => { for (const fn of listeners) fn(kind); };

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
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
  if (data !== null && JSON.stringify(data).length > MAX_BYTES) throw new Error('內容太多了，請刪掉一些再存');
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
    try {
      if (data === null) await be.remove(kind, key); else { await be.save(kind, key, data); uploaded.add(kind); }
      lastError = null;
    } catch (err) {
      if (kind === 'paper' && data !== null && !uploaded.has(kind) && cloud) {   // 資料庫還不認得這一種：改存這台裝置，不要弄丟
        stay.add(kind); cloud.delete(k);
        try { localStorage.setItem(PREFIX + k, JSON.stringify(data)); } catch { /* 空間滿了 */ }
        notify(kind); return;
      }
      lastError = err.message || String(err); notify('error');
    }
  };
  pending.set(k, { timer: setTimeout(run, 600), run });
}
/** 把還沒上傳的馬上送出（登出、關頁面前） */
export async function flush() {
  const jobs = [...pending.values()];
  jobs.forEach(j => clearTimeout(j.timer));
  await Promise.all(jobs.map(j => j.run()));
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
  stay.clear(); uploaded.clear();
  for (const r of rows) uploaded.add(r.kind);
  for (const kind of Object.keys(LIMITS)) {
    for (const key of localKeys(kind)) {
      const k = id(kind, key), data = readLocal(kind, key);
      if (data !== null && !map.has(k)) {
        try { await be.save(kind, key, data); uploaded.add(kind); } catch { if (kind === 'paper') stay.add(kind); continue; }   // 帶不上去就留在這台裝置，不要弄丟
        map.set(k, data); imported++;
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
  pending.clear(); stay.clear(); uploaded.clear();
  backend = null; cloud = null; status = 'local';
  for (const kind of Object.keys(LIMITS)) notify(kind);
  notify('status');
}
