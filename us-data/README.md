# 美股每日資料（IEX）

[Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the IEX Historical Data Terms of Use.](https://www.iex.io/legal/hist-data-terms)

- 由 IEX 歷史檔（TOPS 1.6）整理，只有 IEX 一家交易所的成交，不是全市場。收盤價是 IEX 的最後成交價，不是官方收盤價。僅供參考，不能當作買賣依據。
- 價格沒有還原拆股和股利。
- `daily/年/日期.csv.gz`：當天在 IEX 有成交的每一檔。`amount` 是 IEX 成交值（美元），`trades` 是筆數。
- `m30/年/日期.csv.gz`：IEX 成交值最大的 1000 檔，每 30 分鐘一根。`slot` 0 是美東 09:30。
- `splits.json`：從價格跳動找出來、再用美國證管會（SEC）公告核對過的拆股。`factor` 是一股變成幾股，`url` 是公告。`unknown` 是還沒找到公告的跳動，不一定是拆股。
- `fin.json`：各公司的財報，由美國證管會（SEC）EDGAR 的公開申報整理，一個星期更新一次（`fetcher/iex/fin.py`）。跟 IEX 無關，不受上面的 IEX 條款限制。
- 由 `.github/workflows/us-data.yml` 每天自動存，程式在 `fetcher/iex/`。存了就不再改。原始檔不放在這裡。
- 使用這些資料要遵守上面的 IEX 條款。本 repo 的 AGPL-3.0 只管程式碼，不包含這些資料。
