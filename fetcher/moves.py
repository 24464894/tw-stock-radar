"""每一檔每天的漲跌，全部放在一個小檔 (site/data/moves.json)，給「持股分析」算波動用。

為什麼不讓網頁一檔一檔下載個股檔：全部放在一個檔，每個人下載的都一樣，不會多留下「誰在算哪幾檔」的下載紀錄，也快很多。

一天的漲跌是「收盤 ÷ 當天的基準 − 1」，基準平常是前一天收盤，除權息那天是官方參考價，所以股利不會變成下跌：
  - 跟前一天對不起來、又查不到參考價的那天是 null，不猜。
  - 那天沒有成交是 0（價格沒有動）。整個市場那天的資料都缺，那天和隔天都是 null。
  - 2026 年 11 月以前的上櫃資料沒有官方漲跌，除息看不出來，會多算成下跌。網頁上有寫。
跟 history.json 一樣可以隨時重新產生，所以不存進 git，由 fetcher.bundle 一起寫。

  {"version": 1, "dates": ["2026-01-26", …], "stocks": {"2330": [第一個數字是第幾天, [漲跌 × 10000, null, …]], …}}
"""

from __future__ import annotations

from .adjusted import LIMIT, MAX_GAP, _factor, _skipped


def moves(bars: list, rows: list, since: str | None) -> dict[str, float | None]:
    """一檔的 K 線 → {日期: 漲跌}，第一天沒有前一天可以比，不算。rows 是 refs.json 裡這一檔的參考價"""
    out, rows = {}, sorted(rows)
    for a, b in zip(bars, bars[1:]):
        day, prev, close, chg = b[0], a[4], b[4], b[6] if len(b) > 6 else None
        near, gap = abs(close / prev - 1) <= LIMIT, _skipped(a[0], day)
        got = [r for r in rows if a[0] < r[0] <= day]
        if got:
            f = _factor(got, prev)
            out[day] = None if f is None else close / (prev * f) - 1
        elif chg is not None and abs(close - chg - prev) <= max(0.011, prev * 0.003):
            out[day] = close / prev - 1
        elif len(b) <= 6:                       # 沒有官方漲跌的舊資料：一天之內合理的變動就當作真的
            out[day] = close / prev - 1 if near else None
        else:                                   # 冷門股隔幾天才成交，官方不寫漲跌
            out[day] = close / prev - 1 if near and 0 < gap <= MAX_GAP and since and day >= since else None
    return out


def build(docs: list[dict], refs: dict) -> dict:
    dates = sorted({b[0] for d in docs for b in d["bars"]})
    index, since, open_days, stocks = {d: i for i, d in enumerate(dates)}, refs.get("since") or {}, {}, {}
    for doc in docs:
        open_days.setdefault(doc["market"], set()).update(b[0] for b in doc["bars"])
    for doc in docs:
        bars, market = doc["bars"], open_days[doc["market"]]
        if len(bars) < 2:
            continue
        got, first, last = moves(bars, (refs.get("rows") or {}).get(doc["code"], []), since.get(doc["market"])), index[bars[0][0]] + 1, index[bars[-1][0]]
        line = []
        for i in range(first, last + 1):
            day = dates[i]
            v = None if day not in market or dates[i - 1] not in market else got.get(day, 0.0)
            line.append(None if v is None else round(v * 10000))
        stocks[doc["code"]] = [first, line]
    return {"version": 1, "dates": dates, "stocks": stocks}
