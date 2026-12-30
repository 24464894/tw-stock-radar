"""美股財報：美國證管會 (SEC) 公開的申報數字，整理成每家公司一行，存進 us-data/fin.json。

    python -m fetcher.iex.fin            一個星期抓一次，還沒到就不抓
    python -m fetcher.iex.fin --all      現在就抓

資料是 SEC 的 frames API：一次拿到「所有公司、某一季、某一個科目」。SEC 網站上的資訊是公開資訊，可以複製和散布
（https://www.sec.gov/files/privacy.htm），不能用 SEC 的標誌。自動程式要在 User-Agent 寫聯絡方式、每秒最多 10 次，這裡跟 splits.py 共用。

要知道的事：
  * 只有用美國會計準則、美元申報的公司。台積電 ADR 這種外國公司報的是自己的格式，這裡沒有；ETF 也沒有財報。
  * 每家公司的會計年度不一樣，所以用「季底是哪一天」來記，不寫第幾季。
  * 第四季通常不單獨申報，只報全年。用全年減掉前三季推算，並且記號 (est)。
  * 公司事後更正的，會用最後一次申報的數字。
"""
import datetime as dt
import json
import sys
import time
import urllib.error
from pathlib import Path

from fetcher.iex.build import latest, read
from fetcher.iex.collect import STORE
from fetcher.iex.splits import Sec

FILE = STORE / "fin.json"
YEARS, QUARTERS = 6, 14             # 全年抓幾年、單季抓幾季（一年前的同一季要留著算年增）
EVERY = 6                           # 隔幾天抓一次。整份重抓，公司事後更正的才會換掉；SEC 希望大家只抓需要的，所以不天天抓
BUDGET = 1500                       # 最多跑幾秒
# 每一項可能用的科目，前面的優先。銀行、保險、租賃用的常常不一樣
FLOW = {
    "rev": ("Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerIncludingAssessedTax"),
    "gross": ("GrossProfit",),
    "op": ("OperatingIncomeLoss",),
    "net": ("NetIncomeLoss", "ProfitLoss"),
    "eps": ("EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"),
}
STOCK = {"equity": ("StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest")}
KEYS = [*FLOW, *STOCK]
SIDE = {"eps": "USD-per-shares"}


def quarters(today: dt.date, n: int) -> list[str]:
    """這一季和以前的，共 n 個：CY2026Q4、CY2026Q3 …。這一季還沒過完，但 11 月底結帳的公司會算在裡面"""
    y, q = today.year, (today.month + 2) // 3
    out = []
    while len(out) < n:
        if q == 0:
            y, q = y - 1, 4
        out.append(f"CY{y}Q{q}")
        q -= 1
    return out


def frame(sec: Sec, tag: str, unit: str, period: str) -> list[dict]:
    try:
        return json.loads(sec.get(f"https://data.sec.gov/api/xbrl/frames/us-gaap/{tag}/{unit}/{period}.json"))["data"]
    except urllib.error.HTTPError as err:
        if err.code == 404:                  # 那一季還沒有人用這個科目
            return []
        raise


def collect(sec: Sec, ciks: set[int], periods: list[str], until: float) -> dict | None:
    """回傳 {cik: {科目: {(開始, 結束): 值}}}，餘額的開始是空字串。時間不夠就是 None"""
    out: dict[int, dict] = {}
    for period in periods:
        jobs = [(tag, SIDE.get(k, "USD"), period) for k, tags in FLOW.items() for tag in tags]
        if "Q" in period:
            jobs += [(tag, "USD", period + "I") for tags in STOCK.values() for tag in tags]
        for tag, unit, p in jobs:
            if time.time() > until:
                return None
            for r in frame(sec, tag, unit, p):
                if r["cik"] in ciks:
                    out.setdefault(r["cik"], {}).setdefault(tag, {})[(r.get("start", ""), r["end"])] = r["val"]
    return out


def days(a: str, b: str) -> int:
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def choose(facts: dict, tags: tuple) -> dict:
    """同一項只用一個科目，不然今年和去年比的是不同的東西。用最近一年半有最多期的，一樣多就用前面的；它沒有的舊日子才用別的補"""
    have = [facts[t] for t in tags if facts.get(t)]
    if not have:
        return {}
    last = max(e for f in have for _, e in f)
    recent = lambda f: sum(days(e, last) < 550 for _, e in f)
    best = max(have, key=recent)             # max 遇到一樣大的取第一個
    first = min(e for _, e in best)
    return {**{k: v for f in reversed(have) for k, v in f.items() if k[1] < first}, **best}


def tidy(facts: dict) -> dict | None:
    """一家公司 → { q: [[季底, 營收, 毛利, 營業利益, 淨利, EPS, 股東權益, 第四季是不是推算的]], y: [[年底, …一樣的五個…, 股東權益]] }，舊的在前"""
    flow = {k: choose(facts, tags) for k, tags in FLOW.items()}
    equity = {e: v for (_, e), v in choose(facts, STOCK["equity"]).items()}
    quarter = {k: {e: v for (s, e), v in f.items() if 80 <= days(s, e) <= 100} for k, f in flow.items()}
    year = {k: {e: (s, v) for (s, e), v in f.items() if 340 <= days(s, e) <= 380} for k, f in flow.items()}
    guessed = set()
    for k, f in year.items():
        for end, (start, total) in f.items():
            if end in quarter[k]:
                continue
            part = sorted(e for e in quarter[k] if start < e < end and days(e, end) > 60)
            # 剛好三季，最後一季離年底一季，才能用減的
            if len(part) == 3 and 80 <= days(part[-1], end) <= 105 and days(start, part[0]) <= 105:
                v = total - sum(quarter[k][e] for e in part)
                quarter[k][end] = round(v, 2) if k == "eps" else v
                guessed.add(end)
    row = lambda e, get: [e, *(get(k, e) for k in FLOW), equity.get(e)]
    qs = [row(e, lambda k, e: quarter[k].get(e)) + ([1] if e in guessed else []) for e in sorted({e for k in ("rev", "net") for e in quarter[k]})]
    ys = [row(e, lambda k, e: year[k].get(e, (0, None))[1]) for e in sorted({e for k in ("rev", "net") for e in year[k]})]
    return {"q": qs[-QUARTERS:], "y": ys[-YEARS:]} if qs or ys else None


def save(doc: dict, path: Path) -> None:
    """一家公司一行，git 才看得出哪幾家有變"""
    lines = [json.dumps(k) + ":" + json.dumps(v, separators=(",", ":")) for k, v in sorted(doc["firms"].items(), key=lambda x: int(x[0]))]
    head = json.dumps({"date": doc["date"], "codes": doc["codes"]}, separators=(",", ":"))[:-1]
    path.write_text(head + ',"firms":{\n' + ",\n".join(lines) + "\n}}\n", encoding="utf-8")


def load(path: Path = FILE) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"date": "", "codes": {}, "firms": {}}


def main(argv: list[str]) -> None:
    today, old, sec = dt.date.today(), load(), Sec()
    if old["date"] and "--all" not in argv and (today - dt.date.fromisoformat(old["date"])).days < EVERY:
        return print(f"{old['date']} 抓過，還不到 {EVERY} 天")
    codes = {}
    for code in sorted({r["code"] for p in latest(5) for r in read(p)}):
        cik = sec.cik(code)
        if cik:
            codes[code] = int(cik)
    got = collect(sec, set(codes.values()), quarters(today, QUARTERS) + [f"CY{today.year - i}" for i in range(YEARS + 1)], time.time() + BUDGET)
    if got is None:
        raise SystemExit("時間到了還沒抓完，這次不存，留著上次的")
    alive = f"{today - dt.timedelta(days=550)}"                       # 一年半沒有新數字的，多半下市或不再申報
    firms = {str(c): t for c, f in got.items() if (t := tidy(f)) and max(r[-1][0] for r in t.values() if r) > alive}
    if len(firms) < len(old["firms"]) * 0.8:
        raise SystemExit(f"只有 {len(firms)} 家，比上次少太多，可能有問題，這次不存")
    save({"date": today.isoformat(), "codes": {k: v for k, v in codes.items() if str(v) in firms}, "firms": firms}, FILE)
    print(f"{len(firms)} 家公司，問了 SEC {sec.count} 次")


if __name__ == "__main__":
    main(sys.argv[1:])
