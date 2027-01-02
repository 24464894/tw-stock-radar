"""把全部股票的歷史打包成一個檔 (site/data/history.json)，給網頁的策略回測用。

回測和「用策略選股」需要一次讀全部股票，分成兩千多個檔案會太慢。
這個檔可以隨時重新產生，所以不存進 git：GitHub Pages 發佈前由 pages.yml 產生。

    python -m fetcher.bundle            # 讀 site/data，寫 site/data/history.json、還原股價版的選股欄位 adj.json (adjusted.py)、每天的漲跌 moves.json (moves.py)

為了縮小檔案，數字存成「跟前一筆的差」，網頁端由 site/js/strategy/data.js 還原：
  dates        所有出現過的交易日
  stocks[]     { c 代號, n 名稱, m 市場, d 交易日編號的差,
                 u 哪幾段沒有官方漲跌 [從第幾根, 到第幾根之前, …]（還原股價要知道，沒有就省略）,
                 p 收盤差, o/h/l 跟當天收盤的差, v 成交量, g 官方漲跌 (null = 不能跟前一天比),
                 f/t/e/i 外資/投信/自營商/合計 (整檔都沒有就省略),
                 a 融資餘額差, ap 融資前日餘額跟前一筆餘額的差, s/sp 融券同樣,
                 q 季報、r 月營收：每次數字出現或更正的日期和內容 (reports.py 的 fin_log、rev_log) }
價格一律乘 100 存成整數。
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from . import adjusted, moves, reports

ROOT = Path(__file__).resolve().parent.parent


def _cents(v: float) -> int:
    return round(v * 100)


def _balance(rows: list, bal: int, prev: int) -> tuple[list, list]:
    """餘額存差值；沒有資料的日子是 null，差值從上一個有資料的日子算。"""
    out, out_prev, last = [], [], 0
    for r in rows:
        b = r[bal] if r else None
        p = r[prev] if r else None
        out_prev.append(None if p is None else round(p) - last)
        out.append(None if b is None else round(b) - last)
        if b is not None:
            last = round(b)
    return out, out_prev


def pack_stock(doc: dict, day_index: dict[str, int]) -> dict:
    out = {"c": doc["code"], "n": doc["name"], "m": doc["market"]}
    cols: dict[str, list] = {k: [] for k in ("d", "p", "o", "h", "l", "v", "g")}
    last_day = last_close = 0
    prev_close, unsaid = None, []
    for i, b in enumerate(doc["bars"]):
        if len(b) <= 6:
            if unsaid and unsaid[-1] == i:
                unsaid[-1] = i + 1
            else:
                unsaid += [i, i + 1]
        day, close = day_index[b[0]], _cents(b[4])
        cols["d"].append(day - last_day)
        cols["p"].append(close - last_close)
        for key, j in (("o", 1), ("h", 2), ("l", 3)):
            cols[key].append(_cents(b[j]) - close)
        cols["v"].append(round(b[5]))
        if len(b) > 6:
            cols["g"].append(None if b[6] is None else _cents(b[6]))
        else:  # 沒有官方漲跌欄位時用收盤價相減；差太多 (分割、減資) 就當作不能比，規則同 indicators.last_break
            same_basis = prev_close is not None and 0.8 <= close / prev_close <= 1.25
            cols["g"].append(close - prev_close if same_basis else None)
        last_day, last_close, prev_close = day, close, close
    out.update(cols)
    if unsaid:
        out["u"] = unsaid
    insti = {r[0]: r for r in doc.get("insti", [])}
    margin = {r[0]: r for r in doc.get("margin", [])}
    days = [b[0] for b in doc["bars"]]
    if any(d in insti for d in days):
        for key, i in (("f", 1), ("t", 2), ("e", 3), ("i", 4)):
            out[key] = [insti[d][i] if d in insti else None for d in days]
    if any(d in margin for d in days):
        rows = [margin.get(d) for d in days]
        out["a"], out["ap"] = _balance(rows, 1, 2)
        out["s"], out["sp"] = _balance(rows, 3, 4)
    for key, log in (("q", reports.fin_log(doc)), ("r", reports.rev_log(doc))):
        if log:
            out[key] = log
    return out


def load(data_dir: Path) -> list[dict]:
    docs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted((data_dir / "daily").glob("*.json"))]
    return [d for d in docs if d["bars"]]


def build(data_dir: Path, docs: list[dict] | None = None) -> dict:
    docs = load(data_dir) if docs is None else docs
    dates = sorted({b[0] for d in docs for b in d["bars"]})
    index = {d: i for i, d in enumerate(dates)}
    return {"version": 1, "dates": dates, "stocks": [pack_stock(d, index) for d in docs]}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--data", type=Path, default=ROOT / "site/data")
    args = ap.parse_args(argv)
    out, docs = args.data / "history.json", load(args.data)
    doc = build(args.data, docs)
    out.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    refs = args.data / "refs.json"
    known = json.loads(refs.read_text(encoding="utf-8")) if refs.exists() else {}
    for name, more in (("adj.json", adjusted.build(docs, known)), ("moves.json", moves.build(docs, known))):
        (args.data / name).write_text(json.dumps(more, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{out}: {len(doc['stocks'])} 檔、{len(doc['dates'])} 個交易日、{out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
