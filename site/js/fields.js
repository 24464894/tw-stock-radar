// 選股可以用的欄位，對應 snapshot.json 的 key。
export const FIELDS = [
  { key: 'close', label: '收盤價', type: 'num', group: '價格' },
  { key: 'chg_pct', label: '漲跌幅 %', type: 'num', group: '價格' },
  { key: 'volume', label: '成交量 (張)', type: 'num', group: '價格' },
  { key: 'vol_ma20', label: '20 日均量 (張)', type: 'num', group: '價格' },
  { key: 'vol_ratio', label: '量比 (今日量 / 20 日均量)', type: 'num', group: '價格' },
  { key: 'high20', label: '前 20 日最高價', type: 'num', group: '價格' },
  { key: 'ma5', label: 'MA5', type: 'num', group: '均線' },
  { key: 'ma10', label: 'MA10', type: 'num', group: '均線' },
  { key: 'ma20', label: 'MA20 (月線)', type: 'num', group: '均線' },
  { key: 'ma60', label: 'MA60 (季線)', type: 'num', group: '均線' },
  { key: 'bias20', label: '20 日乖離率 %', type: 'num', group: '均線' },
  { key: 'k', label: 'K (9)', type: 'num', group: '指標' },
  { key: 'd', label: 'D (9)', type: 'num', group: '指標' },
  { key: 'dif', label: 'MACD DIF', type: 'num', group: '指標' },
  { key: 'dea', label: 'MACD 訊號線 (DEA)', type: 'num', group: '指標' },
  { key: 'osc', label: 'MACD 柱狀體 (OSC)', type: 'num', group: '指標' },
  { key: 'rsi6', label: 'RSI 6', type: 'num', group: '指標' },
  { key: 'rsi14', label: 'RSI 14', type: 'num', group: '指標' },
  { key: 'foreign', label: '外資買賣超 (張)', type: 'num', group: '籌碼' },
  { key: 'trust', label: '投信買賣超 (張)', type: 'num', group: '籌碼' },
  { key: 'dealer', label: '自營商買賣超 (張)', type: 'num', group: '籌碼' },
  { key: 'insti_total', label: '三大法人合計 (張)', type: 'num', group: '籌碼' },
  { key: 'foreign_5d', label: '外資 5 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'trust_5d', label: '投信 5 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'insti_5d', label: '三大法人 5 日合計 (張)', type: 'num', group: '籌碼' },
  { key: 'foreign_streak', label: '外資連買天數', type: 'num', group: '籌碼' },
  { key: 'trust_streak', label: '投信連買天數', type: 'num', group: '籌碼' },
  { key: 'margin', label: '融資餘額 (張)', type: 'num', group: '籌碼' },
  { key: 'margin_chg', label: '融資增減 (張)', type: 'num', group: '籌碼' },
  { key: 'margin_chg_5d', label: '融資 5 日增減 (張)', type: 'num', group: '籌碼' },
  { key: 'short', label: '融券餘額 (張)', type: 'num', group: '籌碼' },
  { key: 'short_chg', label: '融券增減 (張)', type: 'num', group: '籌碼' },
  { key: 'kd_golden', label: 'KD 黃金交叉', type: 'bool', group: '訊號' },
  { key: 'kd_death', label: 'KD 死亡交叉', type: 'bool', group: '訊號' },
  { key: 'macd_golden', label: 'MACD 黃金交叉', type: 'bool', group: '訊號' },
  { key: 'macd_death', label: 'MACD 死亡交叉', type: 'bool', group: '訊號' },
  { key: 'ma5_cross_ma20', label: 'MA5 上穿 MA20', type: 'bool', group: '訊號' },
  { key: 'above_ma20', label: '收盤在月線之上', type: 'bool', group: '訊號' },
  { key: 'above_ma60', label: '收盤在季線之上', type: 'bool', group: '訊號' },
  { key: 'break_high20', label: '突破前 20 日高點', type: 'bool', group: '訊號' },
  { key: 'days', label: '資料天數', type: 'num', group: '其他' },
];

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
];

export const RESULT_COLUMNS = ['close', 'chg_pct', 'volume', 'vol_ratio', 'k', 'd', 'rsi14', 'bias20', 'insti_total', 'trust', 'margin_chg'];
