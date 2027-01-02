"""第二批免費開放資料：估值、公司基本資料、月營收、季報、集保大戶、除權息、股東會、重大訊息、處置股、券商進出。

全部在政府資料開放平臺上，採「政府資料開放授權條款-第1版」。任何一個抓失敗都不影響其他資料。
寫進每檔股票 JSON 的新欄位：
  val      [日期, 本益比, 殖利率 %, 股價淨值比]
  holders  [日期, 400 張以上持股 %, 1000 張以上持股 %, 10 張以下持股 %, 股東人數]   (每週)
  rev      ["YYYY-MM", 當月營收 (千元), 月增 %, 年增 %, 累計年增 %]
  fin      ["YYYYQn", 營收, 營業利益, 稅後淨利 (千元), 每股盈餘, 毛利率 %, 營益率 %, 稅後純益率 %]   (年初累計到這一季)
  fin_log  [[第一次看到的日期, "YYYYQn", 營收, 每股盈餘, 毛利率 %, 營益率 %, 稅後純益率 %], ...]   (只增不改，回測用，見 reports.py)
  rev_log  [[第一次看到的日期, "YYYY-MM", 年增 %, 累計年增 %], ...]
  sbl      [日期, 借券賣出餘額 (張), 前一日餘額 (張)]                              (只有上櫃)
  brokers  [日期, [[券商, 買 (張), 賣 (張)], ...]]                                 (只有上櫃熱門股)
另外寫 refs.json (除權息參考價，見 refs.py)、profile.json (產業、股數)、brokers.json (當天的熱門股券商)、events.json (除權息、現金股利發放日、股東會、處置)、
news.json (最近幾天的重大訊息標題)、fx.json (美元匯率，見 fx.py)、names_en.json (公司和 ETF 的官方英文名稱)、index.json (加權指數)、
ipo.json (新股上市，見 ipo.py)、macro.json (總經公布日，見 macro.py)。
"""

from __future__ import annotations

import csv
import html
import io
import json
import re
import sys
import unicodedata
from datetime import date, timedelta
from pathlib import Path

from . import english_names, fx, ipo, macro, refs, reports
from .parse import CODE_RE, clean, num, parse_date, pick, read_table

_T = "https://www.twse.com.tw"
_O = "https://www.tpex.org.tw/web"
_M = "https://mopsfin.twse.com.tw/opendata"
_D = "https://data.gov.tw/dataset"

SOURCES = {
    "twse_val": {"name": "臺灣證券交易所｜個股本益比、殖利率及股價淨值比", "dataset": f"{_D}/11547",
                 "url": f"{_T}/exchangeReport/BWIBBU_ALL?response=open_data"},
    "tpex_val": {"name": "證券櫃檯買賣中心｜上櫃股票個股本益比、殖利率、股價淨值比", "dataset": f"{_D}/11373",
                 "url": f"{_O}/stock/aftertrading/peratio_analysis/pera_result.php?l=zh-tw&o=data"},
    "profile_twse": {"name": "金管會證期局｜上市公司基本資料", "dataset": f"{_D}/18419", "url": f"{_M}/t187ap03_L.csv"},
    "profile_tpex": {"name": "金管會證期局｜上櫃公司基本資料", "dataset": f"{_D}/25036", "url": f"{_M}/t187ap03_O.csv"},
    "etf_twse": {"name": "金管會證期局｜基金基本資料彙總表", "dataset": f"{_D}/157399", "url": f"{_M}/t187ap47_L.csv"},
    "rev_twse": {"name": "金管會證期局｜上市公司每月營業收入彙總表", "dataset": f"{_D}/18420", "url": f"{_M}/t187ap05_L.csv"},
    "rev_tpex": {"name": "金管會證期局｜上櫃公司每月營業收入彙總表", "dataset": f"{_D}/56510", "url": f"{_M}/t187ap05_O.csv"},
    "eps_twse": {"name": "金管會證期局｜上市公司各產業 EPS 統計資訊", "dataset": f"{_D}/20756", "url": f"{_M}/t187ap14_L.csv"},
    "eps_tpex": {"name": "金管會證期局｜上櫃公司各產業 EPS 統計資訊", "dataset": f"{_D}/20757", "url": f"{_M}/t187ap14_O.csv"},
    "ratio_twse": {"name": "金管會證期局｜上市公司營益分析查詢彙總表", "dataset": f"{_D}/20762", "url": f"{_M}/t187ap17_L.csv"},
    "ratio_tpex": {"name": "金管會證期局｜上櫃公司營益分析查詢彙總表", "dataset": f"{_D}/20763", "url": f"{_M}/t187ap17_O.csv"},
    "agm_twse": {"name": "金管會證期局｜上市公司召開股東常 (臨時) 會日期彙總表", "dataset": f"{_D}/33460", "url": f"{_M}/t187ap41_L.csv"},
    "agm_tpex": {"name": "金管會證期局｜上櫃公司召開股東常 (臨時) 會日期彙總表", "dataset": f"{_D}/163872", "url": f"{_M}/t187ap41_O.csv"},
    "news_twse": {"name": "金管會證期局｜上市公司每日重大訊息", "dataset": f"{_D}/18415", "url": f"{_M}/t187ap04_L.csv"},
    "news_tpex": {"name": "金管會證期局｜上櫃公司每日重大訊息", "dataset": f"{_D}/18418", "url": f"{_M}/t187ap04_O.csv"},
    "holders": {"name": "臺灣集中保管結算所｜集保戶股權分散表", "dataset": f"{_D}/11452",
                "url": "https://opendata.tdcc.com.tw/getOD.ashx?id=1-5"},
    "exdiv_twse": {"name": "臺灣證券交易所｜上市股票除權除息預告表", "dataset": f"{_D}/89748",
                   "url": f"{_T}/exchangeReport/TWT48U_ALL?response=open_data"},
    "exdiv_tpex": {"name": "證券櫃檯買賣中心｜上櫃股票除權除息預告表", "dataset": f"{_D}/11634",
                   "url": f"{_O}/stock/exright/preAnnounce/prepost_result.php?l=zh-tw&o=data"},
    "exright_tpex": refs.SOURCE,
    "punish_twse": {"name": "臺灣證券交易所｜集中市場公布處置股票", "dataset": f"{_D}/29082",
                    "url": f"{_T}/announcement/punish?response=open_data"},
    "punish_tpex": {"name": "證券櫃檯買賣中心｜上櫃處置有價證券資訊", "dataset": f"{_D}/11396",
                    "url": f"{_O}/bulletin/disposal_information/disposal_information_result.php?l=zh-tw&o=data"},
    "brokers": {"name": "證券櫃檯買賣中心｜上櫃股票熱門股證券商進出排行", "dataset": f"{_D}/11628",
                "url": f"{_O}/stock/most_active/active_BROKER_vol/rt_brk_result.php?l=zh-tw&o=data"},
    "sbl_tpex": {"name": "證券櫃檯買賣中心｜上櫃股票融券借券賣出餘額", "dataset": f"{_D}/11632",
                 "url": f"{_O}/stock/margin_trading/margin_sbl/margin_sbl_result.php?l=zh-tw&o=data"},
    "index": {"name": "臺灣證券交易所｜發行量加權股價指數歷史資料", "dataset": f"{_D}/11755",
              "url": f"{_T}/indicesReport/MI_5MINS_HIST?response=open_data"},
    **fx.SOURCES,
    **ipo.SOURCES,
}

# 產業別代碼。月營收檔有中文產業名稱，優先用那個；這張表給沒有月營收的公司用。
INDUSTRY = {
    "01": "水泥工業", "02": "食品工業", "03": "塑膠工業", "04": "紡織纖維", "05": "電機機械", "06": "電器電纜",
    "08": "玻璃陶瓷", "09": "造紙工業", "10": "鋼鐵工業", "11": "橡膠工業", "12": "汽車工業", "14": "建材營造",
    "15": "航運業", "16": "觀光餐旅", "17": "金融保險業", "18": "貿易百貨", "19": "綜合", "20": "其他",
    "21": "化學工業", "22": "生技醫療業", "23": "油電燃氣業", "24": "半導體業", "25": "電腦及週邊設備業",
    "26": "光電業", "27": "通信網路業", "28": "電子零組件業", "29": "電子通路業", "30": "資訊服務業",
    "31": "其他電子業", "32": "文化創意業", "33": "農業科技", "34": "電子商務", "35": "綠能環保",
    "36": "數位雲端", "37": "運動休閒", "38": "居家生活", "80": "管理股票", "91": "存託憑證",
}
ALIAS = {"金融業": "金融保險業", "金融保險": "金融保險業"}  # 同一個產業，上市、上櫃寫法不同
CODE = ("證券代號", "股票代號", "公司代號")
KEEP_EXDIV = 400   # 除權息留一年多：線圖標記和模擬交易的股利要用
KEEP_NEWS = 5      # 重大訊息留幾天


def _iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


# ---------- 解析 ----------
def parse_val(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code = clean(pick(r, *CODE))
        if CODE_RE.match(code):
            out.append({"code": code, "date": _iso(parse_date(pick(r, "日期", "資料日期"))), "pe": num(pick(r, "本益比")),
                        "yield": num(pick(r, "殖利率(%)", "殖利率")), "pb": num(pick(r, "股價淨值比"))})
    return out


def parse_profile(text: str) -> dict[str, dict]:
    out = {}
    for r in read_table(text, CODE):
        code = clean(pick(r, *CODE))
        if not CODE_RE.match(code):
            continue
        ind = clean(pick(r, "產業別")).zfill(2)
        shares = num(pick(r, "已發行普通股數或TDR原股發行股數"))
        out[code] = {"ind": INDUSTRY.get(ind, "其他"), "shares": int(shares) if shares else None}
    return out


def parse_rev(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code, ym = clean(pick(r, *CODE)), re.sub(r"\D", "", clean(pick(r, "資料年月")))
        rev = num(pick(r, "營業收入-當月營收"))
        if not CODE_RE.match(code) or len(ym) != 5 or rev is None:
            continue
        rnd = lambda v: None if v is None else round(v, 2)  # noqa: E731
        out.append({"code": code, "ym": f"{int(ym[:3]) + 1911}-{ym[3:]}", "ind": ALIAS.get(clean(pick(r, "產業別")), clean(pick(r, "產業別"))), "rev": int(rev),
                    "mom": rnd(num(pick(r, "營業收入-上月比較增減(%)"))), "yoy": rnd(num(pick(r, "營業收入-去年同月增減(%)"))),
                    "cum_yoy": rnd(num(pick(r, "累計營業收入-前期比較增減(%)")))})
    return out


def _quarter(r: dict) -> str | None:
    y, q = num(pick(r, "年度")), num(pick(r, "季別"))
    return f"{int(y) + 1911}Q{int(q)}" if y and q in (1, 2, 3, 4) else None


def parse_eps(text: str) -> dict[tuple[str, str], dict]:
    """各季綜合損益表的摘要，從年初累計。金融業沒有營業利益。"""
    out = {}
    for r in read_table(text, CODE):
        code, q, eps = clean(pick(r, *CODE)), _quarter(r), num(pick(r, "基本每股盈餘(元)"))
        if CODE_RE.match(code) and q and eps is not None:
            k = lambda name: None if num(pick(r, name)) is None else int(num(pick(r, name)))  # noqa: E731,B023
            out[(code, q)] = {"rev": k("營業收入"), "op": k("營業利益"), "net": k("稅後淨利"), "eps": eps}
    return out


def parse_ratio(text: str) -> dict[tuple[str, str], list]:
    """毛利率、營業利益率、稅後純益率 (%)。官方欄名後面還跟著公式，所以比對開頭。"""
    out = {}
    for r in read_table(text, CODE):
        code, q = clean(pick(r, *CODE)), _quarter(r)
        get = lambda head: next((num(v) for k, v in r.items() if k.startswith(head)), None)  # noqa: E731,B023
        if CODE_RE.match(code) and q:
            out[(code, q)] = [get("毛利率"), get("營業利益率"), get("稅後純益率")]
    return out


def parse_agm(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code, day = clean(pick(r, *CODE)), _iso(parse_date(pick(r, "開會日期")))
        if CODE_RE.match(code) and day:
            out.append({"code": code, "name": clean(pick(r, "公司名稱")), "date": day,
                        "type": "臨時會" if "臨時" in clean(pick(r, "股東常(臨時)會")) else "常會",
                        "elect": clean(pick(r, "是否改選董監")) == "是"})
    return out


def _plain(s: str) -> str:
    """有些公司的主旨夾著 &#12070; 這種 HTML 編碼的部首字，換回一般的「子」。"""
    return re.sub(r"[\u2e80-\u2fdf]", lambda m: unicodedata.normalize("NFKC", m[0]), html.unescape(s))


def parse_news(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code, day = clean(pick(r, *CODE)), _iso(parse_date(pick(r, "發言日期")))
        title = re.sub(r"\s+", " ", _plain(clean(pick(r, "主旨"))))
        t = clean(pick(r, "發言時間")).zfill(6)
        if CODE_RE.match(code) and day and title:
            out.append({"code": code, "name": clean(pick(r, "公司名稱")), "date": day, "time": f"{t[:2]}:{t[2:4]}", "title": title[:160]})
    return out


_EX_DAY = re.compile(r"除\s*權?\s*[（(]?\s*息\s*[)）]?\s*交易日期?\s*[:：]\s*(\d{2,4}/\d{1,2}/\d{1,2})")
_PAY_DAY = re.compile(r"現金股利發放日期?\s*[:：]\s*(\d{2,4}/\d{1,2}/\d{1,2})")


def parse_pay(text: str) -> list[dict]:
    """同一份重大訊息的內文：公司訂除息基準日時，會照固定格式寫「除權（息）交易日」和「現金股利發放日期」。

    代子公司發的公告用的是母公司的代號，但那是子公司的股利，不能算。寫「不適用」「另行公告」的就沒有日期。
    """
    out = []
    for r in read_table(text, CODE):
        code, body, title = clean(pick(r, *CODE)), pick(r, "說明") or "", clean(pick(r, "主旨"))
        if not CODE_RE.match(code) or "子公司" in title:
            continue
        ex, pay = (_iso(parse_date(m[1])) if (m := rule.search(body)) else None for rule in (_EX_DAY, _PAY_DAY))
        if ex and pay and ex < pay <= _iso(date.fromisoformat(ex) + timedelta(days=200)):      # 日期不合理就是寫錯了，不要用
            out.append({"code": code, "date": ex, "pay": pay})
    return out


def parse_holders(text: str) -> tuple[str | None, dict[str, list]]:
    """集保股權分散表。分級 1~15 由小到大，15 = 1,000,001 股以上，16 = 差異調整，17 = 合計。

    分級的意思用資料自己驗：每一級「股數 ÷ 人數」要落在該級距裡 (見 tests)。
    """
    day, tiers = None, {}
    for r in csv.DictReader(io.StringIO(text)):
        code = clean(r.get("證券代號"))
        if not CODE_RE.match(code):
            continue
        day = day or _iso(parse_date(r.get("資料日期")))
        pct = num(r.get("占集保庫存數比例%"))
        tiers.setdefault(code, {})[int(num(r.get("持股分級")) or 0)] = (num(r.get("人數")) or 0, pct or 0.0)
    out = {}
    for code, t in tiers.items():
        if not t.get(17) or not t[17][0]:
            continue
        s = lambda a, b: round(sum(t.get(i, (0, 0))[1] for i in range(a, b + 1)), 2)  # noqa: E731
        out[code] = [s(12, 15), s(15, 15), s(1, 3), int(t[17][0])]
    return day, out


def parse_exdiv(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code, day = clean(pick(r, *CODE)), _iso(parse_date(pick(r, "除權息日期")))
        if not CODE_RE.match(code) or not day:
            continue
        kind = clean(pick(r, "除權息"))
        e = {"code": code, "name": clean(pick(r, "名稱")), "date": day,
             "type": "權息" if "權" in kind and "息" in kind else "權" if "權" in kind else "息",
             "cash": num(pick(r, "現金股利")) or None,
             "stock": num(pick(r, "無償配股率", "每股無償配股率")) or None}
        paid = num(pick(r, "現金增資配股率"))
        if paid:                                       # 現金增資：認購價常常晚幾天才公告
            e |= {"sub": paid, "sub_price": num(pick(r, "現金增資認購價")) or None}
        out.append(e)
    return out


def parse_punish(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code = clean(pick(r, *CODE))
        span = [parse_date(x) for x in re.split(r"[~～]", clean(pick(r, "處置起迄時間", "處置起訖時間")))]
        if not CODE_RE.match(code) or len(span) != 2 or None in span:
            continue
        out.append({"code": code, "name": clean(pick(r, "證券名稱")), "from": _iso(span[0]), "to": _iso(span[1]),
                    "reason": clean(pick(r, "處置條件", "處置原因"))[:40]})
    return out


def parse_brokers(text: str) -> dict[tuple[str, str], list]:
    out: dict = {}
    for r in read_table(text, ("股票名稱及代號",)):
        m = re.search(r"\((\w+)\)\s*$", clean(pick(r, "股票名稱及代號")))
        day = _iso(parse_date(pick(r, "資料日期")))
        if m and day and CODE_RE.match(m[1]):
            out.setdefault((m[1], day), []).append(
                [clean(pick(r, "證商名稱")), int(num(pick(r, "總買量")) or 0), int(num(pick(r, "總賣量")) or 0)])
    return out


def parse_sbl(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code = clean(pick(r, *CODE))
        if CODE_RE.match(code):
            lots = lambda k: round((num(pick(r, k)) or 0) / 1000)  # noqa: E731,B023 股 → 張
            out.append({"code": code, "date": _iso(parse_date(pick(r, "資料日期"))),
                        "bal": lots("借券賣出當日餘額"), "prev": lots("借券賣出前日餘額")})
    return out


def parse_index(text: str) -> list[list]:
    out = []
    for r in read_table(text, ("開盤指數",)):
        row = [_iso(parse_date(pick(r, "日期")))] + [num(pick(r, k)) for k in ("開盤指數", "最高指數", "最低指數", "收盤指數")]
        if None not in row:
            out.append(row)
    return out


# ---------- 寫入 ----------
def _read(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def _write(path: Path, obj) -> None:
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def run(store, download, today: date) -> dict:
    """抓全部第二批資料寫進 store (還沒存檔) 和 data_dir。回傳每個來源的狀態。"""
    status: dict[str, dict] = {}
    d = store.dir

    def fetch(key, parser):
        try:
            rows = parser(download((SOURCES | macro.SOURCES)[key]["url"]))
            n = len(rows[1]) if isinstance(rows, tuple) else len(rows)
            status[key] = {"ok": True, "rows": n}
            return rows
        except Exception as err:  # noqa: BLE001 單一來源失敗不影響其他
            status[key] = {"ok": False, "error": str(err)[:300]}
            print(f"[warn] {key}: {err}", file=sys.stderr)
            return None

    known = lambda code: code in store._cache or (store.daily / f"{code}.json").exists()  # noqa: E731

    for key in ("twse_val", "tpex_val"):
        for r in fetch(key, parse_val) or []:
            if r["date"] and known(r["code"]):
                store.put_row(r["code"], "val", [r["date"], r["pe"], r["yield"], r["pb"]])

    fx.save(d, fetch("fx_cbc", fx.parse_cbc), fetch("fx_taifex", fx.parse_taifex))

    prof, names = _read(d / "profile.json", {}), {}
    for key in ("profile_twse", "profile_tpex"):
        prof.update(fetch(key, lambda text: (names.update(english_names.parse_names(text)), parse_profile(text))[1]) or {})
    names.update(fetch("etf_twse", english_names.parse_names) or {})
    english_names.save(d, names)
    for key in ("rev_twse", "rev_tpex"):
        for r in fetch(key, parse_rev) or []:
            if r["ind"] and r["code"] in prof:
                prof[r["code"]]["ind"] = r["ind"]
            if known(r["code"]):
                reports.put_rev(store.load(r["code"]), [r["ym"], r["rev"], r["mom"], r["yoy"], r["cum_yoy"]], today.isoformat())
                store.put_row(r["code"], "rev", [r["ym"], r["rev"], r["mom"], r["yoy"], r["cum_yoy"]])
    if prof:
        _write(d / "profile.json", dict(sorted(prof.items())))

    for mk in ("twse", "tpex"):
        ratio = fetch(f"ratio_{mk}", parse_ratio) or {}
        for (code, q), e in (fetch(f"eps_{mk}", parse_eps) or {}).items():
            if not known(code):
                continue
            old = next((r for r in store.load(code).get("fin", []) if r[0] == q), None)
            r3 = ratio.get((code, q)) or (old[5:] if old else [None] * 3)   # 比率檔剛好沒抓到就沿用
            row = [q, e["rev"], e["op"], e["net"], e["eps"], *r3]
            reports.put_fin(store.load(code), row, today.isoformat())
            store.put_row(code, "fin", row)

    got = fetch("holders", parse_holders)
    if got and got[0]:
        status["holders"]["date"] = got[0]
        for code, row in got[1].items():
            if known(code):
                store.put_row(code, "holders", [got[0], *row])

    for r in fetch("sbl_tpex", parse_sbl) or []:
        if r["date"] and known(r["code"]):
            store.put_row(r["code"], "sbl", [r["date"], r["bal"], r["prev"]])
    hot = fetch("brokers", parse_brokers) or {}
    for (code, day), rows in hot.items():
        if known(code):
            store.put_row(code, "brokers", [day, rows])
    if hot:
        _write(d / "brokers.json", [{"code": c, "date": day, "rows": rows} for (c, day), rows in hot.items() if known(c)])

    ev = _read(d / "events.json", {"exdiv": [], "disposal": []})
    keep_from = (today - timedelta(days=30)).isoformat()
    ex_from = (today - timedelta(days=KEEP_EXDIV)).isoformat()
    ex = {(e["code"], e["date"]): e for e in ev["exdiv"] if e["date"] >= ex_from}
    for key in ("exdiv_twse", "exdiv_tpex"):
        ex.update({(e["code"], e["date"]): e for e in fetch(key, parse_exdiv) or []})
    results = fetch("exright_tpex", refs.parse_results)
    try:
        refs.update(store, list(ex.values()), results, today.isoformat())
    except Exception as err:  # noqa: BLE001 只影響還原股價，不要擋住其他資料
        print(f"[warn] refs: {err}", file=sys.stderr)
    pu = {(e["code"], e["from"]): e for e in ev["disposal"] if e["to"] >= keep_from}
    for key in ("punish_twse", "punish_tpex"):
        pu.update({(e["code"], e["from"]): e for e in fetch(key, parse_punish) or []})
    agm = []
    for key, mk in (("agm_twse", "TWSE"), ("agm_tpex", "TPEx")):
        got = fetch(key, parse_agm)
        # 官方檔案每次都是完整的一份，改期會直接改日期，所以整批換掉；沒抓到才用舊的
        agm += [{**e, "m": mk} for e in got] if got is not None else [e for e in ev.get("agm", []) if e.get("m") == mk]
    agm = [e for e in agm if e["date"] >= today.isoformat()]

    # 重大訊息：標題給公告頁，內文裡的現金股利發放日給股利月曆。後面的公告蓋掉前面的（更正）
    news = {(n["code"], n["date"], n["time"], n["title"]): n for n in _read(d / "news.json", [])}
    pay = {(p["code"], p["date"]): p for p in ev.get("pay", []) if p["date"] >= ex_from}
    for key in ("news_twse", "news_tpex"):
        paid: list[dict] = []
        news.update({(n["code"], n["date"], n["time"], n["title"]): n for n in fetch(key, lambda text: (paid.extend(parse_pay(text)), parse_news(text))[1]) or []})  # noqa: B023
        pay.update({(p["code"], p["date"]): p for p in paid})
    _write(d / "events.json", {"exdiv": sorted(ex.values(), key=lambda e: (e["date"], e["code"])),
                               "agm": sorted(agm, key=lambda e: (e["date"], e["code"])),
                               "disposal": sorted(pu.values(), key=lambda e: (e["to"], e["code"]), reverse=True),
                               "pay": sorted(pay.values(), key=lambda e: (e["date"], e["code"]))})

    news_from = (today - timedelta(days=KEEP_NEWS)).isoformat()
    news = [n for n in news.values() if n["date"] >= news_from]
    if news:
        _write(d / "news.json", sorted(news, key=lambda n: (n["date"], n["time"], n["code"]), reverse=True))

    for name, job in (("ipo", lambda: ipo.update(d, fetch, INDUSTRY, today)), ("macro", lambda: macro.update(d, fetch, today))):
        try:
            job()
        except Exception as err:  # noqa: BLE001 行事曆的資料，不要擋住股價
            print(f"[warn] {name}: {err}", file=sys.stderr)

    idx = {r[0]: r for r in _read(d / "index.json", [])}
    idx.update({r[0]: r for r in fetch("index", parse_index) or []})
    if idx:
        _write(d / "index.json", [idx[k] for k in sorted(idx)])
    return status
