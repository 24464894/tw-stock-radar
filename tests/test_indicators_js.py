"""比對 Python 與 JavaScript 指標結果一致 (需要 node)。"""

import json
import random
import shutil
import subprocess
import unittest
from pathlib import Path

from fetcher import indicators as ind

ROOT = Path(__file__).resolve().parent.parent


@unittest.skipUnless(shutil.which("node"), "node not installed")
class JsParityTest(unittest.TestCase):
    def test_same_results(self):
        rng = random.Random(1)
        closes, highs, lows = [], [], []
        p = 100.0
        for _ in range(120):
            p *= 1 + rng.gauss(0, 0.02)
            closes.append(p)
            highs.append(p * 1.01)
            lows.append(p * 0.99)
        js = f"""
        import * as I from '{(ROOT / 'site/js/indicators.js').as_uri()}';
        const c = {json.dumps(closes)}, h = {json.dumps(highs)}, l = {json.dumps(lows)};
        const [k, d] = I.kd(h, l, c); const [dif, dea, hist] = I.macd(c);
        console.log(JSON.stringify({{ma: I.sma(c, 20), k, d, dif, dea, hist, rsi: I.rsi(c, 14)}}));
        """
        res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True)
        out = json.loads(res.stdout)
        k, d = ind.kd(highs, lows, closes)
        dif, dea, hist = ind.macd(closes)
        expected = {"ma": ind.sma(closes, 20), "k": k, "d": d, "dif": dif, "dea": dea, "hist": hist, "rsi": ind.rsi(closes, 14)}
        for key, exp in expected.items():
            for a, b in zip(out[key], exp):
                if b is None:
                    self.assertIsNone(a, key)
                else:
                    self.assertAlmostEqual(a, b, places=9, msg=key)


if __name__ == "__main__":
    unittest.main()
