"""第二批開放資料：解析、累積、進階快照、市場統計。

CSV 內容是 2026-12-24 從官方網址實際下載的檔案裡節錄的幾列（基本資料檔的個人姓名、地址已省略）。
"""

import json
import tempfile
import unittest
from datetime import date
from pathlib import Path

from fetcher import enrich, extras
from fetcher.store import Store, _fill_margin_gaps, snapshot_for

VAL_TWSE = '日期,股票代號,股票名稱,本益比,殖利率(%),股價淨值比\n"1151224","1101","台泥","69.29","3.30","0.78"\n"1151224","9955","佳龍","9.03","","1.30"\n'
VAL_TPEX = '資料日期,股票代號,名稱,本益比,每股股利,殖利率,股價淨值比\n"1151223","1240","茂生農經","11.30","0.50000000","0.96","1.59"\n'
PROFILE = ('出表日期,公司代號,公司名稱,公司簡稱,產業別,已發行普通股數或TDR原股發行股數\n'
           '"1151223","2330","台灣積體電路製造股份有限公司","台積電","24","25932364970"\n"1151223","2881","富邦金融控股股份有限公司","富邦金","17","1000"\n')
REV = ('出表日期,資料年月,公司代號,公司名稱,產業別,營業收入-當月營收,營業收入-上月營收,營業收入-去年當月營收,營業收入-上月比較增減(%),營業收入-去年同月增減(%),累計營業收入-當月累計營收,累計營業收入-去年累計營收,累計營業收入-前期比較增減(%),備註\n'
       '"1151217","11511","1101","台泥","水泥工業","13955298","16357176","13121753","-14.683940553063684","6.352390568546748","143360999","136442298","5.070788971906644","-"\n'
       '"1151217","11511","5820","x","金融業","1","1","1","0.0","0.0","1","1","0.0","-"\n')
# 台積電整張分級表：分級的意思用「股數 ÷ 人數」驗
TIERS = [(2802892, 335292510, 1.29), (487681, 933337275, 3.59), (56061, 399760732, 1.54), (18283, 223910104, 0.86), (8585, 150737649, 0.58),
         (8041, 196593750, 0.75), (3754, 130327725, 0.50), (2117, 95534017, 0.36), (4147, 288548471, 1.11), (2062, 288685085, 1.11),
         (1337, 374554827, 1.44), (583, 283738022, 1.09), (334, 231612070, 0.89), (218, 194978071, 0.75), (1467, 21804756662, 84.08),
         (2, 2000, 0.00), (3397562, 25932364970, 100.00)]
TDCC = "資料日期,證券代號,持股分級,人數,股數,占集保庫存數比例%\n" + "".join(f"20261218,2330  ,{i + 1},{a},{b},{c:.2f}\n" for i, (a, b, c) in enumerate(TIERS)) \
    + "20261218,YY0080,17,307,894103,100.00\n20261218,000218,17,0,0,0.00\n"
EXDIV_T = ('除權息日期,股票代號,名稱,除權息,無償配股率,現金增資配股率,現金增資認購價,現金股利,公開承銷股數,員工認購股數,原股東認購股數,按持股比例仟股認購\n'
           '"1160107","00400A","主動國泰動能高息","息","","","","","","","",""\n"1151230","7631","聚賢研發-創","息","","","","1.986552","","","",""\n')
EXDIV_O = ('除權息日期,股票代號,名稱,除權息,每股無償配股率,現金增資配股率,現金增資認購價,現金股利,公開承銷股數,員工認購股數,原股東認購股數,按持股比例仟股認購\n'
           '"1160106","8038","長園科","除權","0.00000000","0.12845588","註4","0.00000000","800000","800000","6400000","102.76470784"\n')
PUNISH_T = ('編號,公布日期,證券代號,證券名稱,累計,處置條件,處置起迄時間,處置措施,處置內容,備註\n'
            '"1","1151218","059664","緯穎中信63購01","1","連續三次","115/12/21～115/12/28","第一次處置","１原因\n２期間",""\n'
            '"2","1151218","1795","美時","1","連續三次","115/12/18～115/12/24","第一次處置","多行\n內容",""\n')
PUNISH_O = '公布日期,證券代號,證券名稱,處置起訖時間,處置原因,處置內容\n"1151223","3259","鑫創","1151224~1151231","連續3個營業日","略"\n"1151222","41981","欣大健康一","1151223~1151230","轉換公司債","略"\n'
BROKERS = '資料日期,股票排行,股票名稱及代號,證商排行,證商名稱,總買量,總賣量\n"20261224","1","富喬(1815)","1","元大","12936","15089"\n"20261224","1","富喬(1815)","2","凱基","7306","8345"\n'
SBL = ('資料日期,股票代號,股票名稱,融券前日餘額,融券賣出,融券買進,融券現券,融券當日餘額,融券限額,借券賣出前日餘額,借券賣出當日賣出,借券賣出當日還券,借券賣出當日調整數額,借券賣出當日餘額,次一營業日可借券賣出限額,備註\n'
       '"1151223","00679B","元大美債20年","8000","12000","0","0","20000","1407173000","78686000","0","923000","0","77763000","212581",""\n')
INDEX = '日期,開盤指數,最高指數,最低指數,收盤指數\n"1151223","38658.49","38658.49","37263.14","37271.13"\n"1151224","37460.48","38215.63","37460.48","38040.02"\n'

EPS = """\ufeff出表日期,年度,季別,公司代號,公司名稱,產業別,基本每股盈餘(元),普通股每股面額,營業收入,營業利益,營業外收入及支出,稅後淨利
"1151224","115","3","2330","台灣積體電路製造股份有限公司","半導體業","78.75","新台幣                 10.0000元","3898726974.00","2302013957.00","159254586.00","2042923054.00"
"1151224","115","3","2881","富邦金融控股股份有限公司","金融保險業","8.80","新台幣                 10.0000元","243118326.00","--","--","127844919.00"
"""
RATIO = """\ufeff出表日期,年度,季別,公司代號,公司名稱,營業收入(百萬元),毛利率(%)(營業毛利)/(營業收入),營業利益率(%)(營業利益)/(營業收入),稅前純益率(%)(稅前純益)/(營業收入),稅後純益率(%)(稅後純益)/(營業收入)
"1151224","115","3","2330","台積電","3898726.97","66.79","59.05","63.13","52.40"
"""
AGM = """\ufeff出表日期,公司代號,公司名稱,公司地址,股東常(臨時)會,開會日期,開會地點,是否改選董監,聯絡電話,股務單位,股務單位電話,是否採電子投票
"1151223","6488","環球晶","略","臨時會","1151221","略",否,"","","","強制"
"1151223","1259","安心","略","常會","1160522","略",是,"","","","強制"
"""
NEWS = """\ufeff出表日期,發言日期,發言時間,公司代號,公司名稱,主旨 ,符合條款,事實發生日,說明
"1151224","1151223","63512","6177","達麗","代海外子公司公告
取得商辦","第20款","1151222","1.標的物:
第二行"
"1151224","1151223","150102","7631","聚賢研發-創","公告本公司除息基準日","第14款","1151223","1.董事會、股東會決議或公司決定日期:115/12/01
2.除權、息類別（請填入「除權」、「除息」或「除權息」）:除息
3.發放股利種類及金額:現金股利每股1.986552元
4.除權（息）交易日:115/12/30
5.最後過戶日:115/12/31
12.現金股利發放日期:116/01/22
13.其他應敘明事項:無"
"1151224","1151223","150103","1101","台泥","代子公司甲公告除息基準日","第14款","1151223","4.除權（息）交易日:115/12/30
12.現金股利發放日期:116/01/22"
"1151224","1151223","150104","1815","富喬","公告除權息基準日","第14款","1151223","4.除權(息)交易日：116/1/6
12.現金股利發放日期：不適用"
"""

FILES = {"twse_val": VAL_TWSE, "tpex_val": VAL_TPEX, "profile_twse": PROFILE, "rev_twse": REV, "holders": TDCC, "exdiv_twse": EXDIV_T,
         "exdiv_tpex": EXDIV_O, "punish_twse": PUNISH_T, "punish_tpex": PUNISH_O, "brokers": BROKERS, "sbl_tpex": SBL, "index": INDEX,
         "eps_twse": EPS, "ratio_twse": RATIO, "agm_tpex": AGM, "news_twse": NEWS}


def bars(n=70, start=100.0, step=0.5):
    out = []
    for i in range(n):
        d = date.fromordinal(date(2026, 10, 1).toordinal() + i).isoformat()
        c = start + step * i
        out.append([d, c - 0.2, c + 1, c - 1, c, 1000, step])
    return out


def full_snapshot() -> dict:
    """一檔什麼資料都有的股票，用來檢查網頁用到的欄位都真的會產生。"""
    b = bars()
    days = [x[0] for x in b]
    doc = {"code": "6488", "name": "環球晶", "market": "TPEx", "bars": b,
           "insti": [[d, 10, 5, -3, 12] for d in days], "margin": [[d, 1000 + i, 999 + i, 300, 299] for i, d in enumerate(days)],
           "holders": [["2026-11-27", 70.0, 60.0, 16.0, 1000], ["2026-12-04", 71.0, 60.5, 15.5, 990]],
           "val": [[days[-1], 20.0, 3.0, 2.0]], "fin": [["2025Q3", 44000000, 1, 1, 12.0, 25.0, 1, 1], ["2026Q2", 29200000, 2897759, 5674871, 11.87, 20.73, 9.9, 19.4], ["2026Q3", 44069861, 4351759, 7179871, 15.0, 20.48, 9.87, 16.29]], "rev": [["2026-11", 5035000, 1.0, 6.87, -2.22]], "sbl": [[days[-1], 100, 90]]}
    snap = enrich.extend(doc, snapshot_for(doc), {"6488": {"ind": "半導體業", "shares": 5_000_000}},
                         enrich.index_events({"exdiv": [{"code": "6488", "date": "2026-12-29"}], "disposal": [{"code": "6488", "from": "2026-12-08", "to": "2026-12-20"}]}))
    enrich.rank_strength([snap])
    return snap


class ParseTest(unittest.TestCase):
    def test_tier_meaning_matches_the_data(self):
        """15 = 1,000,001 股以上、12 = 400,001~600,000 ……每一級的平均持股要落在級距裡。"""
        top = [999, 5000, 10000, 15000, 20000, 30000, 40000, 50000, 100000, 200000, 400000, 600000, 800000, 1000000, float("inf")]
        low = 0
        for (people, shares, _), hi in zip(TIERS[:15], top):
            self.assertTrue(low < shares / people <= hi, (low, shares / people, hi))
            low = hi
        self.assertEqual(sum(t[0] for t in TIERS[:15]), TIERS[16][0])

    def test_holders(self):
        day, rows = extras.parse_holders(TDCC)
        self.assertEqual(day, "2026-12-18")
        self.assertEqual(rows, {"2330": [86.81, 84.08, 6.42, 3397562]})

    def test_others(self):
        self.assertEqual(extras.parse_val(VAL_TWSE)[1], {"code": "9955", "date": "2026-12-24", "pe": 9.03, "yield": None, "pb": 1.3})
        self.assertEqual(extras.parse_val(VAL_TPEX)[0]["yield"], 0.96)
        self.assertEqual(extras.parse_profile(PROFILE), {"2330": {"ind": "半導體業", "shares": 25932364970}, "2881": {"ind": "金融保險業", "shares": 1000}})
        rev = extras.parse_rev(REV)
        self.assertEqual((rev[0]["ym"], rev[0]["rev"], rev[0]["yoy"]), ("2026-11", 13955298, 6.35))
        self.assertEqual(rev[1]["ind"], "金融保險業")   # 上市、上櫃寫法統一
        ex = extras.parse_exdiv(EXDIV_T) + extras.parse_exdiv(EXDIV_O)
        self.assertEqual([(e["code"], e["date"], e["type"], e["cash"]) for e in ex],
                         [("00400A", "2027-01-07", "息", None), ("7631", "2026-12-30", "息", 1.986552), ("8038", "2027-01-06", "權", None)])
        self.assertEqual([(p["code"], p["from"], p["to"]) for p in extras.parse_punish(PUNISH_T) + extras.parse_punish(PUNISH_O)],
                         [("1795", "2026-12-18", "2026-12-24"), ("3259", "2026-12-24", "2026-12-31")])   # 權證、可轉債排除
        self.assertEqual(extras.parse_brokers(BROKERS), {("1815", "2026-12-24"): [["元大", 12936, 15089], ["凱基", 7306, 8345]]})
        self.assertEqual(extras.parse_sbl(SBL)[0], {"code": "00679B", "date": "2026-12-23", "bal": 77763, "prev": 78686})
        self.assertEqual(extras.parse_index(INDEX)[-1], ["2026-12-24", 37460.48, 38215.63, 37460.48, 38040.02])


    def test_quarterly(self):
        eps, ratio = extras.parse_eps(EPS), extras.parse_ratio(RATIO)
        self.assertEqual(eps[("2330", "2026Q3")], {"rev": 3898726974, "op": 2302013957, "net": 2042923054, "eps": 78.75})
        self.assertEqual(eps[("2881", "2026Q3")]["op"], None)          # 金融業沒有營業利益
        self.assertEqual(ratio, {("2330", "2026Q3"): [66.79, 59.05, 52.40]})

    def test_meetings_and_news(self):
        self.assertEqual(extras.parse_agm(AGM), [
            {"code": "6488", "name": "環球晶", "date": "2026-12-21", "type": "臨時會", "elect": False},
            {"code": "1259", "name": "安心", "date": "2027-05-22", "type": "常會", "elect": True}])
        self.assertEqual(extras.parse_news(NEWS)[:1], [{"code": "6177", "name": "達麗", "date": "2026-12-23", "time": "06:35", "title": "代海外子公司公告 取得商辦"}])
        self.assertEqual(extras.parse_pay(NEWS), [{"code": "7631", "date": "2026-12-30", "pay": "2027-01-22"}])      # 代子公司的、沒寫日期的都不算
        for bad in ("115/12/30", "115/01/22", "117/01/22"):          # 發放日不在除息之後、或晚太多，是寫錯了
            self.assertEqual(extras.parse_pay(NEWS.replace("116/01/22", bad)), [])
        self.assertEqual(extras._plain("代&#12070;公司（昆&#12077;）A&amp;B"), "代子公司（昆山）A&B")


class RunTest(unittest.TestCase):
    def test_run_is_idempotent_and_survives_failures(self):
        urls = {extras.SOURCES[k]["url"]: v for k, v in FILES.items()}

        def dl(url):
            if url not in urls:
                raise RuntimeError("boom")
            return urls[url]

        with tempfile.TemporaryDirectory() as tmp:
            for _ in range(2):
                st = Store(Path(tmp))
                for code in ("1101", "2330", "1815"):
                    st.put_bar({"code": code, "name": code, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1000}, "2026-12-23", "TWSE")
                status = extras.run(st, dl, date(2026, 12, 24))
                st.save_all()
            read = lambda p: json.loads((Path(tmp) / p).read_text(encoding="utf-8"))  # noqa: E731
            self.assertFalse(status["rev_tpex"]["ok"])
            self.assertTrue(status["holders"]["ok"])
            self.assertEqual(read("daily/1101.json")["val"], [["2026-12-24", 69.29, 3.3, 0.78]])
            self.assertEqual(read("daily/2330.json")["holders"], [["2026-12-18", 86.81, 84.08, 6.42, 3397562]])
            self.assertFalse((Path(tmp) / "daily/9955.json").exists())   # 沒有日 K 的股票不建檔
            self.assertEqual(len(read("events.json")["exdiv"]), 3)
            self.assertEqual(read("daily/2330.json")["fin"], [["2026Q3", 3898726974, 2302013957, 2042923054, 78.75, 66.79, 59.05, 52.4]])
            self.assertEqual([e["code"] for e in read("events.json")["agm"]], ["1259"])   # 開過的不留
            self.assertEqual(len(read("news.json")), 4)
            self.assertEqual(read("events.json")["pay"], [{"code": "7631", "date": "2026-12-30", "pay": "2027-01-22"}])
            self.assertEqual(read("brokers.json")[0]["code"], "1815")
            self.assertEqual(len(read("index.json")), 2)
            snap = {s["code"]: s for s in Store(Path(tmp)).build_snapshot()}
            self.assertEqual((snap["2330"]["industry"], snap["2330"]["mcap"]), ("半導體業", 259.3))


class EnrichTest(unittest.TestCase):
    def test_fields(self):
        s = full_snapshot()
        self.assertEqual((s["chg5"], s["up_streak"], s["new_high60"]), (round((134.5 / 132 - 1) * 100, 2), 70, True))
        self.assertEqual((s["short_ratio"], s["margin_cap"], s["insti_pct"], s["insti_streak"]), (round(300 / 1069 * 100, 2), 21.38, 1.2, 70))
        self.assertEqual((s["big1000_chg"], s["retail_chg"], s["holders_chg"]), (0.5, -0.5, -1.0))
        self.assertEqual((s["rev"], s["rev_yoy"], s["mcap"], s["pe"]), (50.35, 6.87, 6.7, 20.0))
        self.assertEqual((s["exdiv_date"], s["disposal"]), ("2026-12-29", True))
        self.assertEqual((s["eps_ttm"], s["roe"], s["eps_ytd"], s["gm"], s["fin_q"]), (6.72, 10.0, 15.0, 20.48, "2026Q3"))   # 134.5 ÷ 20
        # 單季 = 累計相減：環球晶第 3 季官方是 3.13 元、毛利率 20.0%；年增 15 ÷ 12
        self.assertEqual((s["eps_q"], s["gm_q"], s["eps_yoy"]), (3.13, 19.99, 25.0))

    def test_margin_not_published_yet(self):
        """當天融資還沒公布：用前一個交易日的數字並標日期，隔兩天以上就當沒有。"""
        b = bars()
        doc = {"code": "2330", "name": "x", "market": "TWSE", "bars": b, "insti": [],
               "margin": [[x[0], 1000 + i, 999 + i, 300, 299] for i, x in enumerate(b)]}
        full = enrich.extend(doc, snapshot_for(doc), {}, {})
        self.assertNotIn("margin_date", full)
        doc["margin"].pop()
        s = enrich.extend(doc, snapshot_for(doc), {}, {})
        self.assertEqual((s["margin_date"], s["margin"], s["margin_chg"], s["margin_chg_5d"]), (b[-2][0], full["margin"] - 1, 1, 5))
        self.assertAlmostEqual(s["margin_pct_20d"], round(20 / (s["margin"] - 20) * 100, 2))
        doc["margin"].pop()
        self.assertIsNone(snapshot_for(doc)["margin"])

    def test_margin_gap(self):
        """缺一天融資檔：有官方前日餘額就補回來，沒有的話 5 日增減改用再前一天。"""
        doc = {"bars": [["d1"], ["d2"], ["d3"]], "margin": [["d1", 10, 9, 1, 1], ["d3", 14, 12, 3, 2]]}
        _fill_margin_gaps(doc)
        self.assertEqual(doc["margin"][1], ["d2", 12, None, 2, None])
        days = [f"d{i}" for i in range(10)]
        self.assertEqual(enrich.nearest({"d4": 1, "d3": 2}, days, 5), 1)
        self.assertEqual(enrich.nearest({"d3": 2}, days, 5), 2)
        self.assertIsNone(enrich.nearest({"d0": 2}, days, 5))

    def test_market(self):
        def doc(code, mk, step):
            b = bars(5, 100, step)
            return {"code": code, "market": mk, "bars": b, "insti": [], "margin": [[x[0], 10, 10, 1, 1] for x in b]}

        docs = [doc("1101", "TWSE", 1), doc("6488", "TPEx", -1), doc("0050", "TWSE", 1)]
        docs[0]["margin"].pop()   # 最後一天上市融資沒有齊
        docs[2]["margin"].pop()
        m = enrich.build_market(docs, {"1101": {"ind": "水泥工業"}, "6488": {"ind": "半導體業"}}, {"TWSE": [bars(5)[1][0]]}, [])
        c = {k: i for i, k in enumerate(m["columns"])}
        self.assertEqual([m["days"][-1][c[k]] for k in ("up", "down", "flat")], [1, 1, 0])   # ETF 不算家數
        self.assertIsNone(m["days"][1][c["value"]])     # 上市缺檔的那天不給合計
        self.assertIsNone(m["days"][-1][c["margin"]])
        self.assertEqual(m["days"][2][c["margin"]], 30)
        self.assertEqual(sorted(m["industries"]), ["半導體業", "水泥工業"])
        self.assertGreater(m["industries"]["水泥工業"]["line"][-1][0], 100)


if __name__ == "__main__":
    unittest.main()
