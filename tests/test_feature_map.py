"""功能連動表 (site/js/featureMap.js) 有沒有漏填。新功能沒寫進去、哪一格沒回答、檢查指到不存在的東西，都會失敗，網站就不會發佈。

真的把每一條連結按一次的是 tests/browser/links.spec.mjs。怎麼填見 docs/改UI指南.md「新功能要先填連動表」。
"""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE, JS, BROWSER = ROOT / "site", ROOT / "site/js", ROOT / "tests/browser"
HOW = "請寫進 site/js/featureMap.js（怎麼寫見 docs/改UI指南.md「新功能要先填連動表」）"
ACTIONS = {"click", "fill", "check", "select"}


@unittest.skipUnless(shutil.which("node"), "node not installed")
class FeatureMapTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        js = f"""globalThis.localStorage = {{ getItem: () => null, setItem() {{}}, removeItem() {{}}, key: () => null, length: 0 }};
        const m = await import('{(JS / "featureMap.js").as_uri()}'), r = await import('{(JS / "route.js").as_uri()}'), u = await import('{(JS / "userdata.js").as_uri()}'), p = await import('{(JS / "stockPages.js").as_uri()}');
        console.log(JSON.stringify({{ groups: m.GROUPS, place: m.PLACE, tree: m.tree().map(g => [g.id, g.features.flatMap(f => [f.id, ...f.kids.map(k => k.id)])]), related: Object.fromEntries(m.FEATURES.map(f => [f.id, m.related(f.id).map(r => r.id)])), features: m.FEATURES, columns: m.COLUMNS, columnName: m.COLUMN_NAME, stores: m.STORES, shared: m.SHARED_FILES, kinds: Object.keys(u.LIMITS), stockPages: p.pagesOf('2330').map(x => x.feature || x.id),
          routes: Object.fromEntries(m.FEATURES.map(f => [f.id, r.parseRoute(f.open).page])), cells: Object.fromEntries(m.FEATURES.map(f => [f.id, m.cells(f)])) }}));"""
        cls.map = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
        cls.ids = {f["id"] for f in cls.map["features"]}
        cls.source = "\n".join(p.read_text("utf-8") for p in [SITE / "index.html", *(JS / "ui").rglob("*.js")] if p.name != "featureMapView.js")

    def links(self):
        for fid, cells in self.map["cells"].items():
            for col, c in cells:
                yield f"{fid} → {col}", fid, col, c

    def test_every_page_is_in_the_map(self):
        pages = set(re.findall(r'<section id="view-([\w-]+)"', (SITE / "index.html").read_text("utf-8")))
        mine = [f["page"] for f in self.map["features"] if f.get("page")]
        self.assertEqual(sorted(pages - set(mine)), [], f"這些頁面不在連動表裡，{HOW}")
        self.assertEqual(sorted(set(mine) - pages), [], "連動表裡的頁面在 index.html 找不到")
        self.assertEqual(len(mine), len(set(mine)), "同一頁寫了兩次")
        for f in self.map["features"]:
            if f.get("page"):
                self.assertEqual(self.map["routes"][f["id"]], f["page"], f"{f['id']} 的 open 打開的不是它自己的頁面")

    def test_every_feature_has_a_place_on_the_site_map(self):
        """管理頁的網站地圖：每個功能要有分群、在哪裡、做什麼用；選單上的每一項也都要在地圖上"""
        place, groups = self.map["place"], {g["id"] for g in self.map["groups"]}
        self.assertEqual(sorted(self.ids - set(place)), [], f"這些功能沒有分到哪一群，{HOW}的 PLACE")
        self.assertEqual(sorted(set(place) - self.ids), [], "PLACE 裡的這些功能已經不在了")
        nav = set(re.findall(r'data-nav="([\w-]+)"', (SITE / "index.html").read_text("utf-8")))
        for fid, p in place.items():
            self.assertIn(p["group"], groups, f"{fid} 的群組不存在")
            self.assertTrue(p["what"].strip(), f"{fid} 沒有寫做什麼用")
            self.assertTrue(p["menu"] or p["path"], f"{fid} 沒有寫在哪裡")
            self.assertTrue(not p["menu"] or p["menu"] in nav, f"{fid}：上方選單沒有 {p['menu']}")
            if p["under"]:
                self.assertEqual(place[p["under"]]["group"], p["group"], f"{fid} 跟它上面的 {p['under']} 不在同一群")
                self.assertIsNone(place[p["under"]]["under"], f"{fid}：地圖只有兩層")
        self.assertEqual(sorted(nav - {p["menu"] for p in place.values()}), [], "上方選單的這幾項不在網站地圖裡")
        drawn = [f for _, fs in self.map["tree"] for f in fs]
        self.assertEqual(sorted(drawn), sorted(self.ids), "每個功能在地圖上剛好出現一次")
        self.assertTrue(all(fs for _, fs in self.map["tree"]), "有一群是空的")
        for a, others in self.map["related"].items():
            for b in others:
                self.assertIn(a, self.map["related"][b], f"{a} 和 {b} 的關係兩邊要一樣")

    def test_browser_tests_follow_the_map(self):
        """每一頁的中文版和英文版、每一條連結，都是照這張表去跑，不是另外抄一份"""
        for name in ("links", "english"):
            self.assertIn("featureMap.js", (BROWSER / f"{name}.spec.mjs").read_text("utf-8"), f"tests/browser/{name}.spec.mjs 要照連動表跑")

    def test_every_view_file_belongs_to_a_feature(self):
        files = {p.relative_to(JS / "ui").as_posix() for p in (JS / "ui").rglob("*.js")}
        known = {x for f in self.map["features"] for x in f["files"]} | set(self.map["shared"])
        self.assertEqual(sorted(files - known), [], f"這些畫面檔案不知道屬於哪個功能，{HOW}")
        self.assertEqual(sorted(known - files), [], "連動表裡的檔案不存在")

    def test_every_cell_is_answered(self):
        self.assertEqual(len(self.ids), len(self.map["features"]), "功能的 id 重複了")
        for col in self.map["columns"]:
            self.assertTrue(col in self.ids or col in self.map["columnName"], f"欄位 {col} 沒有名字")
        for where, fid, col, c in self.links():
            self.assertIsNotNone(c, f"{where} 還沒回答要不要連，{HOW}")
            self.assertTrue(col in self.ids or col in self.map["columnName"], f"{where}：沒有這個功能")
            if c["state"] != "self":
                self.assertTrue(c["how"].strip(), f"{where} 沒有寫怎麼連或為什麼不連")
        for f in self.map["features"]:
            cols = [c for _, cs in f["no"] for c in cs.split()]
            self.assertEqual(sorted(set(cols) & set(f["links"])), [], f"{f['id']}：同一格又說有連、又說不連")
            self.assertEqual(len(cols), len(set(cols)), f"{f['id']}：不連的原因寫了兩次")
            self.assertEqual(sorted(set(cols) - set(self.map["columns"])), [], f"{f['id']}：不用連的只要寫 COLUMNS 裡有的")

    def test_every_link_can_be_checked(self):
        """打勾的格子都要有一個檢查，而且檢查指到的元件、測試、資料真的存在"""
        for where, _, _, c in self.links():
            if c["state"] != "ok":
                continue
            check = c.get("check") or {}
            kinds = [k for k in ("hook", "test", "unit", "store", "english") if k in check]
            self.assertEqual(len(kinds), 1, f"{where} 沒有寫怎麼檢查（或寫了兩種）")
            for hook in [check.get("hook"), *(h for _, h, *_ in check.get("do", []))]:
                if hook:
                    self.assertTrue(self.has_hook(hook), f"{where}：網站上沒有 data-hook=\"{hook}\"")
            for action, *_ in check.get("do", []):
                self.assertIn(action, ACTIONS, where)
            if "store" in check:
                self.assertTrue(self.map["stores"].get(check["store"], {}).get("synced"), f"{where}：{check['store']} 沒有跟著帳號走")
            if "unit" in check:
                name, title = check["unit"].split(" › ")
                self.assertIn(f"def {title}(", (ROOT / "tests" / name).read_text("utf-8"), f"{where}：找不到這個測試，改了測試名稱要一起改")
            if "test" in check:
                name, title = check["test"].split(" › ")
                self.assertIn(f"test('{title}'", (BROWSER / name).read_text("utf-8"), f"{where}：找不到這個測試，改了測試名稱要一起改")

    def has_hook(self, hook):
        if f'data-hook="{hook}"' in self.source or f"'{hook}'" in self.source:
            return True
        # data-hook="open-${p.id}" 這種，前面固定、後面是資料
        return any(hook.startswith(head) and hook.endswith(tail) and (head or tail) for head, tail in re.findall(r'data-hook="([\w-]*)\$\{[^"]*?\}([\w-]*)"', self.source))

    def test_everything_saved_is_accounted_for(self):
        """存在瀏覽器或帳號的東西都要寫進 STORES，說會不會跟著帳號走"""
        found = {}
        for p in JS.rglob("*.js"):
            if p.name in ("featureMap.js", "featureMapView.js"):
                continue
            for key in re.findall(r"['\"`]((?:tw-stock-radar|private)[.-][\w.-]+)", p.read_text("utf-8")):
                found.setdefault(key, p.relative_to(JS).as_posix())
        found.pop("tw-stock-radar.doc.", None)
        found.update({f"tw-stock-radar.doc.{k}": "userdata.js" for k in self.map["kinds"]})
        stores = self.map["stores"]
        self.assertEqual({k: v for k, v in found.items() if k not in stores}, {}, f"這些存起來的東西沒有說會不會跟著帳號走，{HOW}的 STORES")
        self.assertEqual(sorted(set(stores) - set(found)), [], "STORES 裡的這些已經沒有在用了")
        for k, s in stores.items():
            self.assertIn(s["feature"], self.ids, k)
            self.assertTrue(s.get("synced") or s.get("why"), f"{k} 不跟著帳號走，要寫原因")
        for f in {s["feature"] for s in stores.values() if s.get("synced")}:
            cell = dict(self.map["cells"][f])["account"]
            self.assertEqual(cell["state"], "ok", f"{f} 存的東西會跟著帳號走，連動表的 account 要打勾")

    def test_stock_pages_have_the_shared_buttons(self):
        """看一檔股票的頁面都用同一排按鈕，不能自己另外寫一份"""
        for f in self.map["features"]:
            if f["id"] in ("chart", "fund", "season", "dca"):
                self.assertTrue(any("stockLinks(" in (JS / "ui" / x).read_text("utf-8") for x in f["files"]), f"{f['id']} 沒有用 stockNav.js 的按鈕")
                for page in self.map["stockPages"]:
                    if page != f["id"]:
                        self.assertEqual(dict(self.map["cells"][f["id"]]).get(page, {}).get("state"), "ok", f"{f['id']} 上有到 {page} 的按鈕，連動表也要寫")

    def test_only_one_place_builds_stock_buttons(self):
        for p in (JS / "ui").rglob("*.js"):
            for link in ("#/paper?code=", "#/paper/test?code="):
                self.assertNotIn(link, p.read_text("utf-8"), f"{p.name}：到其他頁的按鈕請用 stockNav.js，新功能才會一起出現")

    def test_nothing_private(self):
        text = (JS / "featureMap.js").read_text("utf-8")
        self.assertIsNone(re.search(r"[\w.]+@[\w.]+|https?://", text), "連動表是公開的檔案，不要放信箱或網址")


if __name__ == "__main__":
    unittest.main()
