"""用假的官方 CSV 測試解析與整個抓資料流程 (不連網)。

注意：這些 CSV 的欄位是照 data.gov.tw 上公告的欄位清單做的，不是真的下載檔。
"""

import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from fetcher import fetch_daily, parse
from fetcher.sources import SOURCES

FIX = Path(__file__).parent / "fixtures"


def fixture(name):
    return (FIX / name).read_text(encoding="utf-8")


class ParseTests(unittest.TestCase):
    def test_twse_quotes(self):
        rows = parse.parse_twse_quotes(fixture("twse_quotes.csv"))
        self.assertEqual([r["code"] for r in rows], ["0050", "2330"])  # 權證、沒成交被排除
        tsmc = rows[1]
        self.assertEqual((tsmc["open"], tsmc["close"], tsmc["volume"]), (1100.0, 1105.0, 25_000_000))
        self.assertIsNone(tsmc["date"])
        self.assertEqual(tsmc["change"], 5.0)

    def test_separate_sign_column(self):
        text = "證券代號,證券名稱,成交股數,開盤價,最高價,最低價,收盤價,漲跌(+/-),漲跌價差\n2330,台積電,1000,10,10,9,9,-,1.00\n"
        self.assertEqual(parse.parse_twse_quotes(text)[0]["change"], -1.0)

    def test_tpex_quotes_with_title_row_and_roc_date(self):
        rows = parse.parse_tpex_quotes(fixture("tpex_quotes.csv"))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["date"], date(2026, 12, 23))
        self.assertEqual(rows[0]["volume"], 1_234_000)

    def test_margin(self):
        r = parse.parse_twse_margin(fixture("twse_margin.csv"))[0]
        self.assertEqual((r["margin_prev"], r["margin"], r["short"]), (20000, 20190, 1030))
        t = parse.parse_tpex_margin(fixture("tpex_margin.csv"))[0]
        self.assertEqual((t["margin_prev"], t["margin"], t["short_prev"], t["short"]), (5000, 5100, 400, 410))

    def test_tpex_insti(self):
        r = parse.parse_tpex_insti(fixture("tpex_insti.csv"))[0]
        self.assertEqual((r["foreign"], r["trust"], r["dealer"], r["total"]), (200000, 100000, -10000, 290000))

    def test_dates(self):
        self.assertEqual(parse.parse_date("115/12/23"), date(2026, 12, 23))
        self.assertEqual(parse.parse_date("20261223"), date(2026, 12, 23))
        self.assertEqual(parse.parse_date("2026-12-23"), date(2026, 12, 23))
        self.assertEqual(parse.parse_date('="1151223"'), date(2026, 12, 23))


class PipelineTests(unittest.TestCase):
    def _fake_download(self, files):
        by_url = {SOURCES[k]["url"]: v for k, v in files.items()}
        return lambda url, **kw: by_url[url]

    def test_full_run_and_idempotent(self):
        files = {
            "twse_quotes": fixture("twse_quotes.csv"),
            "tpex_quotes": fixture("tpex_quotes.csv"),
            "twse_margin": fixture("twse_margin.csv"),
            "tpex_margin": fixture("tpex_margin.csv"),
            "tpex_insti": fixture("tpex_insti.csv"),
        }
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(fetch_daily, "download", self._fake_download(files)), \
                mock.patch.object(fetch_daily.extras, "SOURCES", {}), mock.patch.object(fetch_daily.extras, "run", lambda *a: {}):
            d = Path(tmp)
            fetch_daily.main(["--data-dir", tmp])
            fetch_daily.main(["--data-dir", tmp])  # 重跑同一天不應該重複
            tsmc = json.loads((d / "daily" / "2330.json").read_text(encoding="utf-8"))
            self.assertEqual(tsmc["bars"], [["2026-12-23", 1100.0, 1110.0, 1095.0, 1105.0, 25000, 5.0]])
            self.assertEqual(tsmc["market"], "TWSE")
            self.assertEqual(tsmc["margin"], [["2026-12-23", 20190, 20000, 1030, 1000]])
            self.assertEqual(tsmc["insti"], [])
            gw = json.loads((d / "daily" / "6488.json").read_text(encoding="utf-8"))
            self.assertEqual(gw["insti"], [["2026-12-23", 200, 100, -10, 290]])  # 股 → 張
            snap = json.loads((d / "snapshot.json").read_text(encoding="utf-8"))
            self.assertEqual(snap["date"], "2026-12-23")
            by_code = {s["code"]: s for s in snap["stocks"]}
            self.assertEqual(set(by_code), {"0050", "2330", "6488", "8069"})
            self.assertEqual(by_code["6488"]["trust"], 100)
            self.assertEqual(by_code["6488"]["margin_chg"], 100)
            self.assertIsNone(by_code["2330"]["trust"])
            self.assertEqual(by_code["2330"]["chg_pct"], 0.45)  # 5 / 1100，第一天就有漲跌幅
            self.assertEqual(by_code["8069"]["chg_pct"], -0.79)  # 上櫃 -2 / 252
            meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
            self.assertFalse(meta["demo"])
            self.assertTrue(all(s["ok"] for s in meta["last_run"].values()))

    def test_one_source_failing_does_not_stop_others(self):
        files = {"tpex_quotes": fixture("tpex_quotes.csv")}

        def dl(url, **kw):
            for k, v in files.items():
                if SOURCES[k]["url"] == url:
                    return v
            raise RuntimeError("boom")

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(fetch_daily, "download", dl):
            fetch_daily.main(["--data-dir", tmp])
            meta = json.loads((Path(tmp) / "meta.json").read_text(encoding="utf-8"))
            self.assertFalse(meta["last_run"]["twse_quotes"]["ok"])
            self.assertEqual(meta["stock_count"], 2)

    def test_stale_margin_is_skipped(self):
        """沒有日期欄位的融資融券檔，如果跟上一個交易日一模一樣，就不記成新的一天。"""
        from fetcher.store import Store

        with tempfile.TemporaryDirectory() as tmp:
            st = Store(Path(tmp))
            rows = []
            for i in range(30):
                code = f"{1100 + i}"
                st.put_bar({"code": code, "name": "x", "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1000}, "2026-12-22", "TWSE")
                r = {"code": code, "margin": 10 + i, "margin_prev": 9, "short": 1, "short_prev": 1}
                st.put_margin(r, "2026-12-22")
                rows.append(r)
            self.assertTrue(st.looks_stale_margin(rows, "2026-12-23"))
            fresh = [dict(r, margin=r["margin"] + 1, margin_prev=r["margin"]) for r in rows]
            self.assertFalse(st.looks_stale_margin(fresh, "2026-12-23"))


if __name__ == "__main__":
    unittest.main()
