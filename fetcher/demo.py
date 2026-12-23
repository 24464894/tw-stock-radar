"""產生「示範資料」(synthetic demo data)，讓你沒有網路或還沒累積歷史時也能先看網頁長怎樣。

這些數字是亂數產生的，不是真實行情。網頁偵測到 demo 資料時會在最上方顯示警告。

  python -m fetcher.demo            # 寫到 site/demo-data，網址加 ?demo=1 就會讀這份
"""

from __future__ import annotations

import argparse
import random
from datetime import date, timedelta
from pathlib import Path

from .fetch_daily import ROOT, write_outputs
from .store import Store


def trading_days(n: int, end: date) -> list[str]:
    days = []
    d = end
    while len(days) < n:
        if d.weekday() < 5:
            days.append(d.isoformat())
        d -= timedelta(days=1)
    return list(reversed(days))


def generate(data_dir: Path, n_stocks: int = 40, n_days: int = 260, seed: int = 7) -> None:
    rng = random.Random(seed)
    store = Store(data_dir)
    days = trading_days(n_days, date(2026, 12, 23))
    for i in range(n_stocks):
        code = f"D{i + 1:03d}"
        market = "TWSE" if i % 3 else "TPEx"
        doc = store.load(code)
        doc.update(name=f"示範股{i + 1:02d}", market=market, bars=[], insti=[], margin=[])
        price = rng.uniform(15, 600)
        drift = rng.uniform(-0.0008, 0.0012)
        margin = rng.randint(500, 20000)
        short = rng.randint(0, 3000)
        base_vol = rng.randint(300, 30000)
        for day in days:
            o = price * (1 + rng.gauss(0, 0.006))
            c = max(1.0, o * (1 + drift + rng.gauss(0, 0.018)))
            h = max(o, c) * (1 + abs(rng.gauss(0, 0.006)))
            lo = min(o, c) * (1 - abs(rng.gauss(0, 0.006)))
            vol = max(1, int(base_vol * rng.lognormvariate(0, 0.4)))
            r2 = lambda v: round(v, 2)  # noqa: E731
            doc["bars"].append([day, r2(o), r2(h), r2(lo), r2(c), vol])
            f = int(rng.gauss(0, vol * 0.08))
            t = int(rng.gauss(vol * 0.005, vol * 0.03))
            dl = int(rng.gauss(0, vol * 0.03))
            doc["insti"].append([day, f, t, dl, f + t + dl])
            prev_m, prev_s = margin, short
            margin = max(0, margin + int(rng.gauss(0, margin * 0.01)))
            short = max(0, short + int(rng.gauss(0, max(short, 50) * 0.03)))
            doc["margin"].append([day, margin, prev_m, short, prev_s])
            price = c
    store.save_all()
    write_outputs(data_dir, None, demo=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=str(ROOT / "site" / "demo-data"))
    args = ap.parse_args()
    generate(Path(args.data_dir))


if __name__ == "__main__":
    main()
