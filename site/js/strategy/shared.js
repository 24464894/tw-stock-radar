// 公開策略的讀寫。全部走資料庫函式 (RPC)，權限在 supabase/strategies.sql 裡把關。
import * as account from '../account.js';
import { compileAny, MAX_SOURCE } from './compileAny.js';
import { cleanSettings } from './backtest.js';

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
export const list = (search, page) => rpc('list_shared_strategies', { search: search || null, page });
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
