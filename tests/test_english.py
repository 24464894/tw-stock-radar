"""英文版：每一段看得到的中文都要有英文，產生出來的程式要能跑，固定用詞要齊。

新增或改了中文字，這裡會失敗並印出缺哪些。補法見 docs/改UI指南.md 的「英文版」。
"""
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from english.build import FILES, SITE, WORDS, build, load_words
from english.jslex import CJK, Str, Tpl, scan
from fetcher import extras, sources

ROOT = Path(__file__).resolve().parents[1]
HAN = re.compile("[\u3400-\u9fff]")


def words_files():
    return sorted(p.relative_to(WORDS).as_posix()[:-5] for p in WORDS.rglob("*.json"))


def literals(items):
    """程式裡全部的字串（連 ${…} 裡面的）"""
    for x in items:
        if isinstance(x, Str):
            yield x.value
        elif isinstance(x, Tpl):
            yield from x.texts
            for _, _, inner in x.holes:
                yield from literals(inner)


class Words(unittest.TestCase):
    def test_nothing_missing(self):
        missing, unused = build(None)
        self.assertFalse(missing, "這些中文還沒有英文，請加進 english/words/（python3 -m english.build --missing）：\n" + json.dumps(missing, ensure_ascii=False, indent=1))
        self.assertFalse(unused, "這些英文已經用不到了，請從 english/words/ 刪掉或改成新的中文：\n" + json.dumps(unused, ensure_ascii=False, indent=1))

    def test_english_is_english(self):
        for rel in words_files():
            for zh, en in load_words(rel).items():
                if en is not None and CJK.search(en):
                    self.fail(f"english/words/{rel}.json：英文裡還有中文字或全形符號：{zh} → {en}")


class Terms(unittest.TestCase):
    """資料裡的固定用詞"""

    def setUp(self):
        self.terms = load_words("terms")

    def need(self, words):
        self.assertFalse(sorted(w for w in set(words) if w and HAN.search(w) and w not in self.terms), "english/words/terms.json 少了這些")

    def test_industries(self):
        self.need(extras.INDUSTRY.values())

    def test_us_names(self):
        self.need(json.loads((ROOT / "fetcher/iex/names.json").read_text("utf-8")).values())

    def test_sources(self):
        meta = json.loads((SITE / "data/meta.json").read_text("utf-8"))
        self.need([s["name"] for s in (extras.SOURCES | sources.SOURCES).values()] + [meta["license"]["name"], meta["coverage"]["note"]])

    def test_database_messages(self):
        sql = "\n".join(p.read_text("utf-8") for p in (ROOT / "supabase").rglob("*.sql") if p.name != "nightly_timer.sql")   # 那一份只有站長在 Supabase 裡執行，網站上看不到
        self.need(m for m in re.findall(r"raise exception '([^']+)'", sql) if "%" not in m)

    def test_kept_notes(self):
        """存進瀏覽器的中文說明：存的是中文，顯示時才換"""
        paper = [k for k, v in load_words("js/paper.js").items() if v is None and "{" not in k]
        self.assertTrue(paper)
        self.need(paper)


class Built(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp())
        cls.addClassCleanup(shutil.rmtree, cls.dir, True)
        build(cls.dir / "en")

    def test_i18n_has_same_exports(self):
        names = lambda p: set(re.findall(r"^export (?:async )?(?:const|function) (\w+)", p.read_text("utf-8"), re.M))  # noqa: E731
        self.assertEqual(names(SITE / "js/i18n.js"), names(FILES / "js/i18n.js") - {"en"})

    def test_every_file_is_there(self):
        want = {p.relative_to(SITE).as_posix() for p in (SITE / "js").rglob("*.js")} | {"index.html", "en.css", "js/terms.js", "manifest.webmanifest"}
        self.assertEqual({p.relative_to(self.dir / "en").as_posix() for p in (self.dir / "en").rglob("*") if p.is_file()}, want)

    def test_no_chinese_left(self):
        """產生出來的程式裡，只剩下故意留著的中文（資料欄位、策略語言的中文關鍵字）"""
        for p in sorted((self.dir / "en/js").rglob("*.js")):
            rel = p.relative_to(self.dir / "en").as_posix()
            if rel in ("js/terms.js", "js/i18n.js"):
                continue
            keep = {part.strip(" \n\t") for t in (rel, "common") for k, v in load_words(t).items() if v is None
                    for part in re.split(r"\{\d+\}", k.split(" @@ ")[0])}
            for text in literals(scan(p.read_text("utf-8"))):
                if CJK.search(text):
                    self.assertTrue(any(k and k in text for k in keep), f"{rel} 還有中文：{text[:80]}")

    def test_attribution_word_for_word(self):
        """IEX 要求的文字一個字都不能改"""
        find = lambda p: re.search(r"[^`'\"]*Data provided for free by IEX[^`'\"<]*", p.read_text("utf-8"))  # noqa: E731
        zh = [(p, find(p)) for p in (SITE / "js").rglob("*.js")]
        zh = [(p, m[0]) for p, m in zh if m]
        self.assertTrue(zh)
        for p, text in zh:
            self.assertEqual(find(self.dir / "en" / p.relative_to(SITE))[0], text)

    @unittest.skipUnless(shutil.which("node"), "沒有 node")
    def test_syntax(self):
        for p in (self.dir / "en/js").rglob("*.js"):
            r = subprocess.run(["node", "--check", "--input-type=module"], input=p.read_bytes(), capture_output=True)
            self.assertEqual(r.returncode, 0, f"{p.name}: {r.stderr.decode()[:500]}")


if __name__ == "__main__":
    unittest.main()
