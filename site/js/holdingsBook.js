// 我的持股的紀錄本：讀、存、合併、匯出匯入，和查完整歷史。計算在 holdings.js，畫面在 ui/holdingsView.js。
// 這是使用者真的買賣紀錄：只存在這台裝置或自己的帳號，不寫進任何記錄檔，也不放進網址。
import * as H from './holdings.js';
import * as userdata from './userdata.js';
import * as longHistory from './longHistory.js';
import { usStock } from './holdingsUs.js';
import { dashSymbol } from './us.js';
import { isUs } from './stockPages.js';
import { YEAR_BACK } from './divcal.js';

const KIND = 'holdings', KEY = 'main';
export const load = () => H.clean(userdata.get(KIND, KEY));
// 登入時，沒登入前記的和帳號裡的合在一起，一筆都不丟
userdata.onMerge(KIND, (cloud, local) => { 
  const a = H.clean(cloud), b = H.clean(local), { rows } = H.union(a.rows, b.rows);
  if (rows.length > H.LIMIT_ROWS) throw new Error('兩邊加起來太多筆');       // 不合併，這台裝置的先留著
  return H.dump({ ...a, look: a.look || b.look, rows });
});
export const where = () => userdata.syncStatus(KIND);
export const refresh = () => userdata.refresh(KIND);

function save(s) {
  if (s.rows.length > H.LIMIT_ROWS) throw new Error(`最多記 ${H.LIMIT_ROWS} 筆`);
  userdata.set(KIND, KEY, H.dump(s), { silent: true });
}
/** 先拿最新的一份（別台裝置可能改過），改完再存 */
async function change(fn) { await refresh(); const s = load(); fn(s); s.rows.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)); save(s); return s; }
const find = (s, row) => { const i = s.rows.findIndex(r => H.same(r, row)); if (i < 0) throw new Error('這一筆已經在別的地方改過了，請重新整理'); return i; };

export const today = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
/** 新增一筆；給 old 就是修改那一筆。回傳存好的那一筆 */
export const put = async (form, old = null) => { const row = H.makeRow(form, today()); await change(s => { if (old) s.rows.splice(find(s, old), 1, row); else s.rows.push(row); if (Number.isFinite(form.discount)) s.discount = Math.min(100, Math.max(0, form.discount)); }); return row; };
export const remove = row => change(s => { s.rows.splice(find(s, row), 1); });
/** 要不要查。持股清單比單看一檔更私密，所以就算「完整歷史」本來就開著，也要在這一頁同意過才查。在這一頁接上 token 也算同意，那裡寫了會查什麼 */
export const setLook = async v => { await change(s => { s.look = v; }); if (!v) await longHistory.forgetHolds(); };
export const mayLook = async () => load().look && await longHistory.isOn(true);
export const clear = () => { userdata.set(KIND, KEY, null, { silent: true }); return longHistory.forgetHolds(); };
let signedIn = false;
userdata.onChange(kind => { if (kind !== 'status') return; const now = userdata.syncStatus() !== 'local'; if (signedIn && !now) longHistory.forgetHolds(); signedIn = now; });
/** 匯入。replace = 換掉現在的；不然就合併，完全一樣的不重複加。回傳真的加了幾筆 */
export async function add(rows, replace = false) { let n = rows.length; await change(s => { if (replace) s.rows = [...rows]; else { const u = H.union(s.rows, rows); s.rows = u.rows; n = u.added; } }); return n; }
/** 檔案 → 文字。台灣的 Excel 和券商常存成 Big5 */
export function decode(buf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('big5').decode(buf); } }

/**
 * 查每一檔從第一次買進起（至少一年多）的收盤價和除權息，加上比較用的 0050。美股查日 K 和還原價。用的是使用者自己的 FinMind token，沒有 token 或沒在這一頁同意就不會查。
 * FinMind 會看到查了哪些代號，不會看到股數和金額。回傳 { long: Map, bad: [代號], why: 停下來的原因 }，why 是錯誤物件。
 */
export async function loadLong(rows, onStep = () => {}) {
  const first = new Map(); let all = null;
  for (const r of rows) { if (!first.has(r.code) || r.d < first.get(r.code)) first.set(r.code, r.d); if (r.k !== 'i' && r.k !== 'a' && (!all || r.d < all)) all = r.d; }
  if (all && !(first.get(H.BENCH) < all)) first.set(H.BENCH, all);
  // 往前多抓幾天，買進那天沒開盤也有前一天的收盤價可以用
  const list = [...first], long = new Map(), bad = []; let why = null, n = 0;
  const back = d => new Date(Date.parse(d) - 14 * 864e5).toISOString().slice(0, 10);
  // 至少查到一年多以前：剛買的股票，股利月曆要看得到它去年配了多少，持股分析要看它這一年的漲跌
  const year = back(new Date(Date.parse(today()) - YEAR_BACK * 864e5).toISOString().slice(0, 10)), since = d => (back(d) < year ? back(d) : year);
  const work = async () => {
    for (let x = list.shift(); x; x = list.shift()) {
      if (why) { bad.push(x[0]); continue; }
      try { long.set(x[0], isUs(x[0]) ? { us: await usBars(x[0], since(x[1])) } : await longHistory.getHold(x[0], since(x[1]))); } catch (err) { bad.push(x[0]); if (err instanceof longHistory.LimitError || longHistory.needsToken(err)) why ??= err; }
      onStep(++n, first.size);
    }
  };
  await Promise.all([work(), work(), work()]);
  return { long, bad, why };
}

async function usBars(code, from) {
  const symbol = dashSymbol(code); if (!symbol) throw new Error(`FinMind 查不了 ${code} 這種代號`);
  return longHistory.getUsHold(symbol, from);
}
/** ctx: summarize 要的，再加 us: data.usQuotes() 的結果、fx: fx.js 的 rates()。沒有美股時這兩個可以不給 */
export function summary(s, { us, fx, ...ctx }) {
  const by = new Map(); s.rows.forEach((r, i) => { if (isUs(r.code)) by.set(r.code, [...(by.get(r.code) || []), { ...r, i }]); });
  const list = [...by].map(([code, rows]) => usStock(code, rows, { quote: us?.by.get(code), date: us?.date, splits: us?.splits, bars: ctx.long?.get(code)?.us ?? null, fx }));
  return H.summarize(s, { ...ctx, us: list });
}

/** 記一筆時的試算和提醒。bar 是那天的 K 線（本站有的日子才有） */
export function estimate(state, form, { byCode, bar, known, us, fx }) {
  const code = String(form.code || '').trim().toUpperCase(), foreign = isUs(code), qty = Number(form.qty), px = Number(form.px), warn = [];
  const x = foreign ? us?.by.get(code) : byCode.get(code), c = qty > 0 && px > 0 ? H.costs(form.k, code, qty, px, form.discount, form.d) : { fee: 0, tax: 0 };
  if (foreign ? code && us && !x : code.length >= 4 && !x) warn.push('網站沒有這檔的現價，可能打錯，或是已經下市、還在興櫃。還是可以記。');
  if (H.isDay(form.d) && H.isWeekend(form.d)) warn.push('那天是週末，確認一下日期。');
  if (bar && px > 0 && form.k !== 'i' && form.k !== 'a' && (px > bar[2] * 1.001 || px < bar[3] * 0.999)) warn.push(`那天的價格在 ${bar[3]} 到 ${bar[2]} 之間，確認一下成交價。`);
  if (form.k === 's' && x && qty > 0 && known !== null && qty > known) warn.push(known > 0 ? `算到那天的庫存是 ${known.toLocaleString()} 股，賣得比較多。` : '那天之前沒有這檔的買進紀錄。');
  const rate = foreign ? Number(form.fx) || (H.isDay(form.d) && fx?.at(form.d)) || null : null;
  if (foreign && H.isDay(form.d) && fx && !rate) warn.push(fx.first && form.d < fx.first ? `${fx.first.slice(0, 4)} 年以前的匯率查不到，請自己填。` : '查不到那天的匯率，請自己填。');
  if (state.rows.length >= H.LIMIT_ROWS && !form.old) warn.push(`已經記滿 ${H.LIMIT_ROWS} 筆。`);
  return { ...c, us: foreign, rate, name: x?.name || '', amount: qty > 0 && px >= 0 ? qty * px : null, warn };
}
/** 到 day 那天賣出前，算得到的庫存。old 是正在修改的那一筆，不算進去 */
export function stockOn(state, code, day, { exdiv, long, old = null }) {
  let skip = old; const rows = state.rows.filter(r => { if (skip && H.same(r, skip)) { skip = null; return false; } return r.code === code && r.d <= day; });
  const ev = H.joinEvents(long?.has(code) ? H.toEvents(long.get(code)) : [], H.ownEvents(exdiv, code, day)).filter(e => e.d <= day);
  return H.replay(rows, ev).qty;
}
