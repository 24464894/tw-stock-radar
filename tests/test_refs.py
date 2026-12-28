"""除權息參考價 (fetcher/refs.py)：跟交易所公布的數字一樣，條件不齊或改期的不能寫進去。"""
import json
import tempfile
import unittest
from pathlib import Path

from fetcher import extras, refs
from fetcher.store import Store

FORECAST = """除權息日期,股票代號,名稱,除權息,無償配股率,現金增資配股率,現金增資認購價,現金股利,公開承銷股數,員工認購股數,原股東認購股數,按持股比例仟股認購
"1151223","2474","可成","息","","","","3.321435","","","",""
"1151204","2345","智邦","權","","0.01782156","1217.0000","0","1000000.00","1500000.00","7500000.00","13.36617498"
"1160119","2025","千興","權","","0.23166845","尚未公告","0","4000000.00","6000000.00","30000000.00","173.75134292"
"1160104","00406A","主動中信台灣收益","息","","","","","","","",""
"""
RESULTS = """上櫃股票除權除息計算結果表
除權息日期,代號,名稱,除權息前收盤價,除權息參考價,權值,息值,權值加息值,權或息,漲停價,跌停價,開始交易基準價,減除股利參考價,現金股利,每仟股無償配股
1151215,8299,群聯,"1,495.00","1,434.53",36.65,23.82,60.47,除權息,"1,575.00","1,295.00","1,435.00","1,435.00",24.0,25.0
1151224,6231,系微,285.00,279.67,5.33,0.00,5.33,除權,313.50,252.00,285.00,285.00,0,0
"""


class RefsTest(unittest.TestCase):
    def test_reference_price_matches_the_exchange(self):
        ex = {e["code"]: e for e in extras.parse_exdiv(FORECAST)}
        # 交易所公布的參考價：可成 190.17、智邦 1711.19
        self.assertEqual(refs.reference(193.5, ex["2474"]), 190.17)
        self.assertEqual(refs.reference(1720.0, ex["2345"]), 1711.19)
        self.assertEqual(refs.reference(33.95, {"type": "息", "cash": 1.8, "stock": None}), 32.15)
        self.assertEqual(refs.reference(110, {"type": "權息", "cash": 5, "stock": 0.05}), 100)
        # 認購價、股利還沒公告，不能算
        self.assertIsNone(refs.reference(50, ex["2025"]))
        self.assertIsNone(refs.reference(20, ex["00406A"]))
        self.assertIsNone(refs.reference(20, {"type": "權", "cash": None, "stock": None}))
        self.assertNotIn("sub", ex["2474"])

    def test_results_file(self):
        self.assertEqual(refs.parse_results(RESULTS), {("8299", "2026-12-15"): ["2026-12-15", 1495.0, 1434.53, "權息"], ("6231", "2026-12-24"): ["2026-12-24", 285.0, 279.67, "權"]})
        self.assertEqual(refs.parse_results("上櫃股票除權除息計算結果表\n"), {})
        with self.assertRaises(ValueError):
            refs.parse_results("<html>系統忙碌中</html>")

    def test_update_keeps_old_rows_and_skips_what_did_not_happen(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            for code, market, bars in (
                ("2474", "TWSE", [["2026-12-22", 193, 194, 193, 193.5, 9, 0.5], ["2026-12-23", 190, 191, 189, 190, 9, None]]),
                ("1101", "TWSE", [["2026-12-22", 50, 50, 50, 50, 9, 1.0], ["2026-12-23", 51, 51, 51, 51, 9, 1.0]]),       # 改期：那天是普通的一天
                ("1102", "TWSE", [["2026-12-22", 50, 50, 50, 50, 9, 1.0], ["2026-12-23", 50, 50, 50, 50, 9, 0]]),         # 收盤剛好一樣，官方漲跌是 0
                ("6231", "TPEx", [["2026-12-23", 285, 285, 285, 285, 9, 1.0]]), ("6488", "TPEx", [["2026-12-22", 9, 9, 9, 9, 9, 1.0], ["2026-12-23", 9, 9, 9, 9, 9]])):
                store.load(code).update(code=code, name=code, market=market, bars=bars)
            store.save_all()
            exdiv = [{"code": c, "date": "2026-12-23", "type": "息", "cash": k, "stock": None} for c, k in (("2474", 3.321435), ("1101", 2), ("1102", 1), ("6488", 1), ("9999", 1))]
            exdiv.append({"code": "2474", "date": "2027-06-01", "type": "息", "cash": 5, "stock": None})
            doc = refs.update(Store(Path(tmp)), exdiv, refs.parse_results(RESULTS), "2026-12-23")
            self.assertEqual(doc["since"], {"TWSE": "2026-12-23", "TPEx": "2026-12-23"})
            # 上櫃只用計算結果表；沒有這檔股票的不寫
            self.assertEqual(doc["rows"], {"1102": [["2026-12-23", 50, 49.0, "息"]], "2474": [["2026-12-23", 193.5, 190.17, "息"]], "6231": [["2026-12-24", 285.0, 279.67, "權"]]})
            # 隔天預告表已經拿掉、上櫃的檔案沒抓到，存過的都還在，起點也不變
            again = refs.update(Store(Path(tmp)), [], None, "2026-12-24")
            self.assertEqual(again, doc)
            self.assertEqual(json.loads((Path(tmp) / "refs.json").read_text("utf-8")), doc)


if __name__ == "__main__":
    unittest.main()
