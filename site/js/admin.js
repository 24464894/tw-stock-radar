// 管理後台的計算和動作。真正的權限由資料庫把關 (supabase/)，畫面在 ui/accountView.js。
import { admin } from './account.js';

export function adminStats(list, now = Date.now()) {
  const week = 7 * 24 * 3600 * 1000;
  return {
    total: list.length,
    admins: list.filter(u => u.role === 'admin').length,
    disabled: list.filter(u => u.disabled).length,
    newWeek: list.filter(u => now - new Date(u.created_at).getTime() < week).length,
    activeWeek: list.filter(u => u.last_sign_in_at && now - new Date(u.last_sign_in_at).getTime() < week).length,
  };
}

export function filterUsers(list, q) {
  q = q.trim().toLowerCase();
  if (!q) return list;
  return list.filter(u => (u.email || '').toLowerCase().includes(q) || (u.display_name || '').toLowerCase().includes(q));
}

/** act: role 換角色、disable 停用或啟用、delete 刪除 */
export async function changeUser(u, act) {
  if (act === 'role') await admin.setRole(u.id, u.role === 'admin' ? 'user' : 'admin');
  if (act === 'disable') await admin.setDisabled(u.id, !u.disabled);
  if (act === 'delete') await admin.deleteUser(u.id);
}
