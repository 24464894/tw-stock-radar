<img src="site/img/logo.svg" alt="" width="72" align="left">

# 尋牛 TradeNiu

> ⚠️ **本專案僅為公開資料整理與技術分析工具，不構成投資建議，亦非證券投資顧問服務。** 資料為盤後資料，非即時行情。

第一版 (v1)：只用政府資料開放平臺上的**免費盤後資料**，做出

- **線圖工作台**：日 / 週 / 月線、17 種線圖類型（含磚形圖、新價線、卡吉圖、圈叉圖）、30 種指標（多數可調參數）、14 種會自動存檔的畫線工具、跟其他股票或大盤比較、對數 / 百分比座標、1 到 4 張圖、歷史回放、版面存檔、匯出 PNG / CSV
- **自己寫指標**：用 Pine Script 寫或貼上，直接畫在個股 K 線圖上，參數可調、存進帳號、可以公開
- **籌碼雷達**：集保大戶持股（上市、上櫃）、價資四象限、券資比、借券賣出、上櫃法人、產業資金移動、上櫃熱門股券商進出、個股籌碼健檢
- **盤後重點**：每個交易日自動產生一頁，大盤一段話、三件跟平常最不一樣的事、不尋常的股票、籌碼異常、資金往哪些產業移動、接下來一週的日期，和一段可以直接複製的短影片文字；可以往回看每一天
- **市場**：漲跌家數與排行、產業熱力圖、市場寬度（等權指數、站上均線比例、新高新低）、公司重大訊息、行事曆（除權息、股東會、財報與營收公布期限、處置股）
- **財報與估值**：最新季報、跟同產業比較的位置；另外有多年季報、月營收、股利和本益比 / 淨值比區間圖
- **還原股價**：線圖上的開關，把除權息、減資、分割的缺口接起來；除權息那天有記號，移過去看差多少
- **我的持股**：自己記買賣，算成本、已實現和未實現損益、股利、報酬率，跟同樣的錢買 0050 比（以前的股利和分割、跟 0050 比，要接自己的 FinMind token）；可以匯入匯出 CSV
- **季節性**：一檔股票過去每年各月份的漲跌、上漲比例、平均和中位數（用多年股價，要接自己的 FinMind token；除權息、分割、減資都用參考價換算）
- **模擬交易**：選一個策略和一段時間，看當時照著做的損益和每筆買賣；也可以自己下單，用真實的盤後價格撮合，扣手續費和證交稅、算股利，跟 0050 比
- **條件選股 (screener)**：100 多個欄位（價格、技術、籌碼、集保、基本面、季報、K 線型態）、用 EPS / 毛利率 / 營收成長快速找股票、產業與自選篩選、換欄位、下載 CSV
- **警示**：價位（台股、美股）、單一條件、選股條件出現新股票、策略出現買進訊號。打開網站時用盤後資料檢查；會員可以打開每晚寄信（預設關閉；策略和美股的警示還不會寄信）
- **功能互相連動**：每個功能該跟哪些功能連，寫在 [`site/js/featureMap.js`](site/js/featureMap.js)，管理後台看得到，發佈前會照表檢查。加新功能的步驟見 [`docs/改UI指南.md`](docs/改UI指南.md)

- 策略：會員自己寫買賣規則、用歷史股價回測、挑出今天符合的股票，也可以公開給別人看

策略販售 / 分潤和主力分點不做。

## 技術選擇 (stack) 與原因

| 部分 | 用什麼 | 為什麼 |
| --- | --- | --- |
| 抓資料 | Python 3.10+，**只用標準函式庫** | 不用裝套件，GitHub Actions 或任何電腦都能直接跑 |
| 資料儲存 | 靜態 JSON 檔（`site/data/`） | 盤後資料一天更新一次，不需要資料庫或後端伺服器 |
| 網頁 | 純 HTML + CSS + JavaScript（ES modules），不用打包工具 | 沒有 build 步驟，改了就能看 |
| 圖表 | 自己寫的 canvas K 線引擎（`site/js/ui/kchart.js`） | 不依賴任何第三方圖表元件，外觀和互動可以完全自己決定 |
| 排程與託管 | GitHub Actions（每天抓資料）+ GitHub Pages（放網站） | 公開 repo 免費，不用租主機 |

條件選股在瀏覽器裡跑：每天盤後先把每檔股票的最新指標算好放進 `snapshot.json`，網頁只是篩這個檔，所以很快、也不需要伺服器。

## 在自己電腦上跑

需要 Python 3.10 以上。不需要安裝任何套件。

```bash
git clone https://github.com/24464894/tw-stock-radar.git
cd tw-stock-radar

# 1) 先用示範資料看看網頁（數字是亂數，不是真實行情）
python -m fetcher.demo

# 2) 抓今天的真實盤後資料（建議台北時間 22:30 之後，融資融券晚上才更新）
python -m fetcher.fetch_daily

# 3) 開網頁
cd site
python -m http.server 8000
```

然後打開：

- 真實資料：http://localhost:8000/
- 示範資料：http://localhost:8000/?demo=1

> 不能直接雙擊 `index.html` 開（`file://` 會擋住讀 JSON），一定要用上面的 `http.server`。

其他指令：

```bash
python -m fetcher.fetch_daily --date 2026-12-23   # 官方檔案沒有日期欄位時，手動指定交易日
python -m fetcher.fetch_daily --rebuild-only      # 不下載，只重算 snapshot.json
python -m unittest discover -s tests -t . -v      # 跑測試（有裝 node 的話會一起測 JS）
```

## 自動每天更新 + 架成網站（GitHub Pages）

1. 合併 (merge) 到 `main`。
2. 到 repo 的 **Settings → Pages**，把 Source 設成 **GitHub Actions**。
3. 到 **Actions → daily-data**，按 **Run workflow** 手動跑第一次。

之後每個交易日台北時間 22:37 會自動抓資料、存回 repo，再自動發佈網站；23:43 會再跑一次當備用，因為 GitHub 忙的時候排程可能延遲或漏跑。

GitHub 的排程不保證會跑。要更可靠，讓 Supabase 每晚 22:42 和 23:32 叫它更新台股，每天 17:24 收美股：照 `supabase/nightly_timer.sql` 最上面的步驟做，需要一個只能操作這個 repo Actions 的 GitHub token。

## 會員帳號（Supabase）

網站可以開會員功能：註冊 / 登入、自選清單和存好的選股條件跟著帳號走（換電腦、換手機都看得到）、管理後台（看會員列表、停用 / 啟用、隱藏、設管理員、刪除帳號）。

- **沒設定時**網站照常運作，自選清單和條件存在瀏覽器（localStorage）。
- 後端用 [Supabase](https://supabase.com) 免費方案：GitHub Pages 只能放靜態網頁，帳號和資料庫交給 Supabase。選它是因為資料庫是 PostgreSQL，「每個人只能碰自己的資料、只有管理員能管帳號」可以直接寫成資料庫權限規則（Row Level Security），網頁不需要任何秘密金鑰。
- 權限規則在 [`supabase/schema.sql`](supabase/schema.sql)，`tests/test_supabase_schema.py` 會用本機 PostgreSQL 實際檢查（有裝 PostgreSQL 才會跑）。

- 畫線、版面、警示的雲端同步放在另一份 [`supabase/migrations/002_user_docs.sql`](supabase/migrations/002_user_docs.sql)。**還沒執行也沒關係**，網站會先存在每台裝置的瀏覽器；到 SQL Editor 貼上執行、重新登入後，就會自動帶進帳號。模擬交易的同步再加跑 [`004_paper_trading.sql`](supabase/migrations/004_paper_trading.sql)；沒跑的話只有模擬交易留在瀏覽器，其他照常同步。我的持股也一樣，要加跑 [`006_holdings.sql`](supabase/migrations/006_holdings.sql)。

### 設定步驟

1. 到 supabase.com 註冊，按 **New project**，方案選 Free。區域選離台灣近的（例如 Tokyo 或 Singapore）。資料庫密碼自己記好，網站用不到。
2. 左邊 **SQL Editor** → New query → 把 `supabase/schema.sql` 整份貼上 → **Run**。
3. **Authentication → URL Configuration**：
   - Site URL 填 `https://24464894.github.io/tw-stock-radar/`
   - Redirect URLs 加上同一個網址，本機測試的話再加 `http://localhost:8000/`
4. **Authentication → Sign In / Providers → Email**：
   - 密碼最短長度 (Minimum password length) 設成 8。
   - **Confirm email（註冊確認信）**：Supabase 內建的寄信服務只會寄給專案自己的成員，而且一小時只能寄很少封，一般人註冊會收不到信。二選一：
     - 先關掉 Confirm email：最簡單、免費，註冊完馬上能用；缺點是有人可以拿別人的信箱註冊。
     - 或到 **Authentication → Emails → SMTP Settings** 接自己的寄信服務（例如 Resend、Brevo 都有免費額度）。「忘記密碼」的信也要靠它才寄得到一般會員。
5. **Project Settings → API**（或首頁的 **Connect**）：複製 **Project URL** 和 **anon public key**（新版叫 publishable key，`sb_publishable_` 開頭），貼進 [`site/js/config.js`](site/js/config.js)，推到 `main`。
   - ⚠️ 絕對不要貼 **service_role** / **secret** key（`sb_secret_` 開頭）。網頁偵測到這種 key 會拒絕使用。
6. 打開網站，按右上角「登入」→「註冊」建立你自己的帳號。
7. 回到 SQL Editor 執行（換成你的信箱）：
   ```sql
   update public.profiles set role = 'admin' where email = '你的信箱';
   ```
   重新整理網站，上方選單會多一個「管理」。

### 要知道的事

- 免費專案一段時間（目前是一週）沒有人使用會被 Supabase 暫停，暫停後網站的登入會失敗，但看盤和選股照常；到 Supabase 後台按 Restore 就會恢復。
- 第一次登入時，這台裝置上的自選清單（帳號裡還沒存過的話）和存好的條件會自動帶進帳號。
- 停用帳號：對方會被登出、不能再登入、也讀寫不到自己的資料。管理員看得到會員的 Email、註冊 / 登入時間和自選、條件的數量，看不到內容。
- 隱藏帳號：跟停用一樣，再加上不列在會員列表、不算進人數。可以勾選很多個一次隱藏，也可以取消。停用或隱藏的人，公開的策略和指標別人看不到。2026-12-31 以前就開好的資料庫，要先跑 [`009_hide_members.sql`](supabase/migrations/009_hide_members.sql) 才有這個功能。
- 管理員不能在後台停用、隱藏、降級或刪除自己，避免把自己鎖在外面。
- `site/vendor/supabase.js` 是 [supabase-js](https://github.com/supabase/supabase-js) 2.121.0（MIT 授權），直接放在 repo 裡，不依賴 CDN。

## 公開策略的排行

公開策略有三種排法，公開指標只有前兩種：

打開先看哪一種：策略是回測表現；指標有人用過就看最多人用，都還沒有人用就看最新。都是一列一個的排行榜，0 人、沒排名次和搜尋時不寫名次。

- **最新**：照第一次公開的時間。更新內容不會跑到最前面。
- **最多人用**：有幾個會員複製或加到 K 線圖。一人一次，作者自己不算；停用或隱藏的會員不算，所以灌人數的帳號隱藏掉，人數就扣回來。2027-01-02 以前就開好的資料庫，要先跑 [`010_shared_ranking.sql`](supabase/migrations/010_shared_ranking.sql)，還沒跑之前只是沒有這一種。誰用過什麼，會員和作者都讀不到。
- **回測表現**：每次發佈前 `pages.yml` 的 `ranks` 工作執行 `ranker/rank.mjs`，寫出 `data/ranks.json`（不存進 git）。每個策略都用同一段時間、全部上市股票、同樣的本金和成本，每一檔分開跑再平均，規則在 `site/js/strategy/ranks.js`。
  - 會員的程式一律在沒有網路的 Docker 容器裡跑（跟警示寄信同一個 `mailer/box.mjs`），這個工作也沒有任何密碼。容器只回傳買賣，價格會檢查，損益重新算。
  - 偷看後面股價的不排名次：把後面的資料拿掉再跑一次，前面的買賣如果不一樣就是偷看。買賣太少、幾乎沒進場的也不排。
  - 一個 Pine 策略大約 20 秒，全部最多跑 8 分鐘。跑不完的那次先不排，每天換順序。算不出來不會擋到發佈。

## 警示寄信

每晚資料更新完，`alert-mail` 會把符合的警示寄給有打開寄信的會員。**沒設定 Secrets 之前什麼都不做**，網站上也不會出現開關。

- **預設關閉**：會員自己在「警示」頁打開，第一次會先收到確認信，按過連結才開始寄（註冊時信箱不一定驗證過，避免有人拿別人的信箱來打開）。每封信都有停止寄信的連結，不用登入。
- **每人每晚最多一封**，沒有符合就不寄。寄之前先在資料庫登記，重跑不會寄第二封；整站一天最多 300 封（Gmail 個人帳號上限 500）。
- **判斷用網站同一份程式**：`mailer/evaluate.mjs` 直接用 `site/js/alerts.js`。符合超過 1,000 檔的條件太寬，不寄。
- **不用 service_role key**：寄信程式只有自己的金鑰，只能呼叫 `mail_due`、`mail_claim`、`mail_release`，看得到的只有打開寄信的會員的信箱、警示和自選清單。資料庫只存金鑰的雜湊。
- **執行紀錄是公開的**：`mailer/send.py` 不印信箱、名字、警示內容、金鑰，也不印例外訊息的內文。改的時候請維持。

設定：

1. Supabase 的 SQL Editor 執行 [`005_alert_mail.sql`](supabase/migrations/005_alert_mail.sql)，再執行 `select mailer.new_key();`，結果只出現一次。
2. 寄信用的 Google 帳號打開兩步驟驗證，到 [應用程式密碼](https://myaccount.google.com/apppasswords) 產生一組。改 Google 密碼後要重新產生。
3. repo 的 Settings → Secrets and variables → Actions 加三個 Secrets：`SMTP_USER`（信箱）、`SMTP_PASSWORD`（應用程式密碼）、`MAIL_DB_KEY`（第 1 步的結果）。
4. Actions → alert-mail → Run workflow，選 `check`：只檢查設定，不寄信。
5. 一開始只有管理員能用。要開放給所有會員：`update mailer.config set open = true;`。全部停寄：`update mailer.config set key_hash = null;`。

### 每晚自選日報

會員可以另外打開「每晚自選日報」（預設關閉）：每個交易日晚上一封，整理自選裡每一檔台股的收盤價和漲跌、上一封之後的公告、兩週內的除權息和股東會。

- **打開前要先執行** [`012_daily_mail.sql`](supabase/migrations/012_daily_mail.sql)。沒執行的話網站和警示信照常，只是看不到開關。
- **一個會員一晚最多一封**：當天也有警示符合，日報就放在警示信下面。信裡兩種可以分開停，信箱的「取消訂閱」兩種都停。
- **上限**：Gmail 個人帳號一天 500 封，網站自己設 300 封 (`mailer.config.daily_cap`)，其餘留給註冊和重設密碼的信。警示信先寄；用到三分之二時日報就停，沒輪到的隔天排第一個。日報最多 150 人 (`mailer.daily_config.seats`)，滿了就不能再打開。
- **信裡不放**：FinMind 的資料（只能給使用者自己在瀏覽器看）、美股的價格、持股、買賣建議。

換寄信服務：在同一頁的 Variables 設 `SMTP_HOST`、`SMTP_PORT`（465 或 587）、`MAIL_FROM`，再換掉 Secrets。網站改名或換網址時，設 `MAIL_FROM_NAME`、`SITE_URL`。

## 會員自己寫的策略

「策略」頁有兩種寫法，貼進編輯器時會自動分辨：

- **Pine Script**（新策略的預設）：TradingView 的 v5、v6 語法，可以直接貼上回測。用開源的 [PineTS](https://github.com/LuxAlgo/PineTS) 執行。
- **中文或英文規則**：我們自己的小語言，不會寫程式也能用。

### Pine Script

- **能跑的**：`strategy()` 的進出場、停損停利、掛單、加碼、放空，`ta.*` 指標、陣列、自訂函式與型別、`request.security` 的週線和月線（同一檔）。`indicator()` 不能回測，但可以加到個股 K 線圖（見下面），有 `alertcondition()` 的還能拿來選股和設警示。
- **不能跑的**：`import` 函式庫、分鐘線、其他股票或指數、財報資料、v4 以前的語法。圖形只畫 `plot` 和 `hline`。
- **成交規則照 Pine**：市價單隔天開盤成交，停損停利在盤中碰到就成交，不管漲跌停和成交量（畫面會列出有幾筆可能成交不了）。手續費、證交稅、滑價用網站的設定；也可以改成「照程式碼裡的」，方便跟 TradingView 比對。
- **多檔**：每一檔各用同樣的本金自己跑，再平均。分割、減資之前的價格會換算成現在的基準，除權息不還原。
- **安全**：PineTS 會把 Pine 轉成 JavaScript 執行，所以一律在隔離區跑（`js/strategy/pine/sandbox.js`）：沒有來源的 `sandbox` iframe、內容安全政策 `default-src 'none'`、裡面再開 Worker 並拿掉連線功能，有時間和資料量上限。碰不到網頁、登入狀態、瀏覽器儲存空間和網路。送回來的只有文字，由 `result.js` 逐一檢查後重新計算損益。
- **長度**：最多 20,000 字。帳號裡目前一份最多存 6,000 字，要放寬就到 Supabase 執行 [`supabase/migrations/003_pine_length.sql`](supabase/migrations/003_pine_length.sql)（可以不跑）。

### 自己寫指標，加到 K 線圖

個股線圖上方按「寫指標」：旁邊開編輯器，邊寫邊畫，有 8 個範例和語法速查，也可以整份貼上 TradingView 的指標。存好後在「指標」選單的「自己寫的指標」開關，`input.*()` 可以在設定視窗調。沒登入存在這台裝置，登入後存進帳號（跟策略共用 30 個的上限）。

- **會畫**：線、階梯線、面積、柱、標記、底色、塗色、水平線、K 棒顏色。**還不會畫**：文字標籤 (`label`)、直線和方框 (`line`、`box`)、表格 (`table`)，會說明有幾種沒畫。
- **分割、減資**：計算用還原後的價格，線不會斷；畫在股價上的再換回原始價格。
- **不會拖慢線圖**：每個指標自己一個隔離區，算超過 10 秒就停掉並說明，其他指標和線圖照常。隔離區送回來的數字、顏色和文字都再檢查一次才畫。

Pine Script® 和 TradingView® 是 TradingView, Inc. 的註冊商標，本專案與 TradingView 沒有關係。

### 中文或英文規則

例如：

```
買進: 上穿(均線(5), 均線(20)) 而且 成交量 > 500
賣出: 下穿(均線(5), 均線(20))
停損: 8%
```

- **安全**：策略是我們自己定的小語言，`lang.js` 只把它解析成計算步驟，從不當成 JavaScript 執行，所以別人寫的策略碰不到網頁、帳號或網路。字數、步驟數、括號層數、天數都有上限，並在 Web Worker 裡跑，超過 20 秒就關掉。
- **回測規則**：收盤後看訊號、隔天開盤成交；算手續費、證交稅、滑價；鎖漲跌停不能成交；一次最多買當天成交量的 10%。股價沒有還原，也沒有算股利，畫面上會寫明。
- **存在哪裡**：沒登入存在瀏覽器；登入後存在 Supabase，預設只有本人讀得到。作者按「公開」時，會複製當下那一版到公開區，任何人都能看和複製，只顯示顯示名稱。沒有任何販售或付款功能。
- **檢舉**：會員可以檢舉公開策略，管理員在 `#/strategy/review` 下架或清掉檢舉。管理員讀不到沒公開的策略（但能進 Supabase 後台的人技術上讀得到整個資料庫）。

### 開啟雲端策略

在 Supabase 的 **SQL Editor** → New query，把 [`supabase/strategies.sql`](supabase/strategies.sql) 整份貼上 → **Run**。要先跑過 `schema.sql`；可以重複執行。還沒跑之前網站照常運作，策略會先存在瀏覽器，跑完後會員下次打開策略頁會自動帶進帳號。

### 回測用的資料

回測要一次讀全部股票，所以發佈前 `pages.yml` 會把 `site/data/daily/` 打包成一個 `history.json`（不存進 git）。本機要試全市場回測，先執行：

```bash
python -m fetcher.bundle
```

## 歷史資料 (backfill)

政府資料開放平臺上的行情檔**每天只提供當天**，官方沒有可以一次下載、又能公開展示的免費歷史檔。這裡用的方法是：別人每天把官方開放資料檔存下來，這些檔案同樣適用「政府資料開放授權條款-第1版」（不限目的、不可撤回、可再轉授權，需標示出處），所以可以拿來補。

- 期間：上市日 K 從 2026-01-26 起，上櫃日 K、融資融券和上櫃三大法人從 2026-07-27 起。
- 存檔來源：[88jiayu/tw-chip-open-data](https://github.com/88jiayu/tw-chip-open-data)（主要）、[johnsophia-hub/tw-market-opendata-daily](https://github.com/johnsophia-hub/tw-market-opendata-daily) 、[isdnhinet/twse-data](https://github.com/isdnhinet/twse-data) 和 [mayfish/Dashboard](https://github.com/mayfish/Dashboard)（補漏、官方漲跌、上市較早的日子）。每個檔案讀進來前都會驗 checksum；沒有 checksum 的，日期、欄位和數字寫法要跟官方 OpenAPI 完全一樣才收。
- 缺的日子：上櫃 2026-08-06。沒有開放授權的存檔就留空，不推算；線圖會在那裡標出來，接了 FinMind token 時由它補上。
- 上市 2025-11-25 到 2026-01-23 也有存檔，但缺十幾天，所以沒有收。
- 更早的歷史：證交所網站查得到，但網站使用條款要求書面同意才能重製、散布，也禁止未經同意的自動下載，所以沒有用。要更長的歷史需要取得授權或付費來源。

重跑一次（已經有的日子不會被覆蓋，所以重複跑沒關係）：

```bash
git clone --depth 1 https://github.com/88jiayu/tw-chip-open-data /tmp/a
git clone --depth 1 https://github.com/johnsophia-hub/tw-market-opendata-daily /tmp/b
git clone --depth 1 https://github.com/isdnhinet/twse-data /tmp/c
git clone --depth 1 https://github.com/mayfish/Dashboard /tmp/d
python -m fetcher.backfill --archive /tmp/a --raw /tmp/b --twse-raw /tmp/c --twse-long /tmp/d
```

### 多年歷史（使用者接自己的 FinMind token）

使用者在網站上貼一次自己的 [FinMind](https://finmind.github.io/) token，之後打開個股、財報、季節性或美股頁時，**他的瀏覽器會直接向 FinMind 查**正在看的那一檔：台股多年日 K（最早 1992 年）、三大法人（上市 2012 年起）、融資融券；財報頁另外查季報、月營收、股利和每日本益比；線圖和季節性頁另外查除權息、減資、分割的參考價；美股頁查 `USStockPrice` 日 K（蘋果從 1980 年起），季節性、模擬交易和持股的美股也用同一份。策略和模擬交易的單一股票回測也會用到。

- **教學**：資料頁第一格教從註冊 FinMind 到貼回來的六個步驟，各頁打開的視窗裡也看得到同一份（`longDialog.js` 的 `tokenGuide`）。FinMind 改版時，註冊頁、登入頁和「api token 金鑰」這幾個名稱要跟著改。貼成 API 網址會直接說明，不會送出去。
- **沒接 token 就一次都不連 FinMind**，看到的是本站自己的資料：上市日 K 從 2026-01-26、上櫃從 2026-07-27，財報只有最新一季，季節性頁不能用，上市股票沒有三大法人，美股只有 IEX 最近的資料。以前不用 token 時留在瀏覽器裡的暫存，也會清掉。
- 依據是 FinMind 2026-12-27 的回信：可以讓用戶在自己的瀏覽器用自己的 token 查，資料只顯示給他本人；不能由本站的伺服器代抓、存放、快取或轉給別人；頁面要標「Data provided by FinMind」；不能提供原始資料下載、不能做鏡像 API、不能顯示即時或延遲報價。所以線圖的「下載資料」只有本站自己的日子（打開還原股價時，也只用本站自己存的參考價）。
- token 的存法在 `site/js/finmindToken.js`，查詢在 `site/js/longHistory.js`，對話框在 `site/js/ui/longDialog.js`。token 只在使用者的瀏覽器（勾「記在這個瀏覽器」放 localStorage，沒勾就到關掉分頁為止），不跟帳號同步、不進匯出檔。**不要**在程式、測試或 repo 裡放任何人的真 token。
- 瀏覽器只能用網址參數 `token=` 帶。2026-12-28 用真的瀏覽器試過：`Authorization` 標頭會被跨網域規則擋下；token 不對時 FinMind 回 400，但沒有給跨網域標頭，瀏覽器只看得到「連線失敗」，所以錯誤訊息只能把可能的原因都列出來。
- 次數：FinMind 寫免費會員（驗證信箱後）每小時 600 次。線圖看一檔用 6 次（股價、法人、融資融券，和除權息、減資、分割的參考價），財報頁再用 4 次，美股一檔 1 次，6 小時內看過的不再查。次數用完停半小時，被拒絕停一分鐘，因為一直查會被封鎖 IP。
- 台股同一天以本站的官方資料為準；收盤價對不起來就不接。美股另外開一個「FinMind」來源，不跟 IEX 的價格混在一起；線圖和回測用的收盤價已還原拆股，沒有還原股利；季節性的「含股利」和持股的股利用 `Adj_Close`。
- 網站開始收費前，要再跟 FinMind 確認這種用法。

### 美股的持股、季節性、模擬交易

- **股利**：FinMind 沒有美股股利表。`site/js/usDividends.js` 從 `Adj_Close ÷ Close` 在除息日的跳動反推：股利 = 前一天收盤 ×（1 − 前後比例）。2026-12 用真的資料對過可口可樂和蘋果。一次配不到股價約萬分之一的（例如輝達）看不出來；子公司分拆會看成一大筆股利。使用者可以自己改。持股先扣 30% 美國股利稅（`WITHHOLD`），ADR 和有租稅協定的情況不同。
- **拆股**：`Close` 是還原過拆股的，所以拿使用者填的成交價除以那天的 `Close`，就知道後來拆過幾倍（`holdingsUs.js`）。沒接 token 時用本站從 SEC 公告整理的那幾天。
- **匯率**：`fetcher/fx.py` 每晚存 `site/data/fx.json`，中央銀行 2008 年起每個營業日，期交所補最近的。網站上的損益分成股票和匯率兩部分。
- **存檔**：美股放在持股文件的 `us` 裡，台股的 `rows` 完全沒變，資料庫不用改。
- **模擬交易**：美股只能選單一股票。本金 `capitalUs`、手續費 `feeUs`（每次 %）跟台股分開記，沒有證交稅、漲跌停和最低手續費。用到籌碼或季報的策略不能跑美股。「自己下單」還不能買美股。

### 原始股價和還原股價

線圖上方有「還原股價」開關（`site/js/adjust.js`）：以現在的價格為準，每次除權息以前的價格都乘上「參考價 ÷ 前一天收盤」，減資、分割也一起換算（成交量也換）。選股、警示、回測、模擬交易仍然用原始股價。

- **參考價從哪裡來**：接了 FinMind token 時由 FinMind 查（大約 2003 年起）。本站自己的在 `site/data/refs.json`，`fetcher/refs.py` 每晚加：上櫃直接用[除權除息計算結果表](https://data.gov.tw/dataset/11633)，上市只有預告表是開放資料，用裡面的股利和現金增資條件照公式算。從 2026-11-16 起有，以前的補不到；減資、分割沒有開放資料。
- **查不到就停**：往回遇到查不到參考價的除權息，還原股價就從那天開始畫，並寫在線圖上。不用猜的補。
- **已知的小洞**：上市股票除權息當天官方漲跌寫 0，如果收盤剛好跟前一天一樣，2026-11-16 以前、又沒有 FinMind 的那幾次看不出來。
- 補 2026-11-16 以後缺的：`python -m fetcher.refs --archive /tmp/b`（`tw-market-opendata-daily` 的每日存檔）。

沒打開時，K 線是原始股價，除息、除權當天會有缺口，均線、KD、MACD 也會受影響。股票分割、減資、大額除權（參考價跟前一天收盤差超過 20～25%）時，前後價格不能直接比，指標會從那一天重新算。

## 盤後重點 (recap)

`daily-data` 抓完資料後，另一個步驟跑 `python -m fetcher.recap`，寫出 `site/data/recap/日期.json`。這一步失敗或超過 5 分鐘都不會擋到資料更新，只是那天沒有重點頁。

- **怎麼挑**：每一項都跟自己比。大盤、產業跟最近 60 個交易日比排名，個股跟自己的漲跌幅、成交量、融資、法人買賣比，越少見的分數越高。分數和門檻都在 `fetcher/recap.py`。
- **句子**：`site/js/recap.js` 的固定句型，沒有用 AI，不花錢，也不會寫出資料裡沒有的原因。不寫漲跌原因、不給建議；公告只顯示標題原文，不放進要複製的文字。
- **沒有當天資料就不放**：上市、上櫃都要有當天行情才產生；融資融券晚到的話先不放，隔天自動補進去。放假沒有新資料，就沒有新的一頁。
- **估算**：成交值是收盤價 × 張數；台積電影響指數的點數用市值加權估，整體漲跌跟官方差超過 0.05 個百分點就不顯示。
- 補做以前的日子：`python -m fetcher.recap --past 60`（已經有的不動）。補做的日子沒有公告和接下來的日期。

## 資料來源 (attribution)

全部取自[政府資料開放平臺](https://data.gov.tw)，依[政府資料開放授權條款-第1版](https://data.gov.tw/license)使用：

| 資料 | 提供單位 | 資料集 |
| --- | --- | --- |
| 上市個股日成交資訊 | 臺灣證券交易所 | [data.gov.tw/dataset/11549](https://data.gov.tw/dataset/11549) |
| 上市融資融券餘額 | 臺灣證券交易所 | [data.gov.tw/dataset/11680](https://data.gov.tw/dataset/11680) |
| 上櫃股票行情 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11370](https://data.gov.tw/dataset/11370) |
| 上櫃股票融資融券餘額 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11387](https://data.gov.tw/dataset/11387) |
| 上櫃股票三大法人買賣明細 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11856](https://data.gov.tw/dataset/11856) |

第二批（`fetcher/extras.py`，同一個授權條款，任何一個抓失敗都不影響其他資料）：

| 資料 | 資料集 | 更新 |
| --- | --- | --- |
| 集保戶股權分散表（大戶、散戶持股） | [11452](https://data.gov.tw/dataset/11452) | 每週，官方只留最新一週，歷史從本站開始抓那天累積 |
| 本益比、殖利率、淨值比 | [11547](https://data.gov.tw/dataset/11547)、[11373](https://data.gov.tw/dataset/11373) | 每日 |
| 公司基本資料（產業、股數） | [18419](https://data.gov.tw/dataset/18419)、[25036](https://data.gov.tw/dataset/25036) | 每日 |
| 每月營業收入 | [18420](https://data.gov.tw/dataset/18420)、[56510](https://data.gov.tw/dataset/56510) | 每月 |
| 除權除息預告 | [89748](https://data.gov.tw/dataset/89748)、[11634](https://data.gov.tw/dataset/11634) | 不定期 |
| 季報：營收、獲利、EPS、毛利率等（只有最新一季、年初累計） | [20756](https://data.gov.tw/dataset/20756)、[20757](https://data.gov.tw/dataset/20757)、[20762](https://data.gov.tw/dataset/20762)、[20763](https://data.gov.tw/dataset/20763) | 每季 |
| 股東會日期 | [33460](https://data.gov.tw/dataset/33460)、[163872](https://data.gov.tw/dataset/163872) | 不定期 |
| 每日重大訊息（保留最近 5 天） | [18415](https://data.gov.tw/dataset/18415)、[18418](https://data.gov.tw/dataset/18418) | 每日 |
| 處置股票 | [29082](https://data.gov.tw/dataset/29082)、[11396](https://data.gov.tw/dataset/11396) | 不定期 |
| 上櫃熱門股券商進出（前 30 檔） | [11628](https://data.gov.tw/dataset/11628) | 每日 |
| 上櫃借券賣出餘額 | [11632](https://data.gov.tw/dataset/11632) | 每日 |
| 加權指數 | [11755](https://data.gov.tw/dataset/11755) | 每日，官方只給當月 |

財報和營收的公布期限是依法規日期算的，不是各公司預告的日期。近四季 EPS、ROE 用官方本益比、淨值比反推。

估算值：成交值 = 收盤價 × 張數；分價量、成交量加權均價是把日資料平均分配算出來的。融資檔少數日子沒有存檔，5 日、20 日增減遇到缺檔時改用再前一、兩天。

### 為什麼上市股票沒有三大法人？

上市股票的「三大法人買賣超日報」(T86) 只放在證交所自己的網站上，在政府資料開放平臺找不到對應的個股資料集。證交所網站的使用規定要求非開放資料需書面同意才能使用、也不能未經同意大量抓取，所以第一版**沒有抓**，網頁上會註明。要補上這塊，需要向證交所申請授權或改用付費資料源。

## 專案結構

英文版 (`/en/`) 是發佈時由 `python3 -m english.build` 從中文版產生的，英文放在 `english/words/`，寫法見改 UI 指南的「英文版」。

畫面和功能分開放：`site/js/ui/`、`site/css/`、`site/index.html` 是畫面，`site/js/` 其他檔案是功能。要改外觀先看 [改 UI 指南](docs/改UI指南.md)。

```
fetcher/            Python：下載、解析、累積資料、計算指標
  sources.py        資料來源網址與授權
  parse.py          解析官方 CSV（自動找表頭、處理民國年日期）
  indicators.py     MA / KD / MACD / RSI、價格基準改變的判斷
  store.py          每檔一個 JSON、產生 snapshot.json
  fetch_daily.py    每日抓資料主程式
  backfill.py       用官方開放資料的每日存檔補歷史
  refs.py           除權息參考價（還原股價用）
  fx.py             美元匯率（持股裡的美股換成台幣）
  extras.py         第二批開放資料（估值、集保、營收、除權息、處置、券商）
  recap.py          盤後重點：挑出每天不尋常的數字
  ta.py             進階指標與 K 線型態（跟 site/js/ta.js 同一套）
  enrich.py         快照的進階欄位、market.json（市場寬度、產業）
  demo.py           產生示範資料
  bundle.py         把全部歷史打包成 history.json 給回測用
  english_names.py  公司和 ETF 的官方英文名稱（英文版用）
english/            英文版：build.py（產生 site/en/）、words/（中文對英文）、files/（英文版專用的檔案）
mailer/             每晚的警示信：send.py（寄信）、evaluate.mjs（判斷，用網站同一份程式）、daily.mjs / daily.py（自選日報的數字和排版）、scan.mjs / box.mjs（在隔離的容器裡跑會員的程式）
ranker/             公開策略的回測排行：rank.mjs（發佈前跑，用 mailer/ 的容器）
site/               網站（直接發佈這個資料夾）
  index.html
  css/theme.css     全部的顏色、字級、間距、圓角；其他 css 只用變數
  js/               功能：計算、存檔、連線，不碰網頁
                    route.js（網址）、data.js（讀資料）、overview.js、recap.js、market.js、chips.js、fundamentals.js、screener.js、fields.js、
                    workbench.js（線圖工作台的狀態）、studies.js（指標清單）、drawings.js（畫線）、indicators.js、ta.js、chart.js（個股資料）、
                    featureMap.js（功能連動表）、stockPages.js（看一檔股票的頁面）、alerts.js、alertMail.js、paper.js（撮合）、paperBook.js（帳本）、holdings.js（我的持股的計算）、holdingsBook.js（持股的存檔和查歷史）、holdingsUs.js / usDividends.js / fx.js（美股的拆股、股利、匯率）、watchlist.js、search.js、
                    longHistory.js（多年歷史，瀏覽器用使用者的 token 直接查 FinMind）、finmindToken.js（token 放哪裡）、userdata.js（畫線 / 版面 / 警示存檔）、store.js（自選與條件）、
                    config.js（Supabase 設定）、account.js（登入）、admin.js（會員管理）、colors.js（顏色名稱）、format.js（數字格式、CSV）
  js/strategy/      lang.js（策略語言）、engine.js（指標與訊號）、backtest.js（回測與選股）、data.js（歷史資料）、
                    worker.js / runner.js（背景執行與時間限制）、editing.js（編輯中的策略）、report.js（執行和結果整理）、
                    alertScan.js（策略警示）、fromScreen.js（選股條件換成策略）、handoff.js（從別頁帶東西過來）、reference.js（語法速查）、store.js（存檔）、shared.js（公開策略、檢舉）、ranks.js（回測排行）
  js/indicator/     自己寫的指標：examples.js（範例）、editing.js（編輯）、live.js（在隔離區算）、clean.js（檢查結果）、build.js（換成線圖要畫的）、list.js（存好的清單）、key.js
  js/strategy/pine/ Pine Script：lint.js（檢查與錯誤說明）、sandbox.js（隔離區）、guest.js（隔離區裡執行 PineTS）、
                    market.js（台股資料）、result.js（檢查結果、算損益）、runner.js、examples.js
  js/ui/            畫面：每一頁一個 *View.js，加上 kchart.js（自製 K 線引擎）、widgets.js（選單、對話框）、theme.js（canvas 讀顏色）
  vendor/           supabase-js（MIT）、pinets/（PineTS，AGPL-3.0，見裡面的 NOTICE.md）
  img/              品牌標誌（三塊半透明色塊疊成的牛頭）：logo.svg（含字的大圖）、icon.svg（網站上方和瀏覽器分頁的小圖示）、share.png（貼連結時的預覽圖）
  data/             真實資料（由 GitHub Actions 每天更新）
supabase/           schema.sql（會員）、strategies.sql（策略）、migrations/（之後加的資料表）、nightly_timer.sql（每晚的定時器），貼到 Supabase SQL Editor 執行
tests/              單元測試（含 Python 與 JS 指標結果一致的比對、資料庫權限規則、畫面和功能有沒有分開）
tests/browser/      用真的瀏覽器操作每一頁（Playwright，資料和會員伺服器都是假的）
docs/改UI指南.md     改外觀時哪些檔案可以動、要留著什麼
.github/workflows/  tests（全部測試）、daily-data、alert-mail、pages（測試過了才發佈）
```

## 指標公式

- **MA**：簡單移動平均。
- **KD**：RSV(9) = (收盤 − 9 日最低) ÷ (9 日最高 − 9 日最低) × 100；K = ⅔·前 K + ⅓·RSV；D = ⅔·前 D + ⅓·K；起始值 50。
- **MACD**：DIF = EMA12 − EMA26；DEA = DIF 的 EMA9；柱狀體 OSC = DIF − DEA。EMA 以第一筆收盤當起始值。
- **RSI**：Wilder 平滑法。

結果可能和其他看盤軟體有小差異（起始值算法不同）。

## 授權 (license)

本專案的程式碼以 [GNU AGPL v3.0](LICENSE) 授權，因為策略頁用到同樣是 AGPL-3.0 的 PineTS。任何人都可以使用、修改和架站，但改過的版本提供給別人用時，也要用同樣的授權公開原始碼。

不在這個授權範圍內的：`site/data/` 是政府開放資料（政府資料開放授權條款-第1版）；`site/vendor/` 裡的第三方程式依各自的授權，見該資料夾裡的說明；會員寫的策略屬於會員自己。

## 免責聲明

本網站與程式所呈現之資料與分析僅供參考，不構成任何投資建議或證券投資顧問服務；不保證資料之正確性、完整性或即時性。投資人應自行判斷並承擔投資風險。
