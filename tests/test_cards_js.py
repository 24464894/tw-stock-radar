"""影片小卡：圖是要公開的，所以每張的來源要寫齊，只能放台股官方資料，漲的和跌的要一起放。畫面在 tests/browser/cards.spec.mjs。"""
import io
import json
import unittest
import zipfile
from pathlib import Path

from fetcher import extras
from fetcher.sources import SOURCES
from tests.test_workbench_js import WorkbenchJsTest as _Base

ALL = SOURCES | extras.SOURCES
META = [{"key": k, "name": v["name"]} for k, v in ALL.items()]
SITE = Path(__file__).resolve().parents[1] / "site"
STOCK = {"code": "3014", "name": "聯陽", "m": "TWSE", "close": 148.5, "pct": 10.0, "value": 12.5}
FALL = {"code": "4147", "name": "中裕", "m": "TPEx", "close": 54.7, "pct": -9.88, "value": 4.8}
SECTOR = {"name": "通信網路業", "share": 11.8, "was": 7.3, "chg": 4.5, "rank": [1, 60], "avg": 1.5, "up": 52, "n": 91, "top": {"code": "6285", "name": "啟碁", "pct": 2.45}}
PAGE = {
    "date": "2026-12-30", "quiet": False, "missing": [],
    "market": {"n": 60, "up": 942, "down": 796, "flat": 198, "limit_up": 50, "limit_down": 3, "avg": 0.47, "value": 6343.4, "value20": 8855.7, "above20": 59.1, "hi": 52, "lo": 18,
               "rank": {"avg_up": [24, 60]}, "index": {"close": 39075.91, "chg": 301.47, "pct": 0.78, "tsmc": 277}},
    "sectors": {"in": [SECTOR], "out": [SECTOR | {"name": "塑膠工業", "chg": -0.8}]},
    "unusual": [STOCK | {"tags": [{"k": "max_up", "n": 60}]}, FALL | {"tags": [{"k": "volume", "x": 5}]}], "gainers": [STOCK], "losers": [FALL],
    "chips": {"rows": [], "margin": {"chg": 35721, "total": 7194389}},
    "ahead": {"until": "2027-01-06", "exdiv_n": 7, "agm_n": 1, "disposal_new": [], "disposal_end": [],
              "exdiv": [{"code": f"110{i}", "name": f"股{i}", "date": f"2027-01-0{4 + i // 3}", "type": "息" if i else "權", "cash": 2.0 if i else None, "close": 100.0} for i in range(6)],
              "agm": [{"code": "6214", "name": "精誠", "date": "2026-12-31", "type": "臨時會", "elect": True}]},
}
PICKS = [{"k": "value_low", "rank": [2, 60]}, {"k": "sector", "name": "通信網路業"}, {"k": "stock", "code": "3014"}]


class CardsJsTest(unittest.TestCase):
    maxDiff = None

    def cards(self, picks=PICKS, **change):
        page = PAGE | {"picks": picks} | change
        return _Base.run_js(self, f"const C = await import(B + 'cards.js'), S = await import(B + 'share.js'), p = {json.dumps(page)}, META = {json.dumps(META)};\n"
                                  "out.cards = C.cardsOf(p).map(c => ({ ...c, credit: S.credit(META, c.keys, '2026')[0] })); out.file = C.fileOf(p, out.cards[1], 1); out.zip = C.zipFile(p);")

    def test_one_day(self):
        out = self.cards()
        cards = {c["id"]: c for c in out["cards"]}
        self.assertEqual(list(cards), ["market", "pick1", "pick2", "pick3", "sectors", "movers", "dates"])
        self.assertEqual((out["file"], out["zip"]), ("2_重點1.png", "盤後小卡_2026-12-30.zip"))
        big, breadth, tiles = cards["market"]["blocks"]
        self.assertEqual((big["value"], big["sub"], breadth["up"], breadth["down"]), ("39,076", "+301 點", 942, 796))
        self.assertEqual([t["value"] for t in tiles["list"]], ["50 檔", "3 檔", "6,343 億", "+277 點"])
        self.assertIn("估算", cards["market"]["note"])
        self.assertEqual([b["value"] for b in cards["pick1"]["blocks"][0]["list"]], [6343.4, 8855.7])
        self.assertEqual(cards["pick3"]["blocks"][0], {"t": "line", "code": "3014", "sign": 10.0})
        # 漲的和跌的一起放，不能只有漲的
        self.assertEqual([[r["text"] for r in g["rows"]] for g in cards["movers"]["blocks"][0]["groups"]], [["+10.00%"], ["-9.88%"]])
        self.assertIn("不是推薦", cards["movers"]["note"])

    def test_sources_are_all_named_and_all_official(self):
        kinds = [{"k": "limit_up", "rank": [1, 60]}, {"k": "limit_down", "rank": [1, 60]}, {"k": "new_hi", "rank": [1, 60]}, {"k": "new_lo", "rank": [1, 60]}, {"k": "margin_up", "rank": [1, 60]}, {"k": "margin_down", "rank": [1, 60]},
                 {"k": "streak", "n": 5}, {"k": "streak_end", "n": -5}, {"k": "diverge"}, {"k": "value_high", "rank": [1, 60]}, {"k": "stock", "code": "4147"}]
        cards = {c["id"]: c for c in self.cards(PICKS + kinds)["cards"]}
        self.assertEqual(sorted({k for c in cards.values() for k in c["keys"]} - set(ALL)), [])
        self.assertTrue(all(c["keys"] and c["blocks"] for c in cards.values()))
        self.assertEqual(cards["market"]["keys"], ["index", "twse_quotes", "tpex_quotes", "profile_twse"])
        self.assertEqual(cards["pick3"]["keys"], ["twse_quotes"])
        self.assertEqual(cards["pick14"]["keys"], ["tpex_quotes"])                 # 上櫃的個股寫櫃買中心
        self.assertEqual(cards["pick8"]["keys"], ["twse_margin", "tpex_margin"])
        self.assertIn("［上市股票除權除息預告表", cards["dates"]["credit"])
        self.assertIn("股東常 (臨時) 會", cards["dates"]["credit"])

    def test_dates_keep_the_most_useful_in_order(self):
        rows = self.cards()["cards"][-1]["blocks"][0]["rows"]
        self.assertEqual(len(rows), 5)
        self.assertEqual([r["day"] for r in rows], sorted((r["day"] for r in rows), key=lambda d: (d[:2] != "12", d)))
        self.assertNotIn("股0", [r["name"] for r in rows])                          # 沒有金額的除權先讓位

    def test_days_with_less_data(self):
        market = {**PAGE["market"], "index": None}
        out = self.cards([PICKS[0]], market=market, ahead=None, gainers=[], losers=[], sectors={"in": [], "out": []})["cards"]
        self.assertEqual([c["id"] for c in out], ["market", "pick1"])
        self.assertEqual([b["t"] for b in out[0]["blocks"]], ["breadth", "tiles"])
        self.assertNotIn("index", out[0]["keys"])
        only_agm = PAGE["ahead"] | {"exdiv": [], "exdiv_n": 0}
        self.assertEqual(self.cards(ahead=only_agm)["cards"][-1]["keys"], ["agm_twse", "agm_tpex"])
        self.assertNotEqual(self.cards(ahead=only_agm | {"agm": [], "agm_n": 0})["cards"][-1]["id"], "dates")

    def test_line_never_shows_the_future(self):
        out = _Base.run_js(self, """const { closes } = await import(B + 'cards.js');
        const bars = Array.from({ length: 90 }, (_, i) => [new Date(Date.UTC(2026, 6, 1 + i)).toISOString().slice(0, 10), 1, 1, 1, i, 1]);
        const x = closes({ bars }, bars[79][0]); out.last = [x.values.length, x.values.at(-1), x.dates.at(-1) === bars[79][0]]; out.none = closes({ bars }, '2027-01-01'); out.short = closes({ bars }, bars[2][0]);""")
        self.assertEqual(out, {"last": [60, 79, True], "none": None, "short": None})

    def test_real_days(self):
        """網站上每一天都做得出來，沒有 undefined、NaN"""
        out = _Base.run_js(self, f"""const C = await import(B + 'cards.js'), fs = await import('node:fs'), dir = {json.dumps(str(SITE / 'data/recap'))};
        out.n = 0; out.bad = []; for (const f of fs.readdirSync(dir).filter(f => /^20/.test(f))) {{ const p = JSON.parse(fs.readFileSync(`${{dir}}/${{f}}`)), all = C.cardsOf(p); out.n++; if (all.length < 2 || /undefined|NaN|null,|"—"/.test(JSON.stringify(all))) out.bad.push(f); }}""")
        self.assertGreater(out["n"], 0)
        self.assertEqual(out["bad"], [])

    def test_zip_opens(self):
        out = _Base.run_js(self, """const { zip } = await import(B + 'zip.js'), t = new TextEncoder();
        out.b64 = Buffer.from(zip([{ name: '1_大盤.png', bytes: t.encode('一二三') }, { name: '2_a.png', bytes: new Uint8Array(70000).fill(7) }], '2026-12-30')).toString('base64');""")
        import base64
        z = zipfile.ZipFile(io.BytesIO(base64.b64decode(out["b64"])))
        self.assertIsNone(z.testzip())
        self.assertEqual(z.namelist(), ["1_大盤.png", "2_a.png"])
        self.assertEqual((z.read("1_大盤.png").decode(), len(z.read("2_a.png")), z.infolist()[0].date_time[:3]), ("一二三", 70000, (2026, 12, 30)))

    def test_company_logos_and_other_data_stay_out(self):
        text = (SITE / "js/cards.js").read_text("utf-8") + (SITE / "js/ui/cardsView.js").read_text("utf-8")
        self.assertNotRegex(text, r"logoUrl|logo\.js|img/logos|longHistory|finmindToken|us\.js")


if __name__ == "__main__":
    unittest.main()
