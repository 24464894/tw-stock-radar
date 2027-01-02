# 改 UI 指南

網站分成兩層。改外觀只動「畫面」那一層，計算、存檔、會員資料就不會被改到。

## 可以放心改的

| 想改什麼 | 改哪裡 |
| --- | --- |
| 顏色、字型、字級、間距、圓角、陰影 | `site/css/theme.css`，只有這一個檔案寫色碼 |
| 排版、每一塊怎麼擺 | `site/css/` 其他檔案 |
| 上方選單：有哪些項目、怎麼分組、叫什麼名字 | `site/index.html` 的 `main-nav`。搬動 `<a>` 就能換組，`data-nav` 不要改；開關在 `ui/navView.js`。改完看 `featureMap.js` 的 `PLACE` 還對不對 |
| 行情帶、左邊功能列、頁尾、每一頁的外框 | `site/index.html`、`site/css/terminal.css` |
| 每一頁的內容、文字、按鈕、圖怎麼畫 | `site/js/ui/`，檔名是「哪一頁 + View」 |

| 頁面 | 畫面 | 對應的計算 |
| --- | --- | --- |
| 整個網站的骨架 | `ui/app.js` | `route.js`（網址）、`data.js`（讀資料） |
| 總覽 | `ui/overviewView.js` | `overview.js` |
| 我的今天 | `ui/todayView.js`、`css/today.css` | `today.js`（整理），資料來自自選、持股、警示、公告、行事曆 |
| 熱力圖、市場寬度、行事曆、公告 | `ui/marketView.js` | `market.js` |
| 盤後重點 | `ui/recapView.js`、`css/recap.css` | `recap.js`（句子怎麼寫）、`fetcher/recap.py`（數字怎麼挑） |
| ↳ 影片小卡 | `ui/cardsView.js`（怎麼畫）、`css/recap.css` | `cards.js`（做哪幾張、放什麼、用到哪些資料、留多少空位給 Shorts 的按鈕）、`zip.js`（一次存好幾張） |
| 個股線圖 | `ui/workbenchView.js`、`ui/kchart.js`、`ui/drawingsView.js` | `workbench.js`、`studies.js`（指標）、`drawings.js`（畫線）、`priceCharts.js`（磚形圖、圈叉圖等）、`priceRange.js`（上下拖過以後的價格範圍）、`adjust.js`（還原股價） |
| 自己寫的指標（線圖旁的編輯器、指標選單的「自己寫的指標」） | `ui/indicatorView.js` | `indicator/`：`examples.js`（範例和語法速查）、`editing.js`（編輯和草稿）、`live.js`（在隔離區算）、`clean.js`（檢查算回來的東西）。存在策略清單裡，內容是 `indicator()` |
| ↳ 直接打開的網址 | `#/chart/2330?ind=new`（寫新的）、`#/chart/2330?ind=編號`（加到線圖） | `route.js` |
| 個股頁的下單面板和線圖下面的表（跟「自己下單」同一本帳） | `ui/tradeView.js` | `paperBook.js` |
| 個股報價列和右側資訊、左邊清單、搜尋 | `ui/detailsView.js`、`ui/watchlistView.js`、`ui/searchView.js` | `chart.js`、`watchlist.js`、`search.js` |
| 上面會自己跑的行情帶 | `ui/tapeView.js`、`css/terminal.css` 的 `.tape` | `tape.js`（跑多快是 `SPEED`、要不要動的選擇、位置怎麼算）、`watchlist.js` 的 `tapeCodes`（放哪幾檔） |
| 選股（含季報選股） | `ui/screenerView.js` | `screener.js`、`fields.js`。「用還原股價」的數字每晚由 `fetcher/adjusted.py` 算好，放在 `data/adj.json` |
| ↳ 用一句話選股 | `ui/plainView.js` | `plain/`：`say.js`（範例、說明和建議的寫法，改字改這裡）、`words.js`（認得哪些說法，中英文都在這裡）、`read.js`（怎麼組成條件） |
| ↳ 直接用一句話打開的網址 | `#/screener?say=本益比低於 15` | `route.js` |
| 籌碼 | `ui/chipsView.js` | `chips.js` |
| 警示、寄信 | `ui/alertsView.js`、`ui/alertMailView.js` | `alerts.js`、`alertMail.js`。每晚真的寄信的是 `mailer/`；會員寫的策略和指標只在隔離的容器裡跑（`mailer/box.mjs`），不要搬到外面 |
| 財報 | `ui/fundView.js`、`ui/miniChart.js` | `fundamentals.js`、`longHistory.js` |
| ↳ 美股的財報 | `ui/fundUsView.js` | `fundUs.js`，數字來自美國 SEC（`fetcher/iex/fin.py` 每週更新） |
| 季節性 | `ui/seasonView.js` | `seasonality.js`、`longHistory.js`。美股也走這一頁，月份報酬在 `monthlyUs` |
| 我的持股 | `ui/holdingsView.js` | `holdings.js`（計算）、`holdingsBook.js`（存檔）。美股另外用 `holdingsUs.js`（拆股、一檔的算法）、`usDividends.js`（從還原股價反推股利）、`fx.js`（美元匯率） |
| 定期定額試算 | `ui/dcaView.js` | `dca.js`、`longHistory.js`。美股也走這一頁，照每天的匯率換成台幣 |
| 模擬交易：選策略回測 | `ui/strategy/simulateView.js`、`ui/strategy/runPanel.js` | `strategy/simulate.js`、`strategy/range.js`（可以選哪一段）、`strategy/period.js`（時段怎麼算）、`strategy/adjusted.js`（用還原股價） |
| ↳ 帶著股票或策略過來的網址 | `#/paper/test?code=2330&s=mine:編號`（回測）、`#/paper?code=2330`（下單） | `route.js` |
| 模擬交易：自己下單 | `ui/paperView.js`（兩個分頁的外框是 `ui/paperPage.js`） | `paperBook.js`、`paper.js`。美股另外一本美元的帳，規則在 `paperUs.js`。兩本帳存在同一份文件裡（帳號裡模擬交易只能存一份），改存法時兩本都要顧到 |
| 策略 | `ui/strategy/` | `strategy/` |
| ↳ 公開策略和指標的排行 | `ui/strategy/sharedView.js`（排法的按鈕、每一種排法列哪幾欄在 `COLS`、一列長什麼樣子在 `line()`、說明文字），樣子在 `css/strategy.css` 的「排行榜」，前三名的顏色是 `theme.css` 的 `--medal-1`～`3` | `strategy/shared.js`（讀清單、記人數）、`strategy/ranks.js`（回測排行的規則和門檻，改數字改這裡）。數字在發佈前由 `ranker/rank.mjs` 算好，放在 `data/ranks.json`；會員寫的程式只在隔離的容器裡跑，不要搬到外面 |
| ↳ 直接打開的網址 | `#/strategy/public?sort=test`（回測表現）、`?sort=used`（最多人用）、`?sort=new`（最新）、`#/indicators?sort=used`。沒寫的話，策略先看回測表現；指標有人用過就先看最多人用，都沒人用就先看最新 | `route.js` |
| 美股 | `ui/usView.js`、`ui/usOwnView.js` | `us.js`、`usOwn.js`、`usTest.js` |
| 接 FinMind token（多年歷史），好幾頁共用 | `ui/longDialog.js` | `finmindToken.js`（放哪裡）、`longHistory.js`（查詢） |
| 帳號、管理後台 | `ui/accountView.js`、`ui/siteMapView.js`（網站地圖）、`ui/featureMapView.js`（功能連動表）。後兩個在 `#/admin/map` | `account.js`、`admin.js`、`featureMap.js` |
| 股票的圓圈（公司 logo，沒有就放文字），每一頁共用 | `ui/logo.js`，大小在 `css/style.css` 的 `.ico` | `logos.js`（哪一檔用哪一張） |
| 個股按鈕（線圖、財報、季節性、定期定額、回測、模擬下單、加入自選、警示） | `ui/stockNav.js`，每一頁共用 | `stockPages.js`。`us` 寫這一頁有沒有美股，美股頁的按鈕也從這裡來 |
| 分享圖（線圖下面、回測結果右上角） | `ui/shareView.js`，線圖那一塊由 `ui/workbenchView.js` 重畫 | `share.js`（形狀、來源文字、哪些資料可以公開） |
| 資料說明 | `ui/aboutView.js` | 無 |
| 裝成 App、沒有網路也能看（最上面那一條提醒、資料頁的安裝說明） | `ui/offlineView.js`、`css/offline.css` | `offline.js`（跟背景程式說話）、`offline/`（背景程式），看下面那一節 |
| ↳ 直接打開的網址 | `#/about/app` | `route.js` |
| 程式沒下載完整時：自己重新整理一次，還是不行就在上面說 | `site/index.html` 開頭的第二段程式和 `boot-note` 那一行字 | 無。`ui/app.js` 最後一行說「跑起來了」，不要拿掉。測試在 `tests/browser/boot.spec.mjs` |
| 新手導覽（首頁的邀請、框和說明） | `ui/tourView.js`、`css/tour.css` | `tour.js`：走哪幾步、每一步框頁面上的哪個 `data-hook`、說什麼，改字改這裡。改版時拿掉它指著的元件，`tests/browser/tour.spec.mjs` 會失敗 |
| ↳ 直接打開的網址 | `#/tour`（從頭）、`#/tour/screener`、`#/tour/backtest` | `route.js` |
| 彈出選單、對話框、提示 | `ui/widgets.js`、`ui/html.js` | 無 |

## 新功能要先填連動表

`site/js/featureMap.js` 列出每個功能，和它該跟哪些舊功能連動。管理後台的「網站地圖」和「功能連動表」照這份檔案畫，測試也照這份檔案檢查。

加新功能時：

1. **先填表**：在 `FEATURES` 加一列，每一欄（搜尋、線圖、自己寫指標、財報、季節性、自選、警示、選股、策略、模擬交易、我的持股、盤後重點、美股、FinMind 多年歷史、帳號、英文版、資料頁、管理頁）都要回答一種：
   - `ok('怎麼連', 檢查)`：連上了。檢查寫出要按哪裡、會到哪一頁，測試會真的去按。網頁上看不到的（例如寄出去的信）寫 `{ unit: '測試檔 › 測試名稱' }`。
   - `todo('為什麼')`：該連，但還沒做。管理頁會列在最上面。
   - 寫在 `no` 裡：故意不連，和原因。
2. **放進網站地圖**：在 `PLACE` 加一列，寫它屬於哪一群（`GROUPS`）、在哪個選單、頁面上的哪裡、做什麼。覺得哪一群都不合適，就是該想想分群的時候。
3. **反過來也想一次**：舊功能要不要連到新的？要的話，在 `COLUMNS` 加新功能當一欄，每個舊功能就都要回答。
4. 有用到股價的話，在 `PRICE_BASIS` 寫它用真正的成交價，還是還原除權息之後的價格。在 `TO_TODAY` 寫要不要連到「我的今天」。
5. 新的畫面檔案寫進那一列的 `files`，新存的資料寫進 `STORES`，並說會不會跟著帳號走。
6. 看一檔股票的新頁面，加進 `stockPages.js` 一行，線圖、財報、季節性就都有按鈕過去；自己的頁面用 `stockNav.js` 的按鈕。

漏了會怎樣：

| 漏了什麼 | 哪個測試會失敗 |
| --- | --- |
| 新頁面、新畫面檔案、新存的資料沒寫進表 | `tests/test_feature_map.py` |
| 有一欄沒回答、寫了不存在的按鈕或測試 | `tests/test_feature_map.py` |
| 沒放進網站地圖的任何一群 | `tests/test_feature_map.py` |
| 表裡說連上了，按下去卻沒有到 | `tests/browser/links.spec.mjs` |

失敗就不會發佈，網站停在原來的版本。這張表也只抓得到「有寫下來」的事：該不該連、連得順不順，還是要人判斷。

這個檔案是公開的，不要寫不能公開的事。

## 公司 logo

圖在 `site/img/logos/`，都是從公司自己的官網抓的，縮成 96×96。`fetcher/logos/sources.json` 記著每一張是從哪一頁來的。

| 想做什麼 | 怎麼做 |
| --- | --- |
| 公司要求拿掉、發現抓錯 | 在 `fetcher/logos/review.json` 的 `skip` 加代號和原因，刪掉 `site/img/logos/代號.webp`，並從 `site/data/logos.json` 和 `sources.json` 拿掉。漏了哪一個，`tests/test_logos.py` 會說 |
| 有新上市的公司 | 沒有 logo 會先顯示文字，不會壞。要補的話重抓一次（下面） |
| 有新的 ETF | 發行公司抓過就自動有。新的發行公司寫進 `fetcher/logos/others.json` |

重抓一次（要 Node、Chrome、Pillow，大約要看兩千個官網，每家只看一次）：

```bash
python -m fetcher.logos.targets 名單.json
node fetcher/logos/collect.mjs 名單.json 候選資料夾
python -m fetcher.logos.make 候選資料夾
```

做完一定要自己看過一遍：架站公司的預設圖示、選單按鈕，程式不一定認得出來。

## 英文版

英文版 (`網址/en/`) 不是另外一份網站：發佈前 `python3 -m english.build` 會讀中文版的程式，把中文字換成 `english/words/` 裡的英文，產生 `site/en/`（不存進 git）。所以**中文版照常改就好**，排版、顏色、功能會自動跟著變。

新增或改了看得到的中文字，就要補英文，不然 `tests/test_english.py` 會失敗、網站不會更新：

1. 跑 `python3 -m english.build --missing`，會列出缺英文的字和該放進哪個檔案，例如 `english/words/js/ui/newsView.js.json`。新頁面就新增一個同名的檔案。
2. 把英文填進去。`${…}` 會寫成 `{0}`、`{1}`，英文裡都要用到，順序可以換。要分單複數寫 `{0|stock|stocks}`，月份寫 `{0:month}`，「億」寫 `{0:yi}`，「萬」寫 `{0:wan}`。
3. 給程式比對用、不能翻的字（例如資料欄位名）填 `null`。
4. 同樣的字在兩個地方要翻得不一樣：鍵寫成 `字 @@ 同一行的一段程式`。
   Pine 範例裡的 `text = "買"` 等號兩邊要留空格，不然會被當成網頁標籤的屬性。
5. 跑 `python3 -m english.build --unused`，把已經用不到的舊英文刪掉。

| 其他 | 在哪裡 |
| --- | --- |
| 到處都會出現的字（買進、收盤價…） | `english/words/common.json` |
| 資料檔、資料庫訊息裡的固定用詞（產業、券商、除權息…） | `english/words/terms.json`，程式顯示時包 `term()` |
| 公司和 ETF 的官方英文名稱 | `site/data/names_en.json`，每晚自動更新，沒有英文的顯示中文 |
| 英文比較長、要調的排版 | `english/files/en.css` |
| 選語言的規則、換語言按鈕 | `site/index.html` 開頭那一小段、`site/js/i18n.js` |

在自己電腦上看英文版：先跑 `python3 -m english.build`，再打開 `http://localhost:8000/en/`。

## 裝成 App，沒有網路也能看

網站能放到手機和電腦的桌面，看過一次以後，沒有網路也打得開，顯示上次存的資料。做這件事的是一支背景程式 (service worker)，發佈的最後一步由 `python3 -m offline.build` 產生（`site/sw.js`、`site/en/sw.js`、`site/version.json`，都不存進 git）。

| 想改什麼 | 改哪裡 |
| --- | --- |
| 桌面上的名稱、打開哪一頁、長按的捷徑 | `site/manifest.webmanifest`，英文版是 `english/files/manifest.webmanifest`。`id` 不要改，改了就變成另一個 App |
| 桌面圖示 | `site/img/icon-180.png`（iPhone）、`icon-192.png`、`icon-512.png`、`icon-mask-512.png`（Android 會切成圓形，標誌要在中間六成） |
| 存哪些資料 | 程式、樣式和 `site/data/` 最上層的檔案會自動列進去，不用加。太大或用不到的寫進 `offline/build.py` 的 `SKIP` 並寫原因。個股和美股線圖看過才存，在 `offline/sw.js` 的 `ONCE_SEEN` |

**全部關掉**（出事的時候）：`offline/settings.json` 的 `true` 改成 `false`，合併到 main。發佈後，每台裝置下一次打開網站就會刪掉存的東西、取消背景程式，網站跟以前一樣從網路開。要再打開就改回 `true`。

換新版怎麼不會卡在舊版、也不會新舊混在一起：

1. 打開網站時先問 `version.json` 現在是哪一版。存著的比較舊就不用，直接從網路開，同時在背景存新的。
2. 存一版要全部的檔案都下載到、內容的指紋都對，少一個就不算，繼續用網路。
3. 用存好的版本打開時，程式的網址帶著版本 (`_v/版本/js/…`)，開著舊版的分頁拿到的還是舊版的檔案。
4. 存好的版本萬一打不開，會自己改從網路拿（`index.html` 開頭那一段和 `boot-note`）。

`offline/sw.js` 裡有兩件事不要改，改了測試會失敗：打開網站那一步的 12 秒上限（沒有的話，寫壞的版本會讓網站整個打不開，連關掉它的版本都拿不到），和「新的背景程式不要馬上接手」（接手的那一瞬間開網頁會少檔案）。

登入、會員資料庫、FinMind 的 token 和查到的資料、帶 `?` 的網址，都不會存。改這裡之前先看 `tests/browser/offline.spec.mjs`。在自己電腦上試：`python3 -m english.build && python3 -m offline.build`，再打開 `http://localhost:8000`。平常改畫面不用跑，沒有 `version.json` 時這個功能自己不動；跑過的話，改完要重跑一次，或刪掉 `site/version.json`，不然會看到存著的舊版。

## 讓搜尋引擎找得到

| 是什麼 | 在哪裡 |
| --- | --- |
| 搜尋結果的標題和說明 | `site/index.html` 的 `<title>`、`description` |
| 貼連結時的預覽（標題、圖） | 同一個檔案的 `og:` 那幾行，圖是 `site/img/share.png`（1200×630） |
| 正式網址 (`canonical`)、中英文互指 (`hreflang`) | 同一個檔案。英文版的由 `english/build.py` 換 |
| 網站地圖 | `site/sitemap.xml` |
| 網站介紹 | `site/index.html` 的 `site-intro`。直接寫在網頁裡，不要改成程式產生：Google 每個檔案最多讀 2MB，`snapshot.json` 比較大，可能讀不完 |
| Google Search Console 的驗證碼 | `site/index.html` 有註解的那一行，貼上後要一直留著 |

`#/` 後面的頁面（例如 `#/chart/2330`）Google 不會當成另外一頁。要讓某一頁自己被搜到，要做成有自己網址的網頁，並加進 `sitemap.xml`。
網址要是換了（例如買了網域），`site/index.html`、`site/sitemap.xml`、`english/build.py` 的 `HOME` 要一起改，`tests/test_search_engines.py` 會檢查有沒有漏。

## 改的時候要留著的

1. **`data-hook="…"`**：自動測試靠它找按鈕和數字。可以換位置、換 class、換文字、換標籤，但 `data-hook` 和旁邊的 `data-code`、`data-n` 要跟著同一個東西走。
2. **表單欄位的 `name`**，例如 `name="qty"`：送出時靠它讀值。
3. **`data-` 開頭的其他屬性和 `id`**：按鈕靠它們知道自己是誰。要改名的話，同一個檔案裡用到的地方一起改。
4. **`esc()`**：別人寫的文字（策略名稱、指標算出來的標記和線的名稱、會員名稱、公告標題）放進網頁前一定要包 `esc()`，不然別人可以在你的網站上執行程式。
5. **`Data provided by FinMind`**（`finmindCredit()`）：FinMind 規定的來源文字，用到它的資料的每一頁都要有，字不能改。也不要加「下載 FinMind 資料」的按鈕。
6. **分享圖和影片小卡下面的來源文字**（`share.js` 的 `credit()`）：政府資料開放授權條款規定的，沒寫等於沒有授權。這些圖也不能放 FinMind、美股的資料和公司 logo。
7. **`site/js/drawings.js` 的 `COLORS`**：這是使用者畫線時選的顏色，已經存在他們的帳號裡，不要改掉。
8. **`theme.css` 的 `--c1`～`--c7`**：線圖上一次會出現好幾條線，這組顏色驗過色盲分得出來。要換就整組換。

## 不要放進 `ui/` 的

計算、存檔（`localStorage`）、下載資料（`fetch`）、會員資料庫。需要新的數字時，在對應的計算檔加一個函式，畫面再叫它。放錯層測試會失敗，並說是哪個檔案第幾行。

## 改完怎麼確認

在自己的分支上改，推上 GitHub 開 pull request，會自動跑兩種測試：

- **unit**：計算、資料庫權限、寄信，還有「兩層有沒有分開」（`tests/test_layers.py`）。
- **browser**：用真的瀏覽器打開每一頁，照使用者的方式按（`tests/browser/`），電腦和手機寬度都有，中文版和英文版各跑一次。

合併到 main 之後，發佈前會再跑一次。**有任何一項沒過，網站就停在原來的版本，不會更新。**

在自己電腦上看：

```bash
python -m http.server 8000 --directory site     # 打開 http://localhost:8000
python -m unittest tests.test_layers            # 幾秒鐘，檢查有沒有寫錯層
```

在自己電腦上跑瀏覽器測試（需要 Node 22）：

```bash
python -m tests.browser.make_data tests/browser/.data
python3 -m english.build
python3 -m offline.build --data tests/browser/.data
cd tests/browser && npm ci && npx playwright install chromium && npx playwright test
```

## 測試抓不到的

- 好不好看、字會不會疊在一起、顏色清不清楚：要自己看。手機只檢查「不能左右捲動」和主要操作能不能按。
- 真的會員伺服器、真的 FinMind、真的寄信：測試用假的代替，不會碰到任何人的資料。
- Safari 和 Firefox：測試只用 Chromium。
- 裝到真的手機桌面、iPhone 的離線：測試只用電腦上的 Chromium 模擬斷線。
- 線圖畫得對不對：只檢查有畫出來、資料範圍和座標，不檢查每一條線的位置。
