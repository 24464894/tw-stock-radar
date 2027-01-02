// 網址 (#/chart/2330) → 要開哪一頁。網址是別人會存起來、信裡會附的，改版時不要改掉。
import { isMailPage } from './alertMail.js';

const upper = s => decodeURIComponent(s).toUpperCase();
// 照順序比對開頭
const PAGES = ['recap', 'screener', 'strategy', 'about', 'fund', 'season', 'dca', 'paper', 'news', 'chips', 'us', 'community'], LATER = ['dividends', 'today', 'alerts', 'heatmap', 'breadth', 'calendar'];

/** 回傳 { page, code, date, tab }。say 只有選股會有。code 只有個股、財報、季節性、定期定額、我的持股、模擬交易、美股會有，tab 和 strategy 只有模擬交易會有，date 只有盤後重點會有 */
export function parseRoute(hash) {
  const h = hash || '#/', starts = p => h.startsWith(`#/${p}`);
  if (starts('tour')) return { page: 'tour', part: h.match(/^#\/tour\/(\w+)$/)?.[1] || null };      // 新手導覽，#/tour/screener 從那一段開始。會馬上換成真的頁面的網址
  if (starts('account')) return { page: 'account' };
  if (starts('admin')) return { page: 'admin', ...(h.startsWith('#/admin/map') && { tab: 'map' }) };      // #/admin 會員，#/admin/map 網站地圖和連動表
  const m = h.match(/^#\/(?:chart|stock)\/([^/?]+)/);
  // #/chart/2330?ind=mine 打開指標選單；?ind=new 打開寫指標的編輯器；?ind=編號 把自己的那個指標加到線圖。沒寫股票就用上次看的
  const ind = /^[\w-]{1,64}$/.exec(new URLSearchParams(h.split('?')[1] || '').get('ind') || '')?.[0], more = ind ? { ind } : {};
  if (m) return { page: 'chart', code: upper(m[1]), ...more };
  if (starts('chart')) return { page: 'chart', code: null, ...more };
  if (starts('indicators')) return { page: 'strategy' };        // 公開指標跟公開策略是同一頁的不同分頁
  const page = PAGES.find(starts);
  if (page === 'fund' || page === 'season' || page === 'dca') { const f = h.match(/^#\/(?:fund|season|dca)\/([^/?]+)/); return { page, code: f ? upper(f[1]) : null }; }
  if (page === 'us') { const u = h.match(/^#\/us\/([^/?]+)/); return { page, code: u ? upper(u[1]) : null }; }
  // #/paper 選策略回測，#/paper/test?code=2330&s=mine:編號 先選好股票或策略；#/paper/manual 自己下單，以前的 #/paper?code=2330（從個股頁帶代號來下單）也是
  if (page === 'paper') {
    const q = new URLSearchParams(h.split('?')[1] || ''), code = q.get('code')?.toUpperCase() || null, test = h.startsWith('#/paper/test');
    return { page, code, tab: !test && (code || h.startsWith('#/paper/manual')) ? 'manual' : 'sim', strategy: test ? q.get('s') : null };
  }
  if (page === 'community') return { page, ...parseCommunityRoute(h) };
  if (page === 'recap') return { page, date: h.match(/^#\/recap\/(\d{4}-\d\d-\d\d)$/)?.[1] || null };
  // #/screener?say=一句話 直接用那句話選股（上方搜尋框找不到股票時用）
  if (page === 'screener') return { page, say: new URLSearchParams(h.split('?')[1] || '').get('say')?.slice(0, 200) || null };
  if (page) return { page };
  if (isMailPage(h)) return { page: 'mail' };
  if (starts('holdings')) return { page: 'holdings', code: new URLSearchParams(h.split('?')[1] || '').get('code') };
  return { page: LATER.find(starts) || 'overview' };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/**
 * 交流區底下的分頁：
 *   #/community              全部。?code=2330 只看一檔
 *   #/community/mine         我的貼文和封鎖的人
 *   #/community/post/<編號>   一篇貼文和留言
 *   #/community/new          打開曬單的對話框。?from=holdings&code=2330 先選好從哪裡帶、哪一檔（from 還可以是 paper、manual）
 *   #/community/review       管理員處理檢舉
 */
export function parseCommunityRoute(hash) {
  const [path, query] = hash.split('?'), [, , sub, id] = path.split('/'), q = new URLSearchParams(query || ''), c = (q.get('code') || '').toUpperCase(), code = /^\d[0-9A-Z]{3,7}$/.test(c) ? c : null;
  if (sub === 'post') return UUID.test(id || '') ? { tab: 'post', id } : { tab: 'all', code: null };
  if (sub === 'new') return { tab: 'new', code, from: ['holdings', 'paper', 'manual'].includes(q.get('from')) ? q.get('from') : null };
  return sub === 'mine' || sub === 'review' ? { tab: sub } : { tab: 'all', code };
}

/**
 * 策略頁底下的分頁：
 *   #/strategy               我的策略      { tab: 'mine' }。#/strategy?edit=<編號> 直接打開那一個，多一個 edit
 *   #/strategy/public        公開策略清單   { tab: 'public', id: null, kind: 'strategy' }
 *   #/indicators             公開指標清單   { tab: 'public', id: null, kind: 'indicator' }
 *                           兩個清單都可以加 ?sort=new 最新、?sort=used 最多人用、?sort=test 回測表現，多一個 sort。沒寫就由畫面決定先看哪一種
 *   #/strategy/public/<編號>  一個公開的策略或指標 { tab: 'public', id }，讀到內容才知道是哪一種
 *   #/strategy/review        管理員處理檢舉 { tab: 'review' }
 */
export function parseStrategyRoute(hash) {
  const [path, query] = hash.split('?'), [, , sub, id] = path.split('/'), q = new URLSearchParams(query || ''), edit = q.get('edit'), sort = ['new', 'used', 'test'].includes(q.get('sort')) && { sort: q.get('sort') };
  if (path.startsWith('#/indicators')) return { tab: 'public', id: null, kind: 'indicator', ...sort };
  if (sub === 'review') return { tab: 'review' };
  if (sub === 'public' && id && UUID.test(id)) return { tab: 'public', id, kind: 'strategy' };
  return sub === 'public' ? { tab: 'public', id: null, kind: 'strategy', ...sort } : { tab: 'mine', ...(edit && { edit }) };
}
