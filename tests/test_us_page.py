"""美股頁：從 us-data/ 做網站檔案、網頁的計算。"""
import tempfile
import unittest
from unittest import mock
from pathlib import Path

from fetcher.iex import build, collect
from tests.test_workbench_js import WorkbenchJsTest as _Base


def save(store, day, stocks, bars=()):
    data = (collect.pack("code,open,high,low,close,volume,amount,trades", [f"{c},{p},{p},{p},{p},100,{a},3" for c, p, a in stocks]),
            collect.pack("code,slot,open,high,low,close,volume", bars))
    for path, d in zip(collect.paths(day, store), data):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(d)


class BuildTest(unittest.TestCase):
    def test_site_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Path(tmp)
            save(store, "20261221", [("AAPL", 340, 9e6)])                                  # 只要最近兩天，這天不收
            save(store, "20261222", [("AAPL", 341, 9e6), ("GLTR", 200, 9e6), ("THIN", 1.5, 100)], ["GLTR,0,200,210,190,200,5"])
            save(store, "20261223", [("AAPL", 342.5, 9e6), ("GLTR", 20, 9e6), ("THIN", 1.5, 100), ("NEW", 5, 9e6)], ["AAPL,0,342,343,341,342.5,70", "GLTR,0,20,20,20,20,9"])
            files = build.latest(2, store)
            daily, m30 = build.build(files, {"AAPL": "蘋果"})
            fixed, half = build.build(files, {}, [{"code": "GLTR", "date": "2026-12-23", "factor": 10, "url": "https://www.sec.gov/x"}, {"code": "AAPL", "date": "2026-12-01", "factor": 4, "url": ""}])
            with mock.patch.object(build, "HALF_DAYS", 1):
                short = build.build(files, {}, [{"code": "GLTR", "date": "2026-12-23", "factor": 10, "url": ""}])[1]
        self.assertEqual((short["days"], short["stocks"]["GLTR"]), (["2026-12-23"], [[0, 0, 20, 20, 20, 20, 9]]))
        self.assertEqual(daily["days"], ["2026-12-22", "2026-12-23"])
        # THIN 成交太少、NEW 不是每天都有。GLTR 一天變十分之一，沒查到公告就只標出來，不還原
        self.assertEqual(daily["stocks"][1], {"code": "GLTR", "name": "", "amt": 9000000, "bars": [[200, 200, 200, 200, 100], [20, 20, 20, 20, 100]], "jumps": [[1, 0.1]]})
        # 查到公告：之前的價格除以 10、股數乘以 10，30 分 K 也一樣。更早以前的拆股不影響
        self.assertEqual(fixed["stocks"][1], {"code": "GLTR", "name": "", "amt": 9000000, "bars": [[20, 20, 20, 20, 1000], [20, 20, 20, 20, 100]], "splits": [[1, 10, "https://www.sec.gov/x"]]})
        self.assertEqual((fixed["stocks"][0]["bars"], half["stocks"]["GLTR"]), (daily["stocks"][0]["bars"], [[0, 0, 20, 21, 19, 20, 50], [1, 0, 20, 20, 20, 20, 9]]))
        self.assertEqual(daily["stocks"][:1], [{"code": "AAPL", "name": "蘋果", "amt": 9000000, "bars": [[341, 341, 341, 341, 100], [342.5, 342.5, 342.5, 342.5, 100]]}])
        self.assertEqual(m30, {"days": daily["days"], "stocks": {"AAPL": [[1, 0, 342, 343, 341, 342.5, 70]], "GLTR": [[0, 0, 200, 210, 190, 200, 5], [1, 0, 20, 20, 20, 20, 9]]}})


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
        out.yahoo = ['NVDA', 'BRK.B', 'JPM-D', 'SKYD+'].map(U.yahoo);
        const jump = { days: doc.days, stocks: [{ code: 'IRE', name: '', amt: 1, bars: [[1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [30, 30, 30, 30, 1]], jumps: [[2, 30]], splits: [[1, 0.05, 'https://www.sec.gov/a'], [1, 1.5, 'javascript:alert(1)']] }] };
        const j = U.rows(jump)[0]; out.jump = [j.chg, j.diff, j.total, U.events(jump, 'IRE').map(e => [e.day, e.kind, e.text, e.url])];
        out.none = [U.halfHours({ days: [], stocks: {} }, 'X'), U.dayBars(doc, 'X')];""")
        self.assertEqual(out["first"], [5, 10, 110, None])
        self.assertEqual(out["sorts"], [["AAPL", "A", "NEW"], ["A", "AAPL", "NEW"], ["NEW", "AAPL", "A"]])
        self.assertEqual(out["filters"], [["AAPL"], ["AAPL", "NEW"], ["NEW", "AAPL"], ["A", "AAPL"], ["AAPL"], []])
        self.assertEqual(out["day"], ["2026-12-23", 1, 1, 1, 9, 9])
        self.assertEqual(out["half"], [["2026-12-21 09:30", 1, 2, 1, 2, 5], ["2026-12-23 15:30", 2, 2, 2, 2, 6]])
        # 差 30 倍又查不到原因：漲跌幅不算，免得排到第一名。只有 SEC 的網址才會變成連結
        self.assertEqual(out["jump"], [None, None, None, [["2026-12-22", "split", "20 股併成 1 股", "https://www.sec.gov/a"], ["2026-12-22", "split", "1 股拆成 1.5 股", None], ["2026-12-23", "jump", "收盤變成前一天的 30 倍", None]]])
        self.assertEqual(out["yahoo"], [f"https://finance.yahoo.com/quote/{c}/" for c in ("NVDA", "BRK-B", "JPM-PD")] + [None])
        self.assertEqual(out["none"], [[], []])


NODE_STORE = """
        const box = () => { const m = new Map(); return { m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, key: i => [...m.keys()][i], get length() { return m.size; } }; };
        const local = box(), session = box();
        Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true }); Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
        const O = await import(B + 'usOwn.js'), KEY = 'SECRET_key_123456';
        const fails = async fn => { try { await fn(); return null; } catch (e) { return e.message; } };
"""


class OwnDataTest(unittest.TestCase):
    def test_key_only_goes_to_the_provider(self):
        out = _Base.run_js(self, NODE_STORE + """
        out.start = [O.keyState('massive'), await fails(() => O.fetchOwn('massive', 'NVDA', 2, { on: true })), await fails(() => O.setKey('massive', 'bad key', true))];
        O.setKey('massive', ` ${KEY} `, false); out.tab = [O.keyState('massive'), local.length, session.length];
        O.setKey('massive', KEY, true); out.device = [O.keyState('massive'), local.length, session.length, [...local.m.keys()].some(k => k.startsWith('tw-stock-radar'))];
        const calls = [], now = Date.UTC(2026, 11, 25, 12), day = d => Date.parse(`${d}T05:00:00Z`);
        const reply = (status, body) => async (url, opt) => { calls.push([url, opt]); return { ok: status === 200, status, json: async () => body }; };
        const doc = { results: [{ t: day('2024-12-30'), o: 10, h: 12, l: 9, c: 11, v: 5000.5 }, { t: day('2024-12-31'), o: 11, h: 13, l: 10, c: 12.5, v: 6000 }, { t: day('2025-01-02'), o: 1, h: 1, l: 5, c: 9, v: 1 }] };
        const got = await O.fetchOwn('massive', 'JPM-D', 2, { get: reply(200, doc), now, on: true });
        out.got = [got.bars, got.skipped]; out.url = calls[0][0]; out.auth = calls[0][1].headers.Authorization === `Bearer ${KEY}`; out.opt = [calls[0][1].credentials, calls[0][1].referrerPolicy, calls[0][1].cache, calls[0][1].redirect];
        out.kept = Boolean((await O.ownData('JPM-D')).key);
        const before = calls.length; out.off = [O.KEY_CONNECTOR, await fails(() => O.fetchOwn('massive', 'NVDA', 2, { get: reply(200, doc), now })), calls.length - before];
        const errors = []; for (const s of [401, 403, 429, 500]) errors.push(await fails(() => O.fetchOwn('massive', 'NVDA', 2, { get: reply(s, { error: KEY }), now, on: true })));
        errors.push(await fails(() => O.fetchOwn('massive', 'NVDA', 2, { get: async () => { throw new Error(KEY); }, now, on: true })), await fails(() => O.fetchOwn('massive', 'NVDA', 2, { get: reply(200, {}), now, on: true })), await fails(() => O.fetchOwn('massive', 'SKYD+', 2, { get: reply(200, doc), now, on: true })));
        out.errors = errors;
        out.leak = [JSON.stringify(got), JSON.stringify(O.saveRows(got)), errors.join(), calls.map(c => c[0]).join()].some(t => t.includes(KEY));
        O.removeKey('massive'); out.end = [O.keyState('massive'), local.length, session.length];""")
        self.assertEqual(out["start"], [None, "還沒有金鑰", "這看起來不像 API 金鑰，請重新貼一次"])
        self.assertEqual((out["tab"], out["device"], out["end"]), (["tab", 0, 1], ["device", 1, 0, False], [None, 0, 0]))
        self.assertEqual(out["got"], [[["2024-12-30", 10, 12, 9, 11, 5000.5, None], ["2024-12-31", 11, 13, 10, 12.5, 6000, 1.5]], 1])
        self.assertEqual(out["url"], "https://api.massive.com/v2/aggs/ticker/JPMpD/range/1/day/2024-12-28/2026-12-25?adjusted=true&sort=asc&limit=50000")
        self.assertTrue(out["auth"] and out["kept"])
        self.assertEqual(out["opt"], ["omit", "no-referrer", "no-store", "error"])
        self.assertEqual(out["off"], [False, "接金鑰的功能還沒開放", 0], "還沒開放時不能連到 Massive")
        self.assertEqual(len({e for e in out["errors"] if e}), 7)
        self.assertFalse(out["leak"], "金鑰出現在網址、錯誤訊息或匯出的內容裡")

    def test_price_files(self):
        out = _Base.run_js(self, NODE_STORE + r"""
        const read = (t, cols, d) => { const f = O.openFile(t); return O.readFile(f, cols || f.columns, d ?? Boolean(f.dayFirst)); };
        const usual = O.openFile('Date,Open,High,Low,Close,Adj Close,Volume\n2024-01-03,10,12,9,11,5.5,"1,000"\n2024-01-02,9,10,8,10,5,900\nnull,1,1,1,1,1,1\n2024-01-04,null,null,null,null,null,null\n2024-01-05,10,9,8,12,1,1\n2024-01-02,9,11,8,10.5,5,900\n\n');
        out.usual = [usual.sure, usual.columns, O.readFile(usual, usual.columns)];
        const slash = O.openFile('Date;Close/Last;Volume;Open;High;Low\r\n01/02/2024;$1,010.5;1.2M;$1000;$1020;$990\r\n01/03/2024;$1,020;2K;$1000;$1020;$990\r\n');
        out.slash = [slash.sure, slash.dayFirst, slash.slashDates, O.readFile(slash, slash.columns, false).bars, O.readFile(slash, slash.columns, true).bars.map(b => b[0])];
        out.dayFirst = [O.openFile('Date,Close\n13/02/2024,5\n').dayFirst, O.openFile('Date,Close\n02/13/2024,5\n').dayFirst];
        out.zh = read('\ufeff日期,開盤,最高,最低,收盤,成交量\n2024/1/2,1,2,1,2,3\n20240103,2,3,2,3,4\n').bars.length;
        const odd = O.openFile('a,b\n"<img src=x onerror=alert(1)>",5\nJan 5 2024,6\n8-Jan-2024,7\n'); out.odd = [odd.sure, odd.columns.date, O.readFile(odd, { date: 0, open: -1, high: -1, low: -1, close: 1, volume: -1 })];
        out.bad = [await fails(() => O.openFile('')), await fails(() => read('Date,Close\nx,1\ny,2\n')), await fails(() => O.openFile('Date,Close\n' + '2024-01-02,1\n'.repeat(60002)))];
        out.dates = ['2024-02-30', '2024-1-5', 'Dec. 24, 2026', '24 Dec 2026', '2024-01-02T00:00:00Z', '1e5'].map(s => O.readDate(s));
        const own = { code: 'NVDA', bars: O.readFile(usual, usual.columns).bars }, { toCSV } = await import(B + 'format.js'); out.again = JSON.stringify(read(toCSV(O.saveRows(own))).bars) === JSON.stringify(own.bars);
        out.kept = [await O.keepFile('NVDA', 'x.csv', own.bars, []), Boolean((await O.ownData('NVDA')).file)]; await O.removeOwn('NVDA', 'file'); out.gone = (await O.ownData('NVDA')).file;""")
        self.assertEqual(out["usual"][:2], [True, {"date": 0, "open": 1, "high": 2, "low": 3, "close": 4, "volume": 6}])
        self.assertEqual(out["usual"][2]["bars"], [["2024-01-02", 9, 11, 8, 10.5, 900, None], ["2024-01-03", 10, 12, 9, 11, 1000, 0.5]])
        self.assertEqual([(s["line"], s["why"]) for s in out["usual"][2]["skipped"]], [(4, "日期看不懂"), (5, "沒有收盤價"), (6, "最高、最低價和開盤、收盤對不起來"), (7, "同一天重複，用後面那一列")])
        self.assertEqual(out["slash"], [False, None, True, [["2024-01-02", 1000, 1020, 990, 1010.5, 1200000, None], ["2024-01-03", 1000, 1020, 990, 1020, 2000, 9.5]], ["2024-02-01", "2024-03-01"]])
        self.assertEqual((out["dayFirst"], out["zh"]), ([True, False], 2))
        self.assertEqual(out["odd"], [False, -1, {"bars": [["2024-01-05", 6, 6, 6, 6, 0, None], ["2024-01-08", 7, 7, 7, 7, 0, 1]], "skipped": [{"line": 2, "why": "日期看不懂"}]}])
        self.assertEqual(out["bad"], ["檔案裡沒有資料", "整理後沒有剩下能用的資料，請檢查欄位選得對不對", "檔案太長了，最多 60,000 列"])
        self.assertEqual(out["dates"], [None, "2024-01-05", "2026-12-24", "2026-12-24", "2024-01-02", None])
        self.assertTrue(out["again"])
        self.assertEqual((out["kept"], out["gone"]), ([False, True], None))      # node 沒有 IndexedDB，只留在記憶體

    def test_backtest_on_own_data(self):
        out = _Base.run_js(self, NODE_STORE + r"""
        const { backtest } = await import(B + 'strategy/backtest.js'), { compile } = await import(B + 'strategy/lang.js'), { fromDailyDocs } = await import(B + 'strategy/data.js'), T = await import(B + 'usTest.js');
        const bars = []; for (let i = 0; i < 60; i++) { const c = 100 + i, d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10); bars.push([d, c, c + 1, c - 1, c, 5e6, i ? 1 : null]); }
        const doc = O.testDoc({ code: 'BRK.B', bars }, ''), r = backtest(compile('買進: 收盤 > 均線(5)\n賣出: 收盤 < 均線(5)').prog, fromDailyDocs([doc]), { universe: 'single', code: doc.code, capital: 10000, slippage: 0, discount: 0 });
        out.r = [doc.code, r.open.length, r.open[0].costs, Math.round(r.stats.totalReturn), r.bench.name];
        out.no = [T.whyNot('買進: 投信 > 0\n賣出: 投信 < 0') !== '', T.whyNot('買進: 收盤 > 5\n停損: 5%'), T.strategies().some(s => !s.no)];""")
        self.assertEqual(out["r"][:3] + out["r"][4:], ["BRKB", 1, 0, "一直抱著BRK.B"])
        self.assertGreater(out["r"][3], 40)
        self.assertEqual(out["no"], [True, "", True])


if __name__ == "__main__":
    unittest.main()
