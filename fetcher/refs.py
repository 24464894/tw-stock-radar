"""除權息參考價：每次除權息前一天的收盤價和交易所算出來的參考價，給線圖的「還原股價」用。寫成 refs.json：

  {"since": {"TWSE": "2026-11-16", "TPEx": …},        從這天起每次除權息都有登記
   "rows": {"2105": [["2026-06-17", 33.95, 32.15, "息"], …]}}   日期、前一天收盤、參考價、種類

兩份開放資料都只給最近幾天，所以每晚存下來，只增不減：
  - 上櫃：「除權除息計算結果表」直接有參考價。
  - 上市：開放資料只有「除權除息預告表」，用裡面的股利和現金增資條件，照交易所的公式算：
        參考價 = (前一天收盤 − 現金股利 + 現金增資配股率 × 認購價) ÷ (1 + 無償配股率 + 現金增資配股率)
    股利或認購價還沒公告的先不寫。網頁遇到查不到參考價的除權息，還原股價就只畫到那一天。
減資和分割沒有開放資料，這裡沒有；接了 FinMind 的人由瀏覽器自己查。

補以前的日子（只收官方 OpenAPI 的每日存檔，見 backfill.py 的說明）：
  python -m fetcher.refs --archive <tw-market-opendata-daily 資料夾>
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

from .parse import CODE_RE, clean, num, parse_date, pick, read_table

SOURCE = {"name": "證券櫃檯買賣中心｜上櫃股票除權除息計算結果表", "dataset": "https://data.gov.tw/dataset/11633",
          "url": "https://www.tpex.org.tw/web/stock/exright/dailyquo/exDailyQ_result.php?l=zh-tw&o=data"}
FILE = "refs.json"


def _kind(text: str) -> str:
    return ("權" if "權" in text else "") + ("息" if "息" in text else "")


def parse_results(text: str) -> dict[tuple[str, str], list]:
    """上櫃除權除息計算結果表 → {(代號, 日期): [日期, 前一天收盤, 參考價, 種類]}。沒有人除權息的日子是空的，不是錯誤"""
    try:
        rows = read_table(text, ("代號", "證券代號", "股票代號"))
    except ValueError:
        if "除權" in text and len(text) < 600:
            return {}
        raise
    out = {}
    for r in rows:
        code, day = clean(pick(r, "代號", "證券代號", "股票代號")), parse_date(pick(r, "除權息日期", "資料日期"))
        before, after = num(pick(r, "除權息前收盤價")), num(pick(r, "除權息參考價"))
        if CODE_RE.match(code) and day and before and after:
            out[(code, day.isoformat())] = [day.isoformat(), before, after, _kind(clean(pick(r, "權或息", "權/息")))]
    return out


def reference(before: float, e: dict) -> float | None:
    """預告表的一筆 → 參考價，算到小數第二位、後面捨去（跟交易所一樣）。條件還沒公告就是 None"""
    kind, cash, free, paid = e["type"], e.get("cash") or 0, e.get("stock") or 0, e.get("sub") or 0
    price = e.get("sub_price")
    if ("息" in kind and not cash) or ("權" in kind and not (free or paid)) or (paid and not price):
        return None
    after = (before - cash + paid * (price or 0)) / (1 + free + paid)
    return math.floor(after * 100 + 1e-6) / 100 if after > 0 else None


def from_forecast(bars: list, e: dict) -> list | None:
    """上市：那天真的除權息了才算。官方漲跌要是「不跟前一天比」（記成 None，或收盤剛好一樣時是 0），不然就是改期或取消了"""
    i = next((k for k, b in enumerate(bars) if b[0] >= e["date"]), None)
    if not i:                                         # 還沒到，或我們沒有前一天的收盤價
        return None
    prev, bar = bars[i - 1], bars[i]
    change = bar[6] if len(bar) > 6 else None
    if change and abs(bar[4] - change - prev[4]) <= max(0.011, prev[4] * 0.003):
        return None
    after = reference(prev[4], e)
    return after and [e["date"], prev[4], after, _kind(e["type"])]


def read(data_dir: Path) -> dict:
    p = Path(data_dir) / FILE
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"since": {}, "rows": {}}


def update(store, forecast: list[dict], results: dict | None, today: str) -> dict:
    """把新的除權息加進去，寫回 refs.json。forecast 是 events.json 的除權息，results 是上櫃的計算結果（沒抓到是 None）"""
    doc = read(store.dir)
    rows = {code: {r[0]: r for r in rs} for code, rs in doc["rows"].items()}
    # 預告表隔幾天才會拿掉，所以少抓一兩晚不會漏；開始的那天由第一次存的時候決定
    since = {m: doc["since"].get(m, today) for m in ("TWSE", "TPEx")}
    have = {p.stem for p in store.daily.glob("*.json")} | set(store._cache)
    for (code, day), row in (results or {}).items():
        if code in have:
            rows.setdefault(code, {})[day] = row
    for e in forecast:
        code = e["code"]
        if e["date"] in rows.get(code, {}) or code not in have:
            continue
        stock = store.load(code)
        if stock["market"] == "TWSE" and (row := from_forecast(stock["bars"], e)):
            rows.setdefault(code, {})[e["date"]] = row
    doc = {"since": since, "rows": {c: [rows[c][d] for d in sorted(rows[c])] for c in sorted(rows)}}
    (store.dir / FILE).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return doc


# ---------- 補以前的日子 ----------
def read_archive(root: Path) -> tuple[list[dict], dict, str]:
    """官方 OpenAPI 除權息檔案的每日存檔 → (上市預告, 上櫃結果, 存檔第一天)。同一次除權息以最後看到的為準"""
    days = sorted(p for p in (root / "observations").iterdir() if p.is_dir())
    forecast, results = {}, {}
    for day in days:
        for kind in ("TWSE-TWT48U_ALL", "TPEx-exright_daily"):
            for f in sorted((day / kind).glob("*.json")):
                if f.name.endswith(".meta.json"):
                    continue
                meta = json.loads(f.with_name(f.name.replace(".json", ".meta.json")).read_text(encoding="utf-8"))
                if meta["source"] != kind or meta["license"] != "https://data.gov.tw/license":
                    raise ValueError(f"{f}: 不是預期的開放資料")
                for r in json.loads(f.read_text(encoding="utf-8")):
                    d = parse_date(r["Date"])
                    code = str(r.get("Code") or r.get("SecuritiesCompanyCode") or "").strip()
                    if not d or not CODE_RE.match(code):
                        continue
                    iso, n = d.isoformat(), lambda k, r=r: num(r.get(k)) or None
                    if kind == "TWSE-TWT48U_ALL":
                        forecast[(code, iso)] = {"code": code, "date": iso, "type": _kind(r["Exdividend"]), "cash": n("CashDividend"),
                                                 "stock": n("StockDividendRatio"), "sub": n("SubscriptionRatio"), "sub_price": n("SubscriptionPricePerShare")}
                    elif n("ClosePriceBeforeExRightsDiviend") and n("ExRightsDiviendQuote"):
                        results[(code, iso)] = [iso, n("ClosePriceBeforeExRightsDiviend"), n("ExRightsDiviendQuote"), _kind(r["ExRightsDiviend"])]
    return list(forecast.values()), results, days[0].name


def main(argv: list[str] | None = None) -> None:
    from .fetch_daily import ROOT
    from .store import Store
    ap = argparse.ArgumentParser(description="用官方開放資料的每日存檔補除權息參考價")
    ap.add_argument("--archive", type=Path, required=True)
    ap.add_argument("--data-dir", type=Path, default=ROOT / "site" / "data")
    args = ap.parse_args(argv)
    forecast, results, first = read_archive(args.archive)
    before = read(args.data_dir)["since"]
    doc = update(Store(args.data_dir), forecast, results, first)
    print(f"{len(doc['rows'])} 檔、{sum(map(len, doc['rows'].values()))} 次除權息，從 {before or doc['since']} 起")


if __name__ == "__main__":
    main()
