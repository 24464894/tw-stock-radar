// 連動表 (feature map)：網站每個功能，和它該跟哪些功能連動。管理頁照這張表畫，自動測試也照這張表檢查，沒過就不會發佈。
// 怎麼填見 docs/改UI指南.md 的「新功能要先填連動表」。這個檔案是公開的，不要寫不能公開的事。
//
//   tests/test_feature_map.py       有沒有漏填：新的頁面、新的 ui/ 檔案、新存的資料，沒寫進來就失敗
//   tests/browser/links.spec.mjs    真的打開網站，把每一條 ok 按一次
//
// 每一格只有三種：
//   ok(怎麼連, 檢查)       已連動。檢查是給瀏覽器測試用的：
//       { hook }           這個功能的頁面上有這個元件（data-hook）
//       { hook, to }       而且按下去會到 to 開頭的網址
//       { do: [[動作, hook, 值], …] }   先照順序操作：click、fill、check、select
//       { at }             從別的網址開始，預設是這個功能的 open
//       { test: '檔名 › 測試名稱' }     按一下看不出來的，改用另一個測試證明
//       { unit: '檔名 › 測試名稱' }     網頁上看不到的（例如寄出去的信），用 tests/ 裡的測試證明
//       { store: 名稱 }    存的東西會跟著帳號走，名稱在下面的 STORES
//   todo(為什麼)           該連但還沒連。管理頁會列在最上面
//   NO 裡面寫的            故意不連，和原因
const ok = (how, check) => ({ state: 'ok', how, check });
const todo = why => ({ state: 'todo', how: why });

/** 每個功能都要回答的欄位：新功能加進來時，這些舊功能一個一個都要想過 */
export const COLUMNS = ['search', 'chart', 'fund', 'season', 'watch', 'alerts', 'screener', 'strategy', 'indicator', 'holdings', 'paper', 'recap', 'us', 'finmind', 'account', 'english', 'about', 'admin', 'adjust', 'today', 'community'];
/** 只當欄位、不是一個功能的 */
export const COLUMN_NAME = { english: '英文版' };

/** 存在瀏覽器或帳號裡的東西。新功能存了新的東西，就要在這裡說會不會跟著帳號走 */
export const STORES = {
  'tw-stock-radar.watchlist': { feature: 'watch', synced: '自選清單' },
  'tw-stock-radar.tape': { feature: 'watch', why: '上面的行情帶要不要自己捲動，每台裝置各記各的' },
  'tw-stock-radar.saved-screens': { feature: 'screener', synced: '選股條件' },
  'tw-stock-radar.strategies': { feature: 'strategy', synced: '策略和自己寫的指標' },
  'tw-stock-radar.doc.alerts': { feature: 'alerts', synced: '警示' },
  'tw-stock-radar.doc.drawings': { feature: 'chart', synced: '畫線' },
  'tw-stock-radar.doc.layout': { feature: 'chart', synced: '線圖版面' },
  'tw-stock-radar.doc.paper': { feature: 'paper', synced: '模擬交易' },
  'tw-stock-radar.doc.holdings': { feature: 'holdings', synced: '我的持股' },
  'tw-stock-radar.workbench': { feature: 'chart', why: '現在線圖開著什麼，每台裝置螢幕不同。要帶走的存成版面' },
  'tw-stock-radar.indicators': { feature: 'chart', why: '舊版的設定，讀一次就換成新的' },
  'tw-stock-radar.last-symbol': { feature: 'chart', why: '上次看的股票' },
  'tw-stock-radar.conditions': { feature: 'screener', why: '還沒存的條件' },
  'tw-stock-radar.screener-columns': { feature: 'screener', why: '表格顯示哪些欄位' },
  'tw-stock-radar.strategy-draft': { feature: 'strategy', why: '還沒存的草稿，關掉分頁就清掉' },
  'tw-stock-radar.indicator-draft': { feature: 'indicator', why: '還沒存的草稿，關掉分頁就清掉' },
  'tw-stock-radar.simulate': { feature: 'paper', why: '上次選的策略和時段，每台裝置各記各的' },
  'tw-stock-radar.today-insti': { feature: 'today', why: '同意用自己的 token 查三大法人。token 只在這台裝置，所以同意也只記在這裡' },
  'tw-stock-radar.tour': { feature: 'tour', why: '新手導覽看過沒有、停在哪一步。登入的人不會再被問，不用跟著帳號走' },
  'tw-stock-radar.lang': { feature: 'account', why: '這台裝置看中文還是英文' },
  'tw-stock-radar-history': { feature: 'finmind', why: '用使用者的 token 向 FinMind 查來的歷史，只是暫存在他的瀏覽器' },
  'private.finmind-token': { feature: 'finmind', why: '使用者自己的 FinMind token，只能留在他的瀏覽器' },
  'private.us-key.': { feature: 'usOwn', why: '使用者自己的金鑰，只能留在他的瀏覽器' },
  'private-us-files': { feature: 'usOwn', why: '使用者自己的股價檔，只能留在他的瀏覽器' },
};
export const SYNCED = Object.values(STORES).filter(s => s.synced).map(s => s.synced);

// ---------- 故意不連的原因，好幾個功能共用 ----------
const IN_STOCK = '點股票進個股頁，那裡有按鈕';
const WHOLE = '看的是整個市場，沒有個別股票';
const SAVES_NOTHING = '這一頁沒有要存的東西';
const NO_ADMIN = '沒有要管理的東西';
const PRIVATE = '管理員看不到會員自己的東西';
const RECAP_AUTO = '盤後重點是每天自動產生的，只整理台股全市場';
const TW_ONLY = '用的是台股才有的資料';
const NAV = '上方選單就能去';
const OWN_DATA = '用的是本站自己的資料，不用多年歷史';
const VIA_WATCH = '持股頁按一下就能全部加進自選，這一頁再「只看自選」';
const HOLD = ok('有「記持股」按鈕，股票先填好', { hook: 'open-holdings', to: '#/holdings' });
const NOT_STOCK = '這一頁不是看股票的', LOGO = 'logo.spec.mjs › 公司 logo：每一個列出股票的地方都有圓圈';
const US_HOLD = 'us-everywhere.spec.mjs › 美股持股：美元記帳、照當天匯率換台幣，拆股和股利都算 @phone', US_PAPER = 'us-everywhere.spec.mjs › 美股自己下單：另外一本美元的帳，隔天成交、算手續費，跟台股分開 @phone', US_FUND = 'us-everywhere.spec.mjs › 美股財報：近四季、本益比、單季和全年，沒有的會說 @phone', US_SEASON = 'us-everywhere.spec.mjs › 美股季節性：接上 token 才算，選月份、換成不含股利都可以 @phone', US_TEST = 'us-everywhere.spec.mjs › 美股模擬交易：選美股、時段、換成台幣，籌碼策略說不能跑 @phone';

// 看一檔股票的頁面都用同一排按鈕 (stockPages.js)，加一個就全部有
const go = (id, label) => ok(`有「${label}」按鈕`, { hook: `open-${id}`, to: `#/${id}` });
const FUND = go('fund', '財報與估值'), SEASON = go('season', '季節性'), DCA = go('dca', '定期定額'), TEST = ok('有「回測」按鈕，股票先選好，再挑自己的策略和時段', { hook: 'open-simulate', to: '#/paper/test?code=' }), PAPER = go('paper', '模擬下單');
const one = (how, hook, to) => ok(how, { at: '#/community?code=2330', hook, ...(to && { to }) });          // 交流區只看一檔時的那排按鈕
const OPEN_DATA = ok('同一份政府開放資料，寫在資料頁', { at: '#/about', hook: 'about-open' });

/**
 * page 是 route.js 的頁面名稱（沒有自己一頁的就不寫），open 是打開它的網址，files 是它的畫面檔案。
 * 有自己一頁的，search（上方搜尋框）和 english（英文版）不用寫，測試會每一頁都檢查。
 */
export const FEATURES = [
  { id: 'overview', name: '總覽', page: 'overview', open: '#/', files: ['overviewView.js'],
    links: { chart: ok('點排行裡的股票', { hook: 'rank-row', to: '#/chart/' }), recap: ok('最上面有按鈕', { hook: 'open-recap', to: '#/recap' }), watch: ok('每一頁上面的行情帶先放自選，會自己慢慢跑，點了打開線圖', { hook: 'tape-item', to: '#/chart/' }), about: OPEN_DATA },
    no: [['首頁看整個市場，持股有自己一頁', 'holdings'], [OWN_DATA, 'finmind'], [IN_STOCK, 'fund season alerts strategy paper indicator'], [NAV, 'screener'], ['台股和美股的交易時間不同，分開看', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'today', name: '我的今天', page: 'today', open: '#/today', files: ['todayView.js'],
    links: { chart: ok('點股票打開線圖', { hook: 'today-row', to: '#/chart/' }), fund: ok('公告連到那家公司的財報頁', { hook: 'today-news', to: '#/fund/' }), watch: ok('列出每一檔自選，也能直接加一檔', { test: 'today.spec.mjs › 第一次來先看範例，加一檔就變成自己的自選 @phone' }), holdings: ok('列出每一檔持股，賺賠跟持股頁一樣', { test: 'today.spec.mjs › 有自選和持股：漲跌、賺賠、法人、公告、除權息都跟資料一樣 @phone' }),
      alerts: ok('列出當天觸發的警示', { test: 'today.spec.mjs › 當天觸發的警示會列出來，舊的不會' }), news: ok('列出這些公司的公告，有按鈕看全部', { hook: 'today-all-news', to: '#/news' }), divcal: ok('快到的除權息旁邊有按鈕到股利月曆', { hook: 'today-divcal', to: '#/dividends' }), calendar: ok('列出快到的除權息和股東會，有按鈕到行事曆', { hook: 'today-calendar', to: '#/calendar' }), us: ok('自選裡的美股另外一塊，附上 IEX 的來源文字', { test: 'today.spec.mjs › 自選有美股：另外列一塊，附上來源' }),
      finmind: ok('接上後，上市股票也有三大法人。先同意才會查', { test: 'today.spec.mjs › 上市的法人：沒接 token 說清楚，同意後才查，可以反悔 @phone' }), logo: ok('每一檔都有', { hook: 'logo' }), about: OPEN_DATA },
    no: [[IN_STOCK, 'season strategy'], ['指標畫在線圖上，點股票就到線圖', 'indicator'], ['看的是自己的股票，不是從全市場找', 'screener'], ['模擬的錢和真的買賣分開記，才不會混在一起', 'paper'], ['盤後重點看整個市場，這裡看自己的股票。兩頁的分頁排在一起', 'recap'], ['自選和持股本來就跟著帳號走，這一頁沒有自己要存的', 'account'], [PRIVATE, 'admin']] },
  { id: 'recap', name: '盤後重點', page: 'recap', open: '#/recap', files: ['recapView.js'],
    links: { chart: ok('點提到的股票', { hook: 'recap-unusual', to: '#/chart/' }), fund: ok('公司公告連到財報頁', { test: 'recap.spec.mjs › 公告只當成文字，點股票打開線圖' }), calendar: ok('接下來的日期連到行事曆', { hook: 'recap-dates', to: '#/calendar' }), about: OPEN_DATA },
    no: [['全市場共用的一頁，不放個人的持股', 'holdings'], [OWN_DATA, 'finmind'], [IN_STOCK, 'season alerts strategy paper indicator'], ['全市場共用的一頁，每天自動產生', 'watch'], [NAV, 'screener'], [RECAP_AUTO, 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'cards', name: '影片小卡', open: '#/recap', files: ['cardsView.js'],
    links: { recap: ok('「短影片重點」旁邊有按鈕，句子和數字跟那一天的盤後重點一樣', { hook: 'recap-cards' }), chart: ok('講到個股的那張，畫的是線圖同一份收盤價', { test: 'cards.spec.mjs › 影片小卡：每張的標題跟盤後重點一樣，個股那張有股價線 @phone' }), share: ok('跟分享圖用同一套標誌、來源文字和規定', { test: 'cards.spec.mjs › 影片小卡：每張都有來源，字沒有超出去 @phone' }), calendar: ok('「接下來」那張放的是行事曆同一份日期', { test: 'cards.spec.mjs › 影片小卡：每張的標題跟盤後重點一樣，個股那張有股價線 @phone' }), english: ok('英文版做出來的小卡是英文', { hook: 'recap-cards' }), about: ok('資料頁寫了哪些資料會放進去', { at: '#/about', hook: 'about-share' }) },
    no: [['整個市場一天一份，不是看一檔股票', 'search fund season'], ['自選和持股是私人的，不做成公開的圖', 'watch holdings'], ['警示是個人的，不放進公開的圖', 'alerts'], ['一份股票名單做成圖，容易被當成推薦', 'screener'], ['回測結果有自己的分享圖', 'strategy paper'], ['自己寫的指標畫在線圖上，線圖有自己的分享圖', 'indicator'], ['要用 FinMind 的資料，只能自己看，不能公開', 'finmind'], ['IEX 規定附上可以按的連結，圖片做不到', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'heatmap', name: '熱力圖', page: 'heatmap', open: '#/heatmap', files: ['marketView.js'],
    links: { chart: ok('點方塊打開線圖', { test: 'market.spec.mjs › 熱力圖：畫得出來、能換顏色和產業、點了打開線圖' }), about: OPEN_DATA },
    no: [[IN_STOCK, 'holdings'], [OWN_DATA, 'finmind'], [IN_STOCK, 'fund season watch alerts strategy paper indicator'], [NAV, 'screener recap'], ['美股資料沒有市值和產業', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'breadth', name: '市場寬度', page: 'breadth', open: '#/breadth', files: ['marketView.js'],
    links: { about: OPEN_DATA },
    no: [[WHOLE, 'holdings'], [OWN_DATA, 'finmind'], [WHOLE, 'chart fund season watch alerts screener strategy paper indicator'], [NAV, 'recap'], ['只算台股普通股', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'calendar', name: '行事曆', page: 'calendar', open: '#/calendar', files: ['marketView.js'],
    links: { chart: ok('點股票打開線圖', { hook: 'cal-exdiv', to: '#/chart/' }), divcal: ok('除權息預告旁邊有按鈕，看自己的持股會領多少', { hook: 'cal-divcal', to: '#/dividends' }), watch: ok('可以只看自選', { hook: 'cal-watch' }), alerts: ok('警示的條件可以選「距離除權息天數」', { at: '#/alerts', do: [['select', 'alert-kind', 'field'], ['select', 'alert-field', 'exdiv_in']], hook: 'alert-field' }), about: OPEN_DATA },
    no: [[VIA_WATCH, 'holdings'], [OWN_DATA, 'finmind'], [IN_STOCK, 'fund season strategy paper indicator'], ['選股頁也有「距離除權息天數」這個條件', 'screener'], ['盤後重點會連過來', 'recap'], ['沒有美股的除息和股東會資料', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'news', name: '公告', page: 'news', open: '#/news', files: ['marketView.js'],
    links: { fund: ok('點公司到財報頁', { hook: 'news-row', to: '#/fund/' }), watch: ok('可以只看自選', { hook: 'news-watch' }), about: OPEN_DATA,
      alerts: ok('有按鈕：自選的公司有新公告就提醒', { test: 'alerts.spec.mjs › 公告警示：自選有新公告就提醒 @phone' }) },
    no: [[VIA_WATCH, 'holdings'], [OWN_DATA, 'finmind'], ['先到財報頁，那裡有線圖和其他按鈕', 'chart season strategy paper indicator'], ['公告是文字，不能當條件', 'screener'], ['盤後重點會放重點股票的公告', 'recap'], ['只有台股公司的公告', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },

  { id: 'chart', name: '個股線圖', page: 'chart', open: '#/chart/2330', files: ['workbenchView.js', 'kchart.js', 'drawingsView.js', 'detailsView.js'],
    links: { holdings: HOLD, finmind: ok('沒接 token 時可以從線圖接上，接上就有多年歷史', { hook: 'long-open' }), indicator: ok('上方有「寫指標」，寫好直接畫在圖上', { hook: 'write-indicator' }), fund: FUND, season: SEASON, dca: DCA, strategy: TEST, paper: ok('線圖右邊可以直接模擬下單，也有「模擬下單」按鈕', { hook: 'open-paper', to: '#/paper' }), watch: ok('旁邊有自選清單和加入', { hook: 'watch-add' }), alerts: ok('線圖上方有「警示」，圖上也能按右鍵', { hook: 'open-alert' }),
      account: ok('畫線和版面跟著帳號走', { store: 'tw-stock-radar.doc.drawings' }), about: ok('資料頁寫了官方資料和 FinMind', { at: '#/about', hook: 'about-finmind' }) },
    no: [['選股是找股票，這裡是看一檔', 'screener'], [RECAP_AUTO, 'recap'], ['美股有自己的線圖', 'us'], [PRIVATE, 'admin']] },
  { id: 'adjust', name: '還原股價', open: '#/chart/2330', files: [],
    links: { chart: ok('線圖上方的開關。日、週、月線、每種線圖、指標、比較、多張圖、回放、畫線和匯出都跟著換，除權息那天有記號', { test: 'adjust.spec.mjs › 還原股價：缺口接起來，記號和數字都對 @phone' }), season: ok('跟季節性的「含股利」用同一份參考價', { test: 'season.spec.mjs › 季節性：選月份、換成不含股利，數字一致' }),
      account: ok('開關存在版面裡，跟著帳號走', { store: 'tw-stock-radar.doc.layout' }), about: ok('資料頁寫了怎麼換算、哪裡查不到', { at: '#/about', hook: 'about-adjust' }), english: ok('跟個股頁一起檢查', { hook: 'toggle-adj' }), indicator: ok('自己寫的指標也用還原的價格算', { test: 'adjust.spec.mjs › 還原股價：自己寫的指標跟著重算' }),
      screener: ok('選股頁有「用還原股價」', { test: 'adjust.spec.mjs › 選股用還原股價：換成還原的數字，會記住，帶去回測也一樣 @phone' }), strategy: ok('回測有「用還原股價」，股利算進報酬', { test: 'adjust.spec.mjs › 回測用還原股價：股利算進報酬，查不到參考價就說從哪天開始' }),
      paper: ok('「選策略回測」也有「用還原股價」', { at: '#/paper/test', hook: 'set-adj' }), alerts: ok('存條件和策略時有打開，警示也用還原的算', { unit: 'test_adjusted.py › test_saved_screens_and_alerts_remember' }),
      finmind: ok('接上後可以還原到 2003 年左右，沒接就只到本站有參考價的那天', { test: 'adjust.spec.mjs › 多年歷史：還原股價一起往前推，查不到除權息就說' }) },
    no: [['持股照你真的成交價算，股利、配股和分割另外算進去', 'holdings'], ['在線圖上切換', 'search fund'], ['打開以後，換哪一檔都是還原的', 'watch'], ['其他功能用哪一種股價，寫在各自那一列的「還原股價」', 'recap us'], [NO_ADMIN, 'admin']] },
  { id: 'share', name: '分享圖', open: '#/chart/2330', files: ['shareView.js'],
    links: { chart: ok('線圖下面有「分享圖」，畫的是你正在看的那一段，畫線和指標都在', { hook: 'share-chart' }), strategy: ok('回測結果右上角有「分享圖」', { test: 'share.spec.mjs › 回測的分享圖：策略頁和模擬交易都有，三種形狀 @phone' }), paper: ok('選策略回測的結果有同一個按鈕', { test: 'share.spec.mjs › 回測的分享圖：策略頁和模擬交易都有，三種形狀 @phone' }),
      indicator: ok('自己寫的指標也會畫進圖裡', { test: 'share.spec.mjs › 自己寫的指標、還原股價、週線都照畫面上的樣子' }), finmind: ok('FinMind 的資料只能自己看：線圖換回本站的資料，回測先問再重跑', { test: 'share.spec.mjs › 接了 FinMind：分享圖只放本站自己的資料，回測先問再重跑' }), recap: ok('盤後重點用同一套畫法做成「影片小卡」', { at: '#/recap', hook: 'recap-cards' }), about: ok('資料頁寫了哪些資料會放進去', { at: '#/about', hook: 'about-share' }), english: ok('英文版做出來的圖是英文', { hook: 'share-chart' }) },
    no: [[IN_STOCK, 'search watch'], ['要用 FinMind 的多年資料，只能自己看，不能公開', 'fund season'], ['警示價位是個人的，不會畫進圖裡', 'alerts'], ['一份股票名單做成圖，容易被當成推薦', 'screener'], ['持股是私人的', 'holdings'], ['IEX 規定附上可以按的連結，圖片做不到', 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'watch', name: '自選清單', open: '#/chart/2330', files: ['watchlistView.js', 'tapeView.js'],
    links: { holdings: ok('持股可以一次全部加進自選', { test: 'holdings.spec.mjs › 跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone' }), search: ok('搜尋到的股票，進個股頁就能加入', { hook: 'watch-add' }), chart: ok('點自選打開線圖', { hook: 'watch-row', to: '#/chart/' }), fund: ok('財報頁上面列出自選，可以直接換', { at: '#/fund/2330', hook: 'fund-others', to: '#/fund/' }), season: ok('季節性頁上面列出自選，可以直接換', { at: '#/season/2330', hook: 'season-others', to: '#/season/' }), dca: ok('定期定額頁上面列出自選，可以直接換', { at: '#/dca/2330', hook: 'dca-others', to: '#/dca/' }),
      alerts: ok('一個警示可以檢查整份自選', { at: '#/alerts', do: [['select', 'alert-kind', 'field'], ['check', 'alert-watch']], hook: 'alert-watch' }), screener: ok('選股可以只看自選', { at: '#/screener', hook: 'screen-only-watch' }),
      paper: ok('模擬交易可以只跑自選', { at: '#/paper', do: [['select', 'set-universe', 'watchlist']], hook: 'set-universe' }),
      strategy: ok('回測的股票範圍可以選自選', { at: '#/strategy', do: [['select', 'set-universe', 'watchlist']], hook: 'set-universe' }), us: ok('美股也能加入，排在台股下面。持股裡的美股也會一起加', { test: 'links.spec.mjs › 美股：加入自選、設警示、從搜尋找到 @phone' }),
      chips: ok('籌碼可以只看自選', { at: '#/chips', hook: 'chips-watch' }), account: ok('跟著帳號走', { store: 'tw-stock-radar.watchlist' }), english: ok('跟個股頁一起檢查', { hook: 'watch-row' }) },
    no: [['點自選打開線圖，多年歷史在那裡看', 'finmind'], ['在線圖上開著的指標，換哪一檔自選都會畫', 'indicator'], [RECAP_AUTO, 'recap'], ['只存代號，沒有新的資料', 'about'], ['管理頁只看得到有幾檔，看不到是哪些', 'admin']] },
  { id: 'search', name: '搜尋', open: '#/', files: ['searchView.js'],
    links: { plain: ok('找不到股票、但看得懂是條件時，可以拿去選股', { do: [['fill', 'search-input', '市值大於 100 億']], hook: 'search-say', to: '#/screener' }), chart: ok('找到台股就打開線圖', { do: [['fill', 'search-input', '2330']], hook: 'search-hit', to: '#/chart/2330' }), us: ok('找到美股就打開美股頁', { do: [['fill', 'search-input', 'NVDA']], hook: 'search-hit', to: '#/us/NVDA' }),
      alerts: ok('警示的股票欄位用同一份搜尋', { at: '#/alerts', hook: 'alert-form' }), english: ok('中英文名稱都找得到', { hook: 'search-input' }) },
    no: [['找到股票先到個股頁，那裡有按鈕', 'holdings'], ['搜尋只找股票', 'finmind'], ['找到股票先到個股頁，那裡有按鈕', 'fund season watch strategy paper indicator'], ['選股條件交給白話選股', 'screener'], ['搜尋只找股票', 'recap'], [SAVES_NOTHING, 'account'], ['沒有新的資料', 'about'], [NO_ADMIN, 'admin']] },
  { id: 'logo', name: '公司 logo', open: '#/chart/2330', files: ['logo.js'],
    links: { search: ok('搜尋結果前面有', { test: LOGO }), chart: ok('報價列有，左邊的排行也有', { test: LOGO }), watch: ok('自選清單每一檔都有，美股也有', { test: LOGO }), fund: ok('標題旁邊有', { test: LOGO }), season: ok('標題旁邊有', { test: LOGO }),
      holdings: ok('庫存每一檔都有', { test: LOGO }), screener: ok('選股結果每一檔都有', { test: LOGO }), strategy: ok('策略選出來的股票都有', { test: LOGO }), paper: ok('自己下單的庫存有', { test: LOGO }), alerts: ok('觸發紀錄有', { test: LOGO }), recap: ok('提到的股票都有', { test: LOGO }),
      us: ok('清單和標題都有，沒抓到的放文字', { test: LOGO }), overview: ok('排行每一檔都有', { test: LOGO }), chips: ok('表格每一檔都有', { test: LOGO }), calendar: ok('每一檔都有', { test: LOGO }), news: ok('每一則都有', { test: LOGO }), about: ok('資料頁寫了從哪裡來、商標屬於誰、要拿掉找誰', { at: '#/about', hook: 'about-logo' }), english: ok('跟個股頁一起檢查', { test: LOGO }) },
    no: [['指標不是公司', 'indicator'], ['歷史資料沒有圖', 'finmind'], [SAVES_NOTHING, 'account'], ['要拿掉哪一家，改 fetcher/logos/review.json', 'admin']] },
  { id: 'fund', name: '財報與估值', page: 'fund', open: '#/fund/2330', files: ['fundView.js', 'fundUsView.js', 'miniChart.js'],
    links: { holdings: HOLD, finmind: ok('沒接 token 時有按鈕接上', { hook: 'fund-open-long' }), chart: go('chart', '線圖'), season: SEASON, dca: DCA, strategy: TEST, paper: PAPER, watch: ok('有「加入自選」', { hook: 'stock-star' }), alerts: ok('有「＋ 警示」', { hook: 'stock-alert' }), news: ok('列出這家公司最近的公告', { hook: 'fund-news' }), about: ok('資料頁寫了官方資料和 FinMind', { at: '#/about', hook: 'about-finmind' }),
      screener: ok('選股可以用 EPS、毛利率、營收成長', { at: '#/screener', hook: 'quick-eps_ytd' }), us: ok('美股也有財報，用美國證管會的公開申報，不用接 token', { test: US_FUND }) },
    no: [['指標畫在 K 線圖上，按「線圖」過去', 'indicator'], [RECAP_AUTO, 'recap'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'season', name: '季節性', page: 'season', open: '#/season/2330', files: ['seasonView.js'],
    links: { holdings: HOLD, finmind: ok('沒接 token 時有按鈕接上', { hook: 'season-open-long' }), chart: go('chart', '線圖'), fund: FUND, dca: DCA, strategy: TEST, paper: PAPER, watch: ok('有「加入自選」', { hook: 'stock-star' }), alerts: ok('有「＋ 警示」', { hook: 'stock-alert' }), about: ok('資料頁寫了 FinMind', { at: '#/about', hook: 'about-finmind' }),
      us: ok('美股也能看，要接 FinMind token', { test: US_SEASON }) },
    no: [['指標畫在 K 線圖上，按「線圖」過去', 'indicator'], ['要多年股價，選股頁只有最近的資料', 'screener'], [RECAP_AUTO, 'recap'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'dca', name: '定期定額試算', page: 'dca', open: '#/dca/2330', files: ['dcaView.js'],
    links: { holdings: HOLD, finmind: ok('沒接 token 時有按鈕接上，接上就用過去的股價和股利算', { hook: 'dca-open-long' }), chart: go('chart', '線圖'), fund: FUND, season: SEASON, strategy: TEST, paper: PAPER, watch: ok('有「加入自選」，上面也列出自選，可以直接換', { hook: 'stock-star' }), alerts: ok('有「＋ 警示」', { hook: 'stock-alert' }), about: ok('資料頁寫了 FinMind，和股利怎麼換算', { at: '#/about', hook: 'about-adjust' }), logo: ok('標題旁邊有', { test: LOGO }),
      us: ok('美股也能算：照每一天的匯率換成台幣，股利扣掉美國的稅再買進，要接 FinMind token', { test: 'dca.spec.mjs › 美股定期定額：照每天的匯率換成台幣，股利扣稅再買進 @phone' }) },
    no: [['指標畫在 K 線圖上，按「線圖」過去', 'indicator'], ['一次算一檔，不拿來挑股票', 'screener'], [RECAP_AUTO, 'recap'], ['填的數字只留到關掉網頁，沒有存起來', 'account'], [NO_ADMIN, 'admin']] },

  { id: 'screener', name: '選股', page: 'screener', open: '#/screener', files: ['screenerView.js'],
    links: { plain: ok('最上面可以用一句話設條件', { hook: 'plain-text' }), chart: ok('點一列打開線圖', { do: [['fill', 'quick-eps_ytd', '-99'], ['click', 'quick-run']], hook: 'screen-row', to: '#/chart/' }), watch: ok('可以只看自選', { hook: 'screen-only-watch' }), alerts: ok('有新股票符合就提醒', { hook: 'screen-alert' }), strategy: ok('條件可以直接拿去回測', { do: [['fill', 'quick-eps_ytd', '-99'], ['click', 'quick-run']], hook: 'screen-test', to: '#/strategy' }),
      account: ok('存好的條件跟著帳號走', { store: 'tw-stock-radar.saved-screens' }), about: OPEN_DATA },
    no: [[VIA_WATCH, 'holdings'], ['選股要看全市場，FinMind 一次只能查一檔', 'finmind'], ['自己的指標在策略頁選股，寫一行 alertcondition 就可以', 'indicator'], [IN_STOCK, 'fund season paper'], [RECAP_AUTO, 'recap'], ['美股頁有自己的篩選', 'us'], [PRIVATE, 'admin']] },
  { id: 'plain', name: '白話選股', open: '#/screener', files: ['plainView.js'],
    links: { screener: ok('一句話換成選股頁的條件，下面可以再改', { test: 'plain.spec.mjs › 一句話設好條件：檔數對，看不懂的會說 @phone' }), search: ok('上方搜尋框找不到股票、但看得懂是條件時，可以直接拿去選股', { at: '#/', do: [['fill', 'search-input', '市值大於 100 億']], hook: 'search-say', to: '#/screener' }), chart: ok('點選出來的股票打開線圖', { do: [['click', 'plain-example']], hook: 'screen-row', to: '#/chart/' }), watch: ok('句子裡寫「自選」就只看自選', { test: 'plain.spec.mjs › 市場、自選、產業和排序也能用說的' }),
      alerts: ok('設好的條件可以直接按「有新股票就提醒我」，名字先填好那句話', { test: 'plain.spec.mjs › 設好的條件照樣能存、能提醒、能回測' }), strategy: ok('設好的條件可以直接拿去回測', { do: [['fill', 'plain-text', 'KD 黃金交叉'], ['click', 'plain-run']], hook: 'screen-test', to: '#/strategy' }), account: ok('存好的條件跟著帳號走', { store: 'tw-stock-radar.saved-screens' }), english: ok('中英文的句子都讀得懂', { test: 'plain.spec.mjs › 中文版和英文版都讀得懂兩種語言' }),
      chips: ok('可以用外資、投信、融資、大戶當條件，只有上櫃有的會說', { test: 'plain.spec.mjs › 只有上櫃有的資料會先說' }), calendar: ok('可以寫「7 天內除息」', { test: 'plain.spec.mjs › 市場、自選、產業和排序也能用說的' }) },
    no: [['先在持股頁全部加進自選，句子裡寫「自選」就可以', 'holdings'], ['選股要看全市場，FinMind 一次只能查一檔', 'finmind'], ['只讀得懂本站的選股條件。自己的指標在策略頁選股', 'indicator'], [IN_STOCK, 'fund season paper'], [RECAP_AUTO, 'recap'], ['只有台股。美股頁有自己的篩選', 'us'], ['在瀏覽器裡照字面換成條件，沒有新的資料', 'about'], [NO_ADMIN, 'admin']] },
  { id: 'chips', name: '籌碼', page: 'chips', open: '#/chips', files: ['chipsView.js'],
    links: { chart: ok('點股票打開線圖，個股頁也有籌碼健檢', { do: [['click', 'chips-tab-holders']], hook: 'chips-row', to: '#/chart/' }), watch: ok('可以只看自選', { hook: 'chips-watch' }), screener: ok('選股可以用籌碼當條件', { at: '#/screener', hook: 'screen-cols-chip' }),
      recap: ok('籌碼異常會放進盤後重點', { at: '#/recap', hook: 'recap-chips' }), about: OPEN_DATA },
    no: [[VIA_WATCH, 'holdings'], [OWN_DATA, 'finmind'], [IN_STOCK, 'fund season strategy paper indicator'], ['籌碼條件可以在警示頁設', 'alerts'], [TW_ONLY, 'us'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'alerts', name: '警示', page: 'alerts', open: '#/alerts', files: ['alertsView.js'],
    links: { holdings: ok('持股每一檔都有「警示」按鈕', { test: 'holdings.spec.mjs › 跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone' }), indicator: ok('自己的指標出現訊號就提醒', { test: 'indicator.spec.mjs › 有 alertcondition 的指標：能選股、能設警示' }), chart: ok('點觸發紀錄打開線圖', { test: 'links.spec.mjs › 警示和模擬交易：點股票回到線圖' }), watch: ok('可以檢查整份自選', { do: [['select', 'alert-kind', 'field']], hook: 'alert-watch' }), screener: ok('存好的選股條件可以設警示', { test: 'alerts.spec.mjs › 新增價位、條件、選股警示 @phone' }),
      strategy: ok('存好的策略可以設警示', { do: [['select', 'alert-kind', 'strategy']], hook: 'alert-strategy' }), us: ok('美股可以設價位警示', { test: 'links.spec.mjs › 美股：加入自選、設警示、從搜尋找到 @phone' }), news: ok('種類可以選「公司有新的公告」', { do: [['select', 'alert-kind', 'news']], hook: 'alert-watch' }), mail: ok('右下角可以打開每晚寄信', { test: 'alerts.spec.mjs › 登入後打開每晚寄信' }),
      account: ok('跟著帳號走', { store: 'tw-stock-radar.doc.alerts' }) },
    no: [['警示用本站每天更新的資料', 'finmind'], ['點股票進個股頁，那裡有按鈕', 'fund season paper'], [RECAP_AUTO, 'recap'], ['用的是其他頁的資料', 'about'], [PRIVATE, 'admin']] },
  { id: 'mail', name: '警示寄信', page: 'mail', open: '#/mail-on', files: ['alertMailView.js'],
    links: { indicator: ok('指標的提醒訊號也會寄，在隔離的地方檢查', { unit: 'test_mail_box.py › test_same_answer_as_the_site' }), alerts: ok('按完回到警示頁', { hook: 'mail-page', to: '#/alerts' }), account: ok('登入才能打開，照帳號寄', { test: 'alerts.spec.mjs › 登入後打開每晚寄信' }),
      strategy: ok('策略出現新的買進訊號也會寄，在隔離的地方檢查', { unit: 'test_alert_mail.py › test_strategies' }), us: ok('美股的價位警示也會寄，附上 IEX 的來源文字', { unit: 'test_alert_mail.py › test_us' }), news: ok('自選的公司有新公告也會寄', { unit: 'test_alert_mail.py › test_news' }) },
    no: [['寄的是警示裡設好的，持股不另外寄', 'holdings'], ['寄信的伺服器拿不到使用者的 token', 'finmind'], ['信裡的股票連到線圖，其他從那裡去', 'chart fund season paper'], ['寄的是警示裡設好的，不另外選', 'watch screener'], ['盤後重點不寄信', 'recap'], ['沒有新的資料', 'about'], [NO_ADMIN, 'admin']] },

  { id: 'strategy', name: '策略和回測', page: 'strategy', open: '#/strategy', files: ['strategy/page.js', 'strategy/editorView.js', 'strategy/editor.js', 'strategy/runPanel.js', 'strategy/lineChart.js'],
    links: { finmind: ok('選單一股票時可以接上，回測多年', { do: [['select', 'set-universe', 'single']], hook: 'set-long' }), indicator: ok('指標跟策略存在一起，可以加到 K 線圖，也有按鈕去寫', { hook: 'st-write-indicator', to: '#/chart' }), chart: ok('點結果裡的股票打開線圖', { test: 'strategy.spec.mjs › 用策略選今天符合的股票' }), watch: ok('可以只跑自選', { do: [['select', 'set-universe', 'watchlist']], hook: 'set-universe' }), alerts: ok('存好的策略可以設警示', { test: 'links.spec.mjs › 策略：存好就能設警示，有新的買進訊號會提醒' }), screener: ok('選股條件可以帶過來', { test: 'links.spec.mjs › 選股條件帶去回測，選出來的股票一樣 @phone' }),
      fund: ok('可以用季報和營收當條件', { test: 'strategy.spec.mjs › 季報條件：選股跟選股頁一樣，單一股票可以回測多年' }), us: ok('單一股票可以選美股，存好的策略也能拿去測自己匯入的美股資料', { test: US_TEST }), shared: ok('可以公開給別人看', { hook: 'st-public-tab', to: '#/strategy/public' }),
      account: ok('跟著帳號走', { store: 'tw-stock-radar.strategies' }), paper: ok('存好的策略可以帶去模擬交易選時段', { test: 'simulate.spec.mjs › 策略頁和模擬交易來回：帶同一個策略' }) },
    no: [['真的買賣和策略回測分開算。持股加進自選後，可以只跑自選', 'holdings'], ['看月份規律請到季節性頁', 'season'], [RECAP_AUTO, 'recap'], ['用的是其他頁的資料', 'about'], [PRIVATE, 'admin']] },
  { id: 'indicator', name: '自己寫指標', open: '#/chart/2330?ind=new', files: ['indicatorView.js'],
    links: { finmind: ok('接了 token，指標就用多年歷史算；沒接就用本站的資料', { test: 'finmind.spec.mjs › 接了 token，自己寫的指標也用多年歷史算' }), chart: ok('寫好直接畫在 K 線圖上，日、週、月線、多張圖、回放、存版面都能用', { hook: 'ind-name' }), alerts: ok('寫了 alertcondition 就能設警示', { test: 'indicator.spec.mjs › 有 alertcondition 的指標：能選股、能設警示' }), strategy: ok('跟策略存在一起，可以看舊版本、拿來選股', { test: 'indicator.spec.mjs › 有 alertcondition 的指標：能選股、能設警示' }),
      sharedInd: ok('可以公開，別人按一下就加到線圖', { test: 'indicator.spec.mjs › 公開的指標：別人按一下就加到 K 線圖' }), us: ok('自己匯入的美股歷史也能畫', { test: 'indicator.spec.mjs › 美股自己的資料也能畫自己寫的指標' }), account: ok('跟著帳號走', { store: 'tw-stock-radar.strategies' }), english: ok('跟個股頁一起檢查', { hook: 'ind-save' }), about: ok('資料頁寫了 Pine 怎麼跑、有什麼不能用', { at: '#/about', hook: 'about-pine' }) },
    no: [['指標畫在線圖上，點持股就到線圖', 'holdings'], ['搜尋只找股票，自己的指標在「指標」選單裡找', 'search'], ['指標只畫在 K 線圖上，不畫在財報和月份圖', 'fund season'], ['在線圖上換股票就會跟著畫', 'watch'], ['選股在策略頁做，選股頁用固定的條件', 'screener'], ['指標沒有買賣，不能模擬', 'paper'], [RECAP_AUTO, 'recap'], [PRIVATE, 'admin']] },
  { id: 'shared', name: '公開策略', open: '#/strategy/public', files: ['strategy/sharedView.js'],
    links: { finmind: ok('跟自己的策略同一個面板', { at: '#/strategy', do: [['select', 'set-universe', 'single']], hook: 'set-long' }), strategy: ok('可以複製成自己的', { test: 'strategy.spec.mjs › 登入後存進帳號，公開、別人複製、檢舉、管理員下架' }), account: ok('作者名稱來自帳號', { test: 'strategy.spec.mjs › 登入後存進帳號，公開、別人複製、檢舉、管理員下架' }), admin: ok('檢舉由管理員處理', { as: 'admin', at: '#/admin', hook: 'admin-reports', to: '#/strategy/review' }),
      chart: ok('點結果裡的股票打開線圖，跟自己的策略同一個面板', { test: 'strategy.spec.mjs › 用策略選今天符合的股票' }), watch: ok('可以只跑自選，跟自己的策略同一個面板', { at: '#/strategy', hook: 'set-universe' }), english: ok('跟策略頁一起檢查', { hook: 'shared-find' }), ranks: ok('上面可以換成最多人用、回測表現', { hook: 'sort-used', to: '#/strategy/public?sort=used' }) },
    no: [['公開的指標另外放在「公開指標」', 'indicator'], ['持股是私人的，不會跟策略一起公開', 'holdings'], ['搜尋股票的框不找策略，這一頁有自己的搜尋', 'search'], ['先複製成自己的策略，再做這些', 'fund season alerts screener paper us'], [RECAP_AUTO, 'recap'], ['沒有新的資料', 'about']] },
  { id: 'sharedInd', name: '公開指標', open: '#/indicators', files: ['strategy/sharedView.js'],
    links: { indicator: ok('別人公開的指標，按一下就變成自己的；也能回到自己寫的', { hook: 'ind-mine-tab', to: '#/chart' }), chart: ok('按「加到 K 線圖」就打開線圖', { test: 'indicator.spec.mjs › 公開的指標：別人按一下就加到 K 線圖' }), strategy: ok('跟公開策略分開列，內容頁用同一個', { test: 'indicator.spec.mjs › 公開指標和公開策略分開列，舊網址照樣能開 @phone' }),
      account: ok('作者名稱來自帳號', { test: 'indicator.spec.mjs › 公開的指標：別人按一下就加到 K 線圖' }), admin: ok('檢舉由管理員處理', { as: 'admin', at: '#/admin', hook: 'admin-reports', to: '#/strategy/review' }), english: ok('跟策略頁一起檢查', { hook: 'shared-find' }) },
    no: [['搜尋股票的框不找指標，這一頁有自己的搜尋', 'search'], ['先加到自己的線圖，再做這些', 'fund season watch alerts screener paper us finmind'], ['持股是私人的，不會公開', 'holdings'], [RECAP_AUTO, 'recap'], ['沒有新的資料', 'about']] },
  { id: 'ranks', name: '公開策略排行', open: '#/strategy/public', files: [],
    links: { shared: ok('公開策略上面有最新、最多人用、回測表現三種排法，搜尋和換頁照樣能用', { hook: 'sort-test', to: '#/strategy/public?sort=test' }), sharedInd: ok('公開指標有最新和最多人用', { at: '#/indicators', hook: 'sort-used', to: '#/indicators?sort=used' }), strategy: ok('複製別人的策略會算一個人', { test: 'ranks.spec.mjs › 最多人用：登入後複製、加到線圖各算一個人，沒登入和作者不算' }),
      indicator: ok('把別人的指標加到 K 線圖會算一個人', { test: 'ranks.spec.mjs › 最多人用：登入後複製、加到線圖各算一個人，沒登入和作者不算' }), chart: ok('把別人的指標加到 K 線圖會算一個人', { test: 'ranks.spec.mjs › 最多人用：登入後複製、加到線圖各算一個人，沒登入和作者不算' }),
      account: ok('登入的會員才算人數，一人一次', { unit: 'test_strategies_sql.py › test_ranking_counts_people_once' }), admin: ok('隱藏的會員和下架的策略不在任何一種排行裡，隱藏灌人數的帳號，人數也會扣掉', { test: 'ranks.spec.mjs › 隱藏的會員和下架的策略，三種排法都看不到' }), english: ok('跟公開策略頁一起檢查', { hook: 'sort-test' }), about: ok('資料頁寫了怎麼排、記了什麼', { at: '#/about', hook: 'about-ranks', to: '#/strategy/public?sort=test' }) },
    no: [['排的是策略，不是股票', 'search watch fund season screener'], ['持股是私人的，不拿來排', 'holdings'], ['名次會一直變，拿來提醒容易被當成推薦', 'alerts'], ['先複製成自己的策略，就能在模擬交易選時段', 'paper'], ['策略排行不放進每天的重點，容易被當成推薦', 'recap'], ['大家要用同一批股票比，只用台股', 'us'], ['大家要用同一份資料比，不用自己的多年歷史', 'finmind']] },
  { id: 'paper', name: '模擬交易', page: 'paper', open: '#/paper', files: ['paperPage.js', 'paperView.js', 'tradeView.js', 'strategy/simulateView.js'],
    links: { finmind: ok('選單一股票時可以接上，選以前的時段', { do: [['select', 'set-universe', 'single']], hook: 'set-long' }), chart: ok('線圖右邊也能下單，同一本帳。點庫存打開線圖', { test: 'paper.spec.mjs › 個股頁下單：跟模擬交易頁同一本帳，也能取消 @phone' }), account: ok('跟著帳號走', { store: 'tw-stock-radar.doc.paper' }), about: OPEN_DATA,
      strategy: ok('選自己的策略和時段來跑，也能回去改', { test: 'simulate.spec.mjs › 策略頁和模擬交易來回：帶同一個策略' }), watch: ok('可以只跑自選', { do: [['select', 'set-universe', 'watchlist']], hook: 'set-universe' }), us: ok('「選策略回測」和「自己下單」都可以選美股，用美元算', { test: US_PAPER }) },
    no: [['模擬的錢和真的買賣分開記，才不會混在一起', 'holdings'], ['指標沒有買賣，不能模擬。策略才可以', 'indicator'], ['點股票進個股頁，那裡有按鈕', 'fund season alerts'], ['選股條件先帶到策略頁變成策略，存好就能在這裡選', 'screener'], [RECAP_AUTO, 'recap'], [PRIVATE, 'admin']] },

  { id: 'holdings', name: '我的持股', page: 'holdings', open: '#/holdings', files: ['holdingsView.js'],
    links: { chart: ok('點持股打開線圖', { test: 'holdings.spec.mjs › 跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone' }), watch: ok('可以全部加進自選，選股、籌碼、行事曆、公告和回測就能只看持股', { test: 'holdings.spec.mjs › 跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone' }), alerts: ok('每一檔都有「警示」按鈕', { test: 'holdings.spec.mjs › 跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone' }),
      divcal: ok('接下來除權息旁邊有按鈕到股利月曆', { test: 'divcal.spec.mjs › 股利排進每個月：已除息、已公告分開，數字跟持股頁一樣 @phone' }), calendar: ok('接下來除權息旁邊有按鈕到行事曆', { test: 'holdings.spec.mjs › 跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone' }), finmind: ok('接上自己的 token 才查以前的股利、分割和 0050，美股也是', { test: 'holdings.spec.mjs › 沒接 token 不連出去；接上後算進股利、分割，跟 0050 比；可以反悔 @phone' }), account: ok('跟著帳號走', { store: 'tw-stock-radar.doc.holdings' }), about: ok('資料頁寫了持股存在哪裡、誰看得到', { at: '#/about', hook: 'about-holdings', to: '#/holdings' }),
      us: ok('可以記美股。用美元算，再照每天的匯率換成台幣，跟台股加在一起', { test: US_HOLD }) },
    no: [[IN_STOCK, 'fund season'], ['先全部加進自選，選股和回測就能只看自選', 'screener strategy'], ['指標畫在線圖上，點持股就到線圖', 'indicator'], ['模擬的錢和真的買賣分開記，才不會混在一起', 'paper'], ['全市場共用的一頁，不放個人的持股', 'recap'], ['管理員看不到會員的持股', 'admin']] },
  { id: 'divcal', name: '股利月曆', page: 'dividends', open: '#/dividends', files: ['divCalView.js'],
    links: { holdings: ok('照持股的股數算，金額跟持股頁一樣，有按鈕互相過去', { hook: 'dv-holdings', to: '#/holdings' }), calendar: ok('用同一份除權息預告，有按鈕到行事曆', { hook: 'dv-calendar', to: '#/calendar' }), chart: ok('點股票打開線圖', { test: 'divcal.spec.mjs › 股利排進每個月：已除息、已公告分開，數字跟持股頁一樣 @phone' }), alerts: ok('公告了的可以按「除息前 7 天提醒我」', { test: 'divcal.spec.mjs › 除息前提醒：按一下就在警示頁，不會重複設' }),
      finmind: ok('接上後，有更多發放日和以前的股利，也能照前一年推估', { test: 'divcal.spec.mjs › 接上 token：有發放日和前一年推估，推估的不混進已公告 @phone' }), us: ok('美股已經除息的也會列，換成台幣、扣掉美國的稅；還沒除息的查不到，會說明', { test: 'divcal.spec.mjs › 持股有美股：說明只有已經除息的' }), logo: ok('每一檔都有', { test: 'divcal.spec.mjs › 股利排進每個月：已除息、已公告分開，數字跟持股頁一樣 @phone' }), account: ok('用的是持股，本來就跟著帳號走', { store: 'tw-stock-radar.doc.holdings' }), about: ok('資料頁寫了除息日和發放日從哪裡來', { at: '#/about', hook: 'about-divcal', to: '#/dividends' }) },
    no: [[IN_STOCK, 'fund season'], ['只算真的有的股票，自選不知道有幾股', 'watch'], ['看的是自己的股票，不是從全市場找', 'screener'], ['股利不是買賣規則', 'strategy indicator'], ['模擬的錢和真的買賣分開記，才不會混在一起', 'paper'], ['全市場共用的一頁，不放個人的持股', 'recap'], ['管理員看不到會員的持股', 'admin']] },

  { id: 'us', name: '美股', page: 'us', open: '#/us/NVDA', files: ['usView.js'],
    links: { holdings: HOLD, season: SEASON, dca: DCA, finmind: ok('用同一個 token 看多年日 K', { hook: 'us-fm-open' }), indicator: ok('自己匯入的歷史可以畫自己寫的指標', { test: 'indicator.spec.mjs › 美股自己的資料也能畫自己寫的指標' }), search: ok('上方搜尋找得到', { at: '#/', do: [['fill', 'search-input', 'NVDA']], hook: 'search-hit', to: '#/us/NVDA' }), watch: ok('有「加入自選」，也能只看自選', { hook: 'stock-star' }), alerts: ok('有「＋ 警示」', { hook: 'stock-alert' }), strategy: TEST, usOwn: ok('下面可以接 FinMind token，也能匯入自己的股價檔', { hook: 'us-own' }),
      account: ok('加入的自選和警示跟著帳號走', { store: 'tw-stock-radar.watchlist' }), about: ok('資料頁寫了 IEX，還有匯率、股利和拆股怎麼來', { at: '#/about', hook: 'about-us', to: '#/us' }),
      fund: FUND, paper: ok('有「模擬下單」按鈕，自己下單用另外一本美元的帳', { test: US_PAPER }) },
    no: [['美股有自己的線圖', 'chart'], ['這一頁有自己的篩選', 'screener'], [RECAP_AUTO, 'recap'], [NO_ADMIN, 'admin']] },
  { id: 'usOwn', name: '自己的美股資料', open: '#/us/NVDA', files: ['usOwnView.js'],
    links: { finmind: ok('用同一個 token 看多年日 K', { hook: 'us-fm-open' }), indicator: ok('匯入後可以畫自己寫的指標', { test: 'indicator.spec.mjs › 美股自己的資料也能畫自己寫的指標' }), strategy: ok('匯入後可以選自己的策略回測', { test: 'links.spec.mjs › 美股：匯入自己的股價，用自己存的策略回測' }), us: ok('匯入後畫在美股線圖上', { hook: 'us-own' }), english: ok('跟美股頁一起檢查', { hook: 'us-own' }) },
    no: [['持股要股利和拆股才算得對，用 FinMind 的', 'holdings'], ['先在美股頁選好一檔', 'search chart watch'], ['這份資料只屬於使用者，只留在他的瀏覽器', 'account alerts screener recap admin about'], ['匯入的檔案在美股頁下面就能回測，不用過去', 'paper'], ['檔案裡只有股價，季節性用 FinMind 的才有還原股利', 'fund season']] },

  { id: 'finmind', name: '多年歷史（自己的 FinMind token）', open: '#/about', files: ['longDialog.js'],
    links: { holdings: ok('接上後，持股會算進以前的股利和分割，也能跟 0050 比', { test: 'holdings.spec.mjs › 沒接 token 不連出去；接上後算進股利、分割，跟 0050 比；可以反悔 @phone' }), indicator: ok('接上後，自己寫的指標用多年歷史算', { test: 'finmind.spec.mjs › 接了 token，自己寫的指標也用多年歷史算' }), chart: ok('接上後，線圖換成多年歷史', { test: 'finmind.spec.mjs › 接上 token：線圖有多年歷史，token 只送給 FinMind @phone' }), fund: ok('接上後，有多年季報、股利和本益比區間', { at: '#/fund/2330', hook: 'fund-open-long' }), season: ok('接上後才算得出季節性', { at: '#/season/2330', hook: 'season-open-long' }), dca: ok('接上後，定期定額用過去的股價和股利算', { at: '#/dca/2330', hook: 'dca-open-long' }),
      strategy: ok('接上後，單一股票可以回測多年', { test: 'finmind.spec.mjs › 回測：沒接時可以從時段下面接上，接上就能選以前的時段' }), paper: ok('跟策略頁同一個面板', { at: '#/paper', do: [['select', 'set-universe', 'single']], hook: 'set-long' }), us: ok('同一個 token 看美股多年日 K，美股的季節性、模擬交易和持股也用它', { test: 'finmind.spec.mjs › 美股：接上 token 就有多年日 K，可以換回 IEX，也能回測 @phone' }),
      about: ok('資料頁教怎麼註冊、拿到 token 和貼回來，也能管理', { hook: 'about-guide' }), english: ok('教學和對話框也有英文', { test: 'finmind.spec.mjs › 對話框：英文版沒有中文，手機不會超出去 @phone' }) },
    no: [['先打開一檔股票，再查那一檔', 'search watch'], ['警示用本站每天更新的資料', 'alerts'], ['選股要看全市場，FinMind 一次只能查一檔', 'screener'], [RECAP_AUTO, 'recap'], ['token 只留在使用者的瀏覽器，不跟帳號走', 'account'], ['管理員看不到誰接了 token', 'admin']] },

  { id: 'community', name: '交流區', page: 'community', open: '#/community', files: ['communityView.js'],
    links: { chart: one('有「線圖」按鈕，點貼文裡的股票也會打開線圖', 'open-chart', '#/chart/'), fund: one('只看一檔時有「財報與估值」按鈕', 'open-fund', '#/fund/'), season: one('只看一檔時有「季節性」按鈕', 'open-season', '#/season/'), dca: one('只看一檔時有「定期定額」按鈕', 'open-dca', '#/dca/'), strategy: one('只看一檔時有「回測」按鈕', 'open-simulate', '#/paper/test?code='),
      watch: one('只看一檔時有「加入自選」', 'stock-star'), alerts: one('只看一檔時有「＋ 警示」', 'stock-alert'), holdings: ok('可以從持股選一筆來曬，也有「記持股」按鈕', { test: 'community.spec.mjs › 曬我的持股：預設只公開報酬率，勾了才有價格和股數 @phone' }), paper: ok('可以從模擬交易選一筆來曬，會寫明是模擬的', { test: 'community.spec.mjs › 曬模擬交易：寫明不是真的買賣' }),
      account: ok('登入才能貼，名字來自帳號', { test: 'community.spec.mjs › 沒登入只能看，按曬單會請你登入 @phone' }), admin: ok('檢舉由管理員處理，可以下架和禁止發言', { as: 'admin', at: '#/admin', hook: 'admin-community', to: '#/community/review' }), about: ok('資料頁寫了單是不是真的、會公開什麼', { at: '#/about', hook: 'about-community', to: '#/community' }) },
    no: [['貼文是文字，不能當選股條件', 'screener'], [RECAP_AUTO, 'recap'], ['先只收台股。美股價格有引用規定，要另外處理', 'us'], ['FinMind 的資料只能給使用者自己看，所以曬單的報酬率不用它算', 'finmind'], ['曬的是買賣，指標有公開指標那一頁', 'indicator']] },

  { id: 'account', name: '我的帳號', page: 'account', open: '#/account', files: ['accountView.js'],
    links: { holdings: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }), indicator: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }), admin: ok('管理員有按鈕到管理頁', { as: 'admin', hook: 'open-admin', to: '#/admin' }), watch: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }), alerts: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }), screener: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }), strategy: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }), paper: ok('列出會跟著帳號走的東西', { hook: 'account-synced' }) },
    no: [['token 只留在使用者的瀏覽器，不跟帳號走', 'finmind'], [NOT_STOCK, 'chart fund season recap us'], ['沒有新的資料', 'about']] },
  { id: 'admin', name: '管理頁', page: 'admin', open: '#/admin', files: ['accountView.js', 'featureMapView.js', 'siteMapView.js'],
    links: { account: ok('列出會員，可以停用和隱藏', { as: 'admin', hook: 'user-row' }), shared: ok('處理檢舉。停用或隱藏會員，他公開的也一起不見', { as: 'admin', hook: 'admin-reports', to: '#/strategy/review' }) },
    no: [['管理頁看不到會員的持股', 'holdings'], ['管理員看不到誰接了 token', 'finmind'], [NOT_STOCK, 'chart fund season recap us'], ['管理員看不到會員自己的東西，只看得到數量', 'watch alerts screener strategy paper indicator'], ['沒有新的資料', 'about']] },
  { id: 'about', name: '資料說明', page: 'about', open: '#/about', files: ['aboutView.js'],
    links: { holdings: ok('寫了持股存在哪裡、誰看得到', { hook: 'about-holdings', to: '#/holdings' }), finmind: ok('有從註冊到接上的教學，也能從這裡管理 token', { hook: 'about-connect' }), indicator: ok('寫了 Pine 指標怎麼跑、有什麼不能用', { hook: 'about-pine' }), us: ok('寫了 IEX 和持股裡的美股怎麼算，連到美股頁', { hook: 'about-us', to: '#/us' }), chart: ok('寫了技術指標怎麼算', { hook: 'about-ta' }), fund: ok('寫了季報怎麼看', { hook: 'about-fin' }) },
    no: [['只說明資料從哪裡來', 'season watch alerts screener strategy paper recap'], [SAVES_NOTHING, 'account'], [NO_ADMIN, 'admin']] },
  { id: 'tour', name: '新手導覽', open: '#/tour', files: ['tourView.js'],
    links: { overview: ok('第一次來的人，首頁最上面會問要不要看。不用了、走完了就不再問', { at: '#/', hook: 'tour-invite' }), chart: ok('第一段在真的線圖上教 K 棒、均線、成交量和週期', { test: 'tour.spec.mjs › 從首頁走完九步：每一步都框得到真的東西 @phone' }), search: ok('教他用最上面的搜尋框換一檔', { hook: 'search-input' }),
      screener: ok('第二段在選股頁，教怎麼看結果。選股頁也有「教我怎麼用」', { test: 'tour.spec.mjs › 選股和模擬交易可以直接看那一段，按上一頁不會又回到導覽 @phone' }), plain: ok('第二段用「用一句話選股」的第一個範例', { test: 'tour.spec.mjs › 從首頁走完九步：每一步都框得到真的東西 @phone' }), paper: ok('第三段在模擬交易跑一次回測。那一頁也有「教我怎麼用」', { test: 'tour.spec.mjs › 選股和模擬交易可以直接看那一段，按上一頁不會又回到導覽 @phone' }), strategy: ok('回測用的是策略範例，走完有連結去寫自己的規則', { test: 'tour.spec.mjs › 從首頁走完九步：每一步都框得到真的東西 @phone' }),
      watch: ok('走完有連結，去把常看的股票加進自選', { test: 'tour.spec.mjs › 從首頁走完九步：每一步都框得到真的東西 @phone' }), recap: ok('走完有連結到盤後重點', { test: 'tour.spec.mjs › 從首頁走完九步：每一步都框得到真的東西 @phone' }), about: ok('資料頁上面有按鈕，可以再看一次', { at: '#/about', hook: 'about-tour' }), english: ok('每一步都有英文，跟著真的頁面檢查', { hook: 'tour' }) },
    no: [['導覽只教看圖。寫指標旁邊有自己的範例和語法速查', 'indicator'], ['第一次來先看線圖，其他頁有自己的說明', 'fund season alerts holdings'], ['用台股教，美股的線圖看法一樣', 'us'], ['第一次來用本站的資料就能走完，不用先註冊', 'finmind'], ['看過沒有只記在這台裝置。登入的人不會被問', 'account'], [NO_ADMIN, 'admin']] },
];

/** 「還原股價」那一欄：每個功能該用真正的成交價，還是還原除權息之後的價格。新功能也要在這裡回答 */
const DAY_ONLY = '只看當天的漲跌，官方算漲跌時已經扣掉除權息', NO_PRICE = '沒有用到以前的股價', REAL = '要用真正的成交價';
const why = how => ({ state: 'no', how });
export const PRICE_BASIS = {
  holdings: why(`損益${REAL}，股利、配股和分割另外算進去，美股也一樣`),
  community: why(`曬單${REAL}，不含現金股利`),
  divcal: why('算的是每股配多少，沒有用到股價'),
  today: why(DAY_ONLY), overview: why(DAY_ONLY), recap: why(DAY_ONLY), heatmap: why(DAY_ONLY), breadth: why('漲跌用官方的漲跌幅平均，已經扣掉除權息'),
  calendar: why('預告的是還沒除權息的日子，過了以後線圖會做記號'), news: why(NO_PRICE), watch: why(DAY_ONLY), search: why(NO_PRICE), chips: why(NO_PRICE),
  chart: ok('線圖上方有「還原股價」', { hook: 'toggle-adj' }), dca: ok('含股利的用還原的價格算，也列出不含股利是多少', { test: 'dca.spec.mjs › 定期定額：接上 token 後用過去的股價算，數字對得起來 @phone' }), season: ok('有含股利和不含股利兩種', { test: 'season.spec.mjs › 季節性：選月份、換成不含股利，數字一致' }),
  fund: why('本益比和殖利率要用當時真正的股價'), alerts: ok(`價位警示${REAL}。選股條件和策略存的時候有打開「用還原股價」，警示就照樣算`, { unit: 'test_adjusted.py › test_saved_screens_and_alerts_remember' }), mail: ok('跟警示頁一樣', { unit: 'test_adjusted.py › test_saved_screens_and_alerts_remember' }),
  paper: ok(`「選策略回測」可以打開「用還原股價」。自己下單${REAL}，持有期間的現金股利另外入帳`, { hook: 'set-adj' }),
  screener: ok('可以打開「用還原股價」，均線、KD 這些就用還原的算。上櫃股票大約要到 2027 年 2 月才滿 60 天，之前 60 日的條件先當作不符合', { test: 'adjust.spec.mjs › 選股用還原股價：換成還原的數字，會記住，帶去回測也一樣 @phone' }),
  strategy: ok('可以打開「用還原股價」，股利算進報酬。單一股票接上 FinMind token 有多年資料；很多檔一起跑，從本站開始存參考價的 2026-11-16 算起', { test: 'adjust.spec.mjs › 回測用還原股價：股利算進報酬，查不到參考價就說從哪天開始' }), plain: ok('跟著選股頁的「用還原股價」', { hook: 'screen-adj' }), shared: ok('跟策略頁用同一個回測，也有「用還原股價」', { test: 'adjust.spec.mjs › 回測用還原股價：股利算進報酬，查不到參考價就說從哪天開始' }), sharedInd: ok('加到線圖後，跟著線圖的「還原股價」', { test: 'adjust.spec.mjs › 還原股價：自己寫的指標跟著重算' }),
  ranks: why('回測表現用真正的成交價，股利沒有算。很多檔一起還原只能從 2026-11-16 算起，時間太短'),
  logo: why(NO_PRICE),
  cards: why('個股那張畫真正的收盤價，才會跟標題寫的收盤價一樣'),
  share: ok('線圖打開「還原股價」，圖也是還原的，只用本站存的參考價', { test: 'share.spec.mjs › 自己寫的指標、還原股價、週線都照畫面上的樣子' }),
  indicator: ok('線圖打開「還原股價」，指標就用還原的價格算', { test: 'adjust.spec.mjs › 還原股價：自己寫的指標跟著重算' }),
  finmind: ok('接上後，除權息的參考價也一起查，可以還原到更早', { test: 'adjust.spec.mjs › 多年歷史：還原股價一起往前推，查不到除權息就說' }),
  us: why('線圖的拆股已經還原，股利沒有。要含股利的看季節性'), usOwn: why('照使用者匯入的價格畫'),
  tour: why('用的是線圖和回測頁現在的設定，自己不算股價'),
  account: why(NO_PRICE), admin: why(NO_PRICE), about: ok('寫了怎麼換算', { hook: 'about-adjust' }),
};

/** 「我的今天」那一欄：每個功能要不要連到自選和持股今天的整理。新功能也要在這裡回答 */
const TAB = ok('上面的分頁「我的今天」', { hook: 'tab-today', to: '#/today' }), BY_TAB = '「總覽」的分頁和左邊功能列就能去';
export const TO_TODAY = {
  overview: ok('大標下面有「看我的自選和持股」', { hook: 'open-today', to: '#/today' }), recap: TAB, heatmap: TAB, breadth: TAB, calendar: TAB, news: TAB,
  holdings: ok('上面有「我的今天」按鈕，每一檔持股都列在那裡', { test: 'today.spec.mjs › 有自選和持股：漲跌、賺賠、法人、公告、除權息都跟資料一樣 @phone' }), watch: ok('每一檔自選都列在那裡', { test: 'today.spec.mjs › 第一次來先看範例，加一檔就變成自己的自選 @phone' }),
  alerts: ok('當天觸發的會列在那裡', { test: 'today.spec.mjs › 當天觸發的警示會列出來，舊的不會' }), us: ok('自選裡的美股會列在那裡', { test: 'today.spec.mjs › 自選有美股：另外列一塊，附上來源' }), finmind: ok('接上後，那裡的上市股票也有三大法人', { test: 'today.spec.mjs › 上市的法人：沒接 token 說清楚，同意後才查，可以反悔 @phone' }), logo: ok('每一檔都有', { at: '#/today', hook: 'logo' }),
  chart: why('先加進自選，那裡就看得到'), search: why('找到股票先到個股頁，那裡可以加自選'), fund: why('有「加入自選」，加了那裡就看得到'), season: why('有「加入自選」，加了那裡就看得到'), screener: why('選出來的先加進自選，那裡就看得到'), chips: why('上櫃的三大法人那裡也有，看的是同一份資料'),
  mail: why('信裡寄的是警示，打開網站再看當天的整理'), strategy: why('策略的訊號設成警示，觸發了就會列在那裡'), indicator: why('指標的訊號設成警示，觸發了就會列在那裡'), adjust: why('只看當天的漲跌，用不到還原的價格'), shared: why('先複製成自己的策略，再設警示'), ranks: why('排的是別人公開的策略，那裡只看自己的股票'), sharedInd: why('先加到自己的線圖，再設警示'),
  dca: why('算的是過去幾年，那裡只看最近一個交易日'), plain: why('選出來的先加進自選，那裡就看得到'), share: why('持股和自選只給自己看，不做成圖'), cards: why('那裡是自己的股票，只給自己看。小卡只放整個市場的'),
  divcal: ok('那裡的「接下來的日子」列出同一批除權息，有按鈕過來', { at: '#/today', hook: 'today-divcal', to: '#/dividends' }),
  paper: why('模擬的錢和真的買賣分開記，才不會混在一起'), tour: ok('走完有連結，去那裡加自選', { test: 'tour.spec.mjs › 從首頁走完九步：每一步都框得到真的東西 @phone' }), usOwn: why('自己的資料是看多年歷史用的'), account: why(BY_TAB), admin: why('管理員看不到會員自己的東西'), about: why(BY_TAB),
  community: why('曬的是會員自己的買賣，那裡只看自己的股票'),
};

/** 「交流區」那一欄：每個功能要不要能把東西貼到交流區，或連過去。新功能也要在這裡回答 */
const TALK = ok('有「交流」按鈕，看大家曬的這一檔', { hook: 'open-community', to: '#/community?code=' }), FROM_STOCK = why('點股票進個股頁，那裡有「交流」按鈕'), NO_TRADE = why('這裡沒有買賣可以曬');
export const COMMUNITY = {
  chart: TALK, fund: TALK, season: TALK, dca: TALK,
  holdings: ok('每一檔都有「曬單」按鈕', { test: 'community.spec.mjs › 曬我的持股：預設只公開報酬率，勾了才有價格和股數 @phone' }), paper: ok('自己下單的庫存有「曬單」按鈕', { test: 'community.spec.mjs › 曬模擬交易：寫明不是真的買賣' }),
  account: ok('刪除帳號會一起刪掉貼文和留言', { test: 'community.spec.mjs › 帳號頁寫了刪除會連貼文一起刪' }), admin: ok('有按鈕去處理檢舉，有新的會寫幾則。停用或隱藏會員，他的貼文和留言也一起不見', { as: 'admin', hook: 'admin-community', to: '#/community/review' }), about: ok('寫了單是不是真的、會公開什麼', { hook: 'about-community', to: '#/community' }),
  logo: ok('貼文裡的股票有', { test: 'community.spec.mjs › 只看一檔、看更早的、自己的貼文' }),
  overview: FROM_STOCK, today: FROM_STOCK, divcal: FROM_STOCK, plain: FROM_STOCK, tour: why('先教看圖。交流區有自己的版規'), cards: why('小卡只放整個市場的數字，不放會員的貼文'), share: why('交流區只收文字和數字，不收圖片，比較擋得住廣告'), recap: why(RECAP_AUTO), heatmap: FROM_STOCK, breadth: NO_TRADE, calendar: FROM_STOCK, news: FROM_STOCK, watch: FROM_STOCK, search: FROM_STOCK, screener: FROM_STOCK, chips: FROM_STOCK,
  adjust: why('曬單用真正的成交價'), alerts: why('有人留言不會提醒，要自己回來看'), mail: why('有人留言不會寄信'), strategy: why('回測的成績不放進來，要分享策略用「公開」'), shared: why('公開策略有自己的頁面和檢舉'), ranks: why('排的是公開策略。曬單不做排行，才不會有人編績效'), sharedInd: why('公開指標有自己的頁面和檢舉'), indicator: NO_TRADE,
  us: why('先只收台股。美股價格有引用規定，要另外處理'), usOwn: why('先只收台股。這份資料只屬於使用者'), finmind: why('FinMind 的資料只能給使用者自己看，所以曬單的報酬率不用它算'),
};

/**
 * 網站地圖 (管理頁)：功能分成哪幾群。順序就是平常使用的順序：先看大盤，找到股票，看那一檔，寫成規則，再追蹤。
 * 每個功能屬於哪一群寫在下面的 PLACE，沒寫測試會失敗。
 */
export const GROUPS = [
  { id: 'market', name: '看大盤', what: '今天市場發生什麼事' },
  { id: 'find', name: '找股票', what: '從全市場挑出值得看的' },
  { id: 'stock', name: '看一檔股票', what: '找到之後，看它的價格、財報和規律' },
  { id: 'rules', name: '寫規則', what: '把想法寫成指標和策略，用歷史股價檢查' },
  { id: 'track', name: '追蹤', what: '買了、想買的，有變化就知道' },
  { id: 'us', name: '美股', what: '跟台股分開看，資料來源不同' },
  { id: 'base', name: '帳號和資料', what: '登入、新手導覽、資料來源，和站長用的' },
];
/**
 * 每個功能：[哪一群, 上方選單的哪一個 (index.html 的 data-nav，沒有就空白), 進去之後在哪裡, 做什麼用, 屬於哪個功能底下]
 */
const at = (group, menu, path, what, under = null) => ({ group, menu, path, what, under });
export const PLACE = {
  overview: at('market', 'overview', '', '漲跌家數、漲跌排行、產業強弱'),
  recap: at('market', 'overview', '分頁「盤後重點」', '每個交易日一頁，整理跟平常最不一樣的事', 'overview'),
  cards: at('market', 'overview', '盤後重點頁「短影片重點」旁邊的「影片小卡」', '把盤後重點做成直式圖，放進短影片', 'overview'),
  heatmap: at('market', 'overview', '分頁「熱力圖」', '用方塊大小和顏色看哪些股票在動', 'overview'),
  breadth: at('market', 'overview', '分頁「市場寬度」', '多少股票站上均線、創新高', 'overview'),
  calendar: at('market', 'overview', '分頁「行事曆」', '除權息、股東會、財報公布期限', 'overview'),
  news: at('market', 'overview', '分頁「公告」', '公司發的重大訊息', 'overview'),
  screener: at('find', 'screener', '', '用價格、指標、籌碼、季報當條件挑股票'),
  plain: at('find', 'screener', '最上面「用一句話選股」', '打「本益比低於 15、殖利率大於 5%」就設好條件', 'screener'),
  chips: at('find', 'chips', '', '融資融券、集保大戶、上櫃三大法人'),
  search: at('find', '', '每一頁最上面的搜尋框', '用代號或名稱找一檔'),
  chart: at('stock', 'chart', '', 'K 線、內建指標、畫線、比較、回放'),
  adjust: at('stock', 'chart', '線圖上方「還原股價」', '把除權息的缺口接起來', 'chart'),
  watch: at('stock', 'chart', '線圖旁邊的「自選」', '常看的股票清單，其他頁都能只看這些', 'chart'),
  logo: at('stock', 'chart', '清單、搜尋、表格和標題旁邊的圓圈', '一眼認出是哪一家', 'chart'),
  share: at('stock', 'chart', '線圖下面「分享圖」，回測結果也有', '做成帶標誌的圖，可以貼到社群', 'chart'),
  fund: at('stock', 'chart', '線圖上面那排「財報與估值」', '季報、營收、本益比區間、同業比較'),
  season: at('stock', 'chart', '線圖上面那排「季節性」', '過去每年的哪幾個月比較強，台股和美股都有'),
  dca: at('stock', 'chart', '線圖上面那排「定期定額」', '每個月固定買一點，算會變成多少'),
  indicator: at('rules', 'indicator', '線圖的指標選單和編輯器', '用 Pine 寫自己的指標，畫在線圖上'),
  strategy: at('rules', 'strategy', '', '寫買賣規則，回測或選出今天符合的股票'),
  shared: at('rules', 'shared', '', '看別人公開的策略，複製成自己的', 'strategy'),
  sharedInd: at('rules', 'shared-ind', '', '看別人公開的指標，加到自己的線圖', 'indicator'),
  ranks: at('rules', 'shared', '清單上面的「最新、最多人用、回測表現」', '用同一把尺比較別人公開的策略', 'strategy'),
  paper: at('rules', 'paper', '', '選一個策略和一段時間模擬，台股、美股都可以；或自己下單練習台股。線圖右邊也能下單'),
  today: at('track', 'overview', '分頁「我的今天」', '自選和持股當天的漲跌、法人、公告和快到的除權息'),
  alerts: at('track', 'alerts', '', '股價、條件、選股、策略、指標有動靜就提醒'),
  mail: at('track', 'alerts', '右下角', '每晚把符合的警示寄到信箱', 'alerts'),
  holdings: at('track', 'holdings', '', '記台股和美股的買賣，算成本、股利和報酬率'),
  divcal: at('track', 'dividends', '', '持股的股利排進每個月，看哪個月會領多少'),
  community: at('track', 'community', '', '曬單、留言，看別人怎麼買賣'),
  us: at('us', 'us', '', '大型美股每天的價格和線圖'),
  usOwn: at('us', 'us', '線圖下面', '匯入自己的股價檔，或接自己的來源', 'us'),
  account: at('base', 'account', '', '登入後，自選、策略、持股換裝置也看得到'),
  finmind: at('base', 'about', '「多年歷史」', '接上自己的 FinMind token，看幾十年的資料', 'about'),
  about: at('base', 'about', '', '資料從哪裡來、怎麼算、有什麼限制'),
  tour: at('base', '', '左邊下面的「新手導覽」，手機在最下面那一列', '第一次來的人跟著走一遍，看懂 K 線圖、選股和回測'),
  admin: at('base', 'admin', '', '管理會員、檢舉，和這張網站地圖'),
};
/** 網站地圖的一群：{ …群, features: [{ …功能, …位置, kids: [底下的功能] }] } */
export const tree = () => GROUPS.map(g => {
  const all = FEATURES.filter(f => PLACE[f.id].group === g.id).map(f => ({ ...f, ...PLACE[f.id] }));
  return { ...g, features: all.filter(f => !f.under).map(f => ({ ...f, kids: all.filter(k => k.under === f.id) })) };
});
/** 跟這個功能有關的，兩個方向都算：[{ id, state: 'ok' | 'todo', how, from 寫在誰那一列 }]，還沒接的在前面 */
export function related(id) {
  const out = new Map();
  const add = (other, c, from) => { if (other === id || !FEATURE[other] || !['ok', 'todo'].includes(c?.state)) return; const old = out.get(other); if (!old || (old.state === 'ok' && c.state === 'todo')) out.set(other, { id: other, state: c.state, how: c.how, from }); };
  for (const [col, c] of cells(FEATURE[id])) add(col, c, id);
  for (const f of FEATURES) if (f.id !== id) add(f.id, cell(f, id), f.id);
  return [...out.values()].sort((a, b) => (a.state === b.state ? 0 : a.state === 'todo' ? -1 : 1));
}
/** 兩群之間有幾組功能連在一起：[{ id 另一群, ok, todo }]，多的在前面 */
export function groupLinks(group) {
  const n = new Map();
  for (const f of FEATURES.filter(x => PLACE[x.id].group === group)) for (const r of related(f.id)) {
    const g = PLACE[r.id].group; if (g === group) continue;
    const x = n.get(g) || { id: g, ok: 0, todo: 0 }; x[r.state]++; n.set(g, x);
  }
  return [...n.values()].sort((a, b) => b.ok - a.ok);
}

/** 不屬於哪一個功能的畫面檔案，好幾頁共用 */
export const SHARED_FILES = { 'app.js': '網站的骨架', 'html.js': '小工具', 'widgets.js': '對話框和提示', 'theme.js': '讀顏色', 'navView.js': '上方選單', 'stockNav.js': '一檔股票的按鈕，每一頁共用' };

export const FEATURE = Object.fromEntries(FEATURES.map(f => [f.id, f]));
export const nameOf = id => FEATURE[id]?.name || COLUMN_NAME[id];
const EVERY = { search: ok('每一頁上面都有', { hook: 'search-input' }), english: ok('有英文版', { english: true }) };
/** 一格：{ state: 'ok' | 'todo' | 'no' | 'self', how, check }；沒填是 null，測試會失敗 */
export function cell(f, col) {
  if (f.id === col) return { state: 'self', how: '' };
  if (f.links[col]) return f.links[col];
  if (col === 'adjust') return PRICE_BASIS[f.id] || null;
  if (col === 'community') return COMMUNITY[f.id] || null;
  if (col === 'today') return TO_TODAY[f.id] || null;
  const why = f.no.find(([, cols]) => cols.split(' ').includes(col));
  return why ? { state: 'no', how: why[0] } : (f.page && EVERY[col]) || null;
}
/** 這個功能的每一格：[欄位, 格子]，先是每個功能都要回答的，再來是它自己多寫的 */
export const cells = f => [...COLUMNS, ...Object.keys(f.links).filter(k => !COLUMNS.includes(k))].map(c => [c, cell(f, c)]);
/** 還沒連的：[功能, 欄位, 為什麼] */
export const missing = () => FEATURES.flatMap(f => cells(f).filter(([, c]) => c?.state === 'todo').map(([col, c]) => [f, col, c.how]));
export function counts() {
  const all = FEATURES.flatMap(f => cells(f).map(([, c]) => c?.state));
  return Object.fromEntries(['ok', 'todo', 'no'].map(k => [k, all.filter(x => x === k).length]));
}
