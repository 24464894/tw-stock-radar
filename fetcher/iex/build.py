"""把 us-data/ 每天存好的資料，做成美股頁讀的檔案。

    python -m fetcher.iex.build 輸出資料夾 [天數]

IEX 只占全美成交量的一小部分，冷門股可能一整天沒有成交，所以只留下每天都有價格、IEX 成交值中位數夠大的股票。
"""
import csv
import gzip
import json
import math
import statistics
import sys
from pathlib import Path

from fetcher.iex.collect import STORE

DAYS = 20                    # 日 K 最多放幾天。每多一天，檔案大約多 0.2 MB
HALF_DAYS = 5                # 30 分 K 放幾天
MIN_AMOUNT = 50_000          # IEX 一天的成交值中位數（美元）
INTRADAY = 300               # 30 分 K 只做 IEX 成交值最大的幾檔
JUMP = 1.5                   # 還原拆股之後，前後兩天收盤還差這麼多倍，就在線圖上標「原因不明的大跳動」
OHLC = ("open", "high", "low", "close")


def latest(count: int, store: Path = STORE) -> list[Path]:
    return sorted(store.glob("daily/*/*.csv.gz"))[-count:]


def read(path: Path) -> list[dict]:
    with gzip.open(path, "rt", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def num(v):
    x = float(v)
    return int(x) if x == int(x) else round(x, 2 if x >= 1 else 4)


def factors(dates: list[str], splits: list[dict]) -> list[float]:
    """每一天的價格要除以多少。拆股當天和之後是 1，之前的要還原"""
    return [math.prod(s["factor"] for s in splits if d < s["date"]) for d in dates]


def adjust(bar: list, f: float) -> list:
    """bar：[開, 高, 低, 收, 量]"""
    return bar if f == 1 else [*(num(v / f) for v in bar[:4]), round(bar[4] * f)]


def build(files: list[Path], names: dict, splits: list[dict] = ()) -> tuple[dict, dict]:
    """splits：確認過的拆股（splits.py）。原始檔不改，還原只做在這裡輸出的檔案"""
    days = [{r["code"]: r for r in read(p)} for p in files]
    dates = [p.name[:10] for p in files]
    stocks, scale = [], {}
    for code in sorted(set.intersection(*(set(d) for d in days))):
        amount = statistics.median(float(d[code]["amount"]) for d in days)
        if amount < MIN_AMOUNT:
            continue
        mine = [x for x in splits if x["code"] == code and dates[0] < x["date"] <= dates[-1]]
        scale[code] = factors(dates, mine)
        bars = [adjust([*(num(d[code][k]) for k in OHLC), int(d[code]["volume"])], f) for d, f in zip(days, scale[code])]
        # 從第幾天開始是新價格。那天可能沒有 IEX 資料，所以找第一個不早於它的日子
        done = [[next(i for i, d in enumerate(dates) if d >= x["date"]), x["factor"], x["url"]] for x in mine]
        jumps = [[i, round(b[3] / a[3], 3)] for i, (a, b) in enumerate(zip(bars, bars[1:]), 1) if max(a[3], b[3]) >= JUMP * min(a[3], b[3])]
        stocks.append({"code": code, "name": names.get(code, ""), "amt": round(amount), "bars": bars, **({"splits": done} if done else {}), **({"jumps": jumps} if jumps else {})})
    top = {s["code"] for s in sorted(stocks, key=lambda s: -s["amt"])[:INTRADAY]}
    m30 = {c: [] for c in sorted(top)}
    start = max(0, len(files) - HALF_DAYS)
    for i, p in enumerate(files[start:]):
        for r in read(p.parents[2] / "m30" / p.parent.name / p.name):
            if r["code"] in top:
                m30[r["code"]].append([i, int(r["slot"]), *adjust([*(num(r[k]) for k in OHLC), int(r["volume"])], scale[r["code"]][start + i])])
    m30 = {c: rows for c, rows in m30.items() if rows}
    return {"days": dates, "seen": len(set.union(*(set(d) for d in days))), "stocks": stocks}, {"days": dates[start:], "stocks": m30}


ODD = 3                      # 跟 site/js/us.js 一樣：差三倍以上又原因不明的跳動，漲跌幅不能信


def index(daily: dict, splits: list[dict] = ()) -> dict:
    """搜尋、自選、警示用的小檔案：每檔的名稱、最新價格、當天漲跌 %。漲跌的規則跟 site/js/us.js 的 rows 一樣"""
    out = []
    for s in daily["stocks"]:
        c, n = [b[3] for b in s["bars"]], len(s["bars"])
        odd = any(i == n - 1 and (k >= ODD or k <= 1 / ODD) for i, k in s.get("jumps", ()))
        out.append({"code": s["code"], "name": s["name"], "close": c[-1], "chg_pct": round((c[-1] / c[-2] - 1) * 100, 2) if n > 1 and not odd else None})
    # 我的持股：買進以後拆過股，股數要跟著換算。只有我們開始存資料（2026-12-18）以後的
    have = {s["code"] for s in out}
    return {"date": daily["days"][-1], "stocks": out, "splits": [[x["code"], x["date"], x["factor"]] for x in splits if x["code"] in have]}


def reports(doc: dict, index: dict) -> dict[str, dict]:
    """每檔股票一個財報小檔 (us/fin/代號.json)，打開那一檔才下載。doc 是 fin.py 存的 us-data/fin.json。
    many：同一家公司有好幾種股票（波克夏 A、B 股），每股盈餘對不上股價，不能算本益比。
    split：最後一次季報以後拆過股，申報的每股盈餘還是舊的，也不能算。"""
    have, out = {s["code"] for s in index["stocks"]}, {}
    kinds = {}
    for code, cik in doc["codes"].items():
        kinds.setdefault(cik, []).append(code)
    for code, cik in doc["codes"].items():
        f = doc["firms"].get(str(cik))
        if code not in have or not f:
            continue
        last = f["q"][-1][0] if f["q"] else f["y"][-1][0]
        out[code] = {"code": code, "cik": cik, "date": doc["date"], **f, **({"many": True} if len(kinds[cik]) > 1 else {}),
                     **({"split": True} if any(c == code and d > last for c, d, _ in index["splits"]) else {})}
    return out


def main(argv: list[str]) -> None:
    out = Path(argv[0])
    names = json.loads((Path(__file__).parent / "names.json").read_text(encoding="utf-8"))
    book = STORE / "splits.json"
    splits = json.loads(book.read_text(encoding="utf-8"))["splits"] if book.exists() else []
    daily, m30 = build(latest(int(argv[1]) if len(argv) > 1 else DAYS), names, splits)
    out.mkdir(parents=True, exist_ok=True)
    small = index(daily, splits)
    for name, doc in (("daily.json", daily), ("m30.json", m30), ("index.json", small)):
        (out / name).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    fin = STORE / "fin.json"
    if fin.exists():
        (out / "fin").mkdir(exist_ok=True)
        for code, doc in reports(json.loads(fin.read_text(encoding="utf-8")), small).items():
            (out / "fin" / f"{code}.json").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    print(f"{len(daily['stocks'])} of {daily['seen']} symbols, {daily['days'][0]}..{daily['days'][-1]}")


if __name__ == "__main__":
    main(sys.argv[1:])
