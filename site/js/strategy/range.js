// 「這個選擇可以選哪一段時間」。回測前先告訴使用者，不用跑了才知道沒有資料。
import { loadStock } from '../chart.js';
import { getWatchlist, DEFAULT_WATCHLIST } from '../store.js';
import { isOn, extend } from '../longHistory.js';
import { periodDays } from './period.js';
import { finmindOwn } from '../usOwn.js';
import { dayBars } from '../us.js';
import { isUs } from '../stockPages.js';

/**
 * onRange 會叫一次或兩次：先說本站自己的歷史，單一股票再向 FinMind 查多年的（跟打開線圖一樣，暫存過的不用再查）。
 * { from, to, more: 還在查更早的, long: true 多年 | false 沒接 token 或關掉了 | null 查不到（原因在 why）, markets: 各市場從哪天開始 }，from 是 null 代表不知道
 * env: { base, byCode, since: { TWSE, TPEx }, last, usDays() 本站的美股日 K }
 */
export async function findRange(set, env, onRange) {
  const to = env.last;
  if (set.universe !== 'single') {
    const codes = set.universe === 'watchlist' ? getWatchlist() ?? DEFAULT_WATCHLIST : null;
    const used = new Set(codes ? codes.map(c => env.byCode.get(c)?.market).filter(Boolean) : set.universe === 'all' ? ['TWSE', 'TPEx'] : [set.universe]);
    const markets = ['TWSE', 'TPEx'].filter(m => used.has(m) && env.since?.[m]).map(m => ({ market: m, from: env.since[m] }));
    onRange({ from: markets.map(m => m.from).sort()[0] ?? null, to, markets });
    return;
  }
  if (isUs(set.code)) {
    const span = bars => ({ from: bars[0]?.[0] ?? null, to: bars.at(-1)?.[0] ?? null });
    const own = span(dayBars(await env.usDays().catch(() => ({ stocks: [] })), set.code)), on = typeof indexedDB !== 'undefined' && await isOn(true);
    onRange({ ...own, us: true, more: on, long: on ? null : false });
    if (!on) return;
    try { onRange({ ...span((await finmindOwn(set.code)).bars), us: true, long: true }); } catch (err) { onRange({ ...own, us: true, long: null, why: err.message }); }
    return;
  }
  if (!env.byCode.has(set.code)) { onRange({ from: null, to }); return; }
  let doc;
  try { doc = await loadStock(env.base, set.code); } catch { onRange({ from: null, to }); return; }
  const span = d => ({ from: d.bars[0]?.[0] ?? null, to: d.bars.at(-1)?.[0] ?? to });
  const on = typeof indexedDB !== 'undefined' && await isOn(true);
  onRange({ ...span(doc), more: on, long: on ? null : false });
  if (!on) return;
  try { onRange({ ...span(await extend(doc)), long: true }); } catch (err) { onRange({ ...span(doc), long: null, why: err.message }); }
}

/** 日期欄要顯示哪兩天：選「近 1 年」就換算出來，超出資料的部分縮到有資料的地方 */
export function shownDays(set, range) {
  const { start, end } = periodDays(set, range.to);
  if (set.period === 'custom') return { start: start || range.from || '', end: end || range.to || '' };
  return { start: start && range.from && start < range.from ? range.from : start || range.from || '', end: range.to || '' };
}
/** 資料沒有那麼長，選了也只會跟「全部」差不多 */
export const outOfReach = (period, range) => { const { start } = periodDays({ period }, range.to); return Boolean(start && range.from && !range.more && start < range.from); };
/** 使用者改了其中一個日期 → 新的設定 */
export const pickDays = (set, days) => ({ ...set, period: 'custom', ...days });
