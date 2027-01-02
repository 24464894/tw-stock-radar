"""新股上市：申請上市、上櫃的公司走到哪一步、哪一天掛牌、承銷價，和新登錄興櫃的公司。寫成 site/data/ipo.json。

來源全部在政府資料開放平臺上，採「政府資料開放授權條款-第1版」。
沒有放的：公開申購（抽籤）的日期。證交所的公開申購公告不在開放平臺上，網站的使用條款也沒有說可以拿來公開顯示。

  {"date": 這份資料的日期,
   "list": [{"code", "name", "m": "TWSE" | "TPEx", "board": 創新板是 "innov"，其他 "", "move": 櫃轉市是 1, "step": 1~4,
             "apply", "review", "pass", "contract", "list": 日期或 null, "price": 承銷價或 null, "uw": 主辦券商}],
   "emerging": [{"code", "name", "ind", "date"}]}        # 新的在前
"""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

from .parse import CODE_RE, clean, num, parse_date, pick, read_table

_D = "https://data.gov.tw/dataset"
SOURCES = {
    "ipo_twse": {"name": "臺灣證券交易所｜申請上市之本國公司", "dataset": f"{_D}/11586",
                 "url": "https://www.twse.com.tw/company/applylistingCsvAndHtml?type=open_data&selectType=Local"},
    "ipo_twse_ky": {"name": "臺灣證券交易所｜外國公司向證交所申請第一上市之公司", "dataset": f"{_D}/11540",
                    "url": "https://www.twse.com.tw/company/applylistingCsvAndHtml?type=open_data&selectType=Foreign"},
    "ipo_tpex": {"name": "證券櫃檯買賣中心｜申請上櫃公司", "dataset": f"{_D}/11394",
                 "url": "https://www.tpex.org.tw/web/regular_emerging/apply_schedule/applicant/applicant_companies_download_UTF-8.php?l=zh-tw&y=ALL"},
    "emerging": {"name": "金管會證期局｜興櫃公司基本資料", "dataset": f"{_D}/28568", "url": "https://mopsfin.twse.com.tw/opendata/t187ap03_R.csv"},
}
MARKET = {"ipo_twse": "TWSE", "ipo_twse_ky": "TWSE", "ipo_tpex": "TPEx"}
CODE = ("公司代號", "股票代號", "證券代號")
KEEP_LISTED = 90     # 掛牌以後再留幾天
KEEP_WAITING = 540   # 申請超過一年半還沒掛牌的，多半已經撤件，不列
KEEP_EMERGING = 90
GONE = re.compile(r"撤|退件|不同意|不予|終止|失效|未通過|駁回")      # 備註寫了這些，就是不會掛牌了


def _iso(cell: str | None) -> str | None:
    d = parse_date(cell)
    return d.isoformat() if d else None


def _has(row: dict, *words: str) -> str | None:
    """官方欄名很長，也會改幾個字，所以找同時有這些字的那一欄。"""
    return next((v for k, v in row.items() if all(w in k for w in words)), None)


def parse_apply(text: str) -> list[dict]:
    out = []
    for r in read_table(text, CODE):
        code, apply = clean(pick(r, *CODE)), _iso(pick(r, "申請日期"))
        if not CODE_RE.match(code) or not apply:
            continue
        note, name = clean(pick(r, "備註")), clean(pick(r, "公司簡稱", "公司名稱"))
        e = {"code": code, "name": name.rstrip("*"), "board": "innov" if "創新板" in note or re.search(r"-?創$", name) else "", "move": 1 if "櫃轉市" in note else 0,
             "apply": apply, "review": _iso(_has(r, "審議委員會")), "pass": _iso(_has(r, "董事會通過")), "contract": _iso(_has(r, "契約")),
             "list": _iso(_has(r, "買賣日期")), "price": num(pick(r, "承銷價")) or None, "uw": re.sub(r"(綜合)?證券(股份有限公司)?$", "", clean(pick(r, "承銷商", "主辦承銷商")))}
        e["step"] = 4 if e["contract"] else 3 if e["pass"] else 2 if e["review"] else 1
        e["gone"] = bool(GONE.search(note))
        out.append(e)
    return out


def parse_emerging(text: str, industry: dict[str, str]) -> list[dict]:
    """興櫃公司基本資料的「上市日期」欄就是登錄興櫃的日期。"""
    out = []
    for r in read_table(text, CODE):
        code, day = clean(pick(r, *CODE)), _iso(pick(r, "上市日期", "興櫃日期", "登錄興櫃日期"))
        if CODE_RE.match(code) and day:
            out.append({"code": code, "name": clean(pick(r, "公司簡稱", "公司名稱")), "ind": industry.get(clean(pick(r, "產業別")).zfill(2), "其他"), "date": day})
    return out


def build(old: dict, got: dict[str, list[dict] | None], emerging: list[dict] | None, today: date) -> dict:
    """got 沒抓到的來源是 None，沿用上一次的。同一家公司重新申請過的話，只留最新的一次。"""
    since, waiting = (today - timedelta(days=KEEP_LISTED)).isoformat(), (today - timedelta(days=KEEP_WAITING)).isoformat()
    rows: dict[tuple[str, str], dict] = {}
    for key, found in got.items():
        src = [{**e, "src": key} for e in found] if found is not None else [e for e in old.get("list", []) if e.get("src") == key]
        for e in src:
            k = (e["code"], MARKET[key])
            if k not in rows or e["apply"] > rows[k]["apply"]:
                rows[k] = {**e, "m": MARKET[key]}
    keep = [{k: v for k, v in e.items() if k != "gone"} for e in rows.values()
            if not e.get("gone") and (e["list"] >= since if e["list"] else e["apply"] >= waiting)]
    em = emerging if emerging is not None else old.get("emerging", [])
    return {"date": today.isoformat(), "list": sorted(keep, key=lambda e: (e["list"] or "9999", -e["step"], e["apply"], e["code"])),
            "emerging": sorted((e for e in em if e["date"] >= (today - timedelta(days=KEEP_EMERGING)).isoformat()), key=lambda e: (e["date"], e["code"]), reverse=True)}


def update(data_dir: Path, fetch, industry: dict[str, str], today: date) -> None:
    """fetch(來源, 解析) 失敗時回傳 None (見 extras.run)。全部都沒抓到就不動原來的檔案。"""
    path = data_dir / "ipo.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    got = {key: fetch(key, parse_apply) for key in MARKET}
    emerging = fetch("emerging", lambda text: parse_emerging(text, industry))
    if emerging is None and all(v is None for v in got.values()):
        return
    path.write_text(json.dumps(build(old, got, emerging, today), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
