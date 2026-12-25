"""把每天整理好的 IEX 成交（tops.c 的輸出）做成網站讀的檔案。

    python -m fetcher.iex.build 輸出資料夾 20261218.tsv 20261221.tsv ...    （同一個資料夾要有 20261218.bars）

IEX 只占全美成交量的一小部分，冷門股可能一整天沒有成交，所以只留下每天都有價格、IEX 成交值中位數夠大的股票。
"""
import json
import statistics
import sys
from pathlib import Path

MIN_AMOUNT = 50_000          # IEX 一天的成交值中位數（美元）
INTRADAY = 300               # 30 分 K 只做 IEX 成交值最大的幾檔
JUMP = 3                     # 前後兩天收盤差三倍以上，多半是拆股或併股。IEX 的檔案沒有拆股資料，先不放
TEST = {"ZVZZT", "ZWZZT", "ZXZZT", "ZIEXT", "ZEXIT", "ZXIET", "ZTEST", "ZBZX", "ZJZZT", "ZVV", "ZTST"}    # 交易所測試用的代號


def price(v):
    p = int(v) / 1e4
    return round(p, 2 if p >= 1 else 4)


def read_day(path: Path) -> dict:
    lines = path.read_text(encoding="utf-8").splitlines()
    if "#complete=1 " not in lines[0]:
        raise ValueError(f"{path.name}: 檔案沒讀完，不能用")
    names = lines[1].split("\t")
    rows = (dict(zip(names, x.split("\t"))) for x in lines[2:])
    return {r["symbol"]: r for r in rows if int(r["close"]) > 0 and r["symbol"] not in TEST}


def build(paths: list[Path], names: dict) -> tuple[dict, dict]:
    paths = sorted(paths)
    days = [read_day(p) for p in paths]
    dates = [f"{p.stem[:4]}-{p.stem[4:6]}-{p.stem[6:8]}" for p in paths]
    stocks = []
    for code in sorted(set.intersection(*(set(d) for d in days))):
        amount = statistics.median(float(d[code]["amount"]) / 1e4 for d in days)
        if amount < MIN_AMOUNT:
            continue
        bars = [[*(price(d[code][k]) for k in ("open", "high", "low", "close")), int(d[code]["volume"])] for d in days]
        if any(max(a[3], b[3]) >= JUMP * min(a[3], b[3]) for a, b in zip(bars, bars[1:])):
            print(f"疑似拆股，先不放：{code}")
            continue
        stocks.append({"code": code, "name": names.get(code, ""), "amt": round(amount), "bars": bars})
    top = {s["code"] for s in sorted(stocks, key=lambda s: -s["amt"])[:INTRADAY]}
    m30 = {c: [] for c in sorted(top)}
    for i, p in enumerate(paths):
        for line in p.with_suffix(".bars").read_text(encoding="utf-8").splitlines():
            code, k, o, h, low, c, v = line.split("\t")
            if code in top:
                m30[code].append([i, int(k), price(o), price(h), price(low), price(c), int(v)])
    for rows in m30.values():
        rows.sort(key=lambda r: (r[0], r[1]))
    seen = len(set.union(*(set(d) for d in days)))
    return {"days": dates, "seen": seen, "stocks": stocks}, {"days": dates, "stocks": m30}


def main(argv: list[str]) -> None:
    out = Path(argv[0])
    names = json.loads((Path(__file__).parent / "names.json").read_text(encoding="utf-8"))
    daily, m30 = build([Path(p) for p in argv[1:]], names)
    out.mkdir(parents=True, exist_ok=True)
    for name, doc in (("daily.json", daily), ("m30.json", m30)):
        (out / name).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(daily['stocks'])} of {daily['seen']} symbols, {daily['days'][0]}..{daily['days'][-1]}")


if __name__ == "__main__":
    main(sys.argv[1:])
