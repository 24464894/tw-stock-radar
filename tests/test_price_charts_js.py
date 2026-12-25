"""用 node 測只看價格的線圖：磚形圖、新價線、卡吉圖、圈叉圖。答案是用手算的。"""

import unittest

from tests import test_workbench_js as base

SETUP = """
const P = await import(B + 'priceCharts.js'), W = await import(B + 'workbench.js'), { cleanStudies } = await import(B + 'studies.js');
const day = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const doc = (closes, chg = {}) => ({ code: 'X', name: 'x', market: 'TWSE', bars: closes.map((c, i) => [day(i), c, c + 1, c - 1, c, 100, i in chg ? chg[i] : i ? c - closes[i - 1] : 0]) });
const opt = o => P.cleanPriceOpts({ renko: o, break: o, kagi: o, pf: o });
const go = (type, closes, o = { m: 'fix', fix: 10 }, chg) => P.buildPrice(W.makeContext(doc(closes, chg), 'D'), type, opt(o)[type]);
const pair = r => r.bars.map(b => [Number(b[0].slice(8)), b[1], b[4]]);
"""


class PriceChartsTest(unittest.TestCase):
    run_js = base.WorkbenchJsTest.run_js

    def test_renko(self):
        out = self.run_js(SETUP + """
        // 一天跳兩格就畫兩塊；反向要退兩格才換色
        const r = go('renko', [100, 105, 112, 131, 125, 119, 108, 121]);
        out.a = pair(r); out.from = r.cols.map(k => [Number(k.from.slice(8)), Number(k.d.slice(8))]);
        out.none = go('renko', [100, 101, 99, 103]).bars.length;
        const q = go('renko', [100, 103, 105, 108], { m: 'pct', pct: 2 }); out.pct = q.bars.map(b => b[4] / b[1] - 1);""")
        self.assertEqual(out["a"], [[3, 100, 110], [4, 110, 120], [4, 120, 130], [7, 120, 110]])
        self.assertEqual(out["from"], [[1, 3], [3, 4], [3, 4], [4, 7]])
        self.assertEqual(out["none"], 0)
        self.assertTrue(out["pct"] and all(abs(p - 0.02) < 2e-4 for p in out["pct"]), out["pct"])

    def test_line_break(self):
        out = self.run_js(SETUP + "out.a = pair(go('break', [10, 12, 11, 13, 15, 12.5, 9, 16], { n: 3 })); out.b = pair(go('break', [10, 12, 11, 13, 15, 12.5, 9, 16], { n: 1 }));")
        self.assertEqual(out["a"], [[2, 10, 12], [4, 12, 13], [5, 13, 15], [7, 13, 9], [8, 13, 16]])
        self.assertEqual(out["b"][:4], [[2, 10, 12], [4, 12, 13], [5, 13, 15], [6, 13, 12.5]])

    def test_kagi(self):
        out = self.run_js(SETUP + "const r = go('kagi', [100, 104, 111, 125, 118, 114, 90, 99, 101, 130]); out.a = pair(r); out.parts = r.cols.map(k => k.parts);")
        self.assertEqual(out["a"], [[4, 100, 125], [7, 125, 90], [10, 90, 130]])
        # 跌破起點變細，漲過前一個高點變粗
        self.assertEqual(out["parts"], [[[100, 125, True]], [[125, 100, True], [100, 90, False]], [[90, 125, False], [125, 130, True]]])

    def test_point_and_figure(self):
        out = self.run_js(SETUP + "out.a = go('pf', [100, 121, 135, 111, 104, 99, 128, 130]).cols.map(k => [k.up ? 'X' : 'O', k.lo, k.hi, Number(k.d.slice(8))]);")
        # 從 130 退 3 格是 100，104 還不算；反彈到 128 也還不到 3 格
        self.assertEqual(out["a"], [["X", 11, 13, 3], ["O", 10, 12, 6], ["X", 11, 13, 8]])

    def test_split_starts_over(self):
        out = self.run_js(SETUP + """
        // 第 4 天一股拆兩股：不能畫成跌一半
        const r = go('renko', [100, 112, 121, 60.5, 71, 82], undefined, { 3: 0 }); out.a = pair(r); out.seg = r.seg; out.first = r.cols.map(k => Boolean(k.first)); out.fresh = r.fresh;
        out.wait = go('renko', [100, 112, 121, 60.5, 61], undefined, { 3: 0 }).fresh;""")
        self.assertEqual(out["a"], [[2, 100, 110], [3, 110, 120], [5, 60, 70], [6, 70, 80]])
        self.assertEqual((out["seg"], out["first"], out["fresh"], out["wait"]), ([0, 2], [True, False, True, False], False, True))

    def test_settings_and_replay(self):
        out = self.run_js(SETUP + """
        out.bad = P.cleanPriceOpts({ renko: { m: 'x', pct: -5, fix: 'abc' }, pf: { rev: 99, pct: '3' }, kagi: null });
        out.layout = W.cleanLayout({ type: 'pf', price: { pf: { rev: 2, m: 'fix', fix: 5 } } }).price.pf; out.old = W.cleanLayout({ type: 'renko' }).price.renko.m;
        const c = Array.from({ length: 200 }, (_, i) => Math.round((100 + 20 * Math.sin(i / 9) + 7 * Math.sin(i / 2.3)) * 100) / 100), o = P.cleanPriceOpts(), all = W.makeContext(doc(c), 'D');
        out.moved = []; out.counts = {};
        for (const t of P.PRICE_TYPES) {   // 回放到一半，已經畫好的格子要跟全部畫完時一樣
          const full = P.buildPrice(all, t, o[t]), half = P.buildPrice(W.makeContext(doc(c), 'D', day(120)), t, o[t], all.bars);
          out.counts[t] = [half.cols.length > 3, full.cols.length > half.cols.length];
          half.cols.slice(0, -1).forEach((k, i) => { if (JSON.stringify(k) !== JSON.stringify(full.cols[i])) out.moved.push([t, i]); });
        }
        // 固定金額填太小，自動放大，不會畫出幾萬格
        out.min = P.buildPrice(all, 'renko', opt({ m: 'fix', fix: 0.01 }).renko).box.fix > 0.2;""")
        self.assertEqual((out["bad"]["renko"], out["bad"]["pf"]["rev"], out["bad"]["pf"]["pct"]), ({"m": "auto", "pct": 0.2, "fix": 10}, 10, 3))
        self.assertEqual((out["layout"]["rev"], out["layout"]["fix"], out["old"]), (2, 5, "auto"))
        self.assertEqual(out["moved"], [])
        self.assertEqual(out["counts"], {t: [True, True] for t in ("renko", "break", "kagi", "pf")})
        self.assertTrue(out["min"])

    def test_studies_drawings_compare(self):
        out = self.run_js(SETUP + """
        const { STUDIES } = await import(B + 'studies.js'), { Drawings } = await import(B + 'drawings.js');
        const c = Array.from({ length: 200 }, (_, i) => 100 + 20 * Math.sin(i / 9)), raw = W.makeContext(doc(c), 'D'), price = P.cleanPriceOpts();
        out.same = W.chartContext(raw, 'step', price, raw.bars) === raw;
        const x = W.chartContext(raw, 'renko', price, raw.bars), all = STUDIES.map(s => ({ key: s.key, p: {} }));
        const r = W.buildStudies(x, all, false, 'renko'); out.on = [...r.overlays, ...r.panes].map(s => s.key); out.unfit = r.unfit.length + out.on.length === all.length;
        out.bad = [...r.overlays, ...r.panes].filter(s => s.series.some(q => q.values && q.values.length < x.bars.length) || /undefined|NaN/.test(JSON.stringify(s.legend(x.bars.length - 1)))).map(s => s.key);
        out.pf = W.buildStudies(W.chartContext(raw, 'pf', price, raw.bars), all, false, 'pf').unfit.length === all.length;
        out.allow = [W.canCompare('renko'), W.canCompare('line'), W.canDraw('kagi', 'avwap'), W.canDraw('kagi', 'trend'), W.canDraw('candle', 'avwap')];
        out.csv = [W.csvRows(raw.doc, x.raw, 'D').length - 3, raw.bars.length];
        // 同一天有好幾塊磚：圖形要停在價格最近的那一塊
        const times = ['2026-01-02', '2026-01-05', '2026-01-05', '2026-01-05', '2026-01-09'], bars = [[100, 110], [110, 120], [120, 130], [130, 140], [140, 150]].map(([a, z], i) => [times[i], a, z, a, z, 0]);
        const chart = { times, bars, indexOfTime: t => { const i = times.findIndex(q => q >= t); return i < 0 ? null : i; } }, d = new Drawings({});
        out.idx = [[times[1], 112], [times[1], 128], [times[1], 139], [times[1], 500], ['2026-01-06', 100], ['2027-01-01', 1]].map(([q, p]) => d._idx(chart, { d: q, p }));""")
        self.assertTrue(out["same"] and out["unfit"] and out["pf"])
        self.assertIn("rsi", out["on"])
        self.assertFalse({"vol", "insti", "margin", "vprofile", "events"} & set(out["on"]))
        self.assertEqual(out["bad"], [])
        self.assertEqual(out["allow"], [False, True, False, True, True])
        self.assertEqual(out["csv"][0], out["csv"][1])
        self.assertEqual(out["idx"], [1, 2, 3, 3, 4, 4])


if __name__ == "__main__":
    unittest.main()
