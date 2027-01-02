import json
import tempfile
import unittest
from pathlib import Path

from fetcher import english_names, extras

COMPANY = '''出表日期,公司代號,公司名稱,公司簡稱,產業別,英文簡稱
"1151224","2330","台灣積體電路製造股份有限公司","台積電","24","TSMC"
"1151224","2317","鴻海精密工業股份有限公司","鴻海","31","　Ｈon  Hai"
"1151224","9999","沒有英文股份有限公司","沒有英文","20",""
"1151224","9998","填成中文股份有限公司","填中文","20","中文 Co"
'''
ETF = '''出表日期,基金代號,基金簡稱,基金英文名稱
"1151224","0050","元大台灣50","Yuanta/P-shares Taiwan Top 50 ETF"
"1151224","00646","元大S&P500","Yuanta S&amp;P 500 ETF"
'''


class EnglishNames(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(english_names.parse_names(COMPANY), {"2330": "TSMC", "2317": "Hon Hai"})
        self.assertEqual(english_names.parse_names(ETF), {"0050": "Yuanta/P-shares Taiwan Top 50 ETF", "00646": "Yuanta S&P 500 ETF"})

    def test_keeps_old_names_when_a_source_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            english_names.save(Path(tmp), {"2330": "TSMC", "0050": "Old"})
            english_names.save(Path(tmp), {"0050": "New"})
            self.assertEqual(json.loads((Path(tmp) / english_names.FILE).read_text("utf-8")), {"0050": "New", "2330": "TSMC"})

    def test_sources_are_listed(self):
        """「資料」頁的來源清單從 SOURCES 來"""
        self.assertIn("etf_twse", extras.SOURCES)
