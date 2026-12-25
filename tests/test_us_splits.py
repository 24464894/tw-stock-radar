"""拆股：從公告文字找比例和日期，三樣都對得上才算。這裡用編出來的文字，不連 SEC。"""
import datetime as dt
import unittest

from fetcher.iex import splits as S

DAY = dt.date(2026, 12, 21)
BEFORE = dt.date(2026, 12, 18)


def check(text, seen, form="8-K", code="ABC"):
    got = S.confirm(S.around(text), code, form, [seen], BEFORE, DAY)
    return None if got is None else round(got, 6)


class SplitTest(unittest.TestCase):
    def test_ratio_date_and_jump_must_all_agree(self):
        good = "The Board approved a 1-for-10 reverse stock split of its common stock, effective December 21, 2026."
        self.assertEqual(check(good, 0.103), 0.1)
        self.assertIsNone(check(good, 0.7), "價格沒有跟著跳，不能算")
        self.assertIsNone(check(good.replace("21, 2026", "2, 2026"), 0.103), "日期不對，不能算")
        self.assertIsNone(check(good.replace("1-for-10", "one"), 0.103), "沒有比例，不能算")
        self.assertIsNone(check("Revenue rose tenfold on December 21, 2026.", 10), "沒提到拆股，不能算")
        self.assertEqual(check("a four-for-one split of common stock. trading on a split-adjusted basis on December 21, 2026", 3.9), 4)

    def test_fund_filing_that_names_many_funds(self):
        one = "Reverse stock split of the Alpha ETF (AAAA). Effective December 21, 2026, a reverse split: 1-for-30."
        self.assertEqual(check(one, 0.036, "497", "AAAA"), 0.033333)
        self.assertIsNone(check(one, 0.036, "497", "BBBB"), "沒寫到這檔，不能算")
        two = "AAAA reverse split 1-for-30. " + "Split-adjusted trading begins December 21, 2026. " + "x " * 300 + "BBBB reverse split 1-for-20. "
        self.assertEqual((check(two, 0.045, "497", "AAAA"), check(two, 0.045, "497", "BBBB")), (0.033333, 0.05))

    def test_a_big_fall_is_not_a_split(self):
        self.assertFalse(S.agrees(0.7, 0.5))
        self.assertFalse(S.agrees(1.35, 2))
        for f in (2, 3, 1.5, 10, 50, 0.5, 0.1, 0.02):
            self.assertTrue(S.agrees(f * 1.05, f), f)


if __name__ == "__main__":
    unittest.main()
