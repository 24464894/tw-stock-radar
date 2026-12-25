"""美股頁：從 us-data/ 做網站檔案、網頁的計算。"""
import tempfile
import unittest
from pathlib import Path

from fetcher.iex import build, collect
from tests.test_workbench_js import WorkbenchJsTest as _Base


def save(store, day, stocks, bars=()):
    data = (collect.pack("code,open,high,low,close,volume,amount,trades", [f"{c},{p},{p},{p},{p},100,{a},3" for c, p, a in stocks]),
            collect.pack("code,slot,open,high,low,close,volume", bars))
    for path, d in zip(collect.paths(day, store), data):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(d)


class BuildTest(unittest.TestCase):
    def test_site_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Path(tmp)
            save(store, "20261221", [("AAPL", 340, 9e6)])                                  # 只要最近兩天，這天不收
            save(store, "20261222", [("AAPL", 341, 9e6), ("GLTR", 200, 9e6), ("THIN", 1.5, 100)])
            save(store, "20261223", [("AAPL", 342.5, 9e6), ("GLTR", 20, 9e6), ("THIN", 1.5, 100), ("NEW", 5, 9e6)], ["AAPL,0,342,343,341,342.5,70", "GLTR,0,20,20,20,20,9"])
            daily, m30 = build.build(build.latest(2, store), {"AAPL": "蘋果"})
        self.assertEqual(daily["days"], ["2026-12-22", "2026-12-23"])
        # THIN 成交太少、GLTR 一天變十分之一（疑似拆股）、NEW 不是每天都有
        self.assertEqual(daily["stocks"], [{"code": "AAPL", "name": "蘋果", "amt": 9000000, "bars": [[341, 341, 341, 341, 100], [342.5, 342.5, 342.5, 342.5, 100]]}])
        self.assertEqual(m30, {"days": daily["days"], "stocks": {"AAPL": [[1, 0, 342, 343, 341, 342.5, 70]]}})


class UsJsTest(unittest.TestCase):
    def test_rows_filter_and_bars(self):
        out = _Base.run_js(self, """
        const U = await import(B + 'us.js');
        const doc = { days: ['2026-12-21', '2026-12-22', '2026-12-23'], stocks: [
          { code: 'AAPL', name: '蘋果', amt: 5e6, bars: [[1, 1, 1, 100, 9], [1, 1, 1, 200, 9], [1, 3, 1, 210, 9]] },
          { code: 'A', name: '', amt: 1e6, bars: [[1, 1, 1, 10, 9], [1, 1, 1, 10, 9], [1, 1, 1, 9, 9]] },
          { code: 'NEW', name: '', amt: 9e6, bars: [[1, 1, 1, 50, 9]] }] };
        const r = U.rows(doc), codes = (f, s) => U.pick(r, f, s).map(x => x.code);
        out.first = [Math.round(r[0].chg * 1e6) / 1e6, r[0].diff, Math.round(r[0].total * 1e6) / 1e6, r[2].chg];
        out.sorts = [codes({}, 'up'), codes({}, 'down'), codes({}, 'amt')];
        out.filters = [codes({ chg: '0' }, 'up'), codes({ price: '20' }, 'up'), codes({ amt: '2' }, 'amt'), codes({ q: 'a' }, 'up'), codes({ q: '蘋' }, 'up'), codes({ q: 'zz' }, 'up')];
        out.day = U.dayBars(doc, 'A').at(-1);
        out.half = U.halfHours({ days: doc.days, stocks: { A: [[0, 0, 1, 2, 1, 2, 5], [2, 12, 2, 2, 2, 2, 6]] } }, 'A');
        out.yahoo = ['NVDA', 'BRK.B', 'JPM-D', 'SKYD+'].map(U.yahoo);
        out.none = [U.halfHours({ days: [], stocks: {} }, 'X'), U.dayBars(doc, 'X')];""")
        self.assertEqual(out["first"], [5, 10, 110, None])
        self.assertEqual(out["sorts"], [["AAPL", "A", "NEW"], ["A", "AAPL", "NEW"], ["NEW", "AAPL", "A"]])
        self.assertEqual(out["filters"], [["AAPL"], ["AAPL", "NEW"], ["NEW", "AAPL"], ["A", "AAPL"], ["AAPL"], []])
        self.assertEqual(out["day"], ["2026-12-23", 1, 1, 1, 9, 9])
        self.assertEqual(out["half"], [["2026-12-21 09:30", 1, 2, 1, 2, 5], ["2026-12-23 15:30", 2, 2, 2, 2, 6]])
        self.assertEqual(out["yahoo"], [f"https://finance.yahoo.com/quote/{c}/" for c in ("NVDA", "BRK-B", "JPM-PD")] + [None])
        self.assertEqual(out["none"], [[], []])


if __name__ == "__main__":
    unittest.main()
