// Pine Script 範例，都是為這個網站自己寫的。只示範語法，不代表推薦，也不保證賺錢。
export const PINE_EXAMPLES = [
  {
    name: 'Pine：均線交叉', note: '最基本的寫法：短均線往上穿過長均線就買，往下穿就賣。',
    source: `//@version=6
strategy("均線交叉", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=100)

// 改這兩個數字就能換天數
shortLen = input.int(5, "短均線")
longLen  = input.int(20, "長均線")

shortMa = ta.sma(close, shortLen)
longMa  = ta.sma(close, longLen)

if ta.crossover(shortMa, longMa)
    strategy.entry("多單", strategy.long)
if ta.crossunder(shortMa, longMa)
    strategy.close("多單", comment="死亡交叉")

plot(shortMa, "短均線", color.orange)
plot(longMa, "長均線", color.blue)
`,
  },
  {
    name: 'Pine：RSI 反彈＋停損停利', note: 'RSI 從低檔回升就買，跌 6% 停損、漲 10% 停利。停損停利在盤中碰到價格就成交。',
    source: `//@version=6
strategy("RSI 反彈", default_qty_type=strategy.percent_of_equity, default_qty_value=100)

rsiValue = ta.rsi(close, 6)

if ta.crossover(rsiValue, 30)
    strategy.entry("反彈", strategy.long)

// 用成本價算出停損和停利的價格
cost = strategy.position_avg_price
strategy.exit("出場", "反彈", stop=cost * 0.94, limit=cost * 1.10, comment_loss="停損", comment_profit="停利")

plot(rsiValue, "RSI 6", color.purple)
hline(30, "30")
hline(70, "70")
`,
  },
  {
    name: 'Pine：突破 20 日高', note: '先掛單在前 20 天最高價，漲到才買；收盤跌破 10 日低就賣。',
    source: `//@version=6
strategy("突破 20 日高", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=100)

upper = ta.highest(high, 20)
lower = ta.lowest(low, 10)

// 指標還沒算出來之前不要掛單
if not na(upper) and strategy.position_size == 0
    strategy.entry("突破", strategy.long, stop=upper)
if strategy.position_size > 0
    strategy.cancel("突破")
if close < lower[1]
    strategy.close("突破", comment="跌破 10 日低")

plot(upper, "20 日高", color.red)
plot(lower, "10 日低", color.green)
`,
  },
  {
    name: 'Pine：MACD＋週線趨勢', note: 'MACD 黃金交叉，而且收盤在 5 週均線上面才買。示範怎麼拿週線。',
    source: `//@version=6
strategy("MACD＋週線", default_qty_type=strategy.percent_of_equity, default_qty_value=100)

[macdLine, signalLine, hist] = ta.macd(close, 12, 26, 9)
weekMa = request.security(syminfo.tickerid, "W", ta.sma(close, 5))

if ta.crossover(macdLine, signalLine) and close > weekMa
    strategy.entry("多單", strategy.long)
if ta.crossunder(macdLine, signalLine)
    strategy.close("多單")

plot(macdLine, "MACD", color.blue)
plot(signalLine, "Signal", color.orange)
`,
  },
  {
    name: 'Pine：布林通道（只畫線）', note: '這是指標 indicator()，沒有買賣，選「單一股票」看它畫的線。',
    source: `//@version=6
indicator("布林通道", overlay=true)

[middle, upper, lower] = ta.bb(close, 20, 2)

plot(middle, "中線", color.gray)
plot(upper, "上緣", color.red)
plot(lower, "下緣", color.green)
`,
  },
];

export const PINE_BLANK = `//@version=6
strategy("我的策略", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=100)

if ta.crossover(close, ta.sma(close, 20))
    strategy.entry("多單", strategy.long)
if ta.crossunder(close, ta.sma(close, 20))
    strategy.close("多單")
`;

/** 語法速查：[放進編輯器的字, 顯示的名稱, 說明] */
export const PINE_REF = [
  ['買賣', [
    ['strategy.entry("多單", strategy.long)', 'strategy.entry', '買進。預設下一個交易日開盤成交'],
    ['strategy.close("多單")', 'strategy.close', '賣掉那一筆'],
    ['strategy.exit("出場", "多單", stop=0, limit=0)', 'strategy.exit', '停損 stop、停利 limit，寫價格'],
    ['strategy.close_all()', 'strategy.close_all', '全部賣掉'],
    ['strategy.position_size', 'strategy.position_size', '手上有幾股，0 代表空手'],
    ['strategy.position_avg_price', 'strategy.position_avg_price', '平均成本'],
  ]],
  ['每天的資料', [
    ['close', 'open high low close', '開高低收'],
    ['volume', 'volume', '成交量，單位是股（1 張 = 1000）'],
    ['close[1]', 'close[1]', '昨天的收盤'],
    ['request.security(syminfo.tickerid, "W", close)', 'request.security', '週線 "W"、月線 "M"，只限同一檔'],
  ]],
  ['指標', [
    ['ta.sma(close, 20)', 'ta.sma', '均線'], ['ta.ema(close, 20)', 'ta.ema', '指數均線'],
    ['ta.rsi(close, 14)', 'ta.rsi', 'RSI'], ['ta.stoch(close, high, low, 9)', 'ta.stoch', 'KD 的 RSV'],
    ['[m, s, h] = ta.macd(close, 12, 26, 9)', 'ta.macd', 'MACD'], ['[mid, up, low1] = ta.bb(close, 20, 2)', 'ta.bb', '布林通道'],
    ['ta.atr(14)', 'ta.atr', '平均真實波幅'], ['ta.highest(high, 20)', 'ta.highest', '近幾天最高'], ['ta.lowest(low, 20)', 'ta.lowest', '近幾天最低'],
    ['ta.crossover(a, b)', 'ta.crossover', 'a 往上穿過 b'], ['ta.crossunder(a, b)', 'ta.crossunder', 'a 往下穿過 b'],
  ]],
  ['其他', [
    ['input.int(20, "天數")', 'input.int', '可以調的數字，這裡會用預設值'],
    ['plot(close, "名稱")', 'plot', '畫線，選單一股票時看得到'],
    ['var int count = 0', 'var', '每天都記得的變數，之後用 := 改'],
  ]],
];
export const PINE_NOTE = '支援 Pine v5、v6 的常用語法。不支援：import 函式庫、分鐘線、其他股票或指數、財報資料。圖形只畫 plot 和 hline。';
