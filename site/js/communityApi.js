// 交流區的讀寫。全部走資料庫函式 (RPC)，權限、上限和擋廣告都在 supabase/migrations/011_community.sql 裡把關。
import { rpc, friendlyError } from './account.js';
import { cleanPost, shown, fromHoldings, fromPaper } from './community.js';
import * as holdingsBook from './holdingsBook.js';
import * as paperBook from './paperBook.js';

/** 站長還沒跑那份 SQL，函式不存在 */
export const isMissing = err => ['PGRST202', 'PGRST205', '42883', '42P01'].includes(err?.code);
export const friendly = err => (isMissing(err) ? '交流區還沒開放，請晚點再來' : friendlyError(err));

export const PAGE = 20;
export const list = async ({ code = null, mine = false, page = 0 } = {}) => (await rpc('community_list', { p_code: code, p_mine: mine, p_page: page })).map(cleanPost);
export const get = async id => (await rpc('community_list', { p_id: id })).map(cleanPost)[0] || null;
export const thread = id => rpc('community_thread', { p_post: id });
/** 我能不能發言、今天還剩幾次、別人看到的名字。沒登入是 null */
export const me = async () => (await rpc('community_me', {}))[0] || null;

/** t 是一張單，show 是勾了哪些。送出去的就是預覽看到的那一份 */
export function post(t, show) {
  const x = shown(t, show);
  return rpc('community_post', { p_code: x.code, p_source: x.source, p_state: x.state, p_day: x.day, p_days: x.days, p_ret: x.ret, p_cost: x.cost, p_price: x.price, p_qty: x.qty, p_body: x.body });
}
export const comment = (id, body) => rpc('community_comment', { p_post: id, p_body: body });
export const remove = (kind, id) => rpc('community_delete', { p_kind: kind, p_id: id });
export const report = (kind, id, reason) => rpc('community_report', { p_kind: kind, p_id: id, p_reason: reason });
export const block = (kind, id) => rpc('community_block', { p_kind: kind, p_id: id });
export const blocked = () => rpc('community_blocked', {});
export const unblock = id => rpc('community_unblock', { p_id: id });

export const admin = {
  list: () => rpc('admin_community', {}), banned: () => rpc('admin_community_banned', {}),
  set: (kind, id, removed, reason = null) => rpc('admin_community_set', { p_kind: kind, p_id: id, p_removed: removed, p_reason: reason }),
  ban: (kind, id, reason = null) => rpc('admin_community_ban', { p_kind: kind, p_id: id, p_reason: reason }), unban: id => rpc('admin_community_unban', { p_id: id }),
  /** 等著處理的有幾則。讀不到（還沒開放）是 0 */
  waiting: async () => { try { return (await rpc('admin_community', {})).filter(x => x.status !== 'removed').length; } catch { return 0; } },
};

/** 自己可以曬的，只在這台裝置上算，選了、按貼出才會送出去。ctx: { byCode, day, loadStock, exdiv() } */
export async function mineToShare(source, ctx) {
  if (source === 'holdings') { await holdingsBook.refresh(); return fromHoldings(holdingsBook.load(), { byCode: ctx.byCode, day: ctx.day, exdiv: await ctx.exdiv() }); }
  const s = paperBook.load();
  return s ? fromPaper(await paperBook.run(s, ctx)) : [];
}
