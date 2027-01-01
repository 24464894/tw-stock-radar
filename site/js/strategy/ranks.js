// 公開策略的回測排行：大家用同一段時間、同一批股票、同樣的成本比。
// 數字每次發佈網站前由 ranker/rank.mjs 算好，放在 data/ranks.json，只有公開編號和數字；名稱和作者由網頁向資料庫要，隱藏或下架的就不會出現。
import { num } from '../format.js';

/** 每個策略都照這個設定跑，不管作者自己選什麼。每一檔股票各用這些本金單獨跑，再把全部股票平均 */
export const RULES = { universe: 'TWSE', period: '6m', capital: 100000, discount: 60, slippage: 0.1 };
/** 賣掉的交易少於 MIN_TRADES 筆，或平均用到的資金不到 MIN_USED %，就不排名次：幾乎沒有進場的，碰巧就會排在最前面 */
export const MIN_TRADES = 100, MIN_USED = 5;
/** 不排名次的原因。few 買賣太少、idle 幾乎沒進場、ahead 用到還沒發生的價格、error 跑不出來、slow 跑太久 */
export const BAD = ['few', 'idle', 'ahead', 'error', 'slow'];

const ok = v => typeof v === 'number' && Number.isFinite(v), day = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v);
/** 檔案 → { from, to, days, stocks, hold, by: Map(編號 → { at, ret, dd, trades, used } 或 { at, bad }) }，格式不對是 null */
export function cleanRanks(doc) {
  if (doc?.version !== 1 || !day(doc.from) || !day(doc.to) || ![doc.days, doc.stocks, doc.hold].every(ok) || !Array.isArray(doc.rows)) return null;
  const by = new Map();
  for (const r of doc.rows) {
    if (typeof r?.id !== 'string' || typeof r.at !== 'string') continue;
    if (BAD.includes(r.bad)) by.set(r.id, { at: r.at, bad: r.bad });
    else if ([r.ret, r.dd, r.trades, r.used].every(ok)) by.set(r.id, { at: r.at, ret: r.ret, dd: r.dd, trades: r.trades, used: r.used });
  }
  return { from: doc.from, to: doc.to, days: doc.days, stocks: doc.stocks, hold: doc.hold, by };
}

/**
 * 把公開策略排好：有名次的照報酬從高到低，其他的跟在後面並寫原因。
 * 回傳 [{ ...策略, test: { place 第幾名, ret, … } 或 { bad } }]。bad 多兩種：'edited' 算完以後作者改過，'wait' 還沒算到
 */
export function arrange(rows, ranks) {
  const all = rows.map(s => { const r = ranks?.by.get(s.id); return { ...s, test: !r ? { bad: 'wait' } : r.at !== s.updated_at ? { bad: 'edited' } : r }; });
  const good = all.filter(s => !s.test.bad).sort((a, b) => b.test.ret - a.test.ret || b.test.dd - a.test.dd || (a.id < b.id ? -1 : 1));
  return [...good.map((s, i) => ({ ...s, test: { ...s.test, place: i + 1 } })), ...all.filter(s => s.test.bad)];
}

const kept = new Map();
/** 讀 data/ranks.json。還沒有這個檔案、讀不到都是 null，下次打開再試 */
export function loadRanks(base) {
  if (!kept.has(base)) kept.set(base, fetch(`${base}ranks.json`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(cleanRanks).catch(() => null).then(r => { if (!r) kept.delete(base); return r; }));
  return kept.get(base);
}
/** 畫面上說明用的數字 */
export const facts = r => ({ from: r.from, to: r.to, stocks: num(r.stocks, 0), capital: num(RULES.capital, 0), hold: r.hold });
