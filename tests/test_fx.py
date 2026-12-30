"""美元匯率：兩個官方檔案的格式、合併的規則、抓不到時不能弄丟舊的。"""
import json
import tempfile
import unittest
from pathlib import Path

from fetcher import extras, fx

CBC = json.dumps([{"日期": "20080102", "NTD_USD": "32.443"}, {"日期": "20080103", "NTD_USD": "32.431"}, {"日期": "20261228", "NTD_USD": "32.9"}, {"日期": "20261229", "NTD_USD": "-"}])
TAIFEX = "日期,美元_新台幣(匯率),人民幣_新台幣(匯率),歐元_美元(匯率),美元_日幣(匯率)\r\n20261228,32.95,4.6,1.1,150\r\n2026/12/29,33.01,4.6,1.1,150\r\n"


class FxTest(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(fx.parse_cbc(CBC), {"2008-01-02": 32.443, "2008-01-03": 32.431, "2026-12-28": 32.9})
        self.assertEqual(fx.parse_taifex(TAIFEX), {"2026-12-28": 32.95, "2026-12-29": 33.01})

    def test_strange_files_are_refused(self):
        """欄位換了就當作沒抓到，不能把日幣匯率當成台幣"""
        for text in ("日期,美元_日幣(匯率)\n20261228,150\n", "公告\n", "日期,美元_新台幣(匯率)\n20261228,150\n"):
            with self.assertRaises(ValueError):
                fx.parse_taifex(text)
        for text in ("[]", '[{"日期": "20261228", "日圓": "150"}]'):
            with self.assertRaises(ValueError):
                fx.parse_cbc(text)

    def test_save_merges(self):
        with tempfile.TemporaryDirectory() as tmp:
            read = lambda: json.loads((Path(tmp) / "fx.json").read_text(encoding="utf-8"))["rows"]  # noqa: E731
            fx.save(Path(tmp), None, None)
            self.assertFalse((Path(tmp) / "fx.json").exists())
            fx.save(Path(tmp), None, fx.parse_taifex(TAIFEX))
            self.assertEqual(read(), [["2026-12-28", 32.95], ["2026-12-29", 33.01]])
            fx.save(Path(tmp), fx.parse_cbc(CBC), None)          # 央行的蓋掉期交所同一天的，其他天留著
            self.assertEqual(read(), [["2008-01-02", 32.443], ["2008-01-03", 32.431], ["2026-12-28", 32.9], ["2026-12-29", 33.01]])

    def test_listed_as_sources(self):
        """「資料」頁的來源清單從 SOURCES 來"""
        self.assertLessEqual({"fx_cbc", "fx_taifex"}, set(extras.SOURCES))


if __name__ == "__main__":
    unittest.main()
