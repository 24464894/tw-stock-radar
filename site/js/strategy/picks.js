// 「用指標當條件」可以選什麼：線圖上的每一個內建指標 (studies.js)，在策略裡怎麼寫。
// studies.js 加了新的指標，這裡也要回答一列：寫出每條線的寫法，或用 no 說為什麼不能用。漏了測試會失敗。
//
//   zh(p)       中文寫法：{ 線的代號: 算式 }
//   pine(p, v)  Pine 寫法：{ setup: [先算好的幾行], 線的代號: 算式 }，v 是變數名稱的前綴
//   first       打開時先填好的條件：[左邊, 比法, 右邊]
import { STUDY, STUDIES } from '../studies.js';
import { PATTERN } from '../ta.js';
import { PATTERNS } from './lang.js';
import { word } from '../i18n.js';

const N = (k, label, def, min = 1, max = 250, step = 1) => ({ k, label, def, min, max, step });
const NO_CHIPS = 'Pine 裡沒有籌碼資料。用中文寫的策略才可以選';
const one = (label, zh, pine, first) => ({ lines: [['v', label]], zh: p => ({ v: zh(p) }), pine: (p, v) => ({ setup: [], v: pine(p, v) }), first });
const mid = n => `math.avg(ta.highest(high, ${n}), ta.lowest(low, ${n}))`;
const BODY = 'math.abs(close - open)', TOP = 'math.max(open, close)', BOT = 'math.min(open, close)', RNG = '(high - low)', MID1 = '(open[2] + close[2]) / 2';
const SMALL = 'high[2] > low[2] and math.abs(close[2] - open[2]) >= (high[2] - low[2]) * 0.5 and math.abs(close[1] - open[1]) <= math.abs(close[2] - open[2]) * 0.4';
/** K 線型態的 Pine 寫法，規則跟 ta.js 的 patternsAt 一樣 */
export const PINE_PATTERN = {
  bull_engulf: 'high > low and close[1] < open[1] and close > open and open <= close[1] and close >= open[1] and close - open > open[1] - close[1]',
  bear_engulf: 'high > low and close[1] > open[1] and close < open and open >= close[1] and close <= open[1] and open - close > close[1] - open[1]',
  hammer: `high > low and ${BODY} > ${RNG} * 0.1 and ${BOT} - low >= 2 * ${BODY} and high - ${TOP} <= ${BODY} * 0.5 and close[1] < close[5]`,
  shooting: `high > low and ${BODY} > ${RNG} * 0.1 and high - ${TOP} >= 2 * ${BODY} and ${BOT} - low <= ${BODY} * 0.5 and close[1] > close[5]`,
  morning: `high > low and ${SMALL} and close[2] < open[2] and math.max(open[1], close[1]) <= ${MID1} and close > open and close > ${MID1}`,
  evening: `high > low and ${SMALL} and close[2] > open[2] and math.min(open[1], close[1]) >= ${MID1} and close < open and close < ${MID1}`,
  three_red: [0, 1, 2].map(j => { const a = j ? `[${j}]` : ''; return `high${a} > low${a} and close${a} - open${a} >= (high${a} - low${a}) * 0.5`; }).join(' and ') + ' and close[2] < close[1] and close[1] < close',
  three_black: [0, 1, 2].map(j => { const a = j ? `[${j}]` : ''; return `high${a} > low${a} and open${a} - close${a} >= (high${a} - low${a}) * 0.5`; }).join(' and ') + ' and close[2] > close[1] and close[1] > close',
};
const KINDS = Object.entries(PATTERN).filter(([, p]) => p[1]).map(([k, [name]]) => [k, name]);

export const PICKS = {
  ma: { params: [N('a', '短天數', 5), N('b', '長天數', 20), { k: 'type', label: '算法', def: 'SMA', options: [['SMA', '簡單 SMA'], ['EMA', '指數 EMA'], ['WMA', '加權 WMA']] }],
    lines: [['a', '短均線'], ['b', '長均線']], first: ['a', 'up', 'b'],
    zh: p => { const f = n => ({ SMA: `均線(${n})`, EMA: `指數均線(${n})`, WMA: `加權均線(${n})` }[p.type]); return { a: f(p.a), b: f(p.b) }; },
    pine: (p, v) => ({ setup: ['a', 'b'].map(k => `${v}ma_${k} = ta.${p.type.toLowerCase()}(close, ${p[k]})`), a: `${v}ma_a`, b: `${v}ma_b` }) },
  boll: { lines: [['u', '上軌'], ['m', '中線'], ['l', '下軌']], first: ['close', 'up', 'l'],
    zh: p => ({ u: `布林上軌(${p.n}, ${p.m})`, m: `均線(${p.n})`, l: `布林下軌(${p.n}, ${p.m})` }),
    pine: (p, v) => ({ setup: [`[${v}mid, ${v}up, ${v}low] = ta.bb(close, ${p.n}, ${p.m})`], u: `${v}up`, m: `${v}mid`, l: `${v}low` }) },
  ichimoku: { lines: [['conv', '轉換線'], ['base', '基準線'], ['a', '先行帶 A'], ['b', '先行帶 B']], first: ['conv', 'up', 'base'],
    zh: p => ({ conv: `轉換線(${p.a})`, base: `基準線(${p.b})`, a: `先行帶A(${p.a}, ${p.b})`, b: `先行帶B(${p.s}, ${p.b})` }),
    pine: (p, v) => ({ setup: [`${v}conv = ${mid(p.a)}`, `${v}base = ${mid(p.b)}`, `${v}lead = ${mid(p.s)}`, `${v}span_a = math.avg(${v}conv, ${v}base)[${p.b - 1}]`, `${v}span_b = ${v}lead[${p.b - 1}]`], conv: `${v}conv`, base: `${v}base`, a: `${v}span_a`, b: `${v}span_b` }) },
  supertrend: { lines: [['v', '超級趨勢']], first: ['close', 'up', 'v'], zh: p => ({ v: `超級趨勢(${p.n}, ${p.m})` }), pine: (p, v) => ({ setup: [`[${v}trend, ${v}dir] = ta.supertrend(${p.m}, ${p.n})`], v: `${v}trend` }) },
  sar: { pineNote: 'Pine 用的是 TradingView 的 ta.sar()，碰到線的那幾天會跟線圖差一點', lines: [['v', 'SAR']], first: ['close', 'up', 'v'], zh: p => ({ v: `sar(${p.step}, ${p.max})` }), pine: (p, v) => ({ setup: [`${v}sar = ta.sar(${p.step}, ${p.step}, ${p.max})`], v: `${v}sar` }) },
  donchian: { lines: [['u', '昨天為止的最高'], ['l', '昨天為止的最低']], first: ['close', '>', 'u'], zh: p => ({ u: `近高(${p.n})[1]`, l: `近低(${p.n})[1]` }), pine: (p, v) => ({ setup: [`${v}high = ta.highest(high, ${p.n})[1]`, `${v}low = ta.lowest(low, ${p.n})[1]`], u: `${v}high`, l: `${v}low` }) },
  vwma: { ...one('均價', p => `成交量加權均價(${p.n})`, p => `ta.vwma(hlc3, ${p.n})`, ['close', 'up', 'v']) },
  vol: { params: [N('n', '均量天數', 20)], lines: [['v', '成交量（張）'], ['m', '均量（張）']], first: ['v', '>', 'm'], zh: p => ({ v: '成交量', m: `均線(成交量, ${p.n})` }), pine: (p, v) => ({ setup: [`${v}lots = volume / 1000  // 換成張`, `${v}avg = ta.sma(${v}lots, ${p.n})`], v: `${v}lots`, m: `${v}avg` }) },
  vprofile: { no: '看的是畫面上那段時間每個價位成交多少，不是每天一個數字' },
  patterns: { params: [{ k: 'kind', label: '哪一種', def: 'morning', options: KINDS }], lines: [['v', '出現型態', 'bool']], first: ['v'], zh: p => ({ v: `型態("${word(p.kind, PATTERNS[p.kind])}")` }), pine: p => ({ setup: [], v: PINE_PATTERN[p.kind] }) },
  events: { no: '除權息是日期，不是買賣的條件。設警示可以選「距離除權息天數」' },
  kd: { lines: [['k', 'K'], ['d', 'D']], first: ['k', 'up', 'd'], zh: p => ({ k: `k(${p.n})`, d: `d(${p.n})` }), pine: (p, v) => ({ setup: [`${v}k = ta.rma(ta.stoch(close, high, low, ${p.n}), 3)`, `${v}d = ta.rma(${v}k, 3)`], k: `${v}k`, d: `${v}d` }) },
  macd: { lines: [['f', 'DIF'], ['a', 'DEA'], ['o', 'OSC 柱']], first: ['f', 'up', 'a'], zh: p => ({ f: `dif(${p.f}, ${p.s})`, a: `dea(${p.f}, ${p.s}, ${p.g})`, o: `osc(${p.f}, ${p.s}, ${p.g})` }), pine: (p, v) => ({ setup: [`[${v}dif, ${v}dea, ${v}osc] = ta.macd(close, ${p.f}, ${p.s}, ${p.g})`], f: `${v}dif`, a: `${v}dea`, o: `${v}osc` }) },
  rsi: { params: [N('n', '天數', 14, 2)], ...one('RSI', p => `rsi(${p.n})`, p => `ta.rsi(close, ${p.n})`, ['v', 'up', 30]) },
  dmi: { lines: [['p', '+DI'], ['m', '−DI'], ['x', 'ADX']], first: ['p', 'up', 'm'], zh: p => ({ p: `多方DI(${p.n})`, m: `空方DI(${p.n})`, x: `adx(${p.n})` }), pine: (p, v) => ({ setup: [`[${v}plus, ${v}minus, ${v}adx] = ta.dmi(${p.n}, ${p.n})`], p: `${v}plus`, m: `${v}minus`, x: `${v}adx` }) },
  cci: one('CCI', p => `cci(${p.n})`, p => `ta.cci(hlc3, ${p.n})`, ['v', 'up', -100]),
  wr: one('%R', p => `wr(${p.n})`, p => `ta.wpr(${p.n})`, ['v', 'up', -80]),
  roc: one('變動率 %', p => `變化率(${p.n})`, p => `ta.roc(close, ${p.n})`, ['v', '>', 0]),
  bias: one('乖離率 %', p => `乖離率(${p.n})`, p => `(close / ta.sma(close, ${p.n}) - 1) * 100`, ['v', '<', -5]),
  psy: one('PSY', p => `心理線(${p.n})`, p => `math.sum(close > close[1] ? 1 : 0, ${p.n}) / ${p.n} * 100`, ['v', '<', 25]),
  mfi: one('MFI', p => `資金流量(${p.n})`, p => `ta.mfi(hlc3, ${p.n})`, ['v', 'up', 20]),
  atr: one('ATR（元）', p => `atr(${p.n})`, p => `ta.atr(${p.n})`, ['v', '>', 1]),
  bollbw: one('帶寬 %', p => `布林帶寬(${p.n})`, p => `4 * ta.stdev(close, ${p.n}) / ta.sma(close, ${p.n}) * 100`, ['v', '<', 10]),
  obv: { params: [N('n', '均線天數', 20, 2)], lines: [['v', 'OBV'], ['m', 'OBV 的均線']], first: ['v', 'up', 'm'], zh: p => ({ v: '能量潮()', m: `均線(能量潮(), ${p.n})` }), pine: (p, v) => ({ setup: [`${v}obv = ta.obv`, `${v}avg = ta.sma(${v}obv, ${p.n})`], v: `${v}obv`, m: `${v}avg` }) },
  insti: { params: [N('n', '最近幾天合計', 1)], lines: [['f', '外資（張）'], ['t', '投信（張）'], ['d', '自營商（張）'], ['a', '三大法人合計（張）']], first: ['t', '>', 0], noPine: NO_CHIPS,
    zh: p => { const s = x => (p.n > 1 ? `合計(${x}, ${p.n})` : x); return { f: s('外資'), t: s('投信'), d: s('自營商'), a: s('三大法人') }; } },
  insticum: { no: '從資料第一天開始累加，每檔的起點不同，沒辦法比。改用「三大法人」，選最近幾天合計' },
  margin: { lines: [['v', '融資餘額（張）'], ['c', '當天增減（張）']], first: ['c', '<', 0], noPine: NO_CHIPS, zh: () => ({ v: '融資', c: '融資增減' }) },
  short: { lines: [['v', '融券餘額（張）'], ['q', '券資比 %']], first: ['q', '>', 30], noPine: NO_CHIPS, zh: () => ({ v: '融券', q: '(融券 / 融資 * 100)' }) },
  sbl: { no: '策略用的歷史資料還沒有放借券賣出' },
  holders: { no: '集保每週才公布一次，策略用的歷史資料還沒有放' },
};

/** 一個內建指標：{ key, label, group, desc, params, lines: [{ id, label, kind, over }], first, no 不能用的原因 } */
export function pick(key, pine) {
  const s = STUDY[key], d = PICKS[key];
  return { key, label: s.label, group: s.group, params: d.params ?? s.params, lines: (d.lines || []).map(([id, label, kind = 'num']) => ({ id, label, kind })), price: !s.pane && key !== 'vol' && key !== 'patterns', first: d.first, no: d.no || (pine && d.noPine) || '', note: (pine && d.pineNote) || '' };
}
/** 全部的內建指標，照線圖的分類排：[[分類, [pick, …]], …] */
export function picks(pine) {
  const by = new Map();
  for (const s of STUDIES) by.set(s.group, [...(by.get(s.group) || []), pick(s.key, pine)]);
  return [...by];
}
/** 填的參數 → 看得懂的數字，超出範圍就拉回來 */
export function cleanPick(params, p) {
  p ||= {};
  return Object.fromEntries(params.map(d => {
    const v = p[d.k], n = Number(v);
    if (d.options) return [d.k, d.options.some(o => o[0] === v) ? v : d.def];
    return [d.k, v === '' || v === undefined || v === null || !Number.isFinite(n) ? d.def : Math.min(d.max, Math.max(d.min, d.step >= 1 ? Math.round(n) : n))];
  }));
}
