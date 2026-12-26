// 策略警示：用存好的策略，找出今天符合「買進」的股票。警示本身在 ../alerts.js，這裡只負責跑策略。
import * as store from './store.js';
import { kindOf } from '../indicator/list.js';
import { lintPine } from './pine/lint.js';

/** 策略清單讀好了嗎。登入後要等一下 */
export function ready() { store.start(); return !store.getState().loading; }
/** 警示用的是哪一個策略。登入後編號會換掉，所以也用名字找。找不到就是刪掉了 */
export const strategyOf = a => { const { list } = store.getState(); return list.find(s => s.id === a.strategy) || list.find(s => s.name === a.name) || null; };
/** 可以設警示的策略：自己存好的。指標要有寫 alertcondition() 才算，signal 是 true */
export const saved = () => { store.start(); return store.getState().list.flatMap(s => (kindOf(s.source) !== 'indicator' ? [{ id: s.id, name: s.name }] : lintPine(s.source).pine.signal ? [{ id: s.id, name: s.name, signal: true }] : [])); };
export const onSaved = store.onChange;

const gaveUp = new Set();      // 這次打開網站已經跑過、跑不出來的，不要每換一頁又重跑
/** 回傳今天符合的代號；策略不在了、資料還不是今天的，回傳 null（下次再查） */
export async function scan(a, { base, date }) {
  const s = ready() && strategyOf(a);
  if (!s) return null;
  const key = `${a.scope} ${s.source}`;
  if (gaveUp.has(key)) return null;
  gaveUp.add(key);
  const { runStrategy } = await import('./report.js');       // 沒有策略警示的人不用下載
  const r = await runStrategy('screen', { source: s.source, settings: { ...s.settings, universe: a.scope === 'all' ? 'all' : 'watchlist' }, base });
  if (r.date !== date) return null;
  gaveUp.delete(key);
  return (r.pine ? r.rows.filter(x => x.now) : r.rows).map(x => x.code);      // Pine 的掛單還沒成交，不算
}
