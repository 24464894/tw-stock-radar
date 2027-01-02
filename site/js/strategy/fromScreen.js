// 把選股條件換成可以回測的策略（中文寫法）。欄位的算法要跟 fetcher/ 算 snapshot.json 的一樣，tests/test_links_js.py 會比對。
// 沒有每天歷史的欄位（市值、本益比、大戶持股…）換不了，會列出來告訴使用者。
import { FIELD, ADJ } from '../fields.js';
import { INDUSTRY, condText, usesAdj } from '../screener.js';

const ma = n => `均線(${n})`, streak = x => `(連續(${x} > 0) - 連續(${x} < 0))`;
/** 選股欄位 → 策略裡的寫法 */
export const RULE_OF = {
  close: '收盤', chg_pct: '漲跌幅', volume: '成交量', vol_ma20: '均線(成交量, 20)', vol_ratio: '量比(20)', high20: '近高(20)[1]', value: '(成交金額 / 10000)',
  chg5: '變化率(5)', chg20: '變化率(20)', chg60: '變化率(60)', up_streak: streak('漲跌幅'),
  high60: '近高(60)', low60: '近低(60)', from_high60: '((收盤 / 近高(60) - 1) * 100)', from_low60: '((收盤 / 近低(60) - 1) * 100)',
  ma5: ma(5), ma10: ma(10), ma20: ma(20), ma60: ma(60), bias5: '乖離率(5)', bias20: '乖離率(20)', bias60: '乖離率(60)',
  k: 'k(9)', d: 'd(9)', dif: 'dif()', dea: 'dea()', osc: 'osc()', rsi6: 'rsi(6)', rsi14: 'rsi(14)',
  boll_up: '布林上軌(20, 2)', boll_low: '布林下軌(20, 2)', boll_pos: '((收盤 - 布林下軌(20, 2)) / (布林上軌(20, 2) - 布林下軌(20, 2)) * 100)', boll_bw: '((布林上軌(20, 2) - 布林下軌(20, 2)) / 均線(20) * 100)',
  atr_pct: '(atr(14) / 收盤 * 100)', wr14: '((收盤 - 近高(14)) / (近高(14) - 近低(14)) * 100)',
  foreign: '外資', trust: '投信', dealer: '自營商', insti_total: '三大法人', foreign_5d: '合計(外資, 5)', trust_5d: '合計(投信, 5)', insti_5d: '合計(三大法人, 5)', insti_20d: '合計(三大法人, 20)',
  foreign_streak: '連續(外資 > 0)', trust_streak: '連續(投信 > 0)', insti_streak: streak('三大法人'), insti_pct: '(三大法人 / 成交量 * 100)',
  margin: '融資', margin_chg: '融資增減', margin_chg_5d: '變化(融資, 5)', margin_pct_5d: '變化率(融資, 5)', margin_pct_20d: '變化率(融資, 20)', short: '融券', short_chg: '融券增減', short_ratio: '(融券 / 融資 * 100)',
  rev_yoy: '營收年增', rev_cum_yoy: '累計營收年增', eps_ytd: '累計EPS', gm: '毛利率', om: '營業利益率', nm: '純益率',
  kd_golden: '上穿(k(9), d(9))', kd_death: '下穿(k(9), d(9))', macd_golden: '上穿(dif(), dea())', macd_death: '下穿(dif(), dea())', ma5_cross_ma20: `上穿(${ma(5)}, ${ma(20)})`,
  above_ma20: `收盤 > ${ma(20)}`, above_ma60: `收盤 > ${ma(60)}`, break_high20: '收盤 > 近高(20)[1]', new_high60: '最高 >= 近高(60)', new_low60: '最低 <= 近低(60)',
};
const OP = { '=': '==' };
function rule(c) {
  if (c.field === INDUSTRY || !RULE_OF[c.field] || (c.rhsField && !RULE_OF[c.rhsField])) return null;
  if (FIELD[c.field].type === 'bool') return RULE_OF[c.field];
  return `${RULE_OF[c.field]} ${OP[c.op] || c.op || '>'} ${c.rhsField ? RULE_OF[c.rhsField] : c.value}`;
}

/**
 * 選股條件 → 策略。回傳 { name, source, settings, skipped }：skipped 是換不了的條件（給人看的字）。
 * 一個都換不了就丟錯。
 */
export function fromScreen({ name, conds, market = 'all', onlyWatch = false }) {
  const adj = usesAdj(conds); conds = conds.filter(c => c.field !== ADJ);
  const done = conds.map(c => [c, rule(c)]), used = done.filter(([, r]) => r).map(([, r]) => r), skipped = done.filter(([, r]) => !r).map(([c]) => condText(c));
  if (!conds.length) throw new Error('請先加一個條件');
  if (!used.length) throw new Error(`這些條件沒有每天的歷史，不能回測：${skipped.join('、')}`);
  const source = `# 從選股條件換過來的
買進: ${used.join('\n  而且 ')}

# 選股條件沒有說什麼時候賣，先用這兩行，請改成你要的
停損: 8%
最長持有: 20
`;
  return { name: String(name || '').trim().slice(0, 40) || '選股條件', source, settings: { universe: onlyWatch ? 'watchlist' : market, ...(adj && { adj: true }) }, skipped };
}
