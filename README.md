# 台股選股雷達 tw-stock-radar

> ⚠️ **本專案僅為公開資料整理與技術分析工具，不構成投資建議，亦非證券投資顧問服務。** 資料為盤後資料，非即時行情。

第一版 (v1)：只用政府資料開放平臺上的**免費盤後資料**，做出

- 日 K 線 + 成交量 + MA5 / MA20 / MA60
- 技術指標：KD (9)、MACD (12, 26, 9)、RSI (6, 14)
- 籌碼：融資融券（上市、上櫃）、三大法人（目前只有上櫃，原因見下方）
- 市場總覽：漲跌家數、漲跌幅 / 成交量 / 上櫃法人 / 融資排行
- 收盤後條件選股 (screener)：自己組條件（欄位 > 數值、欄位 > 另一個欄位、交叉訊號），也有幾個範例條件

- 策略：會員自己寫買賣規則、用歷史股價回測、挑出今天符合的股票，也可以公開給別人看

策略販售 / 分潤和主力分點不做。

## 技術選擇 (stack) 與原因

| 部分 | 用什麼 | 為什麼 |
| --- | --- | --- |
| 抓資料 | Python 3.10+，**只用標準函式庫** | 不用裝套件，GitHub Actions 或任何電腦都能直接跑 |
| 資料儲存 | 靜態 JSON 檔（`site/data/`） | 盤後資料一天更新一次，不需要資料庫或後端伺服器 |
| 網頁 | 純 HTML + CSS + JavaScript（ES modules），不用打包工具 | 沒有 build 步驟，改了就能看 |
| 圖表 | 自己寫的 canvas K 線引擎（`site/js/kchart.js`） | 不依賴任何第三方圖表元件，外觀和互動可以完全自己決定 |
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

之後每個交易日台北時間 22:30 會自動抓資料、存回 repo，再自動發佈網站。

## 會員帳號（Supabase）

網站可以開會員功能：註冊 / 登入、自選清單和存好的選股條件跟著帳號走（換電腦、換手機都看得到）、管理後台（看會員列表、停用 / 啟用、設管理員、刪除帳號）。

- **沒設定時**網站照常運作，自選清單和條件存在瀏覽器（localStorage）。
- 後端用 [Supabase](https://supabase.com) 免費方案：GitHub Pages 只能放靜態網頁，帳號和資料庫交給 Supabase。選它是因為資料庫是 PostgreSQL，「每個人只能碰自己的資料、只有管理員能管帳號」可以直接寫成資料庫權限規則（Row Level Security），網頁不需要任何秘密金鑰。
- 權限規則在 [`supabase/schema.sql`](supabase/schema.sql)，`tests/test_supabase_schema.py` 會用本機 PostgreSQL 實際檢查（有裝 PostgreSQL 才會跑）。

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
- 管理員不能在後台停用、降級或刪除自己，避免把自己鎖在外面。
- `site/vendor/supabase.js` 是 [supabase-js](https://github.com/supabase/supabase-js) 2.121.0（MIT 授權），直接放在 repo 裡，不依賴 CDN。

## 會員自己寫的策略

「策略」頁讓每個人用中文或英文寫規則，例如：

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

- 期間：2026-07-27 起，上市、上櫃股票與 ETF 的日 K、融資融券，以及上櫃三大法人。
- 存檔來源：[88jiayu/tw-chip-open-data](https://github.com/88jiayu/tw-chip-open-data)（主要）、[johnsophia-hub/tw-market-opendata-daily](https://github.com/johnsophia-hub/tw-market-opendata-daily) 和 [isdnhinet/twse-data](https://github.com/isdnhinet/twse-data)（補漏、官方漲跌）。每個檔案讀進來前都會驗 checksum 或日期。
- 缺的日子：上市 2026-08-26、2026-11-06；上櫃 2026-08-06。沒有開放授權的存檔就留空，不推算。
- 更早的歷史：證交所網站查得到，但網站使用條款要求書面同意才能重製、散布，也禁止未經同意的自動下載，所以沒有用。要更長的歷史需要取得授權或付費來源。

重跑一次（已經有的日子不會被覆蓋，所以重複跑沒關係）：

```bash
git clone --depth 1 https://github.com/88jiayu/tw-chip-open-data /tmp/a
git clone --depth 1 https://github.com/johnsophia-hub/tw-market-opendata-daily /tmp/b
git clone --depth 1 https://github.com/isdnhinet/twse-data /tmp/c
python -m fetcher.backfill --archive /tmp/a --raw /tmp/b --twse-raw /tmp/c
```

### 價格沒有還原

K 線是原始股價，除息、除權當天會有缺口，均線、KD、MACD 也會受影響。股票分割、減資、大額除權（參考價跟前一天收盤差超過 20～25%）時，前後價格不能直接比，指標會從那一天重新算。

## 資料來源 (attribution)

全部取自[政府資料開放平臺](https://data.gov.tw)，依[政府資料開放授權條款-第1版](https://data.gov.tw/license)使用：

| 資料 | 提供單位 | 資料集 |
| --- | --- | --- |
| 上市個股日成交資訊 | 臺灣證券交易所 | [data.gov.tw/dataset/11549](https://data.gov.tw/dataset/11549) |
| 上市融資融券餘額 | 臺灣證券交易所 | [data.gov.tw/dataset/11680](https://data.gov.tw/dataset/11680) |
| 上櫃股票行情 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11370](https://data.gov.tw/dataset/11370) |
| 上櫃股票融資融券餘額 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11387](https://data.gov.tw/dataset/11387) |
| 上櫃股票三大法人買賣明細 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11856](https://data.gov.tw/dataset/11856) |

### 為什麼上市股票沒有三大法人？

上市股票的「三大法人買賣超日報」(T86) 只放在證交所自己的網站上，在政府資料開放平臺找不到對應的個股資料集。證交所網站的使用規定要求非開放資料需書面同意才能使用、也不能未經同意大量抓取，所以第一版**沒有抓**，網頁上會註明。要補上這塊，需要向證交所申請授權或改用付費資料源。

## 專案結構

```
fetcher/            Python：下載、解析、累積資料、計算指標
  sources.py        資料來源網址與授權
  parse.py          解析官方 CSV（自動找表頭、處理民國年日期）
  indicators.py     MA / KD / MACD / RSI、價格基準改變的判斷
  store.py          每檔一個 JSON、產生 snapshot.json
  fetch_daily.py    每日抓資料主程式
  backfill.py       用官方開放資料的每日存檔補歷史
  demo.py           產生示範資料
  bundle.py         把全部歷史打包成 history.json 給回測用
site/               網站（直接發佈這個資料夾）
  index.html
  js/               app.js（路由）、overview.js（市場總覽）、kchart.js（自製 K 線引擎）、
                    chart.js（個股線圖與分窗設定）、watchlist.js（自選清單）、search.js（搜尋）、
                    screener.js（選股）、indicators.js、fields.js、
                    config.js（Supabase 設定）、account.js（登入與管理員功能）、
                    accountView.js（我的帳號、管理後台頁面）、store.js（自選與條件：本機 / 雲端）
  js/strategy/      lang.js（策略語言）、engine.js（指標與訊號）、backtest.js（回測與選股）、
                    data.js（歷史資料）、worker.js / runner.js（背景執行與時間限制）、
                    view.js / editor.js / runPanel.js / lineChart.js（編輯和結果畫面）、
                    store.js（存檔）、shared.js / sharedView.js（公開策略、檢舉）、page.js（分頁）
  vendor/           supabase-js（MIT 授權）
  img/logo.svg      品牌標誌
  data/             真實資料（由 GitHub Actions 每天更新）
supabase/           schema.sql（會員）、strategies.sql（策略），貼到 Supabase SQL Editor 執行
tests/              單元測試（含 Python 與 JS 指標結果一致的比對、資料庫權限規則）
.github/workflows/  tests、daily-data、pages
```

## 指標公式

- **MA**：簡單移動平均。
- **KD**：RSV(9) = (收盤 − 9 日最低) ÷ (9 日最高 − 9 日最低) × 100；K = ⅔·前 K + ⅓·RSV；D = ⅔·前 D + ⅓·K；起始值 50。
- **MACD**：DIF = EMA12 − EMA26；DEA = DIF 的 EMA9；柱狀體 OSC = DIF − DEA。EMA 以第一筆收盤當起始值。
- **RSI**：Wilder 平滑法。

結果可能和其他看盤軟體有小差異（起始值算法不同）。

## 免責聲明

本網站與程式所呈現之資料與分析僅供參考，不構成任何投資建議或證券投資顧問服務；不保證資料之正確性、完整性或即時性。投資人應自行判斷並承擔投資風險。
