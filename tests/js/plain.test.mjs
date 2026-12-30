// 白話選股：句子讀成哪些條件。最重要的是不能自己猜：看不懂、沒有資料、少了數字的，都不能變成條件。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { read, sayable, dimOf } = await import('../../site/js/plain/read.js');
const { EXAMPLES, PICKS, VAGUE, NOPE, SAY } = await import('../../site/js/plain/say.js');
const { FIELDS, FIELD } = await import('../../site/js/fields.js');
const { cleanConds, checkParts } = await import('../../site/js/screener.js');

const industries = ['半導體業', '金融保險業', '航運業', '生技醫療業', '電子零組件業', '光電業', 'ETF'];
const short = c => (c.field === '_industry' ? c.value : FIELD[c.field].type === 'bool' ? c.field : `${c.field}${c.op}${c.rhsField ?? c.value}`);
const say = text => read(text, { industries });
/** 句子 → 'pe<15 yield>5'，沒有用到的段落用 !狀態 */
const line = text => say(text).parts.map(p => (p.state === 'ok' ? p.conds.map(short).join(' ') || (p.sort ? `sort:${p.sort.key}${p.sort.dir}` : p.watch ? 'watch' : p.market) : `!${p.state}`)).join(' ');
const check = table => { for (const [text, want] of table) assert.equal(line(text), want, text); };

test('數字和比較：各種寫法', () => check([
  ['本益比低於 15、殖利率大於 5%', 'pe<15 yield>5'], ['本益比低於15殖利率大於5%', 'pe<15 yield>5'], ['殖利率大於5％，本益比＜15', 'yield>5 pe<15'], ['RoE>15 pe<12', 'roe>15 pe<12'],
  ['本益比 12 以下，殖利率 5% 以上', 'pe<=12 yield>=5'], ['本益比至少 5，最多 20', 'pe>=5 pe<=20'], ['本益比不超過 12', 'pe<=12'], ['本益比不要超過 20', 'pe<=20'], ['殖利率不低於 3%', 'yield>=3'], ['不到 100 元', 'close<100'],
  ['本益比 10 到 20 倍', 'pe>=10 pe<=20'], ['價格 20-50 元', 'close>=20 close<=50'], ['市值介於 100 和 500 億之間', 'mcap>=100 mcap<=500'], ['市值大於 500 億小於 2000 億', 'mcap>500 mcap<2000'], ['漲跌幅介於 -2% 到 2%', 'chg_pct>=-2 chg_pct<=2'],
  ['殖利率高於百分之六', 'yield>6'], ['千張大戶持股超過五成', 'big1000>50'], ['大戶持股過半', 'big1000>50'], ['本益比大於5，小於15', 'pe>5 pe<15'], ['殖利率超過百分之五以上', 'yield>=5'], ['股價破百', 'close>100'], ['連漲剛好 3 天', 'up_streak=3'],
  ['市值一千億以上', 'mcap>=1000'], ['市值大於1兆', 'mcap>10000'], ['市值5000萬以上', 'mcap>=0.5'], ['成交值大於1億5千萬', 'value>1.5'], ['成交量大於 1,000 張', 'volume>1000'], ['股東人數大於一萬人', 'holders_n>10000'],
]));

test('漲跌、買賣、增減：方向要對', () => check([
  ['今天漲超過 3%', 'chg_pct>3'], ['下跌 3% 以上', 'chg_pct<=-3'], ['跌幅小於 5%', 'chg_pct>-5 chg_pct<0'], ['近一個月漲幅大於 20%', 'chg20>20'], ['三個月跌超過 20%', 'chg60<-20'], ['連漲 3 天', 'up_streak>=3'], ['連續三天下跌', 'up_streak<=-3'],
  ['外資、投信都買超', 'foreign>0 trust>0'], ['外資投信同步買超', 'foreign>0 trust>0'], ['外資和投信都連買三天', 'foreign_streak>=3 trust_streak>=3'], ['外資連買超過5天', 'foreign_streak>5'], ['投信賣超超過 500 張', 'trust<-500'], ['外資近5日買超超過 3000 張', 'foreign_5d>3000'], ['法人連賣 3 天以上', 'insti_streak<=-3'],
  ['融資5日減少5%以上', 'margin_pct_5d<=-5'], ['融資增加、融券減少', 'margin_chg>0 short_chg<0'], ['散戶減少', 'retail_chg<0'], ['千張大戶一週增加超過 1%', 'big1000_chg>1'], ['營收衰退超過 10%', 'rev_cum_yoy<-10'], ['營收翻倍', 'rev_cum_yoy>=100'], ['營收年增、月增都大於 0', 'rev_yoy>0 rev_mom>0'],
  ['離高點 20% 以上', 'from_high60<=-20'], ['離高點 5% 以內', 'from_high60>=-5'], ['7 天內除權息', 'exdiv_in<=7'],
]));

test('均線、指標、訊號', () => check([
  ['股價站上月線', 'above_ma20'], ['股價站上月線、季線', 'above_ma20 above_ma60'], ['跌破月線', 'close<ma20'], ['月線大於季線', 'ma20>ma60'], ['MA5>MA20>MA60', 'ma5>ma20 ma20>ma60'], ['站上所有均線', 'close>ma5 close>ma10 above_ma20 above_ma60'], ['股價比月線高', 'above_ma20'],
  ['5日線上穿20日線', 'ma5_cross_ma20'], ['KD、MACD 都黃金交叉', 'kd_golden macd_golden'], ['KD 低檔黃金交叉', 'kd_golden k<30'], ['K值大於D值', 'k>d'], ['RSI超賣', 'rsi14<30'], ['RSI6 大於 70', 'rsi6>70'], ['突破布林上軌', 'close>boll_up'], ['均線多頭排列', 'ma5>ma20 ma20>ma60 above_ma20'],
  ['成交量是均量的 2 倍以上', 'vol_ratio>=2'], ['成交量大於20日均量', 'volume>vol_ma20'], ['創 60 日新高且爆量', 'new_high60 vol_ratio>1.5'], ['紅三兵', 'p_three_red'], ['均量 1000 張以上', 'vol_ma20>=1000'], ['高於月線', 'above_ma20'], ['20 日新高', 'break_high20'], ['處置股', 'disposal'],
]));

test('市場、自選、產業、排序', () => {
  check([['半導體，ROE 大於 20%', '半導體業 roe>20'], ['市值大於100億的金融股', 'mcap>100 金融保險業'], ['銀行股', '金融保險業'], ['上櫃投信買超', 'TPEx trust>0'], ['自選股裡面殖利率大於4%', 'watch yield>4'], ['殖利率最高的 10 檔', 'sort:yield-1'], ['跌最多的前20檔', 'sort:chg_pct1'], ['不要ETF', 'mcap>0']]);
  assert.equal(say('上市和上櫃，本益比低於 15').market, 'all');
  assert.equal(say('半導體和航運').parts[1].state, 'no');            // 一檔只有一個產業，兩個都設就一檔都沒有
});

test('英文', () => check([
  ['P/E below 15 and dividend yield above 5%', 'pe<15 yield>5'], ['trusts buying 3 days in a row, price above MA20', 'trust_streak>=3 above_ma20'], ['3 consecutive days of foreign buying', 'foreign_streak>=3'], ['semiconductors, ROE above 20%, market cap over NT$10 billion', '半導體業 roe>20 mcap>100'],
  ['PE between 10 and 20', 'pe>=10 pe<=20'], ['price 50 to 100', 'close>=50 close<=100'], ['down more than 5% in 5 days', 'chg5<-5'], ['foreign net selling more than 500 lots', 'foreign<-500'], ['volume more than twice the average', 'vol_ratio>2'], ['turnover above NT$500 million', 'value>5'], ['P/E 15 or less', 'pe<=15'],
  ['price above MA20 and MA60', 'above_ma20 above_ma60'], ['highest dividend yield', 'sort:yield-1'], ['PE under 15 or yield over 5%', '!no'], ['stocks that will go up', '!no'], ['cheap stocks', '!ask'], ['hello world', '!unused'],
]));

test('不猜：這些都不能變成條件', () => {
  for (const text of ['會漲的股票', '明天會漲停的飆股', '給我明牌', '可以買什麼', '主力買超', '去年 EPS 大於 5', 'EPS 連續三年成長', '本益比低於同業平均', '創歷史新高', '120 日新高', '年線之上', '負債比低於50%', '外資買超5億', '外資持股比例大於30%', '近兩週漲幅大於10%', '外資連賣 3 天', '本益比低於 15 或殖利率大於 5%', '不要金融股', '非電子股', '沒有處置',
    '高殖利率', '本益比低', '殖利率 5%', '本益比 15 左右', '本益比低於', '外資', '外資連續5天', '投信買超 3 天', '大型股', '便宜', '電子股', 'MACD 大於 0', '黃金交叉', '即將除息', '市值大於 100 元', '股價高於殖利率', '本益比大於15倍以下', '低於 15', '買超', '12345', 'asdf', '', '，，，', '台積電']) assert.deepEqual(say(text).conds, [], text);
});

test('不要的東西不能反過來變成條件', () => {
  for (const text of ['處置股票以外', '金融股不要', '沒有賺錢的公司不要', '不要處置股', '把處置股排除', '不是半導體']) assert.deepEqual(say(text).conds, [], text);
  assert.equal(line('ETF除外，本益比低於15'), 'mcap>0 pe<15');
});

test('不猜：黏著看不懂的字，可能是另一項資料，要先問', () => {
  assert.equal(line('本益比低於15，毛周率大於5%'), 'pe<15 !unused');                     // 後半句不能變成「本益比大於 5」
  const [p] = say('稀釋本益比低於15').parts;
  assert.equal(p.state, 'ask'); assert.equal(line(p.picks[0][1]), 'pe<15');
  assert.equal(line('周轉率大於 5%'), '!no');
  const r = say('本益比低於 15 的好棒棒公司');
  assert.deepEqual(r.conds.map(short), ['pe<15']); assert.ok(r.parts.some(x => x.state === 'unused' && /棒/.test(x.text)), '沒用到的字要說');
});

test('解讀過的都要說出來：沒寫期別、單位、天數', () => {
  for (const [text, note] of [['EPS 大於 5 元', SAY.epsYtd], ['市值大於100', SAY.asYi], ['100元以下的股票', SAY.asPrice], ['漲 5%', SAY.asMore], ['RSI 低於 30', SAY.rsi14], ['創新高', SAY.high60], ['大戶增加', SAY.big1000], ['成交量大於 5 億', SAY.moneyVolume], ['跌破月線', SAY.crossDay]]) assert.ok(say(text).parts[0].notes.includes(note), text);
  assert.deepEqual(say('本益比低於 15、殖利率大於 5%').parts.flatMap(p => p.notes), []);
  assert.equal(line(say('EPS 大於 5 元，本益比低於 15').parts[0].picks[0][1]), 'eps_ttm>5 pe<15');
});

test('新高新低說的是股價，不能從別的項目借過來；天數的範圍兩頭都要', () => {
  for (const text of ['營收創新高', '成交量創新高', 'EPS創新低']) assert.equal(line(text), '!ask', text);
  assert.equal(line('外資買超創新高'), 'foreign>0 !ask'); assert.equal(line('外資買超，股價創新高'), 'foreign>0 new_high60');
  check([['外資連買 3-5 天', 'foreign_streak>=3 foreign_streak<=5'], ['連漲 3 天到 5 天', 'up_streak>=3 up_streak<=5'], ['ROE 15 up', 'roe>=15'], ['本益比 10 20', '!no'], ['3 到 5 日漲幅大於 5%', '!no']]);
});

test('範例和每一個建議的寫法，自己都讀得懂', () => {
  for (const text of [...EXAMPLES, ...Object.values(PICKS).flat(), ...[...Object.values(VAGUE), ...Object.values(NOPE)].flatMap(x => x[1]), SAY.priceHigh, SAY.priceLow]) { const { parts } = say(text); assert.ok(parts.length && parts.every(p => p.state === 'ok'), `${text}：${line(text)}`); }
});

test('按了建議，只換掉那一段；引用的字跟使用者打的一樣', () => {
  const text = '找 高殖利率、本益比低於 15，股價 100 元 以下', r = say(text);
  for (const p of r.parts) assert.equal(text.slice(p.from, p.to), p.text);
  assert.equal(line(r.parts[0].picks[1][1]), 'yield>5 pe<15 close<=100');
});

test('設出來的條件，選股頁都認得；每個數字欄位都有單位', () => {
  for (const text of [...EXAMPLES, '外資、投信都買超', 'MA5>MA20>MA60', '金融股']) assert.deepEqual(cleanConds(say(text).conds), say(text).conds, text);
  const plain = FIELDS.filter(f => f.type === 'num' && dimOf(f.key) === 'plain').map(f => f.key);
  assert.deepEqual(plain, ['rs20', 'rs60', 'k', 'd', 'dif', 'dea', 'osc', 'rsi6', 'rsi14', 'adx', 'pdi', 'mdi', 'cci20', 'wr14', 'mfi14', 'days'], '新的欄位要在 plain/read.js 寫單位');
});

test('資料的情況：只有上櫃有的先說，整個市場都沒有的不設', () => {
  const rows = [{ market: 'TWSE', pe: 10, close: 5 }, { market: 'TWSE', pe: null, close: 5 }, { market: 'TPEx', pe: 20, close: 5, trust: 3 }], parts = text => checkParts(say(text).parts, rows);
  assert.deepEqual(parts('投信買超')[0].notes, [SAY.only.TPEx]); assert.equal(parts('投信買超')[0].count, 1);
  assert.deepEqual(parts('本益比低於 15')[0].notes, [SAY.some('2', '3')]);
  const [p] = parts('EPS 年增率超過 30%'); assert.equal(p.state, 'no'); assert.deepEqual(p.conds, []); assert.deepEqual(p.notes, [SAY.wait]);
});

test('亂打也不會壞，也不會卡住', () => {
  const bits = ['本益比', '外資', '月線', '大於', '以下', '15', '5%', '億', '到', '或', '不要', '連', '天', '買超', '黃金交叉', '最高', '排序', '左右', '、', ' ', '和', '高', '比', 'MA5', 'above', '半', '年', '前10檔', '除息', '漲', '站上', '均量', '?', '\u{1F600}'];
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 6000; i++) {
    const text = Array.from({ length: 1 + rnd(9) }, () => bits[rnd(bits.length)]).join('');
    const r = say(text); assert.deepEqual(cleanConds(r.conds), r.conds, text);
    for (const p of r.parts) assert.ok(p.text && (p.state === 'ok' || p.notes.length), text);
  }
  assert.equal(say('本益比低於 15，'.repeat(100)).text.length, 200);
  assert.ok(sayable('市值大於 100 億')); for (const x of ['2330', '台積', 'NVDA', 'K', '']) assert.ok(!sayable(x), x);
});
