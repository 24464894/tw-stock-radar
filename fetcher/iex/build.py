"""把 us-data/ 每天存好的資料，做成美股頁讀的檔案。

    python -m fetcher.iex.build 輸出資料夾 [天數]

IEX 只占全美成交量的一小部分，冷門股可能一整天沒有成交，所以只留下每天都有價格、IEX 成交值中位數夠大的股票。
"""
import csv
import gzip
import json
import statistics
import sys
from pathlib import Path

from fetcher.iex.collect import STORE

DAYS = 5
MIN_AMOUNT = 50_000          # IEX 一天的成交值中位數（美元）
INTRADAY = 300               # 30 分 K 只做 IEX 成交值最大的幾檔
JUMP = 3                     # 前後兩天收盤差三倍以上，多半是拆股或併股。IEX 的檔案沒有拆股資料，先不放
OHLC = ("open", "high", "low", "close")


def latest(count: int, store: Path = STORE) -> list[Path]:
    return sorted(store.glob("daily/*/*.csv.gz"))[-count:]


def read(path: Path) -> list[dict]:
    with gzip.open(path, "rt", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def num(v: str):
    x = float(v)
    return int(x) if x == int(x) else round(x, 2 if x >= 1 else 4)


def build(files: list[Path], names: dict) -> tuple[dict, dict]:
    days = [{r["code"]: r for r in read(p)} for p in files]
    dates = [p.name[:10] for p in files]
    stocks = []
    for code in sorted(set.intersection(*(set(d) for d in days))):
        amount = statistics.median(float(d[code]["amount"]) for d in days)
        if amount < MIN_AMOUNT:
            continue
        bars = [[*(num(d[code][k]) for k in OHLC), int(d[code]["volume"])] for d in days]
        if any(max(a[3], b[3]) >= JUMP * min(a[3], b[3]) for a, b in zip(bars, bars[1:])):
            print(f"疑似拆股，先不放：{code}")
            continue
        stocks.append({"code": code, "name": names.get(code, ""), "amt": round(amount), "bars": bars})
    top = {s["code"] for s in sorted(stocks, key=lambda s: -s["amt"])[:INTRADAY]}
    m30 = {c: [] for c in sorted(top)}
    for i, p in enumerate(files):
        for r in read(p.parents[2] / "m30" / p.parent.name / p.name):
            if r["code"] in top:
                m30[r["code"]].append([i, int(r["slot"]), *(num(r[k]) for k in OHLC), int(r["volume"])])
    m30 = {c: rows for c, rows in m30.items() if rows}
    return {"days": dates, "seen": len(set.union(*(set(d) for d in days))), "stocks": stocks}, {"days": dates, "stocks": m30}


def main(argv: list[str]) -> None:
    out = Path(argv[0])
    names = json.loads((Path(__file__).parent / "names.json").read_text(encoding="utf-8"))
    daily, m30 = build(latest(int(argv[1]) if len(argv) > 1 else DAYS), names)
    out.mkdir(parents=True, exist_ok=True)
    for name, doc in (("daily.json", daily), ("m30.json", m30)):
        (out / name).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(daily['stocks'])} of {daily['seen']} symbols, {daily['days'][0]}..{daily['days'][-1]}")


if __name__ == "__main__":
    main(sys.argv[1:])
