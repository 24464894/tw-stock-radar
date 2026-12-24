"""把證交所、櫃買中心的開放資料 CSV 轉成統一格式 (normalized rows).

官方 CSV 的欄位名稱偶爾會改、前面可能有標題列，所以這裡用「找表頭」加
「欄位別名」的方式解析，而不是寫死欄位位置。
"""

from __future__ import annotations

import csv
import io
import re
from datetime import date

# 只保留普通股 (4 碼) 與 ETF (00 開頭)，排除權證等。
CODE_RE = re.compile(r"^(\d{4}|00\d{2,4}[A-Z]?)$")


def clean(cell: str | None) -> str:
    if cell is None:
        return ""
    s = cell.strip()
    # 舊版 CSV 會用 ="2330" 避免 Excel 吃掉前導零
    if s.startswith('="') and s.endswith('"'):
        s = s[2:-1]
    return s.strip().strip('"').strip()


def num(cell: str | None) -> float | None:
    s = clean(cell).replace(",", "").replace("+", "")
    if s in ("", "--", "---", "-", "X", "除權息", "除權", "除息", "N/A"):
        return None
    # 漲跌欄位可能帶 "X0.50" 或 "▲" 之類的符號
    s = re.sub(r"[^\d.\-]", "", s)
    if s in ("", "-", ".", "-."):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_date(cell: str | None) -> date | None:
    """支援 1151223、115/12/23、2026-12-23、20261223。"""
    s = clean(cell)
    digits = re.sub(r"\D", "", s)
    if not digits:
        return None
    try:
        if "/" in s or "-" in s:
            parts = [int(p) for p in re.split(r"[/-]", s) if p]
            if len(parts) == 3:
                y, m, d = parts
                if y < 1911:
                    y += 1911
                return date(y, m, d)
        if len(digits) == 8:
            return date(int(digits[:4]), int(digits[4:6]), int(digits[6:]))
        if len(digits) == 7:  # 民國年 3 碼
            return date(int(digits[:3]) + 1911, int(digits[3:5]), int(digits[5:]))
        if len(digits) == 6:  # 民國年 2 碼
            return date(int(digits[:2]) + 1911, int(digits[2:4]), int(digits[4:]))
    except ValueError:
        return None
    return None


def read_table(text: str, code_aliases: tuple[str, ...]) -> list[dict[str, str]]:
    """找到含有代號欄位的表頭列，回傳 list of dict (key 是原始欄名)."""
    rows = list(csv.reader(io.StringIO(text)))
    header_idx = None
    for i, row in enumerate(rows):
        cells = [clean(c) for c in row]
        if any(c in code_aliases for c in cells):
            header_idx = i
            break
    if header_idx is None:
        raise ValueError(f"找不到表頭 (header)，預期欄位之一：{code_aliases}")
    header = [clean(c) for c in rows[header_idx]]
    out = []
    for row in rows[header_idx + 1 :]:
        if not row or all(not clean(c) for c in row):
            continue
        out.append({header[j]: row[j] for j in range(min(len(header), len(row)))})
    return out


def pick(row: dict[str, str], *aliases: str) -> str | None:
    for a in aliases:
        if a in row:
            return row[a]
    return None


CODE_KEYS = ("證券代號", "股票代號", "代號", "Code", "SecuritiesCompanyCode")
NAME_KEYS = ("證券名稱", "股票名稱", "名稱", "Name", "CompanyName")
DATE_KEYS = ("日期", "資料日期", "Date")


def _signed(v: float | None, sign_cell: str | None) -> float | None:
    """有些表把漲跌的正負號放在另一欄 (漲跌(+/-))。"""
    if v is None or sign_cell is None:
        return v
    return -abs(v) if "-" in sign_cell else abs(v)


def _row_date(row: dict[str, str]) -> date | None:
    return parse_date(pick(row, *DATE_KEYS))


def parse_twse_quotes(text: str) -> list[dict]:
    """上市個股日成交資訊 (STOCK_DAY_ALL)。成交股數單位為股。"""
    out = []
    for row in read_table(text, CODE_KEYS):
        code = clean(pick(row, *CODE_KEYS))
        if not CODE_RE.match(code):
            continue
        close = num(pick(row, "收盤價", "ClosingPrice"))
        if close is None:
            continue
        out.append(
            {
                "code": code,
                "name": clean(pick(row, *NAME_KEYS)),
                "date": _row_date(row),
                "open": num(pick(row, "開盤價", "OpeningPrice")),
                "high": num(pick(row, "最高價", "HighestPrice")),
                "low": num(pick(row, "最低價", "LowestPrice")),
                "close": close,
                "change": _signed(num(pick(row, "漲跌價差", "Change")), pick(row, "漲跌(+/-)")),
                "volume": num(pick(row, "成交股數", "TradeVolume")),
            }
        )
    return out


def parse_tpex_quotes(text: str) -> list[dict]:
    """上櫃股票行情。成交股數單位為股。"""
    out = []
    for row in read_table(text, CODE_KEYS):
        code = clean(pick(row, *CODE_KEYS))
        if not CODE_RE.match(code):
            continue
        close = num(pick(row, "收盤", "收盤價", "Close"))
        if close is None:
            continue
        out.append(
            {
                "code": code,
                "name": clean(pick(row, *NAME_KEYS)),
                "date": _row_date(row),
                "open": num(pick(row, "開盤", "開盤價", "Open")),
                "high": num(pick(row, "最高", "最高價", "High")),
                "low": num(pick(row, "最低", "最低價", "Low")),
                "close": close,
                "change": num(pick(row, "漲跌", "Change")),
                "volume": num(pick(row, "成交股數", "TradingShares")),
            }
        )
    return out


def _blank_is_zero(cell: str | None) -> float | None:
    """證交所的融資融券表用空白表示 0；整個欄位不存在才是 None。"""
    return None if cell is None else 0.0 if clean(cell) == "" else num(cell)


def parse_twse_margin(text: str) -> list[dict]:
    """集中市場融資融券餘額 (MI_MARGN)。單位：張 (交易單位)。"""
    out = []
    for row in read_table(text, CODE_KEYS):
        code = clean(pick(row, *CODE_KEYS))
        if not CODE_RE.match(code):
            continue
        out.append(
            {
                "code": code,
                "date": _row_date(row),
                "margin_prev": _blank_is_zero(pick(row, "融資前日餘額")),
                "margin": _blank_is_zero(pick(row, "融資今日餘額")),
                "short_prev": _blank_is_zero(pick(row, "融券前日餘額")),
                "short": _blank_is_zero(pick(row, "融券今日餘額")),
            }
        )
    return out


def parse_tpex_margin(text: str) -> list[dict]:
    """上櫃股票融資融券餘額。單位：張。"""
    out = []
    for row in read_table(text, CODE_KEYS):
        code = clean(pick(row, *CODE_KEYS))
        if not CODE_RE.match(code):
            continue
        out.append(
            {
                "code": code,
                "date": _row_date(row),
                "margin_prev": num(pick(row, "前資餘額", "前資餘額(張)")),
                "margin": num(pick(row, "資餘額", "資餘額(張)")),
                "short_prev": num(pick(row, "前券餘額", "前券餘額(張)")),
                "short": num(pick(row, "券餘額", "券餘額(張)")),
            }
        )
    return out


def parse_tpex_insti(text: str) -> list[dict]:
    """上櫃股票三大法人買賣明細。單位：股。"""
    out = []
    for row in read_table(text, CODE_KEYS):
        code = clean(pick(row, *CODE_KEYS))
        if not CODE_RE.match(code):
            continue
        out.append(
            {
                "code": code,
                "date": _row_date(row),
                "foreign": num(pick(row, "外資及陸資買賣超股數", "外資及陸資-買賣超股數")),
                "trust": num(pick(row, "投信買賣超股數", "投信-買賣超股數")),
                "dealer": num(pick(row, "自營商買賣超股數", "自營商-買賣超股數")),
                "total": num(pick(row, "三大法人買賣超股數合計", "三大法人買賣超股數")),
            }
        )
    return out
