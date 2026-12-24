// 警示的計算和存檔。畫面在 ui/alertsView.js。
// 打開網站時，用最新的盤後資料檢查。每晚寄信用的也是這裡的 evaluate（見 mailer/evaluate.mjs）。
//   price  某檔股價碰到某個價位。用每天的最高 / 最低價檢查，沒開網頁的那幾天也會補查。
//   field  某檔（或自選清單的任何一檔）符合一個條件。只看最新一天。
//   screen 一組選股條件出現新的股票。只看最新一天。
import { FIELD } from './fields.js';
import { matches, screen, cleanConds, freshRows, condText } from './screener.js';
import * as store from './store.js';
import * as userdata from './userdata.js';
import { getList } from './watchlist.js';

const MAX = 100, KEEP_HITS = 40;
const isCode = c => /^[0-9A-Z]{1,8}$/.test(c);
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function cleanAlerts(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(a => a && typeof a.id === 'string' && (
    (a.kind === 'price' && isCode(a.code) && ['>=', '<='].includes(a.op) && Number.isFinite(a.value))
    || (a.kind === 'field' && (a.code === '*' || isCode(a.code)) && cleanConds([a.cond]).length)
    || (a.kind === 'screen' && a.name && Array.isArray(a.conds)))).slice(0, MAX).map(a => ({ ...a, hits: Array.isArray(a.hits) ? a.hits.slice(-KEEP_HITS) : [] }));
}
export const getAll = () => cleanAlerts(userdata.get('alerts', 'all')?.items);
export const readAt = () => userdata.get('alerts', 'all')?.read || 0;
function put(items, read = readAt()) { userdata.set('alerts', 'all', { items, read }); for (const fn of listeners) fn(); }
export const unread = () => { const r = readAt(); return getAll().reduce((n, a) => n + a.hits.filter(h => h.at > r).length, 0); };
export const markRead = () => { if (unread()) put(getAll(), Date.now()); };

export function add(a) {
  const all = getAll();
  if (all.length >= MAX) throw new Error(`最多只能設 ${MAX} 個警示`);
  put([{ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), on: true, hits: [], ...a }, ...all]);
}
export const remove = id => put(getAll().filter(a => a.id !== id));
export const setOn = (id, on, date) => put(getAll().map(a => (a.id === id ? { ...a, on, last: on ? date : a.last } : a)));
export const priceLines = code => getAll().filter(a => a.on && a.kind === 'price' && a.code === code).map(a => ({ value: a.value }));

/** 檢查一個警示。回傳更新後的警示（沒變化就回傳原本那個）。純函式，方便測試。 */
export function evaluate(a, { date, bars, rows, watch, now = Date.now() }) {
  if (!a.on || (a.last && a.last >= date)) return a;
  const hits = [];
  if (a.kind === 'price') {
    const hit = (bars || []).find(b => b[0] > (a.last || '') && (a.op === '>=' ? b[2] >= a.value : b[3] <= a.value));
    if (hit) return { ...a, last: hit[0], on: false, hits: [...a.hits, { d: hit[0], code: a.code, v: a.op === '>=' ? hit[2] : hit[3], at: now }].slice(-KEEP_HITS) };
    return { ...a, last: date };
  }
  let now_ = [];
  if (a.kind === 'field') {
    const codes = a.code === '*' ? new Set(watch) : new Set([a.code]), [cond] = cleanConds([a.cond]);
    now_ = rows.filter(r => codes.has(r.code) && matches(r, cond)).map(r => [r.code, FIELD[cond.field].type === 'num' ? r[cond.field] : null]);
  } else now_ = screen(rows, cleanConds(a.conds), a.market || 'all').map(r => [r.code, null]);
  const seen = new Set(a.seen || []);
  for (const [code, v] of now_) if (!seen.has(code)) hits.push({ d: date, code, v, at: now });
  // 第一次檢查的選股條件：現在就符合的先記下來，不算新出現
  const first = a.kind === 'screen' && !a.seen;
  return { ...a, last: date, seen: now_.map(x => x[0]).slice(0, 2500), hits: first ? a.hits : [...a.hits, ...hits].slice(-KEEP_HITS) };
}

export async function checkAll({ snapshot, byCode, loadStock }) {
  const all = getAll(), date = snapshot.date, rows = freshRows(snapshot.stocks), watch = getList(byCode);
  let changed = 0, fired = 0;
  const out = [];
  for (const a of all) {
    let next = a;
    try {
      const need = a.on && a.kind === 'price' && !(a.last && a.last >= date);
      next = evaluate(a, { date, rows, watch, bars: need && byCode.has(a.code) ? (await loadStock(a.code)).bars : [] });
    } catch { /* 這檔讀不到就下次再查 */ }
    if (next !== a) changed++;
    fired += Math.max(0, next.hits.length - a.hits.length) || (next !== a && a.on && !next.on ? 1 : 0);
    out.push(next);
  }
  if (changed) put(out);
  return fired;
}

/** 這個警示在看什麼，純文字 */
export function describe(a, byCode) {
  const who = a.code === '*' ? '自選清單任何一檔' : a.code ? `${a.code} ${byCode.get(a.code)?.name || ''}` : '';
  if (a.kind === 'price') return `${who} 股價${a.op === '>=' ? '漲到' : '跌到'} ${a.value}`;
  if (a.kind === 'field') return `${who}：${condText(a.cond)}`;
  return `選股條件「${a.name}」出現新的股票`;
}

/** 觸發紀錄，新的在前面。每筆的 a 是哪個警示 */
export const hitLog = all => all.flatMap(a => a.hits.map(h => ({ ...h, a }))).sort((x, y) => y.at - x.at || (x.d < y.d ? 1 : -1)).slice(0, 80);

/** 價位對不對；不對就丟錯 */
export function checkPrice(v, close, missing = '請填大於 0 的價位') {
  if (!(v > 0)) throw new Error(missing);
  if (v === close) throw new Error('這就是目前的收盤價，請換一個價位');
  return v;
}
/** 加一個價位警示。比現價高就是「漲到」，比現價低就是「跌到」 */
export function addPrice(code, value, note, { close, date }) {
  const op = value > close ? '>=' : '<=';
  add({ kind: 'price', code, op, value, note, created: date, last: date });
  return op;
}

/** 警示頁的表單。f: { kind, code, watch, value, field, op, num, screen, note }，不對就丟錯 */
export function addFromForm(f, { byCode, date, screens }) {
  const base = { kind: f.kind, note: f.note.trim(), created: date }, code = f.code.trim().toUpperCase(), all = f.kind === 'field' && f.watch;
  if (f.kind !== 'screen' && !all && !byCode.has(code)) throw new Error('找不到這個股票代號');
  if (f.kind === 'price') {
    const { close } = byCode.get(code);
    addPrice(code, checkPrice(Number(f.value), close, '請填價位'), base.note, { close, date });
  } else if (f.kind === 'field') {
    const [cond] = cleanConds([{ field: f.field, op: f.op, value: Number(f.num) }]);
    add({ ...base, code: all ? '*' : code, cond });
  } else {
    const s = screens.find(x => x.id === f.screen); if (!s) throw new Error('請選一組條件');
    add({ ...base, name: s.name, conds: s.conds, market: s.market });
  }
}
