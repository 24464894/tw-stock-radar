"""每天的漲跌 (fetcher/moves.py)：除權息跟參考價比、對不起來的不猜、沒成交是 0、整個市場缺資料是 null。"""
import unittest

from fetcher.moves import build, moves


def bar(day, close, *chg):
    return [day, close, close, close, close, 1, *chg]


class MovesTest(unittest.TestCase):
    def test_dividend_day_uses_the_reference_price(self):
        bars = [bar("2026-12-01", 100, 0), bar("2026-12-02", 98, None), bar("2026-12-03", 99, 1)]
        self.assertAlmostEqual(moves(bars, [["2026-12-02", 100, 96, "息"]], "2026-11-16")["2026-12-02"], 98 / 96 - 1)
        self.assertIsNone(moves(bars, [], "2026-11-16")["2026-12-02"])                                  # 查不到參考價，不猜
        self.assertIsNone(moves(bars, [["2026-12-02", 120, 96, "息"]], "2026-11-16")["2026-12-02"])      # 跟前一天收盤對不上
        self.assertAlmostEqual(moves(bars, [], None)["2026-12-03"], 99 / 98 - 1)

    def test_days_without_an_official_change(self):
        out = moves([bar("2026-08-03", 100), bar("2026-08-04", 105), bar("2026-08-05", 50)], [], None)
        self.assertAlmostEqual(out["2026-08-04"], 0.05)
        self.assertIsNone(out["2026-08-05"])                                                           # 一天不會腰斬，是減資或分割
        thin = [bar("2026-12-01", 100, 0), bar("2026-12-04", 103, None)]                                # 冷門股隔兩天才成交
        self.assertAlmostEqual(moves(thin, [], "2026-11-16")["2026-12-04"], 0.03)
        self.assertIsNone(moves(thin, [], None)["2026-12-04"])

    def test_build(self):
        d = [f"2026-12-0{i}" for i in range(1, 5)]
        doc = lambda code, market, bars: {"code": code, "market": market, "bars": bars}  # noqa: E731
        out = build([doc("A", "TWSE", [bar(d[0], 100, 0), bar(d[1], 110, 10), bar(d[2], 110, 0), bar(d[3], 99, -11)]),
                     doc("B", "TWSE", [bar(d[1], 50, 0), bar(d[3], 51, 1)]),
                     doc("C", "TPEx", [bar(d[0], 10, 0), bar(d[1], 11, 1), bar(d[3], 11, 0)]), doc("D", "TWSE", [bar(d[0], 10, 0)])], {})
        self.assertEqual(out["dates"], d)
        self.assertEqual(out["stocks"]["A"], [1, [1000, 0, -1000]])
        self.assertEqual(out["stocks"]["B"], [2, [0, 200]])                 # 那天沒成交是 0
        self.assertEqual(out["stocks"]["C"], [1, [1000, None, None]])       # 整個上櫃那天都沒有資料
        self.assertNotIn("D", out["stocks"])                                # 只有一天，沒有漲跌


if __name__ == "__main__":
    unittest.main()
