// 美股：使用者自己的資料。三種來源，都不經過本站：
//   1. 用使用者自己的 FinMind token 查。token 在 finmindToken.js，查詢在 longHistory.js，跟台股的多年歷史共用。
//   2. 使用者自己有的股價檔 (CSV)。
//   3. 用使用者自己的 API 金鑰向其他資料商查（現在關著）。要加別家，就在 PROVIDERS 多寫一個。
//
// 金鑰的規矩：
//   * 只放在這個瀏覽器：預設只到關掉分頁為止 (sessionStorage)，使用者勾了「記住」才放 localStorage。
//   * 只放進送給資料商的 Authorization 標頭。不放網址、錯誤訊息、匯出檔，也不交給畫面以外的程式。
//   * 名稱故意不用 tw-stock-radar 開頭：雲端同步和版面存檔只認那個開頭，不會帶到金鑰。
//   * 會員寫的策略在背景執行緒裡只當文字解析，Pine 在隔離的 iframe 跑，兩邊都讀不到這裡存的東西。
// 向資料商查來的資料只留在記憶體，重新整理就沒了。匯入的檔案存在 IndexedDB，直到使用者按移除。

import { getUs, isOn } from './longHistory.js';
import { dashSymbol } from './us.js';

const day = 86400e3, iso = t => new Date(t).toISOString().slice(0, 10);
export class OwnError extends Error {}

// ---------- 資料商 ----------
/** 接 API 金鑰的總開關。false 時畫面上完全看不到這個功能，IEX 和匯入檔案照常。打開前要先問過 Massive，也要 Alex 說好 */
export const KEY_CONNECTOR = false;
/** 美東日期。資料商給的是當天零點的毫秒數 */
const eastern = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export const PROVIDERS = {
  massive: {
    name: 'Massive', before: '以前叫 Polygon.io', site: 'https://massive.com/pricing', terms: 'https://massive.com/legal/market-data-terms-of-service',
    plans: [[2, '2 年（免費方案）'], [5, '5 年'], [10, '10 年'], [20, '20 年']],
    limit: '免費方案每分鐘 5 次、只有收盤後的日線。查一檔用一次。',
    use: '個人方案只准自己看，不能用在工作或生意上，也不能把資料給別人。方案停掉後 30 天內，要刪掉存下來的資料。',
    adjusted: '價格已還原拆股，沒有還原股利',
    symbol(code) {                               // IEX 的寫法 → 這家的寫法：特別股 JPM-D → JPMpD
      const m = /^([A-Z]+)(?:([.-])([A-Z]))?$/.exec(code);
      return m ? (m[2] === '-' ? `${m[1]}p${m[3]}` : code) : null;
    },
    request(code, years, now) {
      const from = iso(now - years * 365.25 * day + 3 * day);       // 免費方案剛好兩年，少抓幾天才不會因為超出範圍被拒絕
      return `https://api.massive.com/v2/aggs/ticker/${encodeURIComponent(code)}/range/1/day/${from}/${iso(now)}?adjusted=true&sort=asc&limit=50000`;
    },
    bars: doc => (doc?.results || []).map(r => [eastern.format(new Date(r.t)), r.o, r.h, r.l, r.c, r.v]),
  },
};

const SLOT = id => `private.us-key.${id}`, stores = () => [globalThis.sessionStorage, globalThis.localStorage];
const guard = (fn, other = null) => { try { return fn(); } catch { return other; } };      // 無痕模式可能整個不能用
let kept = {};                                   // 存不進瀏覽器時，至少這次開著網頁有效
const readKey = id => kept[id] || stores().map(s => guard(() => s.getItem(SLOT(id)))).find(Boolean) || null;
/** 有沒有金鑰、記到什麼時候。不回傳金鑰本身 */
export function keyState(id) {
  if (guard(() => localStorage.getItem(SLOT(id)))) return 'device';
  return readKey(id) ? 'tab' : null;
}
export function setKey(id, key, remember) {
  key = String(key || '').trim();
  if (!/^[\x21-\x7e]{8,200}$/.test(key)) throw new OwnError('這看起來不像 API 金鑰，請重新貼一次');
  removeKey(id);
  if (!guard(() => { (remember ? localStorage : sessionStorage).setItem(SLOT(id), key); return true; })) kept[id] = key;
}
export function removeKey(id) { delete kept[id]; for (const s of stores()) guard(() => s.removeItem(SLOT(id))); }

/** 用使用者的金鑰查一檔。get 測試時可以換掉 */
export async function fetchOwn(id, code, years, { get = fetch, now = Date.now(), on = KEY_CONNECTOR } = {}) {
  if (!on) throw new OwnError('接金鑰的功能還沒開放');          // 關著的時候，不管從哪裡叫都不會連到資料商
  const p = PROVIDERS[id], key = readKey(id), symbol = p.symbol(code);
  if (!key) throw new OwnError('還沒有金鑰');
  if (!symbol) throw new OwnError(`${p.name} 查不了 ${code} 這種代號`);
  let res, doc;
  try {
    res = await get(p.request(symbol, years, now), { headers: { Authorization: `Bearer ${key}` }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error' });
  } catch { throw new OwnError(`連不上 ${p.name}，請檢查網路，或暫時關掉擋廣告的外掛再試`); }
  if (res.status === 401) throw new OwnError(`${p.name} 說金鑰不對。請到它的網站重新複製，再貼一次`);
  if (res.status === 403) throw new OwnError(`你的 ${p.name} 方案看不到這段時間，請改選短一點的年數`);
  if (res.status === 429) throw new OwnError(`超過 ${p.name} 的次數限制了，等一分鐘再試`);
  if (!res.ok) throw new OwnError(`${p.name} 現在沒辦法回答（${Number(res.status)}），請晚點再試`);
  try { doc = await res.json(); } catch { throw new OwnError(`${p.name} 的回答看不懂，請晚點再試`); }
  const { bars, skipped } = tidy(guard(() => p.bars(doc), []).map((r, i) => ({ line: i + 1, r })));
  if (!bars.length) throw new OwnError(`${p.name} 沒有 ${code} 的資料`);
  const own = { code, kind: 'key', id, label: p.name, note: p.adjusted, bars, skipped: skipped.length };
  memory.set(code, { ...memory.get(code), key: own });
  return own;
}

// ---------- FinMind ----------
/** 用使用者的 FinMind token 查一檔的多年日 K。沒接或關掉了是 null；查不到就丟錯 */
export async function finmindOwn(code) {
  if (!await isOn(true)) return null;
  const symbol = dashSymbol(code);
  if (!symbol) throw new OwnError(`FinMind 查不了 ${code} 這種代號`);
  const { bars, skipped } = tidy((await getUs(symbol)).map((r, i) => ({ line: i + 1, r })));
  if (!bars.length) throw new OwnError(`FinMind 沒有 ${code} 的資料`);
  return { code, kind: 'finmind', label: 'FinMind', note: '價格已還原拆股，沒有還原股利', bars, skipped: skipped.length };
}

// ---------- 讀股價檔 ----------
const FIELDS = [['date', '日期'], ['open', '開盤'], ['high', '最高'], ['low', '最低'], ['close', '收盤'], ['volume', '成交量']];
export const COLUMNS = FIELDS;
const NAMES = {
  date: ['date', 'day', 'time', 'timestamp', 'datetime', 'tradedate', '日期', '交易日', '交易日期', '時間'], open: ['open', 'openprice', 'o', '開盤', '開盤價', '開'],
  high: ['high', 'highprice', 'h', 'max', '最高', '最高價', '高'], low: ['low', 'lowprice', 'l', 'min', '最低', '最低價', '低'],
  close: ['close', 'closeprice', 'closelast', 'c', 'last', 'price', '收盤', '收盤價', '收'], volume: ['volume', 'vol', 'v', 'volumeshares', '成交量', '成交股數', '量'],
};
export const FILE_MAX = 20e6, ROW_MAX = 60000;

/** CSV 或 tab 分隔的文字 → 二維陣列。照 RFC 4180 的引號規則 */
export function parseCSV(text) {
  text = String(text).replace(/^\ufeff/, '');
  const first = text.slice(0, text.search(/[\r\n]|$/)), sep = ['\t', ';', ','].find(s => first.includes(s)) || ',';
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; continue; }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length > ROW_MAX) throw new OwnError(`檔案太長了，最多 ${ROW_MAX.toLocaleString()} 列`);
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const plainName = s => String(s).toLowerCase().replace(/[\s_\-/*().$]/g, '');
/** 猜哪一欄是什麼。{ date: 0, open: 1, ... }，猜不到的是 -1 */
export function guessColumns(head) {
  const names = head.map(plainName), out = {};
  for (const [k] of FIELDS) out[k] = NAMES[k].map(n => names.indexOf(n)).find(i => i >= 0) ?? -1;
  if (out.close < 0) out.close = names.findIndex(n => n === 'adjclose' || n === 'adjustedclose');
  return out;
}

const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const valid = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return y >= 1900 && y <= 2200 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? iso(t) : null; };
/** 各種日期寫法 → YYYY-MM-DD。dayFirst：12/08/2026 這種寫法是不是日在前 */
export function readDate(s, dayFirst = false) {
  s = String(s ?? '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s) || /^(\d{4})(\d\d)(\d\d)$/.exec(s);
  if (m) return valid(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s.*)?$/.exec(s))) return dayFirst ? valid(+m[3], +m[2], +m[1]) : valid(+m[3], +m[1], +m[2]);
  if ((m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s))) return valid(+m[3], MON.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  if ((m = /^(\d{1,2})[-\s]([a-z]{3})[a-z]*[-\s](\d{4})$/i.exec(s))) return valid(+m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  return null;
}
const readNumber = s => { const t = String(s ?? '').trim().replace(/^\$/, '').replace(/,(?=\d{3}\b)/g, ''); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN; };
/** 成交量可能寫成 1.2M */
const readVolume = s => { const m = /^(.*?)([kmb])$/i.exec(String(s ?? '').trim()); return m ? readNumber(m[1]) * { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] : readNumber(s); };

/** 檢查每一列、照日期排好。rows：[{ line, r: [日期, 開, 高, 低, 收, 量] }]。收盤漲跌放第 7 欄，指標和回測要用 */
function tidy(rows) {
  const skipped = [], by = new Map();
  for (const { line, r } of rows) {
    const [d, , , , c] = r, no = why => skipped.push({ line, why });
    if (!d) { no('日期看不懂'); continue; }
    if (!(c > 0)) { no('沒有收盤價'); continue; }
    const [o, h, l] = [r[1], r[2], r[3]].map(v => (v > 0 ? v : c));
    if (h < Math.max(o, c) * 0.9999 || l > Math.min(o, c) * 1.0001) { no('最高、最低價和開盤、收盤對不起來'); continue; }
    if (by.has(d)) no('同一天重複，用後面那一列');
    by.set(d, [d, o, Math.max(h, o, c), Math.min(l, o, c), c, r[5] >= 0 ? r[5] : 0]);
  }
  const bars = [...by.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { bars: bars.map((b, i) => [...b, i ? b[4] - bars[i - 1][4] : null]), skipped };
}

/** 讀檔案的第一步：有哪些欄位、猜哪欄是什麼、要不要問使用者 */
export function openFile(text) {
  const rows = parseCSV(text), head = rows.findIndex(r => { const g = guessColumns(r); return g.date >= 0 && g.close >= 0; });
  const at = head >= 0 ? head : 0;
  if (rows.length - at < 2) throw new OwnError('檔案裡沒有資料');
  const names = rows[at].map((x, i) => String(x).trim().slice(0, 40) || `第 ${i + 1} 欄`), columns = guessColumns(rows[at]), body = rows.slice(at + 1);
  if (columns.date < 0) columns.date = names.findIndex((_, i) => body.slice(0, 5).every(r => readDate(r[i]) || readDate(r[i], true)));      // 欄位名稱看不懂，就看內容像不像日期
  const few = body.slice(0, 5000).map(r => /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/.exec(String(r[Math.max(0, columns.date)] ?? '').trim())).filter(Boolean);
  const dayFirst = few.some(m => +m[1] > 12) ? true : few.some(m => +m[2] > 12) ? false : null;      // null：兩種都說得通，要問
  return { names, columns, body, firstLine: at + 2, hasHead: head >= 0, slashDates: few.length > 0, dayFirst, sure: head >= 0 && FIELDS.every(([k]) => columns[k] >= 0) && !(few.length && dayFirst === null) };
}
/** 第二步：照選好的欄位整理。回傳 { bars, skipped: [{ line, why }] } */
export function readFile(file, columns, dayFirst = false) {
  if (!(columns.date >= 0 && columns.close >= 0)) throw new OwnError('至少要選日期和收盤價是哪一欄');
  const num = (r, k) => (columns[k] >= 0 ? readNumber(r[columns[k]]) : NaN);
  const rows = file.body.map((r, i) => ({ line: file.firstLine + i, cells: r })).filter(x => x.cells.some(c => String(c).trim() !== ''))
    .map(({ line, cells: r }) => ({ line, r: [readDate(r[columns.date], dayFirst), num(r, 'open'), num(r, 'high'), num(r, 'low'), num(r, 'close'), columns.volume >= 0 ? readVolume(r[columns.volume]) : 0] }));
  const out = tidy(rows);
  if (out.bars.length < 2) throw new OwnError('整理後沒有剩下能用的資料，請檢查欄位選得對不對');
  return out;
}

/** 存成檔案的內容，跟匯入讀得回來的格式一樣。裡面沒有金鑰 */
export const saveRows = own => [['Date', 'Open', 'High', 'Low', 'Close', 'Volume'], ...own.bars.map(b => b.slice(0, 6))];

// ---------- 存在哪裡 ----------
const memory = new Map();                        // 代號 → { key: 用金鑰查的, file: 匯入的 }
let dbp = null;
function db() {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open('private-us-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('file', { keyPath: 'code' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }).catch(err => { dbp = null; throw err; });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction('file', mode), q = fn(t.objectStore('file')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); });
}
/** 回傳有沒有存進瀏覽器。存不進去時，這次開著網頁還是能看 */
export async function keepFile(code, name, bars, skipped) {
  const own = { code, kind: 'file', label: String(name).slice(0, 80), note: '價格照檔案裡的，沒有另外還原', bars, skipped: skipped.length };
  memory.set(code, { ...memory.get(code), file: own });
  try { await tx('readwrite', s => s.put(own)); return true; } catch { return false; }
}
/** 這一檔有哪些自己的資料：{ key, file } */
export async function ownData(code) {
  const now = memory.get(code) || {};
  if (now.file === undefined) { now.file = await tx('readonly', s => s.get(code)).catch(() => null) || null; memory.set(code, now); }
  return now;
}
export async function removeOwn(code, kind) {
  const now = { ...memory.get(code), [kind]: null }; memory.set(code, now);
  if (kind === 'file') await tx('readwrite', s => s.delete(code)).catch(() => {});
}

// ---------- 給指標和回測用的樣子 ----------
/** 一段時間：months 個月，0 是全部 */
export const toDoc = (own, name = '') => ({ code: own.code, name: name || own.code, market: 'US', bars: own.bars });
/** 回測引擎的成交量單位是千股；代號只認英文和數字 */
export const testDoc = (own, name = '') => ({ code: own.code.replace(/[^A-Z0-9]/g, '').slice(0, 8), name: name || own.code, market: 'US', bars: own.bars.map(b => [b[0], b[1], b[2], b[3], b[4], b[5] / 1000, b[6]]) });
/** 台股才有的籌碼和季報，美股資料裡沒有，用到的策略不能跑 */
export const TAIWAN_ONLY = ['insti', 'margin', 'fin'];
