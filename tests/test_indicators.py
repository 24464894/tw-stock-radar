import unittest

from fetcher import indicators as ind


class IndicatorTests(unittest.TestCase):
    def test_sma(self):
        self.assertEqual(ind.sma([1, 2, 3, 4, 5], 3), [None, None, 2.0, 3.0, 4.0])

    def test_ema_seed_and_step(self):
        out = ind.ema([10, 20], 3)  # alpha = 0.5
        self.assertEqual(out, [10, 15])

    def test_kd_flat_market_stays_50(self):
        k, d = ind.kd([10] * 12, [10] * 12, [10] * 12)
        self.assertIsNone(k[7])
        self.assertAlmostEqual(k[-1], 50)
        self.assertAlmostEqual(d[-1], 50)

    def test_kd_rising_goes_high(self):
        closes = list(range(1, 31))
        k, d = ind.kd(closes, closes, closes)
        self.assertGreater(k[-1], 95)
        self.assertGreater(k[-1], d[-1])

    def test_rsi_all_up_is_100_all_down_is_0(self):
        self.assertEqual(ind.rsi(list(range(20)), 14)[-1], 100.0)
        self.assertAlmostEqual(ind.rsi(list(range(20, 0, -1)), 14)[-1], 0.0)

    def test_rsi_known_value(self):
        # 交替漲跌：漲 2、跌 1 → 平均漲 1、平均跌 0.5 附近 → RSI 約 66.7
        closes = [100]
        for i in range(40):
            closes.append(closes[-1] + (2 if i % 2 == 0 else -1))
        self.assertAlmostEqual(ind.rsi(closes, 14)[-1], 66.67, delta=1.5)

    def test_macd_constant_is_zero(self):
        dif, dea, hist = ind.macd([50.0] * 40)
        self.assertEqual((dif[-1], dea[-1], hist[-1]), (0, 0, 0))

    def test_cross(self):
        self.assertTrue(ind.crossed_up([1, 3], [2, 2]))
        self.assertFalse(ind.crossed_up([3, 4], [2, 2]))
        self.assertTrue(ind.crossed_down([3, 1], [2, 2]))
        self.assertFalse(ind.crossed_up([None, 3], [2, 2]))


if __name__ == "__main__":
    unittest.main()
