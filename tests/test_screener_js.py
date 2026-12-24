"""用 node 測試網頁選股邏輯 (site/js/screener.js 的 matches / screen)。"""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


@unittest.skipUnless(shutil.which("node"), "node not installed")
class ScreenerJsTest(unittest.TestCase):
    def run_js(self, body):
        js = f"import {{ matches, screen }} from '{(ROOT / 'site/js/screener.js').as_uri()}';\n{body}"
        res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True)
        return json.loads(res.stdout)

    def test_conditions(self):
        rows = [
            {"code": "A", "market": "TWSE", "close": 10, "ma20": 9, "rsi14": 25, "kd_golden": True, "trust": None},
            {"code": "B", "market": "TPEx", "close": 8, "ma20": 9, "rsi14": 55, "kd_golden": False, "trust": 30},
        ]
        out = self.run_js(f"""
        const rows = {json.dumps(rows)};
        const ids = (conds, m) => screen(rows, conds, m).map(r => r.code);
        console.log(JSON.stringify({{
          field_vs_field: ids([{{field: 'close', op: '>', rhsField: 'ma20'}}]),
          value: ids([{{field: 'rsi14', op: '<', value: 30}}]),
          bool: ids([{{field: 'kd_golden'}}]),
          null_fails: ids([{{field: 'trust', op: '>', value: 0}}]),
          market: ids([], 'TPEx'),
          and: ids([{{field: 'rsi14', op: '<', value: 60}}, {{field: 'close', op: '<', value: 9}}]),
        }}));""")
        self.assertEqual(out["field_vs_field"], ["A"])
        self.assertEqual(out["value"], ["A"])
        self.assertEqual(out["bool"], ["A"])
        self.assertEqual(out["null_fails"], ["B"])
        self.assertEqual(out["market"], ["B"])
        self.assertEqual(out["and"], ["B"])

    def test_presets_reference_real_fields(self):
        out = self.run_js(f"""
        import {{ PRESETS, FIELD, RESULT_COLUMNS }} from '{(ROOT / 'site/js/fields.js').as_uri()}';
        const bad = [];
        for (const p of PRESETS) for (const c of p.conds) {{
          if (!FIELD[c.field]) bad.push(c.field);
          if (c.rhsField && !FIELD[c.rhsField]) bad.push(c.rhsField);
        }}
        for (const k of RESULT_COLUMNS) if (!FIELD[k]) bad.push(k);
        console.log(JSON.stringify({{bad, keys: Object.keys(FIELD)}}));""")
        self.assertEqual(out["bad"], [])
        # 每個欄位都要在 Python 產生的 snapshot 裡存在
        from fetcher.ta import PATTERNS
        from tests.test_extras import full_snapshot

        snap_keys = set(full_snapshot()) | {f"p_{p}" for p in PATTERNS}
        self.assertEqual(set(out["keys"]) - snap_keys, set())

    def test_industry_condition(self):
        out = self.run_js(f"""
        import {{ cleanConds, condText }} from '{(ROOT / 'site/js/screener.js').as_uri()}';
        const rows = [{{ code: 'A', industry: '半導體業', pe: 10 }}, {{ code: 'B', industry: '航運業', pe: 5 }}];
        const conds = cleanConds([{{ field: '_industry', value: '半導體業' }}, {{ field: 'pe', op: '<', value: '15' }}, {{ field: '_industry', value: 3 }}, {{ field: 'nope' }}]);
        console.log(JSON.stringify({{ n: conds.length, hit: screen(rows, conds).map(r => r.code), text: conds.map(condText) }}));""")
        self.assertEqual(out, {"n": 2, "hit": ["A"], "text": ["產業是半導體業", "本益比 < 15"]})


if __name__ == "__main__":
    unittest.main()
