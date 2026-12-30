"""美股財報 (fetcher/iex/fin.py)：從 SEC 的申報整理成一季一列。第四季推算、換科目、會計年度不同都要對。"""
import contextlib
import datetime as dt
import io
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from fetcher.iex import build, fin
from tests.test_workbench_js import WorkbenchJsTest as _Base

FY = {"Revenues": {("2024-09-29", "2024-12-28"): 10, ("2024-12-29", "2025-03-29"): 11, ("2025-03-30", "2025-06-28"): 12, ("2024-09-29", "2025-09-27"): 50},
      "EarningsPerShareDiluted": {("2024-09-29", "2024-12-28"): 0.11, ("2024-12-29", "2025-03-29"): 0.12, ("2025-03-30", "2025-06-28"): 0.13, ("2024-09-29", "2025-09-27"): 0.5},
      "StockholdersEquity": {("", "2025-06-28"): 7}}


class FinTest(unittest.TestCase):
    def test_periods(self):
        self.assertEqual(fin.quarters(dt.date(2026, 12, 30), 3), ["CY2026Q4", "CY2026Q3", "CY2026Q2"])
        self.assertEqual(fin.quarters(dt.date(2027, 1, 2), 2), ["CY2027Q1", "CY2026Q4"])

    def test_fourth_quarter_is_the_year_minus_three(self):
        t = fin.tidy(FY)
        self.assertEqual(t["q"][-1], ["2025-09-27", 17, None, None, None, 0.14, None, 1])
        self.assertEqual(t["q"][-2], ["2025-06-28", 12, None, None, None, 0.13, 7])
        self.assertEqual(t["y"], [["2025-09-27", 50, None, None, None, 0.5, None]])

    def test_no_guess_when_a_quarter_is_missing(self):
        facts = {"Revenues": {k: v for k, v in FY["Revenues"].items() if k[1] != "2025-03-29"}}
        self.assertEqual([r[0] for r in fin.tidy(facts)["q"]], ["2024-12-28", "2025-06-28"])

    def test_one_tag_for_the_whole_recent_series(self):
        """今年用新科目、只剩一期舊科目時，不能兩種混著比；更早的才用舊的補"""
        q = [("2023-01-01", "2023-03-31"), ("2025-01-01", "2025-03-31"), ("2025-04-01", "2025-06-30"), ("2025-07-01", "2025-09-30")]
        facts = {"Revenues": {q[0]: 5, q[1]: 6}, "RevenueFromContractWithCustomerExcludingAssessedTax": {q[1]: 60, q[2]: 61, q[3]: 62}}
        self.assertEqual([r[1] for r in fin.tidy(facts)["q"]], [5, 60, 61, 62])
        both = {"Revenues": dict.fromkeys(q[1:], 100), "RevenueFromContractWithCustomerExcludingAssessedTax": dict.fromkeys(q[1:], 60)}
        self.assertEqual([r[1] for r in fin.tidy(both)["q"]], [100, 100, 100])                 # 一樣多就用總營收

    def test_whole_run(self):
        """假的 SEC：抓一次存檔，還沒到一個星期不再抓；抓到一半失敗或家數太少就留著舊的"""
        class Fake:
            count = 0

            def cik(self, code):
                return {"AAA": 1, "BBB": 1, "OLD": 2, "ETF": 9}.get(code)

            def get(self, url):
                Fake.count += 1
                *_, tag, unit, period = url[:-5].split("/")
                if tag not in FY or unit != ("USD-per-shares" if tag.startswith("Earnings") else "USD"):
                    raise urllib.error.HTTPError(url, 404, "x", {}, None)
                rows = [{"cik": 1, "start": s, "end": e, "val": v} for (s, e), v in FY[tag].items() if bool(s) != period.endswith("I")]
                return json.dumps({"data": [*rows, {"cik": 2, "start": "2020-01-01", "end": "2020-03-31", "val": 1}, {"cik": 77, "start": "2025-01-01", "end": "2025-03-31", "val": 1}]}).encode()

        class Day(dt.date):
            @classmethod
            def today(cls):
                return cls(2025, 12, 30)
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "fin.json"
            patch = lambda **k: mock.patch.multiple(fin, FILE=file, Sec=Fake, latest=lambda n: [0], read=lambda p: [{"code": c} for c in ("AAA", "BBB", "OLD", "ETF", "NOPE")], **k)
            quiet = contextlib.redirect_stdout(io.StringIO())
            with patch(), mock.patch.object(fin.dt, "date", Day), quiet, mock.patch.object(fin.load, "__defaults__", (file,)):
                fin.main([])
                doc = json.loads(file.read_text())
                self.assertEqual((doc["codes"], list(doc["firms"])), ({"AAA": 1, "BBB": 1}, ["1"]))      # 五年沒申報的不留
                n = Fake.count
                fin.main([])
                self.assertEqual(Fake.count, n)
                before = file.read_text()
                with mock.patch.object(fin, "BUDGET", -1), self.assertRaises(SystemExit):
                    fin.main(["--all"])
                with mock.patch.object(fin, "tidy", return_value=None), self.assertRaises(SystemExit):
                    fin.main(["--all"])
                self.assertEqual(file.read_text(), before)
        index = {"stocks": [{"code": "AAA"}, {"code": "BBB"}], "splits": [["AAA", "2025-10-01", 2], ["BBB", "2020-01-01", 2]]}
        out = build.reports(doc, index)
        self.assertEqual([(k, v.get("many"), v.get("split")) for k, v in out.items()], [("AAA", True, True), ("BBB", True, None)])
        self.assertEqual(build.reports(doc, {"stocks": [], "splits": []}), {})


class FundUsJsTest(unittest.TestCase):
    def test_numbers(self):
        out = _Base.run_js(self, """
        const F = await import(B + 'fundUs.js');
        const q = [['2024-10-27', 100, 70, 50, 40, 1, 200], ['2025-01-26', 110, 77, 55, 44, 1.1, 210, 1], ['2025-04-27', 120, null, 60, 48, 1.2, 220], ['2025-07-27', 130, 91, 65, 52, 1.3, 230], ['2025-10-26', 150, 105, 75, 60, 1.5, 240]];
        const doc = { cik: 1045810, q, y: [] };
        out.rows = F.table(doc, 'q', 2); out.all = F.table(doc, 'q', 9).length; out.none = F.table(doc, 'y', 5);
        const t = x => { const r = F.trailing({ ...doc, ...x }, 102); return [r.rev, r.net, r.eps, r.pe, r.why, r.roe]; };
        out.t = t({}); out.loss = t({ q: q.map(r => r.map((v, i) => (i === 5 ? -1 : v))) }).slice(2, 5); out.many = t({ many: true })[3]; out.split = t({ split: true })[4];
        out.gap = t({ q: [q[0], q[1], q[2], q[4]].map((r, i) => (i ? r : ['2024-07-28', ...r.slice(1)])) }).slice(0, 5); out.nq = t({ q: q.slice(0, 3) })[4]; out.url = F.filings(doc);""")
        last = out["rows"][-1]
        self.assertAlmostEqual(last["yoy"], 50)                                               # 2024-10-27 → 2025-10-26，差 364 天也算一年前
        self.assertEqual((last["gm"], last["nm"], out["rows"][0]["yoy"], out["all"], out["none"]), (70, 40, None, 5, []))
        self.assertEqual(out["t"][:2] + out["t"][4:5], [510, 204, None])
        self.assertAlmostEqual(out["t"][2], 5.1); self.assertAlmostEqual(out["t"][3], 20); self.assertAlmostEqual(out["t"][5], 85)
        self.assertEqual((out["loss"][0], out["loss"][1:], out["many"], out["split"]), (-4, [None, "loss"], None, "split"))
        self.assertEqual((out["gap"], out["nq"]), ([None, None, None, None, "short"], "short"))   # 中間少一季就不算
        self.assertIn("CIK=0001045810", out["url"])


if __name__ == "__main__":
    unittest.main()
