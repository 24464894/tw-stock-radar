// 選股可以用的欄位，對應 snapshot.json 的 key。short 是表格標題用的短名字。
export const FIELDS = [
  { key: 'close', label: '收盤價', type: 'num', group: '價格' },
  { key: 'chg_pct', label: '漲跌幅 %', type: 'num', group: '價格' },
  { key: 'volume', label: '成交量 (張)', type: 'num', group: '價格' },
  { key: 'vol_ma20', label: '20 日均量 (張)', type: 'num', group: '價格' },
  { key: 'vol_ratio', label: '量比 (今日量 / 20 日均量)', type: 'num', group: '價格' },
  { key: 'high20', label: '前 20 日最高價', type: 'num', group: '價格' },
  { key: 'value', label: '成交值 (億，估算)', type: 'num', group: '價格' },
  { key: 'chg5', label: '5 日漲跌 %', type: 'num', group: '價格' },
  { key: 'chg20', label: '20 日漲跌 %', type: 'num', group: '價格' },
  { key: 'chg60', label: '60 日漲跌 %', type: 'num', group: '價格' },
  { key: 'rs20', label: '相對強度 RS (20 日，1~99)', type: 'num', group: '價格' },
  { key: 'rs60', label: '相對強度 RS (60 日，1~99)', type: 'num', group: '價格' },
  { key: 'amplitude', label: '當日振幅 %', type: 'num', group: '價格' },
  { key: 'gap', label: '開盤跳空 %', type: 'num', group: '價格' },
  { key: 'up_streak', label: '連漲天數 (連跌為負)', type: 'num', group: '價格' },
  { key: 'high60', label: '60 日最高價', type: 'num', group: '價格' },
  { key: 'low60', label: '60 日最低價', type: 'num', group: '價格' },
  { key: 'from_high60', label: '離 60 日高點 %', type: 'num', group: '價格' },
  { key: 'from_low60', label: '離 60 日低點 %', type: 'num', group: '價格' },
  { key: 'ma5', label: 'MA5', type: 'num', group: '均線' },
  { key: 'ma10', label: 'MA10', type: 'num', group: '均線' },
  { key: 'ma20', label: 'MA20 (月線)', type: 'num', group: '均線' },
  { key: 'ma60', label: 'MA60 (季線)', type: 'num', group: '均線' },
  { key: 'bias20', label: '20 日乖離率 %', type: 'num', group: '均線' },
  { key: 'bias5', label: '5 日乖離率 %', type: 'num', group: '均線' },
  { key: 'bias60', label: '60 日乖離率 %', type: 'num', group: '均線' },
  { key: 'k', label: 'K (9)', type: 'num', group: '指標' },
  { key: 'd', label: 'D (9)', type: 'num', group: '指標' },
  { key: 'dif', label: 'MACD DIF', type: 'num', group: '指標' },
  { key: 'dea', label: 'MACD 訊號線 (DEA)', type: 'num', group: '指標' },
  { key: 'osc', label: 'MACD 柱狀體 (OSC)', type: 'num', group: '指標' },
  { key: 'rsi6', label: 'RSI 6', type: 'num', group: '指標' },
  { key: 'rsi14', label: 'RSI 14', type: 'num', group: '指標' },
  { key: 'boll_up', label: '布林上軌 (20, 2)', type: 'num', group: '指標' },
  { key: 'boll_low', label: '布林下軌 (20, 2)', type: 'num', group: '指標' },
  { key: 'boll_pos', label: '布林位置 % (下軌 0、上軌 100)', type: 'num', group: '指標' },
  { key: 'boll_bw', label: '布林帶寬 %', type: 'num', group: '指標' },
  { key: 'atr_pct', label: '平均波動 ATR14 %', type: 'num', group: '指標' },
  { key: 'adx', label: 'ADX (14) 趨勢強度', type: 'num', group: '指標' },
  { key: 'pdi', label: '+DI (14)', type: 'num', group: '指標' },
  { key: 'mdi', label: '−DI (14)', type: 'num', group: '指標' },
  { key: 'cci20', label: 'CCI (20)', type: 'num', group: '指標' },
  { key: 'wr14', label: '威廉 %R (14)', type: 'num', group: '指標' },
  { key: 'mfi14', label: '資金流量 MFI (14)', type: 'num', group: '指標' },
  { key: 'foreign', label: '外資買賣超 (張)', type: 'num', group: '籌碼' },
  { key: 'trust', label: '投信買賣超 (張)', type: 'num', group: '籌碼' },
  { key: 'dealer', label: '自營商買賣超 (張)', type: 'num', group: '籌碼' },
  { key: 'insti_total', label: '三大法人合計 (張)', type: 'num', group: '籌碼' },
  { key: 'foreign_5d', label: '外資 5 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'trust_5d', label: '投信 5 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'insti_5d', label: '三大法人 5 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'foreign_streak', label: '外資連買天數', type: 'num', group: '籌碼' },
  { key: 'trust_streak', label: '投信連買天數', type: 'num', group: '籌碼' },
  { key: 'insti_pct', label: '法人買賣超佔成交量 %', type: 'num', group: '籌碼' },
  { key: 'insti_20d', label: '三大法人 20 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'insti_streak', label: '法人連買天數 (連賣為負)', type: 'num', group: '籌碼' },
  { key: 'margin', label: '融資餘額 (張)', type: 'num', group: '籌碼' },
  { key: 'margin_chg', label: '融資增減 (張)', type: 'num', group: '籌碼' },
  { key: 'margin_chg_5d', label: '融資 5 日增減 (張)', type: 'num', group: '籌碼' },
  { key: 'margin_pct_5d', label: '融資 5 日增減 %', type: 'num', group: '籌碼' },
  { key: 'margin_pct_20d', label: '融資 20 日增減 %', type: 'num', group: '籌碼' },
  { key: 'margin_cap', label: '融資佔股本 %', type: 'num', group: '籌碼' },
  { key: 'short', label: '融券餘額 (張)', type: 'num', group: '籌碼' },
  { key: 'short_chg', label: '融券增減 (張)', type: 'num', group: '籌碼' },
  { key: 'short_ratio', label: '券資比 %', type: 'num', group: '籌碼' },
  { key: 'sbl', label: '借券賣出餘額 (張，上櫃)', type: 'num', group: '籌碼' },
  { key: 'sbl_chg', label: '借券賣出增減 (張，上櫃)', type: 'num', group: '籌碼' },
  { key: 'big1000', label: '千張大戶持股 %', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'big400', label: '400 張以上持股 %', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'retail', label: '10 張以下持股 %', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'holders_n', label: '股東人數', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'big1000_chg', label: '千張大戶週增減 (百分點)', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'big400_chg', label: '400 張以上週增減 (百分點)', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'retail_chg', label: '10 張以下週增減 (百分點)', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'holders_chg', label: '股東人數週增減 %', type: 'num', group: '大戶 (集保，每週)' },
  { key: 'mcap', label: '市值 (億)', type: 'num', group: '基本面' },
  { key: 'pe', label: '本益比', type: 'num', group: '基本面' },
  { key: 'yield', label: '殖利率 %', type: 'num', group: '基本面' },
  { key: 'pb', label: '股價淨值比', type: 'num', group: '基本面' },
  { key: 'eps_ttm', label: '近四季 EPS (由官方本益比反推)', short: '近四季 EPS', type: 'num', group: '基本面' },
  { key: 'roe', label: '近四季 ROE % (淨值比 ÷ 本益比)', short: '近四季 ROE %', type: 'num', group: '基本面' },
  { key: 'rev', label: '單月營收 (億)', type: 'num', group: '月營收' },
  { key: 'rev_yoy', label: '營收年增 %', type: 'num', group: '月營收' },
  { key: 'rev_mom', label: '營收月增 %', type: 'num', group: '月營收' },
  { key: 'rev_cum_yoy', label: '累計營收年增 %', type: 'num', group: '月營收' },
  // 季報是官方的「年初累計到最新一季」。wait：要有前一季或去年的季報才算得出來，全市場都還沒有值時選單先不列
  { key: 'eps_ytd', label: '累計 EPS (元，年初到最新一季)', short: '累計 EPS', type: 'num', group: '季報' },
  { key: 'gm', label: '毛利率 % (年初到最新一季)', short: '毛利率 %', type: 'num', group: '季報' },
  { key: 'om', label: '營業利益率 % (年初到最新一季)', short: '營業利益率 %', type: 'num', group: '季報' },
  { key: 'nm', label: '稅後純益率 % (年初到最新一季)', short: '稅後純益率 %', type: 'num', group: '季報' },
  { key: 'eps_q', label: '單季 EPS (元，最新一季)', short: '單季 EPS', type: 'num', group: '季報', wait: true },
  { key: 'gm_q', label: '單季毛利率 % (最新一季)', short: '單季毛利率 %', type: 'num', group: '季報', wait: true },
  { key: 'eps_yoy', label: '累計 EPS 年增 %', type: 'num', group: '季報', wait: true },
  { key: 'kd_golden', label: 'KD 黃金交叉', type: 'bool', group: '訊號' },
  { key: 'kd_death', label: 'KD 死亡交叉', type: 'bool', group: '訊號' },
  { key: 'macd_golden', label: 'MACD 黃金交叉', type: 'bool', group: '訊號' },
  { key: 'macd_death', label: 'MACD 死亡交叉', type: 'bool', group: '訊號' },
  { key: 'ma5_cross_ma20', label: 'MA5 上穿 MA20', type: 'bool', group: '訊號' },
  { key: 'above_ma20', label: '收盤在月線之上', type: 'bool', group: '訊號' },
  { key: 'above_ma60', label: '收盤在季線之上', type: 'bool', group: '訊號' },
  { key: 'break_high20', label: '突破前 20 日高點', type: 'bool', group: '訊號' },
  { key: 'new_high60', label: '創 60 日新高', type: 'bool', group: '訊號' },
  { key: 'new_low60', label: '創 60 日新低', type: 'bool', group: '訊號' },
  { key: 'disposal', label: '處置股票', type: 'bool', group: '訊號' },
  { key: 'p_bull_engulf', label: '多頭吞噬', type: 'bool', group: 'K 線型態' },
  { key: 'p_bear_engulf', label: '空頭吞噬', type: 'bool', group: 'K 線型態' },
  { key: 'p_hammer', label: '錘子線', type: 'bool', group: 'K 線型態' },
  { key: 'p_shooting', label: '流星線', type: 'bool', group: 'K 線型態' },
  { key: 'p_doji', label: '十字線', type: 'bool', group: 'K 線型態' },
  { key: 'p_morning', label: '晨星', type: 'bool', group: 'K 線型態' },
  { key: 'p_evening', label: '夜星', type: 'bool', group: 'K 線型態' },
  { key: 'p_three_red', label: '紅三兵', type: 'bool', group: 'K 線型態' },
  { key: 'p_three_black', label: '黑三兵', type: 'bool', group: 'K 線型態' },
  { key: 'days', label: '資料天數', type: 'num', group: '其他' },
  { key: 'exdiv_in', label: '距離除權息天數', type: 'num', group: '其他' },
];

// 「產業」不是數字欄位，用特別的條件存：{ field: '_industry', value: '半導體業' }
export const INDUSTRY = '_industry';
// 「用還原股價」也跟條件存在一起，已存的條件和警示才會記得：{ field: '_adj' }
export const ADJ = '_adj';

export const FIELD = Object.fromEntries(FIELDS.map(f => [f.key, f]));

// 預設策略 (presets)。只是常見條件的組合範例，不代表推薦。
// needs = 至少要累積幾個交易日，條件才有意義。
export const PRESETS = [
  { name: '強勢上漲 (漲幅 ≥ 5%)', needs: 1, conds: [ { field: 'chg_pct', op: '>=', value: 5 } ] },
  { name: '上櫃法人買超', needs: 1, conds: [ { field: 'insti_total', op: '>', value: 0 }, { field: 'chg_pct', op: '>', value: 0 } ] },
  { name: '融資大減', needs: 1, conds: [ { field: 'margin_chg', op: '<=', value: -500 } ] },
  { name: '投信連買 3 天', needs: 3, conds: [ { field: 'trust_streak', op: '>=', value: 3 } ] },
  { name: '法人買、融資減 (5 日)', needs: 6, conds: [
    { field: 'insti_5d', op: '>', value: 0 }, { field: 'margin_chg_5d', op: '<', value: 0 } ] },
  { name: 'KD 低檔黃金交叉', needs: 10, conds: [
    { field: 'kd_golden' }, { field: 'k', op: '<', value: 30 } ] },
  { name: 'RSI 超賣', needs: 15, conds: [ { field: 'rsi14', op: '<', value: 30 } ] },
  { name: '帶量突破 20 日高', needs: 21, conds: [
    { field: 'break_high20' }, { field: 'vol_ratio', op: '>=', value: 1.5 } ] },
  { name: 'MACD 黃金交叉且站上月線', needs: 35, conds: [
    { field: 'macd_golden' }, { field: 'above_ma20' } ] },
  { name: '均線多頭排列', needs: 60, conds: [
    { field: 'ma5', op: '>', rhsField: 'ma20' }, { field: 'ma20', op: '>', rhsField: 'ma60' }, { field: 'above_ma20' } ] },
  { name: '千張大戶過半、融資減少', needs: 6, conds: [
    { field: 'big1000', op: '>=', value: 50 }, { field: 'margin_pct_5d', op: '<', value: -3 }, { field: 'value', op: '>=', value: 0.5 } ] },
  { name: '價漲資減 (5 日)', needs: 6, conds: [
    { field: 'chg5', op: '>', value: 3 }, { field: 'margin_pct_5d', op: '<', value: -3 }, { field: 'value', op: '>=', value: 0.5 } ] },
  { name: '高券資比且股價轉強', needs: 20, conds: [
    { field: 'short_ratio', op: '>=', value: 20 }, { field: 'above_ma20' }, { field: 'value', op: '>=', value: 0.5 } ] },
  { name: '營收年增、股價不貴', needs: 1, conds: [
    { field: 'rev_yoy', op: '>=', value: 20 }, { field: 'rev_cum_yoy', op: '>', value: 0 }, { field: 'pe', op: '<', value: 15 } ] },
  { name: '高獲利、本益比不高', needs: 1, conds: [
    { field: 'roe', op: '>=', value: 15 }, { field: 'om', op: '>=', value: 15 }, { field: 'pe', op: '<', value: 20 } ] },
  { name: '季報：賺錢、毛利高、營收成長', needs: 1, conds: [
    { field: 'eps_ytd', op: '>=', value: 3 }, { field: 'gm', op: '>=', value: 30 }, { field: 'rev_cum_yoy', op: '>=', value: 20 } ] },
  { name: '本業很賺、營收還在成長', needs: 1, conds: [
    { field: 'om', op: '>=', value: 20 }, { field: 'rev_cum_yoy', op: '>=', value: 10 }, { field: 'rev_yoy', op: '>', value: 0 } ] },
  { name: '高殖利率', needs: 1, conds: [
    { field: 'yield', op: '>=', value: 5 }, { field: 'pb', op: '<', value: 2 }, { field: 'mcap', op: '>=', value: 100 } ] },
  { name: '相對強勢 (RS ≥ 90)', needs: 60, conds: [
    { field: 'rs60', op: '>=', value: 90 }, { field: 'rs20', op: '>=', value: 80 }, { field: 'value', op: '>=', value: 0.5 } ] },
  { name: '布林收窄', needs: 20, conds: [
    { field: 'boll_bw', op: '<', value: 6 }, { field: 'value', op: '>=', value: 0.5 } ] },
];

export const RESULT_COLUMNS = ['close', 'chg_pct', 'volume', 'vol_ratio', 'k', 'd', 'rsi14', 'bias20', 'insti_total', 'trust', 'margin_chg'];

// 結果表格的欄位組合。篩選條件用到的欄位會自動加在最前面。
export const COLUMN_SETS = [
  { key: 'base', name: '總覽', cols: RESULT_COLUMNS },
  { key: 'price', name: '漲跌與強弱', cols: ['close', 'chg_pct', 'chg5', 'chg20', 'chg60', 'rs20', 'rs60', 'from_high60', 'value', 'atr_pct'] },
  { key: 'tech', name: '技術指標', cols: ['close', 'chg_pct', 'k', 'd', 'osc', 'rsi14', 'adx', 'boll_pos', 'boll_bw', 'mfi14', 'cci20'] },
  { key: 'chip', name: '籌碼', cols: ['close', 'chg_pct', 'big1000', 'big400', 'retail', 'margin_pct_5d', 'margin_cap', 'short_ratio', 'insti_total', 'insti_pct', 'insti_streak'] },
  { key: 'fund', name: '基本面', cols: ['close', 'chg_pct', 'industry', 'mcap', 'pe', 'yield', 'pb', 'rev', 'rev_yoy', 'rev_mom', 'rev_cum_yoy'] },
  { key: 'profit', name: '季報', cols: ['close', 'chg_pct', 'industry', 'fin_q', 'eps_ytd', 'gm', 'om', 'nm', 'rev_cum_yoy', 'eps_ttm', 'roe', 'pe'] },
];
