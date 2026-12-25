"""IEX 歷史檔：用自己組的小檔案檢查讀檔程式、整理和網頁的計算。"""
import json
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

from fetcher.iex import build
from tests.test_workbench_js import WorkbenchJsTest as _Base

T0 = 1_790_000_000 * 10**9
MIN = 60 * 10**9


def sym(s):
    return s.encode().ljust(8)


def event(e, t):
    return struct.pack("<ccq", b"S", e, T0 + t)


def trade(s, t, px, size, tid, flags=0, kind=b"T"):
    return struct.pack("<cBq8sIqq", kind, flags, T0 + t, sym(s), size, round(px * 1e4), tid)


def packet(messages, seq):
    body = b"".join(struct.pack("<H", len(m)) + m for m in messages)
    head = struct.pack("<BBHIIHHqqq", 1, 0, 0x8003, 1, 1, len(body), len(messages), 0, seq, T0)
    return b"\0" * 12 + b"\x08\x00" + b"\x45" + b"\0" * 19 + b"\0" * 8 + head + body


def capture(groups, ng):
    seq, packets = 1, []
    for g in groups:
        packets.append(packet(g, seq))
        seq += len(g)
    packets.insert(3, packets[2])              # 重送的封包不能算兩次
    if not ng:
        return struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1) + b"".join(struct.pack("<IIII", 0, 0, len(p), len(p)) + p for p in packets)
    out = struct.pack("<IIIHHqI", 0x0A0D0D0A, 28, 0x1A2B3C4D, 1, 0, -1, 28) + struct.pack("<IIHHII", 1, 20, 1, 0, 65535, 20)
    for p in packets:
        pad = -len(p) % 4
        out += struct.pack("<IIIIIII", 6, 32 + len(p) + pad, 0, 0, 0, len(p), len(p)) + p + b"\0" * pad + struct.pack("<I", 32 + len(p) + pad)
    return out


def session(close=342.0, end=True):
    g = [[event(b"O", 0)], [trade("AAPL", MIN, 340, 100, 1, 0x40)], [event(b"R", 2 * MIN)],
         [trade("AAPL", 3 * MIN, 343, 100, 2), trade("AAPL", 4 * MIN, 350, 5, 3, 0x20), trade("AAPL", 40 * MIN, 345, 200, 4), trade("AAPL", 41 * MIN, 999, 100, 5)],
         [trade("AAPL", 42 * MIN, 999, 100, 5, 0, b"B")], [trade("AAPL", 50 * MIN, close, 1000, 6), trade("THIN", 50 * MIN, 1.5, 100, 7), trade("ZVZZT", 50 * MIN, 10, 9999999, 8)]]
    return g + ([[event(b"M", 60 * MIN)], [trade("AAPL", 61 * MIN, 330, 100, 9, 0x40)], [event(b"C", 62 * MIN)]] if end else [])


@unittest.skipUnless(shutil.which("gcc"), "沒有 gcc")
class TopsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls.tmp.name)
        subprocess.run(["gcc", "-O1", "-Wall", "-Werror", "-o", cls.dir / "tops", "fetcher/iex/tops.c"], check=True)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def run_day(self, name, data):
        r = subprocess.run([self.dir / "tops", self.dir / f"{name}.bars"], input=data, capture_output=True)
        (self.dir / f"{name}.tsv").write_bytes(r.stdout)
        return r.returncode

    def test_both_formats_and_site_files(self):
        self.assertEqual(self.run_day("20261222", capture(session(341), True)), 0)
        self.assertEqual(self.run_day("20261223", capture(session(), False)), 0)
        rows = build.read_day(self.dir / "20261223.tsv")
        a = rows["AAPL"]
        # 盤前盤後、取消的、零股都不能影響開高低收；零股算進成交量
        self.assertEqual([int(a[k]) for k in ("open", "high", "low", "close", "volume")], [3430000, 3450000, 3420000, 3420000, 1305])
        self.assertNotIn("ZVZZT", rows)
        daily, m30 = build.build([self.dir / "20261223.tsv", self.dir / "20261222.tsv"], {"AAPL": "蘋果"})
        self.assertEqual(daily["days"], ["2026-12-22", "2026-12-23"])
        self.assertEqual([(s["code"], s["name"]) for s in daily["stocks"]], [("AAPL", "蘋果")])       # THIN 成交太少
        self.assertEqual(daily["stocks"][0]["bars"][1], [343, 345, 342, 342, 1305])
        self.assertEqual(m30["stocks"]["AAPL"][-2:], [[1, 0, 343, 343, 343, 343, 100], [1, 1, 345, 345, 342, 342, 1200]])

    def test_suspected_split_is_left_out(self):
        self.run_day("20261215", capture(session(), True))
        self.run_day("20261216", capture(session(34.2), True))         # 一天之間變成十分之一
        daily, m30 = build.build([self.dir / "20261215.tsv", self.dir / "20261216.tsv"], {})
        self.assertEqual((daily["stocks"], m30["stocks"]), ([], {}))

    def test_cut_off_file_is_refused(self):
        self.assertNotEqual(self.run_day("20261224", capture(session(end=False), True)), 0)
        with self.assertRaises(ValueError):
            build.read_day(self.dir / "20261224.tsv")
        self.assertNotEqual(self.run_day("20261225", capture(session(), True)[:-30]), 0)


class UsJsTest(unittest.TestCase):
    def test_rows_filter_and_bars(self):
        out = _Base.run_js(self, """
        const U = await import(B + 'us.js');
        const doc = { days: ['2026-12-21', '2026-12-22', '2026-12-23'], stocks: [
          { code: 'AAPL', name: '蘋果', amt: 5e6, bars: [[1, 1, 1, 100, 9], [1, 1, 1, 200, 9], [1, 3, 1, 210, 9]] },
          { code: 'A', name: '', amt: 1e6, bars: [[1, 1, 1, 10, 9], [1, 1, 1, 10, 9], [1, 1, 1, 9, 9]] },
          { code: 'NEW', name: '', amt: 9e6, bars: [[1, 1, 1, 50, 9]] }] };
        const r = U.rows(doc), codes = (f, s) => U.pick(r, f, s).map(x => x.code);
        out.first = [Math.round(r[0].chg * 1e6) / 1e6, r[0].diff, Math.round(r[0].total * 1e6) / 1e6, r[2].chg];
        out.sorts = [codes({}, 'up'), codes({}, 'down'), codes({}, 'amt')];
        out.filters = [codes({ chg: '0' }, 'up'), codes({ price: '20' }, 'up'), codes({ amt: '2' }, 'amt'), codes({ q: 'a' }, 'up'), codes({ q: '蘋' }, 'up'), codes({ q: 'zz' }, 'up')];
        out.day = U.dayBars(doc, 'A').at(-1);
        out.half = U.halfHours({ days: doc.days, stocks: { A: [[0, 0, 1, 2, 1, 2, 5], [2, 12, 2, 2, 2, 2, 6]] } }, 'A');
        out.none = [U.halfHours({ days: [], stocks: {} }, 'X'), U.dayBars(doc, 'X')];""")
        self.assertEqual(out["first"], [5, 10, 110, None])
        self.assertEqual(out["sorts"], [["AAPL", "A", "NEW"], ["A", "AAPL", "NEW"], ["NEW", "AAPL", "A"]])
        self.assertEqual(out["filters"], [["AAPL"], ["AAPL", "NEW"], ["NEW", "AAPL"], ["A", "AAPL"], ["AAPL"], []])
        self.assertEqual(out["day"], ["2026-12-23", 1, 1, 1, 9, 9])
        self.assertEqual(out["half"], [["2026-12-21 09:30", 1, 2, 1, 2, 5], ["2026-12-23 15:30", 2, 2, 2, 2, 6]])
        self.assertEqual(out["none"], [[], []])


if __name__ == "__main__":
    unittest.main()
