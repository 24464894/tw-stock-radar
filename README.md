# 台股選股雷達 tw-stock-radar

> ⚠️ **本專案僅為公開資料整理與技術分析工具，不構成投資建議，亦非證券投資顧問服務。** 資料為盤後資料，非即時行情。

第一版 (v1)：只用政府資料開放平臺上的**免費盤後資料**，做出

- 日 K 線 + 成交量 + MA5 / MA20 / MA60
- 技術指標：KD (9)、MACD (12, 26, 9)、RSI (6, 14)
- 籌碼：融資融券（上市、上櫃）、三大法人（目前只有上櫃，原因見下方）
- 收盤後條件選股 (screener)：自己組條件（欄位 > 數值、欄位 > 另一個欄位、交叉訊號），也有幾個範例條件

策略上架 / 分潤和主力分點不在第一版。

## 技術選擇 (stack) 與原因

| 部分 | 用什麼 | 為什麼 |
| --- | --- | --- |
| 抓資料 | Python 3.10+，**只用標準函式庫** | 不用裝套件，GitHub Actions 或任何電腦都能直接跑 |
| 資料儲存 | 靜態 JSON 檔（`site/data/`） | 盤後資料一天更新一次，不需要資料庫或後端伺服器 |
| 網頁 | 純 HTML + JavaScript（ES modules），不用打包工具 | 沒有 build 步驟，改了就能看 |
| 圖表 | [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/) v4.2（Apache-2.0，檔案放在 `site/vendor/`） | 免費、輕量、K 線體驗接近 TradingView；不依賴外部 CDN |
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

## 重要限制：歷史 K 線從開始跑的那天累積

政府資料開放平臺上的行情檔**每天只提供當天**，沒有授權清楚的免費歷史資料可以一次補齊。所以：

- 第一天只有 1 根 K 線，之後每個交易日多 1 根。
- MA20 要 20 天、MA60 要 60 天才有值；MACD、RSI 前面幾十天比較不穩。

如果要補歷史，可行的方向：向證交所申請網站資料使用授權、或用付費資料源（例如 FinMind 商業方案）。這需要另外決定。

## 資料來源 (attribution)

全部取自[政府資料開放平臺](https://data.gov.tw)，依[政府資料開放授權條款-第1版](https://data.gov.tw/license)使用：

| 資料 | 提供單位 | 資料集 |
| --- | --- | --- |
| 上市個股日成交資訊 | 臺灣證券交易所 | [data.gov.tw/dataset/11549](https://data.gov.tw/dataset/11549) |
| 上市融資融券餘額 | 臺灣證券交易所 | [data.gov.tw/dataset/11680](https://data.gov.tw/dataset/11680) |
| 上櫃股票行情 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11370](https://data.gov.tw/dataset/11370) |
| 上櫃股票融資融券餘額 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11387](https://data.gov.tw/dataset/11387) |
| 上櫃股票三大法人買賣明細 | 證券櫃檯買賣中心 | [data.gov.tw/dataset/11856](https://data.gov.tw/dataset/11856) |

### 圖表元件授權

線圖使用 TradingView 的開源元件 TradingView Lightweight Charts™（Apache License 2.0，Copyright © TradingView, Inc.）。依授權要求，網站主圖左下角保留 TradingView 標誌連結，頁尾與「資料來源」頁也標示出處並連到 https://www.tradingview.com/ 。授權全文在 `site/vendor/LIGHTWEIGHT-CHARTS-LICENSE.txt`。本站與 TradingView 無關聯。

### 為什麼上市股票沒有三大法人？

上市股票的「三大法人買賣超日報」(T86) 只放在證交所自己的網站上，在政府資料開放平臺找不到對應的個股資料集。證交所網站的使用規定要求非開放資料需書面同意才能使用、也不能未經同意大量抓取，所以第一版**沒有抓**，網頁上會註明。要補上這塊，需要向證交所申請授權或改用付費資料源。

## 專案結構

```
fetcher/            Python：下載、解析、累積資料、計算指標
  sources.py        資料來源網址與授權
  parse.py          解析官方 CSV（自動找表頭、處理民國年日期）
  indicators.py     MA / KD / MACD / RSI
  store.py          每檔一個 JSON、產生 snapshot.json
  fetch_daily.py    每日抓資料主程式
  demo.py           產生示範資料
site/               網站（直接發佈這個資料夾）
  index.html
  js/               app.js（路由）、chart.js（線圖與分窗）、watchlist.js（自選清單）、search.js（搜尋）、
                    screener.js（選股）、indicators.js、fields.js
  vendor/           TradingView Lightweight Charts 與其授權
  data/             真實資料（由 GitHub Actions 每天更新）
tests/              單元測試（含 Python 與 JS 指標結果一致的比對）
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
