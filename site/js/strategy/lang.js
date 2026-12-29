// 策略語言：把會員寫的文字變成「計算步驟清單」。
//
// 安全設計：這裡只做查表和組樹，絕對不用 eval / Function，也沒有迴圈、遞迴或呼叫瀏覽器功能的語法，
// 所以別人寫的策略最多只能「拿股價算出數字」，碰不到網頁、帳號或網路。
// 長度、步驟數、括號層數、天數都有上限，再加上 worker.js 的時間限制，寫錯也不會卡死網頁。

import { word } from '../i18n.js';
import { split } from './attached.js';
import { partsOf, probe } from '../indicator/parts.js';

export const LANG_VERSION = 1;
export const LIMITS = { source: 6000, nodes: 400, depth: 40, vars: 40, period: 250, errors: 5 };

// ---------------------------------------------------------------- 可以用的名字

// 每天一個數字的資料
export const SERIES = {
  open: { zh: ['開盤', '開盤價'], doc: '開盤價' },
  high: { zh: ['最高', '最高價'], doc: '當天最高價' },
  low: { zh: ['最低', '最低價'], doc: '當天最低價' },
  close: { zh: ['收盤', '收盤價'], doc: '收盤價' },
  volume: { zh: ['成交量', '量'], doc: '成交量（張）' },
  turnover: { zh: ['成交金額'], doc: '成交金額（萬元，用收盤價 × 張數估算）' },
  chg_pct: { zh: ['漲跌幅'], doc: '當天漲跌幅，5 代表 5%' },
  foreign: { zh: ['外資'], doc: '外資買賣超（張），只有上櫃', src: 'insti' },
  trust: { zh: ['投信'], doc: '投信買賣超（張），只有上櫃', src: 'insti' },
  dealer: { zh: ['自營商'], doc: '自營商買賣超（張），只有上櫃', src: 'insti' },
  insti: { zh: ['三大法人', '法人'], doc: '三大法人合計買賣超（張），只有上櫃', src: 'insti' },
  margin: { zh: ['融資', '融資餘額'], doc: '融資餘額（張）', src: 'margin' },
  margin_chg: { zh: ['融資增減'], doc: '融資當天增減（張）', src: 'margin' },
  short: { zh: ['融券', '融券餘額'], doc: '融券餘額（張）', src: 'margin' },
  short_chg: { zh: ['融券增減'], doc: '融券當天增減（張）', src: 'margin' },
  // 季報和營收：公開之後才看得到，見 reports.js。later = 後來才加的名字，以前的策略如果已經自己取了同名的變數，照舊用變數
  eps: { zh: ['累計EPS'], doc: '每股盈餘（元），今年第 1 季加到最新一季。每年第 1 季會重新累計', src: 'fin', later: true },
  gross_margin: { zh: ['毛利率'], doc: '毛利率 %，年初到最新一季。金融業沒有', src: 'fin', later: true },
  operating_margin: { zh: ['營業利益率'], doc: '營業利益率 %，年初到最新一季。金融業沒有', src: 'fin', later: true },
  net_margin: { zh: ['純益率'], doc: '稅後純益率 %，年初到最新一季。金融業沒有', src: 'fin', later: true },
  rev_yoy: { zh: ['營收年增'], doc: '最新一個月營收比去年同月多幾 %', src: 'fin', later: true },
  rev_cum_yoy: { zh: ['累計營收年增'], doc: '今年累計營收比去年同期多幾 %', src: 'fin', later: true },
  eps_quarter: { zh: ['單季EPS'], doc: '最新一季自己的每股盈餘（元）。目前要單一股票，並接上 FinMind token', src: 'past', later: true },
  gross_margin_quarter: { zh: ['單季毛利率'], doc: '最新一季自己的毛利率 %。目前要單一股票，並接上 FinMind token', src: 'past', later: true },
  eps_yoy: { zh: ['EPS年增'], doc: '累計 EPS 比去年同期多幾 %，去年虧損就沒有。目前要單一股票，並接上 FinMind token', src: 'past', later: true },
};

// 參數種類：num = 每天一個數字；bool = 條件；period = 固定天數；const = 固定數字
const P = (name, def) => ({ kind: 'period', name, def });
const C = (name, def) => ({ kind: 'const', name, def });
const X = (def) => ({ kind: 'num', name: '數值', def });
export const FUNCS = {
  ma: { zh: ['均線', '移動平均'], params: [X('close'), P('天數')], ret: 'num', doc: 'N 日均線。均線(20) 就是收盤的 20 日均線，也可以寫 均線(成交量, 20)', use: '均線(20)', need: (n) => n - 1 },
  ema: { zh: ['指數均線'], params: [X('close'), P('天數')], ret: 'num', doc: 'N 日指數移動平均', use: '指數均線(12)', need: (n) => n - 1 },
  rsi: { zh: [], params: [X('close'), P('天數', 14)], ret: 'num', doc: 'RSI 相對強弱指標，0 到 100', use: 'rsi(14)', need: (n) => n },
  k: { zh: ['K值'], params: [P('天數', 9)], ret: 'num', doc: 'KD 的 K 值，0 到 100', use: 'k(9)', need: (n) => n - 1, prices: true },
  d: { zh: ['D值'], params: [P('天數', 9)], ret: 'num', doc: 'KD 的 D 值，0 到 100', use: 'd(9)', need: (n) => n - 1, prices: true },
  dif: { zh: [], params: [P('快線', 12), P('慢線', 26)], ret: 'num', doc: 'MACD 的 DIF', use: 'dif()', need: (f, s) => Math.max(f, s) - 1, prices: true },
  dea: { zh: [], params: [P('快線', 12), P('慢線', 26), P('訊號', 9)], ret: 'num', doc: 'MACD 的訊號線 DEA', use: 'dea()', need: (f, s, m) => Math.max(f, s) + m - 2, prices: true },
  osc: { zh: ['柱狀體'], params: [P('快線', 12), P('慢線', 26), P('訊號', 9)], ret: 'num', doc: 'MACD 柱狀體 = DIF − DEA', use: 'osc()', need: (f, s, m) => Math.max(f, s) + m - 2, prices: true },
  boll_up: { zh: ['布林上軌'], params: [P('天數', 20), { kind: 'const', name: '倍數', def: 2 }], ret: 'num', doc: '布林通道上軌 = 均線 + 倍數 × 標準差', use: '布林上軌(20, 2)', need: (n) => n - 1, prices: true },
  boll_low: { zh: ['布林下軌'], params: [P('天數', 20), { kind: 'const', name: '倍數', def: 2 }], ret: 'num', doc: '布林通道下軌 = 均線 − 倍數 × 標準差', use: '布林下軌(20, 2)', need: (n) => n - 1, prices: true },
  atr: { zh: ['真實波幅'], params: [P('天數', 14)], ret: 'num', doc: 'ATR 平均真實波幅', use: 'atr(14)', need: (n) => n, prices: true },
  bias: { zh: ['乖離率'], params: [P('天數', 20)], ret: 'num', doc: '收盤離 N 日均線多遠，5 代表高 5%', use: '乖離率(20)', need: (n) => n - 1, prices: true },
  vol_ratio: { zh: ['量比'], params: [P('天數', 20)], ret: 'num', doc: '今天成交量是 N 日均量的幾倍', use: '量比(20)', need: (n) => n - 1, prices: true },
  highest: { zh: ['最大值', '近高'], params: [X('high'), P('天數')], ret: 'num', doc: '最近 N 天（含今天）的最高點。前 20 天高點寫 近高(20)[1]', use: '近高(20)', need: (n) => n - 1 },
  lowest: { zh: ['最小值', '近低'], params: [X('low'), P('天數')], ret: 'num', doc: '最近 N 天（含今天）的最低點', use: '近低(20)', need: (n) => n - 1 },
  sum: { zh: ['合計'], params: [{ kind: 'num', name: '數值' }, P('天數')], ret: 'num', doc: '最近 N 天加總', use: '合計(投信, 5)', need: (n) => n - 1 },
  std: { zh: ['標準差'], params: [X('close'), P('天數')], ret: 'num', doc: '最近 N 天的標準差', use: '標準差(20)', need: (n) => n - 1 },
  change: { zh: ['變化'], params: [X('close'), P('天數', 1)], ret: 'num', doc: '比 N 天前多多少', use: '變化(融資, 5)', need: (n) => n },
  roc: { zh: ['變化率'], params: [X('close'), P('天數', 1)], ret: 'num', doc: '比 N 天前多幾 %，5 代表 5%', use: '變化率(20)', need: (n) => n },
  ref: { zh: ['前'], params: [{ kind: 'num', name: '數值' }, P('天數', 1)], ret: 'num', doc: 'N 天前的數字。也可以寫 收盤[1]', use: '收盤[1]', need: (n) => n },
  cross_up: { zh: ['上穿', '黃金交叉'], params: [{ kind: 'num', name: '數值' }, { kind: 'num', name: '數值' }], ret: 'bool', doc: '昨天還在下面（或相等），今天在上面', use: '上穿(均線(5), 均線(20))', need: () => 1 },
  cross_down: { zh: ['下穿', '死亡交叉'], params: [{ kind: 'num', name: '數值' }, { kind: 'num', name: '數值' }], ret: 'bool', doc: '昨天還在上面（或相等），今天在下面', use: '下穿(均線(5), 均線(20))', need: () => 1 },
  count: { zh: ['天數'], params: [{ kind: 'bool', name: '條件' }, P('天數')], ret: 'num', doc: '最近 N 天有幾天成立', use: '天數(收盤 > 開盤, 5)', need: (n) => n - 1 },
  streak: { zh: ['連續'], params: [{ kind: 'bool', name: '條件' }], ret: 'num', doc: '到今天為止連續成立幾天', use: '連續(投信 > 0)', need: () => 0 },
  abs: { zh: ['絕對值'], params: [{ kind: 'num', name: '數值' }], ret: 'num', doc: '去掉正負號', use: 'abs(漲跌幅)', need: () => 0 },
  max: { zh: ['較大'], params: [{ kind: 'num', name: '數值' }, { kind: 'num', name: '數值' }], ret: 'num', doc: '兩個數字取大的', use: 'max(開盤, 收盤)', need: () => 0 },
  min: { zh: ['較小'], params: [{ kind: 'num', name: '數值' }, { kind: 'num', name: '數值' }], ret: 'num', doc: '兩個數字取小的', use: 'min(開盤, 收盤)', need: () => 0 },
  // 線圖上的其他內建指標，公式跟線圖同一份 (ta.js)。later = 後來才加的名字，以前的策略如果已經自己取了同名的變數，照舊用變數
  wma: { zh: ['加權均線'], params: [X('close'), P('天數')], ret: 'num', doc: 'N 日加權移動平均，越近的日子越重', use: '加權均線(20)', need: (n) => n - 1, later: true },
  vwma: { zh: ['成交量加權均價'], params: [P('天數', 20)], ret: 'num', doc: '最近 N 天大家的平均成交成本（用日資料估算）', use: '成交量加權均價(20)', need: (n) => n - 1, prices: true, later: true },
  supertrend: { zh: ['超級趨勢'], params: [P('天數', 10), C('倍數', 3)], ret: 'num', doc: '超級趨勢的那條線。收盤在線上面是多方，在下面是空方', use: '收盤 > 超級趨勢(10, 3)', need: (n) => n - 1, prices: true, later: true },
  sar: { zh: ['拋物線停損點'], params: [C('加速', 0.02), C('上限', 0.2)], ret: 'num', doc: 'SAR 停損點。收盤在上面是多方，在下面是空方', use: '收盤 > sar(0.02, 0.2)', need: () => 1, prices: true, later: true },
  conv: { zh: ['轉換線'], params: [P('天數', 9)], ret: 'num', doc: '一目均衡表的轉換線', use: '轉換線(9)', need: (n) => n - 1, prices: true, later: true },
  base: { zh: ['基準線'], params: [P('天數', 26)], ret: 'num', doc: '一目均衡表的基準線', use: '基準線(26)', need: (n) => n - 1, prices: true, later: true },
  span_a: { zh: ['先行帶A'], params: [P('轉換線', 9), P('基準線', 26)], ret: 'num', doc: '一目均衡表今天那一格的先行帶 A，是 25 天前就算好的', use: '先行帶A(9, 26)', need: (a, b) => Math.max(a, b) + b - 2, prices: true, later: true },
  span_b: { zh: ['先行帶B'], params: [P('天數', 52), P('基準線', 26)], ret: 'num', doc: '一目均衡表今天那一格的先行帶 B，是 25 天前就算好的', use: '先行帶B(52, 26)', need: (n, b) => n + b - 2, prices: true, later: true },
  plus_di: { zh: ['多方DI'], params: [P('天數', 14)], ret: 'num', doc: 'DMI 的 +DI', use: '多方DI(14)', need: (n) => n, prices: true, later: true },
  minus_di: { zh: ['空方DI'], params: [P('天數', 14)], ret: 'num', doc: 'DMI 的 −DI', use: '空方DI(14)', need: (n) => n, prices: true, later: true },
  adx: { zh: [], params: [P('天數', 14)], ret: 'num', doc: '趨勢有多明顯，不分漲跌。25 以上常被當成有趨勢', use: 'adx(14)', need: (n) => n * 2 - 1, prices: true, later: true },
  cci: { zh: [], params: [P('天數', 20)], ret: 'num', doc: 'CCI，大約在 -100 到 100 之間', use: 'cci(20)', need: (n) => n - 1, prices: true, later: true },
  wr: { zh: ['威廉指標'], params: [P('天數', 14)], ret: 'num', doc: '威廉 %R，-100 到 0', use: 'wr(14)', need: (n) => n - 1, prices: true, later: true },
  psy: { zh: ['心理線'], params: [P('天數', 12)], ret: 'num', doc: '最近 N 天裡有幾 % 是上漲', use: '心理線(12)', need: (n) => n, prices: true, later: true },
  mfi: { zh: ['資金流量'], params: [P('天數', 14)], ret: 'num', doc: '加上成交量的 RSI，0 到 100', use: '資金流量(14)', need: (n) => n, prices: true, later: true },
  boll_bw: { zh: ['布林帶寬'], params: [P('天數', 20)], ret: 'num', doc: '布林通道有多寬，占中線的幾 %。越窄代表波動越小', use: '布林帶寬(20)', need: (n) => n - 1, prices: true, later: true },
  obv: { zh: ['能量潮'], params: [], ret: 'num', doc: '能量潮 OBV（張），從資料第一天累加，所以只能跟它自己的均線或以前的值比', use: '能量潮()', need: () => 0, prices: true, later: true },
  pattern: { zh: ['型態'], params: [{ kind: 'text', name: '型態' }], ret: 'bool', doc: 'K 線型態出現的那一天。可以寫：多頭吞噬、空頭吞噬、錘子線、流星線、晨星、夜星、紅三兵、黑三兵', use: '型態("晨星")', need: () => 5, prices: true, later: true },
  my_indicator: { zh: ['指標', '我的指標'], params: [{ kind: 'text', name: '指標名稱' }, { kind: 'text', name: '哪一條線' }], ret: 'num', doc: '自己用 Pine 寫的指標。按編輯器上面的「用指標當條件」放進來', use: null, need: () => 0, later: true },
};
/** 型態在策略裡怎麼寫。中文和英文都認得，中文版寫的策略在英文版也能跑 */
export const PATTERNS = { bull_engulf: '多頭吞噬', bear_engulf: '空頭吞噬', hammer: '錘子線', shooting: '流星線', morning: '晨星', evening: '夜星', three_red: '紅三兵', three_black: '黑三兵' };
export const MAX_ATTACHED = 4;      // 一個策略最多放幾個自己寫的指標：每一個都要另外算一遍全部的股票

// 冒號前面的規則
export const RULES = {
  buy: { zh: ['買進', '買入', '進場'], doc: '成立就在下一個交易日開盤買進（一定要寫）' },
  sell: { zh: ['賣出', '出場'], doc: '成立就在下一個交易日開盤賣出' },
  stop_loss: { zh: ['停損'], doc: '收盤比買進價低這麼多 % 就賣', pct: true },
  take_profit: { zh: ['停利'], doc: '收盤比買進價高這麼多 % 就賣', pct: true },
  trailing_stop: { zh: ['移動停損'], doc: '收盤從買進後最高收盤價回落這麼多 % 就賣', pct: true },
  max_hold: { zh: ['最長持有', '持有天數'], doc: '最多抱幾個交易日', days: true },
  rank: { zh: ['排序'], doc: '同一天太多檔成立時，數字大的先買（不寫就用成交金額）' },
};

const AND = ['and', '&&', '而且', '並且', '且'], OR = ['or', '||', '或者', '或'], NOT = ['not', '!', '不是', '非'];
const KEYWORD = Object.create(null);
for (const w of AND) KEYWORD[w] = 'and';
for (const w of OR) KEYWORD[w] = 'or';
for (const w of NOT) KEYWORD[w] = 'not';

const index = table => {
  const m = new Map();
  for (const [key, def] of Object.entries(table)) { m.set(key, key); for (const z of def.zh) m.set(z.toLowerCase(), key); }
  return m;
};
const SERIES_BY = index(SERIES), FUNC_BY = index(FUNCS), RULE_BY = index(RULES);
const lookup = (m, name) => m.get(name.toLowerCase());

// ---------------------------------------------------------------- 切字 (tokenize)

export class StrategyError extends Error {
  constructor(message, tok) {
    super(message);
    Object.assign(this, { line: tok.line, col: tok.col, len: Math.max(1, (tok.end ?? tok.pos + 1) - tok.pos), pos: tok.pos });
  }
}

const FULL = { '（': '(', '）': ')', '，': ',', '：': ':', '＞': '>', '＜': '<', '＝': '=', '％': '%', '＋': '+', '－': '-', '＊': '*', '／': '/', '！': '!', '［': '[', '］': ']', '×': '*', '÷': '/', '≥': '≥', '≧': '≥', '≤': '≤', '≦': '≤', '．': '.', '\u3000': ' ', '\u00a0': ' ', '＃': '#', '、': ',' };
const QUOTE = { __proto__: null, '"': '"', "'": "'", '“': '”"', '”': '”"', '「': '」' };
const isDigit = c => c >= '0' && c <= '9';
const isWord = c => c !== undefined && /[\p{L}\p{N}_]/u.test(c);
const SPLIT = /(而且|並且|或者|不是)/;

/** 切成一個個小單位。comments = true 時連註解也回傳（給編輯器上色用）。 */
export function tokenize(source, { comments = false } = {}) {
  // 全形符號當半形看，長度不變所以位置不會跑掉
  const s = Array.from(source, c => (c.length > 1 ? '\uFFFD'.repeat(c.length) : FULL[c] ?? (c >= '０' && c <= '９' ? String.fromCharCode(c.charCodeAt(0) - 0xfee0) : c))).join('');
  const toks = [];
  let i = 0, line = 1, start = 0;
  const push = (t, v, from, to) => toks.push({ t, v, pos: from, end: to, line, col: from - start + 1 });
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') { push('nl', '\n', i, i + 1); i++; line++; start = i; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#' || (c === '/' && s[i + 1] === '/')) {
      let j = i; while (j < s.length && s[j] !== '\n') j++;
      if (comments) push('comment', source.slice(i, j), i, j);
      i = j; continue;
    }
    const close = QUOTE[c];      // 指標和型態的名稱
    if (close) {
      let j = i + 1; while (j < s.length && s[j] !== '\n' && !close.includes(s[j])) j++;
      const ends = j < s.length && s[j] !== '\n';
      push(ends ? 'str' : 'bad', source.slice(i + (ends ? 1 : 0), j), i, ends ? j + 1 : j);
      i = ends ? j + 1 : j; continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(s[i + 1] ?? ''))) {
      let j = i; while (j < s.length && (isDigit(s[j]) || s[j] === '.')) j++;
      const text = s.slice(i, j), v = Number(text), good = Number.isFinite(v) && v <= 1e12;
      push(good ? 'num' : 'bad', good ? v : text, i, j);
      i = j; continue;
    }
    if (isWord(c)) {
      let j = i; while (j < s.length && isWord(s[j])) j++;
      let p = i;
      for (const part of s.slice(i, j).split(SPLIT)) {
        if (!part) continue;
        push(KEYWORD[part.toLowerCase()] ? 'kw' : 'id', KEYWORD[part.toLowerCase()] || part, p, p + part.length);
        p += part.length;
      }
      i = j; continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '&&' || two === '||') { push('kw', KEYWORD[two], i, i + 2); i += 2; continue; }
    if (['>=', '<=', '==', '!='].includes(two)) { push('cmp', two, i, i + 2); i += 2; continue; }
    if (c === '≥' || c === '≤') { push('cmp', c === '≥' ? '>=' : '<=', i, i + 1); i++; continue; }
    if (c === '>' || c === '<') { push('cmp', c, i, i + 1); i++; continue; }
    if (c === '!') { push('kw', 'not', i, i + 1); i++; continue; }
    if ('+-*/(),:=%[]'.includes(c)) { push(c, c, i, i + 1); i++; continue; }
    let j = i + 1; if (c === '\uFFFD') while (s[j] === '\uFFFD') j++;
    push('bad', source.slice(i, j), i, j); i = j;
  }
  push('eof', '', s.length, s.length + 1);
  return toks;
}

// 運算子在行尾或行首、或括號還沒關，就當成同一句
function joinLines(toks) {
  const out = [];
  let depth = 0;
  const joins = t => t && (t.t === 'kw' || t.t === 'cmp' || '+-*/,'.includes(t.t) && t.t.length === 1);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === '(' || t.t === '[') depth++;
    if (t.t === ')' || t.t === ']') depth = Math.max(0, depth - 1);
    if (t.t === 'nl') {
      let k = i + 1; while (toks[k]?.t === 'nl') k++;
      const next = toks[k], prev = out.at(-1);
      // 括號沒關時，下一行如果明顯是新的一句（名稱: 或 名稱 =）就不要再接下去，錯誤才會指在對的那一行
      const fresh = next?.t === 'id' && (toks[k + 1]?.t === ':' || toks[k + 1]?.t === '=');
      if (fresh) depth = 0;
      if (!fresh && (depth > 0 || joins(prev) || (joins(next) && next.v !== 'not'))) continue;
    }
    out.push(t);
  }
  return out;
}

// ---------------------------------------------------------------- 打錯字時猜一下

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}
function closest(name, candidates) {
  const n = name.toLowerCase().slice(0, 30);
  let best = null, score = Infinity;
  for (const c of candidates) {
    const d = distance(n, c.toLowerCase());
    if (d < score) { score = d; best = c; }
  }
  return score <= (n.length <= 3 ? 1 : 2) && score < n.length ? best : null;
}
const WORD_HINT = { __proto__: null, 大於: '>', 小於: '<', 等於: '==', 大於等於: '>=', 小於等於: '<=', 加: '+', 減: '-', 乘: '*', 除: '/' };

// ---------------------------------------------------------------- 解析 (parse) + 檢查

const TYPE_NAME = { num: '數字', bool: '條件' };

class Parser {
  constructor(toks, attached = []) {
    this.attached = attached; this.mine = [];
    this.toks = toks; this.i = 0; this.depth = 0;
    this.nodes = []; this.intern = new Map(); this.vars = new Map(); this.poisoned = new Set(); this.uses = new Set();
  }

  get tok() { return this.toks[this.i]; }
  next() { return this.toks[this.i++]; }
  is(t) { return this.tok.t === t; }
  fail(msg, tok = this.tok) { throw new StrategyError(msg, tok); }
  expect(t, msg) { if (!this.is(t)) this.fail(msg); return this.next(); }

  // 一樣的計算只存一份。用編號當鑰匙，變數重複引用也不會讓步驟數爆炸。
  node(op, a = null, extra = {}, meta = {}) {
    const key = JSON.stringify([op, a, extra]);
    let id = this.intern.get(key);
    if (id === undefined) {
      if (this.nodes.length >= LIMITS.nodes) this.fail(`策略太複雜了，最多 ${LIMITS.nodes} 個計算步驟`);
      id = this.nodes.length;
      this.nodes.push({ op, a, ...extra });
      this.intern.set(key, id);
    }
    return { id, type: 'num', need: 0, ...meta };
  }
  num(v) { return this.node('num', null, { v }, { value: v }); }
  series(name) {
    const src = SERIES[name].src; if (src) this.uses.add(src);
    if (src === 'past') this.uses.add('fin');
    return this.node('series', null, { name }, { need: name === 'chg_pct' ? 1 : 0 });
  }

  enter() { if (++this.depth > LIMITS.depth) this.fail('括號或「不是」包太多層了'); }

  want(e, type, tok, where) {
    if (e.type !== type) {
      this.fail(type === 'bool'
        ? `${where}要放條件（例如 收盤 > 均線(20)），這裡是一個數字`
        : `${where}要放數字，這裡是一個條件（成立或不成立）`, tok);
    }
    return e;
  }

  expr() { this.enter(); const e = this.or(); this.depth--; return e; }
  or() { return this.logic('or', () => this.and()); }
  and() { return this.logic('and', () => this.not()); }
  logic(word, sub) {
    const zh = word === 'and' ? '而且' : '或';
    let first = this.tok, a = sub();
    while (this.is('kw') && this.tok.v === word) {
      this.want(a, 'bool', first, `「${zh}」的左邊`);
      this.next();
      const t = this.tok, b = sub();
      this.want(b, 'bool', t, `「${zh}」的右邊`);
      a = this.node(word, [a.id, b.id], {}, { type: 'bool', need: Math.max(a.need, b.need) });
    }
    return a;
  }
  not() {
    if (this.is('kw') && this.tok.v === 'not') {
      this.next(); this.enter();
      const t = this.tok, a = this.want(this.not(), 'bool', t, '「不是」後面');
      this.depth--;
      return this.node('not', [a.id], {}, { type: 'bool', need: a.need });
    }
    return this.compare();
  }
  compare() {
    const t = this.tok, a = this.add();
    if (this.is('=')) this.fail('比較相等要寫兩個等號 ==');
    if (!this.is('cmp')) return a;
    const op = this.next();
    this.want(a, 'num', t, `「${op.v}」的左邊`);
    const t2 = this.tok, b = this.want(this.add(), 'num', t2, `「${op.v}」的右邊`);
    if (this.is('cmp')) this.fail('一次只能比較兩個數字。要寫範圍的話，用「而且」接起來，例如 rsi(14) > 20 而且 rsi(14) < 80');
    if (this.is('=')) this.fail('比較相等要寫兩個等號 ==');
    return this.node('cmp', [a.id, b.id], { v: op.v }, { type: 'bool', need: Math.max(a.need, b.need) });
  }
  arith(ops, sub) {
    const t = this.tok;
    let a = sub();
    while (ops.includes(this.tok.t)) {
      const op = this.next().t, t2 = this.tok, b = sub();
      this.want(a, 'num', t, `「${op}」的左邊`); this.want(b, 'num', t2, `「${op}」的右邊`);
      if (a.value !== undefined && b.value !== undefined) {
        const v = op === '+' ? a.value + b.value : op === '-' ? a.value - b.value : op === '*' ? a.value * b.value : a.value / b.value;
        if (!Number.isFinite(v)) this.fail(op === '/' ? '不能除以 0' : '數字太大了', t2);
        a = this.num(v);
      } else a = this.node(op, [a.id, b.id], {}, { need: Math.max(a.need, b.need) });
    }
    if (this.is('%')) this.fail('這裡不能寫 %。漲跌幅直接寫 5 就是 5%；要乘比例請寫 1.05 這種倍數');
    if (this.is('id') && WORD_HINT[this.tok.v]) this.fail(`「${this.tok.v}」請寫成 ${WORD_HINT[this.tok.v]}`);
    return a;
  }
  add() { return this.arith(['+', '-'], () => this.mul()); }
  mul() { return this.arith(['*', '/'], () => this.unary()); }
  unary() {
    if (this.is('-') || this.is('+')) {
      const op = this.next().t; this.enter();
      const t = this.tok, a = this.want(this.unary(), 'num', t, `「${op}」後面`);
      this.depth--;
      if (op === '+') return a;
      return a.value !== undefined ? this.num(-a.value) : this.node('neg', [a.id], {}, { need: a.need });
    }
    return this.postfix();
  }
  postfix() {
    const t = this.tok;
    let a = this.primary();
    while (this.is('[')) {
      this.next();
      const p = this.tok, n = this.expr();
      this.expect(']', '少了右中括號 ]');
      this.want(a, 'num', t, '中括號前面');
      const days = this.period(n, p, '中括號裡', 0);
      a = days === 0 ? a : this.node('call', [a.id], { fn: 'ref', c: [days] }, { need: a.need + days });
    }
    return a;
  }

  period(e, tok, what, min = 1) {
    if (e.value === undefined) this.fail(`${what}要是固定的天數，不能每天變動`, tok);
    if (e.value < 0 && min === 0) this.fail('不能用未來的資料。[1] 是昨天、[2] 是前天', tok);
    if (!Number.isInteger(e.value) || e.value < min || e.value > LIMITS.period) this.fail(`${what}要是 ${min} 到 ${LIMITS.period} 的整數`, tok);
    return e.value;
  }

  primary() {
    const t = this.tok;
    if (t.t === 'num') { this.next(); return this.num(t.v); }
    if (t.t === '(') {
      this.next();
      if (this.is(')')) this.fail('括號裡是空的');
      const e = this.expr();
      if (!this.is(')')) this.fail(this.is('eof') || this.is('nl') ? '少了右括號 )' : this.unexpected(), this.is('eof') || this.is('nl') ? t : this.tok);
      this.next();
      return e;
    }
    if (t.t === 'id') return this.name();
    if (t.t === 'str') this.fail(`引號裡的文字只能放在 ${word('my_indicator', '指標')}(…) 和 ${word('pattern', '型態')}(…) 裡面`);
    this.fail(t.t === 'eof' || t.t === 'nl' ? '這一句還沒寫完' : this.unexpected());
  }

  unexpected() {
    const t = this.tok;
    if (t.t === 'bad' && QUOTE[t.v[0]]) return '這個引號沒有關起來';
    if (t.t === 'str') return `「${t.v}」前面少了運算符號（例如 > 、而且、+ ）`;
    if (t.t === 'bad') return /^[\d.]+$/.test(t.v) ? `「${t.v}」不是正確的數字` : `不認得「${t.v}」這個符號`;
    if (t.t === 'num' || t.t === 'id') return `「${t.v}」前面少了運算符號（例如 > 、而且、+ ）`;
    if (t.t === '=') return '比較相等要寫兩個等號 ==';
    if (t.t === ',') return '這裡不能放逗號。數字裡也不要加逗號，1000 就寫 1000';
    if (t.t === ')') return '多了一個右括號 )';
    if (t.t === ']') return '多了一個右中括號 ]';
    if (t.t === ':') return '冒號只能放在 買進、賣出、停損 這類規則後面';
    const zh = { and: '而且', or: '或', not: '不是' }[t.v];
    return `「${zh || t.v}」放在這裡看不懂`;
  }

  name() {
    const t = this.next(), name = t.v;
    if (this.vars.has(name) && !this.is('(')) return this.vars.get(name);
    if (this.poisoned.has(name)) throw Object.assign(new StrategyError('', t), { silent: true });
    const fn = lookup(FUNC_BY, name), sr = lookup(SERIES_BY, name);
    if (this.is('(')) {
      if (fn) return this.call(fn, t);
      if (sr) this.fail(`${name} 不用加括號。昨天的${name}寫 ${name}[1]`, t);
    } else {
      if (sr) return this.series(sr);
      if (fn) this.fail(FUNCS[fn].use ? `${name} 後面要加括號，例如 ${FUNCS[fn].use}` : `${name} 後面要加括號，寫指標的名稱`, t);
    }
    this.unknown(name, t);
  }

  unknown(name, t) {
    if (WORD_HINT[name]) this.fail(`「${name}」請寫成 ${WORD_HINT[name]}`, t);
    const glued = name.match(/^(.+?)(\d+)$/);
    if (glued && lookup(FUNC_BY, glued[1])) this.fail(`「${name}」請寫成 ${glued[1]}(${glued[2]})`, t);
    if (lookup(RULE_BY, name)) this.fail(`「${name}」是規則，要放在一行的開頭，後面加冒號`, t);
    const guess = closest(name, [...this.vars.keys(), ...SERIES_BY.keys(), ...FUNC_BY.keys()]);
    this.fail(`不認得「${name}」${guess ? `，是不是要寫「${guess}」？` : '。可以用的名字看右邊的「語法速查」；自己取的名字要先在上面寫 名字 = 算式'}`, t);
  }

  call(fn, t) {
    const def = FUNCS[fn], open = this.next();
    if (fn === 'pattern') return this.pattern(t);
    if (fn === 'my_indicator') return this.indicator(t);
    const args = [];
    while (!this.is(')')) {
      if (args.length) this.expect(',', this.is('eof') || this.is('nl') ? '少了右括號 )' : this.unexpected());
      const at = this.tok;
      args.push({ e: this.expr(), at });
      if (args.length > 6) this.fail('放太多東西了', at);
      if (this.is('eof') || this.is('nl')) this.fail(`${t.v} 少了右括號 )`, open);
    }
    this.next();
    const ps = def.params;
    // 均線(20) = 均線(收盤, 20)：第一個有預設資料、只給天數時自動補上
    if (ps[0]?.kind === 'num' && ps[0].def && args.length < ps.length && (args.length === 0 || args[0].e.value !== undefined)) {
      args.unshift({ e: this.series(ps[0].def), at: t });
    }
    if (args.length > ps.length) this.fail(ps.length ? `${t.v} 最多放 ${ps.length} 個東西，例如 ${def.use}` : `${t.v} 的括號裡不用放東西`, t);
    const ids = [], consts = [];
    let need = 0;
    ps.forEach((p, i) => {
      const arg = args[i];
      const what = `${t.v} 的「${p.name}」`;
      if (!arg) {
        if (p.def === undefined) this.fail(`${t.v} 少了「${p.name}」，例如 ${def.use}`, t);
        consts.push(p.def); return;
      }
      if (p.kind === 'period') consts.push(this.period(this.want(arg.e, 'num', arg.at, what), arg.at, what));
      else if (p.kind === 'const') {
        this.want(arg.e, 'num', arg.at, what);
        if (arg.e.value === undefined || !(arg.e.value > 0 && arg.e.value <= 100)) this.fail(`${what}要是 0 到 100 之間的固定數字`, arg.at);
        consts.push(arg.e.value);
      } else {
        this.want(arg.e, p.kind, arg.at, what);
        ids.push(arg.e.id); need = Math.max(need, arg.e.need);
      }
    });
    return this.node('call', ids, { fn, c: consts }, { type: def.ret, need: need + def.need(...consts) });
  }

  /** 括號裡的引號文字 → [{ v, 位置 }]，讀到右括號為止 */
  texts(t, most) {
    const out = [];
    while (!this.is(')')) {
      if (out.length) this.expect(',', this.unexpected());
      if (!this.is('str')) this.fail(this.is('eof') || this.is('nl') ? '少了右括號 )' : this.is('bad') ? this.unexpected() : `${t.v} 的括號裡要放引號，例如 ${t.v}("名稱")`);
      out.push(this.next());
      if (out.length > most) this.fail(`${t.v} 最多放 ${most} 個東西`, out.at(-1));
    }
    this.next();
    return out;
  }
  pattern(t) {
    const [a] = this.texts(t, 1), names = Object.entries(PATTERNS);
    if (!a) this.fail(`${t.v} 的括號裡要寫型態，例如 ${FUNCS.pattern.use}`, t);
    const hit = names.find(([k, zh]) => [k, zh].some(x => x.toLowerCase() === a.v.trim().toLowerCase()));
    if (!hit) this.fail(`沒有「${a.v}」這個型態。可以寫：${names.map(([k, zh]) => word(k, zh)).join('、')}`, a);
    return this.node('call', [], { fn: 'pattern', c: [hit[0]] }, { type: 'bool', need: 5 });
  }
  /** 指標("名稱", "哪一條線")。程式附在策略後面 (attached.js)，數字在隔離區算好才給 engine.js */
  indicator(t) {
    const [a, b] = this.texts(t, 2);
    if (!a) this.fail(`${t.v} 的括號裡要寫指標的名稱，例如 ${t.v}("名稱")`, t);
    const own = this.attached.find(x => x.name === a.v.trim());
    if (!own) this.fail(`策略裡沒有放「${a.v}」這個指標。請按編輯器上面的「用指標當條件」把它放進來`, a);
    const parts = partsOf(own.source);
    if (!parts.ok) this.fail(`指標「${own.name}」有錯：${parts.error.message}`, a);
    if (!parts.lines.length) this.fail(`指標「${own.name}」沒有線 (plot) 也沒有訊號，不能當條件`, a);
    const all = parts.lines.map(l => `「${l.title}」`).join('、');
    if (!b && parts.lines.length > 1) this.fail(`指標「${own.name}」有好幾條線，要寫是哪一條：${all}`, a);
    const line = b ? parts.lines.find(l => l.title === b.v.trim()) : parts.lines[0];
    if (!line) this.fail(`指標「${own.name}」沒有「${b.v}」這條線。有的是：${all}`, b);
    let k = this.mine.findIndex(m => m.name === own.name && m.id === line.id);
    if (k < 0) k = this.mine.push({ name: own.name, id: line.id, over: line.over }) - 1;
    this.uses.add('mine');
    return this.node('mine', null, { k }, { type: line.kind });
  }

  // ------------------------------------------------ 一句一句讀

  statement(out) {
    const t = this.tok, after = this.toks[this.i + 1];
    if (t.t !== 'id') this.fail(t.t === 'kw' ? '這一行的開頭不對，每一行要是「規則: 條件」或「名字 = 算式」' : this.unexpected());
    if (after.t === ':') {
      const rule = lookup(RULE_BY, t.v);
      if (!rule) {
        const guess = closest(t.v, RULE_BY.keys());
        this.fail(`沒有「${t.v}」這個規則${guess ? `，是不是「${guess}」？` : `。可以用：${Object.entries(RULES).map(([k, r]) => word(k, r.zh[0])).join('、')}`}`, t);
      }
      if (out[rule] !== undefined) this.fail(rule === 'buy' || rule === 'sell' ? `「${t.v}」只能寫一次，多個條件用「或」接起來` : `「${t.v}」只能寫一次`, t);
      out[rule] = null;   // 就算這句有錯也算寫過了，不要再多報一個「沒有買進」
      this.next(); this.next();
      const at = this.tok, e = this.ruleExpr(rule, at, t.v);
      out[rule] = e;
      return;
    }
    if (after.t === '=') {
      const name = t.v;
      const sr = lookup(SERIES_BY, name);
      const f = lookup(FUNC_BY, name);
      if ((sr && !SERIES[sr].later) || (f && !FUNCS[f].later) || lookup(RULE_BY, name)) this.fail(`「${name}」已經有固定的意思，請換一個名字`, t);
      if (this.vars.has(name) || this.poisoned.has(name)) this.fail(`「${name}」前面已經用過了，請換一個名字`, t);
      if (this.vars.size >= LIMITS.vars) this.fail(`最多自訂 ${LIMITS.vars} 個名字`, t);
      this.next(); this.next();
      this.poisoned.add(name);  // 先標記，算式有錯時後面引用它就不再重複報錯
      const e = this.expr();
      this.poisoned.delete(name);
      this.vars.set(name, e);
      return;
    }
    const near = closest(t.v, RULE_BY.keys());
    this.fail(near ? `「${t.v}」後面少了冒號，例如 ${near}: …` : '每一行要是「規則: 條件」或「名字 = 算式」', t);
  }

  ruleExpr(rule, at, label) {
    const def = RULES[rule];
    if (!def.pct && !def.days) {
      const e = this.expr();
      return this.want(e, rule === 'rank' ? 'num' : 'bool', at, `「${label}」後面`);
    }
    // 停損: 8% 的 % 在這裡是允許的
    const e = this.fixedNumber();
    if (e.value === undefined) this.fail(`「${label}」要寫固定的數字，例如 ${def.pct ? '8%' : '20'}`, at);
    if (def.pct) {
      if (this.is('%')) this.next();
      if (!(e.value > 0 && e.value <= (rule === 'take_profit' ? 1000 : 99))) this.fail(`「${label}」要在 0 到 ${rule === 'take_profit' ? 1000 : 99} 之間，例如 8% 就寫 8 或 8%`, at);
    } else {
      if (this.is('id') && ['天', '日', 'days', 'day'].includes(this.tok.v)) this.next();
      this.period(e, at, `「${label}」`);
    }
    return e;
  }
  fixedNumber() {
    const t = this.tok;
    if (t.t === 'num') { this.next(); return this.num(t.v); }
    if (t.t === 'id' && this.vars.has(t.v)) { this.next(); return this.vars.get(t.v); }
    if (t.t === '-') this.fail('寫正數就好，例如 停損: 8% 代表虧 8% 就賣');
    return this.fail(t.t === 'eof' || t.t === 'nl' ? '這一句還沒寫完' : '這裡要寫固定的數字');
  }
}

/**
 * 檢查並編譯策略。不會丟例外，錯誤都放在 errors。
 * 回傳 { ok, errors: [{message, line, col, len, pos}], warnings: [string], prog }
 */
export function compile(source) {
  source = String(source ?? '');
  const errors = [], warnings = [];
  const add = e => errors.push({ message: e.message, line: e.line, col: e.col, len: e.len, pos: e.pos });
  const { text, list: attached } = split(source);
  if (text.length > LIMITS.source) {
    return { ok: false, errors: [{ message: `策略太長了（${text.length} 個字），最多 ${LIMITS.source} 個字`, line: 1, col: 1, len: 1, pos: 0 }], warnings, prog: null };
  }
  const p = new Parser(joinLines(tokenize(text)), attached);
  const rules = {};
  while (!p.is('eof')) {
    if (p.is('nl')) { p.next(); continue; }
    p.depth = 0;
    try {
      p.statement(rules);
      if (!p.is('nl') && !p.is('eof')) p.fail(p.is('%') ? '這裡不能寫 %' : p.unexpected());
    } catch (e) {
      if (!(e instanceof StrategyError)) throw e;
      if (!e.silent) add(e);
      while (!p.is('nl') && !p.is('eof')) p.next();
      if (errors.length >= LIMITS.errors) break;
    }
  }
  if (!errors.length && rules.buy === undefined) {
    errors.push({ message: '還沒有寫「買進」。例如：買進: 收盤 > 均線(20)', line: 1, col: 1, len: 1, pos: 0 });
  }
  if (errors.length || !rules.buy) return { ok: false, errors, warnings, prog: null };

  const v = r => rules[r]?.value ?? null, id = r => rules[r]?.id ?? null;
  const prog = {
    lang: LANG_VERSION, nodes: p.nodes, buy: id('buy'), sell: id('sell'), rank: id('rank'),
    stop: v('stop_loss'), take: v('take_profit'), trail: v('trailing_stop'), hold: v('max_hold'),
    need: Math.max(rules.buy.need, rules.sell?.need ?? 0) + 1, uses: [...p.uses],
    // 自己寫的指標：mine 是用到的每一條線，indicators 是要先在隔離區跑的程式
    ...(p.mine.length && { mine: p.mine, indicators: attached.filter(a => p.mine.some(m => m.name === a.name)).map(a => ({ name: a.name, source: probe(a.source), inputs: a.p, lines: p.mine.filter(m => m.name === a.name).map(m => m.id) })) }),
  };
  if (prog.indicators?.length > MAX_ATTACHED) return { ok: false, errors: [{ message: `一個策略最多用 ${MAX_ATTACHED} 個自己寫的指標`, line: 1, col: 1, len: 1, pos: 0 }], warnings, prog: null };
  for (const a of attached.filter(x => p.mine.some(m => m.name === x.name))) {
    const { volume, warnings: more } = partsOf(a.source);
    if (volume) warnings.push(`指標「${a.name}」用到成交量，單位是股（1 張是 1000 股）。這裡的「${word('volume', '成交量')}」單位是張，兩個要一起比的話先乘 1000。`);
    for (const w of more) warnings.push(`指標「${a.name}」：${w}`);
  }
  if (prog.sell === null && !prog.stop && !prog.take && !prog.trail && !prog.hold) {
    warnings.push('沒有寫怎麼賣（賣出、停損、停利、最長持有），買進後會一直抱到最後一天。');
  }
  if (prog.uses.includes('insti')) {
    warnings.push('外資、投信、自營商、三大法人目前只有上櫃股票有資料。上市股票的這些條件一律當作不成立。');
  }
  if (prog.uses.includes('fin')) {
    warnings.push('季報和營收只從公開之後開始用。本站從 2026-12-24 才開始保存，更早的日子一律當作不成立，所以適合用「選出今天符合的股票」；要回測請選單一股票，並接上你的 FinMind token。');
  }
  if (prog.uses.includes('past')) {
    warnings.push('單季EPS、單季毛利率、EPS年增 要跟前一季或去年比才算得出來。全市場的季報剛開始保存，前兩項最快要等 2026 年報（2027 年 3 月底）、EPS年增要等 2027 年第 3 季。');
  }
  return { ok: true, errors, warnings, prog };
}

/** 某一條規則寫在哪裡：{ from 冒號後面, to 最後一個字後面, or 最外層有沒有「或」 }，沒寫是 null。給 wire.js 加條件用 */
export function ruleSpan(text, rule) {
  const toks = joinLines(tokenize(text));
  for (let i = 0; i < toks.length; i++) {
    if ((i && toks[i - 1].t !== 'nl') || toks[i].t !== 'id' || toks[i + 1]?.t !== ':' || lookup(RULE_BY, toks[i].v) !== rule) continue;
    let j = i + 2, depth = 0, or = false;
    for (; toks[j].t !== 'nl' && toks[j].t !== 'eof'; j++) { if (toks[j].t === '(') depth++; else if (toks[j].t === ')') depth--; else if (depth === 0 && toks[j].t === 'kw' && toks[j].v === 'or') or = true; }
    return j > i + 2 ? { from: toks[i + 2].pos, to: toks[j - 1].end, or } : { from: toks[i + 1].end, to: toks[i + 1].end, or: false };
  }
  return null;
}
