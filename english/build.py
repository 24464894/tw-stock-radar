"""做英文版網站：把 site/ 的中文字換成 english/words/ 裡的英文，存到 site/en/。

    python3 -m english.build              # 產生 site/en/（發佈時會自動跑）
    python3 -m english.build --missing    # 只列出還沒有英文的字，印成可以直接貼進 words/ 的樣子
    python3 -m english.build --unused     # 列出已經用不到的英文

中文版的程式完全不用改。寫法見 docs/改UI指南.md 的「英文版」。
"""
from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path

from .jslex import CJK, LexError, Name, Regex, Str, Tpl, scan

ROOT = Path(__file__).resolve().parents[1]
SITE, WORDS, FILES = ROOT / "site", ROOT / "english" / "words", ROOT / "english" / "files"

HOME = "https://24464894.github.io/tw-stock-radar/"      # 正式網址，跟 site/index.html、site/sitemap.xml 一樣

HOLE, DONE = 0xE000, 0xF000            # 處理到一半時，${…} 和翻好的段落各用一個特殊字元代替
_H = "[\ue000-\uefff]"
TAG = re.compile(r"<!--.*?-->|</?[A-Za-z][^<>]*>", re.S)
ATTR = re.compile(r"""([\w-]+)=("[^"]*"|'[^']*')""")
SLOT = re.compile(r"\{(\d+)(?:\|([^{}|]*)\|([^{}|]*)|:(\w+))?\}")
WAY_UP = re.compile(r"^(?:\.\./)+vendor/")


class Words:
    """一個檔案用的英文：先找 words/<檔名>.json，再找 words/common.json。

    鍵是中文，${…} 寫成 {0}、{1}。值是英文；null 代表這個字是資料或程式要比對的，不能翻。
    鍵裡可以有 HTML 標籤（整句一起翻）。同樣的字在不同地方要翻得不一樣時，在鍵後面加
    「 @@ 同一行的某段程式」，或「 @@ <緊接在這個字串前面的程式」。
    """

    def __init__(self, rel: str):
        self.rel = rel
        self.own = load_words(rel)
        self.common = load_words("common")
        self.used: set[str] = set()
        self.missing: dict[str, str] = {}

    def phrases(self):
        return [k for k in self.own if "<" in k and TAG.search(k)]

    @staticmethod
    def fits(ctx: str, where: tuple[str, str]) -> bool:
        line, before = where
        return before.endswith(ctx[1:]) if ctx.startswith("<") else ctx in line

    def look(self, key: str, where: tuple[str, str]):
        """回傳 (找到沒, 英文)。前後的空白照原文留著；鍵自己帶空白時整個換掉"""
        body = key.strip(" \n\t")
        pad = (key[:len(key) - len(key.lstrip(" \n\t"))], key[len(key.rstrip(" \n\t")):])
        for name, table in (("own", self.own), ("common", self.common)):
            for k in (key, body):
                hit = next((f for f in table if f.startswith(f"{k} @@ ") and self.fits(f[len(k) + 4:], where)), k if k in table else None)
                if hit is None:
                    continue
                if name == "own":
                    self.used.add(hit)
                v = table[hit]
                if v is None:
                    return True, None
                return True, v if k == key else pad[0] + v + pad[1]
        self.missing.setdefault(body, where[0].strip()[:160])
        return False, None


def load_words(rel: str) -> dict:
    p = WORDS / f"{rel}.json"
    if not p.exists():
        return {}

    def once(pairs):
        d = {}
        for k, v in pairs:
            if k in d:
                raise ValueError(f"{p.name} 有兩個「{k}」")
            d[k] = v
        return d
    return json.loads(p.read_text("utf-8"), object_pairs_hook=once)


class Page:
    """翻一段文字。holes 是裡面每個 ${…} 的程式碼。"""

    def __init__(self, words: Words, holes: list[str], where: tuple[str, str], quote):
        self.w, self.holes, self.where, self.quote = words, holes, where, quote
        self.done: list[str] = []
        self.helper = False

    def keep(self, text: str) -> str:
        self.done.append(text)
        return chr(DONE + len(self.done) - 1)

    def fill(self, en: str, nums: list[int]) -> str:
        """英文裡的 {0} 換回程式碼"""
        out, at, seen = [], 0, set()
        for m in SLOT.finditer(en):
            n = int(m[1])
            if n >= len(nums):
                raise ValueError(f"{self.w.rel}: 英文用了不存在的 {m[0]}：{en}")
            seen.add(n)
            out.append(self.quote(en[at:m.start()]))
            code = self.holes[nums[n]]
            if m[2] is not None:
                self.helper = True
                out.append(f"${{$en.count({code}, {json.dumps(m[2])}, {json.dumps(m[3])})}}")
            elif m[4] == "drop":
                pass
            elif m[4]:
                self.helper = True
                out.append(f"${{$en.{m[4]}({code})}}")
            else:
                out.append(f"${{{code}}}")
            at = m.end()
        out.append(self.quote(en[at:]))
        if seen != set(range(len(nums))):
            raise ValueError(f"{self.w.rel}: 英文少用了中文裡的 {{{min(set(range(len(nums))) - seen)}}}：{en}")
        return "".join(out)

    def chunk(self, text: str, attr=False) -> str:
        nums: list[int] = []

        def number(m):
            nums.append(ord(m[0]) - HOLE)
            return f"{{{len(nums) - 1}}}"
        key = re.sub(_H, number, text)
        ok, en = self.w.look(key, self.where)
        if en is None:
            return text
        if attr and re.search(r'["<>]', en):
            raise ValueError(f'{self.w.rel}: 屬性裡的英文不能有 " < >：{en}')
        return self.keep(self.fill(en, nums))

    def tag(self, text: str) -> str:
        return ATTR.sub(lambda m: f"{m[1]}={m[2][0]}{self.chunk(m[2][1:-1], True)}{m[2][0]}" if CJK.search(m[2]) else m[0], text)

    def text(self, text: str) -> str:
        if not CJK.search(text):
            return text
        if ATTR.search(text) and any(CJK.search(m[0]) for m in ATTR.finditer(text)):   # 只有半個標籤的片段：title="…"
            text = self.tag(text)
            if not CJK.search(text):
                return text
        return self.chunk(text)

    def run(self, t: str) -> str:
        for key in self.w.phrases():
            k, _, ctx = key.partition(" @@ ")
            if ctx and not Words.fits(ctx, self.where):
                continue
            pat = re.compile(re.sub(r"\\\{(\d+)\\\}", lambda m: f"({_H})", re.escape(k)))
            order = [int(x) for x in re.findall(r"\{(\d+)\}", k)]

            def one(m, key=key, order=order):
                self.w.used.add(key)
                en = self.w.own[key]
                if en is None:
                    return self.keep(m[0])
                nums = [0] * len(order)
                for slot, hole in zip(order, m.groups()):
                    nums[slot] = ord(hole) - HOLE
                return self.keep(self.fill(en, nums))
            t = pat.sub(one, t)
        if not CJK.search(t):
            return self.back(t)
        out, at = [], 0
        for m in TAG.finditer(t):
            out += [self.text(t[at:m.start()]), self.tag(m[0]) if CJK.search(m[0]) else m[0]]
            at = m.end()
        out.append(self.text(t[at:]))
        return self.back("".join(out))

    def back(self, t: str) -> str:
        while re.search("[\uf000-\uf8ff]", t):
            t = re.sub("[\uf000-\uf8ff]", lambda m: self.done[ord(m[0]) - DONE], t)
        return re.sub(_H, lambda m: f"${{{self.holes[ord(m[0]) - HOLE]}}}", t)


def in_template(text: str) -> str:
    return text.replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${")


def translate_js(src: str, words: Words) -> str:
    helper = False

    def emit(start, end, items):
        nonlocal helper
        out, at = [], start
        for x in items:
            out.append(src[at:x.start])
            at = x.end
            where = (src[src.rfind("\n", 0, x.start) + 1:(src.find("\n", x.end) if "\n" in src[x.end:] else len(src))], src[max(0, x.start - 60):x.start].rstrip())
            if isinstance(x, Str):
                v = x.value
                if CJK.search(v):
                    p = Page(words, [], where, lambda s: s)
                    out.append(json.dumps(p.run(v), ensure_ascii=False))
                elif WAY_UP.match(v):
                    out.append(json.dumps("../" + v))
                else:
                    out.append(x.raw)
            elif isinstance(x, Tpl):
                holes = [emit(a, b, inner) for a, b, inner in x.holes]
                text = x.texts[0] + "".join(chr(HOLE + i) + t for i, t in enumerate(x.texts[1:]))
                p = Page(words, holes, where, in_template)
                out.append("`" + p.run(text) + "`")
                helper |= p.helper
            else:
                out.append(x.raw)
        out.append(src[at:end])
        return "".join(out)

    body = emit(0, len(src), scan(src))
    if helper:
        depth = words.rel.count("/")
        body = f"import {{ en as $en }} from '{'../' * (depth - 1) or './'}i18n.js';\n" + body
    return body


def translate_html(src: str, words: Words) -> str:
    out = []
    for i, part in enumerate(re.split(r"(<script\b.*?</script>)", src, flags=re.S)):
        if i % 2:
            out.append(part)
            continue
        p = Page(words, [], ("", ""), lambda s: s)
        out.append(p.run(part))
    return "".join(out)


def index_page(words: Words) -> str:
    """英文版的 index.html：文字換掉，css、圖示和中文版共用同一份"""
    html = translate_html((SITE / "index.html").read_text("utf-8"), words)
    html = html.replace('<html lang="zh-Hant">', '<html lang="en">')
    html = re.sub(r'(href|src)="(css|img)/', r'\1="../\2/', html)
    html = html.replace("</head>", '  <link rel="stylesheet" href="en.css">\n</head>', 1)
    # 給搜尋引擎看的：英文版是另外一頁，要說自己的網址
    for old, new in ((f'rel="canonical" href="{HOME}"', f'rel="canonical" href="{HOME}en/"'), (f'property="og:url" content="{HOME}"', f'property="og:url" content="{HOME}en/"'),
                     ('property="og:locale" content="zh_TW"', 'property="og:locale" content="en_US"')):
        if old not in html:
            raise ValueError(f"index.html 找不到 {old}")
        html = html.replace(old, new, 1)
    # 中文版的「選過英文就換過去」和換語言的按鈕，在這裡要反過來
    html = html.replace("<script>", '<script data-lang="en">', 1)
    return html.replace('<a href="en/"', '<a href="../"', 1).replace('lang="en" title="English version">EN<', 'lang="zh-Hant" title="中文版">中文<', 1)


def build(out: Path | None):
    """out = None 只檢查。回傳 (每個檔案缺的英文, 每個檔案沒用到的英文)"""
    missing, unused, made = {}, {}, {}
    jobs = [("index.html", SITE / "index.html")] + [("js/" + p.relative_to(SITE / "js").as_posix(), p) for p in sorted((SITE / "js").rglob("*.js"))]
    for rel, path in jobs:
        if (FILES / rel).exists():        # 有專用的英文版檔案，直接用
            made[rel] = (FILES / rel).read_text("utf-8")
            continue
        w = Words(rel)
        try:
            made[rel] = index_page(w) if rel == "index.html" else translate_js(path.read_text("utf-8"), w)
        except LexError as e:
            raise LexError(f"{rel}: {e}") from None
        if w.missing:
            missing[rel] = w.missing
        if left := [k for k in w.own if k not in w.used]:
            unused[rel] = left
    names = {rel for rel, _ in jobs}
    for p in WORDS.rglob("*.json"):
        rel = p.relative_to(WORDS).as_posix()[:-5]
        if rel != "common" and rel != "terms" and rel not in names:
            unused[rel] = ["（整個檔案）"]
    if out:
        shutil.rmtree(out, ignore_errors=True)
        for rel, text in made.items():
            (out / rel).parent.mkdir(parents=True, exist_ok=True)
            (out / rel).write_text(text, "utf-8")
        for p in FILES.rglob("*"):
            rel = p.relative_to(FILES)
            if p.is_file() and rel.as_posix() not in made:
                (out / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(p, out / rel)
        terms = load_words("terms")
        (out / "js" / "terms.js").write_text(f"export default {json.dumps(terms, ensure_ascii=False)};\n", "utf-8")
    return missing, unused


def main(argv):
    check = "--missing" in argv
    missing, unused = build(None if check or "--unused" in argv else SITE / "en")
    if check:
        for rel, words in missing.items():
            print(f"\nenglish/words/{rel}.json")
            print(json.dumps({k: "" for k in words}, ensure_ascii=False, indent=1))
        return bool(missing)
    if "--unused" in argv:
        for rel, keys in unused.items():
            print(rel, *keys, sep="\n  ")
        return False
    n = sum(len(v) for v in missing.values())
    print(f"英文版好了：site/en/{f'，有 {n} 段還沒有英文，先顯示中文。看缺哪些：python3 -m english.build --missing' if n else ''}")
    return False


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
