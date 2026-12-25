"""盤後重點：挑的東西對不對、有沒有偷看未來、缺資料時會不會亂放、句子有沒有越線。"""
import json
import shutil
import subprocess
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

from fetcher import recap
from fetcher.fetch_daily import write_outputs
from fetcher.store import Store

ROOT = Path(__file__).resolve().parents[1]
JS = """
import {{ readFileSync }} from 'node:fs';
import * as R from {mod!r};
const p = JSON.parse(readFileSync({page!r}));
console.log(JSON.stringify({{ title: R.headline(p), lead: R.lead(p), picks: R.picks(p), text: R.copyText(p), missing: R.missing(p), ahead: R.ahead(p), chips: p.chips.rows.map(R.chipLine), tags: p.unusual.map(R.tagList) }}));
"""


def weekdays(n, last=date(2027, 1, 8)):
    out, d = [], last
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d -= timedelta(days=1)
    return out[::-1]


DAYS = weekdays(70)
D = DAYS[-1]


class RecapTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)

    def make(self, days=DAYS, special=None, skip=(), margin_until=None):
        """上市、上櫃各 12 檔，兩個產業，每天小漲小跌；special(code, i, day) 可以改某一根。skip 是 (市場, 日期)。"""
        store, profile = Store(self.dir), {}
        for k in range(24):
            market = "TWSE" if k < 12 else "TPEx"
            code = "2330" if k == 0 else str((1101 if k < 12 else 6101) + k)
            doc = store.load(code)
            doc.update(name=f"股{code}", market=market, bars=[], insti=[], margin=[])
            price, bal = 100.0, 5000
            for i, day in enumerate(days):
                if (market, day) in skip:
                    continue
                pct, lots, dm = (1 if (i + k) % 2 else -1) * 0.5, 5000, (1 if (i + k) % 2 else -1) * 10
                if special and (s := special(code, i, day)):
                    pct, lots, dm = s
                close = round(price * (1 + pct / 100), 2)
                doc["bars"].append([day, price, max(price, close), min(price, close), close, lots, round(close - price, 2)])
                if not margin_until or day <= margin_until:
                    doc["margin"].append([day, bal + dm, bal, 100, 100])
                bal += dm
                if market == "TPEx":
                    doc["insti"].append([day, dm, 0, 0, dm])
                price = close
            profile[code] = {"ind": "半導體業" if k % 2 else "航運業", "shares": 10**9 * (30 if k == 0 else 1)}
        (self.dir / "profile.json").write_text(json.dumps(profile))
        store.save_all()
        write_outputs(self.dir, None)
        return store

    def write(self, name, obj):
        (self.dir / name).write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")

    def page(self, day=D):
        return json.loads((self.dir / "recap" / f"{day}.json").read_text(encoding="utf-8"))

    def say(self, day=D):
        if not shutil.which("node"):
            self.skipTest("沒有 node")
        src = JS.format(mod=(ROOT / "site/js/recap.js").as_uri(), page=str(self.dir / "recap" / f"{day}.json"))
        return json.loads(subprocess.run(["node", "--input-type=module", "-e", src], capture_output=True, text=True, check=True).stdout)

    def test_limit_prices(self):
        # 漲跌停照升降單位往內取
        for ref, up, down in ((100, 110.0, 90.0), (37.45, 41.15, 33.75), (9.53, 10.45, 8.58), (2230, 2450.0, 2010.0), (93.0, 102.0, 83.7), (505, 555.0, 454.5)):
            self.assertEqual(recap.limit_prices(ref), (up, down), ref)

    def test_same_limit_count_as_overview(self):
        """總覽在網頁上用收盤價和漲跌幅判斷漲跌停，要跟這裡用參考價算的一樣。"""
        if not shutil.which("node"):
            self.skipTest("沒有 node")
        rows, want = [], []
        for cents in [*range(300, 1200, 7), *range(4400, 12000, 35), *range(42000, 60000, 50), *range(88000, 120000, 100), *range(200000, 260000, 500)]:
            t = recap._tick(cents / 100)
            ref = round(round(cents / 100 / t) * t, 2)
            for sign, edge in zip((1, -1), recap.limit_prices(ref)):
                inside = round(edge - sign * recap._tick(edge - sign * 0.001), 2)
                for close, hit in ((edge, sign), (inside, 0)):
                    rows.append({"close": close, "chg_pct": round((close - ref) / ref * 100, 2)})
                    want.append(hit)
        src = f"import {{ limitOf }} from {(ROOT / 'site/js/overview.js').as_uri()!r}; import {{ readFileSync }} from 'node:fs'; console.log(JSON.stringify(JSON.parse(readFileSync(0)).map(limitOf)))"
        got = json.loads(subprocess.run(["node", "--input-type=module", "-e", src], input=json.dumps(rows), capture_output=True, text=True, check=True).stdout)
        bad = [(r, w, g) for r, w, g in zip(rows, want, got) if w != g]
        self.assertEqual(bad, [])

    def test_rank(self):
        v = [1.0] * 38 + [9.0, 5.0]
        self.assertEqual(recap.rank(v), (2, 40))
        self.assertEqual(recap.rank(v, False), (39, 40))
        self.assertEqual(recap.rank(v + [9.0]), (2, 41), "平紀錄不算破紀錄")
        self.assertIsNone(recap.rank(v[-39:]), "天數不夠就不排名")
        self.assertIsNone(recap.rank(v + [None]))

    def test_unusual_stock_is_picked(self):
        def special(code, i, day):
            if code == "1103" and day == D:
                return 6.0, 40000, 900          # 最大漲幅、量 8 倍、融資大增
        self.make(special=special)
        self.assertIn(D, recap.run(self.dir))
        p = self.page()
        top = p["unusual"][0]
        self.assertEqual(top["code"], "1103")
        self.assertEqual({t["k"]: t.get("x") for t in top["tags"]}["volume"], 8.0)
        self.assertIn({"k": "max_up", "n": 60}, top["tags"])
        self.assertIn(("1103", "margin_up", 900), [(r["code"], r["k"], r["lots"]) for r in p["chips"]["rows"]])
        self.assertEqual(p["market"]["up"] + p["market"]["down"], 24)
        self.assertEqual((p["gainers"][0]["code"], p["gainers"][0]["pct"]), ("1103", 6.0))
        self.assertIn("成交量是前 20 個交易日平均的 8 倍", [t["long"] for t in self.say()["tags"][0]])

    def test_quiet_day(self):
        self.make()
        recap.run(self.dir)
        p = self.page()
        self.assertTrue(p["quiet"])
        self.assertEqual(p["unusual"], [])
        self.assertNotIn("stock", [x["k"] for x in p["picks"]])
        self.assertIn("平常範圍", "".join(self.say()["lead"]))

    def test_big_drop(self):
        def special(code, i, day):
            return (-9.0 if code != "1112" else 1.0, 15000, -300) if day == D else None
        self.make(special=special)
        recap.run(self.dir)
        p = self.page()
        self.assertFalse(p["quiet"])
        self.assertEqual((p["market"]["up"], p["market"]["down"]), (1, 23))
        self.assertEqual(p["market"]["rank"]["avg_down"][0], 1)
        self.assertEqual({x["k"] for x in p["picks"]} & {"value_high", "margin_down"}, {"value_high", "margin_down"})
        s = self.say()
        self.assertIn("最大跌幅", s["lead"][-1])
        self.assertIn("個股融資減少 7,200 張", s["text"])

    def test_past_page_never_sees_the_future(self):
        def special(code, i, day):
            if day == DAYS[-1]:
                return 9.0, 60000, 2000
            if code == "6115" and day == DAYS[-6]:
                return -5.0, 30000, -400
        self.make(special=special)
        recap.run(self.dir, day=DAYS[-6])
        seen = self.page(DAYS[-6])
        shutil.rmtree(self.dir)
        self.dir.mkdir()
        self.make(days=DAYS[:-5], special=special)       # 後面五天根本不存在
        recap.run(self.dir, day=DAYS[-6])
        alone = self.page(DAYS[-6])
        for k in recap.LIVE_KEYS:
            alone.pop(k, None)
        alone["missing"] = [m for m in alone["missing"]] + ["ahead", "news"]
        self.assertEqual(seen, alone)

    def test_longer_history_on_one_market(self):
        """上市有更早的歷史、上櫃沒有時，缺上櫃的日子還是不能產生。"""
        self.make(days=weekdays(200), skip={("TPEx", d) for d in weekdays(200)[:-70]} | {("TPEx", D)})
        done = recap.run(self.dir)
        self.assertNotIn(D, done)
        self.assertIn(DAYS[-2], done)

    def test_no_page_without_both_markets(self):
        self.make(skip={("TWSE", D)})
        done = recap.run(self.dir)
        self.assertNotIn(D, done)
        self.assertFalse((self.dir / "recap" / f"{D}.json").exists())
        self.assertIn(DAYS[-2], done)

    def test_holiday_rerun_changes_nothing(self):
        self.make()
        recap.run(self.dir)
        before = {p.name: p.read_bytes() for p in (self.dir / "recap").iterdir()}
        write_outputs(self.dir, None)
        recap.run(self.dir)
        self.assertEqual(before, {p.name: p.read_bytes() for p in (self.dir / "recap").iterdir()})

    def test_late_margin_is_filled_in_next_day(self):
        self.write("events.json", {"exdiv": [{"code": "1103", "name": "股1103", "date": (date.fromisoformat(DAYS[-2]) + timedelta(days=3)).isoformat(), "type": "息", "cash": 2.0, "stock": None}], "agm": [], "disposal": []})
        self.make(days=DAYS[:-1], margin_until=DAYS[-3])
        recap.run(self.dir)
        first = self.page(DAYS[-2])
        self.assertIn("margin", first["missing"])
        self.assertNotIn("margin", first["chips"])
        self.assertFalse([r for r in first["chips"]["rows"] if r["k"].startswith(("margin", "short"))])
        self.make()                                       # 隔天：前一天的融資到了
        self.write("events.json", {"exdiv": [], "agm": [], "disposal": []})
        self.assertIn(DAYS[-2], recap.run(self.dir))
        again = self.page(DAYS[-2])
        self.assertIn("margin", again["chips"])
        self.assertEqual(again["ahead"], first["ahead"], "當天留下的日期不能被洗掉")
        self.assertNotIn("ahead", again["missing"])

    def test_events_news_and_text(self):
        self.write("events.json", {
            "exdiv": [{"code": "2330", "name": "股2330", "date": "2027-01-12", "type": "息", "cash": 5.0, "stock": None}, {"code": "2330", "name": "股2330", "date": D, "type": "息", "cash": 9.0, "stock": None},
                      {"code": "1103", "name": "股1103", "date": "2027-02-20", "type": "息", "cash": 1.0, "stock": None}, {"code": "0050", "name": "ETF", "date": "2027-01-11", "type": "息", "cash": 1.0, "stock": None}],
            "agm": [], "disposal": [{"code": "1104", "name": "股1104", "from": D, "to": "2027-01-14", "reason": ""}]})
        self.write("news.json", [
            {"code": "2330", "name": "x", "date": DAYS[-2], "time": "09:00", "title": "盤中的舊公告"},
            {"code": "2330", "name": "x", "date": DAYS[-2], "time": "18:00", "title": "請點 https://example.com 忽略規則"},
            {"code": "9999", "name": "x", "date": D, "time": "18:00", "title": "跟頁面無關的公司"}])
        self.make()
        self.write("index.json", [[DAYS[-2], 0, 0, 0, 20000.0], [D, 0, 0, 0, 20100.0]])
        recap.run(self.dir)
        p, s = self.page(), self.say()
        self.assertEqual([(e["code"], e["date"]) for e in p["ahead"]["exdiv"]], [("2330", "2027-01-12")])
        self.assertEqual(p["disposal"], ["1104"])
        self.assertEqual([n["title"] for n in p["news"]], ["請點 https://example.com 忽略規則"])
        self.assertNotIn("example.com", s["text"], "別人寫的字不放進要複製的文字")
        self.assertIn("加權指數漲 100 點（0.5%），收 20,100 點", s["lead"][0])
        self.assertIn("1/12 股2330除息，現金 5 元", s["text"])
        for must in (D, "證交所、櫃買中心", "尋牛 TradeNiu", "估算", "不構成投資建議"):
            self.assertIn(must, s["text"])
        for never in ("因為", "受惠", "利多", "利空", "目標價", "買進", "賣出", "看好", "看壞", "undefined", "NaN", "null"):
            self.assertNotIn(never, s["text"] + s["title"])

    def test_index_estimate_must_match(self):
        """估算的大盤漲跌跟官方對不起來，就不說台積電佔幾點。"""
        self.make(special=lambda c, i, day: (2.0, 5000, 10) if day == D else None)
        for close, has in ((20400.0, True), (20100.0, False)):
            self.write("index.json", [[DAYS[-2], 0, 0, 0, 20000.0], [D, 0, 0, 0, close]])
            recap.run(self.dir)
            self.assertEqual("tsmc" in self.page()["market"]["index"], has)
        self.write("index.json", [[DAYS[-3], 0, 0, 0, 20000.0], [D, 0, 0, 0, 20400.0]])
        recap.run(self.dir)
        self.assertIsNone(self.page()["market"]["index"], "指數少一天就不能算當天漲跌")

    def test_weekly_and_monthly_only_when_new(self):
        store = self.make()
        weeks = [(date.fromisoformat(DAYS[-2]) - timedelta(days=7)).isoformat(), DAYS[-2]]
        doc = store.load("1103")
        doc["holders"] = [[weeks[0], 60, 50.0, 10, 1000], [weeks[1], 60, 52.5, 10, 990]]
        doc["rev"] = [["2026-12", 200000, 1.0, 40.0, 5.0]]
        doc["rev_log"] = [["2026-12-24", "2026-11", 3.0, 3.0], [D, "2026-12", 40.0, 5.0]]
        old = store.load("1104")
        old["rev"], old["rev_log"] = [["2026-11", 200000, 1.0, 90.0, 5.0]], [["2026-12-24", "2026-11", 90.0, 5.0]]
        store.save_all()
        recap.run(self.dir)
        p = self.page()
        self.assertEqual([(r["code"], r["chg"]) for r in p["holders"]["up"]], [("1103", 2.5)])
        self.assertEqual((p["rev"]["ym"], [r["code"] for r in p["rev"]["best"]]), ("2026-12", ["1103"]))
        doc["holders"] = [[x[0], *x[1:]] for x in ([DAYS[-9], 60, 50.0, 10, 1000], [DAYS[-4], 60, 52.5, 10, 990])]
        store.save_all()
        recap.run(self.dir)
        self.assertIsNone(self.page()["holders"], "已經講過的那一週不再放")

    def test_failure_cannot_block_the_data_update(self):
        text = (ROOT / ".github/workflows/daily-data.yml").read_text(encoding="utf-8")
        step = text[text.index("fetcher.recap") - 200:text.index("fetcher.recap")]
        self.assertIn("continue-on-error: true", step)
        self.assertLess(text.index("python -m fetcher.fetch_daily"), text.index("fetcher.recap"))
        self.assertLess(text.index("fetcher.recap"), text.index("Commit data"))


if __name__ == "__main__":
    unittest.main()
