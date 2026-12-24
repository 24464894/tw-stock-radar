"""季節性的計算：除權息、減資、分割不能變成假的漲跌，沒過完和算不準的月份不能混進去。"""
import unittest

from tests.test_workbench_js import WorkbenchJsTest as _Base

SETUP = """
const S = await import(B + 'seasonality.js'), L = await import(B + 'longHistory.js');
const bar = (d, c, chg) => [d, c, c, c, c, 1, chg];
const ym = m => m.map(x => [x.ym, x.adj === null ? null : Math.round(x.adj * 1e6) / 1e6, x.raw === null ? null : Math.round(x.raw * 1e6) / 1e6]);
const none = { div: [], share: [] };
"""


class SeasonalityJsTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, SETUP + body)

    def test_plain_months(self):
        out = self.run_js("""
        const bars = [bar('2024-01-30', 90, 0), bar('2024-01-31', 100, 10), bar('2024-02-01', 105, 5), bar('2024-02-29', 110, 5), bar('2024-03-01', 99, -11), bar('2024-04-01', 120, 21)];
        out.m = ym(S.monthly(bars, none)); out.empty = S.monthly([], none); out.one = S.monthly(bars.slice(0, 2), none);
        const f = S.monthly([bar('2024-01-31', 43.9, 0), bar('2024-02-01', 41.7, -2.2), bar('2024-02-02', 47.3, 5.6), bar('2024-02-29', 43.9, -3.4), bar('2024-03-01', 43.9, 0)], none);
        out.flat = [f[0].adj, f[0].raw, S.byMonth(f, 'adj')[1].up];""")
        self.assertEqual(out["flat"], [0, 0, 0])       # 漲回原點就是平盤，不能因為小數誤差算成上漲
        # 從上個月最後一天的收盤算起；第一個月沒有起點、最後一個月還沒過完，都不算
        self.assertEqual(out["m"], [["2024-02", 10, 10], ["2024-03", -10, -10]])
        self.assertEqual([out["empty"], out["one"]], [[], []])

    def test_dividend_split_and_reduction(self):
        out = self.run_js("""
        const bars = [bar('2024-01-31', 100, 0), bar('2024-02-01', 96, null), bar('2024-02-29', 96, 0),
          bar('2024-03-01', 24, null), bar('2024-03-29', 26.4, 2.4), bar('2024-04-01', 52.8, null), bar('2024-04-30', 52.8, 0), bar('2024-05-02', 52.8, 0)];
        const acts = L.toActs([{ date: '2024-02-01', before_price: 100, after_price: 95 }],
          [{ date: '2024-04-01', ClosingPriceonTheLastTradingDay: 26.4, PostReductionReferencePrice: 52.8 }],
          [{ date: '2024-03-01', before_price: 96, after_price: 24 }]);
        out.m = ym(S.monthly(bars, acts)); out.acts = acts;""")
        # 除息 5 元、收 96：含股利漲 96/95，不含股利跌 4%。1 拆 4 和減資兩種算法都不會變成暴跌暴漲
        self.assertEqual(out["m"], [["2024-02", round((96 / 95 - 1) * 100, 6), -4], ["2024-03", 10, 10], ["2024-04", 0, 0]])
        self.assertEqual(out["acts"]["share"], [["2024-03-01", 96, 24], ["2024-04-01", 26.4, 52.8]])

    def test_uncertain_months_are_left_out(self):
        out = self.run_js("""
        // 冷門股：星期四沒成交，星期五的官方漲跌不是跟星期三比。有查過就照收盤價算；漲跌超過一天的限制、或早年查不到登記的，還是不算
        const thin = (y, c) => ym(S.monthly([bar(`${y}-01-31`, 100, 0), bar(`${y}-02-14`, 100, 0), bar(`${y}-02-16`, c, null), bar(`${y}-03-01`, c, 0)], none));
        out.thin = [thin(2024, 97), thin(2024, 80), thin(2001, 97)];
        const base = [bar('2024-01-31', 100, 0)], tail = [bar('2024-02-29', 80, 0), bar('2024-03-29', 80, 0), bar('2024-04-01', 80, 0)];
        const run = (b, acts = none) => ym(S.monthly([...base, ...b, ...tail], acts));
        out.unknown = run([bar('2024-02-01', 80, null)]);                 // 不能跟前一天比，又沒有參考價
        out.offRef = run([bar('2024-02-01', 80, 5)]);                     // 官方漲跌對不上前一天的收盤
        out.wrongEvent = run([bar('2024-02-01', 80, null)], { div: [['2024-02-01', 50, 45]], share: [] });
        out.halted = ym(S.monthly([bar('2024-01-31', 100, 0), bar('2024-03-01', 90, -10), bar('2024-03-29', 90, 0), bar('2024-04-01', 90, 0), bar('2024-05-02', 90, 0)], none));
        out.early = ym(S.monthly([bar('1994-08-31', 50, 0), bar('1994-09-30', 99, 0), bar('1994-10-31', 40, 0), bar('1994-11-30', 44, 4), bar('1994-12-31', 44, 0)], none));""")
        for k in ("unknown", "offRef", "wrongEvent"):
            self.assertEqual(out[k], [["2024-02", None, None], ["2024-03", 0, 0]], k)
        self.assertEqual(out["thin"], [[["2024-02", -3, -3]], [["2024-02", None, None]], [["2001-02", None, None]]])
        self.assertEqual(out["halted"], [["2024-03", None, None], ["2024-04", 0, 0]])     # 二月整月停牌，三月的漲跌不是一個月的
        self.assertEqual(out["early"], [["1994-11", 10, 10]])

    def test_same_event_listed_twice_counts_once(self):
        out = self.run_js("""
        const bars = [bar('2024-07-23', 100, 0), bar('2024-08-01', 95, null), bar('2024-08-30', 95, 0), bar('2024-09-02', 95, 0)];
        out.m = ym(S.monthly(bars, { div: [['2024-07-25', 100, 95], ['2024-08-01', 100, 95]], share: [] }));""")
        self.assertEqual(out["m"], [["2024-08", 0, -5]])     # 颱風順延，兩個日期都登記；而且原本的日期不是交易日

    def test_statistics(self):
        out = self.run_js("""
        const list = []; const v = [5, -2, 1, 0, 8, 3];
        for (let y = 2018; y < 2024; y++) for (let m = 1; m <= 12; m++) list.push({ ym: `${y}-${String(m).padStart(2, '0')}`, adj: m === 7 ? v[y - 2018] : m === 9 ? -1 : 0.5, raw: 0 });
        list[3].adj = null;
        const st = S.byMonth(list, 'adj'), { list: l, ...jul } = st[6]; out.jul = jul; out.apr = st[3].n;
        const s = S.summary(st); out.sum = [s.years, s.most, s.best.month, s.worst.month]; out.few = S.summary(S.byMonth(list.slice(-24), 'adj')).best;
        out.recent = [S.recent(list, 2).length, S.recent(list, 2)[0].ym, S.recent(list, 0).length];
        const y = S.byYear(list.slice(0, 20), 'adj'); out.years = y.map(r => [r.year, r.cells.length, r.cells.filter(c => c === undefined).length, r.total]);
        out.total = S.byYear(list, 'adj').find(r => r.year === 2019).total; out.json = JSON.stringify(y[0].cells[11]) ?? 'undefined';""")
        self.assertEqual({k: out["jul"][k] for k in ("month", "n", "up", "share", "avg", "median")}, {"month": 7, "n": 6, "up": 4, "share": 4 / 6 * 100, "avg": 2.5, "median": 2})
        self.assertEqual([out["jul"]["best"], out["jul"]["worst"]], [{"year": 2022, "v": 8}, {"year": 2019, "v": -2}])     # 平盤 (0) 不算上漲
        self.assertEqual(out["apr"], 5)
        self.assertEqual(out["sum"][:2] + out["sum"][3:], [5, 6, 9])
        self.assertIsNone(out["few"])                 # 只有兩年，不下結論
        self.assertEqual(out["recent"], [24, "2022-01", 72])
        self.assertEqual(out["years"], [[2019, 12, 4, None], [2018, 12, 0, None]])     # 有缺的年份沒有全年
        self.assertAlmostEqual(out["total"], (1.005 ** 10 * 0.99 * 0.98 - 1) * 100)


if __name__ == "__main__":
    unittest.main()
