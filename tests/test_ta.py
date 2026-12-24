"""進階指標：Python 與 JavaScript 一致，並用手算得出來的小例子檢查公式。"""

import json
import random
import shutil
import subprocess
import unittest
from pathlib import Path

from fetcher import ta

ROOT = Path(__file__).resolve().parent.parent
JS = (ROOT / "site/js/ta.js").as_uri()


def node(body):
    res = subprocess.run(["node", "--input-type=module", "-e", f"import * as T from '{JS}';\n{body}"], capture_output=True, text=True)
    if res.returncode:
        raise AssertionError(res.stderr)
    return json.loads(res.stdout)


def series(n=150, seed=3):
    rng = random.Random(seed)
    o, h, lo, c, v = [], [], [], [], []
    p = 50.0
    for _ in range(n):
        a = p * (1 + rng.gauss(0, 0.01))
        z = a * (1 + rng.gauss(0, 0.02))
        o.append(round(a, 2)), c.append(round(z, 2))
        h.append(round(max(a, z) * (1 + abs(rng.gauss(0, 0.007))) + 0.01, 2))
        lo.append(round(min(a, z) * (1 - abs(rng.gauss(0, 0.007))) - 0.01, 2))
        v.append(rng.randint(1, 9999))
        p = z
    return o, h, lo, c, v


class TaTest(unittest.TestCase):
    def test_hand_computed(self):
        up, mid, low = ta.boll([1, 2, 3, 4], 4, 2)
        self.assertAlmostEqual(mid[-1], 2.5)
        self.assertAlmostEqual(up[-1] - mid[-1], 2 * 1.25**0.5)
        self.assertEqual(ta.williams([3, 4, 5], [1, 2, 3], [2, 3, 4], 3), [None, None, -25.0])
        self.assertEqual(ta.obv([1, 2, 2, 1], [10, 20, 30, 40]), [0, 20, 20, -20])
        # 一路上漲：+DI 為正、−DI 為 0、ADX = 100
        h, lo, c = [i + 1.0 for i in range(40)], [float(i) for i in range(40)], [i + 0.5 for i in range(40)]
        p, m, a = ta.dmi(h, lo, c, 14)
        self.assertGreater(p[-1], 0)
        self.assertEqual((m[-1], round(a[-1], 6)), (0.0, 100.0))
        self.assertAlmostEqual(ta.atr(h, lo, c, 14)[-1], 1.5, places=1)

    def test_patterns(self):
        self.assertIn("bull_engulf", ta.patterns_at([10, 8.9], [10.1, 10.6], [8.9, 8.8], [9, 10.5], 1))
        self.assertIn("bear_engulf", ta.patterns_at([9, 10.6], [10.1, 10.7], [8.9, 8.7], [10, 8.8], 1))
        self.assertIn("doji", ta.patterns_at([10], [11], [9], [10.05], 0))
        self.assertIn("three_red", ta.patterns_at([10, 10.5, 11], [11, 11.6, 12.2], [9.9, 10.4, 10.9], [10.9, 11.5, 12.1], 2))
        self.assertIn("morning", ta.patterns_at([12, 9.8, 10], [12.1, 10, 11.9], [9.9, 9.5, 9.9], [10, 9.9, 11.8], 2))
        self.assertEqual(ta.patterns_at([10], [10], [10], [10], 0), [])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_js_parity(self):
        o, h, lo, c, v = series()
        out = node(f"""const [o,h,l,c,v] = {json.dumps([o, h, lo, c, v])};
        console.log(JSON.stringify({{ boll: T.boll(c), atr: [T.atr(h,l,c)], dmi: T.dmi(h,l,c), cci: [T.cci(h,l,c)], wr: [T.williams(h,l,c)],
          mfi: [T.mfi(h,l,c,v)], obv: [T.obv(c,v)], pat: c.map((_, i) => T.patternsAt(o,h,l,c,i)) }}));""")
        exp = {"boll": ta.boll(c), "atr": [ta.atr(h, lo, c)], "dmi": ta.dmi(h, lo, c), "cci": [ta.cci(h, lo, c)],
               "wr": [ta.williams(h, lo, c)], "mfi": [ta.mfi(h, lo, c, v)], "obv": [ta.obv(c, v)]}
        for key, lines in exp.items():
            for a, b in zip(out[key], lines):
                self.assertEqual(len(a), len(b))
                for x, y in zip(a, b):
                    if y is None:
                        self.assertIsNone(x, key)
                    else:
                        self.assertAlmostEqual(x, y, places=7, msg=key)
        py = [ta.patterns_at(o, h, lo, c, i) for i in range(len(c))]
        self.assertEqual([sorted(x) for x in out["pat"]], [sorted(x) for x in py])
        self.assertGreater(sum(map(len, py)), 10)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_js_only_tools(self):
        out = node("""
        const bars = [['2026-12-17',10,12,9,11,5],['2026-12-18',11,13,10,12,5],['2026-12-21',12,15,11,14,7],['2026-12-22',14,14,8,9,1],['2027-01-04',9,10,9,10,2]];
        const o = {};
        o.week = T.resample(bars, 'W'); o.month = T.resample(bars, 'M'); o.split = T.resample(bars, 'M', [0, 2]);
        o.ha = T.heikin(bars).slice(0, 2);
        const vp = T.volumeProfile(bars, 0, 4, 10);
        o.vp = vp.total.reduce((a, b) => a + b, 0);
        o.vwap = T.avwap([3,6],[1,4],[2,5],[1,3], 0);
        o.vwma = T.vwma([3,6,9],[1,4,7],[2,5,8],[1,3,1], 2);
        o.wma = T.wma([1,2,3], 3); o.psy = T.psy([1,2,3,2,3], 4); o.roc = T.roc([10, 11], 1);
        const up = Array.from({length: 60}, (_, i) => i + 1);
        o.sar = T.sar(up.map(x => x + 1), up).slice(-1)[0] < 60;
        const st = T.supertrend(up.map(x => x + 1), up, up.map(x => x + .5)); o.st = [st[0][59] !== null, st[1][59]];
        const ich = T.ichimoku(up.map(x => x + 1), up, up); o.ich = [ich.conv[59], ich.spanA.length, ich.spanA[84], ich.lag[0]];
        console.log(JSON.stringify(o));""")
        self.assertEqual(out["week"], [["2026-12-18", 10, 13, 9, 12, 10, None], ["2026-12-22", 12, 15, 8, 9, 8, -3], ["2027-01-04", 9, 10, 9, 10, 2, 1]])
        self.assertEqual([b[0] for b in out["month"]], ["2026-12-22", "2027-01-04"])
        self.assertEqual([(b[0], b[6]) for b in out["split"]], [("2026-12-18", None), ("2026-12-22", None), ("2027-01-04", 1)])
        self.assertEqual(out["ha"][0][1:5], [10.5, 12, 9, 10.5])
        self.assertAlmostEqual(out["vp"], 20)
        self.assertEqual(out["vwap"], [2, 4.25])
        self.assertEqual(out["vwma"], [None, 4.25, 5.75])
        self.assertAlmostEqual(out["wma"][-1], 14 / 6)
        self.assertEqual(out["psy"][-1], 75)
        self.assertAlmostEqual(out["roc"][-1], 10)
        self.assertTrue(out["sar"])
        self.assertEqual(out["st"], [True, None])
        self.assertEqual(out["ich"], [56.5, 85, (56.5 + 48) / 2, 26])


if __name__ == "__main__":
    unittest.main()
