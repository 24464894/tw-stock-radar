"""美股的模擬帳本 (site/js/paperUs.js)：美元、美東時間、拆股、只有最近幾天股價。台股的規則在 test_research_js.py。"""
import unittest

from tests.test_workbench_js import WorkbenchJsTest as _Base

SETUP = """
const U = await import(B + 'paperUs.js'), P = await import(B + 'paper.js');
const T = (d, t = '00:00') => Date.parse(`${d}T${t}:00Z`);
const bars = (...l) => ({ bars: l.map(([d, o, h, lo, c]) => [d, o, h, lo, c, 1000]) });
const order = (s, o, at) => { const x = P.makeOrder(s, P.settle ? { pos: new Map([['NVDA', { qty: 1e9 }]]) } : null, { type: 'open', side: 'buy', code: 'NVDA', ...o, at }, new Set(['NVDA', 'BRK.B'])); return { ...s, orders: [...s.orders, x] }; };
"""


class PaperUsTest(unittest.TestCase):
    def js(self, body):
        return _Base.run_js(self, SETUP + body)

    def test_new_york_time(self):
        out = self.js("""
        out.off = ['2026-03-07', '2026-03-08', '2026-10-31', '2026-11-01', '2027-03-14', '2027-11-07'].map(U.eastern);
        const m = U.US([]); out.cut = [m.cutoff('2026-12-30', 'open'), m.cutoff('2026-07-01', 'close')].map(t => new Date(t).toISOString());
        out.day = ['2026-12-30T04:00:00Z', '2026-12-30T05:00:00Z', '2026-07-01T03:59:00Z', '2026-07-01T04:00:00Z'].map(t => m.dayOf(Date.parse(t)));""")
        self.assertEqual(out["off"], [5, 4, 4, 5, 4, 5])
        self.assertEqual(out["cut"], ["2026-12-30T14:30:00.000Z", "2026-07-01T19:50:00.000Z"])
        self.assertEqual(out["day"], ["2026-12-29", "2026-12-30", "2026-06-30", "2026-07-01"])

    def test_buy_fee_and_sell(self):
        out = self.js("""
        let s = U.start(10000, 0.5, T('2026-12-28', '15:00'));                       // 美東 10:00，那天的開盤價已經過了
        s = order(s, { qty: 10 }, T('2026-12-28', '15:00')); s = order(s, { qty: 5, code: 'BRK.B', type: 'limit', limit: 90 }, T('2026-12-28', '15:00'));
        const docs = new Map([['NVDA', bars(['2026-12-28', 100, 100, 100, 100], ['2026-12-29', 200, 220, 190, 210.5], ['2026-12-30', 211, 211, 205, 207])], ['BRK.B', bars(['2026-12-29', 100, 100, 91, 95], ['2026-12-30', 95, 96, 89, 92])]]);
        const r = U.settle(s, docs, []); out.orders = r.state.orders.map(o => [o.code, o.d, o.px, o.fee, o.tax]); out.cash = r.book.cash; out.curve = r.curve; out.equity = r.equity;
        const again = U.settle(U.clean(JSON.parse(JSON.stringify(r.state))), docs, []); out.again = [again.changed, again.equity];
        out.tw = P.clean(r.state).orders.map(o => o.code);""")
        self.assertEqual(out["orders"], [["NVDA", "2026-12-29", 200, 10, 0], ["BRK.B", "2026-12-30", 90, 2.25, 0]])
        self.assertAlmostEqual(out["cash"], 10000 - 2010 - 452.25)
        self.assertEqual(out["curve"], [["2026-12-28", 10000], ["2026-12-29", 7990 + 2105], ["2026-12-30", 7537.75 + 2070 + 460]])
        self.assertEqual(out["again"], [0, out["equity"]])                                      # 再算一次不會變，也不用再存
        self.assertEqual(out["tw"], ["NVDA"])                                                   # 台股的帳本認不得 BRK.B

    def test_old_days_come_from_the_book(self):
        """股價只剩最近幾天：以前成交的還在，以前的總資產從帳本來"""
        out = self.js("""
        let s = order(U.start(1000, 0, T('2026-12-01')), { qty: 2 }, T('2026-12-01'));
        const old = new Map([['NVDA', bars(['2026-12-01', 100, 100, 100, 100], ['2026-12-02', 110, 110, 110, 110])]]);
        const a = U.settle(s, old, []), now = new Map([['NVDA', bars(['2027-02-01', 150, 150, 150, 150], ['2027-02-02', 160, 160, 160, 160])]]);
        const b = U.settle(U.clean(a.state), now, []); out.curve = b.curve; out.qty = b.book.pos.get('NVDA').qty; out.cash = b.book.cash;
        const none = U.settle(U.clean(b.state), new Map(), []); out.none = [none.curve.length, none.equity];""")
        self.assertEqual(out["curve"], [["2026-12-01", 1000], ["2026-12-02", 1020], ["2027-02-01", 1100], ["2027-02-02", 1120]])
        self.assertEqual((out["qty"], out["cash"]), (2, 800))
        self.assertEqual(out["none"], [4, 1000])                                                # 完全沒有股價：用成本算，不會變成 0

    def test_split(self):
        """1 股拆 4 股：庫存變 4 倍、等待中的限價單也換算，而且只換一次；網站檔案裡還原過的價格要換回當時的"""
        out = self.js("""
        const doc = { days: ['2026-12-28', '2026-12-29', '2026-12-30'], stocks: [{ code: 'NVDA', bars: [[100, 100, 100, 100, 400], [101, 101, 101, 101, 400], [102, 102, 102, 102, 100]] }] }, splits = [['NVDA', '2026-12-30', 4], ['AAA', '2026-12-29', 9]];
        const raw = U.rawBars(doc, 'NVDA', splits); out.raw = raw.map(b => [b[4], b[5]]);
        let s = order(U.start(10000, 0, T('2026-12-28', '03:00')), { qty: 3 }, T('2026-12-28', '03:00')); s = order(s, { side: 'sell', type: 'limit', limit: 480, qty: 3 }, T('2026-12-28', '15:00'));
        const r = U.settle(s, new Map([['NVDA', { bars: raw }]]), splits), w = x => { const o = x.state.orders.at(-1); return [o.qty, o.limit, o.st, o.split]; };
        out.fill = r.state.orders[0].px; out.pos = r.book.pos.get('NVDA'); out.wait = w(r); out.curve = r.curve;
        const again = U.settle(U.clean(r.state), new Map([['NVDA', { bars: raw }]]), splits); out.again = [w(again), again.book.pos.get('NVDA').qty, again.changed];
        const gone = U.settle(U.clean(r.state), new Map([['NVDA', bars(['2027-02-01', 130, 130, 119, 130])]]), splits); out.gone = [gone.book.pos.size, gone.state.orders.at(-1).px, gone.book.cash];""")
        self.assertEqual(out["raw"], [[400, 100], [404, 100], [102, 100]])
        self.assertEqual((out["fill"], out["pos"]["qty"], out["pos"]["cost"]), (400, 12, 1200))
        self.assertEqual(out["wait"], [12, 120, "wait", "2026-12-30"])
        self.assertEqual([c[1] for c in out["curve"]], [10000, 10012, 8800 + 12 * 102])
        self.assertEqual(out["again"], [[12, 120, "wait", "2026-12-30"], 12, 0])
        self.assertEqual(out["gone"], [0, 130, 8800 + 12 * 130])

    def test_book_only_keeps_what_it_knows(self):
        out = self.js("""
        out.bad = [U.clean(null).cash, U.clean({ cash: 1, fee: 99, curve: [['x', 1], ['2026-12-01', 'a'], ['2026-12-01', 5]], orders: [{ id: 'a', code: '2330', side: 'buy', type: 'open', qty: 1 }, { id: 'b', code: 'BRK.B', side: 'buy', type: 'open', qty: 1.5, at: 1 }] })];""")
        first, s = out["bad"]
        self.assertEqual((first, s["cash"], s["fee"], s["curve"], [(o["code"], o["qty"]) for o in s["orders"]]), (10000, 100, 5, [["2026-12-01", 5]], [("BRK.B", 1)]))
        self.assertNotIn("discount", s)


if __name__ == "__main__":
    unittest.main()
