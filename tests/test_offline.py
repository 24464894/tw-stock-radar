"""裝成 App、沒有網路也能看：存哪些檔案、存多大、關得掉。真的存、換版本、斷線的測試在 tests/browser/offline.spec.mjs。"""
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from offline import build as B

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


class OfflineTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name) / "site"
        shutil.copytree(SITE, self.site, ignore=shutil.ignore_patterns("data", "logos", "en", "sw.js", "version.json", "*.map"))
        shutil.copytree(self.site / "js", self.site / "en/js")
        shutil.copy(self.site / "index.html", self.site / "en/index.html")

    def made(self, home=""):
        src = (self.site / home / "sw.js").read_text("utf-8")
        return src, json.loads(re.search(r"^const BUILD = (.*);$", src, re.M)[1])

    def test_lists_every_file_of_both_languages(self):
        B.build(self.site, SITE / "data", on=True, at=5)
        version = json.loads((self.site / "version.json").read_text("utf-8"))
        for home, lang in (("", "zh"), ("en/", "en")):
            _, b = self.made(home)
            self.assertEqual((b["lang"], b["v"], b["at"]), (lang, version["v"], 5))
            paths = {f[0] for f in b["shell"]}
            self.assertEqual({p for p in paths if p.endswith(".js") and "/js/" in f"/{p}"}, {p.relative_to(self.site).as_posix() for p in (self.site / home / "js").rglob("*.js")})
            for need in (f"{home}index.html", "css/theme.css", "vendor/supabase.js", "img/icon.svg"):
                self.assertIn(need, paths)
            self.assertFalse([p for p in paths if "logos/" in p or p.endswith(".map")])

    def test_every_data_file_is_kept_or_explained(self):
        """site/data 最上層的檔案，不是跟著存，就是在 SKIP 寫了原因"""
        folder = SITE / "data"
        kept = {f[0] for f in B.data(folder, "en")}
        missing = [p.name for p in folder.glob("*.json") if f"data/{p.name}" not in kept and p.name not in B.SKIP]
        self.assertEqual(missing, [], f"這些檔案超過 {B.TOO_BIG} 位元組，沒有跟著存。要嘛縮小，要嘛在 offline/build.py 的 SKIP 寫原因")
        self.assertTrue(all(B.SKIP.values()))
        self.assertTrue(any(k.startswith("data/recap/2") for k in kept), "最新一天的盤後重點")
        for name in ("snapshot", "meta", "stocks", "market", "events", "news"):
            self.assertIn(f"data/{name}.json", kept)

    def test_stays_modest(self):
        total = sum(B.build(self.site, SITE / "data", on=True)[k] for k in ("zh",))
        self.assertLess(total, 15_000_000, "每個訪客的瀏覽器都會存一份，不要太大")

    def test_version_follows_the_content(self):
        B.build(self.site, SITE / "data", on=True, at=1)
        a = self.made()[1]["v"]
        B.build(self.site, SITE / "data", on=True, at=2)
        self.assertEqual(self.made()[1]["v"], a, "內容一樣就是同一版")
        with (self.site / "js/recap.js").open("a") as f:
            f.write("\n")
        B.build(self.site, SITE / "data", on=True, at=3)
        self.assertNotEqual(self.made()[1]["v"], a)

    def test_can_be_switched_off(self):
        B.build(self.site, SITE / "data", on=False)
        src, b = self.made()
        self.assertEqual(json.loads((self.site / "version.json").read_text("utf-8"))["on"], False)
        self.assertNotIn("addEventListener('fetch'", src)
        self.assertIn("registration.unregister()", src)
        self.assertEqual(b["lang"], "zh")
        self.assertIsInstance(json.loads((ROOT / "offline/settings.json").read_text("utf-8"))["on"], bool)

    def test_opening_the_site_can_never_hang(self):
        """打開網站這一步一定要有時間上限。沒有的話，寫壞的背景程式會讓整個網站打不開，連關掉它的版本都拿不到（用真的 Chrome 試過）"""
        src = (ROOT / "offline/sw.js").read_text("utf-8")
        self.assertEqual(re.findall(r"event\.respondWith\((.*openPage.*)\);", src), ["late(MOST_MS, openPage(req)).catch(() => fromNet(req))"])
        self.assertLessEqual(int(re.search(r"MOST_MS = (\d+)", src)[1]), 15000)
        self.assertNotIn("skipWaiting()", "\n".join(x for x in src.splitlines() if not x.strip().startswith("//")), "新的背景程式不要馬上接手，原因寫在 install 那裡")

    def test_both_scripts_parse(self):
        if not shutil.which("node"):
            self.skipTest("node not installed")
        for on in (True, False):
            B.build(self.site, SITE / "data", on=on)
            subprocess.run(["node", "--check", str(self.site / "sw.js")], check=True)

    def test_published_last(self):
        """名單要在所有檔案都做好之後才列，不然內容對不起來，誰都存不了"""
        steps = (ROOT / ".github/workflows/pages.yml").read_text("utf-8")
        at = steps.index("offline.build")
        for before in ("fetcher.bundle", "fetcher.iex.build", "name: ranks\n          path: site/data", "english.build\n", "site/data/release.json"):
            self.assertLess(steps.index(before), at, before)
        self.assertLess(at, steps.index("upload-pages-artifact"))

    def test_manifests(self):
        for path, home in ((SITE / "manifest.webmanifest", "/tw-stock-radar/"), (ROOT / "english/files/manifest.webmanifest", "/tw-stock-radar/en/")):
            m = json.loads(path.read_text("utf-8"))
            self.assertEqual((m["id"], m["start_url"], m["display"]), (home, "./#/today", "standalone"))
            for i in m["icons"]:
                self.assertTrue((SITE / i["src"].replace("../", "")).exists(), i["src"])


if __name__ == "__main__":
    unittest.main()
