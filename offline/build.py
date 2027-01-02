"""做「沒有網路也能看」要的檔案：site/version.json、site/sw.js、site/en/sw.js。都不存進 git，發佈時才產生。

    python3 -m offline.build                                    # 發佈時最後一步跑，要在 english.build 和所有資料檔之後
    python3 -m offline.build --data tests/browser/.data         # 瀏覽器測試用：data/ 的內容從別的資料夾來
    python3 -m offline.build --off                              # 做出「全部關掉」的版本（平常改 settings.json 就好）

名單是自動列的：程式、樣式、圖示全部，和 site/data/ 最上層的每個 json（太大的、用不到的寫在 SKIP）。
加了新的頁面或新的資料檔不用改這裡。怎麼運作見 offline/sw.js 開頭和 docs/改UI指南.md。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = HERE.parent / "site"
# 沒有網路時用不到，或太大。寫上原因
SKIP = {
    "history.json": "全部股票的歷史，十幾 MB，只有回測要用",
    "profile.json": "網頁沒有讀這個檔案",
    "release.json": "只有管理頁要看",
}
TOO_BIG = 6_000_000          # 一個檔案超過這麼大就不自動存，要想清楚再說
LANGS = {"zh": {"home": "", "root": "./"}, "en": {"home": "en/", "root": "../"}}


def digest(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()[:32]


def entry(path: str, file: Path) -> list:
    body = file.read_bytes()
    return [path, digest(body), len(body)]


def shell(site: Path, home: str) -> list:
    """一種語言打開網站要的程式、樣式、圖示"""
    base, files = site / home, {f"{home}index.html": site / home / "index.html"}
    files |= {p.relative_to(site).as_posix(): p for p in sorted((base / "js").rglob("*.js"))}
    files |= {p.relative_to(site).as_posix(): p for p in sorted((site / "css").glob("*.css"))}
    files |= {p.relative_to(site).as_posix(): p for p in sorted((site / "vendor").rglob("*.js"))}
    files |= {p.relative_to(site).as_posix(): p for p in sorted((site / "img").glob("icon*"))}
    files |= {f"{home}{n}": base / n for n in ("en.css", "manifest.webmanifest") if (base / n).exists()}
    return [entry(k, p) for k, p in files.items()]


def data(folder: Path, lang: str) -> list:
    """每次更新就存一份的資料。個股和美股線圖是看過才存 (sw.js 的 ONCE_SEEN)"""
    files = [p for p in sorted(folder.glob("*.json")) if p.name not in SKIP and not (p.name == "names_en.json" and lang == "zh")]
    files = [p for p in files if p.stat().st_size <= TOO_BIG]
    if (folder / "us/index.json").exists():
        files.append(folder / "us/index.json")
    days = folder / "recap/index.json"
    if days.exists():
        files.append(days)
        newest = json.loads(days.read_text("utf-8"))[:1]
        files += [folder / f"recap/{d if isinstance(d, str) else d['date']}.json" for d in newest]
    return [entry(f"data/{p.relative_to(folder).as_posix()}", p) for p in files if p.exists()]


def is_on() -> bool:
    return json.loads((HERE / "settings.json").read_text("utf-8"))["on"] is True


def script(name: str, build: dict) -> str:
    src = (HERE / name).read_text("utf-8")
    if src.count("const BUILD = null;") != 1:
        raise ValueError(f"offline/{name} 找不到要填 BUILD 的地方")
    return src.replace("const BUILD = null;", f"const BUILD = {json.dumps(build, ensure_ascii=False, separators=(',', ':'))};")


def build(site: Path = SITE, folder: Path | None = None, on: bool | None = None, at: int | None = None) -> dict:
    folder, on, at = folder or site / "data", is_on() if on is None else on, at or int(time.time())
    langs = {k: v for k, v in LANGS.items() if (site / v["home"] / "index.html").exists()}
    lists = {k: (shell(site, v["home"]), data(folder, k)) for k, v in langs.items()} if on else {}
    version = digest(json.dumps(lists, sort_keys=True).encode())[:12] if on else "off"
    meta = folder / "meta.json"
    date = json.loads(meta.read_text("utf-8")).get("latest_trading_date") if meta.exists() else None
    for k, v in langs.items():
        info = {"lang": k, "v": version, "at": at, "date": date, "root": v["root"], "html": f"{v['home']}index.html"}
        if on:
            info |= {"shell": lists[k][0], "data": lists[k][1]}
        (site / v["home"] / "sw.js").write_text(script("sw.js" if on else "off.js", info), "utf-8")
    (site / "version.json").write_text(json.dumps({"v": version, "at": at, "on": on}), "utf-8")       # 最後才寫
    return {k: sum(f[2] for part in x for f in part) for k, x in lists.items()}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path)
    ap.add_argument("--off", action="store_true")
    a = ap.parse_args()
    sizes = build(folder=a.data, on=False if a.off else None)
    print("離線功能：" + ("、".join(f"{k} {n / 1e6:.1f} MB" for k, n in sizes.items()) if sizes else "關掉了"))
