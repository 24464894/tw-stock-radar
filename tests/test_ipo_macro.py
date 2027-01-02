"""新股上市 (fetcher/ipo.py) 和總經公布日 (fetcher/macro.py)。

上市的兩份 CSV 是 2027-01-02 在官方網址看到的欄位和幾家公司；上櫃的欄名照 data.gov.tw 11394 寫的，內容是編的。
"""

import json
import tempfile
import unittest
from datetime import date
from pathlib import Path

from fetcher import extras, ipo, macro

TODAY = date(2027, 1, 2)
TWSE = ("索引,公司代號,公司簡稱,申請日期,董事長,申請時股本(仟元),上市審議委員會審議日期,交易所董事會通過上市日期,上市契約報請主管機關備查(主管機關核准)日期,股票上市買賣日期,承銷商,承銷價,備註\n"
        '"6","7853","政美應用","1151124","略","482435","","","","","元大","","科技事業"\n'
        '"9","7729","仲恩生醫","1150902","略","806822","1151028","1151124","1151202","","台中銀","","科技事業"\n'
        '"12","8908","欣雄","1150727","略","3153327","","1150915","1150924","1151016","第一金","","櫃轉市"\n'
        '"18","7867","特力屋","1150429","略","960000","1150609","1150721","1150730","1151030","福邦","44.06",""\n'
        '"40","7812","稜研科技*-創","1150525","略","1","1150630","1150721","1150730","1151222","台新","60.0","創新板，採無面額發行"\n'
        '"50","1111","撤件公司","1151001","略","1","","","","","元大","","自行撤回申請"\n'
        '"60","2222","很久以前","1120101","略","1","","","","","元大","",""\n'
        '"61","7867","特力屋","1100101","略","960000","","","","","福邦","",""\n')
TPEX = ("申請日期,股票代號,公司名稱,董事長,申請時股本,上櫃審議委員會審議日期,櫃買董事會通過上櫃日期,櫃買同意上櫃契約日期或證期局核准上櫃契約日期,股票上櫃買賣日期,主辦承銷商,承銷價,備註\n"
        '"115/09/01","3595","山太士","略","1","115/10/20","115/11/19","115/12/01","116/01/20","永豐金證券","252",""\n')
EMERGING = "出表日期,公司代號,公司名稱,公司簡稱,產業別,成立日期,上市日期\n\"1160101\",\"7548\",\"偉喬\",\"偉喬生醫\",\"22\",\"20130320\",\"20261208\"\n\"1160101\",\"7745\",\"紅陽\",\"紅陽\",\"36\",\"20000726\",\"20260105\"\n"
FILES = {"ipo_twse": TWSE, "ipo_twse_ky": TWSE.splitlines()[0] + "\n", "ipo_tpex": TPEX, "emerging": EMERGING}


class Ipo(unittest.TestCase):
    def run_update(self, where, files):
        def fetch(key, parser):
            try:
                return parser(files[key])
            except Exception:  # noqa: BLE001 跟 extras.run 一樣：失敗就是 None
                return None
        ipo.update(Path(where), fetch, extras.INDUSTRY, TODAY)
        path = Path(where) / "ipo.json"
        return json.loads(path.read_text("utf-8")) if path.exists() else None

    def test_steps_dates_and_boards(self):
        with tempfile.TemporaryDirectory() as d:
            doc = self.run_update(d, FILES)
        by = {e["code"]: e for e in doc["list"]}
        self.assertEqual(sorted(by), ["3595", "7729", "7812", "7853", "7867", "8908"], "撤件的、申請太久的不列")
        self.assertEqual([by[c]["step"] for c in ("7853", "7729", "3595")], [1, 4, 4])
        self.assertEqual((by["3595"]["m"], by["3595"]["list"], by["3595"]["price"], by["3595"]["uw"]), ("TPEx", "2027-01-20", 252.0, "永豐金"))
        self.assertEqual((by["8908"]["move"], by["8908"]["price"]), (1, None))
        self.assertEqual((by["7812"]["board"], by["7867"]["board"]), ("innov", ""))
        self.assertEqual((by["7867"]["apply"], by["7867"]["price"]), ("2026-04-29", 44.06), "同一家申請過兩次，留最新的")
        self.assertEqual(doc["emerging"], [{"code": "7548", "name": "偉喬生醫", "ind": "生技醫療業", "date": "2026-12-08"}])

    def test_a_failed_source_keeps_what_we_had(self):
        with tempfile.TemporaryDirectory() as d:
            first = self.run_update(d, FILES)
            again = self.run_update(d, {k: v for k, v in FILES.items() if k != "ipo_tpex"} | {"emerging": "<html>維護中</html>"})
            self.assertEqual(again, first, "沒抓到的沿用上一次")
            self.assertEqual(self.run_update(d, {}), first, "全部失敗就不動")
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(self.run_update(d, {}), "從來沒抓到過就不寫空檔案")

    def test_nightly_job_goes_on_without_them(self):
        """這兩項壞掉，不會擋住其他資料"""
        from unittest import mock
        from fetcher.store import Store

        def download(url):
            raise RuntimeError("連不到")
        with tempfile.TemporaryDirectory() as d, mock.patch.object(ipo, "update", side_effect=ValueError("壞了")):
            (Path(d) / "daily").mkdir()
            status = extras.run(Store(Path(d)), download, TODAY)
            self.assertFalse(status["macro_bea"]["ok"])
            self.assertTrue((Path(d) / "macro.json").exists(), "連不到官方也有整年的日期")
            self.assertTrue((Path(d) / "events.json").exists())


class Macro(unittest.TestCase):
    def test_the_year_is_complete(self):
        rows = macro.build()["rows"]
        self.assertEqual([r for r in rows if date.fromisoformat(r["d"]).weekday() > 4], [], "官方不會在週末公布，抄錯了")
        n = {k: sum(r["id"] == k for r in rows) for k in {*macro.TAIWAN, *macro.US}}
        self.assertEqual({k: v for k, v in n.items() if v % 12}, {"tw_gdp_adv": 4, "tw_gdp": 4, "tw_cbc": 4, "us_fomc": 7})
        for k in n:
            p = [r["p"] for r in rows if r["id"] == k and r["p"] and len(r["p"]) == 7]
            self.assertEqual(p, sorted(p), k)
            self.assertTrue(k == "us_gdp" or len(p) == len(set(p)), k)
        self.assertEqual([(r["d"], r["p"]) for r in rows if r["id"] == "tw_light"][:3], [("2027-01-28", "2026-12"), ("2027-03-08", "2027-01"), ("2027-03-26", "2027-02")], "春節那個月延到三月初")

    def test_us_times_become_taiwan_times(self):
        by = {(r["id"], r["p"] or r["d"]): (r["d"], r["t"]) for r in macro.build()["rows"]}
        self.assertEqual(by["us_cpi", "2026-12"], ("2027-01-13", "21:30"), "冬天差 13 小時")
        self.assertEqual(by["us_cpi", "2027-03"], ("2027-04-13", "20:30"), "夏令時間差 12 小時")
        self.assertEqual(by["us_fomc", "2027-01-28"], ("2027-01-28", "03:00"), "下午兩點公布，台灣是隔天凌晨")

    def test_latest_dates_are_not_called_exact(self):
        rows = macro.build()["rows"]
        self.assertEqual({r["id"] for r in rows if r.get("by")}, {"tw_pmi", "tw_gdp"})
        self.assertEqual(sum(1 for r in rows if r["id"] == "tw_pmi" and not r.get("by")), 1)

    def test_official_changes_are_followed_only_when_clear(self):
        plan = [d for d, _ in macro.US["us_pce"][1]]
        as_utc = lambda days: {"release_dates": [f"{d}T13:30:00+00:00" for d in days]}  # noqa: E731
        moved = ["2026-12-23", "2027-02-10", *plan[1:]]             # 一月那次延到 2/10
        bea = macro.parse_bea(json.dumps({"Personal Income and Outlays": as_utc(moved), "Gross Domestic Product": as_utc(plan[:5])}))
        pick = lambda doc, k: [r["d"] for r in doc["rows"] if r["id"] == k]  # noqa: E731
        now, before = macro.build(bea), macro.build()
        self.assertEqual(pick(now, "us_pce")[0], "2027-02-10")
        self.assertEqual(pick(now, "us_pce")[1:], pick(before, "us_pce")[1:])
        self.assertEqual(pick(now, "us_gdp"), pick(before, "us_gdp"), "次數不一樣就不敢猜是哪一期")


if __name__ == "__main__":
    unittest.main()
