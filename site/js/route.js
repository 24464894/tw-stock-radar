// 網址 (#/chart/2330) → 要開哪一頁。網址是別人會存起來、信裡會附的，改版時不要改掉。
import { isMailPage } from './alertMail.js';

const upper = s => decodeURIComponent(s).toUpperCase();
// 照順序比對開頭
const PAGES = ['recap', 'screener', 'strategy', 'about', 'fund', 'season', 'paper', 'news', 'chips'], LATER = ['alerts', 'heatmap', 'breadth', 'calendar'];

/** 回傳 { page, code, date }。code 只有個股、財報、季節性、我的持股、模擬交易會有，date 只有盤後重點會有 */
export function parseRoute(hash) {
  const h = hash || '#/', starts = p => h.startsWith(`#/${p}`);
  if (starts('account')) return { page: 'account' };
  if (starts('admin')) return { page: 'admin' };
  const m = h.match(/^#\/(?:chart|stock)\/([^/?]+)/);
  if (m) return { page: 'chart', code: upper(m[1]) };
  if (starts('chart')) return { page: 'chart', code: null };
  const page = PAGES.find(starts);
  if (page === 'fund' || page === 'season') { const f = h.match(/^#\/(?:fund|season)\/([^/?]+)/); return { page, code: f ? upper(f[1]) : null }; }
  if (page === 'paper') return { page, code: new URLSearchParams(h.split('?')[1] || '').get('code') };
  if (page === 'recap') return { page, date: h.match(/^#\/recap\/(\d{4}-\d\d-\d\d)$/)?.[1] || null };
  if (page) return { page };
  if (isMailPage(h)) return { page: 'mail' };
  if (starts('holdings')) return { page: 'holdings', code: new URLSearchParams(h.split('?')[1] || '').get('code') };
  return { page: LATER.find(starts) || 'overview' };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/**
 * 策略頁底下的分頁：
 *   #/strategy               我寫的        { tab: 'mine' }
 *   #/strategy/public        公開策略清單   { tab: 'public', id: null }
 *   #/strategy/public/<編號>  一個公開策略   { tab: 'public', id }
 *   #/strategy/review        管理員處理檢舉 { tab: 'review' }
 */
export function parseStrategyRoute(hash) {
  const [, , sub, id] = hash.split('/');
  if (sub === 'review') return { tab: 'review' };
  return sub === 'public' ? { tab: 'public', id: id && UUID.test(id) ? id : null } : { tab: 'mine' };
}
