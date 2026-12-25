"""美股拆股：從價格找出一天跳很多的股票，再到美國證管會（SEC）的公告核對。

公告裡要同時有「拆股比例」和「生效日」，而且跟價格跳動對得上，才算確認。對不上的只記成「原因不明的跳動」，不還原。
存好的原始價格不改，還原只在做網站檔案時套用（build.py）。

    python -m fetcher.iex.splits                 查 us-data/ 裡還沒查過的跳動，結果存進 us-data/splits.json
    python -m fetcher.iex.splits --known 檔案    用過去已知的拆股檢查程式認不認得，不存檔

SEC 的規定：每秒最多 10 次，要在 User-Agent 寫聯絡方式。這裡一秒最多 5 次，信箱用網站頁尾公開的那個。
"""
import datetime as dt
import html
import json
import math
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from fetcher.iex.build import MIN_AMOUNT, latest, read
from fetcher.iex.collect import ROOT, STORE

FILE = STORE / "splits.json"
JUMP = 1.2                  # 開盤跟前一天收盤差這麼多倍以上才去查
BIG = 1.8                   # 跳這麼多倍的一定查。比這小的，只查 IEX 成交值夠大、網站會顯示的股票
BUDGET = 900                # 一次最多查幾秒，沒查完的下次再查
AGAIN = 21                  # 沒查到的，這麼多天內每次都再查。公告有時候晚幾天才有
BEFORE, AFTER = 100, 10     # 看生效日前後幾天的公告
MOST = 30                   # 一檔最多看幾份公告
FORMS = {"8-K", "8-K/A", "6-K", "6-K/A", "497", "497K", "DEF 14C", "424B3"}
ITEMS = {"3.01", "3.03", "5.03", "5.07", "7.01", "8.01", "9.01"}         # 8-K 只看可能寫到拆股的項目
SMALL = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen").split()
TENS = dict(zip("twenty thirty forty fifty sixty seventy eighty ninety".split(), range(20, 100, 10)))
WORDS = {**{w: i for i, w in enumerate(SMALL)}, **TENS, **{f"{t}-{u}": n + i for t, n in TENS.items() for i, u in enumerate(SMALL[:10]) if i},
         "hundred": 100, "one hundred": 100, "one-hundred": 100}
NUM = r"(?:(?:" + "|".join(sorted(map(re.escape, WORDS), key=len, reverse=True)) + r")(?:\s*\(\s*\d+(?:\.\d+)?\s*\))?|\d+(?:\.\d+)?)"
PAIR = re.compile(rf"(?<![\w.:/-])({NUM})\s?(?:-\s?(?:for|to)\s?-|\s(?:for|to)\s|:)\s?({NUM})(?![\w:/]|\.\d|-\d)", re.I)
EVERY = re.compile(rf"\b(?:every|each)\s+({NUM})\s[^.;]{{0,220}}?\b(?:into|for|become|to)\s+(?:the\s+right\s+to\s+receive\s+)?({NUM})\s", re.I)
SPLIT = re.compile(r"split|consolidat|subdivi|combination of (?:the |its )?(?:issued|outstanding|shares)", re.I)
REVERSE = re.compile(r"reverse|consolidat", re.I)
MONTHS = "January February March April May June July August September October November December".split()
DATE = re.compile(r"\b(" + "|".join(m if len(m) < 4 else f"{m}|{m[:3]}\\.?" for m in MONTHS) + r")\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b", re.I)
WHEN = re.compile(r"effective|split-adjusted|split adjusted|begin(?:s|ning)? trading|commence(?:s|d)? trading|trading on|open(?:ing)? of|market open|ex-date|ex-split|payable|post-split|adjusted basis", re.I)


def contact() -> str:
    """網站頁尾公開的聯絡信箱。測試時可以用環境變數指定"""
    return os.environ.get("SEC_CONTACT") or re.search(r'href="mailto:([^"?]+)"', (ROOT / "site" / "index.html").read_text(encoding="utf-8"))[1]


class Sec:
    def __init__(self):
        self.head, self.last, self.count, self.book = {"User-Agent": f"TradeNiu {contact()}"}, 0.0, 0, None

    def get(self, url: str, most: int | None = None) -> bytes:
        for wait in (2, 10, None):
            time.sleep(max(0.0, self.last + 0.2 - time.time()))
            self.last, self.count = time.time(), self.count + 1
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=self.head), timeout=60) as r:
                    return r.read(most) if most else r.read()
            except urllib.error.HTTPError as e:
                if e.code == 404 or wait is None:
                    raise
            except OSError:
                if wait is None:
                    raise
            time.sleep(wait)
        raise AssertionError

    def cik(self, code: str) -> int | None:
        if self.book is None:
            funds = json.loads(self.get("https://www.sec.gov/files/company_tickers_mf.json"))["data"]
            firms = json.loads(self.get("https://www.sec.gov/files/company_tickers.json")).values()
            self.book = {**{x[3]: x[0] for x in funds}, **{x["ticker"]: x["cik_str"] for x in firms}}
        return self.book.get(code.replace(".", "-"))

    def filings(self, cik: int, day: dt.date) -> list[dict]:
        """生效日前後的公告，離生效日近的先看"""
        first, last = f"{day - dt.timedelta(days=BEFORE)}", f"{day + dt.timedelta(days=AFTER)}"
        doc = json.loads(self.get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json"))["filings"]
        parts = [doc["recent"]] + [json.loads(self.get("https://data.sec.gov/submissions/" + f["name"])) for f in doc["files"] if f["filingFrom"] <= last and f["filingTo"] >= first]
        found = {}
        for p in parts:
            for form, filed, number, items in zip(p["form"], p["filingDate"], p["accessionNumber"], p["items"]):
                if form in FORMS and first <= filed <= last and (form[:3] != "8-K" or ITEMS & set(items.split(","))):
                    found[number] = {"form": form, "filed": filed, "number": number, "cik": cik}
        return sorted(found.values(), key=lambda f: abs((dt.date.fromisoformat(f["filed"]) - day).days))[:MOST]

    def text(self, f: dict) -> str:
        raw = self.get(f"https://www.sec.gov/Archives/edgar/data/{f['cik']}/{f['number'].replace('-', '')}/{f['number']}.txt", 1_500_000)
        return plain(raw.decode("utf-8", "replace"))


def page(f: dict) -> str:
    return f"https://www.sec.gov/Archives/edgar/data/{f['cik']}/{f['number'].replace('-', '')}/{f['number']}-index.htm"


def plain(raw: str) -> str:
    """公告原始檔 → 一整段文字。圖片、試算表、結構化資料這些附件不看"""
    docs = re.findall(r"<DOCUMENT>\s*<TYPE>([^\s<]+)(.*?)</DOCUMENT>", raw, re.S) or [("", raw)]
    raw = " . ".join(body for kind, body in docs if not re.match(r"GRAPHIC|EX-101|XML|ZIP|EXCEL|JSON|PDF", kind))
    raw = re.sub(r"(?is)<(script|style|ix:header)\b.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)</?(?:b|i|u|em|strong|span|font|sup|a|ix:[a-z]+)\b[^>]*>", "", raw)
    raw = html.unescape(re.sub(r"<[^>]*>", " ", raw))
    raw = re.sub(r"[\u2010-\u2015\u2212]", "-", raw).replace("\u200b", "")
    return re.sub(r"\s+", " ", raw)


def number(s: str) -> float:
    s = s.lower()
    inner = re.search(r"\(\s*(\d+(?:\.\d+)?)\s*\)", s)
    return float(inner[1]) if inner else float(WORDS.get(s.strip(), 0) or (s if re.fullmatch(r"\d+(\.\d+)?", s) else 0))


def ratios(text: str) -> list[tuple[int, float]]:
    """公告裡寫到的拆股比例：（位置, 一股變成幾股）。1 拆 10 是 10，10 併 1 是 0.1"""
    out = []
    for m in PAIR.finditer(text):
        near = text[max(0, m.start() - 160):m.end() + 160]
        a, b = number(m[1]), number(m[2])
        if not (a and b) or a == b or not SPLIT.search(near):
            continue
        f = a / b
        tight = text[max(0, m.start() - 70):m.end() + 70]
        if REVERSE.search(tight):                 # 併股有人寫 1-for-10，也有人寫 10-to-1 或 10:1
            f = min(f, 1 / f)
        elif re.search(r"forward", tight, re.I):
            f = max(f, 1 / f)
        out.append((m.start(), f))
    for m in EVERY.finditer(text):
        a, b = number(m[1]), number(m[2])
        if a and b and a != b and SPLIT.search(text[max(0, m.start() - 400):m.end() + 200]):
            out.append((m.start(), b / a))
    return out


def dates(text: str) -> list[tuple[int, dt.date]]:
    """跟「生效、開始以拆股後價格交易」寫在一起的日期"""
    out = []
    for m in DATE.finditer(text):
        near = text[max(0, m.start() - 260):m.end() + 160]
        if WHEN.search(near) and SPLIT.search(text[max(0, m.start() - 500):m.end() + 400]):
            month = next(i for i, x in enumerate(MONTHS, 1) if x[:3].lower() == m[1][:3].lower())
            try:
                out.append((m.start(), dt.date(int(m[3]), month, int(m[2]))))
            except ValueError:
                pass
    return out


def agrees(seen: float, f: float) -> bool:
    """價格跳動跟比例對不對得上。拆股當天股價本來也會漲跌，比例越小要越準"""
    return abs(math.log(seen / f)) <= min(0.4, abs(math.log(f)) * 0.35)


def nearest(seen: float, found: list[float]) -> float | None:
    fits = [f for f in found if agrees(seen, f)]
    return min(fits, key=lambda f: abs(math.log(seen / f))) if fits else None


def around(text: str, width: int = 700) -> str:
    """只留提到拆股的段落，其他幾百頁不用看"""
    out, end = [], 0
    for m in SPLIT.finditer(text):
        a, b = max(end, m.start() - width), min(len(text), m.end() + width)
        if b > a:
            out.append((" ... " if a > end else "") + text[a:b])
            end = b
    return "".join(out)


def confirm(text: str, code: str, form: str, seen: list[float], before: dt.date, day: dt.date) -> float | None:
    """這份公告證不證實 day 這天的拆股。before 是前一個交易日。
    seen：看到的跳動倍數（前一天收盤 ÷ 當天開盤、÷ 當天收盤）"""
    found = [f for _, f in ratios(text)]
    if form.startswith("497"):                    # 一份基金公告會寫很多檔。整份只有一種比例就用它，不然只看代號旁邊寫的
        spots = [m.start() for m in re.finditer(rf"(?<![\w.]){re.escape(code)}(?![\w])", text)]
        if not spots:
            return None
        if len({round(f, 6) for f in found}) > 1:
            found = [f for p, f in ratios(text) if any(-300 <= p - s <= 400 for s in spots)]
    # 公告常寫「某日收盤後生效」，隔一個交易日才用新價格交易
    if not any(before <= d <= day for _, d in dates(text)):
        return None
    for s in seen:
        if (f := nearest(s, found)) is not None:
            return f
    return None


def look(sec: Sec, code: str, seen: list[float], before: dt.date, day: dt.date) -> dict | None:
    cik = sec.cik(code)
    if cik is None:
        return None
    for f in sec.filings(cik, day):
        got = confirm(around(sec.text(f)), code, f["form"], seen, before, day)
        if got is not None:
            return {"factor": round(got, 6), "form": f["form"], "filed": f["filed"], "url": page(f)}
    return None


def jumps(days: list[tuple[str, dict]]) -> list[dict]:
    """days：[(日期, {代號: 那天的資料})]。跟上一次有成交的那天比"""
    last, out = {}, []
    for i, (day, rows) in enumerate(days):
        for code, r in rows.items():
            o, c = float(r["open"]), float(r["close"])
            if code in last:
                j, p = last[code]
                if max(p / o, o / p) >= JUMP:
                    out.append({"code": code, "date": day, "before": days[j][0], "seen": [round(p / o, 4), round(p / c, 4)]})
            last[code] = (i, c)
    return out


def worth(days: list[tuple[str, dict]], found: list[dict]) -> list[dict]:
    """值得去問 SEC 的，跳最多的先查。冷門股每天都有很多檔忽高忽低，不用每檔都問"""
    amounts = {}
    for _, rows in days[-20:]:
        for code, r in rows.items():
            amounts.setdefault(code, []).append(float(r["amount"]))
    size = lambda j: max(j["seen"][0], 1 / j["seen"][0])
    return sorted((j for j in found if size(j) >= BIG or statistics.median(amounts.get(j["code"], [0])) >= MIN_AMOUNT), key=lambda j: -size(j))


def update(days: list[tuple[str, dict]], book: dict, sec: Sec, today: dt.date) -> dict:
    """book：{"splits": [...], "unknown": [...]}。查過而且過了 AGAIN 天的不再查"""
    done = {(x["code"], x["date"]) for x in book["splits"]}
    old = {(x["code"], x["date"]): x for x in book["unknown"]}
    splits, unknown = list(book["splits"]), {}
    start = time.time()
    for j in worth(days, jumps(days)):
        key = (j["code"], j["date"])
        if key in done:
            continue
        if key in old and (today - dt.date.fromisoformat(j["date"])).days > AGAIN:
            continue
        if time.time() - start > BUDGET:
            break
        got = look(sec, j["code"], j["seen"], dt.date.fromisoformat(j["before"]), dt.date.fromisoformat(j["date"]))
        if got:
            splits.append({"code": j["code"], "date": j["date"], **got})
            old.pop(key, None)
        else:
            unknown[key] = {"code": j["code"], "date": j["date"], "times": j["seen"][0]}
    order = lambda x: (x["date"], x["code"])
    return {"splits": sorted(splits, key=order), "unknown": sorted({**old, **unknown}.values(), key=order)}


def load(path: Path = FILE) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"splits": [], "unknown": []}


def known(path: Path) -> None:
    sec, wrong = Sec(), 0
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        code, before, day, seen, want = line.split()[:5]
        begin, clock = sec.count, time.time()
        got = look(sec, code, [float(seen)], dt.date.fromisoformat(before), dt.date.fromisoformat(day))
        factor = got and got["factor"]
        ok = (factor is None) if want == "-" else factor is not None and abs(factor / eval_ratio(want) - 1) < 0.01
        wrong += not ok
        print("對" if ok else "錯", code, day, f"跳動 {seen}", f"應該 {want}", f"查到 {got}", f"{sec.count - begin} 次 {time.time() - clock:.0f} 秒", flush=True)
    print(f"錯 {wrong} 個，共問 SEC {sec.count} 次")


def eval_ratio(s: str) -> float:
    a, b = s.split(":")
    return float(a) / float(b)


def main(argv: list[str]) -> None:
    if argv[:1] == ["--known"]:
        return known(Path(argv[1]))
    if argv[:1] == ["--why"]:                     # 看某一檔為什麼沒查到：--why 代號 前一交易日 當天
        code, before, day = argv[1:4]
        sec = Sec()
        cik = sec.cik(code)
        for f in sec.filings(cik, dt.date.fromisoformat(day)) if cik else []:
            t = around(sec.text(f))
            print(f["form"], f["filed"], page(f), "比例", sorted({round(x, 4) for _, x in ratios(t)})[:12], "日期", sorted({str(d) for _, d in dates(t)})[:12], "有代號" if re.search(rf"\b{code}\b", t) else "")
            for m in list(re.finditer(r"split|consolidation", t))[:3]:
                print("    ", t[max(0, m.start() - 90):m.end() + 110])
        return print(code, "CIK", cik)
    files = latest(40)
    days = [(p.name[:10], {r["code"]: r for r in read(p)}) for p in files]
    sec = Sec()
    book = update(days, load(), sec, dt.date.today())
    FILE.write_text(json.dumps(book, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"確認 {len(book['splits'])} 個拆股，{len(book['unknown'])} 個原因不明的跳動，問了 SEC {sec.count} 次")
    for s in book["splits"]:
        print(" ", s["date"], s["code"], s["factor"], s["form"], s["filed"], s["url"])


if __name__ == "__main__":
    main(sys.argv[1:])
