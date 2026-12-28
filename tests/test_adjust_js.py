"""還原股價 (site/js/adjust.js)：缺口接起來、漲跌幅對、查不到參考價就停，不能畫出不準的價格。

正新 (2105) 的數字是真的：2025-06-12 收盤 47.1、參考價 44.7、當天收 42.8；2026-06-17 收盤 33.95、參考價 32.15、當天收 29.7。
"""
import unittest

from tests.test_workbench_js import WorkbenchJsTest as _Base

SETUP = """
const A = await import(B + 'adjust.js'), L = await import(B + 'longHistory.js'), W = await import(B + 'workbench.js');
const bar = (d, c, chg, v = 100) => [d, c, c, c, c, v, chg];
const doc = (bars, more = {}) => ({ code: '2105', name: '正新', market: 'TWSE', bars, ...more });
const row = (d, before, after, kind) => ({ date: d, before_price: before, after_price: after, stock_or_cache_dividend: kind });
const fin = (div = [], cut = [], split = []) => A.finSource(L.toActs(div, cut, split));
const real = [['2025-06-11', 47.2, 47.4, 46.9, 47.1, 5000, 0.1], ['2025-06-12', 43.5, 43.9, 42.5, 42.8, 20000, null], ['2025-06-13', 42.5, 42.7, 41.55, 41.6, 9000, -1.2],
  ['2026-06-16', 33.95, 34.1, 33.2, 33.95, 21385, -7.65], ['2026-06-17', 29.55, 30.7, 29.45, 29.7, 86620, null], ['2026-06-18', 29.95, 30.4, 29.65, 29.65, 38483, -0.05]];
const divs = [row('2025-06-12', 47.1, 44.7, '息'), row('2026-06-17', 33.95, 32.15, '息')];
"""


class AdjustJsTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, SETUP + body)

    def test_real_dividends(self):
        out = self.run_js("""
        const r = A.adjust(doc(real), [fin(divs)]);
        out.bars = r.doc.bars; out.stop = r.stop; out.start = r.start;
        out.pct = r.doc.bars.map(b => (b[6] === null ? null : Math.round(b[6] / (b[4] - b[6]) * 1e4) / 100));
        out.at = ['2025-06-11', '2025-06-12', '2026-06-16', '2026-06-17', '2030-01-01'].map(d => Math.round(r.factorAt(d) * 1e6) / 1e6);
        out.ev = A.events(real, [fin(divs)]);
        out.none = A.adjust(doc([]), [fin()]);""")
        a, b = 32.15 / 33.95, 44.7 / 47.1
        self.assertEqual((out["stop"], out["start"]), (None, "2025-06-11"))
        self.assertEqual(out["bars"][-2:], [["2026-06-17", 29.55, 30.7, 29.45, 29.7, 86620, round(29.7 - 33.95 * a, 4)], ["2026-06-18", 29.95, 30.4, 29.65, 29.65, 38483, -0.05]])
        self.assertEqual(out["bars"][0][1:5], [round(x * a * b, 4) for x in (47.2, 47.4, 46.9, 47.1)])
        # 漲跌幅跟參考價比：42.8 / 44.7、29.7 / 32.15；其他天跟原來一樣
        self.assertEqual(out["pct"], [None, round((42.8 / 44.7 - 1) * 100, 2), round(-1.2 / 42.8 * 100, 2), round(-7.65 / 41.6 * 100, 2), round((29.7 / 32.15 - 1) * 100, 2), round(-0.05 / 29.7 * 100, 2)])
        self.assertEqual([x[5] for x in out["bars"]], [5000, 20000, 9000, 21385, 86620, 38483])      # 除息不動成交量
        self.assertEqual(out["at"], [round(a * b, 6), round(a, 6), round(a, 6), 1, 1])
        self.assertEqual([(e["date"], e["prev"], round(e["ref"], 4), e["kind"], e["cash"], e["share"]) for e in out["ev"]], [("2025-06-12", 47.1, 44.7, "息", True, False), ("2026-06-17", 33.95, 32.15, "息", True, False)])
        self.assertEqual(out["none"]["doc"]["bars"], [])

    def test_split_and_reduction_change_volume(self):
        out = self.run_js("""
        const bars = [bar('2024-03-01', 96, 0, 10), bar('2024-03-11', 24, null, 40), bar('2024-03-12', 26.4, 2.4, 40), bar('2024-04-01', 52.8, null, 20)];
        const r = A.adjust(doc(bars), [fin([], [{ date: '2024-04-01', ClosingPriceonTheLastTradingDay: 26.4, PostReductionReferencePrice: 52.8 }], [row('2024-03-11', 96, 24)])]);
        out.close = r.doc.bars.map(b => b[4]); out.vol = r.doc.bars.map(b => b[5]); out.kinds = A.events(bars, [fin([], [{ date: '2024-04-01', ClosingPriceonTheLastTradingDay: 26.4, PostReductionReferencePrice: 52.8 }], [row('2024-03-11', 96, 24)])]).map(e => e.kind);""")
        self.assertEqual(out["close"], [48, 48, 52.8, 52.8])      # 一拆四、二併一：都換成現在的基準
        self.assertEqual(out["vol"], [20, 20, 20, 20])
        self.assertEqual(out["kinds"], ["分割", "減資"])

    def test_stops_where_the_reference_price_is_unknown(self):
        out = self.run_js("""
        const cut = (list, src) => { const r = A.adjust(doc(list, { insti: list.map(b => [b[0], 1, 1, 1, 3]), margin: [] }), src); return [r.start, r.stop && r.stop.date, r.stop && r.stop.early, r.doc.bars.length, r.doc.insti.length]; };
        out.missing = cut(real, [fin([divs[1]])]);                                            // 2025 年那次查不到
        out.mismatch = cut(real, [fin([divs[1], row('2025-06-12', 60, 57, '息')])]);           // 登記的前一天收盤對不上
        out.none = cut(real, [null, null]);
        out.early = cut([bar('1994-09-28', 50, 0), bar('1994-10-03', 51, 1), bar('1994-10-04', 52, 1)], [fin()]);
        // 冷門股：隔天沒成交，官方不寫漲跌。有登記的期間當成沒事；更早的、或跳太多的就停
        const thin = (y, c = 97) => cut([bar(`${y}-02-13`, 100, 0), bar(`${y}-02-16`, c, null), bar(`${y}-02-17`, c, 0)], [fin()])[0].slice(5);
        out.thin = [thin(2024), thin(2024, 80), thin(2005)];
        // 本站自己存的：沒有減資的資料，停牌太多天就不敢說
        const own = (since, day) => cut([bar('2026-12-01', 100, 0), bar(day, 97, null), bar('2026-12-31', 97, 0)], [null, A.ownSource({ since: { TWSE: since }, rows: {} }, '2105', 'TWSE')])[0].slice(5);
        out.own = [own('2026-11-16', '2026-12-03'), own('2026-11-16', '2026-12-15'), own('2026-12-10', '2026-12-03')];
        // 沒有漲跌欄位的舊資料，不知道哪天除權息
        out.nochg = cut([['2026-08-03', 10, 10, 10, 10, 1], ['2026-08-04', 9.6, 9.6, 9.6, 9.6, 1], ['2026-08-05', 9.7, 9.7, 9.7, 9.7, 1, 0.1]], [A.ownSource({ since: { TWSE: '2026-11-16' }, rows: {} }, '2105', 'TWSE')]);
        out.sure = A.events(real, [null]).map(e => e.sure);""")
        self.assertEqual(out["missing"], ["2025-06-12", "2025-06-12", False, 5, 5])
        self.assertEqual(out["mismatch"], out["missing"])
        self.assertEqual(out["none"], ["2026-06-17", "2026-06-17", False, 2, 2])
        self.assertEqual(out["early"], ["1994-10-03", "1994-10-03", True, 2, 2])
        self.assertEqual(out["thin"], ["02-13", "02-16", "02-16"])
        self.assertEqual(out["own"], ["12-01", "12-15", "12-03"])
        self.assertEqual(out["nochg"][0], "2026-08-04")
        self.assertEqual(out["sure"], [True, True])

    def test_own_file_fills_what_finmind_does_not_have_yet(self):
        out = self.run_js("""
        const refs = { since: { TWSE: '2026-01-01' }, rows: { 2105: [['2026-06-17', 33.95, 32.1, '息'], ['2025-06-12', 47.1, 44.7, '息']] } }, own = A.ownSource(refs, '2105', 'TWSE');
        const two = A.adjust(doc(real), [fin([divs[0]]), own]), first = A.adjust(doc(real), [fin(divs), own]);
        out.two = [two.stop, two.factorAt('2026-06-16')]; out.first = first.factorAt('2026-06-16');
        out.nofile = A.ownSource(null, '2105', 'TWSE');""")
        self.assertEqual(out["two"], [None, 32.1 / 33.95])
        self.assertAlmostEqual(out["first"], 32.15 / 33.95)      # 兩邊都有就用 FinMind，不會算兩次
        self.assertIsNone(out["nofile"])

    def test_chart_follows_the_switch(self):
        out = self.run_js("""
        const on = { on: true, fin: L.toActs(divs, [], []), refs: null }, raw = doc(real), adj = W.prices(raw, on), off = W.prices(raw, { ...on, on: false });
        out.off = [off.doc === raw, off.adj, off.marks.length];
        const x = W.makeContext(adj.doc, 'D', null, adj.marks);
        out.seg = [W.makeContext(raw, 'D').seg.length, x.seg.length]; out.i = x.events.map(e => e.i);
        out.month = W.makeContext(adj.doc, 'M', null, adj.marks).events.map(e => e.i);
        // 回放到 2025-06-13：只用那天以前的除權息，那天的價格就是當時的價格
        const past = W.prices(raw, { ...on, upto: '2025-06-13' }); out.past = [past.doc.bars.at(-1)[4], past.doc.bars.length, Math.round(past.doc.bars[0][4] * 100) / 100, W.makeContext(past.doc, 'D', '2025-06-13', past.marks).events.length];
        out.csv = W.csvRows(adj.doc, x, 'D', adj.adj); out.plain = W.csvRows(raw, W.makeContext(raw, 'D'), 'D').at(-2);
        const { STUDY } = await import(B + 'studies.js'), s = STUDY.events.build(x, {}); out.marks = s.series[0].items.map(m => m.text); out.say = s.legend(1).map(q => q.muted || `${q.label} ${q.value}`);
        out.layout = [W.cleanLayout({ adj: true }).adj, W.cleanLayout({ adj: 'yes' }).adj, W.cleanLayout({ v: 2, studies: [{ key: 'ma' }] }).studies.length, W.cleanLayout({ studies: [{ key: 'ma' }] }).studies.length];""")
        self.assertEqual(out["off"], [True, None, 2])
        self.assertEqual(out["i"], [1, 4])
        self.assertEqual(out["month"], [0, 1])
        self.assertEqual(out["past"], [41.6, 3, 44.7, 1])
        self.assertEqual(out["csv"][2][4], round(42.8 * 32.15 / 33.95, 4))
        self.assertIn("還原", out["csv"][-2][0])
        self.assertEqual(out["plain"], ["價格未還原。"])
        self.assertEqual(out["marks"], ["息", "息"])
        self.assertEqual(out["say"], ["2025-06-12 除息 47.10 → 44.70", "股利 2.40 元"])
        self.assertEqual(out["layout"], [True, False, 1, 2])

    def test_drawings_stay_on_the_same_candles(self):
        out = self.run_js("""
        const { Drawings } = await import(B + 'drawings.js');
        const r = A.adjust(doc(real), [fin(divs)]), chart = b => ({ times: b.map(x => x[0]), bars: b, plotRight: 600, h: 400, mainPane: () => ({ top: 0, bottom: 400, sc: {} }), xOf: i => i * 100, indexAt: x => Math.round(x / 100), yOf: v => 400 - v * 5, priceAt: y => (400 - y) / 5, indexOfTime(t) { return this.times.indexOf(t); } });
        const d = new Drawings({ onChange() {}, askText: async () => '' }), RAW = chart(real), ADJ = chart(r.doc.bars);
        d.load([{ id: 'a', t: 'trend', pts: [{ d: '2025-06-11', p: 47.1 }, { d: '2026-06-17', p: 29.7 }] }, { id: 'h', t: 'hline', pts: [{ d: '2025-06-11', p: 47.1 }] }]);
        const saved = JSON.stringify(d.shapes);
        d.basis = { factorAt: r.factorAt, from: '' };
        const s = d.shown(d.shapes[0]); out.on = [s.pts[0].p, r.doc.bars[0][4], s.pts[1].p, d.shown(d.shapes[1]).pts[0].p]; out.same = JSON.stringify(d.shapes) === saved;
        // 在還原股價上點第一根的收盤價，存下來的是原始股價 47.1
        d.setTool('text'); out.pt = d._pt(ADJ, 0, ADJ.yOf(r.doc.bars[0][4])); d.setTool('hline'); out.line = d._pt(ADJ, 0, ADJ.yOf(30), false).p; d.setTool('cursor');
        // 整個往上拖 1 元，換回原始股價時兩端各自換算
        d.basis.from = ''; const y = ADJ.yOf(s.pts[0].p); d.down(ADJ, 0, y); d.move(ADJ, 0, y - 5); d.up(); out.moved = d.shown(d.shapes[0]).pts.map(p => p.p);
        d.basis = { factorAt: r.factorAt, from: '2025-06-12' }; out.cut = d.shapes.map(q => d.cutOff(q));
        d.basis = null; out.raw = d.shown(d.shapes[1]) === d.shapes[1];""")
        self.assertAlmostEqual(out["on"][0], out["on"][1], 3)
        self.assertEqual(out["on"][2:], [29.7, 47.1])
        self.assertTrue(out["same"])
        self.assertEqual((out["pt"]["d"], out["pt"]["p"], out["line"]), ("2025-06-11", 47.1, 30))
        self.assertAlmostEqual(out["moved"][0], out["on"][0] + 1, 1)
        self.assertAlmostEqual(out["moved"][1], 30.7, 1)
        self.assertEqual((out["cut"], out["raw"]), ([True, False], True))


if __name__ == "__main__":
    unittest.main()
