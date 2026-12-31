"""新手導覽 (site/js/tour.js)：每一步指著的元件要在頁面的程式裡，說明要跟範例對得上。真的走一遍的是 tests/browser/tour.spec.mjs。"""
import re
import unittest
from pathlib import Path

from tests.test_workbench_js import WorkbenchJsTest as _Base

SITE = Path(__file__).resolve().parents[1] / "site"


class TourTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, "const T = await import(B + 'tour.js'), { parseRoute } = await import(B + 'route.js');" + body)

    def test_steps_point_at_real_things(self):
        out = self.run_js("out.steps = T.STEPS.map(s => ({ id: s.id, here: T.isHere(s, parseRoute(s.hash)), part: s.part, hooks: [...s.hook, s.press, s.done].filter(Boolean) })); out.parts = T.PARTS.map(p => p.id); out.first = T.PARTS.map(p => T.STEPS[T.firstOf(p.id)].part); out.next = T.NEXT.map(n => n[0]);")
        ui = "\n".join(p.read_text("utf-8") for p in (SITE / "js/ui").rglob("*.js"))
        for s in out["steps"]:
            self.assertTrue(s["here"], f"{s['id']}：hash 打開的不是它說的那一頁")
            self.assertIn(s["part"], out["parts"])
            for h in s["hooks"]:
                self.assertTrue(f'data-hook="{h}"' in ui or f"'{h}'" in ui, f"新手導覽的「{s['id']}」指著 data-hook=\"{h}\"，頁面上已經沒有了。改版時請一起改 site/js/tour.js")
        self.assertEqual(out["first"], out["parts"])
        self.assertEqual([p for i, p in enumerate(s["part"] for s in out["steps"]) if i == 0 or p != out["steps"][i - 1]["part"]], out["parts"], "同一段要連在一起")

    def test_example_words_are_explained(self):
        """選股那一步解釋的名詞，要是範例句子裡真的有的"""
        out = self.run_js("const s = T.STEPS.find(x => x.id === 'say'); out.text = s.text({}).join(''); out.words = s.list({}).map(x => x[0]);")
        for w in out["words"]:
            self.assertIn(w, out["text"])

    def test_never_recommends(self):
        out = self.run_js("out.all = T.STEPS.map(s => [s.title, ...s.text({ name: '甲', strategy: '乙' }), s.small?.({ name: '甲' }) || ''].join('')).join('')")
        self.assertIsNone(re.search(r"(?<!不是)推薦|會賺錢|值得買|建議買", out["all"]))
        self.assertGreaterEqual(out["all"].count("不是推薦"), 2)

    def test_candle(self):
        out = self.run_js("""
        const c = b => T.candle({ name: 'N', bars: [['2026-01-01', 1, 1, 1, 1], b] });
        out.up = c(['2026-01-02', 10, 20, 0.5, 15]); out.down = c(['2026-01-02', 15, 20, 10, 10]); out.flat = c(['2026-01-02', 5, 5, 5, 5]);
        out.none = [T.candle(null), T.candle({ bars: [] }), c(['2026-01-02', null, 1, 1, 1])];""")
        self.assertTrue(out["up"]["up"])
        self.assertAlmostEqual(out["up"]["to"], 14.5 / 19.5)
        self.assertEqual([out["down"][k] for k in ("up", "from", "to")], [False, 0, 0.5])
        self.assertEqual([out["flat"][k] for k in ("up", "from", "to")], [True, 0.5, 0.5])
        self.assertEqual(out["none"], [None, None, None])

    def test_asks_once(self):
        out = self.run_js("""
        const box = new Map(); globalThis.localStorage = new Proxy({ getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: k => box.delete(k) }, { ownKeys: () => [...box.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
        out.fresh = T.invite();
        T.remember('going', 'read'); out.going = T.invite();
        T.remember('going', '以前有、現在沒有的步驟'); out.gone = T.invite();
        T.remember('skipped'); out.skipped = T.invite(); T.remember('done'); out.done = T.invite();
        box.clear(); box.set('tw-stock-radar.last-symbol', '2330'); out.looked = T.invite();
        box.set('tw-stock-radar.doc.holdings/main', '{}'); out.user = T.invite(); box.delete('tw-stock-radar.doc.holdings/main'); out.still = T.invite();
        box.set('tw-stock-radar.tour', '壞掉'); out.broken = T.invite(); out.member = T.invite(true); out.later = T.invite();""")
        self.assertEqual(out["fresh"], {"at": 0, "again": False})
        self.assertEqual(out["going"], {"at": 4, "again": True})
        self.assertEqual(out["gone"], {"at": 0, "again": True})
        self.assertEqual([out["skipped"], out["done"], out["user"], out["still"]], [None] * 4)
        self.assertEqual([out["member"], out["later"]], [None, None])
        self.assertEqual([out["looked"], out["broken"]], [{"at": 0, "again": False}] * 2)


if __name__ == "__main__":
    unittest.main()
