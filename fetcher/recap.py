"""盤後重點：每個交易日一個 JSON (site/data/recap/YYYY-MM-DD.json)，挑出那天跟平常不一樣的地方。

    python -m fetcher.recap                    # 補上最新一天（和最近幾天漏掉的）
    python -m fetcher.recap --day 2026-12-11   # 重做某一天
    python -m fetcher.recap --past 60          # 補做過去 60 個交易日

這裡只算數字、挑重點，不寫句子；句子由 site/js/recap.js 照固定句型組出來。規則：
  - 「不尋常」一律跟自己比：大盤跟前面最多 59 個交易日比，股票跟它自己的過去比。
  - 只用那天（含）以前的資料，所以過去的日子重做也不會偷看未來。
  - 哪一塊沒有當天的資料，就整塊不放，並記在 missing，不拿前一天的充數。
  - 上市、上櫃都要有當天行情才產生；沒開盤就沒有新的一頁。
  - 沒有任何產生時間，同樣的資料重跑會得到一模一樣的檔案。
每日更新時在另一個步驟執行，失敗不會影響資料更新 (.github/workflows/daily-data.yml)。
"""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
from datetime import date, timedelta
from pathlib import Path

from . import indicators as ind
from . import reports
from .enrich import day_change

ROOT = Path(__file__).resolve().parent.parent
WINDOW = 60       # 跟最近幾個交易日比（含當天）
MIN_DAYS = 40     # 少於這麼多天就不說「近 N 天最…」
MIN_VALUE = 3.0   # 個股成交值（億）低於這個不列，太冷門的股票容易失真
LIVE_KEYS = ("news", "ahead", "disposal", "rev", "holders")   # 只有當天抓得到的東西，之後重做要沿用
MARKETS = ("TWSE", "TPEx")


def common(code: str) -> bool:
    return len(code) == 4 and code.isdigit() and not code.startswith("00")


def _r(v, nd=2):
    return None if v is None else round(v, nd)


def rank(series: list, high: bool = True) -> tuple[int, int] | None:
    """最後一個值在整串裡排第幾（1 = 最大，high=False 時 1 = 最小）、總共幾個。跟以前一樣多的話排在後面，所以第 1 名一定是真的破紀錄。"""
    vals = [v for v in series if v is not None]
    if not series or series[-1] is None or len(vals) < MIN_DAYS:
        return None
    x = vals[-1]
    return 1 + sum(v >= x if high else v <= x for v in vals[:-1]), len(vals)


def rarity(rk) -> float:
    """第 1 名 / 60 天 ≈ 5.9 分，前 1/8 ≈ 3 分，中間 1 分。"""
    return math.log2(rk[1] / rk[0]) if rk else 0.0


def _tick(price: float) -> float:
    for top, t in ((10, 0.01), (50, 0.05), (100, 0.1), (500, 0.5), (1000, 1.0)):
        if price < top:
            return t
    return 5.0


def limit_prices(ref: float) -> tuple[float, float]:
    """漲停、跌停價：參考價 ±10%，照升降單位往內取。"""
    up, down = ref * 1.1, ref * 0.9
    tu, td = _tick(up), _tick(down)
    return round(math.floor(up / tu + 1e-6) * tu, 2), round(math.ceil(down / td - 1e-6) * td, 2)


def limit_hit(bars: list, i: int) -> int:
    """1 = 收在漲停、-1 = 收在跌停、0 = 都不是。"""
    b = bars[i]
    ch = b[6] if len(b) > 6 else (b[4] - bars[i - 1][4] if i else None)
    if not ch or b[4] - ch <= 0:
        return 0
    up, down = limit_prices(b[4] - ch)
    return 1 if abs(b[4] - up) < 0.005 else -1 if abs(b[4] - down) < 0.005 else 0


class Data:
    """讀一次檔案，之後每一天都從這裡切。"""

    def __init__(self, data_dir: Path):
        self.dir = Path(data_dir)
        self.docs = [d for p in sorted((self.dir / "daily").glob("*.json")) if (d := self._read(p, None)) and d["bars"]]
        self.profile = self.read("profile.json", {})
        self.market = self.read("market.json", {"columns": [], "days": [], "industries": {}})
        self.index = self.read("index.json", [])
        self.events = self.read("events.json", {})
        self.news = self.read("news.json", [])
        self.pos = {d["code"]: {b[0]: i for i, b in enumerate(d["bars"])} for d in self.docs}
        self.names = {d["code"]: d["name"] for d in self.docs}
        self.days = [r[0] for r in self.market["days"]]
        self.count: dict[str, dict[str, int]] = {}
        self.margin: dict[str, dict[str, list]] = {}     # 日期 → 市場 → [檔數, 餘額合計, 有前日餘額的檔數, 增減合計]
        self.insti: dict[str, int] = {}                  # 上櫃普通股三大法人合計（張）
        self.limits: dict[str, list[int]] = {}           # 日期 → [漲停家數, 跌停家數]
        first = self.days[0] if self.days else ""
        for d in self.docs:
            if not common(d["code"]):      # ETF 的融資動輒幾十萬張，會蓋過個股，所以全部只算普通股
                continue
            new = d["bars"][0][0] > first
            for i, b in enumerate(d["bars"]):
                c = self.count.setdefault(b[0], dict.fromkeys(MARKETS, 0))
                c[d["market"]] = c.get(d["market"], 0) + 1
                if (hit := limit_hit(d["bars"], i)) and not (new and i < 5):
                    self.limits.setdefault(b[0], [0, 0])[0 if hit > 0 else 1] += 1
            for r in d.get("margin", []):
                m = self.margin.setdefault(r[0], {}).setdefault(d["market"], [0, 0, 0, 0])
                if r[1] is not None:
                    m[0] += 1
                    m[1] += r[1]
                    if r[2] is not None:
                        m[2] += 1
                        m[3] += r[1] - r[2]
            if d["market"] == "TPEx":
                for r in d.get("insti", []):
                    if r[4] is not None:
                        self.insti[r[0]] = self.insti.get(r[0], 0) + r[4]
        # 上市的歷史比上櫃長，只看兩邊都有的那段，「平常有幾檔」才不會被拉低
        both = [self.count[d] for d in self.days if d in self.count]
        self.usual = {mk: statistics.median(c[mk] for c in both) for mk in MARKETS} if both else {}
        self.usual_margin = {mk: statistics.median(m.get(mk, [0])[0] for m in self.margin.values()) for mk in MARKETS} if self.margin else {}
        self.ready = [d for d in self.days if self.complete(d)]

    @staticmethod
    def _read(p: Path, default):
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default

    def read(self, name: str, default):
        return self._read(self.dir / name, default)

    def complete(self, day: str) -> bool:
        """上市、上櫃的行情都到了才算。"""
        c = self.count.get(day, {})
        return all(n and c.get(mk, 0) >= n * 0.8 for mk, n in self.usual.items())

    def margin_change(self, day: str) -> int | None:
        """上市＋上櫃個股的融資增減（張，不含 ETF）。任何一邊沒到齊就回 None。"""
        m = self.margin.get(day, {})
        if not all(n and m.get(mk, [0, 0, 0, 0])[2] >= n * 0.8 for mk, n in self.usual_margin.items()):
            return None
        return round(sum(x[3] for x in m.values()))


# ---------- 個股 ----------
class Stock:
    """一檔股票到某一天為止的樣子。"""

    def __init__(self, data: Data, doc: dict, i: int):
        self.doc, self.code, self.market = doc, doc["code"], doc["market"]
        self.bars = doc["bars"][: i + 1]
        self.day, self.close = self.bars[-1][0], self.bars[-1][4]
        self.pct = day_change(self.bars, i)
        self.value = self.close * self.bars[-1][5] / 1e5        # 億，收盤價 × 張數估算
        prof = data.profile.get(self.code, {})
        self.ind, self.shares = prof.get("ind"), prof.get("shares")
        self.mcap = self.shares * self.close / 1e8 if self.shares else 0
        # 掛牌頭五天沒有漲跌幅限制，不跟一般股票比
        self.fresh = len(self.bars) <= 5 and self.bars[0][0] > data.days[0]

    def row(self, **extra) -> dict:
        out = {"code": self.code, "name": self.doc["name"], "m": self.market, "close": self.close, "pct": _r(self.pct), "value": _r(self.value, 1)}
        return out | extra

    def tags(self) -> tuple[list[dict], float]:
        """跟自己的過去比，有哪些不尋常，和總分。"""
        out, score = [], 0.0
        n = len(self.bars)
        moves = [day_change(self.bars, i) for i in range(max(0, n - WINDOW), n)]
        past = [m for m in moves[:-1] if m is not None]
        if self.pct and len(past) >= MIN_DAYS - 1:
            most = max(past) if self.pct > 0 else min(past)
            sd = statistics.pstdev(past) or 1
            if (self.pct - most) * (1 if self.pct > 0 else -1) > 0.05 and abs(self.pct) >= 3:
                out.append({"k": "max_up" if self.pct > 0 else "max_down", "n": len(past) + 1})
                score += 2 + min(abs(self.pct) / sd, 5) / 2
        run = 0
        for i in range(n - 1, -1, -1):
            hit = limit_hit(self.bars, i)
            if not hit or (run and (run > 0) != (hit > 0)):
                break
            run += hit
        if abs(run) >= 2:
            out.append({"k": "limit_up" if run > 0 else "limit_down", "n": abs(run)})
            score += min(abs(run), 6)
        seg = self.bars[ind.last_break(self.bars):]
        vol = [b[5] for b in seg[-21:-1]]
        if len(vol) == 20 and sum(vol) >= 2000 and self.bars[-1][5] >= 3 * sum(vol) / 20:
            x = self.bars[-1][5] / (sum(vol) / 20)
            out.append({"k": "volume", "x": _r(x, 1)})
            score += min(x, 10) / 2
        c = [b[4] for b in seg]
        if len(c) >= MIN_DAYS and self.pct:
            # 只在「隔了至少 10 天才又創新高」時算，天天創新高的不重複說
            if c[-1] > max(c[:-1]) and max(c[-11:-1]) < max(c[:-1]):
                out.append({"k": "high", "n": len(c)})
                score += 1.5
            elif c[-1] < min(c[:-1]) and min(c[-11:-1]) > min(c[:-1]):
                out.append({"k": "low", "n": len(c)})
                score += 1.5
        return out, score * (1 + math.log10(max(self.value, 1)) / 1.2)


def stocks_on(data: Data, day: str) -> list[Stock]:
    return [Stock(data, d, i) for d in data.docs if common(d["code"]) and (i := data.pos[d["code"]].get(day)) is not None]


# ---------- 大盤 ----------
def market_part(data: Data, day: str, stocks: list[Stock]) -> dict:
    col = {k: i for i, k in enumerate(data.market["columns"])}
    rows = [r for r in data.market["days"] if r[0] <= day and data.complete(r[0])][-WINDOW:]
    get = lambda k: [r[col[k]] for r in rows]  # noqa: E731
    up, down, value = get("up"), get("down"), get("value")
    # 平均漲跌要用相鄰兩列算完，再拿掉只有半個市場的日子，不然兩天會併成一天
    ew = [100.0] + [r[col["ew"]] for r in data.market["days"]]
    avg = {r[0]: (b / a - 1) * 100 for r, a, b in zip(data.market["days"], ew, ew[1:])}
    moves = [avg[r[0]] for r in rows]
    share = [u / (u + d) * 100 if u + d else None for u, d in zip(up, down)]
    limits = [data.limits.get(r[0], [0, 0]) for r in rows]
    side = lambda mk, sign: sum(1 for s in stocks if s.market == mk and s.pct is not None and s.pct * sign > 0)  # noqa: E731
    streak = 0
    for m in reversed(moves):
        if not m or (streak and (streak > 0) != (m > 0)):
            break
        streak += 1 if m > 0 else -1
    before = 0                      # 今天之前連漲、連跌幾天
    for m in reversed(moves[:-1]):
        if not m or (before and (before > 0) != (m > 0)):
            break
        before += 1 if m > 0 else -1
    past20 = [v for v in value[-21:-1] if v is not None]
    above, hi, lo = get("above20"), get("high60"), get("low60")
    out = {
        "n": len(rows), "up": up[-1], "down": down[-1], "flat": get("flat")[-1],
        "twse": [side("TWSE", 1), side("TWSE", -1)], "tpex": [side("TPEx", 1), side("TPEx", -1)],
        "limit_up": limits[-1][0], "limit_down": limits[-1][1],
        "avg": _r(moves[-1]), "streak": streak, "before": before,
        "value": value[-1], "value20": _r(sum(past20) / len(past20), 1) if len(past20) >= 15 else None,
        "above20": above[-1], "above20_prev": above[-2] if len(above) > 1 else None, "hi": hi[-1], "lo": lo[-1],
        "rank": {k: v for k, v in {
            "up": rank(share), "down": rank(share, False), "avg_up": rank(moves), "avg_down": rank(moves, False),
            "value_high": rank(value), "value_low": rank(value, False), "hi": rank(hi), "lo": rank(lo),
            "limit_up": rank([x[0] for x in limits]), "limit_down": rank([x[1] for x in limits])}.items() if v},
    }
    out["index"] = index_part(data, day, stocks)
    return out


def index_part(data: Data, day: str, stocks: list[Stock]) -> dict | None:
    """加權指數，和台積電一檔的影響（市值加權估算；估算的整體漲跌跟官方對不起來就不給）。"""
    i = next((k for k, r in enumerate(data.index) if r[0] == day), None)
    prev_day = max((d for d in data.days if d < day), default=None)
    if not i or data.index[i - 1][0] != prev_day:
        return None
    prev, close = data.index[i - 1][4], data.index[i][4]
    out = {"close": close, "chg": _r(close - prev), "pct": _r((close / prev - 1) * 100)}
    base = move = tsmc = 0.0
    for s in stocks:
        if s.market != "TWSE" or not s.shares:
            continue
        ch = 0.0 if s.pct is None else s.close - s.close / (1 + s.pct / 100)
        base += (s.close - ch) * s.shares
        move += ch * s.shares
        if s.code == "2330":
            tsmc = ch * s.shares
    if base and tsmc and abs(move / base * 100 - out["pct"]) <= 0.05:
        out["tsmc"] = round(tsmc / base * prev)
    return out


# ---------- 產業 ----------
def sector_part(data: Data, day: str, stocks: list[Stock]) -> list[dict]:
    """每個產業今天佔成交值的比重，跟前 20 個交易日的平均比。"""
    use = [i for i, d in enumerate(data.days) if d <= day and data.complete(d)][-WINDOW:]
    lines = {k: [x["line"][i][1] for i in use] for k, x in data.market["industries"].items()}
    total = [sum(v[j] for v in lines.values()) for j in range(len(use))]
    if len(use) < 21 or not all(total):
        return []
    out = []
    for name, v in lines.items():
        share = [a / t * 100 for a, t in zip(v, total)]
        mine = [s for s in stocks if s.ind == name and s.pct is not None]
        base = statistics.fmean(share[-21:-1])
        if len(mine) < 5 or max(share[-1], base) < 0.5:
            continue
        top = max(mine, key=lambda s: s.value)
        out.append({"name": name, "share": _r(share[-1], 1), "was": _r(base, 1), "chg": _r(share[-1] - base, 1),
                    "z": _r((share[-1] - base) / (statistics.pstdev(share[-21:-1]) or 1), 1),
                    "rank": rank(share), "avg": _r(statistics.fmean(s.pct for s in mine)), "up": sum(s.pct > 0 for s in mine), "n": len(mine),
                    "top": {"code": top.code, "name": top.doc["name"], "pct": _r(top.pct), "part": round(top.value / v[-1] * 100) if v[-1] else None}})
    return sorted(out, key=lambda x: -x["chg"])


# ---------- 籌碼 ----------
def chips_part(data: Data, day: str, stocks: list[Stock]) -> tuple[dict, list[str]]:
    missing = []
    out: dict = {"rows": []}
    past = [d for d in data.ready if d <= day][-WINDOW:]
    chg = data.margin_change(day)
    if chg is None:
        missing.append("margin")
    else:
        series = [data.margin_change(d) for d in past]
        out["margin"] = {"chg": chg, "total": round(sum(x[1] for x in data.margin[day].values())), "up": rank(series), "down": rank(series, False)}
    if day in data.insti:
        series = [data.insti.get(d) for d in past]
        out["insti"] = {"total": data.insti[day], "up": rank(series), "down": rank(series, False)}
    else:
        missing.append("insti")

    def add(s, k, lots, x, n, weight):
        out["rows"].append(s.row(k=k, lots=round(lots), x=_r(x, 1), n=n) | {"_w": weight})

    for s in stocks:
        if s.fresh or s.pct is None or s.value < MIN_VALUE / 3:
            continue
        if chg is not None:
            m = [r for r in s.doc.get("margin", []) if r[0] <= day][-WINDOW:]
            if m and m[-1][0] == day and m[-1][2] is not None:
                for k, a, b, floor in (("margin", 1, 2, 0.5), ("short", 3, 4, 0.2)):
                    diff = [r[a] - r[b] for r in m if r[a] is not None and r[b] is not None]
                    if len(diff) < MIN_DAYS or m[-1][b] is None:
                        continue
                    amount = abs(diff[-1]) * s.close / 1e5     # 億，用收盤價估
                    if diff[-1] > max(max(diff[:-1]), 0) and amount >= floor:
                        add(s, f"{k}_up", diff[-1], diff[-1] / m[-1][b] * 100 if m[-1][b] >= 100 else None, len(diff), amount * (1 if k == "margin" else 2))
                    elif k == "margin" and diff[-1] < min(min(diff[:-1]), 0) and amount >= floor:
                        add(s, "margin_down", diff[-1], diff[-1] / m[-1][b] * 100 if m[-1][b] >= 100 else None, len(diff), amount)
        if s.market == "TPEx" and "insti" in out:
            m = [r for r in s.doc.get("insti", []) if r[0] <= day][-WINDOW:]
            net = [r[4] for r in m if r[4] is not None]
            if m and m[-1][0] == day and m[-1][4] and len(net) >= MIN_DAYS and s.bars[-1][5]:
                amount, x = abs(net[-1]) * s.close / 1e5, net[-1] / s.bars[-1][5] * 100
                if abs(x) >= 5 and amount >= 0.5 and (net[-1] > max(net[:-1]) or net[-1] < min(net[:-1])):
                    add(s, "insti_buy" if net[-1] > 0 else "insti_sell", net[-1], x, len(net), amount)
    # 每一種最多三檔，全部最多八檔，金額大的優先；同一檔只出現一次
    rows, seen, kinds = [], set(), {}
    for r in sorted(out["rows"], key=lambda r: (-r["_w"], r["code"])):
        if r["code"] in seen or kinds.get(r["k"], 0) >= 3 or len(rows) >= 8:
            continue
        seen.add(r["code"])
        kinds[r["k"]] = kinds.get(r["k"], 0) + 1
        rows.append({k: v for k, v in r.items() if k != "_w"})
    out["rows"] = rows
    return out, missing


def holders_part(data: Data, day: str, stocks: list[Stock]) -> dict | None:
    """集保大戶每週一次。只在新的一週資料出來後的第一個交易日放。"""
    prev = max((d for d in data.days if d < day), default="")
    rows, week = [], ""
    for s in stocks:
        h = [r for r in s.doc.get("holders", []) if r[0] <= day]
        if len(h) < 2 or h[-1][0] < prev or s.value < MIN_VALUE / 3:
            continue
        if (date.fromisoformat(h[-1][0]) - date.fromisoformat(h[-2][0])).days > 10:
            continue               # 中間漏了一週，不能叫「比上週」
        week = max(week, h[-1][0])
        rows.append((h[-1][2] - h[-2][2], s, h[-1][2]))
    if not week:
        return None
    rows.sort(key=lambda x: (x[0], x[1].code))
    pack = lambda l: [s.row(chg=_r(c), big=big) for c, s, big in l]  # noqa: E731
    return {"date": week, "up": pack([x for x in rows[::-1][:3] if x[0] > 0]), "down": pack([x for x in rows[:3] if x[0] < 0])}


def revenue_part(data: Data, day: str, stocks: list[Stock]) -> dict | None:
    """這個交易日新公布的月營收，今年和去年同月都有 1 億以上的公司。開始記錄那天的不算，那是一次補進來的。"""
    prev = max((d for d in data.days if d < day), default="")
    rows, total = [], 0
    for s in stocks:
        log = s.doc.get("rev_log") or []
        if not log or not max(prev, reports.SINCE) < log[-1][0] or any(r[1] == log[-1][1] for r in log[:-1]):
            continue
        total += 1
        full = next((r for r in s.doc.get("rev", []) if r[0] == log[-1][1]), None)
        if full and full[3] is not None and full[3] > -100 and full[1] >= 1e5 and full[1] / (1 + full[3] / 100) >= 1e5:
            rows.append(s.row(ym=full[0], rev=_r(full[1] / 1e5, 1), yoy=full[3]))
    if not rows:
        return None
    ym = max(r["ym"] for r in rows)
    rows = sorted((r for r in rows if r["ym"] == ym), key=lambda r: (-r["yoy"], r["code"]))
    return {"ym": ym, "n": total, "best": [r for r in rows[:4] if r["yoy"] > 0], "worst": [r for r in rows[::-1][:3] if r["yoy"] < 0]}


# ---------- 只有當天有的：公告、接下來的日期 ----------
def ahead_part(data: Data, day: str, by_code: dict[str, Stock]) -> dict:
    """之後七天的除權息、股東會，和處置股開始、結束。大公司優先。"""
    until = (date.fromisoformat(day) + timedelta(days=7)).isoformat()
    size = lambda e: -(by_code[e["code"]].mcap if e["code"] in by_code else 0)  # noqa: E731
    pick = lambda key: sorted((e for e in data.events.get(key, []) if day < e["date"] <= until and common(e["code"])), key=lambda e: (e["date"], size(e), e["code"]))  # noqa: E731
    ex, agm = pick("exdiv"), pick("agm")
    keep = lambda l, n: sorted(sorted(l, key=size)[:n], key=lambda e: (e["date"], size(e), e["code"]))  # noqa: E731
    dis = [e for e in data.events.get("disposal", []) if common(e["code"])]
    slim = lambda e, *ks: {k: e.get(k) for k in ("code", "name", *ks)}  # noqa: E731
    return {
        "until": until, "exdiv_n": len(ex), "agm_n": len(agm),
        "exdiv": [slim(e, "date", "type", "cash", "stock") | {"close": by_code[e["code"]].close if e["code"] in by_code else None} for e in keep(ex, 6)],
        "agm": [slim(e, "date", "type", "elect") for e in keep(agm, 4)],
        "disposal_new": [slim(e, "from", "to") for e in dis if e["from"] >= day and e["from"] <= until],
        "disposal_end": [slim(e, "to") for e in dis if day <= e["to"] <= until and not any(o["code"] == e["code"] and o["to"] > e["to"] for o in dis)],
    }


def news_part(data: Data, day: str, codes: set[str]) -> list[dict]:
    """頁面上提到的股票，從前一個交易日收盤後到現在的公告。標題照原文，不解讀。"""
    prev = max((d for d in data.days if d < day), default="")
    rows = [n for n in data.news if n["code"] in codes and (n["date"] > prev or (n["date"] == prev and n["time"] >= "13:30"))]
    out: list[dict] = []
    for n in sorted(rows, key=lambda n: (n["date"], n["time"], n["code"], n["title"]), reverse=True):
        if sum(o["code"] == n["code"] for o in out) < 2:
            out.append({"code": n["code"], "name": data.names.get(n["code"], n["name"]), "date": n["date"], "time": n["time"], "title": n["title"][:160]})
    return out[:8]


# ---------- 挑重點 ----------
def choose(page: dict) -> tuple[list[dict], bool]:
    """最值得講的三件事，和今天是不是平常的一天。大盤的漲跌和家數固定在最前面講，所以不在這裡重複。"""
    m, rk, cand = page["market"], page["market"]["rank"], []

    def add(group, k, score, **data):
        cand.append({"k": k, "group": group, "score": round(score, 2), **data})

    for k in ("limit_up", "limit_down"):
        if rk.get(k) and m[k] >= 20:
            add("limit", k, rarity(rk[k]), rank=rk[k])
    if m["index"] and abs(m["index"]["pct"]) >= 0.3 and m["up"] + m["down"]:
        share = m["up"] / (m["up"] + m["down"])
        if (m["index"]["pct"] > 0 and share < 0.45) or (m["index"]["pct"] < 0 and share > 0.55):
            add("diverge", "diverge", 5.5)
    for k in ("value_high", "value_low"):
        if rk.get(k):
            add("value", k, rarity(rk[k]) - (0 if k == "value_high" else 0.7), rank=rk[k])
    if abs(m["before"]) >= 4 and m["streak"] in (1, -1):
        add("streak", "streak_end", 3 + abs(m["before"]) / 4, n=m["before"])
    elif abs(m["streak"]) >= 4:
        add("streak", "streak", 2.5 + abs(m["streak"]) / 4, n=m["streak"])
    # 大跌之後的一段時間，「創新低」天天都很多，所以家數夠多才算
    for k in ("hi", "lo"):
        if rk.get(k) and m[k] and m[k] >= 60:
            add("hilo", f"new_{k}", rarity(rk[k]) - 0.8, rank=rk[k])
    for s in page["sectors"]:
        if s["chg"] >= 1 and s["rank"]:
            # 一檔股票就佔了一半以上的，其實是個股的事，往後排
            add("sector", "sector", rarity(s["rank"]) * 0.4 + min(s["z"], 4) * 0.4 + min(s["chg"], 5) * 0.5 - (1.5 if s["top"]["part"] >= 50 else 0), name=s["name"])
    margin = page["chips"].get("margin")
    if margin:
        for k in ("up", "down"):
            if margin[k] and (margin["chg"] > 0) == (k == "up"):
                add("margin", f"margin_{k}", rarity(margin[k]) - 0.6, rank=margin[k])
    if page["unusual"]:
        # 列表照分數排，但重點先挑成交值 10 億以上的，太小的公司多數人沒聽過
        top = next((r for r in page["unusual"] if r["value"] >= 10), page["unusual"][0])
        add("stock", "stock", 2.6 + min(top["score"], 20) / 10, code=top["code"])

    best: dict[str, dict] = {}
    for c in cand:
        if c["group"] not in best or c["score"] > best[c["group"]]["score"]:
            best[c["group"]] = c
    order = sorted(best.values(), key=lambda c: (-c["score"], c["k"]))
    # 個股和產業每天都有，所以「平常的一天」只看大盤層級的數字
    quiet = not any(c["score"] >= 3 for c in order if c["group"] not in ("sector", "stock")) and max(
        [rarity(rk.get(k)) for k in ("up", "down", "avg_up", "avg_down")]) < 3 and not (m["index"] and abs(m["index"]["pct"]) >= 1.5)
    picks = [c for c in order if c["score"] >= 2.5 or c["group"] in ("sector", "stock")][:3]
    return [{k: v for k, v in c.items() if k not in ("group", "score")} for c in picks], quiet


def build(data: Data, day: str, live: bool, old: dict | None = None) -> dict:
    stocks = stocks_on(data, day)
    by_code = {s.code: s for s in stocks}
    liquid = [s for s in stocks if s.value >= MIN_VALUE and s.pct is not None and not s.fresh]
    unusual = []
    for s in liquid:
        tags, score = s.tags()
        if tags and score >= 3:
            unusual.append(s.row(ind=s.ind, tags=tags, score=round(score, 2)))
    unusual.sort(key=lambda r: (-r["score"], r["code"]))
    movers = [s for s in liquid if s.pct]
    top = lambda sign: [s.row(limit=limit_hit(s.bars, len(s.bars) - 1)) for s in sorted(movers, key=lambda s: (-s.pct * sign, -s.value, s.code))[:5] if s.pct * sign > 0]  # noqa: E731
    big = sorted((s for s in stocks if s.pct is not None), key=lambda s: (-s.mcap, s.code))[:10]
    chips, missing = chips_part(data, day, stocks)
    page = {
        "v": 1, "date": day, "prev": max((d for d in data.days if d < day), default=None),
        "market": market_part(data, day, stocks), "sectors": sector_part(data, day, stocks),
        "unusual": unusual[:8], "gainers": top(1), "losers": top(-1), "big": [s.row(mcap=_r(s.mcap / 1e4, 1)) for s in big],
        "chips": chips,
    }
    if page["market"]["index"] is None:
        missing.append("index")
    if live:
        page["ahead"] = ahead_part(data, day, by_code)
        page["disposal"] = sorted(e["code"] for e in data.events.get("disposal", []) if e["from"] <= day <= e["to"])
        page["holders"] = holders_part(data, day, stocks)
        page["rev"] = revenue_part(data, day, stocks)
        shown = {r["code"] for r in (*page["unusual"], *page["gainers"], *page["losers"], *page["big"], *chips["rows"])}
        page["news"] = news_part(data, day, shown)
    elif old:
        page.update({k: old[k] for k in LIVE_KEYS if k in old})
    if "ahead" not in page:
        missing += ["ahead", "news"]
    page["missing"] = missing
    page["picks"], page["quiet"] = choose(page)
    sectors = page["sectors"]
    page["sectors"] = {"in": [s for s in sectors if s["chg"] > 0][:4], "out": [s for s in sectors[::-1] if s["chg"] < 0][:4]}
    # 重點裡提到的產業一定要找得到
    for p in page["picks"]:
        if p["k"] == "sector" and all(s["name"] != p["name"] for s in page["sectors"]["in"]):
            page["sectors"]["in"][-1] = next(s for s in sectors if s["name"] == p["name"])
    return page


# ---------- 寫檔 ----------
def _write(path: Path, obj) -> None:
    """先寫暫存檔再換過去，中途失敗不會留下半個檔案。"""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def summary(page: dict) -> dict:
    """清單上一天一列。"""
    m = page["market"]
    return {"date": page["date"], "up": m["up"], "down": m["down"], "avg": m["avg"], "index": m["index"] and [m["index"]["chg"], m["index"]["pct"]]}


def run(data_dir: Path, day: str | None = None, past: int = 0) -> list[str]:
    data = Data(data_dir)
    out = data.dir / "recap"
    out.mkdir(exist_ok=True)
    enough = data.ready[MIN_DAYS - 1:] if len(data.ready) >= MIN_DAYS else data.ready[-1:]
    if not enough:
        return []
    latest = data.days[-1]
    path = lambda d: out / f"{d}.json"  # noqa: E731
    if day:
        if day not in data.ready:
            raise SystemExit(f"{day} 沒有完整的行情資料")
        todo = [day]
    else:
        todo = [d for d in enough[-max(past, 5):] if not path(d).exists()]
        if past or data.ready[-1] == latest:
            todo.append(data.ready[-1])          # 最新一天每次都重做：晚一點的那次資料比較齊
        # 前一天的融資融券晚到了，就把那天補完整
        for d in enough[-3:-1]:
            old = data._read(path(d), None)
            if old and "margin" in old["missing"] and data.margin_change(d) is not None:
                todo.append(d)
    pages = {d: build(data, d, live=d == latest, old=data._read(path(d), None)) for d in sorted(set(todo))}
    for d, page in pages.items():
        _write(path(d), page)
    days = [summary(data._read(p, None)) for p in sorted(out.glob("20*.json"), reverse=True)]
    _write(out / "index.json", days)
    return sorted(pages)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--data-dir", type=Path, default=ROOT / "site" / "data")
    ap.add_argument("--day", help="只重做這一天 YYYY-MM-DD")
    ap.add_argument("--past", type=int, default=0, help="補做過去幾個交易日（已經有的不動）")
    args = ap.parse_args(argv)
    done = run(args.data_dir, args.day, args.past)
    print("盤後重點：" + ("、".join(done) if done else "沒有可以做的日子"))


if __name__ == "__main__":
    main()
