"""股票的官方英文名稱，給英文版網站用：上市、上櫃公司的「英文簡稱」，和上市 ETF 的「基金英文名稱」。

跟其他資料一樣來自政府資料開放平臺（政府資料開放授權條款-第1版）。寫成 site/data/names_en.json {代號: 英文名}。
沒有英文名的（例如上櫃 ETF）不在裡面，英文版會顯示中文名。

    python -m fetcher.english_names     # 只更新這一個檔案。平常由 extras.py 每晚一起更新
"""

from __future__ import annotations

import json
import re
from html import unescape             # 官方檔案把 S&P 寫成 S&amp;P
from pathlib import Path

from .parse import CODE_RE, clean, pick, read_table

FILE = "names_en.json"
CODE = ("公司代號", "基金代號")
NAME = ("英文簡稱", "基金英文名稱")
WIDE = str.maketrans({chr(c): chr(c - 0xFEE0) for c in range(0xFF01, 0xFF5F)} | {"\u3000": " "})   # 全形英數換成半形


def parse_names(text: str) -> dict[str, str]:
    out = {}
    for r in read_table(text, CODE):
        code = clean(pick(r, *CODE))
        name = re.sub(r"\s+", " ", unescape((pick(r, *NAME) or "").translate(WIDE))).strip(" \"'")
        if CODE_RE.match(code) and re.search("[A-Za-z]", name) and not re.search("[\u3400-\u9fff<>]", name):
            out[code] = name[:120]
    return out


def save(folder: Path, names: dict[str, str]) -> int:
    """跟原來的合在一起存。某個來源沒抓到時，舊的名稱還在"""
    p = folder / FILE
    old = json.loads(p.read_text("utf-8")) if p.exists() else {}
    new = dict(sorted((old | names).items()))
    if new:
        p.write_text(json.dumps(new, ensure_ascii=False, indent=0) + "\n", "utf-8")
    return len(new)


def main() -> None:
    from .extras import SOURCES
    from .sources import download
    names: dict[str, str] = {}
    for key in ("profile_twse", "profile_tpex", "etf_twse"):
        got = parse_names(download(SOURCES[key]["url"]))
        print(key, len(got), list(got.items())[:3])
        names |= got
    print(save(Path(__file__).resolve().parent.parent / "site/data", names))


if __name__ == "__main__":
    main()
