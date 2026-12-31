// 管理後台的計算和動作。真正的權限由資料庫把關 (supabase/)，畫面在 ui/accountView.js。
import { admin } from './account.js';

/** 隱藏的會員不算進人數，只另外說有幾個 */
export function adminStats(all, now = Date.now()) {
  const list = all.filter(u => !u.hidden);
  const week = 7 * 24 * 3600 * 1000;
  return {
    total: list.length,
    hidden: all.length - list.length,
    admins: list.filter(u => u.role === 'admin').length,
    disabled: list.filter(u => u.disabled).length,
    newWeek: list.filter(u => now - new Date(u.created_at).getTime() < week).length,
    activeWeek: list.filter(u => u.last_sign_in_at && now - new Date(u.last_sign_in_at).getTime() < week).length,
  };
}

/** withHidden：也列出已隱藏的 */
export function filterUsers(list, q, withHidden = false) {
  if (!withHidden) list = list.filter(u => !u.hidden);
  q = q.trim().toLowerCase();
  if (!q) return list;
  return list.filter(u => (u.email || '').toLowerCase().includes(q) || (u.display_name || '').toLowerCase().includes(q));
}

/** 資料庫還沒跑 009_hide_members.sql 就沒有 hidden 這一欄 */
export const canHide = list => list.some(u => typeof u.hidden === 'boolean');
/** 勾選的人裡面，按「隱藏」或「取消隱藏」會改到哪些。自己和管理員不能隱藏 */
export const hideTargets = (list, picked, value, me) => list.filter(u => picked.has(u.id) && u.hidden !== value && (!value || (u.id !== me && u.role !== 'admin')));
export const setHidden = (list, value) => admin.setHidden(list.map(u => u.id), value);

/** act: role 換角色、disable 停用或啟用、delete 刪除 */
export async function changeUser(u, act) {
  if (act === 'role') await admin.setRole(u.id, u.role === 'admin' ? 'user' : 'admin');
  if (act === 'disable') await admin.setDisabled(u.id, !u.disabled);
  if (act === 'delete') await admin.deleteUser(u.id);
}
