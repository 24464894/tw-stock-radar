// 假的交流區資料庫：照 supabase/migrations/011_community.sql 的規則回答，只做瀏覽器測試用得到的部分。真的規則在 tests/test_community_sql.py 測。
import { uuid } from './cloud.mjs';

export const memberTag = id => id.slice(-5).toUpperCase();
export function communityRpc(cloud, a, uid, p, admin) {
  const T = cloud.t, D = (cloud.community ||= { posts: [], comments: [], reports: [], blocks: [], bans: [] });
  const fail = message => { throw Object.assign(new Error(message), { code: 'P0001' }); };
  const who = id => T.profiles.find(q => q.id === id), name = id => who(id)?.display_name || '匿名會員', of = kind => (kind === 'post' ? D.posts : D.comments), find = () => of(a.p_kind).find(x => x.id === a.p_id) || fail('找不到這則內容');
  const banned = id => D.bans.some(x => x.id === id), off = id => Boolean(who(id)?.disabled), hidden = id => off(id) || banned(id) || D.blocks.some(k => k.user_id === uid && k.blocked === id);
  const view = x => ({ ...x, user_id: undefined, cleared: undefined, status: x.status === 'public' && (off(x.user_id) || banned(x.user_id)) ? 'author' : x.status, author: name(x.user_id), tag: memberTag(x.user_id), staff: who(x.user_id)?.role === 'admin', mine: x.user_id === uid });
  const see = x => (x.user_id === uid || admin || (x.status === 'public' && !hidden(x.user_id)));
  const speak = body => { if (!uid) fail('請先登入'); if (banned(uid)) fail('你目前不能在交流區發言，有疑問請寫信給站長'); if (/https?:|\.com/i.test(body)) fail('不能放網址'); if (/line/i.test(body)) fail('不能放聯絡方式或群組'); };
  const need = () => { if (!admin) fail('需要管理員權限'); };
  const base = () => ({ id: uuid(), user_id: uid, status: 'public', removed_reason: null, created_at: new Date(Date.parse('2026-12-23T11:00:00Z') + (D.posts.length + D.comments.length) * 60000).toISOString() });
  return {
    community_list: () => D.posts.filter(x => (a.p_id ? x.id === a.p_id && see(x) : a.p_mine ? x.user_id === uid : x.status === 'public' && !hidden(x.user_id)) && (!a.p_code || x.code === a.p_code))
      .sort((x, y) => (x.created_at < y.created_at ? 1 : -1)).slice((a.p_page || 0) * 20, ((a.p_page || 0) + 1) * 20).map(x => ({ ...view(x), comments: D.comments.filter(c => c.post_id === x.id && c.status === 'public' && !hidden(c.user_id)).length })),
    community_thread: () => D.comments.filter(c => c.post_id === a.p_post && see(c)).map(view),
    community_me: () => (uid ? [{ why: banned(uid) ? 'banned' : cloud.newMember ? 'new' : null, reason: D.bans.find(x => x.id === uid)?.reason ?? null, name: name(uid), tag: memberTag(uid), posts_left: 5 - D.posts.filter(x => x.user_id === uid).length, comments_left: 30 }] : []),
    community_post: () => { speak(a.p_body); const x = { ...base(), code: a.p_code, source: a.p_source, state: a.p_state, day: a.p_day, days: a.p_days, ret: a.p_ret, cost: a.p_cost, price: a.p_price, qty: a.p_qty, body: a.p_body }; D.posts.push(x); return x.id; },
    community_comment: () => { speak(a.p_body); const x = { ...base(), post_id: a.p_post, body: a.p_body }; D.comments.push(x); return x.id; },
    community_delete: () => { const x = find(); if (x.user_id !== uid) fail('找不到這則內容'); of(a.p_kind).splice(of(a.p_kind).indexOf(x), 1); },
    community_report: () => { const x = find(); D.reports.push({ id: x.id, by: uid, reason: a.p_reason }); if (new Set(D.reports.filter(r => r.id === x.id).map(r => r.by)).size >= 3 && !x.cleared) x.status = 'hidden'; },
    community_block: () => { D.blocks.push({ id: uuid(), user_id: uid, blocked: find().user_id }); },
    community_blocked: () => D.blocks.filter(k => k.user_id === uid).map(k => ({ id: k.id, name: name(k.blocked), tag: memberTag(k.blocked) })),
    community_unblock: () => { D.blocks = D.blocks.filter(k => !(k.id === a.p_id && k.user_id === uid)); },
    admin_community: () => { need(); return [['post', D.posts], ['comment', D.comments]].flatMap(([kind, l]) => l.filter(x => !off(x.user_id)).map(x => ({ ...view(x), status: x.status, kind, post_id: x.post_id || x.id, code: x.code || D.posts.find(q => q.id === x.post_id)?.code, author_email: who(x.user_id).email, banned: banned(x.user_id), reasons: D.reports.filter(r => r.id === x.id).map(r => r.reason) }))).map(x => ({ ...x, report_count: x.reasons.length })).filter(x => x.report_count || x.status !== 'public'); },
    admin_community_set: () => { need(); const x = find(); x.status = a.p_removed ? 'removed' : 'public'; x.removed_reason = a.p_reason; if (!a.p_removed) { x.cleared = true; D.reports = D.reports.filter(r => r.id !== x.id); } },
    admin_community_ban: () => { need(); D.bans.push({ id: find().user_id, reason: a.p_reason }); },
    admin_community_banned: () => { need(); return D.bans.map(x => ({ id: x.id, name: name(x.id), tag: memberTag(x.id), email: who(x.id).email, reason: x.reason })); },
    admin_community_unban: () => { need(); D.bans = D.bans.filter(x => x.id !== a.p_id); },
  };
}
/** 直接放一篇別人貼的 */
export function addPost(cloud, user, o = {}) {
  const f = communityRpc(cloud, { p_code: '2330', p_source: 'manual', p_state: 'open', p_day: '2026-12-23', p_days: 12, p_ret: 8.35, p_cost: null, p_price: null, p_qty: null, p_body: '', ...o }, user, null, false);
  return f.community_post();
}
export const addComment = (cloud, user, post, body) => communityRpc(cloud, { p_post: post, p_body: body }, user, null, false).community_comment();
