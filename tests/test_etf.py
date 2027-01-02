"""ETF 專區的資料：欄名照政府資料開放平臺 2026 年 12 月的預覽，數字有些是編的。"""
import json
import tempfile
import unittest
from datetime import date
from pathlib import Path

from fetcher import etf, extras
from fetcher.store import Store

NAV = """日期,會員代號,公司名稱,基金統編,基金代號,基金名稱,基金淨值,漲跌,漲跌幅,類型代號,幣別,受益憑證代號
20261127,A0001,兆豐投信,00512527,DIE02,兆豐美國企業優選投資級公司債ETF基金,13.0273,-0.1664,-1.26121,AH22,TWD,00957B
20261127,A0001,兆豐投信,00526748A,DIOB2,兆豐ESG台美永續雙盈多重資產基金(新台幣)-累積型,12.08,0.16,1.34228,AJ2,TWD,T0138A
20261127,A0009,國泰投信,88090913,DDE09,國泰台灣高股息傘型基金之台灣ESG永續高股息ETF基金,20.00,0.1,0.5,AH11,TWD,00878
20261127,A0009,國泰投信,42260528K,DIE0K,國泰富時中國A50基金(美元),0.9,0,0,AH21,USD,00636K
"""
FUT = """資料日期,基金代碼,基金名稱,計價幣別,淨值,淨值日
20270102,00674R,元大標普油金傘型期貨信託基金之元大標普高盛黃金ER單日反向1倍指數股票型期貨信託基金,TWD,32.910000,20261126
20270102,00674R,元大標普油金傘型期貨信託基金之元大標普高盛黃金ER單日反向1倍指數股票型期貨信託基金,TWD,33.000000,20261125
20270102,TT502Y,元大全球期貨信託基金,TWD,9.1,20261126
"""
INFO = """年月,公司名稱,基金名稱,統編,基金/級別成立日期,基金規模日期,基金規模幣別,基金級別規模_金額,基金規模(依基金別)_金額,基金類型別,投資地區,基金配息規定(基金收益分配規定),基金ISIN Code,保管銀行(國內),保管銀行(國外),基金計價幣別
202610,兆豐投信,兆豐美國企業優選投資級公司債ETF基金,00512527,20240829,20261031,台幣,2422735021,2422735021,(AH22) 跨國投資指數股票型_債券型,美國,月配息,TW00000957B0,臺灣銀行股份有限公司,美商道富銀行股份有限公司,TWD
202610,國泰投信,國泰台灣高股息傘型基金之台灣ESG永續高股息ETF基金,,20200710,20261031,台幣,500000000000,500000000000,(AH11) 國內投資指數股票型_國內股票型,中華民國,每季收益分配,TW0000087808,銀行,,TWD
202610,兆豐投信,兆豐ESG台美永續雙盈多重資產基金(新台幣)-累積型,00526748A,20241120,20261031,台幣,162667882,452271227,(AJ2) 跨國投資多重資產型,全球,本類型收入併入基金資產不予分配,TW000T0138A5,臺灣銀行股份有限公司,美商道富銀行股份有限公司,TWD
"""
FEE = """年月,類型代號,基金統編,基金代號,會員代號,公司名稱,基金名稱,月手續費,月手續費_比率,月交易稅,月交易稅_比率,月經理費,月經理費_比率,月保管費,月保管費_比率,月保證費,月保證費_比率,月其他費用,月其他費用_比率,合計,合計_比率
202610,AH11,88090913,DDE09,A0009,國泰投信,國泰台灣ESG永續高股息ETF基金,1125307,0.01922,1473274,0.02516,1591319,0.02718,174051,0.00297,0,0.00000,213663,0.00365,4326954,0.07390
202610,AH22,512527,DIE02,A0001,兆豐投信,兆豐美國企業優選投資級公司債ETF基金,0,0.00000,0,0.00000,100,0.01699,10,0.00510,0,0.00000,10,0.00100,120,0.02309
"""
DIV = """基金類型,基金統編,基金名稱,配息幣別,配息基準日,除息日,收益分配發放日,每單位分派金額
AH22,00512527,兆豐美國企業優選投資級公司債ETF基金,TWD,20261020,20261019,20261112,0.055
AH22,00512527,兆豐美國企業優選投資級公司債ETF基金,USD,20261020,20261018,20261112,9.9
AH22,00512527,兆豐美國企業優選投資級公司債ETF基金,TWD,20240101,20240102,20240201,0.05
"""
LISTED = """出表日期,基金代號,基金簡稱,基金類型,基金中文名稱,基金英文名稱,標的指數/追蹤指數名稱,成立日期,上市日期,發行單位數/轉換數
1151224,00878,國泰永續高股息,國內成分證券指數股票型基金,國泰,CATHAY,MSCI臺灣ESG永續高股息精選30指數,1090710,1090720,20815290000
1151224,00674R,期元大S&P黃金反1,指數股票型期貨信託基金,元大,YUANTA,標普高盛黃金ER單日反向1倍指數,1060101,1060110,1000
1151224,00400A,主動國泰動能高息,國內成分證券主動式交易所交易基金(股票),國泰,CATHAY,不適用,1150330,1150409,2478640000
"""
TODAY = date(2026, 11, 30)
GOT = {"nav": etf.parse_nav(NAV), "fut": etf.parse_nav_fut(FUT), "info": etf.parse_info(INFO), "fee": etf.parse_fee(FEE), "div": etf.parse_div(DIV), "listed": etf.parse_listed(LISTED)}
CLOSES = {"00957B": {"2026-11-27": 13.10}, "00878": {"2026-11-26": 19.9}, "00636K": {"2026-11-27": 28.0}, "00674R": {"2026-11-25": 33.33, "2026-11-27": 1.0}, "00400A": {}}


class EtfTest(unittest.TestCase):
    def rows(self, old=None, **change):
        return etf.merge(old or {}, {**GOT, **change}, CLOSES.get, TODAY)

    def test_every_source_lands_on_the_right_fund(self):
        r = self.rows()
        self.assertEqual(set(r), set(CLOSES))           # 一般基金 (T0138A) 和本站沒有的不要
        a = r["00957B"]
        self.assertEqual((a["type"], a["pay"], a["start"], a["size"]), ("AH22", "月配", "2024-08-29", ["2026-10-31", 24.23]))
        self.assertEqual(a["nav"], ["2026-11-27", 13.0273, 0.56])
        self.assertEqual(a["fee"], ["2026-10", 0.26, 0.023])                 # 統編開頭的 0 不見了也對得到
        self.assertEqual(a["div"], [["2026-10-19", "2026-11-12", 0.055]])    # 別的幣別、太久以前的不要
        b = r["00878"]
        self.assertEqual((b["full"], b["pay"], b["size"][1], b["index"]), ("台灣ESG永續高股息ETF基金", "季配", 5000.0, "MSCI臺灣ESG永續高股息精選30指數"))      # 基本資料沒寫統編，用 ISIN 對到
        self.assertEqual(r["00674R"]["type"], "FUT")
        self.assertEqual(r["00400A"], {"start": "2026-03-30"})               # 「不適用」不是指數

    def test_yearly_fee_matches_the_prospectus(self):
        # 兆豐藍籌30：公開說明書寫經理費 0.32%、保管費 0.035%。官方檔案 2026 年 5 月是 0.02718 和 0.00297
        self.assertEqual(etf.yearly("2026-05", 0.02718), 0.32)
        self.assertEqual(etf.yearly("2026-05", 0.1274), 1.5)
        self.assertEqual(etf.yearly("2028-02", 0.1), round(0.1 * 366 / 29, 2))
        young = self.rows(info=({"512527": {"type": "AH22", "start": "2026-10-12"}}, {}))["00957B"]
        self.assertIsNone(young["fee"][1])              # 那個月中才成立，不換成一年

    def test_premium_only_on_the_same_day(self):
        r = self.rows()
        self.assertEqual(r["00878"]["nav"], ["2026-11-27", 20.0, None])      # 那天沒有收盤價
        self.assertEqual(r["00636K"]["nav"][2], None)                        # 幣別對不起來
        self.assertEqual(r["00636K"]["cur"], "USD")
        self.assertEqual(r["00674R"]["nav"], ["2026-11-25", 33.0, 1.0])      # 用有收盤價的最近一天

    def test_missing_source_keeps_the_old(self):
        old = self.rows()
        again = self.rows(old, **dict.fromkeys(("nav", "fut", "info", "fee", "div", "listed")))
        self.assertEqual(again, old)
        back = self.rows(old, nav=etf.parse_nav(NAV.replace("20261127", "20261120").replace("13.0273", "9")))
        self.assertEqual(back["00957B"]["nav"], old["00957B"]["nav"])        # 官方檔案倒退，不要蓋掉新的

    def test_small_parsers(self):
        self.assertEqual([etf.often(x) for x in ("月配息", "每季收益分配", "半年配", "本基金每年度", "雙月配息", "本類型收入併入基金資產不予分配", "依信託契約", "")],
                         ["月配", "季配", "半年配", "年配", "雙月配", "不配息", "依信託契約", None])
        self.assertEqual([etf.isin_code(x) for x in ("TW00000957B0", "TW0000050004", "TW000T0138A5", "US0378331005", "")], ["00957B", "005000", "T0138A", None, None])
        self.assertEqual(etf.pay_days(self.rows()), [{"code": "00957B", "date": "2026-10-19", "pay": "2026-11-12"}])

    def test_run_writes_files_and_feeds_the_dividend_calendar(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            store.load("00957B").update(name="兆豐US優選投等債", market="TPEx", bars=[["2026-11-27", 13, 13.2, 13, 13.1, 100, 0]])
            (Path(tmp) / "events.json").write_text(json.dumps({"exdiv": [], "pay": [{"code": "2330", "date": "2026-10-01", "pay": "2026-11-01"}]}))
            files = {"etf_nav": NAV, "etf_info": INFO, "etf_fee": FEE, "etf_div": DIV}
            etf.run(store, lambda k, parse: parse(files[k]) if k in files else None, LISTED, TODAY)
            doc = json.loads((Path(tmp) / "etf.json").read_text("utf-8"))
            self.assertEqual([doc["updated"], list(doc["rows"])], ["2026-11-30", ["00957B"]])
            self.assertEqual([p["code"] for p in json.loads((Path(tmp) / "events.json").read_text("utf-8"))["pay"]], ["2330", "00957B"])
            etf.run(store, lambda k, parse: None, "壞掉的檔案", TODAY)           # 格式變了只印警告，舊的還在
            self.assertEqual(json.loads((Path(tmp) / "etf.json").read_text("utf-8")), doc)

    def test_every_source_says_where_and_under_what_license(self):
        for k, s in etf.SOURCES.items():
            self.assertIn(k, extras.SOURCES)
            self.assertRegex(s["dataset"], r"^https://data\.gov\.tw/dataset/\d+$")
            self.assertTrue(s["url"].isascii(), s["url"])


if __name__ == "__main__":
    unittest.main()
