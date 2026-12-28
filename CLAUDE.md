# 改這個專案之前

- 先讀 `docs/改UI指南.md`：畫面 (`site/js/ui/`、`site/css/`) 和計算 (`site/js/`) 分開，放錯層測試會失敗。
- **加新功能前，先在 `site/js/featureMap.js` 填一列**，每一欄都要回答：連上了、還沒接，或故意不連和原因。也要回頭想舊功能要不要連到新的。沒填、漏接都不會發佈。
- 中文改了就要補英文：`python3 -m english.build --missing`。
- 測試：`python -m unittest discover -s tests -t .`；瀏覽器測試在 `tests/browser/`。main 一有新內容就會發佈，所以沒有站長同意不要合併。
