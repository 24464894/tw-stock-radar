"""總經數據的公布日。寫成 site/data/macro.json，只有日期，沒有數字。

日期是各國官方在前一年底就排好的整年時間表，一年抄一次，寫在下面的 TAIWAN 和 US。每年 12 月要補上新的一年
(怎麼補見 docs/改UI指南.md 的「總經公布日」)，快用完時每日更新會留下警告，網頁也會寫排到哪一天。
美國 GDP 和個人消費物價有官方的機器可讀檔，每晚對一次，改期會自動跟著改；其他的改期要手動改。

  {"until": 排到哪一天, "checked": 抄下來的日期, "rows": [{"d": 台灣日期, "t": "HH:MM" 台灣時間或 null, "id": 哪一項, "p": "2026-12" | "2026Q4" | null, "by": 最晚這天公布是 1}]}
每一項叫什麼、重不重要寫在 site/js/agenda.js。
"""

from __future__ import annotations

import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

CHECKED = "2027-01-02"
TAIPEI, NY = timezone(timedelta(hours=8)), ZoneInfo("America/New_York")
# 抄自哪裡。授權：主計總處和中央銀行的網站都採「政府資料開放授權條款-第1版」，要寫出處 (stat.gov.tw/cp.aspx?n=3164、cbc.gov.tw/tw/cp-307-36676-DE020-1.html)；
# 美國三個機關都寫明可以自由使用，只請人註明來源 (bls.gov/opub/copyright-information.htm、bea.gov/help/faq/147、federalreserve.gov/disclaimer.htm)。
#   台灣   https://www.stat.gov.tw/News_NoticeCalendar.aspx?n=3717 (財政部、經濟部、國發會、央行從「中央部會預告窗口」進去)
#   央行   https://www.cbc.gov.tw/tw/cp-302-197354-6795d-1.html
#   美國   https://www.bls.gov/schedule/2027/home.htm 、 https://www.bea.gov/news/schedule 、 https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
SOURCES = {"macro_bea": {"name": "U.S. Bureau of Economic Analysis, release schedule", "url": "https://apps.bea.gov/API/signup/release_dates.json"}}


def _months(year: int, days: str, lag: int = 1) -> list[tuple[str, str]]:
    """「1/8 2/12 …」→ [(公布日, 資料月份)]。一年 12 次，第一次公布的是 lag 個月以前的資料。"""
    out = []
    for i, x in enumerate(days.split()):
        m, d = (int(v) for v in x.split("/"))
        k = year * 12 + i - lag
        out.append((date(year, m, d).isoformat(), f"{k // 12}-{k % 12 + 1:02d}"))
    return out


# 台灣：時間都是台灣時間。id → (幾點, [(公布日, 資料期)], 是不是「這天以前」)
TAIWAN = {
    "tw_cpi": ("16:00", _months(2027, "1/8 2/12 3/9 4/9 5/7 6/8 7/7 8/6 9/7 10/7 11/5 12/7"), False),
    "tw_trade": ("16:00", _months(2027, "1/8 2/16 3/9 4/9 5/7 6/8 7/9 8/9 9/9 10/8 11/9 12/8"), False),
    "tw_orders": ("16:00", _months(2027, "1/20 2/24 3/23 4/20 5/20 6/22 7/20 8/20 9/21 10/20 11/23 12/21"), False),
    "tw_ip": ("16:00", _months(2027, "1/26 2/25 3/24 4/23 5/25 6/23 7/23 8/24 9/23 10/27 11/24 12/23"), False),
    "tw_jobs": ("16:00", _months(2027, "1/25 2/25 3/24 4/26 5/24 6/23 7/22 8/23 9/23 10/26 11/22 12/22"), False),
    "tw_light": ("16:00", _months(2027, "1/28 3/8 3/26 4/28 5/27 6/28 7/27 8/27 9/27 10/29 11/26 12/28"), False),
    "tw_money": ("16:20", _months(2027, "1/22 2/26 3/23 4/23 5/24 6/23 7/23 8/23 9/23 10/22 11/23 12/23"), False),
    "tw_pmi": ("16:00", _months(2027, "1/4 2/3 3/10 4/2 5/5 6/3 7/5 8/4 9/3 10/5 11/3 12/3"), True),      # 1/4 是確定的，其他寫的是「以前」
    "tw_gdp_adv": ("16:00", [("2027-01-29", "2026Q4"), ("2027-04-29", "2027Q1"), ("2027-07-30", "2027Q2"), ("2027-10-29", "2027Q3")], False),
    "tw_gdp": ("16:00", [("2027-02-26", "2026Q4"), ("2027-05-31", "2027Q1"), ("2027-08-31", "2027Q2"), ("2027-11-30", "2027Q3")], True),
    "tw_cbc": (None, [("2027-03-18", None), ("2027-06-17", None), ("2027-09-23", None), ("2027-12-16", None)], False),
}
SURE = {("tw_pmi", "2027-01-04")}
# 美國：日期和時間是美東時間，寫進檔案時換成台灣時間
US = {
    "us_jobs": ("08:30", _months(2027, "1/8 2/5 3/5 4/2 5/7 6/4 7/2 8/6 9/3 10/8 11/5 12/3")),
    "us_cpi": ("08:30", _months(2027, "1/13 2/11 3/10 4/13 5/12 6/10 7/14 8/11 9/14 10/14 11/10 12/10")),
    "us_ppi": ("08:30", _months(2027, "1/14 2/12 3/12 4/14 5/13 6/11 7/15 8/10 9/10 10/15 11/12 12/15")),
    "us_pce": ("08:30", _months(2027, "1/28 2/25 3/31 4/29 5/27 6/25 7/29 8/25 9/30 10/28 11/24 12/22")),
    "us_gdp": ("08:30", [(d, q) for d, q in zip(
        ("2027-01-28", "2027-02-25", "2027-03-31", "2027-04-29", "2027-05-27", "2027-06-25", "2027-07-29", "2027-08-25", "2027-09-30", "2027-10-28", "2027-11-24", "2027-12-22"),
        [x for q in ("2026Q4", "2027Q1", "2027Q2", "2027Q3") for x in [q] * 3], strict=True)]),
    # 兩天會議的第二天下午兩點公布。2027/10/26-27 那次只討論長期策略，官方說不做利率決議，所以沒有列
    "us_fomc": ("14:00", [(d, None) for d in ("2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15", "2027-11-17")]),
}
BEA = {"us_pce": "Personal Income and Outlays", "us_gdp": "Gross Domestic Product"}


def _taipei(day: str, clock: str) -> tuple[str, str]:
    t = datetime.fromisoformat(f"{day}T{clock}").replace(tzinfo=NY).astimezone(TAIPEI)
    return t.date().isoformat(), t.strftime("%H:%M")


def parse_bea(text: str) -> dict[str, list[str]]:
    """官方的公布時間 (UTC) → 美東的 [「日期T時間」]。"""
    doc, out = json.loads(text), {}
    for key, name in BEA.items():
        out[key] = sorted({datetime.fromisoformat(x).astimezone(NY).strftime("%Y-%m-%dT%H:%M") for x in doc[name]["release_dates"]})
    return out


def _moved(key: str, clock: str, plan: list[tuple[str, str]], bea: dict | None) -> list[tuple[str, str, str]]:
    """官方今年的次數跟時間表一樣，就照順序換成官方最新的日期；不一樣就不敢猜是哪一期，維持原來的。"""
    year = plan[0][0][:4]
    now = [x for x in (bea or {}).get(key, []) if x.startswith(year)]
    if len(now) == len(plan) and all(abs((date.fromisoformat(a[:10]) - date.fromisoformat(b)).days) <= 75 for a, (b, _) in zip(now, plan, strict=True)):
        return [(a[:10], a[11:], p) for a, (_, p) in zip(now, plan, strict=True)]
    return [(d, clock, p) for d, p in plan]


def build(bea: dict | None = None) -> dict:
    rows = [{"d": d, "t": t, "id": k, "p": p, **({"by": 1} if by and (k, d) not in SURE else {})} for k, (t, plan, by) in TAIWAN.items() for d, p in plan]
    for k, (clock, plan) in US.items():
        for d, c, p in _moved(k, clock, plan, bea):
            day, t = _taipei(d, c)
            rows.append({"d": day, "t": t, "id": k, "p": p})
    rows.sort(key=lambda r: (r["d"], r["t"] or "", r["id"]))
    last = max(d for _, plan, _ in TAIWAN.values() for d, _ in plan)
    return {"until": f"{last[:4]}-12-31", "checked": CHECKED, "rows": rows}


def update(data_dir: Path, fetch, today: date) -> None:
    doc = build(fetch("macro_bea", parse_bea))
    (data_dir / "macro.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    left = (date.fromisoformat(doc["until"]) - today).days
    if left < 31:
        print(f"[warn] macro: 總經公布日只排到 {doc['until']}，要補新的一年 (fetcher/macro.py)", file=sys.stderr)
