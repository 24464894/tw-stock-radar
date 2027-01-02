// 自己寫指標的範例，都是為這個網站自己寫的。只示範怎麼寫，不代表推薦。
export const INDICATOR_EXAMPLES = [
  {
    name: '均線帶', note: '兩條均線，中間塗色：短的在上面塗紅，在下面塗綠。',
    source: `//@version=6
indicator("均線帶", overlay=true)

// 這幾行會變成「設定」裡可以調的數字
shortLen = input.int(10, "短天數", minval=1)
longLen  = input.int(30, "長天數", minval=1)

shortMa = ta.sma(close, shortLen)
longMa  = ta.sma(close, longLen)
isUp    = shortMa > longMa

p1 = plot(shortMa, "短均線", color=color.orange, linewidth=2)
p2 = plot(longMa, "長均線", color=color.blue, linewidth=2)
fill(p1, p2, color=isUp ? color.new(color.red, 80) : color.new(color.green, 80))
`,
  },
  {
    name: 'KD 交叉標記', note: '在 K 線上標出 KD 低檔黃金交叉、高檔死亡交叉。也能設警示。',
    source: `//@version=6
indicator("KD 交叉標記", overlay=true)

n     = input.int(9, "天數", minval=2)
low1  = input.int(30, "低檔")
high1 = input.int(70, "高檔")

rsv = ta.stoch(close, high, low, n)
k = ta.rma(rsv, 3)
d = ta.rma(k, 3)

buy  = ta.crossover(k, d) and k < low1
sell = ta.crossunder(k, d) and k > high1

plotshape(buy, "黃金交叉", shape.triangleup, location.belowbar, color.red, text = "買")
plotshape(sell, "死亡交叉", shape.triangledown, location.abovebar, color.green, text = "賣")

// 有這一行，就能在「警示」頁設提醒
alertcondition(buy, "KD 低檔黃金交叉")
`,
  },
  {
    name: 'RSI 變色', note: '自己一個分窗。太熱變紅、太冷變綠，背景也跟著變。',
    source: `//@version=6
indicator("RSI 變色")

n    = input.int(14, "天數", minval=2)
hot  = input.int(70, "太熱")
cold = input.int(30, "太冷")

r = ta.rsi(close, n)
c = r > hot ? color.red : r < cold ? color.green : color.gray

plot(r, "RSI", color=c, linewidth=2)
hline(70, "太熱", color=color.gray)
hline(30, "太冷", color=color.gray)
bgcolor(r > hot ? color.new(color.red, 88) : r < cold ? color.new(color.green, 88) : na)
`,
  },
  {
    name: '爆量 K 棒', note: '成交量是平常好幾倍的那幾天，K 棒換成黃色，上面加一個圓點。',
    source: `//@version=6
indicator("爆量 K 棒", overlay=true)

n     = input.int(20, "平均幾天", minval=2)
times = input.float(2.5, "幾倍算爆量", minval=1, step=0.5)

average = ta.sma(volume, n)[1]
isBig   = volume > average * times

barcolor(isBig ? color.yellow : na)
plotshape(isBig, "爆量", shape.circle, location.abovebar, color.yellow)
alertcondition(isBig, "爆量")
`,
  },
  {
    name: 'MACD 四色柱', note: '柱子分四種顏色，看得出力道變強還是變弱。',
    source: `//@version=6
indicator("MACD 四色柱")

fast = input.int(12, "快線")
slow = input.int(26, "慢線")
sig  = input.int(9, "訊號")

[dif, dea, osc] = ta.macd(close, fast, slow, sig)
stronger = math.abs(osc) >= math.abs(osc[1])
c = osc >= 0 ? (stronger ? color.red : color.new(color.red, 55)) : (stronger ? color.green : color.new(color.green, 55))

plot(osc, "柱", color=c, style=plot.style_columns)
plot(dif, "DIF", color=color.orange)
plot(dea, "DEA", color=color.blue)
`,
  },
  {
    name: '突破 N 日新高', note: '畫出前 N 天最高、最低價，收盤突破那天標記。',
    source: `//@version=6
indicator("突破新高", overlay=true)

n = input.int(20, "天數", minval=2)

top    = ta.highest(high, n)[1]
bottom = ta.lowest(low, n)[1]
newHigh = close > top and close[1] <= top[1]

plot(top, "前高", color=color.red, style=plot.style_stepline)
plot(bottom, "前低", color=color.green, style=plot.style_stepline)
plotshape(newHigh, "突破", shape.arrowup, location.belowbar, color.red, text = "突破")
alertcondition(newHigh, "突破新高")
`,
  },
  {
    name: '日線看週均線', note: '在日線上畫出 5 週、10 週均線。示範怎麼拿週線。',
    source: `//@version=6
indicator("週均線", overlay=true)

a = input.int(5, "第 1 條（週）", minval=1)
b = input.int(10, "第 2 條（週）", minval=1)

weekA = request.security(syminfo.tickerid, "W", ta.sma(close, a))
weekB = request.security(syminfo.tickerid, "W", ta.sma(close, b))

plot(weekA, "短週均", color=color.purple, linewidth=2)
plot(weekB, "長週均", color=color.teal, linewidth=2)
`,
  },
  {
    name: '離均線多遠', note: '股價離均線幾 %，超過就變色，常用來看有沒有漲過頭。',
    source: `//@version=6
indicator("離均線多遠 %")

n     = input.int(20, "均線天數", minval=2)
limit = input.float(10, "超過幾 % 變色", minval=1)
src   = input.source(close, "用哪個價格")

gap = (src / ta.sma(src, n) - 1) * 100
c = gap > limit ? color.red : gap < -limit ? color.green : color.gray

plot(gap, "離均線 %", color=c, style=plot.style_histogram, linewidth=3)
hline(0, "均線", color=color.gray)
`,
  },
  {
    name: '轉折價位', note: '自動找出高點和低點，用標籤寫上價格，再往右拉一條線。',
    source: `//@version=6
indicator("轉折價位", overlay=true)

n    = input.int(5, "左右各看幾根", minval=2)
keep = input.int(4, "留幾條線", minval=1, maxval=20)

// 左右 n 根都沒有它高（低），才算轉折，所以會晚 n 根才出現
top    = ta.pivothigh(high, n, n)
bottom = ta.pivotlow(low, n, n)
var line[] levels = array.new_line()

mark(price, c, look) =>
    label.new(bar_index - n, price, str.tostring(price, "#.##"), color=c, textcolor=color.white, style=look, size=size.small)
    levels.push(line.new(bar_index - n, price, bar_index, price, extend=extend.right, color=c, style=line.style_dashed))
    if levels.size() > keep
        line.delete(levels.shift())

if not na(top)
    mark(top, color.new(color.red, 20), label.style_label_down)
if not na(bottom)
    mark(bottom, color.new(color.green, 20), label.style_label_up)
`,
  },
  {
    name: '跳空缺口', note: '用方框標出跳空的地方，補滿了就不再往右畫。除權息那天也會算跳空，打開「還原股價」就不會。',
    source: `//@version=6
indicator("跳空缺口", overlay=true, max_boxes_count=100)

least = input.float(1, "至少跳空幾 %", minval=0, step=0.5)

var box[] ups   = array.new_box()
var box[] downs = array.new_box()
if low > high[1] * (1 + least / 100)
    ups.push(box.new(bar_index - 1, low, bar_index, high[1], border_color=color.new(color.red, 40), bgcolor=color.new(color.red, 80)))
if high < low[1] * (1 - least / 100)
    downs.push(box.new(bar_index - 1, low[1], bar_index, high, border_color=color.new(color.green, 40), bgcolor=color.new(color.green, 80)))

// 每天往右畫長一格，股價走回來補滿了就停
follow(list, isUp) =>
    if list.size() > 0
        for i = list.size() - 1 to 0
            b = list.get(i)
            box.set_right(b, bar_index)
            if isUp ? low <= box.get_bottom(b) : high >= box.get_top(b)
                list.remove(i)
follow(ups, true)
follow(downs, false)
`,
  },
  {
    name: '重點數字', note: '在圖的角落放一張小表格：近期漲跌、離高點多遠、成交量放大幾倍。',
    source: `//@version=6
indicator("重點數字", overlay=true)

top = input.bool(true, "放在上面")

up5    = (close / close[5] - 1) * 100
up20   = (close / close[20] - 1) * 100
peak   = ta.highest(high, 60)
below  = (close / peak - 1) * 100
volume5 = volume / ta.sma(volume, 5)[1]

var t = table.new(top ? position.top_right : position.bottom_right, 2, 4, bgcolor=color.new(color.black, 20), border_width=1, border_color=color.new(color.gray, 60))
row(i, name, value, c) =>
    table.cell(t, 0, i, name, text_color=color.silver, text_halign=text.align_left, text_size=size.small)
    table.cell(t, 1, i, value, text_color=c, text_halign=text.align_right, text_size=size.small)
paintOf(x) => x > 0 ? color.red : x < 0 ? color.green : color.white

if barstate.islast
    row(0, "近 5 根", str.tostring(up5, "#.#") + "%", paintOf(up5))
    row(1, "近 20 根", str.tostring(up20, "#.#") + "%", paintOf(up20))
    row(2, "離 60 根高點", str.tostring(below, "#.#") + "%", paintOf(below))
    row(3, "量是平常的", str.tostring(volume5, "#.#") + " 倍", color.white)
`,
  },
];

export const INDICATOR_BLANK = `//@version=6
indicator("我的指標", overlay=true)

n = input.int(20, "天數", minval=1)

plot(ta.sma(close, n), "均線", color=color.orange, linewidth=2)
`;

/** 語法速查：[放進編輯器的字, 顯示的名稱, 說明] */
export const INDICATOR_REF = [
  ['畫什麼', [
    ['plot(close, "名稱", color=color.orange)', 'plot', '畫一條線'],
    ['plot(volume, "名稱", style=plot.style_columns)', 'plot.style_columns', '畫柱子。還有 stepline 階梯、area 面積、circles 圓點'],
    ['plotshape(close > open, "名稱", shape.triangleup, location.belowbar, color.red, text = "買")', 'plotshape', '條件成立那天做標記'],
    ['hline(70, "名稱")', 'hline', '水平線'],
    ['bgcolor(close > open ? color.new(color.red, 90) : na)', 'bgcolor', '塗底色，na 是不塗'],
    ['barcolor(close > open ? color.yellow : na)', 'barcolor', '換 K 棒的顏色'],
    ['p1 = plot(high)\np2 = plot(low)\nfill(p1, p2, color=color.new(color.blue, 85))', 'fill', '兩條線中間塗色'],
    ['alertcondition(close > open, "名稱")', 'alertcondition', '成立時可以在「警示」頁提醒'],
  ]],
  ['標籤、線、框和表格', [
    ['if barstate.islast\n    label.new(bar_index, high, "文字", color=color.blue, textcolor=color.white)', 'label.new', '在某一根 K 棒寫字，barstate.islast 是最後一根'],
    ['if barstate.islast\n    line.new(bar_index - 20, low[20], bar_index, low, extend=extend.right, color=color.orange)', 'line.new', '兩點連成直線，extend 可以往左右延伸'],
    ['if barstate.islast\n    box.new(bar_index - 20, ta.highest(20), bar_index, ta.lowest(20), bgcolor=color.new(color.blue, 85))', 'box.new', '方框：左、上、右、下'],
    ['if barstate.islast\n    t = table.new(position.top_right, 2, 1)\n    table.cell(t, 0, 0, "收盤")\n    table.cell(t, 1, 0, str.tostring(close))', 'table.new', '角落的小表格：位置、幾欄、幾列'],
    ['var line one = na\nline.delete(one)\none := line.new(bar_index - 5, low[5], bar_index, low)', 'line.delete', '先刪掉舊的再畫新的，圖上就只有一條。標籤、框也一樣'],
  ]],
  ['可以調的設定', [
    ['n = input.int(20, "天數", minval=1)', 'input.int', '整數'], ['x = input.float(2.0, "倍數", step=0.1)', 'input.float', '小數'],
    ['show = input.bool(true, "顯示")', 'input.bool', '開關'], ['c = input.color(color.red, "顏色")', 'input.color', '顏色'],
    ['t = input.string("SMA", "算法", options=["SMA", "EMA"])', 'input.string', '選單'], ['src = input.source(close, "價格")', 'input.source', '用哪個價格'],
  ]],
  ['每天的資料', [
    ['close', 'open high low close', '開高低收'], ['volume', 'volume', '成交量，單位是股（1 張 = 1000）'], ['close[1]', 'close[1]', '前一根的收盤'],
    ['request.security(syminfo.tickerid, "W", close)', 'request.security', '週線 "W"、月線 "M"，只限同一檔'],
  ]],
  ['計算', [
    ['ta.sma(close, 20)', 'ta.sma', '均線'], ['ta.ema(close, 20)', 'ta.ema', '指數均線'], ['ta.rsi(close, 14)', 'ta.rsi', 'RSI'], ['ta.stoch(close, high, low, 9)', 'ta.stoch', 'KD 的 RSV'],
    ['[m, s, h] = ta.macd(close, 12, 26, 9)', 'ta.macd', 'MACD'], ['[mid, up, dn] = ta.bb(close, 20, 2)', 'ta.bb', '布林通道'], ['ta.atr(14)', 'ta.atr', '平均真實波幅'],
    ['ta.highest(high, 20)', 'ta.highest', '近幾天最高'], ['ta.lowest(low, 20)', 'ta.lowest', '近幾天最低'], ['ta.crossover(a, b)', 'ta.crossover', 'a 往上穿過 b'], ['ta.crossunder(a, b)', 'ta.crossunder', 'a 往下穿過 b'],
  ]],
];
/** 找語法。沒有符合的段落不會出現 */
export function indicatorRef(query) {
  const q = query.trim().toLowerCase();
  return INDICATOR_REF.map(([title, rows]) => ({ title, rows: rows.filter(r => !q || r.some(x => x.toLowerCase().includes(q))).map(([use, name, doc]) => ({ use, name, doc })) })).filter(s => s.rows.length);
}
