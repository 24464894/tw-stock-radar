"""美元兌新臺幣匯率：把「我的持股」裡的美股換成台幣用。

兩個來源都在政府資料開放平臺上，採「政府資料開放授權條款-第1版」：
  * 中央銀行｜銀行間市場新臺幣對美元收盤匯率：2008 年起每個營業日。平臺上寫每年更新，所以最近幾天不一定有。
  * 臺灣期貨交易所｜每日外幣參考匯率：每天更新，只有最近的日子。
同一天兩邊都有時用央行的。寫進 fx.json：{ "rows": [["2008-01-02", 32.443], ...] }，1 美元換多少新臺幣。
"""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path

from .parse import clean, num, parse_date

_D = "https://data.gov.tw/dataset"
SOURCES = {
    "fx_cbc": {"name": "中央銀行｜銀行間市場新臺幣對美元收盤匯率", "dataset": f"{_D}/7232",
               "url": "https://cpx.cbc.gov.tw/api/OpenData/FTDOpenData_Day"},
    "fx_taifex": {"name": "臺灣期貨交易所｜每日外幣參考匯率", "dataset": f"{_D}/11339",
                  "url": "https://www.taifex.com.tw/data_gov/taifex_open_data.asp?data_name=DailyForeignExchangeRates"},
}
LOW, HIGH = 20, 45      # 1983 年以來都在這個範圍附近。超出就是欄位變了，寧可不要


def _rows(pairs) -> dict[str, float]:
    out = {}
    for day, rate in pairs:
        d, v = parse_date(str(day or "")), num(str(rate or ""))
        if d and v and LOW < v < HIGH:
            out[d.isoformat()] = round(v, 4)
    if not out:
        raise ValueError("沒有讀到匯率，官方檔案的格式可能改了")
    return out


def parse_cbc(text: str) -> dict[str, float]:
    return _rows((r.get("日期"), r.get("NTD_USD") or r.get("NTD/USD")) for r in json.loads(text))


def parse_taifex(text: str) -> dict[str, float]:
    """欄位名稱是「美元／新台幣」。還有「歐元／美元」這種，所以要用美元開頭的那一欄"""
    rows = [[clean(c) for c in r] for r in csv.reader(io.StringIO(text))]
    at = next((i for i, r in enumerate(rows) if any("日期" in c for c in r)), None)
    if at is None:
        raise ValueError("找不到表頭")
    head = rows[at]
    day = next(i for i, c in enumerate(head) if "日期" in c)
    usd = next((i for i, c in enumerate(head) if c.startswith("美元") and c.replace("臺", "台").endswith("新台幣")), None)
    if usd is None:
        raise ValueError(f"找不到美元兌新台幣的欄位：{head}")
    return _rows((r[day], r[usd]) for r in rows[at + 1:] if len(r) > max(day, usd))


def save(data_dir: Path, cbc: dict | None, taifex: dict | None) -> None:
    """跟存過的合在一起。兩邊都沒抓到就不動原本的檔案"""
    if not cbc and not taifex:
        return
    path = data_dir / "fx.json"
    old = dict(json.loads(path.read_text(encoding="utf-8"))["rows"]) if path.exists() else {}
    rows = sorted((old | (taifex or {}) | (cbc or {})).items())
    path.write_text(json.dumps({"pair": "USD/TWD", "rows": rows}, separators=(",", ":")), encoding="utf-8")
