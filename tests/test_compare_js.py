"""股票比一比：同一天起算的走勢、最大最小、沒有資料時的原因，都要對，而且跟線圖的「比較」算出來一樣。"""
import json
import unittest
from pathlib import Path

from tests.test_workbench_js import WorkbenchJsTest as _Base

SETUP = """
const C = await import(B + 'compare.js');
const bar = (d, c, chg) => [d, c, c, c, c, 1000, chg], day = i => new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10);
const doc = (code, px, from = 0, market = 'TWSE') => ({ code, name: code, market, bars: px.map((c, i) => bar(day(from + i), c, i ? c - px[i - 1] : 0)) });
"""


class CompareJsTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, SETUP + body)

    def test_address(self):
        out = self.run_js("""
        const { parseRoute } = await import(B + 'route.js'), by = new Map(['2330', '2317', '0050', '1101', '1102', '1103'].map(c => [c, { code: c }]));
        out.back = parseRoute(C.href(['2330', '00878'], { span: '1y', adj: true })); out.plain = C.href(['2330'], {}); out.none = parseRoute('#/compare').codes;
        out.pick = C.pick(['2330', '2330', 'NVDA', '9999', '<x>', '2317', '0050', '1101', '1102', '1103'], by);
        // 拿掉一檔，其他的顏色不能變；新來的用空出來的顏色
        const a = C.slots(new Map(), ['a', 'b', 'c']), b = C.slots(a, ['c', 'a', 'd']); out.slots = [...b];""")
        self.assertEqual(out["back"], {"page": "compare", "codes": ["2330", "00878"], "span": "1y", "adj": True})
        self.assertEqual([out["plain"], out["none"]], ["#/compare/2330", []])
        self.assertEqual(out["pick"], {"codes": ["2330", "2317", "0050", "1101", "1102"], "us": ["NVDA"], "unknown": ["9999"], "over": 1})
        self.assertEqual(out["slots"], [["c", 2], ["a", 0], ["d", 1]])

    def test_everyone_starts_on_the_same_day(self):
        out = self.run_js("""
        const a = doc('A', [100, 110, 120, 90, 150]), late = doc('L', [50, 55, 60], 2), go = (list, adj = false, refs = null, span = 'all') => C.trend(list, { span, adj, refs });
        const t = go([{ code: 'A', doc: a }, { code: 'L', doc: late }]); out.t = [t.from, t.to, t.series.map(s => s.values), t.late];
        out.one = go([{ code: 'A', doc: a }]).series[0].last;
        // 除息 10 元：原始價格要提醒，還原後不算跌
        const ex = doc('X', [100, 100, 90, 90]); ex.bars[2][6] = 0; const refs = { since: { TWSE: day(0) }, rows: { X: [[day(2), 100, 90, '息']] } };
        const raw = go([{ code: 'X', doc: ex }], false, refs), adj = go([{ code: 'X', doc: ex }], true, refs); out.ex = [raw.series[0].last, raw.ex, adj.series[0].last, adj.ex];
        // 查不到參考價：還原只能從那天開始，說明原因
        const cut = go([{ code: 'A', doc: a }, { code: 'X', doc: { ...ex, bars: ex.bars.map((b, i) => (i === 2 ? [...b.slice(0, 6), null] : b)) } }], true); out.cut = [cut.from, cut.late];
        // 分割：原始價格不能拿分割前的來比，不然會變成大跌
        const split = doc('S', [400, 404, 101, 102]); split.bars[2][6] = null; const s = go([{ code: 'S', doc: split }]); out.split = [s.from, s.series[0].last, go([{ code: 'A', doc: a }, { code: 'S', doc: split }]).late[0].why];
        out.short = go([{ code: 'A', doc: { ...a, bars: [] } }]);""")
        days = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]
        self.assertEqual(out["t"][:2], [days[2], days[4]])
        self.assertEqual([[round(v, 6) for v in s] for s in out["t"][2]], [[0, -25, 25], [0, 10, 20]])
        self.assertEqual(out["t"][3], [{"code": "L", "date": days[2], "why": "data"}])
        self.assertAlmostEqual(out["one"], 50)
        self.assertEqual([round(out["ex"][0], 6), out["ex"][1], round(out["ex"][2], 6), out["ex"][3]], [-10, [{"code": "X", "date": days[2], "kind": "息"}], 0, []])
        self.assertEqual(out["cut"], [days[2], [{"code": "X", "date": days[2], "why": "ref"}]])
        self.assertEqual([out["split"][0], round(out["split"][1], 4), out["split"][2]], [days[2], 0.9901, "base"])
        self.assertIsNone(out["short"])

    def test_same_as_the_chart(self):
        """跟線圖上按「比較」、同一個期間，最後一天的漲跌一樣"""
        out = self.run_js("""
        const W = await import(B + 'workbench.js'), wave = (k, n) => Array.from({ length: n }, (_, i) => 100 + k * Math.sin(i / 9) + i / 10), a = doc('1101', wave(8, 200)), b = doc('1102', wave(3, 200));
        const d = new W.Desk({ load: async c => (c === '1102' ? b : a), byCode: new Map(), market: async () => null, refs: () => null }); d.toggleCompare('1102', '1101'); await d.loadCompare();
        const x = W.makeContext(a, 'D'), line = d.compareLines('1101', x)[0].values, n = x.times.length;
        for (const span of ['3m', '6m']) { const from = n - W.spanBars(x.times, W.SPANS.find(s => s[0] === span)[2]); const t = C.trend([{ code: '1101', doc: a }, { code: '1102', doc: b }], { span, adj: false, refs: null });
          out[span] = [[W.changeFrom(x.c, from, n - 1), W.changeFrom(line, from, n - 1)], t.series.map(s => s.last), t.from === x.times[from]]; }""")
        for span in ("3m", "6m"):
            chart, mine, same_day = out[span]
            self.assertTrue(same_day)
            for a, b in zip(chart, mine):
                self.assertAlmostEqual(a, b, places=9)

    def test_table(self):
        out = self.run_js("""
        const d = day(4), base = { date: d, market: 'TWSE', industry: '半導體業', fin_q: '2026Q3', rev_ym: '2026-10', has_insti: false };
        const rows = [{ ...base, code: '2330', close: 10, chg_pct: 1, chg60: 3, pe: 20, gm: 50, eps_ytd: 1 }, { ...base, code: '6488', market: 'TPEx', has_insti: true, foreign_5d: -5, close: 20, chg_pct: 2, pe: 10, gm: 50, eps_ytd: 2 },
          { ...base, code: '0050', industry: 'ETF', fin_q: undefined, rev_ym: undefined, close: 30, chg_pct: 2 }, { ...base, code: '2881', industry: '金融保險業', fin_q: '2026Q2', date: day(3), close: 40, chg_pct: 9, pe: 15, eps_ytd: 3 }];
        const by = new Map(rows.map(r => [r.code, r])), list = codes => codes.map(c => ({ code: c, doc: doc(c, [1, 2]) })), ev = { exdiv: [{ code: '2330', date: day(9), type: '息', cash: 6 }], agm: [], disposal: [] }, refs = { since: { TWSE: day(0) }, rows: { 2330: [[day(1), 100, 97, '息']] } };
        const get = (codes, more = {}) => Object.fromEntries(C.table(list(codes), { byCode: by, day: d, ev, refs, ...more }).flatMap(g => [[`_${g.id}`, Boolean(g.mixed)], ...g.rows.map(r => [r.id, r.cells.map(c => [c.text || c.why, c.top || '', c.sub || ''])])]));
        const t = get(['2330', '6488', '0050', '2881']); out.t = { chg: t.chg, pe: t.pe, gm: t.gm, eps: t.eps, foreign5: t.foreign5, next: t.next, past: t.past, close: t.close, chg60: t.chg60, mixed: [t._fin, t._rev] };
        out.same = get(['2330', '6488']).eps; out.pe3 = get(['2330', '6488', '0050']).pe;
        // 還原股價：沒有資料檔時說還沒準備好，不能偷偷用原始的
        out.noAdj = get(['2330'], { adj: true }).chg60; out.adj = get(['2330', '6488'], { adj: true, adjData: { date: d, stocks: { 2330: { chg60: 4 }, 6488: { chg60: null } } } }).chg60;
        // 接了 token：上市的法人用最近五個交易日加總，少一天就不算
        const long = { ...doc('2330', [1, 2, 3, 4, 5, 6]), insti: [0, 1, 2, 3, 4, 5].map(i => [day(i), i, 0, 0, i * 2]) }, fm = (l, more = {}) => C.table([{ code: '2330', doc: doc('2330', [1]), long: l, ...more }], { byCode: by, day: d, ev, refs, linked: true }).flatMap(g => g.rows);
        out.long = ['foreign5', 'insti5', 'insti20'].map(k => { const c = fm(long).find(r => r.id === k).cells[0]; return [c.text || c.why, Boolean(c.fm)]; });
        out.gap = fm({ ...long, insti: long.insti.slice(0, -1) }).find(r => r.id === 'insti5').cells[0].why;
        out.div = fm(long, { fund: { div: [[2023, 1, 0, 1], [2024, 2, 0, 1], [2025, 3.5, 0.5, 2], [2026, 4, 0, 1]] } }).filter(r => r.id.startsWith('div')).map(r => [r.id, r.cells[0].text, r.cells[0].sub || '']);""")
        t = out["t"]
        self.assertEqual([c[:2] for c in t["chg"]], [["+1.00%", "lo"], ["+2.00%", "hi"], ["+2.00%", "hi"], ["當天沒有成交", ""]])
        self.assertEqual(t["close"][3], ["40", "", "11/5 的價格"])
        self.assertEqual([c[:2] for c in t["pe"]], [["20.00 倍", "hi"], ["10.00 倍", "lo"], ["ETF 沒有", ""], ["15.00 倍", ""]])
        self.assertEqual([c[:2] for c in t["gm"]], [["50.00%", ""], ["50.00%", ""], ["ETF 沒有", ""], ["金融業沒有這項", ""]])       # 一樣大就不標
        self.assertEqual([c[1] for c in t["eps"]], ["", "", "", ""])                                                           # 季不一樣，不能比
        self.assertEqual(t["mixed"], [True, False])
        self.assertEqual([c[1] for c in out["same"]], ["", "hi"])
        self.assertEqual([c[1] for c in out["pe3"]], ["hi", "", ""])                                                            # 只有兩檔有數字，只標最高
        self.assertEqual([c[0] for c in t["foreign5"]], ["上市沒有免費資料", "-5 張", "上市沒有免費資料", "上市沒有免費資料"])
        self.assertEqual([t["next"][0][0], t["next"][0][2], t["next"][1][0]], ["11/11", "現金 6 元", "還沒公告"])
        self.assertEqual([t["past"][0][2], t["past"][2][0]], ["現金約 3 元", "11/2 起沒有"])
        self.assertEqual([t["chg60"][0][0], t["chg60"][1][0]], ["+3.00%", "交易日不夠"])
        self.assertEqual([out["noAdj"][0][0], [c[0] for c in out["adj"]]], ["還原股價還沒準備好", ["+4.00%", "除權息查不到參考價"]])
        self.assertEqual([out["long"], out["gap"]], [[["+15 張", True], ["+30 張", True], ["還查不到", False]], "還查不到"])
        self.assertEqual(out["div"], [["div2026", "4 元", ""], ["div2025", "3.5 元", "配股 0.5 元"], ["div2024", "2 元", ""]])

    def test_real_data(self):
        """網站真的資料：每一格不是有數字，就是有原因"""
        data = Path(__file__).resolve().parents[1] / "site/data"
        out = self.run_js(f"""
        const {{ readFileSync }} = await import('node:fs'), j = p => JSON.parse(readFileSync({json.dumps(str(data))} + '/' + p)), snap = j('snapshot.json'), by = new Map(snap.stocks.map(s => [s.code, s]));
        const codes = snap.stocks.filter((s, i) => i % 97 === 0 || s.date !== snap.date).slice(0, 60).map(s => s.code); out.n = codes.length; out.bad = [];
        for (const code of codes) for (const g of C.table([{{ code, doc: j(`daily/${{code}}.json`) }}], {{ byCode: by, day: snap.date, ev: j('events.json'), refs: j('refs.json') }})) for (const r of g.rows) for (const c of r.cells) if (!(c.text || c.why) || /undefined|NaN|null|Infinity/.test(`${{c.text}}${{c.sub || ''}}${{c.why || ''}}`)) out.bad.push([code, r.id, c]);""")
        self.assertGreater(out["n"], 20)
        self.assertEqual(out["bad"], [])


if __name__ == "__main__":
    unittest.main()
