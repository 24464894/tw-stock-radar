"""定期定額試算：買進日、手續費、股利再投入、分割都要算對，查不到參考價的不能混進去。"""
import unittest
from datetime import date, timedelta

from tests.test_workbench_js import WorkbenchJsTest as _Base

SETUP = """
const D = await import(B + 'dca.js'), A = await import(B + 'adjust.js');
const bar = (d, c, chg) => [d, c, c, c, c, 1, chg];
const fin = (div = [], share = []) => [A.finSource({ div, share })];
"""
FEE = 0.001425


class DcaJsTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, SETUP + body)

    def test_buy_days(self):
        out = self.run_js("""
        out.ten = D.monthly('2016-12-30', '2026-12-30', 6).length; out.ends = [D.monthly('2016-12-30', '2026-12-30', 6)[0], D.monthly('2016-12-30', '2026-12-30', 6).at(-1)];
        out.edge = D.monthly('2025-12-06', '2026-02-06', 6);
        // 6 號沒開盤，買下一個有成交的日子；2 月整個月沒成交，兩次的錢一起在 3 月買
        const days = [['2025-12-30', 10, 10], ['2026-01-05', 10, 10], ['2026-01-08', 20, 20], ['2026-01-30', 20, 20], ['2026-03-09', 40, 40], ['2026-03-31', 40, 40]];
        const r = D.backtest(days, { amount: 1000, years: 1, day: 6 }); out.r = [r.from, r.n, r.paid, r.value, r.short, r.year, r.byYear.map(y => y.year)];
        out.leap = D.backtest([['2023-02-28', 1, 1], ['2024-02-29', 1, 1]], { amount: 100, years: 1, day: 28 }).n;""")
        self.assertEqual([out["ten"], out["ends"]], [120, ["2017-01-06", "2026-12-06"]])        # 十年剛好 120 次
        self.assertEqual(out["edge"], ["2026-01-06", "2026-02-06"])
        self.assertEqual(out["r"][:3] + out["r"][4:], ["2026-01-08", 3, 3000, True, None, [2026]])
        self.assertAlmostEqual(out["r"][3], (1000 / 20 + 2000 / 40) / (1 + FEE) * 40)
        self.assertEqual(out["leap"], 12)

    def test_same_as_buying_shares_one_by_one(self):
        """用另一種算法核對：真的一股一股記，除息拿到現金就照參考價再買，分割就把股數乘上去"""
        days, d, i = [], date(2020, 1, 1), 0
        px, div, share, prev = [], [], [], None
        while d <= date(2025, 6, 30):
            if d.weekday() < 5:
                c = round(50 + 20 * ((i * 37) % 101) / 101 + i * 0.02, 2) if i % 9 else (prev or 50)
                c = max(min(c, (prev or c) * 1.08), (prev or c) * 0.92)
                if len(px) in (300, 620, 990):                       # 除息 2 元
                    ref = prev - 2; div.append([d.isoformat(), prev, ref, "息"]); c = ref * 1.01; px.append([d.isoformat(), c, None])
                elif len(px) == 800:                                 # 1 拆 4
                    share.append([d.isoformat(), prev, prev / 4]); c = prev / 4; px.append([d.isoformat(), c, None])
                else:
                    px.append([d.isoformat(), c, 0 if prev is None else c - prev])
                prev = c; i += 1
            d += timedelta(days=1)
        import json
        out = self.run_js(f"""
        const px = {json.dumps(px)}, p = D.prices(px.map(x => bar(...x)), fin({json.dumps(div)}, {json.dumps(share)}));
        const r = D.backtest(p.days, {{ amount: 3000, years: 5, day: 15 }}); out.stop = p.stop;
        out.r = {{ n: r.n, paid: r.paid, value: r.value, plain: r.plain, short: r.short, year: r.year, last: r.path.at(-1), rows: r.byYear, worst: r.worst, lows: Math.min(...r.path.map(x => x[2] / x[1])) }};""")
        r = out["r"]
        dv, sp = {x[0]: x for x in div}, {x[0]: x for x in share}
        def play(reinvest):
            q, n, due, flows = 0.0, 0, [date(2020 + (6 + k) // 12, (6 + k) % 12 + 1, 15).isoformat() for k in range(60)], []
            for day, c, _ in px:
                if day in dv and reinvest:
                    q += q * 2 / dv[day][2]
                if day in sp:
                    q *= 4
                while n < 60 and due[n] <= day and day > "2020-06-30":
                    q += 3000 / (1 + FEE) / c; n += 1; flows.append(day)
            return q * px[-1][1], flows
        value, flows = play(True)
        self.assertEqual([r["n"], r["paid"], r["short"], out["stop"]], [60, 180000, False, None])
        self.assertAlmostEqual(r["value"], value, places=4)
        self.assertAlmostEqual(r["plain"], play(False)[0], places=4)
        # 年化：用這個報酬率把每次投入滾到最後，會等於現在值
        end = date.fromisoformat(px[-1][0])
        grown = sum(3000 * (1 + r["year"] / 100) ** ((end - date.fromisoformat(f)).days / 365) for f in flows)
        self.assertAlmostEqual(grown / value, 1, places=6)
        self.assertEqual(r["rows"][0]["value"], r["value"]); self.assertEqual([x["year"] for x in r["rows"]], [2025, 2024, 2023, 2022, 2021, 2020])
        self.assertAlmostEqual(r["worst"]["ret"], (r["lows"] - 1) * 100)

    def test_us_same_as_buying_shares_one_by_one(self):
        """美股：台幣照當天匯率換美元，股利扣 30% 的稅、照除息後的價格再買，最後換回台幣"""
        import json
        days, d = [], date(2022, 1, 3)
        while d <= date(2026, 6, 30):
            if d.weekday() < 5:
                days.append(d.isoformat())
            d += timedelta(days=1)
        close = [round(100 + 30 * ((i * 37) % 101) / 101 + i * 0.05, 2) for i in range(len(days))]
        cash = {i: 1.2 for i in range(40, len(days), 64)}
        adj, f = [0.0] * len(days), 1.0
        for i in range(len(days) - 1, -1, -1):
            adj[i] = round(close[i] * f, 4)
            if i in cash:
                f *= 1 - cash[i] / close[i - 1]
        fx = [[x, round(28 + i * 0.004, 3)] for i, x in enumerate(days) if i % 7 != 3]             # 有幾天沒有匯率
        bars = [[x, c, c, c, c, 1, a] for x, c, a in zip(days, close, adj)]
        out = self.run_js(f"""
        const {{ rates }} = await import(B + 'fx.js'), bars = {json.dumps(bars)}, fx = rates({{ rows: {json.dumps(fx)} }});
        const p = D.usPrices(bars, fx), r = D.backtest(p.days, {{ amount: 6000, years: 3, day: 10, fee: D.US_FEE }}); out.r = [r.n, r.paid, r.value, r.plain, p.noDiv, p.stop];
        out.short = D.usPrices(bars, rates({{ rows: {json.dumps(fx[300:])} }})).stop; out.bad = D.usPrices(bars.map((b, i) => [...b.slice(0, 6), i === 5 ? null : b[6]]), fx); out.bad = [out.bad.noDiv, out.bad.days[9][1] === out.bad.days[9][2]];""")

        def rate(x):
            return [v for k, v in fx if k <= x][-1]

        def play(with_div):
            q, due = 0.0, [x.isoformat() for y in range(2023, 2027) for m in range(1, 13) for x in [date(y, m, 10)] if "2023-06-30" < x.isoformat() <= days[-1]]
            n = 0
            for i, x in enumerate(days):
                if i in cash and with_div:
                    q += q * cash[i] * 0.7 / (close[i - 1] - cash[i])
                while n < len(due) and due[n] <= x and x > "2023-06-30":
                    q += 6000 / 1.001 / rate(x) / close[i]; n += 1
            return n, q * close[-1] * rate(days[-1])
        n, value = play(True)
        self.assertEqual([out["r"][0], out["r"][1], *out["r"][4:]], [36, 216000, False, None])
        self.assertEqual(n, 36)
        self.assertLess(abs(out["r"][2] / value - 1), 1e-4)                                    # 股利是從四捨五入過的還原價反推的，差一點點
        self.assertAlmostEqual(out["r"][3], play(False)[1], places=4)
        self.assertGreater(value, out["r"][3])
        self.assertTrue(out["short"]["fx"])
        self.assertEqual(out["bad"], [True, True])                                             # 還原價有缺就都不算股利，要說出來

    def test_unknown_reference_price_starts_after_it(self):
        out = self.run_js("""
        const bars = [bar('2024-01-31', 100, 0), bar('2024-02-01', 80, null), bar('2024-02-29', 80, 0), bar('2024-03-15', 88, 8), bar('2024-04-30', 88, 0)];
        const p = D.prices(bars, fin()); out.first = p.days[0]; out.stop = p.stop;
        const r = D.backtest(p.days, { amount: 1000, years: 3, day: 1 }); out.r = [r.n, r.short, r.from];
        const e = D.prices([bar('1994-08-31', 40, 0), bar('1994-10-31', 40, 0), bar('1994-11-30', 44, 4)], fin()); out.early = [e.days.length, e.stop];
        out.none = [D.backtest([], { amount: 1, years: 1, day: 1 }), D.backtest([['2026-12-10', 1, 1]], { amount: 1000, years: 1, day: 20 }), D.prices([], fin()).days];""")
        self.assertEqual([out["first"], out["stop"]], [["2024-02-01", 80, 80], {"date": "2024-02-01", "early": False}])
        self.assertEqual(out["r"], [3, True, "2024-02-01"])
        self.assertEqual(out["early"], [2, {"date": "1994-10-31", "early": True}])
        self.assertEqual(out["none"], [None, None, []])

    def test_assumed_return(self):
        out = self.run_js("""
        const a = D.assume({ amount: 1000, years: 2, rate: 10, start: '2026-12-30' }), z = D.assume({ amount: 1000, years: 1, rate: 0, start: '2027-01-01' }), neg = D.assume({ amount: 1000, years: 1, rate: -20, start: '2027-01-01' });
        out.a = [a.paid, a.value, a.path[0][0], a.path[2][0], a.path.length, a.byYear.map(y => y.year)]; out.z = [z.paid, z.value, z.ret]; out.neg = neg.value;
        out.take = [D.take('amount', '5000'), D.take('amount', '50'), D.take('amount', '10.5'), D.take('amount', ''), D.take('rate', '-3.5'), D.take('rate', '0'), D.take('rate', '51'), D.take('years', 'abc'), D.take('day', '28')];""")
        want = sum(1000 * 1.1 ** (k / 12) for k in range(1, 25))
        self.assertAlmostEqual(out["a"][1], want, places=6)
        self.assertEqual([out["a"][0], *out["a"][2:]], [24000, "2026-12-31", "2027-02-28", 24, [2, 1]])
        self.assertEqual(out["z"], [12000, 12000, 0])
        self.assertAlmostEqual(out["neg"], sum(1000 * 0.8 ** (k / 12) for k in range(1, 13)), places=6)
        self.assertEqual(out["take"], [5000, None, None, None, -3.5, 0, None, None, 28])


if __name__ == "__main__":
    unittest.main()
