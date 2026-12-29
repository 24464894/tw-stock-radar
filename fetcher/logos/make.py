"""從 collect.mjs 收回來的圖挑一張，做成清單用的 96×96 小圖。需要 Pillow 和 numpy，網站本身用不到。

    python -m fetcher.logos.make 候選資料夾      寫 site/img/logos/、site/data/logos.json、fetcher/logos/sources.json

挑的順序：官網給手機用的方形圖示 → 方形的 logo → 長條 logo 最左邊的圖案 → 小圖示 → 不太長的整個 logo。都不行就不放，網站會顯示文字圓圈。
看過以後要改的寫在 review.json：skip 不要這一家、use 改用第幾張（emblem 是只取左邊的圖案）、dark 要深色底、fit 不要切掉四個角。
"""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).parent
SITE = HERE.parents[1] / "site"
SIZE = 96           # 畫面上最大 40px，留給高解析度螢幕
SHARP = 44          # 原圖短邊至少這麼多點，放在 32px 的圓圈才清楚
SMALL = 24
DARK = (30, 41, 59)
Image.MAX_IMAGE_PIXELS = 40_000_000


def light(rgb) -> np.ndarray:
    return np.asarray(rgb, float) @ (0.299, 0.587, 0.114)


def cut(im: Image.Image) -> dict | None:
    """去掉四周的空白。回傳 { px: 去邊後的 RGBA 陣列, bg: 原本的底色或 None, full: 圖滿到邊 }"""
    a = np.asarray(im.convert("RGBA")).astype(float)
    if min(a.shape[:2]) < 8:
        return None
    edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    solid = edge[edge[:, 3] > 200]
    bg = None
    if len(solid) > len(edge) * 0.9:
        mid = np.median(solid[:, :3], axis=0)
        if (np.abs(solid[:, :3] - mid).max(axis=1) < 26).mean() > 0.9:
            bg = tuple(int(x) for x in mid)
    ink = (np.abs(a[:, :, :3] - bg).max(axis=2) > 26) & (a[:, :, 3] > 40) if bg else a[:, :, 3] > 40
    if ink.mean() < 0.01:
        return None
    ys, xs = np.where(ink.any(axis=1))[0], np.where(ink.any(axis=0))[0]
    box = slice(ys[0], ys[-1] + 1), slice(xs[0], xs[-1] + 1)
    px = a[box].copy()
    if bg:              # 底色換成透明，邊緣照差多少淡出，縮小後才不會有一圈雜色
        far = np.abs(px[:, :, :3] - bg).max(axis=2)
        px[:, :, 3] = np.minimum(px[:, :, 3], np.clip(far * 6, 0, 255))
    return {"px": px, "ink": ink[box], "bg": bg, "full": bg is None and len(solid) > len(edge) * 0.9}


def emblem(c: dict) -> dict | None:
    """長條 logo 左邊的圖案：找第一個夠寬的空隙，左邊那一塊接近方形才算"""
    ink = c["ink"]
    h, w = ink.shape
    cols = ink.any(axis=0)
    gap = max(2, round(h * 0.06))
    x = run = 0
    for x in range(w):
        run = 0 if cols[x] else run + 1
        if run >= gap and x - run + 1 >= h * 0.45:
            break
    else:
        return None
    end = x - run + 1
    part = ink[:, :end]
    ys = np.where(part.any(axis=1))[0]
    hh = ys[-1] - ys[0] + 1
    if hh < h * 0.7 or not 0.62 <= end / hh <= 1.6:      # 太矮或太寬的多半是第一個字
        return None
    s = slice(ys[0], ys[-1] + 1)
    if _letter(c, end, hh):
        return None
    return {**c, "px": c["px"][s, :end], "ink": part[s]}


def _letter(c: dict, end: int, tall: int) -> bool:
    """只是一行字的第一個字母（例如 UMC 的 U）：後面緊接著一樣高、一樣顏色的一塊"""
    cols, x, w = c["ink"].any(axis=0), end, c["ink"].shape[1]
    while x < w and not cols[x]:
        x += 1
    y = x
    while y < w and cols[y]:
        y += 1
    nxt = c["ink"][:, x:y]
    rows = np.where(nxt.any(axis=1))[0]
    if not len(rows) or rows[-1] - rows[0] + 1 < tall * 0.8 or not nxt[rows[0]:rows[-1] + 1].any(axis=1).all():      # 中間有空行就是兩行字
        return False
    a, b = (np.median(c["px"][:, i:j][c["ink"][:, i:j]][:, :3], axis=0) for i, j in ((0, end), (x, y)))
    return bool(np.abs(a - b).max() < 70)


WAIT = ("请稍候", "請稍候", "just a moment", "attention required")      # 被擋下來的檢查頁，上面的圖不是公司的


def shape(c: dict) -> tuple[float, int]:
    h, w = c["ink"].shape
    return w / h, min(w, h)


def options(rec: dict, folder: Path) -> list[dict]:
    """這一家每一張可以用的圖，好的排前面"""
    out = []
    for i, g in enumerate(rec["got"]):
        weak = g["type"] == "logo" and g["score"] < 8 and "logo" not in g["url"].lower()      # 可能是選單、信封之類的小圖案，旁邊要有公司的字才算
        try:
            c = cut(Image.open(folder / g["file"]))
        except OSError:
            continue
        if not c:
            continue
        ratio, side = shape(c)
        k = min(g["w"], g["h"]) / min(Image.open(folder / g["file"]).size) if not g.get("vector") else 9      # 原圖比存下來的大多少
        real, ld = side * max(1, k), {"icon": 0, "logo": 1, "ld": 2}[g["type"]]
        base = {"n": i, "g": g, "c": c, "part": "all"}
        if weak and ratio <= 1.7:
            continue
        if 0.45 <= ratio <= 1.7:
            tier = (1 if ld == 0 else 2) if real >= SHARP else 4 if real >= SMALL else 9
            out.append({**base, "rank": (tier, ld, -real)})
        elif ratio > 1.7 and g["type"] != "icon":
            e = emblem(c)
            if e and shape(e)[1] * max(1, k) >= 20:
                out.append({**base, "c": e, "part": "emblem", "rank": (3, ld, -shape(e)[1])})
            if ratio <= 6 and real >= 16 and not weak:
                out.append({**base, "rank": (5, ld, ratio)})
        elif ratio > 1.7 and ratio <= 6 and real >= 9:      # 方形圖示裡放的是一行字，像 Dell
            out.append({**base, "rank": (1.5 if min(g["w"], g["h"]) >= SHARP and ratio <= 4 else 6, ld, -real)})
    return sorted(out, key=lambda o: o["rank"])


def pinned(rec: dict, folder: Path, n: int, part) -> dict:
    """review.json 指定的那一張。part 是 all、emblem，或只要左邊幾成（0.3 就是左邊三成）"""
    g = rec["got"][n]
    c = cut(Image.open(folder / g["file"]))
    if part == "emblem":
        c = emblem(c)
    elif part != "all":
        im = Image.open(folder / g["file"]).convert("RGBA")
        xs = np.where(c["ink"].any(axis=0))[0]
        full = np.where((np.asarray(im)[:, :, 3] > 40).any(axis=0))[0] if c["bg"] is None else None
        left = int(full[0]) if full is not None else _left(im, c["bg"])
        c = cut(im.crop((max(0, left - 1), 0, left + round((xs[-1] + 1) * part), im.height)))
    if not c:
        raise ValueError(f"review.json：{rec['id']} 沒有 {n} {part}")
    return {"n": n, "g": g, "c": c, "part": part if part in ("all", "emblem") else "emblem", "rank": (0,)}


def _left(im: Image.Image, bg) -> int:
    a = np.asarray(im).astype(float)
    return int(np.where(((np.abs(a[:, :, :3] - bg).max(axis=2) > 26) & (a[:, :, 3] > 40)).any(axis=0))[0][0])


def mean_ink(c: dict) -> np.ndarray:
    a = c["px"][c["ink"]]
    return a[:, :3]


def paint(o: dict, dark: bool = False, fit: bool = False) -> Image.Image:
    """放進圓圈。原本就有底色的用原本的底色，透明的放白底；白色的 logo 放官網頁首的顏色或深色"""
    c, back = o["c"], o["g"].get("back")
    px, ink = c["px"], c["ink"]
    bg = c["bg"]
    if bg is None and not c["full"]:
        pale = (light(mean_ink(c)) > 215).mean() if c["ink"].mean() < 0.8 or c["ink"].mean() > 0.8 and (light(mean_ink(c)) > 215).mean() > 0.97 else 0      # 幾乎填滿的是白底的方塊，不是白色的 logo
        bg = (255, 255, 255)
        if dark or pale > 0.6:
            bg = tuple(back) if isinstance(back, list) and light(back) < 150 else DARK
    elif bg and dark:
        bg = DARK
    h, w = ink.shape
    ys, xs = np.nonzero(ink)
    cy, cx = (h - 1) / 2, (w - 1) / 2
    far = np.sqrt(((ys - cy) ** 2 + (xs - cx) ** 2).max()) + 0.5
    fill = not fit and c["full"] and 0.9 <= w / h <= 1.12
    k = SIZE / min(w, h) if fill else SIZE * 0.45 / far
    size = max(1, round(w * k)), max(1, round(h * k))
    im = Image.fromarray(np.clip(px, 0, 255).astype("uint8"), "RGBA").resize(size, Image.LANCZOS)
    p = np.asarray(im).astype(float)
    canvas = np.zeros((SIZE, SIZE, 3)) + (bg or (255, 255, 255))
    x, y = (SIZE - size[0]) // 2, (SIZE - size[1]) // 2
    sx, sy = max(0, -x), max(0, -y)
    p = p[sy:sy + SIZE, sx:sx + SIZE]
    x, y = max(0, x), max(0, y)
    zone = canvas[y:y + p.shape[0], x:x + p.shape[1]]
    zone[:] = zone * (1 - p[:, :, 3:] / 255) + p[:, :, :3] * p[:, :, 3:] / 255
    return Image.fromarray(np.clip(canvas, 0, 255).astype("uint8"), "RGB")


def print_of(im: Image.Image) -> str:
    """看起來一樣的圖會有一樣的指紋，用來抓好幾家不相干的公司共用同一張（架站公司的預設圖示）"""
    a = np.asarray(im.convert("L").resize((12, 12), Image.BOX)).astype(int)
    return hashlib.md5((a // 16).tobytes()).hexdigest()[:12]


def choose(folder: Path, review: dict) -> tuple[dict, list[dict]]:
    got, recs = {}, [r for f in sorted(folder.glob("found-*.json")) for r in json.loads(f.read_text("utf-8"))]
    for r in recs:
        if r["id"] in review.get("skip", {}) or any(w in r.get("title", "").lower() for w in WAIT):
            continue
        opts, want = options(r, folder), review.get("use", {}).get(r["id"])
        if want is not None:
            opts = [pinned(r, folder, *want)]
        elif opts and opts[0]["rank"][0] == 9:
            opts = []
        if opts:
            got[r["id"]] = {"rec": r, "o": opts[0], "im": paint(opts[0], r["id"] in review.get("dark", []), r["id"] in review.get("fit", []))}
    return got, recs


def main(folder: Path) -> None:
    review = json.loads((HERE / "review.json").read_text("utf-8"))
    others = json.loads((HERE / "others.json").read_text("utf-8"))
    got, _ = choose(folder, review)
    out = SITE / "img" / "logos"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.webp"):
        old.unlink()
    sources, files = {}, {}
    for k, g in sorted(got.items()):
        name = files[k] = k.removeprefix("us-")
        g["im"].save(out / f"{name}.webp", quality=86, method=6)
        src = g["rec"]["got"][g["o"]["n"]]
        sources[name] = {"name": g["rec"]["name"], "page": g["rec"]["page"], "image": src["url"] if src["url"].startswith("http") else "寫在網頁裡的圖",
                         **({"part": "只取左邊的圖案"} if g["o"]["part"] == "emblem" else {})}
    have = set(files.values())
    etf = {k: f"etf-{i}" for i, k in enumerate(others["etf"]) if f"etf-{i}" in have}
    etf |= {k: f for k, f in others["parent"].items() if k not in etf and f in have}
    doc = {"own": sorted(n for n in have if not n.startswith("etf-")), "same": {c: f for c, f in others["same"].items() if f in have},
           "etf": etf, "before": ["主動", "平衡", "期"]}
    (SITE / "data" / "logos.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), "utf-8")
    (HERE / "sources.json").write_text(json.dumps({"date": date.today().isoformat(), "logos": sources}, ensure_ascii=False, indent=0) + "\n", "utf-8")
    print(len(have), "張，共", sum(p.stat().st_size for p in out.glob("*.webp")) // 1024, "KB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
