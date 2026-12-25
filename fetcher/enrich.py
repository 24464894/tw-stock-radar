"""快照的進階欄位，和全市場 / 產業的歷史統計 (market.json)。

原本的欄位在 store.snapshot_for；這裡只加新欄位，不改舊的。沒有值的新欄位直接省略，讓檔案小一點。
"""

from __future__ import annotations

from datetime import date

from . import indicators as ind
from . import reports, ta


def _r(v, nd=2):
    return None if v is None else round(v, nd)


def nearest(by_day: dict, dates: list[str], back: int, slack: int = 2):
    """back 個交易日前的資料；那天剛好缺檔就再往前找最多 slack 天。"""
    for i in range(back + 1, back + 2 + slack):
        if i <= len(dates) and dates[-i] in by_day:
            return by_day[dates[-i]]
    return None


def _last(x):
    return x[-1] if x else None


def _streak_signed(values: list) -> int:
    """連續同方向的天數：連買 / 連漲是正數，連賣 / 連跌是負數。"""
    n = 0
    for v in reversed(values):
        if v is None or v == 0:
            break
        s = 1 if v > 0 else -1
        if n and (n > 0) != (s > 0):
            break
        n += s
    return n


def day_change(bars: list, i: int) -> float | None:
    """第 i 根相對參考價的漲跌幅 (%)；除權息或恢復交易當天沒有可比的，回 None。"""
    b = bars[i]
    if len(b) > 6:
        if b[6] is None or b[4] - b[6] <= 0:
            return None
        return b[6] / (b[4] - b[6]) * 100
    if i == 0 or not bars[i - 1][4]:
        return None
    pct = (b[4] / bars[i - 1][4] - 1) * 100
    return pct if -20 < pct < 25 else None


def extend(doc: dict, snap: dict, profile: dict, events: dict) -> dict:
    bars = doc["bars"]
    seg = bars[ind.last_break(bars) :]
    o, h, lo, c, v = ([b[i] for b in seg] for i in (1, 2, 3, 4, 5))
    n, close = len(c), c[-1]
    out: dict = {}

    # ---- 價格 ----
    out["value"] = _r(close * v[-1] / 1e5)  # 億元，收盤價 × 張數估算
    for d in (5, 20, 60):
        out[f"chg{d}"] = _r((close / c[-d - 1] - 1) * 100) if n > d else None
    if n > 1:
        ref = close - bars[-1][6] if len(bars[-1]) > 6 and bars[-1][6] is not None else c[-2]
        if ref > 0:
            out["amplitude"] = _r((h[-1] - lo[-1]) / ref * 100)
            out["gap"] = _r((o[-1] / ref - 1) * 100)
    out["up_streak"] = _streak_signed([day_change(bars, i) for i in range(len(bars))])
    if n >= 60:
        out["high60"], out["low60"] = max(h[-60:]), min(lo[-60:])
        out["from_high60"] = _r((close / out["high60"] - 1) * 100)
        out["from_low60"] = _r((close / out["low60"] - 1) * 100)
        out["new_high60"], out["new_low60"] = h[-1] >= out["high60"], lo[-1] <= out["low60"]
    ma5, ma60 = _last(ind.sma(c, 5)), _last(ind.sma(c, 60))
    out["bias5"] = _r((close / ma5 - 1) * 100) if ma5 else None
    out["bias60"] = _r((close / ma60 - 1) * 100) if ma60 else None

    # ---- 指標 ----
    up, mid, low = ta.boll(c)
    if up[-1] is not None:
        out["boll_up"], out["boll_low"] = _r(up[-1]), _r(low[-1])
        if up[-1] > low[-1]:
            out["boll_pos"] = _r((close - low[-1]) / (up[-1] - low[-1]) * 100, 1)
        out["boll_bw"] = _r((up[-1] - low[-1]) / mid[-1] * 100)
    a = _last(ta.atr(h, lo, c))
    out["atr_pct"] = _r(a / close * 100) if a is not None else None
    pdi, mdi, adx = ta.dmi(h, lo, c)
    out["pdi"], out["mdi"], out["adx"] = _r(pdi[-1], 1), _r(mdi[-1], 1), _r(adx[-1], 1)
    out["cci20"] = _r(ta.cci(h, lo, c)[-1], 1)
    out["wr14"] = _r(ta.williams(h, lo, c)[-1], 1)
    out["mfi14"] = _r(ta.mfi(h, lo, c, v)[-1], 1)
    for p in ta.patterns_at(o, h, lo, c, n - 1):
        out[f"p_{p}"] = True

    # ---- 籌碼 ----
    prof = profile.get(doc["code"], {})
    shares = prof.get("shares")
    dates = [b[0] for b in bars]
    m = {r[0]: r for r in doc.get("margin", [])}
    if snap.get("margin"):
        if snap.get("short") is not None and snap["margin"] >= 100:
            out["short_ratio"] = _r(snap["short"] / snap["margin"] * 100)
        if snap.get("margin_chg_5d") is not None and snap["margin"] - snap["margin_chg_5d"] >= 100:
            out["margin_pct_5d"] = _r(snap["margin_chg_5d"] / (snap["margin"] - snap["margin_chg_5d"]) * 100)
        ago = nearest(m, dates, 21 if snap.get("margin_date") else 20)
        if ago and ago[1] and ago[1] >= 100:
            out["margin_pct_20d"] = _r((snap["margin"] / ago[1] - 1) * 100)
        if shares:
            out["margin_cap"] = _r(snap["margin"] * 1000 / shares * 100)
    if snap.get("insti_total") is not None:
        by = {r[0]: r for r in doc["insti"]}
        rows = [by.get(x) for x in dates]
        if v[-1]:
            out["insti_pct"] = _r(snap["insti_total"] / v[-1] * 100, 1)
        last20 = [r[4] for r in rows[-20:] if r and r[4] is not None]
        out["insti_20d"] = sum(last20) if last20 else None
        out["insti_streak"] = _streak_signed([r[4] if r else None for r in rows])
    hold = doc.get("holders", [])
    if hold:
        out["big400"], out["big1000"], out["retail"], out["holders_n"] = hold[-1][1:5]
        if len(hold) > 1:
            out["big400_chg"] = _r(hold[-1][1] - hold[-2][1])
            out["big1000_chg"] = _r(hold[-1][2] - hold[-2][2])
            out["retail_chg"] = _r(hold[-1][3] - hold[-2][3])
            out["holders_chg"] = _r((hold[-1][4] / hold[-2][4] - 1) * 100) if hold[-2][4] else None
    if doc.get("sbl"):
        s = doc["sbl"][-1]
        out["sbl"], out["sbl_chg"] = s[1], s[1] - s[2]

    # ---- 基本面 ----
    if doc.get("val"):
        out["pe"], out["yield"], out["pb"] = doc["val"][-1][1:4]
        # 官方本益比 = 收盤價 ÷ 近四季每股盈餘，所以可以反推；虧損的公司官方不給本益比
        px = next((b[4] for b in reversed(bars) if b[0] <= doc["val"][-1][0]), None)
        if out["pe"] and px:
            out["eps_ttm"] = _r(px / out["pe"])
            if out["pb"]:
                out["roe"] = _r(out["pb"] / out["pe"] * 100, 1)
    out.update(reports.latest(doc.get("fin", []), snap["date"]))
    if doc.get("rev") and reports.rev_fresh(doc["rev"][-1][0], snap["date"]):
        r = doc["rev"][-1]
        out["rev_ym"], out["rev"], out["rev_mom"], out["rev_yoy"], out["rev_cum_yoy"] = r[0], _r(r[1] / 1e5), r[2], r[3], r[4]
    if shares:
        out["mcap"] = _r(shares * close / 1e8, 1)
    out["industry"] = prof.get("ind") or ("ETF" if doc["code"].startswith("00") else None)

    # ---- 事件 ----
    ex = events.get("exdiv", {}).get(doc["code"])
    if ex:
        nxt = next((d for d in ex if d >= snap["date"]), None)
        if nxt:
            out["exdiv_date"] = nxt
            out["exdiv_in"] = (date.fromisoformat(nxt) - date.fromisoformat(snap["date"])).days
    if any(frm <= snap["date"] <= to or frm > snap["date"] for frm, to in events.get("disposal", {}).get(doc["code"], [])):
        out["disposal"] = True
    snap.update({k: val for k, val in out.items() if val is not None})
    return snap


def rank_strength(snaps: list[dict]) -> None:
    """相對強度 (RS)：20 / 60 日漲幅在全部普通股裡贏過幾 % 的股票，1~99。"""
    for d in (20, 60):
        rows = sorted((s for s in snaps if len(s["code"]) == 4 and not s["code"].startswith("00") and f"chg{d}" in s),
                      key=lambda s: s[f"chg{d}"])
        for i, s in enumerate(rows):
            s[f"rs{d}"] = max(1, min(99, round(i / max(len(rows) - 1, 1) * 100)))


def index_events(events: dict) -> dict:
    ex: dict[str, list] = {}
    for e in events.get("exdiv", []):
        ex.setdefault(e["code"], []).append(e["date"])
    pu: dict[str, list] = {}
    for e in events.get("disposal", []):
        pu.setdefault(e["code"], []).append((e["from"], e["to"]))
    return {"exdiv": {k: sorted(v) for k, v in ex.items()}, "disposal": pu}


def build_market(docs, profile: dict, gaps: dict, index: list) -> dict:
    """每個交易日一列的全市場統計，和各產業的等權漲跌幅。只算 4 碼普通股。

    從上市、上櫃都有資料的第一天開始：上市的歷史比較長，只有一邊的日子不能叫全市場。
    某個市場整天沒有存檔時 (gaps)，那天的市場合計用 null，不拿半個市場充數。
    """
    days: dict[str, dict] = {}
    inds: dict[str, dict[str, list]] = {}
    first: dict[str, str] = {}
    for doc in docs:
        if doc["bars"]:
            first[doc["market"]] = min(doc["bars"][0][0], first.get(doc["market"], "9999"))
    begin = max(first.values(), default="")
    for doc in docs:
        bars, mk = doc["bars"], doc["market"]
        common = len(doc["code"]) == 4 and not doc["code"].startswith("00")
        name = profile.get(doc["code"], {}).get("ind")
        start = ind.last_break(bars) if bars else 0
        c = [b[4] for b in bars[start:]]
        ma20, ma60 = ind.sma(c, 20), ind.sma(c, 60)
        for i, b in enumerate(bars):
            if b[0] < begin:
                continue
            t = days.setdefault(b[0], {k: 0 for k in ("stocks", "up", "down", "flat", "above20", "n20", "above60", "n60", "hi", "lo", "sum", "n")}
                                | {"val": {"TWSE": 0.0, "TPEx": 0.0}, "m": {}, "s": {}, "mc": {}, "ins": None})
            t["val"][mk] = t["val"].get(mk, 0) + b[4] * b[5] / 1e5
            if not common:
                continue
            t["stocks"] += 1
            pct = day_change(bars, i)
            if pct is not None:
                t["up" if pct > 0 else "down" if pct < 0 else "flat"] += 1
                t["sum"] += pct
                t["n"] += 1
                if name:
                    x = inds.setdefault(name, {}).setdefault(b[0], [0.0, 0, 0.0])
                    x[0] += pct
                    x[1] += 1
            if name:
                inds.setdefault(name, {}).setdefault(b[0], [0.0, 0, 0.0])[2] += b[4] * b[5] / 1e5
            j = i - start
            if j >= 0:
                for key, ma in (("20", ma20), ("60", ma60)):
                    if ma[j] is not None:
                        t[f"n{key}"] += 1
                        t[f"above{key}"] += b[4] > ma[j]
                if j >= 59:
                    win = bars[i - 59 : i + 1]
                    t["hi"] += b[2] >= max(x[2] for x in win)
                    t["lo"] += b[3] <= min(x[3] for x in win)
        for r in doc.get("margin", []):
            if r[0] in days:
                days[r[0]]["mc"][mk] = days[r[0]]["mc"].get(mk, 0) + 1
                for key, k in (("m", 1), ("s", 3)):
                    if r[k] is not None:
                        days[r[0]][key][mk] = days[r[0]][key].get(mk, 0) + r[k]
        for r in doc.get("insti", []):
            if r[0] in days and r[4] is not None:
                cur = days[r[0]]["ins"] or [0, 0, 0, 0]
                days[r[0]]["ins"] = [a + (x or 0) for a, x in zip(cur, r[1:5])]

    missing = {g for v in gaps.values() for g in v}
    order = sorted(days)
    # 融資融券檔有幾天沒存到 (只剩零星幾檔)，家數不到平常八成的那天不算合計
    usual = {mk: sorted(days[d]["mc"].get(mk, 0) for d in order)[len(order) // 2] for mk in ("TWSE", "TPEx")} if order else {}
    rows, ew = [], 100.0
    for d in order:
        t = days[d]
        ew *= 1 + (t["sum"] / t["n"] / 100 if t["n"] else 0)
        whole = d not in missing
        full = whole and all(t["mc"].get(mk, 0) >= n * 0.8 and n for mk, n in usual.items())
        both = lambda x: sum(x.values()) if full else None  # noqa: E731,B023
        # 上櫃的歷史比較短：八成以上的股票都算得出均線才放，不然那幾天其實只有上市
        ready = {k: whole and t[k] > max(100, t["stocks"] * 0.8) for k in ("n20", "n60")}
        rows.append([d, t["up"], t["down"], t["flat"], _r(ew), _r(sum(t["val"].values()), 1) if whole else None,
                     _r(t["above20"] / t["n20"] * 100, 1) if ready["n20"] else None,
                     _r(t["above60"] / t["n60"] * 100, 1) if ready["n60"] else None,
                     t["hi"] if ready["n60"] else None, t["lo"] if ready["n60"] else None,
                     both(t["m"]), both(t["s"]), t["ins"][3] if t["ins"] else None])
    industries = {}
    for name, by in sorted(inds.items()):
        level, line = 100.0, []
        for d in order:
            x = by.get(d)
            if x and x[1]:
                level *= 1 + x[0] / x[1] / 100
            line.append([_r(level), _r(x[2], 1) if x else 0])
        industries[name] = {"n": sum(1 for doc in docs if profile.get(doc["code"], {}).get("ind") == name and doc["bars"]), "line": line}
    return {
        "columns": ["date", "up", "down", "flat", "ew", "value", "above20", "above60", "high60", "low60", "margin", "short", "tpex_insti"],
        "days": rows, "industries": industries, "taiex": index,
    }
