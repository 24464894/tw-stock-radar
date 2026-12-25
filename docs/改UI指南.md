# 改 UI 指南

網站分成兩層。改外觀只動「畫面」那一層，計算、存檔、會員資料就不會被改到。

## 可以放心改的

| 想改什麼 | 改哪裡 |
| --- | --- |
| 顏色、字型、字級、間距、圓角、陰影 | `site/css/theme.css`，只有這一個檔案寫色碼 |
| 排版、每一塊怎麼擺 | `site/css/` 其他檔案 |
| 上方選單、頁尾、每一頁的外框 | `site/index.html` |
| 每一頁的內容、文字、按鈕、圖怎麼畫 | `site/js/ui/`，檔名是「哪一頁 + View」 |

| 頁面 | 畫面 | 對應的計算 |
| --- | --- | --- |
| 整個網站的骨架 | `ui/app.js` | `route.js`（網址）、`data.js`（讀資料） |
| 總覽 | `ui/overviewView.js` | `overview.js` |
| 熱力圖、市場寬度、行事曆、公告 | `ui/marketView.js` | `market.js` |
| 盤後重點 | `ui/recapView.js`、`css/recap.css` | `recap.js`（句子怎麼寫）、`fetcher/recap.py`（數字怎麼挑） |
| 個股線圖 | `ui/workbenchView.js`、`ui/kchart.js`、`ui/drawingsView.js` | `workbench.js`、`studies.js`（指標）、`drawings.js`（畫線）、`priceCharts.js`（磚形圖、圈叉圖等） |
| 個股右側資訊、自選、搜尋 | `ui/detailsView.js`、`ui/watchlistView.js`、`ui/searchView.js` | `chart.js`、`watchlist.js`、`search.js` |
| 選股（含季報選股） | `ui/screenerView.js` | `screener.js`、`fields.js` |
| 籌碼 | `ui/chipsView.js` | `chips.js` |
| 警示、寄信 | `ui/alertsView.js`、`ui/alertMailView.js` | `alerts.js`、`alertMail.js` |
| 財報 | `ui/fundView.js`、`ui/miniChart.js` | `fundamentals.js`、`longHistory.js` |
| 季節性 | `ui/seasonView.js` | `seasonality.js`、`longHistory.js` |
| 我的持股 | `ui/holdingsView.js` | `holdings.js`（計算）、`holdingsBook.js`（存檔） |
| 模擬交易 | `ui/paperView.js` | `paperBook.js`、`paper.js` |
| 策略 | `ui/strategy/` | `strategy/` |
| 帳號、管理後台 | `ui/accountView.js` | `account.js`、`admin.js` |
| 資料說明 | `ui/aboutView.js` | 無 |
| 彈出選單、對話框、提示 | `ui/widgets.js`、`ui/html.js` | 無 |

## 改的時候要留著的

1. **`data-hook="…"`**：自動測試靠它找按鈕和數字。可以換位置、換 class、換文字、換標籤，但 `data-hook` 和旁邊的 `data-code`、`data-n` 要跟著同一個東西走。
2. **表單欄位的 `name`**，例如 `name="qty"`：送出時靠它讀值。
3. **`data-` 開頭的其他屬性和 `id`**：按鈕靠它們知道自己是誰。要改名的話，同一個檔案裡用到的地方一起改。
4. **`esc()`**：別人寫的文字（策略名稱、會員名稱、公告標題）放進網頁前一定要包 `esc()`，不然別人可以在你的網站上執行程式。
5. **`site/js/drawings.js` 的 `COLORS`**：這是使用者畫線時選的顏色，已經存在他們的帳號裡，不要改掉。
6. **`theme.css` 的 `--c1`～`--c7`**：線圖上一次會出現好幾條線，這組顏色驗過色盲分得出來。要換就整組換。

## 不要放進 `ui/` 的

計算、存檔（`localStorage`）、下載資料（`fetch`）、會員資料庫。需要新的數字時，在對應的計算檔加一個函式，畫面再叫它。放錯層測試會失敗，並說是哪個檔案第幾行。

## 改完怎麼確認

在自己的分支上改，推上 GitHub 開 pull request，會自動跑兩種測試：

- **unit**：計算、資料庫權限、寄信，還有「兩層有沒有分開」（`tests/test_layers.py`）。
- **browser**：用真的瀏覽器打開每一頁，照使用者的方式按（`tests/browser/`），電腦和手機寬度都有。

合併到 main 之後，發佈前會再跑一次。**有任何一項沒過，網站就停在原來的版本，不會更新。**

在自己電腦上看：

```bash
python -m http.server 8000 --directory site     # 打開 http://localhost:8000
python -m unittest tests.test_layers            # 幾秒鐘，檢查有沒有寫錯層
```

在自己電腦上跑瀏覽器測試（需要 Node 22）：

```bash
python -m tests.browser.make_data tests/browser/.data
cd tests/browser && npm ci && npx playwright install chromium && npx playwright test
```

## 測試抓不到的

- 好不好看、字會不會疊在一起、顏色清不清楚：要自己看。手機只檢查「不能左右捲動」和主要操作能不能按。
- 真的會員伺服器、真的 FinMind、真的寄信：測試用假的代替，不會碰到任何人的資料。
- Safari 和 Firefox：測試只用 Chromium。
- 線圖畫得對不對：只檢查有畫出來、資料範圍和座標，不檢查每一條線的位置。
