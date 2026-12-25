"""補歷史 (fetcher/backfill.py)、價格基準改變、除權息當天的測試。不連網，用假的存檔。"""

import hashlib
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fetcher import backfill, enrich, fetch_daily, parse
from fetcher import indicators as ind
from fetcher.sources import SOURCES
from fetcher.store import Store, _mark_not_comparable, snapshot_for

ROOT = Path(__file__).resolve().parent.parent


def write_archive(root: Path, kind: str, day: str, fields: list, rows: dict, **override):
    doc = {"kind": kind, "license": "open", "source": backfill.OPEN_SOURCES[kind], "trade_date": day, "fields": fields, "rows": rows}
    doc["checksum"] = backfill._digest({"rows": rows, "source": doc["source"], "license": "open"})
    doc.update(override)
    p = root / "data" / "official" / kind / f"{day}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(doc), encoding="utf-8")


PRICE = ["open", "high", "low", "close", "volume_shares"]
MARGIN = ["margin_balance_lots", "short_balance_lots"]
INST = ["foreign_net", "trust_net", "dealer_net", "total_net"]


def raw_twse(day_roc, close, change, code="2330", name="台積電"):
    return [{"Date": day_roc, "Code": code, "Name": name, "TradeVolume": "5000", "OpeningPrice": str(close), "HighestPrice": str(close),
             "LowestPrice": str(close), "ClosingPrice": str(close), "Change": str(change)}]


class BackfillTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.data, self.arc, self.raw = self.tmp / "data", self.tmp / "arc", self.tmp / "raw"
        # 我們自己已經有 12-23
        st = Store(self.data)
        st.put_bar({"code": "2330", "name": "台積電", "open": 13, "high": 13, "low": 13, "close": 13, "change": 1, "volume": 9000}, "2026-12-23", "TWSE")
        st.put_bar({"code": "6488", "name": "環球晶", "open": 50, "high": 50, "low": 50, "close": 50, "change": 0, "volume": 1000}, "2026-12-23", "TPEx")
        st.save_all()
        for day, px in (("2026-12-18", "10"), ("2026-12-21", "11"), ("2026-12-23", "99")):
            write_archive(self.arc, "price_twse", day, PRICE, {"2330": [px, px, px, px, 2_000_000], "030001": [px] * 4 + [1], "9999": [px] * 4 + [1000]})
        for day in ("2026-12-18", "2026-12-21", "2026-12-22"):
            write_archive(self.arc, "price_tpex", day, PRICE, {"6488": ["50", "51", "49", "50", 3_000_000]})
            write_archive(self.arc, "inst_tpex", day, INST, {"6488": [1000, 2000, -3000, 0]})
            write_archive(self.arc, "margin_tpex", day, MARGIN, {"6488": [int(day[-2:]), 1]})
        # 主要存檔缺 12-22 上市，用官方原始檔補
        blob = json.dumps(raw_twse("1151222", 12, "1.0000")).encode()
        p = self.raw / "snapshots" / "2026-12-22" / "TWSE-STOCK_DAY_ALL" / f"{hashlib.sha256(blob).hexdigest()}.json"
        p.parent.mkdir(parents=True)
        p.write_bytes(blob)

    def load(self, code):
        return json.loads((self.data / "daily" / f"{code}.json").read_text(encoding="utf-8"))

    def test_fill_and_keep_own_data(self):
        info = backfill.run(self.data, self.arc, self.raw)
        tsmc = self.load("2330")
        self.assertEqual([b[0] for b in tsmc["bars"]], ["2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"])
        self.assertEqual(tsmc["bars"][-1][4], 13)  # 自己抓的不被存檔的 99 蓋掉
        self.assertEqual(tsmc["bars"][0], ["2026-12-18", 10.0, 10.0, 10.0, 10.0, 2000])
        self.assertEqual(tsmc["bars"][2][6], 1.0)
        self.assertFalse((self.data / "daily" / "030001.json").exists())  # 權證不收
        self.assertEqual(info["codes_skipped"], ["9999"])  # 沒有名稱、最近也沒交易的不收
        self.assertEqual(info["gaps"], {"TWSE": [], "TPEx": ["2026-12-23"]})
        gw = self.load("6488")
        self.assertEqual(gw["insti"][0], ["2026-12-18", 1, 2, -3, 0])
        self.assertEqual(gw["margin"], [["2026-12-18", 18, None, 1, None], ["2026-12-21", 21, 18, 1, 1], ["2026-12-22", 22, 21, 1, 1]])

    def test_run_twice_is_same(self):
        backfill.run(self.data, self.arc, self.raw)
        first = self.load("2330"), self.load("6488")
        backfill.run(self.data, self.arc, self.raw)
        self.assertEqual(first, (self.load("2330"), self.load("6488")))

    def test_longer_official_archive(self):
        """存得比較久、但沒有 checksum 的上市存檔：格式要跟官方 OpenAPI 一模一樣才收。"""
        long = self.tmp / "long"
        folder = long / "data" / "STOCK_DAY_ALL"
        folder.mkdir(parents=True)

        def save(day, close, change="0.5000", roc=None):
            y, m, d = day.split("-")
            vals = [roc or f"{int(y) - 1911}{m}{d}", "2330", "台積電", "7000", "70000", close, close, close, close, change, "3"]
            (folder / f"{day}.json").write_text(json.dumps([dict(zip(backfill.TWSE_KEYS, vals))]), encoding="utf-8")

        save("2026-12-16", "8.00")
        save("2026-12-17", "9.00", "+1.00")       # 從證交所網頁抓的寫法，不收
        save("2026-12-23", "77.00")               # 自己已經有的日子
        save("2026-01-05", "5.00")                # 比 TWSE_FROM 早，中間缺太多天
        info = backfill.run(self.data, self.arc, self.raw, twse_long=long)
        self.assertEqual([(b[0], b[4]) for b in self.load("2330")["bars"]][:2], [("2026-12-16", 8.0), ("2026-12-18", 10.0)])
        self.assertEqual(self.load("2330")["bars"][-1][4], 13)
        self.assertEqual(info["since"], {"TWSE": "2026-12-16", "TPEx": "2026-12-18"})
        self.assertEqual(info["gaps"]["TPEx"], ["2026-12-23"])   # 上櫃還沒開始的 12-16 不算缺
        save("2026-12-15", "8.00", roc="1151214")
        with self.assertRaises(ValueError):
            backfill.run(self.data, self.arc, twse_long=long)

    def test_unknown_margin_stays_unknown(self):
        """重跑不能把「前日餘額不知道」改成 0。"""
        st = Store(self.data)
        st.put_margin({"code": "2330", "margin": 300, "margin_prev": None, "short": 5, "short_prev": None}, "2026-12-23")
        st.save_all()
        backfill.run(self.data, self.arc, self.raw)
        self.assertEqual(self.load("2330")["margin"], [["2026-12-23", 300, None, 5, None]])

    def test_market_starts_when_both_markets_do(self):
        twse = [[f"2026-07-{d:02d}", 10, 10, 10, 10, 1, 0.0] for d in range(1, 11)]
        docs = [{"code": "2330", "name": "a", "market": "TWSE", "bars": twse}, {"code": "6488", "name": "b", "market": "TPEx", "bars": twse[6:]}]
        rows = enrich.build_market(docs, {}, {}, [])["days"]
        self.assertEqual([r[0] for r in rows], ["2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10"])
        self.assertEqual(rows[0][3], 2)

    def test_reject_tampered_or_not_open(self):
        good = {"2330": ["1", "1", "1", "1", 1]}
        write_archive(self.arc, "price_twse", "2026-12-17", PRICE, good, checksum="0" * 64)
        with self.assertRaises(ValueError):
            backfill.run(self.data, self.arc)
        write_archive(self.arc, "price_twse", "2026-12-17", PRICE, good, license="personal")
        with self.assertRaises(ValueError):
            backfill.run(self.data, self.arc)

    def test_meta_survives_daily_update(self):
        with mock.patch("builtins.print"):
            backfill.main(["--data-dir", str(self.data), "--archive", str(self.arc), "--raw", str(self.raw)])
            fetch_daily.write_outputs(self.data, {})
        meta = json.loads((self.data / "meta.json").read_text(encoding="utf-8"))
        self.assertEqual(meta["backfill"]["first_date"], "2026-12-18")
        self.assertEqual(meta["latest_trading_date"], "2026-12-23")


class BreakTests(unittest.TestCase):
    def bars(self, split=True):
        out = [[f"2026-10-{i + 1:02d}", 100, 101, 99, 100 + i % 3, 10] for i in range(25)]
        k = 4 if split else 1
        out += [[f"2026-11-{i + 1:02d}", 100 / k, 101 / k, 99 / k, (100 + i % 3) / k, 10] for i in range(22)]
        return out

    def test_last_break(self):
        self.assertEqual(ind.last_break(self.bars()), 25)
        self.assertEqual(ind.last_break(self.bars(split=False)), 0)
        # 官方漲跌說明是真的大漲（新上市沒有漲跌幅限制），不是基準改變
        self.assertEqual(ind.last_break([["a", 1, 1, 1, 100, 1], ["b", 1, 1, 1, 180, 1, 80.0]]), 0)

    def test_snapshot_restarts_after_split(self):
        s = snapshot_for({"code": "X", "name": "x", "market": "TWSE", "bars": self.bars(), "insti": [], "margin": []})
        self.assertEqual((s["since"], s["days"]), ("2026-11-01", 47))
        self.assertLess(s["ma20"], 26)
        self.assertIsNone(s["ma60"])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_js_segments_match_python(self):
        bars = self.bars()
        js = f"""
        import * as I from '{(ROOT / 'site/js/indicators.js').as_uri()}';
        const b = {json.dumps(bars)}, seg = I.segmentStarts(b), col = i => b.map(x => x[i]);
        const [k, d] = I.bySegment(seg, (h, l, c) => I.kd(h, l, c), col(2), col(3), col(4));
        const ma = I.bySegment(seg, c => I.sma(c, 20), col(4));
        console.log(JSON.stringify({{seg, n: [k.length, d.length, ma.length], k: k.at(-1), ma: ma.at(-1), first: ma[25]}}));"""
        out = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
        s = snapshot_for({"code": "X", "name": "x", "market": "TWSE", "bars": bars, "insti": [], "margin": []})
        self.assertEqual((out["seg"], out["n"], out["first"]), ([0, 25], [47, 47, 47], None))
        self.assertAlmostEqual(out["ma"], s["ma20"], places=2)
        self.assertAlmostEqual(out["k"], s["k"], places=2)


class ChangeTests(unittest.TestCase):
    def test_ex_dividend_zero_change_is_unknown(self):
        bars = [["2026-12-01", 1, 1, 1, 50, 1, 0.5], ["2026-12-02", 1, 1, 1, 48, 1, 0.0], ["2026-12-03", 1, 1, 1, 48, 1, 0.0]]
        _mark_not_comparable(bars, [])
        self.assertEqual([b[6] for b in bars], [0.5, None, 0.0])
        s = snapshot_for({"code": "X", "name": "x", "market": "TWSE", "bars": bars[:2], "insti": [], "margin": []})
        self.assertIsNone(s["chg_pct"])

    def test_missing_day_keeps_official_flat(self):
        bars = [["2026-11-05", 1, 1, 1, 50, 1, 0.5], ["2026-11-09", 1, 1, 1, 48, 1, 0.0]]
        _mark_not_comparable(bars, ["2026-11-06"])
        self.assertEqual(bars[1][6], 0.0)

    def test_blank_margin_means_zero(self):
        row = parse.parse_twse_margin("股票代號,股票名稱,融資前日餘額,融資今日餘額,融券前日餘額,融券今日餘額\n1626,艾美特,1187,1160,,\n")[0]
        self.assertEqual((row["margin"], row["short"], row["short_prev"]), (1160, 0, 0))


class NightlyTests(unittest.TestCase):
    def test_slower_market_is_stored_under_its_own_date(self):
        """上市檔案還停在前一天時，要存成前一天，不能整份丟掉。"""
        files = {
            "twse_quotes": "日期,證券代號,證券名稱,成交股數,開盤價,最高價,最低價,收盤價,漲跌價差\n1151222,2330,台積電,1000,10,10,9,9,-1\n",
            "tpex_quotes": "資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數\n1151223,6488,環球晶,50,1,49,50,49,2000\n",
        }
        urls = {SOURCES[k]["url"]: v for k, v in files.items()}

        def dl(url, **kw):
            if url not in urls:
                raise RuntimeError("x")
            return urls[url]

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(fetch_daily, "download", dl), mock.patch("builtins.print"):
            fetch_daily.main(["--data-dir", tmp])
            day = lambda c: json.loads((Path(tmp) / "daily" / f"{c}.json").read_text(encoding="utf-8"))["bars"][0][0]  # noqa: E731
            self.assertEqual((day("2330"), day("6488")), ("2026-12-22", "2026-12-23"))

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_js_fresh_rows_per_market(self):
        js = f"""
        import {{ freshRows }} from '{(ROOT / 'site/js/screener.js').as_uri()}';
        const r = (code, market, date) => ({{ code, market, date }});
        console.log(JSON.stringify(freshRows([r('A','TWSE','2026-12-22'), r('B','TWSE','2026-12-01'), r('C','TPEx','2026-12-23'), r('D','TPEx','2026-12-22')]).map(x => x.code)));"""
        out = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out), ["A", "C"])


if __name__ == "__main__":
    unittest.main()
