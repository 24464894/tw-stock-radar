"""列出要看哪些官網：上市、上櫃公司的網址來自官方「公司基本資料」，ETF 的發行公司和美股寫在 others.json。

    python -m fetcher.logos.targets 輸出.json
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from pathlib import Path

from ..extras import CODE, SOURCES
from ..parse import CODE_RE, clean, pick, read_table
from ..sources import download

OTHERS = json.loads((Path(__file__).parent / "others.json").read_text("utf-8"))


def site_url(text: str) -> str | None:
    """官方資料的網址寫法很亂：全形、大寫、沒有 http、好幾個寫在一起。整理成一個可以打開的"""
    text = unicodedata.normalize("NFKC", text).strip()
    m = re.search(r"(https?:/*)?([\w-]+(?:\.[\w-]+)+(?::\d+)?)([^\s,;、()]*)", text, re.I | re.A)
    if not m or text[:m.start()].endswith("@"):
        return None
    return f"{'http' if (m[1] or '').lower().startswith('http:') else 'https'}://{m[2].lower()}{m[3] or '/'}"


def parse_sites(text: str) -> dict[str, dict]:
    out = {}
    for r in read_table(text, CODE):
        code, url = clean(pick(r, *CODE)), site_url(pick(r, "網址") or "")
        if CODE_RE.match(code) and url:
            out[code] = {"name": clean(pick(r, "公司簡稱")), "url": url, "bare": "https" not in pick(r, "網址").lower()}
    return out


def issuer(name: str) -> str | None:
    """ETF 簡稱開頭是發行公司：主動國泰動能高息 → 國泰"""
    name = re.sub(r"^(主動|平衡|期)", "", name)
    return max((k for k in OTHERS["etf"] if name.startswith(k)), key=len, default=None)


def targets() -> list[dict]:
    sites = {**parse_sites(download(SOURCES["profile_twse"]["url"])), **parse_sites(download(SOURCES["profile_tpex"]["url"]))}
    return [*({"id": c, **v} for c, v in sites.items()),
            *({"id": f"etf-{i}", "name": k, "url": u} for i, (k, u) in enumerate(OTHERS["etf"].items())),
            *({"id": f"us-{c}", "name": c, "url": u} for c, u in OTHERS["us"].items())]


if __name__ == "__main__":
    out = targets()
    Path(sys.argv[1]).write_text(json.dumps(out, ensure_ascii=False), "utf-8")
    print(len(out), "個網站")
