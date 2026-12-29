"""用 node 測線圖工作台、畫線、警示、個人資料同步、熱力圖的邏輯（不含畫面）。"""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

JS = Path(__file__).resolve().parent.parent / "site/js"
PRELUDE = """
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k),
  key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class WorkbenchJsTest(unittest.TestCase):
    def run_js(self, body):
        js = PRELUDE + f"const out = {{}}; const B = '{JS.as_uri()}/';\n(async () => {{\n{body}\nconsole.log(JSON.stringify(out));\n}})();"
        res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        return json.loads(res.stdout)

    def test_layout_and_context(self):
        out = self.run_js("""
        const W = await import(B + 'workbench.js'), { STUDIES, cleanParams } = await import(B + 'studies.js');
        out.bad = W.cleanLayout({ grid: '4', cells: [{ code: '<x>', tf: 'Q' }], type: 'zzz', studies: [{ key: 'ma', p: { a: 9999, b: 'x', type: 'EMA' } }, { key: 'nope' }, { key: 'ma' }], compare: ['2330', '@EW', '@HACK', '<b>'] });
        out.def = W.cleanLayout(null).studies.map(s => s.key);
        out.tick = [9.876, 23.47, 55.55, 123.3, 777.7, 2066].map(W.toTick);
        // 每個指標在日、週、月線和資料很少時都不能出錯，長度要對
        const bars = Array.from({ length: 80 }, (_, i) => { const d = new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10), c = 100 + Math.sin(i / 5) * 9; return [d, c, c + 1, c - 1, c + .5, 100 + i, i % 17 === 16 ? null : 1]; });
        const doc = { code: 'X', name: 'x', market: 'TPEx', bars, insti: bars.map(b => [b[0], 1, 2, -1, 2]), margin: bars.map((b, i) => [b[0], 100 + i, 99 + i, 5, 4]), sbl: [[bars[79][0], 9, 8]], holders: [[bars[70][0], 50, 40, 10, 99]] };
        out.errors = [];
        for (const tf of ['D', 'W', 'M']) for (const len of [1, 3, 80]) {
          const x = W.makeContext({ ...doc, bars: bars.slice(0, len) }, tf);
          for (const s of STUDIES) { try { const r = s.build(x, cleanParams(s.key)); const html = (r.legend ? r.legend(x.bars.length - 1) : []).flatMap(q => Object.values(q)).join('|'); if (/undefined|NaN|object Object/.test(html)) out.errors.push([s.key, tf, len, html]); for (const q of r.series) if (q.values && q.values.length < x.bars.length) out.errors.push([s.key, tf, len, 'short']); } catch (e) { out.errors.push([s.key, tf, len, e.message]); } }
        }
        const w = W.makeContext(doc, 'W'), S = Object.fromEntries(STUDIES.map(s => [s.key, s]));
        out.weekSum = S.insti.build(w, {}).series[0].values.reduce((a, b) => a + b, 0);         // 週線的買賣超是加總
        const m = S.margin.build(w, {}).series[0].values; out.weekLast = m[m.length - 1];             // 融資是期末餘額
        const r = W.makeContext(doc, 'D', bars[9][0]); out.replay = [r.bars.length, r.doc.margin.length];""")
        self.assertEqual([c["code"] for c in out["bad"]["cells"]], [None] * 4)
        self.assertEqual(out["bad"]["compare"], ["2330", "@EW"])
        self.assertEqual((out["bad"]["type"], [s["key"] for s in out["bad"]["studies"]]), ("candle", ["ma", "events"]))      # 舊設定補上一次除權息的記號
        self.assertEqual((out["bad"]["studies"][0]["p"]["a"], out["bad"]["studies"][0]["p"]["b"], out["bad"]["studies"][0]["p"]["type"]), (250, 20, "EMA"))
        self.assertEqual(out["def"], ["ma", "events", "vol", "kd", "macd"])
        self.assertEqual(out["tick"], [9.88, 23.45, 55.5, 123.5, 778, 2065])
        self.assertEqual(out["errors"], [])
        self.assertEqual((out["weekSum"], out["weekLast"], out["replay"]), (160, 179, [10, 10]))

    def test_spans_and_missing_days(self):
        out = self.run_js('''
        const W = await import(B + 'workbench.js');
        const days = Array.from({ length: 800 }, (_, i) => new Date(Date.UTC(2024, 4, 31 - 799 + i)).toISOString().slice(0, 10));   // 每天一根，到 2024-05-31
        out.span = W.SPANS.map(([k, , n]) => W.spanBars(days, n));
        out.month = days.at(-W.spanBars(days, 3));
        const bars = ['2026-08-04', '2026-08-05', '2026-08-07', '2026-08-10'].map(d => [d, 1, 1, 1, 1, 1]);
        out.gap = W.missingDays(bars, ['2026-08-01', '2026-08-06', '2026-08-10', '2026-09-01']);
        out.none = W.missingDays([], ['2026-08-06']);''')
        self.assertEqual(out["month"], "2024-03-01")            # 2 月沒有 31 日
        self.assertEqual(out["span"], [92, 183, 366, 800, 800, 800, 800])
        self.assertEqual(out["gap"], [{"i": 2, "days": ["2026-08-06"]}])   # 有資料的日子、範圍外的不算
        self.assertEqual(out["none"], [])

    def test_drawings(self):
        out = self.run_js("""
        const { Drawings, cleanShapes, COLORS } = await import(B + 'drawings.js');
        const p = (d, v) => ({ d, p: v });
        out.clean = cleanShapes([{ t: 'trend', pts: [p('2026-12-01', 1), p('2026-12-02', 2)], c: 'red;}', w: 9, s: 5 }, { t: 'trend', pts: [p('x', 1), p('2026-12-02', 2)] }, { t: 'evil', pts: [] }, null, { t: 'hline', pts: [p('2026-12-01', NaN)] }]);
        const times = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
        const chart = { times, bars: times.map(t => [t, 100, 110, 90, 105, 1]), plotRight: 300, h: 300, mainPane: () => ({ top: 0, bottom: 200, sc: {} }),
          xOf: i => i * 10, indexAt: x => Math.round(x / 10), yOf: v => 200 - v, priceAt: y => 200 - y,
          indexOfTime: t => { const i = times.findIndex(x => x >= t); return i < 0 ? null : i; } };
        const saves = []; const d = new Drawings({ onChange: s => saves.push(s.length), askText: async () => '字' });
        d.setTool('trend'); d.down(chart, 50, 93); d.move(chart, 100, 20); d.down(chart, 320, 20); d.up();
        out.pts = d.shapes[0].pts;                       // 第一點吸到收盤 105；第二點在最後一根之後
        d.down(chart, 185, 57); out.sel = d.selected()?.t; d.move(chart, 195, 67); d.up(); out.moved = d.shapes[0].pts;
        d.undo(); out.undo = d.shapes[0].pts[0].p; d.redo(); d.update(d.shapes[0].id, { lock: true }); d.remove(d.shapes[0].id); out.locked = d.shapes.length;
        out.colors = COLORS.includes(out.clean[0].c); out.saves = saves.length;""")
        self.assertEqual(len(out["clean"]), 1)
        self.assertTrue(out["colors"])
        self.assertEqual(out["clean"][0]["w"], 1)
        self.assertEqual(out["pts"], [{"d": "2026-11-06", "p": 105}, {"d": "2026-11-30", "p": 180, "f": 3}])
        self.assertEqual(out["sel"], "trend")
        self.assertEqual(out["moved"][0], {"d": "2026-11-07", "p": 95})
        self.assertEqual((out["undo"], out["locked"]), (105, 1))

    def test_userdata_sync(self):
        out = self.run_js("""
        const U = await import(B + 'userdata.js');
        U.set('layout', '我的', { a: 1 }); U.set('drawings', '2330', { v: 1 });
        out.local = [U.keys('layout'), U.get('drawings', '2330'), U.syncStatus()];
        try { U.set('layout', 'big', 'x'.repeat(70000)); } catch (e) { out.big = e.message; }
        // 資料表還沒建：留在這台裝置，不能弄丟
        out.none = await U.attach({ load: async () => { throw new Error('no table'); } }); out.after = [U.syncStatus(), U.keys('layout')];
        const calls = [], rows = [{ kind: 'drawings', key: '2330', data: { v: 'cloud' } }];
        const be = { load: async () => rows, save: async (k, key, d) => { calls.push(['save', k, key]); }, remove: async (k, key) => { calls.push(['rm', k, key]); } };
        out.imported = await U.attach(be); out.cloud = [U.syncStatus(), U.get('drawings', '2330').v, mem.size];
        for (let i = 0; i < 5; i++) U.set('drawings', '2317', { i }); U.set('drawings', '2330', null);
        await U.flush(); out.calls = calls;             // 連續改 5 次只上傳一次
        for (let i = 0; i < 19; i++) U.set('layout', 'n' + i, {}); try { U.set('layout', 'over', {}); } catch (e) { out.over = e.message; }
        U.detach(); out.end = [U.syncStatus(), U.keys('drawings')];""")
        self.assertEqual(out["local"], [["我的"], {"v": 1}, "local"])
        self.assertIn("太多", out["big"])
        self.assertEqual((out["none"], out["after"]), (0, ["no-table", ["我的"]]))
        self.assertEqual((out["imported"], out["cloud"]), (1, ["cloud", "cloud", 0]))   # 雲端已有的以雲端為準
        self.assertEqual(out["calls"], [["save", "layout", "我的"], ["save", "drawings", "2317"], ["rm", "drawings", "2330"]])
        self.assertIn("20", out["over"])
        self.assertEqual(out["end"], ["local", []])

    def test_alerts(self):
        out = self.run_js("""
        const A = await import(B + 'alerts.js');
        const bars = [['2026-12-21', 1, 105, 95, 100, 1], ['2026-12-22', 1, 112, 99, 101, 1], ['2026-12-23', 1, 103, 90, 95, 1]];
        const rows = [{ code: '1', chg_pct: 5 }, { code: '2', chg_pct: 1 }, { code: '3', chg_pct: 9 }];
        const c = { date: '2026-12-23', bars, rows, watch: ['1', '2'], now: 7 }, base = { id: 'a', on: true, hits: [] };
        const run = a => A.evaluate({ ...base, ...a }, c);
        out.up = run({ kind: 'price', code: '1', op: '>=', value: 110, last: '2026-12-21' });          // 前一天盤中碰過也要抓到
        out.miss = run({ kind: 'price', code: '1', op: '>=', value: 110, last: '2026-12-22' });
        out.down = run({ kind: 'price', code: '1', op: '<=', value: 90, last: '2026-12-21' }).hits[0];
        out.watch = run({ kind: 'field', code: '*', cond: { field: 'chg_pct', op: '>', value: 3 }, last: '2026-12-22' }).hits.map(h => h.code);
        out.again = run({ kind: 'field', code: '*', cond: { field: 'chg_pct', op: '>', value: 3 }, seen: ['1'], last: '2026-12-22' }).hits.length;
        const s = { kind: 'screen', name: 'x', conds: [{ field: 'chg_pct', op: '>', value: 3 }] };
        const first = run(s); out.first = [first.hits.length, first.seen]; out.new = run({ ...s, seen: ['1'] }).hits.map(h => h.code);
        out.same = run({ kind: 'price', code: '1', op: '>=', value: 1, last: '2026-12-23' }).hits.length;
        out.clean = A.cleanAlerts([{ id: 'x', kind: 'price', code: '<b>', op: '>=', value: 1 }, { id: 'y', kind: 'price', code: '2330', op: '>=', value: '1' }, { id: 'z', kind: 'field', code: '*', cond: { field: 'pe', op: '<', value: 9 } }]).map(a => a.id);""")
        self.assertEqual((out["up"]["on"], out["up"]["hits"]), (False, [{"d": "2026-12-22", "code": "1", "v": 112, "at": 7}]))
        self.assertEqual((out["miss"]["on"], out["miss"]["last"]), (True, "2026-12-23"))
        self.assertEqual((out["down"]["d"], out["down"]["v"]), ("2026-12-23", 90))
        self.assertEqual((out["watch"], out["again"]), (["1"], 0))
        self.assertEqual((out["first"], out["new"], out["same"]), ([0, ["1", "3"]], ["3"], 0))
        self.assertEqual(out["clean"], ["z"])

    def test_heatmap_and_chips(self):
        out = self.run_js("""
        const { treemap, heatColor } = await import(B + 'market.js'), { chipCheck, marginNote, QUADS } = await import(B + 'chips.js'), { toCSV } = await import(B + 'format.js');
        const sizes = [50, 20, 10, 9, 5, 3, 2, 1], t = treemap(sizes, x => x, 0, 0, 400, 300);
        out.n = t.length; out.err = Math.max(...t.map(c => Math.abs(c.w * c.h - c.item / 100 * 120000)));
        out.inside = t.every(c => c.x >= -1e-6 && c.y >= -1e-6 && c.x + c.w <= 400.001 && c.y + c.h <= 300.001);
        const tone = { up: [214, 48, 66], mid: [42, 51, 73], down: [14, 142, 110], none: [30, 38, 56] };
        out.colors = [heatColor(null, 5, tone), heatColor(5, 5, tone), heatColor(-50, 5, tone)];
        out.empty = chipCheck({ market: 'TWSE' }).map(x => x.good);
        out.full = chipCheck({ market: 'TPEx', volume: 100, vol_ma20: 100, big1000: 50, big1000_chg: .5, retail: 9, retail_chg: .4, margin_pct_5d: -4, margin_cap: 1, short_ratio: 40, insti_5d: -50, insti_streak: -2, sbl: 5, sbl_chg: 10 }).map(x => [x.name, x.good]);
        out.quad = [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([p, m]) => QUADS.filter(q => q.test(p, m)).map(q => q.name));
        const late = { market: 'TWSE', margin: 1, margin_date: '2026-12-23' }, now = { market: 'TPEx', margin: 1 };
        out.notes = [[{ ...late, margin_date: undefined }, now], [late, { ...now, margin_date: '2026-12-23' }], [late, now]].map(r => marginNote(r, '2026-12-24'));
        out.csv = toCSV([['a,b', '=1+1', -3, null, 'q"q']]);""")
        self.assertEqual((out["n"], out["inside"]), (8, True))
        self.assertLess(out["err"], 1e-6)
        self.assertEqual(out["colors"][1:], ["rgb(214,48,66)", "rgb(14,142,110)"])
        self.assertEqual(out["empty"], [None] * 5)
        self.assertEqual(out["full"], [["大戶", 1], ["散戶", -1], ["融資", 1], ["券資比", 0], ["法人", -1], ["借券賣出", -1]])
        self.assertEqual(out["quad"], [["價漲資減"], ["價漲資增"], ["價跌資增"], ["價跌資減"]])
        self.assertEqual(out["notes"], ["", "融資融券用 12/23 的，當天的晚上才公布", "融資融券：上市 12/23、上櫃 12/24，當天的晚上才公布"])
        self.assertEqual(out["csv"], "\ufeff\"a,b\",'=1+1,-3,,\"q\"\"q\"\r\n")


if __name__ == "__main__":
    unittest.main()
