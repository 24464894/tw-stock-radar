// 美股回測：拿使用者自己的歷史資料，跑本站的策略語言。計算用台股同一套（strategy/backtest.js），不收手續費和證交稅，只算滑價。
import { compile } from './strategy/lang.js';
import { isPine } from './strategy/pine/lint.js';
import { EXAMPLES } from './strategy/examples.js';
import * as store from './strategy/store.js';
import { run } from './strategy/runner.js';
import { testDoc, TAIWAN_ONLY } from './usOwn.js';
import { isIndicator } from './indicator/list.js';

/** 這個策略能不能用在美股。能用回傳 ''，不能就回傳原因 */
export function whyNot(source) {
  if (isPine(source)) return 'Pine 策略目前只能測台股';
  const c = compile(source);
  if (!c.ok) return '策略有錯，請先到策略頁修好';
  return c.prog.uses.some(u => TAIWAN_ONLY.includes(u)) ? '用到籌碼或季報，美股沒有這些資料' : '';
}
/** 可以選的策略：自己存的在前面，再來是範例。[{ name, source, mine, no }] */
export function strategies() {
  store.start();
  return [...store.getState().list.filter(s => !isIndicator(s.source)).map(s => ({ name: s.name, source: s.source, mine: true })), ...EXAMPLES.map(s => ({ name: s.name, source: s.source, mine: false }))]
    .map(s => ({ ...s, no: whyNot(s.source) }));
}
export const onStrategies = store.onChange;

export async function test(own, name, source, { capital, slippage }) {
  const doc = testDoc(own, name);
  return run('backtest', { source, docs: [doc], settings: { universe: 'single', code: doc.code, capitalUs: capital, feeUs: 0, slippage } });
}
