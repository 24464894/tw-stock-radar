"""產生瀏覽器測試用的假資料：固定亂數、固定日期，每次跑都一樣。跟網站真正的資料同樣格式，欄位也都有。

    python -m tests.browser.make_data tests/browser/.data
"""

from __future__ import annotations

import json
import math
import random
import sys
from datetime import date, timedelta
from pathlib import Path

from fetcher import adjusted, bundle, recap
from fetcher.demo import trading_days
from fetcher.fetch_daily import write_outputs
from fetcher.iex.build import index
from fetcher.store import Store

LAST = date(2026, 12, 23)
INDUSTRIES = ["半導體業", "電子零組件業", "金融保險業", "航運業", "生技醫療業"]
NAMED = {"0050": ("測試五十", "TWSE"), "2330": ("測試積電", "TWSE"), "2317": ("測試海", "TWSE"), "6488": ("測試晶", "TPEx")}


def us(out: Path, rng: random.Random) -> None:
    """美股試用頁：130 檔、5 天，前 3 檔有 30 分 K。"""
    out.mkdir(exist_ok=True)
    days, stocks, m30 = ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"], [], {}
    for i, code in enumerate(["NVDA", "TSM", "BRK.B", *(f"T{i:03d}" for i in range(127))]):
        p, bars = rng.uniform(5, 400), []
        for _ in days:
            o, p = p, max(1.0, p * (1 + rng.gauss(0, 0.02)))
            bars.append([round(o, 2), round(max(o, p) * 1.01, 2), round(min(o, p) * 0.99, 2), round(p, 2), rng.randint(1000, 900000)])
        stocks.append({"code": code, "name": {"NVDA": "測試輝", "TSM": "測試積 ADR"}.get(code, ""), "amt": rng.randint(50_000, 90_000_000), "bars": bars})
        if i == 1:
            stocks[-1]["splits"] = [[2, 10, "https://www.sec.gov/Archives/edgar/data/1/a-index.htm"]]
        if i == 2:
            stocks[-1]["jumps"] = [[3, 1.8]]
        if i < 3:
            m30[code] = [[d, k, *bars[d]] for d in range(5) for k in range(13)]
    daily = {"days": days, "seen": 9000, "stocks": sorted(stocks, key=lambda s: s["code"])}
    (out / "daily.json").write_text(json.dumps(daily, ensure_ascii=False), encoding="utf-8")
    (out / "index.json").write_text(json.dumps(index(daily), ensure_ascii=False), encoding="utf-8")
    (out / "m30.json").write_text(json.dumps({"days": days, "stocks": m30}), encoding="utf-8")
    # 財報：NVDA 10 季、3 年，每季營收 100 億起、每季多 5%，每年一月底那季是推算的。其他檔沒有
    ends = ["2024-07-28", "2024-10-27", "2025-01-26", "2025-04-27", "2025-07-27", "2025-10-26", "2026-01-25", "2026-04-26", "2026-07-26", "2026-10-25"]
    q = [[e, r := round(1e10 * 1.05 ** i), round(r * 0.7), round(r * 0.5), round(r * 0.4), round(r * 0.4 / 5e9, 2), round(3e10 + i * 1e9), *([1] if i % 4 == 2 else [])] for i, e in enumerate(ends)]
    y = [[e, 4 * 10**10 * k, None, 2 * 10**10 * k, 10**10 * k, 2.0 * k, 3 * 10**10] for k, e in ((1, "2024-01-28"), (2, "2025-01-26"), (3, "2026-01-25"))]
    (out / "fin").mkdir(exist_ok=True)
    (out / "fin/NVDA.json").write_text(json.dumps({"code": "NVDA", "cik": 1045810, "date": "2026-12-20", "q": q, "y": y}), encoding="utf-8")


# 不要用 0056：它在預設的自選裡，別的測試會多算一檔。
# ETF 專區：官方資料 (etf.json) 的類型、指數、配息規定，跟一天大約漲跌多少
ETFS = {"0050": ("測試五十", "TWSE", "AH11", "臺灣50指數", "半年配", 0), "00878": ("測試高股息", "TWSE", "AH11", "測試高股息指數", "季配", 0.004),
        "00631L": ("測試五十正2", "TWSE", "AH13", "臺灣50指數", "不配息", 0.02), "00679B": ("測試美債20年", "TPEx", "AH22", None, "季配", 0.003), "00980A": ("主動測試優選", "TWSE", "AL11", None, None, 0.01)}


def etfs(data_dir: Path, store: Store, days: list[str]) -> None:
    """亂數另外開一組，其他股票的假資料才不會跟著變。00980A 還沒有官方資料。"""
    rng, rows = random.Random(5), {}
    for k, (code, (name, market, kind, index_name, pay, move)) in enumerate(ETFS.items()):
        doc = store.load(code)
        if move:
            doc.update(name=name, market=market, bars=[], insti=[], margin=[], holders=[["2026-12-11", 40.0, 30.0, 12.0, 9000 * k], ["2026-12-18", 41.0, 31.0, 11.5, 9100 * k]])
            price, prev = 20.0 + 9 * k, None
            for day in days:
                o, price = round(price, 2), price * (1 + rng.gauss(0, move))
                c = round(price, 2)
                doc["bars"].append([day, o, round(max(o, c) * 1.002, 2), round(min(o, c) * 0.998, 2), c, 30000 - 5000 * k, 0.0 if prev is None else round(c - prev, 2)])
                prev = c
        if code == "00980A":
            continue
        day, close = days[-2], doc["bars"][-2][4]
        nav = round(close / (1 + 0.002 * (k - 1)), 2)
        rows[code] = {"id": str(10000000 + k), "type": kind, "full": f"{name}證券投資信託基金", "co": "測試投信", "index": index_name, "cur": None, "nav": [day, nav, round((close / nav - 1) * 100, 2)], "size": ["2026-11-30", 5000 - 1200 * k],
                      "fee": ["2026-11", round(0.32 + 0.2 * k, 2), round(0.04 + 0.02 * k, 3)], "pay": pay, "start": "2010-06-30", "div": [] if pay == "不配息" else [["2026-10-20", "2026-11-13", round(0.5 + 0.1 * k, 2)]]}
    (data_dir / "etf.json").write_text(json.dumps({"updated": "2026-12-23", "rows": rows}, ensure_ascii=False), encoding="utf-8")


def codes() -> list[tuple[str, str, str]]:
    out = [(c, n, m) for c, (n, m) in NAMED.items()]
    # 市場寬度要 100 檔以上才會算，所以做 120 檔
    out += [(str(1101 + i), f"測試股{i + 1:03d}", "TPEx" if i % 3 == 0 else "TWSE") for i in range(120)]
    return sorted(out)


def generate(data_dir: Path, n_days: int = 130, seed: int = 11) -> None:
    rng = random.Random(seed)
    data_dir.mkdir(parents=True, exist_ok=True)
    days = trading_days(n_days, LAST)
    store, profile = Store(data_dir), {}
    for k, (code, name, market) in enumerate(codes()):
        doc = store.load(code)
        doc.update(name=name, market=market, bars=[], insti=[], margin=[])
        price, drift = rng.uniform(20, 600), rng.uniform(-0.001, 0.0015)
        margin, short, vol0 = rng.randint(2000, 20000), rng.randint(50, 1500), rng.randint(800, 30000)
        prev = None
        for i, day in enumerate(days):
            o = price * (1 + rng.gauss(0, 0.005))
            c = max(5.0, o * (1 + drift + 0.004 * math.sin(i / 9 + k) + rng.gauss(0, 0.013)))
            hi, lo = max(o, c) * (1 + abs(rng.gauss(0, 0.004))), min(o, c) * (1 - abs(rng.gauss(0, 0.004)))
            vol = max(1, int(vol0 * rng.lognormvariate(0, 0.4)))
            o, hi, lo, c = (round(v, 2) for v in (o, hi, lo, c))
            doc["bars"].append([day, o, hi, lo, c, vol, 0.0 if prev is None else round(c - prev, 2)])
            if market == "TPEx":
                f, t, d = (int(rng.gauss(0, vol * s)) for s in (0.08, 0.03, 0.02))
                doc["insti"].append([day, f, t, d, f + t + d])
            pm, ps = margin, short
            margin, short = max(200, margin + int(rng.gauss(0, margin * 0.01))), max(0, short + int(rng.gauss(0, 20)))
            doc["margin"].append([day, margin, pm, short, ps])
            price = prev = c
        if code != "0050":
            profile[code] = {"ind": INDUSTRIES[k % len(INDUSTRIES)], "shares": rng.randint(2, 900) * 10_000_000}
            pe = None if k % 11 == 0 else round(rng.uniform(8, 40), 2)
            doc["val"] = [[days[-1], pe, round(rng.uniform(0, 6), 2), round(rng.uniform(0.7, 6), 2)]]
            doc["rev"] = [["2026-11", rng.randint(200_000, 9_000_000), *(round(rng.uniform(-30, 45), 2) for _ in range(3))]]
            doc["fin"] = [["2026Q3", rng.randint(10**6, 10**8), rng.randint(10**4, 10**7), rng.randint(10**4, 10**7), round(rng.uniform(-1, 30), 2), *(None if profile[code]["ind"] == "金融保險業" else round(rng.uniform(1, 45), 2) for _ in range(3))]]
        a = round(rng.uniform(10, 80), 2)
        doc["holders"] = [["2026-12-11", round(a + 8, 2), a, 12.0, 50000], ["2026-12-18", round(a + 8.2, 2), round(a + rng.uniform(-1, 1), 2), 11.7, 50200]]
        if market == "TPEx":
            doc["sbl"] = [[days[-1], 900 + k, 850]]
    write = lambda name, v: (data_dir / name).write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")  # noqa: E731
    write("profile.json", profile)
    write("index.json", [[d, 0, 0, 0, 27000 + 10 * i] for i, d in enumerate(days[-20:])])
    write("events.json", {
        "exdiv": [{"code": "2330", "name": "測試積電", "date": "2026-12-28", "type": "息", "cash": 6.0, "stock": None}, {"code": "1102", "name": "測試股002", "date": "2027-01-06", "type": "權息", "cash": 1.0, "stock": 0.05}],
        "pay": [{"code": "2330", "date": "2026-12-28", "pay": "2027-01-20"}],
        "disposal": [{"code": "1105", "name": "測試股005", "from": "2026-12-20", "to": "2027-01-05", "reason": "連續三次"}],
        "agm": [{"code": "2317", "name": "測試海", "date": "2027-01-20", "type": "臨時會", "elect": True}]})
    write("refs.json", {"since": {"TWSE": days[0], "TPEx": days[0]}, "rows": {}})
    write("news.json", [{"code": "2330", "name": "測試積電", "date": "2026-12-23", "time": "18:05", "title": "公告本公司董事會決議股利"}, {"code": "1101", "name": "測試股001", "date": "2026-12-23", "time": "17:30", "title": "公告本公司取得設備"},
                        {"code": "2317", "name": "測試海", "date": "2026-12-22", "time": "16:00", "title": "公告本公司法說會"}])
    write("brokers.json", [{"code": "6488", "date": days[-1], "rows": [["甲券商", 900, 100], ["乙券商", 300, 800], ["丙券商", 120, 80]]}])
    etfs(data_dir, store, days)
    store.save_all()
    write_outputs(data_dir, {"twse_quotes": {"ok": True, "rows": 80, "date": days[-1]}, "holders": {"ok": True, "rows": 124, "date": "2026-12-18"}})
    write("names_en.json", {c: f"TEST {c}" for c in [*(c for c, _, _ in codes()), *ETFS]})        # 英文版的公司名稱
    write("history.json", bundle.build(data_dir))
    write("adj.json", adjusted.build(bundle.load(data_dir), json.loads((data_dir / "refs.json").read_text(encoding="utf-8"))))
    write("logos.json", {"own": ["2330", "2317", "NVDA"], "same": {"TSM": "2330"}, "etf": {"測試": "2330"}, "before": ["主動"]})        # 圖在 site/img/logos/
    us(data_dir / "us", rng)
    day0 = date(2008, 1, 2)         # 匯率：每天都有，慢慢往上加一點波動
    write("fx.json", {"pair": "USD/TWD", "rows": [[(day0 + timedelta(d)).isoformat(), round(30 + d / 3000 + math.sin(d / 90), 3)] for d in range((LAST - day0).days + 1) if (day0 + timedelta(d)).weekday() < 5]})
    recap.run(data_dir, past=5)
    meta = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
    write("meta.json", meta | {"generated_at": "2026-12-23T22:35:00+08:00", "backfill": {"since": {"TWSE": days[0], "TPEx": days[0]}}})


if __name__ == "__main__":
    generate(Path(sys.argv[1]))
