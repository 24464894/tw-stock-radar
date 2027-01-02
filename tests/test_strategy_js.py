"""跑 tests/js/ 裡的 node 測試（策略語言、回測、存檔），並測試歷史資料打包。"""

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from fetcher import bundle

ROOT = Path(__file__).resolve().parent.parent


class BundleTest(unittest.TestCase):
    def test_pack(self):
        doc = {"code": "6488", "name": "環球晶", "market": "TPEx",
               "bars": [["2026-01-02", 10, 11, 9.5, 10.55, 100], ["2026-01-05", 10.6, 11, 10, 10.5, 90, None], ["2026-01-06", 10, 10, 10, 10, 1, -0.5]],
               "insti": [["2026-01-05", 1, 2, 3, 6]], "margin": [["2026-01-02", 50, 40, 1, 0], ["2026-01-06", 70, 60, 0, 1]]}
        days = {d: i for i, d in enumerate(["2026-01-02", "2026-01-05", "2026-01-06"])}
        self.assertEqual(bundle.pack_stock(doc, days), {
            "c": "6488", "n": "環球晶", "m": "TPEx", "d": [0, 1, 1], "u": [0, 1], "p": [1055, -5, -50], "o": [-55, 10, 0], "h": [45, 50, 0], "l": [-105, -50, 0],
            "v": [100, 90, 1], "g": [None, None, -50], "f": [None, 1, None], "t": [None, 2, None], "e": [None, 3, None], "i": [None, 6, None],
            "a": [50, None, 20], "ap": [40, None, 10], "s": [1, None, -1], "sp": [0, None, 0]})

    def test_history_is_not_committed(self):
        self.assertIn("site/data/history.json", (ROOT / ".gitignore").read_text(encoding="utf-8"))
        self.assertIn("fetcher.bundle", (ROOT / ".github/workflows/pages.yml").read_text(encoding="utf-8"))


@unittest.skipUnless(shutil.which("node"), "node not installed")
class StrategyJsTest(unittest.TestCase):
    def test_node_suites(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = dict(os.environ)
            data = ROOT / "site/data"
            if (data / "snapshot.json").exists():
                env["BUNDLE"] = str(Path(tmp) / "history.json")
                Path(env["BUNDLE"]).write_text(json.dumps(bundle.build(data)), encoding="utf-8")
            files = sorted(str(p) for p in (ROOT / "tests/js").glob("*.test.mjs"))
            res = subprocess.run(["node", "--test", *files], capture_output=True, text=True, env=env)
            self.assertEqual(res.returncode, 0, res.stdout[-6000:] + res.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
