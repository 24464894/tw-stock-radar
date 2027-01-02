// 公開策略的讀寫。全部走資料庫函式 (RPC)，權限在 supabase/strategies.sql 裡把關。
import * as account from '../account.js';
import { compileAny, MAX_SOURCE } from './compileAny.js';
import { cleanSettings } from './backtest.js';
import { isIndicator } from '../indicator/list.js';
import { loadRanks, arrange } from './ranks.js';

/** 站長還沒跑 strategies.sql，函式不存在 */
export function isMissing(err) { return ['PGRST202', 'PGRST205', '42883', '42P01'].includes(err?.code); }
export function friendly(err) {
  if (isMissing(err)) return '公開策略還沒開放，請晚點再來';
  return account.friendlyError(err);
}

/** 帳號服務準備好了才有 client；沒登入也可以讀公開策略 */
function client() {
  return new Promise((resolve, reject) => {
    const done = () => { const sb = account.getClient(); if (sb) resolve(sb); else reject(new Error(account.configured() ? '連不上會員伺服器，請重新整理再試' : '會員功能尚未開放')); };
    if (account.getState().ready) { done(); return; }
    const off = account.onAuthChange(st => { if (st.ready) { off(); done(); } });
  });
}
async function rpc(name, args) {
  const { data, error } = await (await client()).rpc(name, args);
  if (error) throw error;
  return data;
}

export const PAGE = 30;
// 站長還沒執行 migrations/010_shared_ranking.sql 之前沒有人數，退回舊的清單（照更新時間），只是不能照「最多人用」排
let counting = true;
/** 現在有沒有在算人數。第一次讀過清單才知道 */
export const counts = () => counting;
async function list(search, page, sort) {
  const ask = { search: search || null, page };
  if (counting) {
    try { return await rpc('list_shared_ranked', { ...ask, sort }); } catch (err) { if (!isMissing(err)) throw err; counting = false; }
  }
  return rpc('list_shared_strategies', ask);
}
// 資料庫的清單沒有說哪一個是指標，要讀內容才知道。看過的記住，內容更新了才重讀
const RAW_MAX = 10, AT_ONCE = 6, kinds = new Map(), stamp = s => `${s.id} ${s.updated_at}`;
async function kindOf(s) {
  const at = stamp(s);
  if (!kinds.has(at)) { const row = (await rpc('get_shared_strategy', { target: s.id }))?.[0]; kinds.set(at, !row ? null : isIndicator(String(row.source ?? '').slice(0, MAX_SOURCE)) ? 'indicator' : 'strategy'); }
  return kinds.get(at);
}
/** 排法：最新、最多人用、回測表現。指標沒有買賣，不能比回測 */
export const sortsOf = kind => ['new', ...(counting ? ['used'] : []), ...(kind === 'strategy' ? ['test'] : [])];
let walk = null;
/**
 * 公開的策略或指標，一頁 PAGE 個。kind 是 'strategy' 或 'indicator'，sort 是 sortsOf() 裡的一種。
 * 回傳 { rows 每一個多一個 place 第幾名, top 排第一的有幾個人用過, more 還有下一頁, capped 太多了，只找了這麼多個, since 人數從哪天開始算, ranks 回測排行的說明 }。回測排行的 rows 多一個 test，見 ranks.js
 */
export async function listKind(kind, search, page, { sort = 'new', base = '' } = {}) {
  const test = sort === 'test', order = test ? 'new' : sort;
  if (!page || walk?.search !== search || walk.order !== order) walk = { search, order, raw: 0, done: false, capped: 0, seen: new Set(), strategy: [], indicator: [] };
  const w = walk, ranks = test ? await loadRanks(base) : null;
  while (!w.done && (test || w[kind].length <= (page + 1) * PAGE)) {
    const rows = await list(search, w.raw++, order), full = rows.length === PAGE;
    for (const s of rows) if (ranks?.by.get(s.id)?.at === s.updated_at) kinds.set(stamp(s), 'strategy');      // 有回測成績的一定是策略，不用再讀內容
    for (let i = 0; i < rows.length; i += AT_ONCE) {
      const part = rows.slice(i, i + AT_ONCE), got = await Promise.all(part.map(kindOf));
      part.forEach((s, j) => { if (got[j] && !w.seen.has(s.id)) { w.seen.add(s.id); w[got[j]].push(s); } });
    }
    if (!full || w.raw >= RAW_MAX) { w.done = true; w.capped = full ? RAW_MAX * PAGE : 0; }
  }
  const all = test ? arrange(w[kind], ranks) : w[kind];
  // 第幾名。人數一樣就同一名，0 人沒有名次；搜尋時只有一部分，也不寫
  const place = s => (search ? 0 : test ? s.test.place ?? 0 : sort === 'used' && s.users ? 1 + all.filter(x => x.users > s.users).length : 0);
  return { rows: all.slice(page * PAGE, (page + 1) * PAGE).map(s => ({ ...s, place: place(s) })), top: all[0]?.users ?? 0, more: all.length > (page + 1) * PAGE, capped: w.capped, since: all[0]?.counted_since ?? null, ranks };
}
/** 登入的會員複製或加到 K 線圖：記一筆，只用來算人數。記不到不影響使用者，所以不等也不報錯 */
export function used(s) { if (counting && !s.mine && account.getState().user) rpc('use_shared_strategy', { target: s.id }).catch(() => {}); }
export const mine = () => rpc('my_shared_strategies');
export const publish = (id, description) => rpc('publish_strategy', { target: id, new_description: description });
export const unpublish = id => rpc('unpublish_strategy', { target: id });
export const report = (id, reason) => rpc('report_shared_strategy', { target: id, new_reason: reason });
export const adminList = () => rpc('admin_shared_strategies');
export const adminRemove = (id, removed, reason) => rpc('admin_set_shared_removed', { target: id, removed, new_reason: reason ?? null });

/**
 * 讀一個公開策略。別人寫的內容一律重新檢查：長度、設定只留看得懂的、語法重新解析。
 * 找不到回傳 null。
 */
export async function get(id) {
  const row = (await rpc('get_shared_strategy', { target: id }))?.[0];
  if (!row) return null;
  const source = String(row.source ?? '').slice(0, MAX_SOURCE);
  return { ...row, source, settings: cleanSettings(row.settings), checked: compileAny(source) };
}
export const linkOf = id => `${location.origin}${location.pathname}#/strategy/public/${id}`;
/** 公開頁顯示的作者名字。沒填名字，或名字看起來像 Email，就不顯示 */
export const authorName = name => (!name || /[@＠]/.test(name) ? '匿名會員' : name);
/** 複製別人的策略時帶走什麼：本金用自己的 */
export function copyOf(s) { const { capital, ...settings } = s.settings; return { name: s.name, source: s.source, settings }; }
