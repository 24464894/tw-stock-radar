"""用「官方開放資料的每日存檔」補歷史 (backfill from archived open-data snapshots).

政府資料開放平臺的行情檔每天只給當天，但資料一釋出就適用「政府資料開放授權條款-第1版」：
不限目的、不可撤回、可再轉授權，只要標示出處。所以別人當天存下來的官方開放資料檔，
可以合法拿來補自己還沒開始抓之前的日子。這支程式只讀這種存檔，**不抓證交所 / 櫃買網站的
歷史查詢頁**（那些頁面不在開放授權範圍內，需要書面同意）。

存檔來源（先自己 git clone 下來，再把資料夾路徑傳進來）：
  --archive   https://github.com/88jiayu/tw-chip-open-data          行情、融資融券、上櫃三大法人（主要來源）
  --raw       https://github.com/johnsophia-hub/tw-market-opendata-daily  官方原始檔（補漏、官方漲跌、股票名稱）
  --twse-raw  https://github.com/isdnhinet/twse-data                上市原始檔（補漏、官方漲跌）
  --twse-long https://github.com/mayfish/Dashboard                  上市原始檔，存得最久 (data/STOCK_DAY_ALL)

用法：
  python -m fetcher.backfill --archive DIR [--raw DIR] [--twse-raw DIR] [--twse-long DIR]

原則：
  - 已經有的日子不覆蓋（我們自己直接從官方抓的優先）。
  - 每個檔案先驗 checksum，不符就停下來。
  - 沒有 checksum 的存檔 (--twse-raw、--twse-long)，每個檔案都要符合官方 OpenAPI 的欄位和寫法才收，
    免得混進從證交所網頁抓的檔案。
  - 存檔都沒有的日子就留空，不推算、不拿非開放授權的資料補。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

from .fetch_daily import ROOT, write_outputs
from .parse import CODE_RE, num, parse_date
from .store import Store

OPEN_SOURCES = {
    "price_twse": "twse_openapi_stock_day_all",
    "price_tpex": "tpex_openapi_quotes",
    "margin_twse": "twse_openapi_mi_margn",
    "margin_tpex": "tpex_openapi_margin_balance",
    "inst_tpex": "tpex_openapi_3insti_daily",
}
ARCHIVES = [
    {"name": "88jiayu/tw-chip-open-data", "url": "https://github.com/88jiayu/tw-chip-open-data"},
    {"name": "johnsophia-hub/tw-market-opendata-daily", "url": "https://github.com/johnsophia-hub/tw-market-opendata-daily"},
    {"name": "isdnhinet/twse-data", "url": "https://github.com/isdnhinet/twse-data"},
    {"name": "mayfish/Dashboard", "url": "https://github.com/mayfish/Dashboard"},
]
# 上市從這天開始每個交易日都有存檔。更早的 (2025-11-25 起) 缺十幾天，補進來線圖會到處斷開，所以不收。
TWSE_FROM = "2026-01-26"
# 證交所 OpenAPI (STOCK_DAY_ALL) 的欄位；從網頁下載的版本欄位一樣，但漲跌會寫成 X0.00 或 +1.00，不是四位小數
TWSE_KEYS = ("Date", "Code", "Name", "TradeVolume", "TradeValue", "OpeningPrice", "HighestPrice", "LowestPrice", "ClosingPrice", "Change", "Transaction")
TWSE_CHANGE = re.compile(r"-?\d+\.\d{4}|")
RECENT_DAYS = 10  # 我們還沒有的代號，最近幾個交易日有出現才新增（避免加進已下市的）


def _digest(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def read_archive_day(path: Path, kind: str) -> tuple[str, dict]:
    """讀 tw-chip-open-data 的一天，驗證授權標記、來源與 checksum。"""
    doc = json.loads(path.read_text(encoding="utf-8"))
    if doc.get("license") != "open" or doc.get("source") != OPEN_SOURCES[kind] or doc.get("kind") != kind:
        raise ValueError(f"{path}: 不是預期的開放資料來源")
    # 存檔第一天 (2026-07-27) 的 checksum 只涵蓋 rows，之後才加上來源和授權別
    full = _digest({"rows": doc["rows"], "source": doc["source"], "license": doc["license"]})
    if doc["checksum"] not in (full, _digest(doc["rows"])):
        raise ValueError(f"{path}: checksum 不符")
    if doc["trade_date"] != path.stem:
        raise ValueError(f"{path}: 檔名跟交易日不同")
    fields = doc["fields"]
    return doc["trade_date"], {code: dict(zip(fields, vals)) for code, vals in doc["rows"].items() if CODE_RE.match(code)}


def read_raw_quotes(rows: list[dict], market: str) -> tuple[str, dict]:
    """官方 OpenAPI 原始 JSON → {代號: 行情}。沒成交（價格空白或 0）的略過。"""
    days = {str(r.get("Date")) for r in rows}
    if len(days) != 1:
        raise ValueError(f"日期不一致：{sorted(days)[:3]}")
    day = parse_date(days.pop()).isoformat()
    keys = (
        ("Code", "Name", "OpeningPrice", "HighestPrice", "LowestPrice", "ClosingPrice", "TradeVolume")
        if market == "TWSE"
        else ("SecuritiesCompanyCode", "CompanyName", "Open", "High", "Low", "Close", "TradingShares")
    )
    out = {}
    for r in rows:
        code, name = str(r[keys[0]]).strip(), str(r[keys[1]]).strip()
        o, h, lo, c, vol = (num(str(r[k])) for k in keys[2:])
        if not CODE_RE.match(code) or not all((o, h, lo, c)):
            continue
        out[code] = {"name": name, "open": o, "high": h, "low": lo, "close": c, "volume_shares": vol or 0,
                     "change": num(str(r.get("Change", "")))}
    return day, out


def from_openapi(rows: list[dict]) -> bool:
    """是不是證交所 OpenAPI 的檔案（開放資料），而不是從網頁下載的版本。"""
    return bool(rows) and all(tuple(r) == TWSE_KEYS and TWSE_CHANGE.fullmatch(r["Change"]) for r in rows)


def load_raw(raw: Path | None, twse_raw: Path | None, twse_long: Path | None = None) -> dict[str, dict[str, dict]]:
    """{市場: {交易日: {代號: 行情}}}，來自官方原始檔。"""
    out: dict[str, dict[str, dict]] = {"TWSE": {}, "TPEx": {}}
    for folder in (twse_long and twse_long / "data" / "STOCK_DAY_ALL", twse_raw and twse_raw / "data" / "dayall"):
        for f in sorted(folder.glob("2*.json")) if folder else ():
            blob = json.loads(f.read_text(encoding="utf-8"))
            if f.stem.replace("-", "") < TWSE_FROM.replace("-", "") or not from_openapi(blob):
                continue
            day, rows = read_raw_quotes(blob, "TWSE")
            if day.replace("-", "") != f.stem.replace("-", ""):
                raise ValueError(f"{f}: 檔名跟交易日不同")
            out["TWSE"].setdefault(day, rows)
    if raw:
        for market, folder in (("TWSE", "TWSE-STOCK_DAY_ALL"), ("TPEx", "TPEx-mainboard_quotes")):
            for f in sorted((raw / "snapshots").glob(f"*/{folder}/*.json")):
                if f.name.endswith(".meta.json"):
                    continue
                blob = f.read_bytes()
                if hashlib.sha256(blob).hexdigest() != f.stem:
                    raise ValueError(f"{f}: SHA-256 不符")
                day, rows = read_raw_quotes(json.loads(blob), market)
                out[market][day] = rows
    return out


def run(data_dir: Path, archive: Path, raw: Path | None = None, twse_raw: Path | None = None, twse_long: Path | None = None) -> dict:
    store = Store(data_dir)
    raw_quotes = load_raw(raw, twse_raw, twse_long)
    known = set(store.codes())
    own = {kind: _own_days(store, kind) for kind in ("bars", "insti", "margin")}
    base = archive / "data" / "official"

    # 1) 行情：主要存檔優先，缺的日子用官方原始檔補
    prices: dict[str, dict[str, dict]] = {}
    names: dict[str, str] = {}
    for market, kind in (("TWSE", "price_twse"), ("TPEx", "price_tpex")):
        days = dict(read_archive_day(f, kind) for f in sorted((base / kind).glob("*.json")))
        for day, rows in raw_quotes[market].items():
            days.setdefault(day, rows)
        prices[market] = dict(sorted(days.items()))
        recent = list(prices[market])[-RECENT_DAYS:]
        for day in sorted(raw_quotes[market]):
            for code, r in raw_quotes[market][day].items():
                if day in recent:
                    names[code] = r["name"]

    all_days = sorted(set(prices["TWSE"]) | set(prices["TPEx"]))
    since = {m: min(days) for m, days in prices.items() if days}
    # 缺的日子：從那個市場的第一天算起，之前是「還沒開始」，不是缺
    store.gaps = gaps = {m: [d for d in all_days if d not in prices[m] and d >= since.get(m, "")] for m in prices}
    added = 0
    skipped_codes = set()
    for market, days in prices.items():
        for day, rows in days.items():
            for code, r in rows.items():
                if code not in known and code not in names:
                    skipped_codes.add(code)
                    continue
                if day in own["bars"].get(code, ()):
                    continue
                doc = store.load(code)
                official = raw_quotes[market].get(day, {}).get(code, {})
                store.put_bar(
                    {
                        "code": code,
                        "name": doc["name"] or names.get(code, ""),
                        "open": num(str(r["open"])),
                        "high": num(str(r["high"])),
                        "low": num(str(r["low"])),
                        "close": num(str(r["close"])),
                        "volume": r["volume_shares"],
                        "change": official.get("change"),
                    },
                    day,
                    doc["market"] or market,  # 上櫃轉上市的代號不變，歷史接在一起
                )
                added += 1

    # 2) 上櫃三大法人
    for f in sorted((base / "inst_tpex").glob("*.json")):
        day, rows = read_archive_day(f, "inst_tpex")
        for code, r in rows.items():
            if _has_bar(store, code, day) and day not in own["insti"].get(code, ()):
                store.put_insti(
                    {"code": code, "foreign": r["foreign_net"], "trust": r["trust_net"], "dealer": r["dealer_net"], "total": r["total_net"]}, day
                )

    # 3) 融資融券：存檔只有餘額，「前日餘額」取前一個交易日的檔；中間缺一天就留空
    for market, kind in (("TWSE", "margin_twse"), ("TPEx", "margin_tpex")):
        days = dict(read_archive_day(f, kind) for f in sorted((base / kind).glob("*.json")))
        for day in sorted(days):
            i = all_days.index(day) if day in all_days else -1
            prev = days.get(all_days[i - 1], {}) if i > 0 else {}
            for code, r in days[day].items():
                if not _has_bar(store, code, day) or day in own["margin"].get(code, ()):
                    continue
                p = prev.get(code, {})
                store.put_margin(
                    {
                        "code": code,
                        "margin": r["margin_balance_lots"],
                        "margin_prev": p.get("margin_balance_lots"),
                        "short": r["short_balance_lots"],
                        "short_prev": p.get("short_balance_lots"),
                    },
                    day,
                )
    store.save_all()
    return {
        "first_date": all_days[0],
        "since": since,
        "last_date": all_days[-1],
        "bars_added": added,
        "codes_skipped": sorted(skipped_codes),  # 期間內出現過、但最近已不在行情表（多半已下市）
        "gaps": gaps,
        "archives": ARCHIVES,
    }


def _own_days(store: Store, field: str) -> dict[str, set]:
    return {code: {r[0] for r in store.load(code)[field]} for code in store.codes()}


def _has_bar(store: Store, code: str, day: str) -> bool:
    return code in store._cache and any(b[0] == day for b in store._cache[code]["bars"])


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="用官方開放資料的每日存檔補歷史")
    ap.add_argument("--data-dir", default=str(ROOT / "site" / "data"))
    ap.add_argument("--archive", required=True, type=Path, help="tw-chip-open-data 的資料夾")
    ap.add_argument("--raw", type=Path, help="tw-market-opendata-daily 的資料夾")
    ap.add_argument("--twse-raw", type=Path, help="twse-data 的資料夾")
    ap.add_argument("--twse-long", type=Path, help="mayfish/Dashboard 的資料夾")
    args = ap.parse_args(argv)
    data_dir = Path(args.data_dir)
    info = run(data_dir, args.archive, args.raw, args.twse_raw, args.twse_long)
    print(json.dumps({**info, "codes_skipped": len(info["codes_skipped"])}, ensure_ascii=False, indent=1))
    # 先寫缺了哪幾天，全市場統計要用；每日更新會保留這個欄位
    meta_path = data_dir / "meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    meta["backfill"] = info
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    write_outputs(data_dir, None)


if __name__ == "__main__":
    main()
