"""「我的今天」的計算：漲跌、賺賠、法人、公告、除權息都照原本的資料，缺的說缺，不能變成 0。"""
import unittest

from tests.test_workbench_js import WorkbenchJsTest as _Base

SETUP = """
const T = await import(B + 'today.js'), H = await import(B + 'holdings.js');
const day = '2026-12-30';
const s = (code, market, close, chg_pct, more = {}) => ({ code, name: `N${code}`, market, date: day, close, chg_pct, volume: 1, has_insti: false, insti_total: null, ...more });
const stocks = [s('2330', 'TWSE', 110, 10, { new_high60: true }), s('6488', 'TPEx', 99, -1, { has_insti: true, foreign: -5, trust: 3, dealer: 0, insti_total: -2 }), s('8069', 'TPEx', 50, 0),
  s('2317', 'TWSE', 200, 3, { date: '2026-12-28' }), s('0050', 'TWSE', 90, null), s('1101', 'TWSE', 30, 1)];
const byCode = new Map(stocks.map(x => [x.code, x])), snapshot = { date: day, stocks };
const ev = { exdiv: [{ code: '2330', name: '', date: '2027-01-05', type: '息', cash: 5, stock: null }, { code: '8069', name: '', date: day, type: '息', cash: 2, stock: null }, { code: '1101', name: '', date: '2027-01-02', type: '息', cash: 1, stock: null }, { code: '6488', name: '', date: '2026-12-20', type: '息', cash: 9, stock: null }],
  agm: [{ code: '6488', name: '', date: '2027-01-03', type: '臨時會' }], disposal: [{ code: '6488', name: '', from: '2026-12-31', to: '2027-01-08', reason: '' }] };
const news = [['2330', day], ['1101', day], ['6488', '2026-12-29'], ['2330', '2026-12-28']].map(([code, date]) => ({ code, date, time: '18:00', title: 't' }));
const watch = ['2330', '6488', '2317', '0050'];
const hold = rows => H.summarize(H.clean({ rows }), { byCode, day, exdiv: ev.exdiv });
const base = { snapshot, byCode, watch, ev, news };
"""


class TodayJsTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, SETUP + body)

    def test_watchlist_only(self):
        out = self.run_js("""
        const m = T.build(base);
        out.rows = m.rows.map(r => [r.code, r.close, r.chg, r.stale, r.held, r.insti, r.from, r.ask]);
        out.n = [m.up, m.down, m.flat, m.quiet]; out.hold = m.hold; out.top = m.top.code; out.ask = m.ask;
        out.facts = m.rows.map(r => r.facts); out.news = [m.news.today.length, m.news.before.map(x => x.code)];
        out.dates = m.dates.map(d => [d.d, d.kind, d.code, d.cash ?? null]); out.next = m.nextDiv.code; out.us = m.us; out.market = [m.market.up, m.market.down];""")
        self.assertEqual(out["rows"], [
            ["2330", 110, 10, None, False, None, None, True],
            ["6488", 99, -1, None, False, [-5, 3, 0, -2], "own", False],
            ["2317", 200, None, "2026-12-28", False, None, None, False],     # 那天沒成交：不能拿舊的漲跌當今天的，也不用去查法人
            ["0050", 90, None, None, False, None, None, True]])
        self.assertEqual(out["n"], [1, 1, 0, 2])
        self.assertIsNone(out["hold"])
        self.assertEqual([out["top"], out["ask"]], ["2330", ["2330", "0050"]])
        self.assertEqual(out["facts"], [[["limitUp"], ["high"]], [["stopFrom", "2026-12-31"]], [], []])
        self.assertEqual(out["news"], [1, ["6488", "2330"]])        # 沒在自選的 1101 不會出現
        self.assertEqual(out["dates"], [["2027-01-03", "agm", "6488", None], ["2027-01-05", "div", "2330", None]])      # 過去的不列
        self.assertEqual([out["next"], out["us"], out["market"]], ["2330", None, [2, 1]])

    def test_holdings_come_first_and_match_the_holdings_page(self):
        out = self.run_js("""
        const sum = hold([['2026-12-01', '8069', 'b', 1000, 40, 0, 0], ['2026-12-01', '2330', 'b', 2000, 90, 0, 0], ['2026-12-02', '9999', 'b', 100, 10, 0, 0], ['2026-12-01', '1101', 'b', 100, 10, 0, 0], ['2026-12-02', '1101', 's', 100, 11, 0, 0]]);
        const m = T.build({ ...base, sum });
        out.codes = m.rows.map(r => [r.code, r.held, r.pl]); out.hold = m.hold; out.today = Math.round(sum.today);
        out.dates = m.dates.filter(d => d.kind === 'div').map(d => [d.d, d.code, d.cash]); out.none = m.rows.find(r => r.code === '9999');""")
        # 持股照市值排前面，賣光的 1101 不算；沒有現價的 9999 還是列出來，賺賠是空的不是 0
        self.assertEqual(out["codes"], [["2330", True, 20000], ["8069", True, 0], ["9999", True, None], ["6488", False, None], ["2317", False, None], ["0050", False, None]])
        self.assertEqual([out["hold"]["today"], out["hold"]["n"]], [out["today"], 3])
        self.assertEqual(out["hold"]["today"], 20000)
        # 今天除息的已經領到，之後的是估的
        self.assertEqual(out["dates"], [["2026-12-30", "8069", 2000], ["2027-01-05", "2330", 10000]])
        self.assertEqual([out["none"]["close"], out["none"]["chg"], out["none"]["ask"]], [None, None, False])

    def test_day_change_uses_the_real_previous_close(self):
        """漲跌幅只有兩位小數，直接推回去會差一點：台積電 2140 → 2175 是賺 35 元，不是 35.09 元"""
        out = self.run_js("""
        const O = await import(B + 'overview.js');
        out.ref = [['2330', 2175, 1.64], ['6488', 571, -1.21], ['2454', 3720, 1.22], ['2317', 225.5, -1.53], ['0056', 45.76, 0.31], ['0050', 91.5, 0.77]].map(([code, close, chg_pct]) => Math.round(O.refPrice({ code, close, chg_pct }) * 1e4) / 1e4);
        const x = { ...byCode.get('2330'), close: 2175, chg_pct: 1.64 };
        out.pl = H.summarize(H.clean({ rows: [['2026-12-01', '2330', 'b', 1000, 2150, 0, 0]] }), { byCode: new Map([['2330', x]]), day }).today;""")
        self.assertEqual(out["ref"], [2140, 578, 3675, 229, 45.62, 90.8])      # 官方的前一天收盤
        self.assertEqual(out["pl"], 35000)

    def test_finmind_us_alerts_and_sorting(self):
        out = self.run_js("""
        const us = { date: '2026-12-29', by: new Map([['NVDA', { code: 'NVDA', name: 'Nvidia', close: 200, chg_pct: 1.5 }]]) };
        const hits = [{ d: day, code: '2330' }, { d: '2026-12-29', code: '6488' }, { d: '2026-12-29', code: 'NVDA' }];
        const m = T.build({ ...base, insti: new Map([['2330', [1, 2, 3, 6]], ['6488', [9, 9, 9, 27]]]), hits, us, usWatch: ['NVDA', 'ZZZ'] });
        out.insti = m.rows.map(r => [r.from, r.insti]); out.ask = m.ask; out.hits = m.hits.map(h => h.code); out.us = m.us;
        out.sorts = T.SORTS.map(([k]) => T.sorted(m.rows, k).map(r => r.code)); out.zero = Object.is(T.whole(-0.2), 0);
        const e = T.build({ ...base, watch: [] }); out.empty = [e.rows, e.top, e.nextDiv, e.dates, e.news.today, e.us];""")
        # 上櫃一律用官方的，查來的只補沒有的
        self.assertEqual(out["insti"], [["finmind", [1, 2, 3, 6]], ["own", [-5, 3, 0, -2]], [None, None], [None, None]])
        self.assertEqual(out["ask"], ["2330", "0050"])
        self.assertEqual(out["hits"], ["2330", "NVDA"])
        self.assertEqual(out["us"], {"date": "2026-12-29", "rows": [{"code": "NVDA", "name": "Nvidia", "close": 200, "chg": 1.5, "held": False}, {"code": "ZZZ", "name": "", "close": None, "chg": None, "held": False}]})
        self.assertEqual(out["sorts"], [["2330", "6488", "2317", "0050"], ["2330", "6488", "2317", "0050"], ["6488", "2330", "2317", "0050"]])
        self.assertTrue(out["zero"])
        self.assertEqual(out["empty"], [[], None, None, [], [], None])


if __name__ == "__main__":
    unittest.main()
