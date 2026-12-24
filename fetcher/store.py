"""把每天的資料累積成每檔股票一個 JSON 檔，並產生給選股用的快照 (snapshot).

資料夾結構 (data_dir 預設是 site/data)：
  daily/<代號>.json   每檔股票的日 K、三大法人、融資融券歷史
  stocks.json         股票清單 (代號、名稱、市場)
  snapshot.json       每檔股票最新一天的指標，網頁的條件選股就是篩這個檔
  meta.json           更新日期、資料來源、各來源狀態
"""

from __future__ import annotations

import json
from pathlib import Path

from . import enrich
from . import indicators as ind


def _r(v, nd=2):
    return None if v is None else round(v, nd)


class Store:
    def __init__(self, data_dir: Path):
        self.dir = Path(data_dir)
        self.daily = self.dir / "daily"
        self.daily.mkdir(parents=True, exist_ok=True)
        self._cache: dict[str, dict] = {}
        self.gaps: dict[str, list[str]] = self._load_gaps()

    def _load_gaps(self) -> dict[str, list[str]]:
        """歷史資料裡整個市場都缺的日子 (backfill 時記在 meta.json)。"""
        p = self.dir / "meta.json"
        return json.loads(p.read_text(encoding="utf-8")).get("backfill", {}).get("gaps", {}) if p.exists() else {}

    # ---------- 讀寫單檔 ----------
    def load(self, code: str) -> dict:
        if code in self._cache:
            return self._cache[code]
        p = self.daily / f"{code}.json"
        if p.exists():
            doc = json.loads(p.read_text(encoding="utf-8"))
        else:
            doc = {"code": code, "name": "", "market": "", "bars": [], "insti": [], "margin": []}
        doc.setdefault("insti", [])
        doc.setdefault("margin", [])
        self._cache[code] = doc
        return doc

    def save_all(self) -> None:
        for code, doc in self._cache.items():
            _mark_not_comparable(doc["bars"], self.gaps.get(doc["market"], []))
            _fill_margin_gaps(doc)
            p = self.daily / f"{code}.json"
            p.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def codes(self) -> list[str]:
        return sorted(p.stem for p in self.daily.glob("*.json"))

    @staticmethod
    def _upsert(rows: list, rec: list) -> None:
        """rows 依日期排序，同一天就覆蓋 (重跑同一天不會重複)。"""
        d = rec[0]
        for i in range(len(rows) - 1, -1, -1):
            if rows[i][0] == d:
                rows[i] = rec
                return
            if rows[i][0] < d:
                rows.insert(i + 1, rec)
                return
        rows.insert(0, rec)

    # ---------- 寫入一天的資料 ----------
    def put_bar(self, q: dict, day: str, market: str) -> None:
        doc = self.load(q["code"])
        doc["name"] = q["name"] or doc["name"]
        doc["market"] = market
        o = q["open"] if q["open"] is not None else q["close"]
        h = q["high"] if q["high"] is not None else max(o, q["close"])
        lo = q["low"] if q["low"] is not None else min(o, q["close"])
        vol = round((q["volume"] or 0) / 1000)  # 股 → 張
        bar = [day, o, h, lo, q["close"], vol]
        if q.get("change") is not None:
            bar.append(q["change"])  # 官方漲跌 (相對參考價，除權息日也正確)
        self._upsert(doc["bars"], bar)

    def put_insti(self, r: dict, day: str) -> None:
        doc = self.load(r["code"])
        lots = lambda v: None if v is None else round(v / 1000)  # noqa: E731 股 → 張
        self._upsert(doc["insti"], [day, lots(r["foreign"]), lots(r["trust"]), lots(r["dealer"]), lots(r["total"])])

    def put_margin(self, r: dict, day: str) -> None:
        doc = self.load(r["code"])
        self._upsert(doc["margin"], [day, r["margin"], r["margin_prev"], r["short"], r["short_prev"]])

    def put_row(self, code: str, key: str, row: list) -> None:
        """extras.py 的其他資料 (估值、集保、月營收…)，每列第一格是日期。"""
        self._upsert(self.load(code).setdefault(key, []), row)

    # ---------- 判斷官方資料是不是還沒更新 (stale) ----------
    def looks_stale_quotes(self, rows: list[dict], day: str) -> bool:
        """沒有日期欄位時用：如果大多數股票的 OHLCV 跟我們存的最後一天一模一樣，
        而且最後一天比 day 早，代表官方還沒更新 (例如假日或太早抓)。"""
        same = compared = 0
        for q in rows[:300]:
            doc = self.load(q["code"])
            if not doc["bars"]:
                continue
            last = doc["bars"][-1]
            if last[0] >= day:
                continue
            compared += 1
            vol = round((q["volume"] or 0) / 1000)
            if [last[4], last[5]] == [q["close"], vol]:
                same += 1
        return compared >= 20 and same / compared >= 0.9

    def looks_stale_margin(self, rows: list[dict], day: str) -> bool:
        same = compared = 0
        for r in rows[:300]:
            doc = self.load(r["code"])
            if not doc["margin"]:
                continue
            last = doc["margin"][-1]
            if last[0] >= day:
                continue
            compared += 1
            if [last[1], last[2], last[3]] == [r["margin"], r["margin_prev"], r["short"]]:
                same += 1
        return compared >= 20 and same / compared >= 0.9

    # ---------- 快照 ----------
    def build_snapshot(self) -> list[dict]:
        out = []
        profile = self._json("profile.json", {})
        events = enrich.index_events(self._json("events.json", {}))
        for code in self.codes():
            doc = self.load(code)
            snap = snapshot_for(doc)
            if snap:
                out.append(enrich.extend(doc, snap, profile, events))
        enrich.rank_strength(out)
        return out

    def build_market(self) -> dict:
        docs = [self.load(c) for c in self.codes()]
        return enrich.build_market(docs, self._json("profile.json", {}), self.gaps, self._json("index.json", []))

    def _json(self, name: str, default):
        p = self.dir / name
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def _mark_not_comparable(bars: list, gap_days: list[str]) -> None:
    """除權息或恢復交易當天，證交所的漲跌欄位是 0，意思是「不跟前一天比」，不是平盤。
    這種日子改記成 None，網頁會顯示「—」而不是 0%。"""
    for prev, bar in zip(bars, bars[1:]):
        if len(bar) > 6 and bar[6] == 0 and prev[4] != bar[4]:
            missing_day = any(prev[0] < g < bar[0] for g in gap_days)
            if not (missing_day and 0.8 < bar[4] / prev[4] < 1.25):  # 只是我們少一天資料，官方說平盤就是平盤
                bar[6] = None


def _fill_margin_gaps(doc: dict) -> None:
    """某天的融資融券檔沒抓到時，用下一個交易日檔案裡官方寫的「前日餘額」補回那天的餘額。
    只補一天的洞；那天自己的前日餘額不知道，記 None，所以不會有假的增減。"""
    rows = doc.get("margin", [])
    if len(rows) < 2:
        return
    have = {r[0] for r in rows}
    days = [b[0] for b in doc["bars"]]
    pos = {d: i for i, d in enumerate(days)}
    add = []
    for r in rows:
        i = pos.get(r[0], 0)
        if i > 0 and days[i - 1] not in have and days[i - 1] > rows[0][0] and r[2] is not None:
            add.append([days[i - 1], r[2], None, r[4], None])
    if add:
        doc["margin"] = sorted(rows + add)


def _streak(values: list) -> int:
    """從最後一天往回數，連續大於 0 的天數 (例如投信連買天數)。"""
    n = 0
    for v in reversed(values):
        if v is not None and v > 0:
            n += 1
        else:
            break
    return n


def snapshot_for(doc: dict) -> dict | None:
    bars = doc["bars"]
    if not bars:
        return None
    dates = [b[0] for b in bars]
    # 分割、減資之後，指標只用新基準的 K 線算
    start = ind.last_break(bars)
    seg = bars[start:]
    highs = [b[2] for b in seg]
    lows = [b[3] for b in seg]
    closes = [b[4] for b in seg]
    vols = [b[5] for b in seg]
    day = dates[-1]
    close = closes[-1]

    ma5, ma10, ma20, ma60 = (ind.sma(closes, n) for n in (5, 10, 20, 60))
    vol_ma20 = ind.sma(vols, 20)
    k, d = ind.kd(highs, lows, closes)
    dif, dea, osc = ind.macd(closes)
    rsi6 = ind.rsi(closes, 6)
    rsi14 = ind.rsi(closes, 14)

    official_chg = bars[-1][6] if len(bars[-1]) > 6 else None
    if len(bars[-1]) > 6:
        # None = 除權息或恢復交易當天，沒有可比的漲跌幅
        chg_pct = official_chg / (close - official_chg) * 100 if official_chg is not None and close - official_chg > 0 else None
    else:
        prev_close = closes[-2] if len(closes) > 1 else None
        chg_pct = (close / prev_close - 1) * 100 if prev_close else None
    high20_prev = max(highs[-21:-1]) if len(highs) > 20 else None

    # 三大法人：只算跟 K 線同一批交易日的資料
    insti_by_day = {r[0]: r for r in doc.get("insti", [])}
    today_insti = insti_by_day.get(day)
    last5 = [insti_by_day[x] for x in dates[-5:] if x in insti_by_day]

    def s5(idx):
        vals = [r[idx] for r in last5 if r[idx] is not None]
        return sum(vals) if vals else None

    insti_rows = [insti_by_day.get(x) for x in dates]
    trust_streak = _streak([r[2] if r else None for r in insti_rows]) if today_insti else None
    foreign_streak = _streak([r[1] if r else None for r in insti_rows]) if today_insti else None

    margin_by_day = {r[0]: r for r in doc.get("margin", [])}
    # 融資融券晚上才公布，官方偶爾也會缺一天：當天沒有就用前一個交易日的，並記下日期讓網頁標出來
    lag = 1 if day not in margin_by_day and len(dates) > 1 and dates[-2] in margin_by_day else 0
    m_today = margin_by_day.get(dates[-1 - lag])
    m_5ago = enrich.nearest(margin_by_day, dates, 5 + lag)

    def last(series):
        return series[-1] if series else None

    def above(a, b):
        return None if a is None or b is None else a > b

    snap = {
        "code": doc["code"],
        "name": doc["name"],
        "market": doc["market"],
        "date": day,
        "days": len(bars),
        "since": dates[start] if start else None,
        "close": close,
        "chg_pct": _r(chg_pct),
        "volume": vols[-1],
        "vol_ma20": _r(last(vol_ma20), 0),
        "vol_ratio": _r(vols[-1] / last(vol_ma20)) if last(vol_ma20) else None,
        "ma5": _r(last(ma5)),
        "ma10": _r(last(ma10)),
        "ma20": _r(last(ma20)),
        "ma60": _r(last(ma60)),
        "bias20": _r((close / last(ma20) - 1) * 100) if last(ma20) else None,
        "high20": high20_prev,
        "k": _r(last(k)),
        "d": _r(last(d)),
        "dif": _r(last(dif), 3),
        "dea": _r(last(dea), 3),
        "osc": _r(last(osc), 3),
        "rsi6": _r(last(rsi6)),
        "rsi14": _r(last(rsi14)),
        # 交叉訊號 (crossover signals)
        "kd_golden": ind.crossed_up(k, d),
        "kd_death": ind.crossed_down(k, d),
        "macd_golden": ind.crossed_up(dif, dea),
        "macd_death": ind.crossed_down(dif, dea),
        "ma5_cross_ma20": ind.crossed_up(ma5, ma20),
        "above_ma20": above(close, last(ma20)),
        "above_ma60": above(close, last(ma60)),
        "break_high20": above(close, high20_prev),
        # 籌碼 (chips)，單位：張
        "has_insti": today_insti is not None,
        "foreign": today_insti[1] if today_insti else None,
        "trust": today_insti[2] if today_insti else None,
        "dealer": today_insti[3] if today_insti else None,
        "insti_total": today_insti[4] if today_insti else None,
        "foreign_5d": s5(1) if today_insti else None,
        "trust_5d": s5(2) if today_insti else None,
        "insti_5d": s5(4) if today_insti else None,
        "foreign_streak": foreign_streak,
        "trust_streak": trust_streak,
        "margin": m_today[1] if m_today else None,
        "margin_chg": (m_today[1] - m_today[2]) if m_today and m_today[1] is not None and m_today[2] is not None else None,
        "margin_chg_5d": (m_today[1] - m_5ago[1]) if m_today and m_5ago and m_today[1] is not None and m_5ago[1] is not None else None,
        "short": m_today[3] if m_today else None,
        "short_chg": (m_today[3] - m_today[4]) if m_today and m_today[3] is not None and m_today[4] is not None else None,
    }
    if lag:
        snap["margin_date"] = dates[-2]
    return snap
