"""季報和月營收：記下每個數字是哪一天才看得到，並算出選股用的最新季報欄位。

官方開放資料每次只給最新一季，而且是「從年初累計到這一季」。所以從現在開始把每一季都留下來：
  fin      每季一列，公司更正時蓋掉舊的 (網頁顯示、選股用)
  fin_log  只增不改：第一次看到、或數字更正時，加一列並寫上日期 (回測用，才不會偷看未來)
月營收的 rev / rev_log 同樣。網頁端同一套規則在 site/js/strategy/reports.js，tests 會比對兩邊。
"""

from __future__ import annotations

# 開始記日期之前就存好的資料，都是這一天第一次抓到的
SINCE = "2026-12-24"


def fin_log(doc: dict) -> list:
    return doc.get("fin_log") or [[SINCE, r[0], r[1], *r[4:8]] for r in doc.get("fin", [])]


def rev_log(doc: dict) -> list:
    return doc.get("rev_log") or [[SINCE, r[0], r[3], r[4]] for r in doc.get("rev", [])]


def _append(log: list, seen: str, values: list) -> list:
    last = next((r for r in reversed(log) if r[1] == values[0]), None)
    if last is None or last[2:] != values[1:]:
        # 同一天重跑，直接換掉當天那筆
        log = [r for r in log if not (r[0] == seen and r[1] == values[0])] + [[seen, *values]]
    return log


def put_fin(doc: dict, row: list, seen: str) -> None:
    """row 是 fin 的一列，要在存進 fin 之前呼叫。"""
    doc["fin_log"] = _append(fin_log(doc), seen, [row[0], row[1], *row[4:8]])


def put_rev(doc: dict, row: list, seen: str) -> None:
    doc["rev_log"] = _append(rev_log(doc), seen, [row[0], row[3], row[4]])


def _months(day: str, year: int, month: int) -> int:
    return int(day[:4]) * 12 + int(day[5:7]) - year * 12 - month


def fin_fresh(q: str, day: str) -> bool:
    """季底之後 8 個月內都算有效：下一季最晚的公布期限加一點緩衝。更舊的代表公司沒有再公布，不拿來比。"""
    return _months(day, int(q[:4]), int(q[5]) * 3) <= 8


def rev_fresh(ym: str, day: str) -> bool:
    return _months(day, int(ym[:4]), int(ym[5:])) <= 2


def latest(fin: list, day: str) -> dict:
    """最新一季的欄位。單季 = 這一季的累計 − 上一季的累計；算不出來就沒有這個欄位，不用 0 代替。"""
    if not fin or not fin_fresh(fin[-1][0], day):
        return {}
    by = {r[0]: r for r in fin}
    r = fin[-1]
    q, year, n = r[0], int(r[0][:4]), int(r[0][5])
    out = {"fin_q": q, "eps_ytd": r[4], "gm": r[5], "om": r[6], "nm": r[7]}
    if n == 1:
        out["eps_q"], out["gm_q"] = r[4], r[5]
    elif (p := by.get(f"{year}Q{n - 1}")) is not None:
        out["eps_q"] = round(r[4] - p[4], 2)
        if None not in (r[1], p[1], r[5], p[5]) and r[1] - p[1] > 0:
            out["gm_q"] = round((r[1] * r[5] - p[1] * p[5]) / (r[1] - p[1]), 2)
    ago = by.get(f"{year - 1}Q{n}")
    if ago is not None and ago[4] > 0:   # 去年虧損或打平，算年增沒有意義
        out["eps_yoy"] = round((r[4] / ago[4] - 1) * 100, 2)
    return out
