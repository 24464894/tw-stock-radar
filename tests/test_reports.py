"""季報和月營收：只增不改的紀錄、單季和年增、太舊不算。"""

import unittest

from fetcher import bundle, reports

Q3 = ["2026Q3", 1000, 1, 1, 9.0, 30.0, 20.0, 10.0]


class ReportsTest(unittest.TestCase):
    def test_log_keeps_every_version(self):
        doc = {"fin": [Q3], "rev": [["2026-11", 5, 1.0, 2.0, 3.0]]}      # 以前存的，還沒有日期
        self.assertEqual(reports.fin_log(doc), [["2026-12-24", "2026Q3", 1000, 9.0, 30.0, 20.0, 10.0]])
        reports.put_fin(doc, Q3, "2026-12-28")                            # 一樣的數字不加新的一列
        self.assertEqual(len(doc["fin_log"]), 1)
        fixed = ["2026Q3", 1000, 1, 1, 8.5, 30.0, 20.0, 10.0]
        reports.put_fin(doc, fixed, "2027-01-05")                         # 公司更正：舊的留著，新的記日期
        reports.put_fin(doc, fixed, "2027-01-06")
        self.assertEqual([(r[0], r[3]) for r in doc["fin_log"]], [("2026-12-24", 9.0), ("2027-01-05", 8.5)])
        reports.put_fin(doc, ["2026Q4", 1500, 1, 1, 12.0, None, None, None], "2027-03-10")
        reports.put_fin(doc, ["2026Q4", 1500, 1, 1, 12.0, 31.0, 1.0, 1.0], "2027-03-10")   # 同一天重跑，只留最後一次
        self.assertEqual([(r[0], r[1], r[4]) for r in doc["fin_log"][2:]], [("2027-03-10", "2026Q4", 31.0)])
        reports.put_rev(doc, ["2026-11", 5, 1.0, 2.0, 3.0], "2026-12-28")
        reports.put_rev(doc, ["2026-12", 6, 1.0, 4.0, 3.1], "2027-01-08")
        self.assertEqual(doc["rev_log"], [["2026-12-24", "2026-11", 2.0, 3.0], ["2027-01-08", "2026-12", 4.0, 3.1]])

    def test_latest(self):
        s = reports.latest([Q3], "2026-12-24")
        self.assertEqual(s, {"fin_q": "2026Q3", "eps_ytd": 9.0, "gm": 30.0, "om": 20.0, "nm": 10.0})   # 只有一季：不硬算單季和年增
        q2, ago = ["2026Q2", 600, 1, 1, 5.0, 28.0, 1, 1], ["2025Q3", 900, 1, 1, 6.0, 1, 1, 1]
        s = reports.latest([ago, q2, Q3], "2026-12-24")
        self.assertEqual((s["eps_q"], s["gm_q"], s["eps_yoy"]), (4.0, 33.0, 50.0))    # (1000×30 − 600×28) ÷ 400
        s = reports.latest([["2026Q1", 100, 1, 1, 1.5, 22.0, 1, 1]], "2026-05-20")
        self.assertEqual((s["eps_q"], s["gm_q"]), (1.5, 22.0))                          # 第 1 季本身就是單季
        bank = [["2026Q2", 600, None, 1, 5.0, None, None, None], ["2026Q3", 900, None, 1, 7.0, None, None, None]]
        s = reports.latest(bank, "2026-12-24")
        self.assertEqual((s["gm"], s["eps_q"], "gm_q" in s), (None, 2.0, False))         # 金融業：沒有就是沒有，不是 0
        loss = ["2025Q3", 900, 1, 1, -1.0, 1, 1, 1]
        self.assertNotIn("eps_yoy", reports.latest([loss, Q3], "2026-12-24"))
        self.assertEqual(reports.latest([Q3], "2027-05-31")["fin_q"], "2026Q3")
        self.assertEqual(reports.latest([Q3], "2027-06-01"), {})                         # 太久沒有新季報
        self.assertEqual([reports.rev_fresh("2026-11", d) for d in ("2027-01-31", "2027-02-01")], [True, False])

    def test_bundle_carries_logs(self):
        doc = {"code": "1", "name": "a", "market": "TWSE", "bars": [["2026-12-24", 1, 1, 1, 1, 1]], "fin": [Q3]}
        p = bundle.pack_stock(doc, {"2026-12-24": 0})
        self.assertEqual(p["q"], [["2026-12-24", "2026Q3", 1000, 9.0, 30.0, 20.0, 10.0]])
        self.assertNotIn("r", p)


if __name__ == "__main__":
    unittest.main()
