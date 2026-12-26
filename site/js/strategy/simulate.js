// 模擬交易頁的「選策略回測」：有哪些策略可以選，和記住上次選了什麼。跑回測用的是 report.js，跟策略頁同一套。
import * as store from './store.js';
import { cleanSettings } from './backtest.js';
import { compileAny } from './compileAny.js';
import { EXAMPLES } from './examples.js';
import { PINE_EXAMPLES } from './pine/examples.js';
import { isIndicator } from '../indicator/list.js';

const KEY = 'tw-stock-radar.simulate';
const item = (kind, s, id) => { const c = compileAny(s.source); return { key: `${kind}:${id}`, kind, name: s.name, note: s.note || '', source: s.source, pine: Boolean(c.pine), error: c.ok ? null : c.errors[0] }; };

/** 可以選的策略：自己存的在前面，再來是範例。[{ key, kind: 'mine' | 'zh' | 'pine', name, source, pine, error }] */
export function choices() {
  store.start();
  return [...store.getState().list.map(s => item('mine', s, s.id)), ...EXAMPLES.map((s, i) => item('zh', s, i)), ...PINE_EXAMPLES.map((s, i) => item('pine', s, i))].filter(s => !isIndicator(s.source));      // 指標沒有買賣，不能模擬
}
export const onChoices = store.onChange;

/** 上次在這一頁選的 { key, settings }。第一次來：單一股票、近 1 年 */
export function last(code) {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* 壞掉就當沒存過 */ }
  return { key: typeof v?.key === 'string' ? v.key : null, settings: cleanSettings(v?.settings ?? { universe: 'single', code, period: '1y' }) };
}
export function remember(key, settings) {
  try { localStorage.setItem(KEY, JSON.stringify({ key, settings })); } catch { /* 無痕模式：下次再選 */ }
}
