// 白話選股認得的字，中文和英文都在這裡，中文版和英文版用同一份。怎麼組成條件在 read.js。
// 字都寫在正規表示式裡：英文版產生時不會去翻它（字串才會翻）。
//
// 每一列是 [種類, 內容, 樣子]。同一個位置有好幾個樣子符合時，取最長的，所以「股價淨值比」不會被當成「股價」。

/** 認得這個字，但本站沒有這項資料，或要換一種說法。內容對應 say.js 的 NOPE；mod 是修飾詞，會讓整段的意思改變 */
const nope = (id, re, mod = false) => ['nope', { id, mod }, re];
/** 形容詞，沒有一定的標準。內容對應 say.js 的 VAGUE */
const vague = (id, re) => ['vague', { id }, re];
const sub = (id, re) => ['sub', { id }, re];
const cmp = (op, re) => ['cmp', { op }, re];
const post = (op, re) => ['cmp', { op, post: true }, re];
const dir = (v, how, re) => ['dir', { v, how }, re];
const sig = (id, re) => ['sig', { id }, re];

export const WORDS = [
  // ---------- 分段、可以略過的字 ----------
  ['sep', null, /[,、。;!?\n，；]+|而且|並且|且|同時|另外|還有|還要|以及|再加上|加上|外加|然後|但是|但|also\b|but\b|while\b|then\b/iy],
  ['join', null, /和|與|跟|及|也|&|and\b|plus\b|as well as\b/iy],
  ['all', null, /都|皆|均(?![線量價])|全都|一起|同步|both\b|all\b/iy],
  ['or', null, /或者?是?|還是|or\b|either\b/iy],
  ['not', null, /不要|不含|不包括|不想要|不是|排除|剔除|扣掉|扣除|去掉|避開|除了|非(?!常)|除外|以外|之外|沒有|沒|無|不|not\b|no\b|without\b|exclud(?:e|es|ing)\b|except\b|non-?/iy],
  ['skip', null, /\s+|[()（）「」『』"'“”:：.·*\/|[\]]+|請|麻煩|幫我|幫忙|給我|替我|我想要?|我要|想要|想|我|你|列出來?|列|顯示|找出?|找到|篩選?|選出?|選股|挑出?|挑|看看?|有哪些|哪些|哪幾檔|哪|有什麼|什麼|條件|符合|目前|現在|當下|最近|最新|今天|今日|當天|當日|本日|近期|近|過去|前(?=\d|[一二三五六十])|的|之|了|呢|嗎|吧|啊|喔|個股|股票|公司|標的|類股|類|族群|概念(?=[,、。]|$)|這種|那種|這些|那些|一些|一點|些|支|檔|隻|只要|只|就|要|是|為|在|有|每[天日]|每|平常|再|最後|剛剛|剛(?!好)|即將|快要|快|到達|達到?|呈現?|出現|正在|正|持續|已經|已|又|很|非常|比較|更|股|值|處於|維持|保持|能夠?|可以|被|數字|水準|幅度|比率|程度|台股|臺股|台灣|臺灣|stocks?\b|shares?\b|compan(?:y|ies)\b|names?\b|with\b|that\b|which\b|whose\b|whos?e?\b|where\b|are\b|is\b|be\b|being\b|been\b|the\b|an?\b|have\b|has\b|having\b|its?\b|their\b|they\b|show\b|find\b|list\b|give\b|get\b|me\b|my\b|i\b|want\b|need\b|looking\b|screen\b|please\b|of\b|in\b|on\b|at\b|for\b|by\b|from\b|than\b|today\b|now\b|currently\b|current\b|latest\b|recent(?:ly)?\b|last\b|past\b|over the\b|any\b|some\b|only\b|just\b|must\b|should\b|ratio\b|value\b|level\b|taiwan(?:ese)?\b|day'?s\b|net\b|as\b/iy],

  // ---------- 市場、自選 ----------
  ['market', 'all', /上市(?:和|與|跟|、|及)?上?櫃/iy],
  ['market', 'TWSE', /上市(?:公司|股票|股)?|集中市場|TWSE(?:[- ]listed)?\b/iy],
  ['market', 'TPEx', /上櫃(?:公司|股票|股)?|櫃買|OTC\b|TPEX(?:[- ]listed)?\b/iy],
  ['watch', null, /(?:我的)?自選(?:股|清單|名單)?(?:裡面?|裏|中)?|watch ?list\b/iy],
  ['industry', 'electronics', /電子(?:類|股|類股|業|產業)|科技(?:類|股|類股|業)|electronics?\b|tech(?:nology)?\b/iy],
  ['industry', 'traditional', /傳產(?:類|股|類股)?|傳統產業|old economy\b/iy],

  // ---------- 比較 ----------
  cmp('>=', /至少|起碼|最少(?=要?有?[\d一二兩三四五六七八九十百千])|不低於|不小於|不少於|不下於|(?:不要|不能|不可|別)(?:低於|小於|少於)|(?:大|高|多)於或?等於|>=|=>|≥|≧|at least\b|no less than\b|not less than\b|not below\b|minimum(?: of)?\b|min\b|greater than or equal to\b/iy),
  cmp('>', /大於|高於|超過|多於|大過|高過|超出|逾|過(?=[\d一二兩三四五六七八九十百千半])|破(?=[\d一二兩三四五六七八九百千])|>|above\b|over\b|(?:greater|more|higher|larger|bigger) than\b|exceed(?:s|ing)?\b/iy),
  cmp('<=', /不超過|不高於|不大於|不多於|不逾|沒有?超過|(?:不要|不能|不可|別)(?:超過|大於|高於|多於)|最多(?=[\d一二兩三四五六七八九十百千])|至多|頂多|最高(?=[\d一二兩三四五六七八九十百千])|(?:小|低|少)於或?等於|<=|=<|≤|≦|at most\b|no more than\b|not more than\b|not above\b|up to\b|within\b|maximum(?: of)?\b|max\b|less than or equal to\b/iy),
  cmp('<', /小於|低於|少於|不到|不足|不滿|未滿|未達|低過|小過|<|below\b|under\b|(?:less|lower|fewer|smaller) than\b/iy),
  cmp('=', /等於|剛好是?|恰好|正好|==?|equals?(?: to)?\b|equal to\b|exactly\b/iy),
  post('>=', /或?以上|起跳|\+|(?:or|and) (?:more|higher|above|over|greater|up)\b/iy),
  post('<=', /或?以下|以內|之內|內|(?:or|and) (?:less|lower|below|under|fewer)\b/iy),
  ['cmp', { op: '>', post: true, on: true }, /之上|上方|上面/iy],
  ['cmp', { op: '<', post: true, on: true }, /之下|下方|下面/iy],
  ['cmp', { op: '>', on: true }, /站上|站穩|站回|守住|高過/iy],
  ['cmp', { op: '>', on: true, cross: true }, /突破|漲破|衝破|穿過|breaks? (?:out )?above\b/iy],
  ['cmp', { op: '<', on: true, cross: true }, /跌破|失守|跌落|摜破|breaks? (?:down )?below\b/iy],
  ['about', null, /左右|上下|附近|大約|大概|約|差不多|接近|around\b|about\b|roughly\b|near(?:ly)?\b|close to\b/iy],
  ['to', null, /到|至|~|-|–|—|to\b/iy],
  ['between', null, /介於|落在|之間|中間|between\b/iy],
  ['bi', null, /比/iy],
  ['hilo', 1, /高|大|多|high(?:er)?\b|large\b|big\b/iy],
  ['hilo', -1, /低|小|少|low(?:er)?\b|small\b/iy],
  ['super', 1, /最高|最大|最多|最強|由高到低|從高到低|由大到小|highest\b|largest\b|most\b|biggest\b/iy],
  ['super', -1, /最低|最小|最少|由低到高|從低到高|由小到大|lowest\b|smallest\b|least\b/iy],
  ['sort', null, /依照?|按照?|照|排序|排列|排名|排行|排|sort(?:ed)?(?: by)?\b|rank(?:ed)?(?: by)?\b/iy],
  ['count', null, /前?(?:\d+|[一二兩三四五六七八九十百]+)(?:檔|名|支|隻|大)|top ?\d+\b/iy],

  // ---------- 漲跌、買賣、增減 ----------
  dir(1, 'trade', /買超|淨買超?|買進|買入|買|加碼|(?:net )?(?:buying|bought|buys?|buyers?)\b/iy),
  dir(-1, 'trade', /賣超|淨賣超?|賣出|賣|減碼|調節|(?:net )?(?:selling|sold|sells?|sellers?)\b/iy),
  ['flat', null, /買賣超|每?週?增減|變化/iy],
  sub('move', /漲跌幅?|(?:price )?change\b/iy),
  dir(1, 'inc', /增加|上升|成長率?|增長|變多|大增|增|放大|提高|increas(?:e|es|ed|ing)\b|gr(?:ow(?:s|ing|th)?|ew)\b|rising\b|rises?\b/iy),
  ['dir', { v: 1, how: 'inc', x_up: true }, /up\b/iy],
  dir(-1, 'inc', /減少|下降|衰退|下滑|變少|大減|減|縮小|萎縮|decreas(?:e|es|ed|ing)\b|declin(?:e|es|ed|ing)\b|falling\b|falls?\b|shrinking\b|down\b/iy),
  dir(1, 'price', /上漲|漲幅|收漲|漲|gain(?:s|ed|ing)?\b/iy),
  dir(-1, 'price', /下跌|跌幅|收跌|跌|drop(?:s|ped|ping)?\b|lost\b/iy),
  ['days', { n: 5 }, /(?:a|one|the last|past) week\b/iy], ['days', { n: 20 }, /(?:a|one|the last|past) month\b/iy], ['days', { n: 60 }, /(?:a|one|the last|past) quarter\b/iy],
  ['num', { v: 2, unit: 'x' }, /twice\b|double\b/iy],
  ['double', null, /翻倍|倍增|翻一倍|成長一倍|doubl(?:ed|ing)\b/iy],
  ['cont', null, /連續|連|(?:in a|a) row\b|straight\b|consecutive\b/iy],

  // ---------- 股價和量 ----------
  sub('close', /(?:股價|收盤價?|價格|現價|價位|成交價|價(?=[<>=≥≤大小高低在]))|(?:share |stock |closing )?priced?\b|close\b/iy),
  sub('volume', /成交量|交易量|日成交量|成交張數|量能|量|volume\b/iy),
  sub('vol_ma20', /(?:20日|二十日|月)?均量|(?:20日|二十日|月)平均(?:成交)?量|平均(?:成交)?量|average volume\b|avg volume\b|(?:the |its )?average\b|20-?day (?:average|avg) volume\b/iy),
  sub('vol_ratio', /量比|relative volume\b/iy),
  sub('value', /成交值|成交金額|成交額|日成交值|turnover\b/iy),
  sub('amplitude', /當日振幅|振幅|day(?:'s)? range\b|intraday range\b/iy),
  sub('gap', /(?:開盤)?跳空(?:幅度)?|(?:opening )?gap\b/iy),
  sub('rs60', /(?:60日)?相對強度(?:RS)?|RS(?!I)(?:值|評等)?|relative strength(?! index)\b/iy),
  sub('rs20', /20日相對強度(?:RS)?|20日RS|20-?day (?:relative strength|RS)\b/iy),
  sub('fromhigh', /(?:距離?|離|從)?(?:前|近)?(?:(?:60|六十)日|一季|季|近期|波段)?(?:的)?(?:高點|最高點|最高價)(?:回檔|拉回|回落|修正|下跌|跌)?|(?:off|from|below)(?: the| its)? (?:60-?day )?high\b|60-?day high\b/iy),
  sub('fromlow', /(?:距離?|離|從)?(?:前|近)?(?:(?:60|六十)日|一季|季|近期|波段)?(?:的)?(?:低點|最低點|最低價)(?:反彈|上漲|漲)?|(?:off|from|above)(?: the| its)? (?:60-?day )?low\b|60-?day low\b/iy),
  sub('high20', /前?(?:20|二十)日(?:的)?(?:高點|最高點|最高價)|(?:prior )?20-?day high\b/iy),

  // ---------- 均線 ----------
  sub('ma5', /(?:5|五)日(?:移動平均線?|均線|均價|線)|MA ?5(?!\d)|SMA ?5(?!\d)|5(?:-?day)? ?(?:MA|moving average)\b|週線(?=之上|之下|上方|下方)/iy),
  sub('ma10', /(?:10|十)日(?:移動平均線?|均線|均價|線)|MA ?10(?!\d)|SMA ?10(?!\d)|10(?:-?day)? ?(?:MA|moving average)\b/iy),
  sub('ma20', /月均?線|(?:20|二十)日(?:移動平均線?|均線|均價|線)|MA ?20(?!\d)|SMA ?20(?!\d)|20(?:-?day)? ?(?:MA|moving average)\b/iy),
  sub('ma60', /季均?線|(?:60|六十)日(?:移動平均線?|均線|均價|線)|MA ?60(?!\d)|SMA ?60(?!\d)|60(?:-?day)? ?(?:MA|moving average)\b/iy),
  sub('maAll', /(?:所有|全部|各|每條|四條)(?:的)?(?:短中長期)?均線|all (?:the )?(?:moving averages|MAs)\b/iy),
  vague('ma', /均線|moving averages?\b/iy),
  sub('bias20', /(?:20日|二十日|月線)?乖離率?|bias\b|distance from MA ?20\b/iy),
  sub('bias5', /(?:5日|五日)乖離率?|distance from MA ?5\b/iy),
  sub('bias60', /(?:60日|六十日|季線)乖離率?|distance from MA ?60\b/iy),
  sig('bullMa', /均線(?:呈)?多頭排列|多頭排列|(?:bullish|bull) (?:MA |moving average )?(?:alignment|order)\b|moving averages in bullish order\b/iy),
  sig('bearMa', /均線(?:呈)?空頭排列|空頭排列|(?:bearish|bear) (?:MA |moving average )?(?:alignment|order)\b/iy),
  sig('maCross', /均線黃金交叉|moving average golden cross\b/iy),

  // ---------- 技術指標 ----------
  sub('k', /K值|K(?![DB線棒a-z])|%K\b/iy), sub('d', /D值|D(?![IEa-z])|%D\b/iy), sub('kd', /KDJ?(?:值|指標)?|stochastics?\b/iy),
  sub('dif', /(?:MACD ?)?DIF(?:F)?(?:值)?\b/iy), sub('dea', /(?:MACD ?)?DEA\b|MACD ?(?:訊號線|慢線)|MACD signal(?: line)?\b/iy),
  sub('osc', /MACD ?(?:的)?(?:柱狀體|柱狀|柱|紅綠柱)|柱狀體|OSC\b|MACD histogram\b/iy), sub('macd', /MACD(?:值|指標)?/iy),
  sub('rsi', /RSI(?:值|指標)?|relative strength index\b/iy), sub('rsi14', /(?:14日)RSI|RSI ?\(?14\)?(?!\d)/iy), sub('rsi6', /(?:6日)RSI|RSI ?\(?6\)?(?!\d)/iy),
  sub('boll_up', /布林(?:通道|帶)?(?:的)?上[軌緣]|上軌|(?:upper )bollinger(?: band)?\b|bollinger upper(?: band)?\b/iy),
  sub('boll_low', /布林(?:通道|帶)?(?:的)?下[軌緣]|下軌|(?:lower )bollinger(?: band)?\b|bollinger lower(?: band)?\b/iy),
  sub('boll_pos', /布林(?:通道|帶)?(?:的)?位置|bollinger position\b/iy), sub('boll_bw', /布林(?:通道|帶)?(?:的)?帶?寬度?|bollinger (?:band ?)?width\b/iy),
  sig('squeeze', /布林(?:通道|帶)?(?:正在)?(?:收窄|壓縮|收斂|縮口)|bollinger squeeze\b/iy),
  sub('atr_pct', /ATR(?:14)?(?: ?%)?|平均波動|波動度?率?|volatility\b/iy),
  sub('adx', /ADX(?: ?\(14\))?|趨勢強度|trend strength\b/iy), sub('pdi', /\+ ?DI\b/iy), sub('mdi', /[-−] ?DI\b/iy),
  sub('cci20', /CCI(?: ?\(20\))?/iy), sub('wr14', /威廉(?:指標)?(?: ?%R)?|W(?:illiams )?%R\b/iy), sub('mfi14', /MFI(?: ?\(14\))?|資金流量(?:指標)?|money flow(?: index)?\b/iy),
  ['cross', 1, /黃金交叉|金叉|golden cross(?:es)?\b/iy], ['cross', -1, /死亡交叉|死叉|death cross(?:es)?\b/iy],
  ['cross', 2, /向?上穿越?|cross(?:es|ed|ing)? (?:above|over)\b/iy], ['cross', -2, /向?下穿越?|cross(?:es|ed|ing)? (?:below|under)\b/iy],
  sig('kdLow', /KD ?(?:在|位於|值)?低檔|低檔KD|stochastics? (?:at |in )?(?:low|oversold)(?: levels?)?\b|KD (?:at |in )?(?:low|oversold)(?: levels?)?\b|KD超賣/iy),
  sig('kdHigh', /KD ?(?:在|位於|值)?高檔|高檔KD|KD (?:at |in )?(?:high|overbought)(?: levels?)?\b|KD超買/iy),
  sig('kdLowGold', /KD ?(?:在|於)?低檔(?:的)?黃金交叉|低檔KD黃金交叉|low KD golden cross\b/iy),
  sig('rsiLow', /RSI ?(?:超賣|過低)|超賣|(?:RSI )?oversold\b/iy), sig('rsiHigh', /RSI ?(?:超買|過熱)|超買|過熱|(?:RSI )?overbought\b/iy),

  // ---------- 訊號、型態 ----------
  sig('break20', /(?:20|二十)日新高|(?:突破|創|過)前?(?:20|二十)日(?:的)?(?:新高|高點|最高點?|高)|(?:breaks?|new) (?:the )?(?:prior )?20-?day high\b/iy),
  sig('high60', /創?(?:60|六十)日新高|創一季新高|突破(?:60|六十)日(?:高點|最高點?|高)|(?:new |breaks? )60-?day high\b/iy),
  sig('low60', /創?(?:60|六十)日新低|創一季新低|跌破(?:60|六十)日(?:低點|最低點?|低)|(?:new |breaks? )60-?day low\b/iy),
  sig('high', /創?(?:波段|近期)?新高|(?:at )?new highs?\b/iy), sig('low', /創?(?:波段|近期)?新低|(?:at )?new lows?\b/iy),
  sig('disposal', /處置(?:股票?|中)?|被處置|分盤交易|disposition(?: stocks?)?\b/iy),
  sig('spike', /爆量|爆大量|出量|帶量|量增|放量|volume (?:spike|surge)\b|heavy volume\b|on volume\b/iy),
  sig('upMargin', /價漲資減|資減價漲/iy), sig('marginSwap', /資減券增|券增資減/iy),
  sig('gapUp', /(?:向上|開高)跳空|跳空(?:開高|向上)|gap(?:s|ped)? up\b/iy), sig('gapDown', /(?:向下|開低)跳空|跳空(?:開低|向下)|gap(?:s|ped)? down\b/iy),
  sig('p_bull_engulf', /(?:多頭|看漲)吞噬|bullish engulfing\b/iy), sig('p_bear_engulf', /(?:空頭|看跌)吞噬|bearish engulfing\b/iy),
  sig('p_hammer', /錘子線?|槌子線?|鎚子線?|hammers?\b/iy), sig('p_shooting', /流星線?|射擊之星|shooting stars?\b/iy), sig('p_doji', /十字(?:線|星)|dojis?\b/iy),
  sig('p_morning', /晨星|早晨之星|morning stars?\b/iy), sig('p_evening', /夜星|黃昏之星|evening stars?\b/iy),
  sig('p_three_red', /紅三兵|three white soldiers\b/iy), sig('p_three_black', /黑三兵|三隻烏鴉|three black crows\b/iy),

  // ---------- 籌碼 ----------
  sub('foreign', /外資(?:法人|券商)?|foreign(?:ers?| investors?| institutions?)?\b/iy), sub('trust', /投信|(?:investment )?trusts?\b/iy),
  sub('dealer', /自營商?|dealers?\b/iy), sub('insti', /三大法人|法人|institution(?:s|al)?(?: investors?)?\b/iy),
  sub('insti_pct', /法人(?:買賣超|買超)?佔成交量(?:比重?)?/iy),
  sub('margin', /融資(?:餘額|張數)?|margin(?: balance| loans?)?\b/iy), sub('margin_cap', /融資(?:餘額)?[佔占]股本(?:比重?)?/iy),
  sub('short', /融券(?:餘額|張數)?|short(?: balance| interest)?\b/iy), sub('short_ratio', /券資比|short\/margin(?: ratio)?\b|short-?to-?margin(?: ratio)?\b/iy),
  sub('sbl', /借券(?:賣出)?(?:餘額)?|borrowed shorts?\b|SBL\b/iy),
  sub('big1000', /(?:千張|1000張|一千張)(?:以上)?(?:的)?(?:大戶(?:持股)?|大股東(?:持股)?|股東(?:持股)?|持股)(?:比例|比率|比重)?|大戶(?:持股)?(?:比例|比率|比重)?|(?:large|big) holders?\b|1,?000\+? lot holders?\b/iy),
  sub('big400', /(?:400|四百)張(?:以上)?(?:的)?(?:大戶(?:持股)?|股東(?:持股)?|持股)(?:比例|比率|比重)?|400\+? lot holders?\b/iy),
  sub('retail', /散戶(?:持股)?(?:比例|比率|比重)?|(?:10|十)張以下(?:的)?(?:散戶(?:持股)?|股東(?:持股)?|持股)(?:比例|比率|比重)?|retail(?: holders?| investors?)?\b/iy),
  sub('holders_n', /股東(?:人)?數|股東|(?:number of )?shareholders\b/iy),

  // ---------- 基本面 ----------
  sub('mcap', /(?:總)?市值|market ?cap(?:itali[sz]ation)?\b/iy), sub('pe', /本益比|本益|市盈率|P\/E(?:R)?\b|PER?\b|price[- ]to[- ]earnings\b/iy),
  sub('yield', /(?:現金|股息|股利)?殖利率|股息率|(?:dividend )?yields?\b/iy), sub('pb', /股價淨值比|股淨比|淨值比|市淨率|P\/B(?:R)?\b|PBR?\b|price[- ]to[- ]book\b/iy),
  sig('underBook', /(?:股價)?(?:低於|跌破|小於)(?:每股)?淨值|below book(?: value)?\b/iy),
  sub('roe', /(?:近(?:4|四)季(?:的)?)?ROE|股東權益報酬率?|權益報酬率|return on equity\b/iy),
  sub('eps', /EPS|每股(?:盈餘|純益|獲利|稅後純益)|earnings per share\b/iy), sub('eps_ttm', /近(?:4|四)季(?:的)?(?:累計)?(?:EPS|每股盈餘)|trailing EPS\b|TTM EPS\b|EPS,? (?:TTM|last (?:4|four) quarters)\b/iy),
  sub('eps_ytd', /(?:今年)?累計(?:EPS|每股盈餘)|今年(?:的)?(?:EPS|每股盈餘)|YTD EPS\b|year-to-date EPS\b/iy), sub('eps_q', /單季(?:EPS|每股盈餘)|quarterly EPS\b/iy),
  sub('eps_yoy', /(?:累計)?(?:EPS|每股盈餘)(?:的)?(?:年增率?|年成長率?|成長率?)|(?:獲利|盈餘)(?:年增率?|年成長率?|成長率?)|(?:EPS|earnings) (?:growth|YoY)\b/iy),
  sub('gm', /毛利率|毛利|gross margins?\b/iy), sub('gm_q', /單季毛利率?|quarterly gross margin\b/iy), sub('om', /營業利益率|營益率|operating margins?\b/iy), sub('nm', /(?:稅後)?(?:純益|淨利)率|net margins?\b/iy),
  sig('profit', /有賺錢|賺錢|有獲利|獲利為正|沒有?虧損|不虧損|不虧錢|沒虧錢|profitable\b/iy), sig('loss', /虧損|虧錢|賠錢|沒賺錢|不賺錢|loss-?making\b|unprofitable\b|losing money\b/iy),
  sub('rev', /(?:單月|月)?營收|營業額|(?:monthly )?revenues?\b|sales\b/iy), sub('rev_yoy', /年增率?|年成長率?|(?:單月|月)營收(?:年增率?|年成長率?|YoY)|營收(?:年增率?|年成長率?|YoY)|(?:monthly )?revenue YoY\b/iy),
  sub('rev_mom', /月增率?|月成長率?|(?:單月|月)?營收(?:月增率?|月成長率?|MoM)|revenue MoM\b/iy), sub('rev_cum_yoy', /(?:累計|今年)營收(?:年增率?|年?成長率?|YoY)|(?:YTD|year-to-date) revenue (?:growth|YoY)\b/iy),
  sub('rev_growth', /營收成長率?|revenue growth\b|sales growth\b/iy),
  sub('exdiv', /(?:距離)?除權除?息|除息|除權|配息日|ex-?div(?:idend)?s?\b|days to ex-?div(?:idend)?\b/iy),

  // ---------- 形容詞：沒有一定的標準，要使用者自己給數字 ----------
  vague('big', /大型(?:股|公司)?|權值股?|large[- ]caps?\b|blue chips?\b/iy), vague('mid', /中型(?:股|公司)?|mid[- ]caps?\b/iy), vague('small', /小型(?:股|公司)?|中小型(?:股|公司)?|small[- ]caps?\b/iy),
  vague('cheap', /便宜|不貴|低估|被低估|股價不高|價值股|cheap\b|inexpensive\b|undervalued\b|value stocks?\b/iy), vague('lowPrice', /銅板股?|低價股?|雞蛋水餃股|penny stocks?\b/iy), vague('highPrice', /高價股?/iy),
  vague('quality', /績優(?:股)?|體質(?:好|不錯|佳)|基本面(?:好|不錯|佳)|很?會賺錢的?|高獲利|獲利(?:好|佳|能力(?:好|強|佳)?)|quality\b/iy),
  vague('growth', /成長股|高成長|growth stocks?\b/iy), vague('dividend', /存股|高股息|高配息|定存股|high[- ]dividend\b|income stocks?\b/iy),
  vague('strong', /強勢(?:股)?|轉強|動能(?:強)?|strong(?:er|est)?\b|momentum\b/iy), vague('liquid', /熱門(?:股)?|成交(?:活絡|熱絡)|流動性(?:好|佳|高)|人氣(?:股)?|liquid\b|active\b/iy),
  vague('stable', /穩定|安全|抗跌|低波動|牛皮(?:股)?|stable\b|safe\b|low volatility\b/iy), vague('dip', /超跌|跌深|跌很多|回檔|拉回|pullbacks?\b|dips?\b/iy),
  vague('chips', /籌碼(?:集中|穩定|好|乾淨|安定)?|主力控盤|accumulation\b/iy), vague('sideways', /盤整|整理|橫盤|打底|consolidat(?:ing|ion)\b/iy),
  vague('cross', /(?:均線)?交叉/iy),

  // ---------- 會不會漲、該不該買：不回答 ----------
  ['advice', null, /(?:明天|下週|下個月|以後|之後|未來|接下來)?(?:一定|可能|準備|即將|快要|快|容易|還)?會(?:大|狂|飆)?(?:漲停|漲|噴|飆|翻倍)(?:的)?|(?:準備|即將|快要|快)(?:要)?(?:起漲|噴出|發動|大漲|上漲|漲)|飆股|妖股|明牌|報牌|潛力股?|黑馬股?|好股票?|最好的?(?:股票)?|值得(?:買|投資)|(?:可以|該|應該|適合|能)(?:買|進場)(?:的|哪一檔|什麼)?|推薦|建議|穩賺(?:不賠)?|賺大錢|下一(?:檔|支)\S{0,6}|買什麼|will (?:go up|rise|rally|soar|double)\b|going up\b|(?:good|best|top|hot|winning) (?:stocks?|picks?|buys?)\b|recommend(?:ed|ations?)?\b|should i buy\b|to buy\b|worth buying\b|multi-?baggers?\b|moonshots?\b/iy],

  // ---------- 知道在說什麼，但本站沒有 ----------
  nope('longMa', /年線|半年線|(?:120|240|200|100|50|30)(?:日(?:均線|線)|MA)|MA ?(?:120|240|200|100|50|30)(?!\d)|(?:200|100|50)-?day (?:MA|moving average)\b/iy),
  nope('otherMa', /(?:\d+|[一二三四六七八九十]+)日均線|MA ?\d+|週線|周線/iy), nope('otherAvgVol', /(?:\d+|[一二三四五六七八九十]+)日(?:平?均|平均成交)量/iy),
  nope('maSlope', /(?:月線|季線|均線)?(?:向上|上揚|翻揚|走揚|向下|下彎|走平)|trending (?:up|down)\b/iy),
  nope('maDist', /(?:距離|離|靠近|接近|貼近)(?:月線|季線|均線|(?:\d+|[一二三四五六七八九十]+)日(?:均線|線))/iy),
  nope('longHigh', /創?(?:\d+|[一二三四五六七八九十]+)(?:日|天|週|個?月)新[高低]|創?(?:歷史|一年|1年|今年|52週|52周|半年|三年|3年|五年|5年)(?:的)?(?:新高|高點|最高|新低|低點|最低)|(?:all-?time|52-?week|1-?year) (?:highs?|lows?)\b/iy, true),
  nope('broker', /主力|分點|券商分點|隔日沖|八大(?:官股)?|官股|broker branches\b/iy), nope('insider', /董監(?:事)?(?:持股|質押)?|大股東質押|內部人|insiders?\b/iy),
  nope('foreignHold', /外資(?:的)?持股(?:比例|比率|比重)?|投信(?:的)?持股(?:比例|比率|比重)?|foreign ownership\b/iy),
  nope('balance', /負債比?率?|流動比率?|速動比率?|存貨|現金流量?|自由現金流量?|應收帳款|ROA|資產報酬率?|股本|合約負債|資本支出|利息保障倍數|debt(?:[- ]to[- ]equity)?\b|free cash flow\b|cash flow\b|inventor(?:y|ies)\b/iy),
  nope('other', /(?:週轉|換手)率?|融資(?:使用|維持)率|每股(?:淨值|營收)|(?:外資|投信|主力)成本|成本價|當沖(?:比率?|率)?|β|beta\b|turnover rate\b/iy), nope('divHistory', /連續配[息股]|配息(?:率|年數|穩定)?|填息(?:天數|率)?|填權息?|(?:現金)?股利|股票股利|現金股息|每年配息|季配息?|月配息?|年配|半年配|payout(?: ratio)?\b/iy, true),
  nope('forecast', /預估|預期|展望|目標價|法說會?|評等|本益成長比|PEG\b|forward\b|estimated?\b|price targets?\b|guidance\b/iy, true),
  nope('past', /去年|前年|上個月|上月|上週|上周|昨天|昨日|前天|上一?季|前一?季|(?:19|20)\d\d年|(?:1[0-2]|[1-9])月(?:份)?(?!線)|第[一二三四1-4]季|Q[1-4]\b|yesterday\b|last (?:year|month|week|quarter)\b/iy, true),
  nope('calendar', /(?:本|這)(?:週|個?月|季|年)|今年(?:以來|來)?|年初(?:至今|以來|到現在)|this (?:week|month|quarter|year)\b|YTD\b|year[- ]to[- ]date\b/iy, true),
  nope('years', /(?:連續|近|過去)?(?:\d+|[一二兩三四五六七八九十]+)年(?:以上|來|內)?|連續(?:\d+|[一二兩三四五六七八九十]+)季(?!線)|(?:近|過去)(?:[2-9]|1\d|[二兩三四五六七八九十]+)季(?!線)|連續(?:\d+|[一二兩三四五六七八九十]+)個月|\d+ (?:consecutive )?(?:years?|quarters?)\b/iy, true),
  nope('versus', /同業|同產業|產業平均|行業平均|平均(?=[,、。]|$)|大盤|加權指數|的(?:\d+|[一二兩三四五])倍(?=的)|peers?\b|sector average\b|industry average\b|the market\b/iy, true),
  nope('theme', /(?:AI|人工智慧|電動車|機器人|低軌衛星|衛星|散熱|CPO|矽光子|CoWoS|伺服器|蘋果|特斯拉|輝達|軍工|重電|5G|元宇宙|資安|PCB|記憶體|被動元件|封測|晶圓代工|IC設計)(?:概念)?(?:股|供應鏈|題材)?|供應鏈|題材股?|概念股?|(?:AI|EV|robotics?|apple|tesla|nvidia) (?:supply chain|theme|related)\b/iy),
  nope('limit', /漲停板?|跌停板?|鎖漲停|limit[- ](?:up|down)\b/iy), nope('us', /美股|美國股票|US stocks?\b/iy), nope('emerging', /興櫃/iy), nope('holdings', /(?:我的)?(?:持股|庫存)(?=$|[,、。裡中的])|my holdings\b/iy),
  nope('intraday', /盤中|即時|分K|分鐘(?:線|K)|週K|月K|intraday\b|real-?time\b/iy, true), nope('news', /新聞|利多|利空|公告|news\b/iy),
];

/** 產業的俗稱 → 資料裡的產業名稱長什麼樣。broad 是那個產業比他說的還大 */
export const INDUSTRY_WORDS = [
  [/半導體(?:業|股|類股|類)?|semiconductors?\b|chip(?:s|makers?)?\b/iy, /^半導體/], [/金融(?:業|股|類股|類|保險業?)?|金控股?|financials?\b|finance\b/iy, /^金融/],
  [/銀行(?:業|股)?|保險(?:業|股)?|證券(?:業|股)?|壽險股?|banks?\b|insur(?:ers?|ance)\b/iy, /^金融/, true],
  [/航運(?:業|股|類股|類)?|shipping\b/iy, /^航運/], [/貨櫃(?:股|航運)?|散裝(?:股|航運)?|航空(?:業|股)?|airlines?\b/iy, /^航運/, true],
  [/生技(?:醫療)?(?:業|股|類股|類)?|醫療(?:業|股)?|biotech\b|healthcare\b|medical\b/iy, /^生技/], [/藥廠|製藥(?:股)?|新藥股?|醫材股?|pharma(?:ceuticals?)?\b/iy, /^生技/, true],
  [/光電(?:業|股|類股|類)?|optoelectronics?\b/iy, /^光電/], [/面板股?|LED股?|太陽能股?|鏡頭股?/iy, /^光電/, true],
  [/電腦(?:及?週邊)?(?:設備)?(?:業|股|類股|類)?|computers?\b/iy, /^電腦/], [/通信(?:網路)?(?:業|股|類股|類)?|網通(?:業|股|類股|類)?|telecoms?\b|communications?\b/iy, /^通信/],
  [/(?:電子)?零組件(?:業|股|類股|類)?|components?\b/iy, /^電子零組件/], [/電子通路(?:業|股)?|electronics? distribut(?:ors?|ion)\b/iy, /^電子通路/], [/資訊服務(?:業|股)?|軟體(?:業|股)?|IT services\b|software\b/iy, /^資訊服務/],
  [/其他電子(?:業|股)?|other electronics\b/iy, /^其他電子/], [/營建(?:業|股|類股|類)?|建材(?:營造)?(?:業|股)?|營造(?:業|股)?|建設股|construction\b/iy, /^建材營造/], [/房地產股?|real estate\b/iy, /^建材營造/, true],
  [/鋼鐵(?:業|股|類股|類|工業)?|steel\b/iy, /^鋼鐵/], [/塑膠(?:業|股|類股|類|工業)?|塑化股?|plastics?\b/iy, /^塑膠/], [/化學(?:業|股|工業)?|化工(?:業|股)?|chemicals?\b/iy, /^化學/],
  [/食品(?:業|股|類股|類|工業)?|foods?\b/iy, /^食品/], [/紡織(?:業|股|類股|類|纖維)?|textiles?\b/iy, /^紡織/], [/水泥(?:業|股|類股|類|工業)?|cement\b/iy, /^水泥/], [/造紙(?:業|股|工業)?|紙類股?|paper stocks?\b/iy, /^造紙/],
  [/橡膠(?:業|股|工業)?|輪胎股?|rubber\b/iy, /^橡膠/], [/汽車(?:業|股|類股|類|工業)?|autos?\b|automobiles?\b/iy, /^汽車/], [/電機(?:機械)?(?:業|股|類股|類)?|機械(?:業|股)?|machinery\b/iy, /^電機機械/], [/電線電纜股?|電纜(?:股)?|電器電纜|cables?\b/iy, /^電器電纜/],
  [/玻璃(?:陶瓷)?(?:業|股)?|glass\b/iy, /^玻璃/], [/觀光(?:餐旅|餐飲)?(?:業|股|類股|類)?|餐飲(?:業|股)?|飯店股?|tourism\b|hospitality\b/iy, /^觀光/], [/百貨(?:業|股|類股|類)?|貿易(?:百貨)?(?:業|股)?|零售(?:業|股)?|retailers?\b/iy, /^貿易百貨/],
  [/油電(?:燃氣)?(?:業|股)?|燃氣(?:業|股)?|天然氣股?|utilities\b/iy, /^油電/], [/綠能(?:環保)?(?:業|股)?|環保股?|green energy\b/iy, /^綠能/], [/數位雲端|雲端股?|digital and cloud\b|cloud\b/iy, /^數位雲端/], [/運動休閒(?:股)?|sports\b/iy, /^運動/], [/居家生活(?:股)?|household\b/iy, /^居家/],
  [/文創(?:業|股)?|文化創意(?:業|股)?|遊戲股?/iy, /^文化創意/], [/農業科技(?:業|股)?|agri(?:cultur(?:e|al)|tech)\b/iy, /^農業科技/], [/ETFs?/iy, /^ETF$/], [/存託憑證|TDR|depositary receipts\b/iy, /^存託/],
];
