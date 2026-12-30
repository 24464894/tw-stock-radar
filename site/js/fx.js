// 美元兌台幣匯率。data/fx.json 由 fetcher/fx.py 每晚更新：{ rows: [[日期, 1 美元換多少台幣]] }，2008 年起。
import { priceAt } from './holdings.js';

const OLD = 14 * 864e5;      // 長假最多十天左右。超過兩週就是真的沒有資料
/** 匯率檔（讀不到是 null）→ { now: [日期, 匯率] | null, first: 最早的日期, at(日期) }。那天沒有就用之前最近一天的；查不到是 null */
export function rates(doc) {
  const rows = doc?.rows || [], find = priceAt(rows.map(r => [r[0], r]));
  return { now: rows.at(-1) ?? null, first: rows[0]?.[0] ?? null, at: d => { const r = find(d); return r && Date.parse(d) - Date.parse(r[0]) <= OLD ? r[1] : null; } };
}
