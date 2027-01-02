"""還原股價版的技術欄位 (site/data/adj.json)，給選股頁的「用還原股價」用。

snapshot.json 的均線、KD 是用原始股價算的，剛除權息的股票會偏低。這裡把除權息以前的價格換算成今天的基準再算一次，
算法跟 site/js/adjust.js 一樣 (tests/test_adjusted.py 會比對)，參考價用本站每天存的 refs.json：
  - 查不到參考價的那一天以前都不要，不拿不準的價格湊。天數不夠的欄位就是 null，選股時當作不符合。
  - 只寫跟 snapshot.json 不一樣的欄位。
跟 history.json 一樣可以隨時重新產生，所以不存進 git，由 fetcher.bundle 一起寫。

  {"date": "2026-12-30", "since": {"TWSE": "2026-11-16", …}, "stocks": {"2105": {"ma60": 32.1, "k": null, …}}}
"""

from __future__ import annotations

from datetime import date, timedelta

from . import enrich
from .store import snapshot_for

LIMIT, MAX_GAP = 0.105, 4        # 一天漲跌停留一點進位的空間；停了超過 4 天就不敢說沒有減資。跟 adjust.js 一樣
MACD_DAYS = 35                   # MACD 要先有這麼多天才準，跟選股頁快速範例的天數一樣
MACD = ("dif", "dea", "osc", "macd_golden", "macd_death")
KEYS = ("chg_pct", "high20", "chg5", "chg20", "chg60", "rs20", "rs60", "amplitude", "gap", "up_streak", "high60", "low60", "from_high60", "from_low60",
        "ma5", "ma10", "ma20", "ma60", "bias5", "bias20", "bias60", "k", "d", "dif", "dea", "osc", "rsi6", "rsi14",
        "boll_up", "boll_low", "boll_pos", "boll_bw", "atr_pct", "adx", "pdi", "mdi", "cci20", "wr14", "mfi14",
        "kd_golden", "kd_death", "macd_golden", "macd_death", "ma5_cross_ma20", "above_ma20", "above_ma60", "break_high20", "new_high60", "new_low60",
        "p_bull_engulf", "p_bear_engulf", "p_hammer", "p_shooting", "p_doji", "p_morning", "p_evening", "p_three_red", "p_three_black")


def _skipped(a: str, b: str) -> int:
    """兩個成交日中間跳過幾個平日"""
    d, end, n = date.fromisoformat(a) + timedelta(1), date.fromisoformat(b), 0
    while d < end:
        n += d.weekday() < 5
        d += timedelta(1)
    return n


def _factor(rows: list, prev: float) -> float | None:
    """同一個開盤日的參考價倍數。跟前一天收盤對不上就是 None；同一件事登記兩次只算一次"""
    seen, f = [], 1.0
    for _, before, after, *_ in rows:
        if not (before > 0 and after > 0) or abs(before / prev - 1) > 0.01:
            return None
        r = after / before
        if all(abs(s / r - 1) >= 0.001 for s in seen):
            seen.append(r)
            f *= r
    return f


def adjust(bars: list, rows: list, since: str | None) -> list:
    """原始 K 線 → 還原後的 K 線（從查得到參考價的那天開始）。最新的價格不變"""
    k, out, rows = 1.0, [], sorted(rows)
    for i in range(len(bars) - 1, -1, -1):
        b = bars[i]
        got = [r for r in rows if r[0] <= b[0] and (i == 0 or r[0] > bars[i - 1][0])] if i else []
        chg = b[6] if len(b) > 6 else None
        event = False
        step: float | None = 1.0
        if i:
            prev, close = bars[i - 1][4], b[4]
            if got:
                event, step = True, _factor(got, prev)
            elif not (chg is not None and abs(close - chg - prev) <= max(0.011, prev * 0.003)):
                gap = _skipped(bars[i - 1][0], b[0])
                if not (abs(close / prev - 1) <= LIMIT and 0 < gap <= MAX_GAP and since and b[0] >= since):
                    event, step = True, None
        px = b[1:5] if k == 1 else [round(x * k, 4) for x in b[1:5]]
        out.append([b[0], *px, b[5], "ref" if event else chg if k == 1 or chg is None else round(chg * k, 4)])
        if step is None:
            break
        k *= step
    out.reverse()
    for i, b in enumerate(out):      # 除權息那天跟參考價比，就是跟還原後的前一天比
        if i == 0:
            b[6] = None
        elif b[6] in ("ref", None):
            b[6] = round(b[4] - out[i - 1][4], 4)
    return out


def build(docs: list[dict], refs: dict) -> dict:
    since, raw, new = refs.get("since") or {}, [], []
    for doc in docs:
        bars = adjust(doc["bars"], (refs.get("rows") or {}).get(doc["code"], []), since.get(doc["market"]))
        for out, b in ((raw, doc["bars"]), (new, bars)):
            slim = {"code": doc["code"], "name": doc["name"], "market": doc["market"], "bars": b}
            out.append(enrich.extend(slim, snapshot_for(slim), {}, {}))
        if len(bars) < min(MACD_DAYS, len(doc["bars"])):
            new[-1].update(dict.fromkeys(MACD))
    for out in (raw, new):
        enrich.rank_strength(out)
    stocks = {}
    for a, b in zip(raw, new):
        diff = {k: b.get(k) for k in KEYS if a.get(k) != b.get(k) and not (a.get(k) in (None, False) and b.get(k) in (None, False))}
        if diff:
            stocks[a["code"]] = diff
    return {"date": max((s["date"] for s in raw), default=None), "since": since, "stocks": stocks}
