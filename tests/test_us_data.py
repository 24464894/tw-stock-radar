"""IEX 歷史檔：用自己組的小檔案檢查讀檔程式和每天存資料的規則。不連網，也不讀 us-data/。"""
import csv
import datetime
import gzip
import io
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

from fetcher.iex import collect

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


def rows(data):
    return list(csv.DictReader(io.StringIO(gzip.decompress(data).decode())))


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

    def shrink(self, name, fewest=1):
        return collect.shrink((self.dir / f"{name}.tsv").read_text(), (self.dir / f"{name}.bars").read_text(), fewest)

    def test_both_formats(self):
        for name, ng in (("a", True), ("b", False)):
            self.assertEqual(self.run_day(name, capture(session(), ng)), 0)
            daily, m30, count = self.shrink(name)
            self.assertEqual(count, 2)                       # 測試用的代號不收
            # 盤前盤後、取消的、零股都不能影響開高低收；零股算進成交量
            a = rows(daily)[0]
            self.assertEqual([a[k] for k in ("code", "open", "high", "low", "close", "volume", "trades")], ["AAPL", "343", "345", "342", "342", "1305", "4"])
            self.assertEqual([list(r.values()) for r in rows(m30)], [["AAPL", "0", "343", "343", "343", "343", "100"], ["AAPL", "1", "345", "345", "342", "342", "1200"], ["THIN", "1", "1.5", "1.5", "1.5", "1.5", "100"]])
            self.assertEqual((daily, m30, count), self.shrink(name))          # 同樣的內容存出來一模一樣

    def test_bad_files_are_refused(self):
        self.assertNotEqual(self.run_day("a", capture(session(end=False), True)), 0)
        with self.assertRaises(ValueError):
            self.shrink("a")
        self.assertNotEqual(self.run_day("b", capture(session(), True)[:-30]), 0)
        self.run_day("c", capture(session(), True))
        with self.assertRaises(ValueError):                  # 只有幾檔成交，不像正常的一天
            self.shrink("c", collect.FEWEST)


class DaysTest(unittest.TestCase):
    def test_missing_days(self):
        have = {"20261223": 200, "20261224": 200}
        days = collect.offered(datetime.date(2026, 12, 28), lambda d: have.get(d, 404))
        self.assertEqual(days, ["20261223", "20261224"])
        for bad in (403, 0):                                 # 問不到不能當成休市
            with self.assertRaises(SystemExit):
                collect.offered(datetime.date(2026, 12, 28), lambda d: have.get(d, bad))
        with self.assertRaises(SystemExit):
            collect.offered(datetime.date(2026, 12, 28), lambda d: 404)
        with tempfile.TemporaryDirectory() as tmp:
            daily, m30 = collect.paths("20261223", Path(tmp))
            daily.parent.mkdir(parents=True)
            m30.parent.mkdir(parents=True)
            daily.write_bytes(b"")
            self.assertEqual(collect.missing(days, Path(tmp)), days)          # 兩個檔案都有才算存好
            m30.write_bytes(b"")
            self.assertEqual(collect.missing(days, Path(tmp)), ["20261224"])


if __name__ == "__main__":
    unittest.main()
