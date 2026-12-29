"""用 node 測財報頁、模擬交易、公告期限的計算（不含畫面）。"""
import unittest

from tests.test_workbench_js import WorkbenchJsTest as _Base


class ResearchJsTest(unittest.TestCase):
    run_js = _Base.run_js

    def test_finmind_rows(self):
        """數字取自 FinMind 實際回傳的欄位名稱；台積電 2026 前三季單季 EPS 加起來等於官方累計 78.75（四捨五入差 0.01）。"""
        out = self.run_js("""
        const L = await import(B + 'longHistory.js');
        const q = (date, o) => Object.entries(o).map(([type, value]) => ({ date, type, value }));
        out.fin = L.toFin([...q('2026-09-30', { Revenue: 1.494243e12, GrossProfit: 9.92379e11, OperatingIncome: 8.76445e11, IncomeAfterTaxes: 7.63e11, EquityAttributableToOwnersOfParent: 7.63064e11, EPS: 29.43 }),
          ...q('2026-06-30', { Revenue: 1.06275e11, IncomeAfterTax: 6.384e10, EPS: 4.27 }), ...q('2026-03-31', { TAX: 1 })]);
        out.rev = L.toRev([{ revenue_year: 2025, revenue_month: 11, revenue: 1e10 }, { revenue_year: 2026, revenue_month: 11, revenue: 1.5e10 }]);
        out.div = L.toDiv([{ year: '114年第3季', CashEarningsDistribution: 5, CashStatutorySurplus: 1 }, { year: '114年第4季', CashEarningsDistribution: 6.00003573 }, { year: '113年', StockEarningsDistribution: .5 }, { year: '112年' }]);
        out.per = L.toPer([{ date: '2026-12-24', PER: 0, PBR: 1.2, dividend_yield: 0 }]);""")
        self.assertEqual(out["fin"], [["2026Q2", 1062.75, None, None, 638.4, 4.27, 638.4], ["2026Q3", 14942.43, 9923.79, 8764.45, 7630.64, 29.43, 7630]])
        self.assertEqual(out["rev"], [["2025-11", 100, None], ["2026-11", 150, 50]])
        self.assertEqual(out["div"], [[2024, 0, 0.5, 1], [2025, 12, 0, 2]])
        self.assertEqual(out["per"], [["2026-12-24", None, 1.2, 0]])

    def test_bands_rank_deadlines(self):
        out = self.run_js("""
        const F = await import(B + 'fundamentals.js'), M = await import(B + 'market.js');
        const per = Array.from({ length: 101 }, (_, i) => [`d${String(i).padStart(3, '0')}`, i === 50 ? null : 10 + i / 10, 2]), px = new Map(per.map(r => [r[0], (r[1] ?? 0) * 5]));
        const b = F.bands(per, px); out.mult = b.mult.map(v => +v.toFixed(2)); out.base = [b.base[0], b.base[50], +b.base[100].toFixed(6)]; out.now = [b.now, b.below]; out.few = F.bands(per.slice(0, 20), px);
        const rows = [['A', 5], ['B', 1], ['C', null], ['D', 3]].map(([code, pe]) => ({ code, pe })); const r = F.rankIn(rows, 'pe', 'A'); out.rank = [r.rank, r.n, r.mid]; out.no = F.rankIn(rows, 'pe', 'C');
        out.dl = M.deadlines('2026-11-01', 40).map(d => [d.date, d.what, d.who, d.left]);""")
        self.assertEqual(out["mult"], [10.99, 12.97, 15, 17.03, 19.01])
        self.assertEqual(out["base"], [5, None, 5])
        self.assertEqual((out["now"], out["few"]), ([20, 99], None))
        self.assertEqual((out["rank"], out["no"]), ([3, 3, 3], None))
        # 2026 年第 3 季：11/14 是週六 → 11/16；金控 11/29 是週日 → 11/30（證交所 2026-11-02 公布的日期）
        self.assertEqual(out["dl"], [["2026-11-10", "10 月營收", "全部公司", 9], ["2026-11-16", "第 3 季財報", "金控以外", 15], ["2026-11-30", "第 3 季財報", "金控", 29], ["2026-12-10", "11 月營收", "全部公司", 39]])

    PAPER = """
        const P = await import(B + 'paper.js'); const T = s => Date.parse(s + '+08:00');
        const doc = bars => ({ bars }), D = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
        const flat = (o) => doc(D.map((d, i) => [d, o[i][0], o[i][1], o[i][2], o[i][3], 1000, i ? o[i][3] - o[i - 1][3] : 0]));
        const A = flat([[100, 101, 99, 100], [102, 105, 101, 104], [103, 106, 95, 96], [97, 99, 96, 98]]);
        const ord = (id, side, type, qty, at, x = {}) => ({ id, code: '2330', side, type, qty, at: T(at), st: 'wait', ...x });
        const go = (orders, docs = new Map([['2330', A]]), ex = [], cash = 1000000) => P.settle({ ...P.fresh(cash, 60, T('2026-12-21T08:00:00')), orders }, docs, ex);
    """

    def test_paper_fills(self):
        out = self.run_js(self.PAPER + """
        const r = go([ord('a', 'buy', 'open', 1000, '2026-12-21T20:00:00'), ord('b', 'buy', 'close', 100, '2026-12-22T13:00:00'), ord('c', 'buy', 'close', 100, '2026-12-22T13:30:00'),
          ord('d', 'buy', 'limit', 1000, '2026-12-22T10:00:00', { limit: 97 }), ord('e', 'buy', 'limit', 1000, '2026-12-21T20:00:00', { limit: 90 }), ord('f', 'sell', 'open', 1100, '2026-12-23T20:00:00')]);
        out.o = r.state.orders.map(o => [o.id, o.st, o.d ?? null, o.px ?? null, o.fee ?? null, o.tax ?? null]);
        out.cash = r.book.cash; out.qty = r.book.pos.get('2330').qty; out.curve = r.curve.length; out.eq = r.equity; out.days = r.curve.map(c => c[0]);
        const again = P.settle(P.clean(JSON.parse(JSON.stringify(r.state))), new Map([['2330', A]])); out.same = [again.changed, again.equity === r.equity, again.book.realized === r.book.realized, JSON.stringify(again.curve) === JSON.stringify(r.curve)];
        out.costs = [P.costs('buy', '2330', 1, 10, 60), P.costs('sell', '0050', 1000, 100, 60), P.costs('sell', '2330', 1000, 100, 100)];""")
        # a 隔天開盤 102；b 當天 13:25 前下 → 當天收盤 104；c 13:30 才下 → 再下一天；d 盤中下的限價單從隔天算，最低 95 碰到 97；e 沒碰到
        self.assertEqual([o[:4] for o in out["o"]], [["a", "done", "2026-12-22", 102], ["b", "done", "2026-12-22", 104], ["c", "done", "2026-12-23", 96], ["d", "done", "2026-12-23", 97], ["e", "wait", None, None], ["f", "done", "2026-12-24", 97]])
        self.assertEqual(out["o"][0][4:], [87, 0])            # 102000 × 0.1425% × 0.6 = 87.2
        self.assertEqual(out["o"][5][4:], [91, 320])          # 106700 × 0.3% = 320.1
        spent = 102000 + 87 + 10400 + 8 + 9600 + 8 + 97000 + 82
        self.assertAlmostEqual(out["cash"], 1000000 - spent + 106700 - 91 - 320)
        self.assertEqual((out["qty"], out["curve"]), (1100, 4))
        self.assertAlmostEqual(out["eq"], out["cash"] + 1100 * 98)
        self.assertEqual(out["same"], [0, True, True, True])   # 重算一次結果一樣
        self.assertEqual(out["costs"], [{"fee": 1, "tax": 0}, {"fee": 85, "tax": 100}, {"fee": 142, "tax": 300}])

    def test_paper_limits_and_events(self):
        out = self.run_js(self.PAPER + """
        const up = doc([['2026-12-21', 100, 100, 100, 100, 9, 0], ['2026-12-22', 110, 110, 110, 110, 9, 10], ['2026-12-23', 115, 118, 114, 117, 9, 7]]);
        out.lock = go([ord('a', 'buy', 'open', 10, '2026-12-21T20:00:00')], new Map([['2330', up]])).state.orders[0].d;           // 12/22 整天鎖漲停
        out.poor = go([ord('a', 'buy', 'open', 1000, '2026-12-21T20:00:00')], undefined, [], 50000).state.orders[0];
        const div = go([ord('a', 'buy', 'open', 1000, '2026-12-21T20:00:00'), ord('b', 'buy', 'open', 1000, '2026-12-22T20:00:00')], undefined, [{ code: '2330', date: '2026-12-23', cash: 2.5, stock: 0.1 }]);
        out.div = [div.state.divs, div.book.dividends, div.book.pos.get('2330').qty];      // 除息日當天才買的沒有股利
        out.once = P.settle(div.state, new Map([['2330', A]]), [{ code: '2330', date: '2026-12-23', cash: 2.5, stock: 0.1 }]).state.divs.length;
        const cut = doc([['2026-12-21', 100, 100, 100, 100, 9, 0], ['2026-12-22', 100, 101, 99, 100, 9, 0], ['2026-12-23', 25, 26, 24, 25, 9, null]]);
        const sp = go([ord('a', 'buy', 'open', 1000, '2026-12-21T20:00:00')], new Map([['2330', cut]])); out.split = [sp.state.orders[1].px, sp.state.orders[1].d, sp.book.pos.size, Math.round(sp.book.realized)];
        out.splitAgain = P.settle(sp.state, new Map([['2330', cut]])).changed;
        const book = { pos: new Map([['2330', { qty: 1000, cost: 1 }]]) }, s = { ...P.fresh(), orders: [ord('w', 'sell', 'limit', 600, '2026-12-24T20:00:00', { limit: 200 })] }, known = new Map([['2330', 1]]);
        out.err = [{ code: 'X', qty: 1 }, { code: '2330', side: 'sell', qty: 500 }, { code: '2330', side: 'buy', type: 'limit', qty: 1 }, { code: '2330', qty: 0 }].map(o => { try { P.makeOrder(s, book, o, known); return null; } catch (e) { return e.message; } });
        out.clean = P.clean({ cash: 'x', orders: [{ id: 'a', code: '<b>', side: 'buy', type: 'open', qty: 1 }, { id: 'b', code: '2330', side: 'buy', type: 'open', qty: 5, st: 'done', px: -1, d: 'x' }] });
        out.dd = P.drawdown([[0, 100], [1, 120], [2, 90], [3, 110]]);""")
        self.assertEqual(out["lock"], "2026-12-23")
        self.assertEqual((out["poor"]["st"], out["poor"]["note"]), ("miss", "現金不夠"))
        self.assertEqual(out["div"], [[{"code": "2330", "d": "2026-12-23", "qty": 1000, "cash": 2500, "shares": 100}], 2500, 2100])
        self.assertEqual(out["once"], 1)
        self.assertEqual(out["split"][:3], [100, "2026-12-23", 0])
        self.assertLess(out["split"][3], 0)
        self.assertEqual(out["splitAgain"], 0)
        self.assertEqual([bool(e) for e in out["err"]], [True] * 4)
        self.assertIn("400", out["err"][1])
        self.assertEqual((out["clean"]["cash"], [(o["id"], o["st"]) for o in out["clean"]["orders"]]), (1000000, [("b", "wait")]))
        self.assertAlmostEqual(out["dd"], -25)

    def test_paper_stays_local_until_the_database_knows_it(self):
        out = self.run_js("""
        const U = await import(B + 'userdata.js'); let allow = false; const saved = [], rows = [];
        const be = { load: async () => rows, save: async (k, key, d) => { if (k === 'paper' && !allow) throw new Error('check constraint'); saved.push(k); }, remove: async () => {} };
        await U.attach(be); U.set('paper', 'main', { v: 1 }); U.set('alerts', 'main', { a: 1 }); await U.flush();
        out.first = [U.syncStatus(), U.syncStatus('paper'), U.get('paper', 'main'), saved.slice()];
        U.set('paper', 'main', { v: 2 }); U.detach(); out.kept = U.get('paper', 'main');
        await U.attach(be); out.again = [U.syncStatus('paper'), U.get('paper', 'main')];
        U.detach(); allow = true; await U.attach(be); out.moved = [U.syncStatus('paper'), U.get('paper', 'main'), mem.size];""")
        self.assertEqual(out["first"], ["cloud", "no-table", {"v": 1}, ["alerts"]])
        self.assertEqual(out["kept"], {"v": 2})
        self.assertEqual(out["again"], ["no-table", {"v": 2}])
        self.assertEqual(out["moved"], ["cloud", {"v": 2}, 0])

    def test_holdings_are_never_lost(self):
        """登入時兩邊合併、存之前先拿最新的、沒傳成功的不會被舊的蓋掉、資料庫還不認得就留在這台裝置。"""
        out = self.run_js("""
        const U = await import(B + 'userdata.js'), K = await import(B + 'holdingsBook.js');
        const f = (d, code, qty = 1000) => ({ k: 'b', d, code, qty, px: 10, fee: 0, tax: 0 }), codes = () => K.load().rows.map(r => r.code);
        let db = { v: 1, discount: 28, rows: [['2026-01-05', '1101', 'b', 1, 1, 0, 0]] }, down = false, allow = true;
        const be = { load: async () => (db ? [{ kind: 'holdings', key: 'main', data: structuredClone(db) }] : []), save: async (k, key, d) => { if (down || !allow) throw new Error('no'); db = structuredClone(d); }, remove: async () => { db = null; } };
        await K.put(f('2026-02-05', '2330')); await K.put(f('2026-01-06', '2317')); out.local = [codes(), K.where()];
        await U.attach(be); out.merged = [codes(), K.load().discount, db.rows.length, mem.size, K.where()];
        db.rows.push(['2026-03-05', '2454', 'b', 1, 1, 0, 0]);                                       // 別台裝置加了一筆
        await K.put(f('2026-04-06', '0050')); await U.flush(); out.both = [codes(), db.rows.length];
        down = true; await K.put(f('2026-05-05', '6488')); await U.flush(); await K.refresh(); out.kept = [codes().length, db.rows.length];
        down = false; await U.flush(); out.retried = db.rows.length;
        const old = K.load().rows[0]; await K.put({ ...old, qty: 7 }, old); out.edit = K.load().rows[0].qty; out.stale = await K.remove(old).then(() => 'gone', e => e.message);
        await K.remove(K.load().rows[0]); out.left = codes().length; K.clear(); await U.flush(); out.cleared = [codes().length, db];
        U.detach(); allow = false; await K.put(f('2026-02-05', '2330')); await U.attach(be); out.noTable = [K.where(), codes()]; K.clear(); out.gone = mem.size;""")
        self.assertEqual(out["local"], [["2317", "2330"], "local"])
        self.assertEqual(out["merged"], [["1101", "2317", "2330"], 28, 3, 0, "cloud"])
        self.assertEqual(out["both"], [["1101", "2317", "2330", "2454", "0050"], 5])
        self.assertEqual((out["kept"], out["retried"]), ([6, 5], 6))
        self.assertEqual(out["edit"], 7)
        self.assertIn("改過", out["stale"])
        self.assertEqual((out["left"], out["cleared"]), (5, [0, None]))
        self.assertEqual((out["noTable"], out["gone"]), (["no-table", ["2330"]], 0))


if __name__ == "__main__":
    unittest.main()
