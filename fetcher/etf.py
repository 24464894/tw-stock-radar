"""ETF 專區的資料：官方分類、淨值和折溢價、規模、費用、配息、追蹤的指數。寫成 site/data/etf.json。

全部在政府資料開放平臺上，採「政府資料開放授權條款-第1版」：
  * 11109   證券投資信託基金每日淨值：每天，只有最新一天。用「受益憑證代號」對到 ETF 代號，用「基金統編」對到下面三份
  * 43476   境內基金基本資料：每月，規模、成立日、配息規定
  * 46443   境內基金各項費用：每月，那一個月扣了淨資產的百分之幾
  * 160547  境內基金配息資料：每月，只有那一個月的，所以要自己累積
  * 11652   期貨信託基金淨值：期貨 ETF (黃金、石油…) 不在 11109 裡。官方大約慢兩週
  * 157399  基金基本資料彙總表：上市 ETF 的追蹤指數、基金類型。上櫃的沒有官方檔案
沒有放的：成分股、即時的預估淨值。這兩種只有證交所、櫃買中心和投信的網頁有，網頁的使用條款不允許抓來公開。

etf.json：{ "updated": 哪天抓的, "rows": { 代號: {
  type   投信投顧公會的類型代號 (AH11 …)，期貨 ETF 是 "FUT"
  full   基金全名          co     發行公司         index  追蹤的指數（只有上市的）
  cur    計價幣別，新台幣不寫
  nav    [淨值日期, 淨值, 折溢價 %]                折溢價用同一天的收盤價算，那天沒有收盤價就是 null
  size   [日期, 規模 (億元)]
  fee    [月份, 經理費加保管費換成一年 %, 那個月全部費用 %]   成立不滿整個月的不換成一年
  pay    配息規定          start  成立日
  div    [[除息日, 發放日, 每單位幾元], …]          新的在前，留一年多
} } }
"""

from __future__ import annotations

import calendar
import json
import re
import sys
from datetime import date, timedelta
from urllib.parse import quote

from .parse import CODE_RE, clean, num, parse_date, pick, read_table

_D = "https://data.gov.tw/dataset"
_S = "https://www.sitca.org.tw/MemberK0000/F/03/"
SOURCES = {
    "etf_nav": {"name": "金管會證期局｜證券投資信託基金每日淨值", "dataset": f"{_D}/11109", "url": f"{_S}nav.csv"},
    "etf_nav_fut": {"name": "金管會證期局｜期貨信託基金淨值", "dataset": f"{_D}/11652", "url": "https://opendata.tdcc.com.tw/getOD.ashx?id=5-4"},
    "etf_info": {"name": "金管會證期局｜投信投顧公會境內基金基本資料", "dataset": f"{_D}/43476", "url": _S + quote("43476投信投顧公會境內基金基本資料.csv")},
    "etf_fee": {"name": "金管會證期局｜投信投顧公會境內基金各項費用資料", "dataset": f"{_D}/46443", "url": _S + quote("46443投信投顧公會境內基金各項費用資料.csv")},
    "etf_div": {"name": "金管會證期局｜投信投顧公會境內基金配息資料", "dataset": f"{_D}/160547", "url": _S + quote("160547投信投顧公會境內基金配息資料.csv")},
}
FILE = "etf.json"
KEEP_DIV = 400          # 配息留一年多
TYPE_RE = re.compile(r"\b(A[A-Z]\d{0,2})\b")
FUTURES = "期貨信託"


def _iso(cell) -> str | None:
    d = parse_date(cell)
    return d.isoformat() if d else None


def tax_id(cell: str | None) -> str:
    """基金統編。同一個編號，有的檔案開頭的 0 不見了"""
    return clean(cell).upper().lstrip("0")


def short(name: str | None) -> str:
    """傘型基金的全名很長，只留「之」後面的那一檔"""
    return re.split(r"基金之", re.sub(r"\s+", " ", clean(name)))[-1]


def isin_code(cell: str | None) -> str | None:
    """TW00000957B0 → 00957B、TW0000050004 → 005000（代號不到 6 碼的，後面補 0）"""
    s = clean(cell).upper()
    return s[5:11] if re.fullmatch(r"TW000[0-9A-Z]{6}\d", s) else None


def _month(cell) -> str | None:
    s = re.sub(r"\D", "", clean(cell))
    return f"{s[:4]}-{s[4:]}" if len(s) == 6 and "01" <= s[4:] <= "12" else None


def often(text: str | None) -> str | None:
    """配息規定寫法不一，統一成幾種。看不懂的原文照放，不猜"""
    s = clean(text)
    for rule, say in ((r"不予?分配|[不無]配息|無收益|併入", "不配息"), (r"雙月|每兩個?月|每二個?月", "雙月配"), (r"半年", "半年配"), (r"季", "季配"), (r"月", "月配"), (r"年", "年配")):
        if re.search(rule, s):
            return say
    return s[:40] or None


# ---------- 解析 ----------
def parse_nav(text: str) -> dict[str, dict]:
    out = {}
    for r in read_table(text, ("受益憑證代號",)):
        code, day, nav = clean(pick(r, "受益憑證代號")).upper(), _iso(pick(r, "日期")), num(pick(r, "基金淨值"))
        if code.startswith("00") and CODE_RE.match(code) and day and nav:
            out[code] = {"id": tax_id(pick(r, "基金統編")), "type": clean(pick(r, "類型代號")), "full": short(pick(r, "基金名稱")),
                         "co": clean(pick(r, "公司名稱")), "cur": clean(pick(r, "幣別")) or "TWD", "nav": [(day, nav)]}
    return out


def parse_nav_fut(text: str) -> dict[str, dict]:
    """每一檔有最近好幾天的。代號是「基金代碼」，不在交易所買賣的代號是 T 開頭"""
    out: dict[str, dict] = {}
    for r in read_table(text, ("基金代碼",)):
        code, day, nav = clean(pick(r, "基金代碼")).upper(), _iso(pick(r, "淨值日")), num(pick(r, "淨值"))
        if code.startswith("00") and CODE_RE.match(code) and day and nav:
            x = out.setdefault(code, {"type": "FUT", "full": short(pick(r, "基金名稱")), "cur": clean(pick(r, "計價幣別")) or "TWD", "nav": []})
            x["nav"].append((day, nav))
    return out


def parse_info(text: str) -> tuple[dict[str, dict], dict[str, dict]]:
    """回傳 (照統編查, 照 ISIN 裡的代號查)。只要類型是 ETF 的"""
    by_id, by_code = {}, {}
    for r in read_table(text, ("統編",)):
        kind = TYPE_RE.search(clean(pick(r, "基金類型別")))
        if not kind or kind[1][:2] not in ("AH", "AL"):
            continue
        size, day = num(pick(r, "基金規模(依基金別)_金額")), _iso(pick(r, "基金規模日期"))
        x = {"type": kind[1], "full": short(pick(r, "基金名稱")), "co": clean(pick(r, "公司名稱")), "start": _iso(pick(r, "基金/級別成立日期")),
             "pay": often(pick(r, "基金配息規定(基金收益分配規定)")),
             "size": [day, round(size / 1e8, 2)] if size and day and "台" in clean(pick(r, "基金規模幣別")).replace("臺", "台") else None}
        if uid := tax_id(pick(r, "統編")):
            by_id[uid] = x
        if code := isin_code(pick(r, "基金ISIN Code")):
            by_code[code] = x
    return by_id, by_code


def parse_fee(text: str) -> dict[str, tuple]:
    """{統編: (月份, 經理費 %, 保管費 %, 全部 %)}，都是那一個月佔淨資產的比率"""
    out = {}
    for r in read_table(text, ("基金統編",)):
        ym, a, b, total = _month(pick(r, "年月")), num(pick(r, "月經理費_比率")), num(pick(r, "月保管費_比率")), num(pick(r, "合計_比率"))
        if ym and a is not None and b is not None and total is not None:
            out[tax_id(pick(r, "基金統編"))] = (ym, a, b, total)
    return out


def yearly(ym: str, pct: float) -> float:
    """一個月扣的比率換成一年：照天數，所以會跟公開說明書寫的年費率一樣"""
    y, m = int(ym[:4]), int(ym[5:])
    return round(pct * (366 if calendar.isleap(y) else 365) / calendar.monthrange(y, m)[1], 2)


def parse_div(text: str) -> dict[str, list]:
    out: dict[str, list] = {}
    for r in read_table(text, ("基金統編",)):
        ex, cash = _iso(pick(r, "除息日")), num(pick(r, "每單位分派金額"))
        if ex and cash:
            out.setdefault(tax_id(pick(r, "基金統編")), []).append((ex, _iso(pick(r, "收益分配發放日")), cash, clean(pick(r, "配息幣別")) or "TWD"))
    return out


def parse_listed(text: str) -> dict[str, dict]:
    """上市 ETF 的追蹤指數和官方類型"""
    out = {}
    for r in read_table(text, ("基金代號",)):
        code = clean(pick(r, "基金代號")).upper()
        if not CODE_RE.match(code):
            continue
        index = re.sub(r"\s+", " ", clean(pick(r, "標的指數/追蹤指數名稱")))
        out[code] = {"kind": clean(pick(r, "基金類型")), "index": index if index and not re.match(r"不適用|無|N/?A|-", index) else None,
                     "start": _iso(pick(r, "成立日期"))}
    return out


# ---------- 合在一起 ----------
def premium(nav: float, close: float | None) -> float | None:
    """折溢價 %。差一倍以上是幣別或單位對不起來，不要用"""
    return round((close / nav - 1) * 100, 2) if close and 0.5 < close / nav < 2 else None


def merge(old: dict, got: dict, closes, today: date) -> dict:
    """old 是上次的 rows，got 是這次每個來源讀到的（沒抓到的是 None），closes(代號) 回傳 {日期: 收盤價} 或 None（本站沒有這一檔）"""
    nav, fut, listed, fee, div = (got.get(k) or {} for k in ("nav", "fut", "listed", "fee", "div"))
    by_id, by_isin = got.get("info") or ({}, {})
    rows, since = {}, (today - timedelta(days=KEEP_DIV)).isoformat()
    for code in sorted(set(old) | set(nav) | set(fut) | set(listed)):
        bars = closes(code)
        if bars is None:
            continue
        x = dict(old.get(code, {}))
        new = nav.get(code) or fut.get(code)
        if new:
            x.update({k: new[k] for k in ("type", "full", "co", "id") if new.get(k)})
            x["cur"] = new["cur"]
            days = sorted(d for d in new["nav"] if d[0] <= today.isoformat())
            best = next((d for d in reversed(days) if d[0] in bars), days[-1] if days else None)      # 期貨 ETF 有好幾天，用有收盤價的最近一天
            if best and best[0] >= (x.get("nav") or [""])[0]:
                x["nav"] = [best[0], best[1], premium(best[1], bars.get(best[0]))]
        uid = x.get("id", "")
        info = by_id.get(uid) or by_isin.get(code.ljust(6, "0"))
        if info:
            x.update({k: v for k, v in info.items() if v and (k in ("size", "pay", "start") or not x.get(k))})
        if code in listed:
            m = listed[code]
            x.update({k: m[k] for k in ("index", "start") if m[k] and (k == "index" or not x.get(k))})
            if not x.get("type") and FUTURES in m["kind"]:
                x["type"] = "FUT"
        f = fee.get(uid) or fee.get(re.sub(r"[A-Z]$", "", uid))
        if f and uid:
            whole = x.get("start") and x["start"][:7] < f[0]
            x["fee"] = [f[0], yearly(f[0], f[1] + f[2]) if whole else None, round(f[3], 3)]
        mine = {d[0]: list(d) for d in x.get("div", []) if d[0] >= since}
        mine |= {ex: [ex, pay, cash] for ex, pay, cash, cur in div.get(uid, []) if uid and cur == x.get("cur", "TWD") and ex >= since}
        x["div"] = [mine[k] for k in sorted(mine, reverse=True)]
        if x.get("cur") == "TWD":
            del x["cur"]
        rows[code] = {k: v for k, v in x.items() if v not in (None, "", [])}
    return rows


def pay_days(rows: dict) -> list[dict]:
    """配息的發放日，給股利月曆用：跟 events.json 的 pay 同樣格式"""
    return [{"code": c, "date": d[0], "pay": d[1]} for c, x in rows.items() for d in x.get("div", []) if d[1] and d[0] < d[1]]


def run(store, fetch, listed_text: str | None, today: date) -> None:
    """fetch(來源代號, 解析) 是 extras.py 的：抓不到會記下來、回傳 None。listed_text 是 extras.py 已經抓過的 157399"""
    got = {"nav": fetch("etf_nav", parse_nav), "fut": fetch("etf_nav_fut", parse_nav_fut), "info": fetch("etf_info", parse_info),
           "fee": fetch("etf_fee", parse_fee), "div": fetch("etf_div", parse_div)}
    try:
        got["listed"] = parse_listed(listed_text) if listed_text else None
        path, known = store.dir / FILE, lambda c: c in store._cache or (store.daily / f"{c}.json").exists()
        old = json.loads(path.read_text("utf-8"))["rows"] if path.exists() else {}
        rows = merge(old, got, lambda c: {b[0]: b[4] for b in store.load(c)["bars"]} if known(c) else None, today)
        if not rows:
            return
        path.write_text(json.dumps({"updated": today.isoformat(), "rows": rows}, ensure_ascii=False, separators=(",", ":")), "utf-8")
        ev_path = store.dir / "events.json"
        if ev_path.exists() and (pays := pay_days(rows)):
            ev = json.loads(ev_path.read_text("utf-8"))
            all_ = {(p["code"], p["date"]): p for p in [*pays, *ev.get("pay", [])]}
            ev["pay"] = sorted(all_.values(), key=lambda e: (e["date"], e["code"]))
            ev_path.write_text(json.dumps(ev, ensure_ascii=False, separators=(",", ":")), "utf-8")
    except Exception as err:  # noqa: BLE001 只影響 ETF 專區，不要擋住其他資料
        print(f"[warn] etf: {err}", file=sys.stderr)
