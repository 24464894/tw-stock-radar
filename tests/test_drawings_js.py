"""用 node 測畫線工具：每一種都點得到、移得動，存檔時舊網頁不會弄丟新工具畫的線。"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

JS = Path(__file__).resolve().parents[1] / "site/js"
SETUP = """
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const D = await import(B + 'drawings.js'), G = await import(B + 'drawGeo.js'), K = await import(B + 'drawingsBook.js'), U = await import(B + 'userdata.js');
const times = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10));
const make = (log = false, T = times) => ({ times: T, bars: T.map((t, i) => [t, 100 + i, 104 + i, 97 + i, 101 + i, 1000 + i]), plotRight: 700, h: 500, mainPane: () => ({ top: 0, bottom: 400, sc: {} }), xOf: i => i * 10, indexAt: x => Math.round(x / 10),
  yOf: log ? v => 400 - Math.log(v) * 50 : v => 400 - v * 1.5, priceAt: log ? y => Math.exp((400 - y) / 50) : y => (400 - y) / 1.5, indexOfTime(t) { const i = this.times.findIndex(x => x >= t); return i < 0 ? null : i; } });
const chart = make(), put = async (t, pts, c = chart) => { const d = new D.Drawings({ askText: async () => '字' }); d.magnet = false; d.setTool(t);
  if (D.NEED[t] < 0) { d.down(c, ...pts[0]); for (const p of pts) d.move(c, ...p); d.up(); } else for (const p of pts.slice(0, D.NEED[t])) { d.move(c, ...p); d.down(c, ...p); d.up(); }
  await new Promise(r => setTimeout(r)); return d; };
const AT = [[100, 200], [160, 260], [220, 150], [280, 255], [340, 205], [400, 120]], out = {};
"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class DrawingsTest(unittest.TestCase):
    maxDiff = None

    def run_js(self, body):
        r = subprocess.run(["node", "--input-type=module", "-e", f"const B = '{JS.as_uri()}/';{SETUP}{body}\nconsole.log(JSON.stringify(out));"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def test_every_tool_draws_and_moves(self):
        """普通和對數座標：畫得出來、看得到的地方點得到、整個拖得動、每個圓點拖得動，也讀得回來"""
        out = self.run_js("""
        out.bad = []; out.n = D.TOOLS.length - 1;
        for (const log of [false, true]) for (const [t,, need, group, what] of D.TOOLS.slice(1)) {
          const c = make(log), d = await put(t, AT, c), s = d.shapes[0], say = m => out.bad.push(`${t}${log ? ' log' : ''} ${m}`);
          if (!s) { say('沒畫出來'); continue; }
          if (!D.GROUPS.some(g => g[0] === group) || !what || !(D.HINT[t] || D.STEPS[t]?.length === need)) say('少了分組或說明');
          const [r] = D.cleanShapes([s]); if (['id', 't', 'pts', 'c', 'w', 's'].some(k => JSON.stringify(r[k]) !== JSON.stringify(s[k]))) say('存起來就變了');
          const P = s.pts.map(p => d._xy(c, p)), g = G.GEO[t]?.(c, s, P, d);
          if (g && /null/.test(JSON.stringify(g))) say('算出來的位置有問題');
          for (let k = 1; g && k < need; k++) if (/null/.test(JSON.stringify(G.GEO[t](c, { ...s, pts: s.pts.slice(0, k) }, P.slice(0, k), d)))) say(`才點 ${k} 下就算錯`);
          d.select(null); let hit = null; for (let y = 0; y < 400 && !hit; y += 4) for (let x = 0; x < 700; x += 4) if (d._hit(c, x, y)) { hit = [x, y]; break; }
          if (!hit) { say('點不到'); continue; }
          let was = JSON.stringify(s.pts);
          d.down(c, ...hit); d.move(c, hit[0] + 40, hit[1] - 12); d.up(); if (JSON.stringify(d.shapes[0].pts) === was) { say(`拖不動 ${hit}`); continue; }
          d.undo(); if (JSON.stringify(d.shapes[0].pts) !== was) say('不能復原');
          d.select(d.shapes[0].id);
          for (const [i, h] of d.handles(c, d.shapes[0], d.shapes[0].pts.map(p => d._xy(c, p))).entries()) { was = JSON.stringify(d.shapes[0].pts[i]); d.down(c, ...h); d.move(c, h[0] + 30, h[1] + 9); d.up(); if (JSON.stringify(d.shapes[0].pts[i]) === was) say(`圓點 ${i} 拖不動`); d.undo(); }
        }""")
        self.assertEqual(out["bad"], [])
        self.assertEqual(out["n"], 30)

    def test_numbers(self):
        out = self.run_js("""
        const text = (d, c = chart) => G.GEO[d.shapes[0].t](c, d.shapes[0], d.shapes[0].pts.map(p => d._xy(c, p)), d).texts.map(t => t.t), y = v => chart.yOf(v), at = (...l) => l.map(([x, v]) => [x, y(v)]);
        out.w = text(await put('wm', at([100, 90], [160, 120], [220, 95])));                // W 底：頸線 120，最低 90 → 150
        out.m = text(await put('wm', at([100, 150], [160, 120], [220, 145])));
        out.zero = text(await put('wm', at([100, 150], [160, 60], [220, 145])));            // 跌到 0 元以下就不寫
        out.hs = text(await put('hs', at([100, 110], [160, 120], [220, 90], [280, 120], [340, 108])));
        out.ext = text(await put('fibext', at([100, 100], [160, 120], [220, 110]))); out.days = text(await put('fibtime', [[100, 200]]));
        const r = await put('regress', [[100, 10], [300, 10]]), h = r.handles(chart, r.shapes[0], r.shapes[0].pts.map(p => r._xy(chart, p)));
        out.reg = h.map(p => [p[0], Math.round(chart.priceAt(p[1]) * 100) / 100]);          // 收盤每天漲 1 元，迴歸線就在收盤價上
        out.level = [(await put('hray', at([100, 130]))), (await put('wm', at([100, 90], [160, 120], [220, 95]))), (await put('trend', AT))].map(d => d.level(d.shapes[0]));
        const d = await put('trend', AT); d.since = '2026-09-15'; out.cut = [d.cutOff(d.shapes[0])]; d.since = '2026-09-01'; d.upto = '2026-09-12'; out.cut.push(d.cutOff(d.shapes[0])); d.upto = null; out.cut.push(d.cutOff(d.shapes[0]));
        const e = await put('ellipse', [[-50, 200], [60, 100]]), box = e.shapes[0]; out.left = [box.pts[0].d, box.pts[0].f, e._idx(chart, box.pts[0])]; e.down(chart, 5, e._xy(chart, box.pts[1])[1]); e.up();     // 第一根之前的空白也能畫
        out.keys = [{ altKey: true, code: 'KeyT' }, { altKey: true, ctrlKey: true, code: 'KeyT' }, { code: 'KeyT' }].map(D.toolKey);""")
        self.assertEqual(out["w"], ["頸線 120.00", "等幅滿足 150.00（+25.0%）"])
        self.assertEqual(out["m"], ["頸線 120.00", "等幅滿足 90.00（-25.0%）"])
        self.assertEqual(out["zero"], ["頸線 60.00"])
        self.assertEqual(out["hs"][-1], "等幅滿足 150.00（+25.0%）")
        self.assertEqual(out["ext"][:4], ["0  110.00", "0.382  117.64", "0.618  122.36", "1  130.00"])
        self.assertEqual(out["days"], ["5", "8", "13", "21", "34", "55"])
        self.assertEqual(out["reg"], [[100, 111], [300, 131]])
        self.assertEqual(out["level"], [130, 120, None])
        self.assertEqual(out["cut"], [True, True, False])
        self.assertEqual(out["left"], ["2026-09-01", -5, -5])
        self.assertEqual(out["keys"], ["trend", None, None])

    def test_half_hour_candles(self):
        """美股 30 分 K：多存幾點幾分，日 K 上畫在同一天"""
        out = self.run_js("""
        const T = ['2026-12-22', '2026-12-23'].flatMap(d => ['09:30', '10:00', '10:30'].map(m => `${d} ${m}`)), half = make(false, T), d = await put('hray', [[40, 200]], half), day = make(false, ['2026-12-21', '2026-12-22', '2026-12-23']);
        out.pt = d.shapes[0].pts[0]; out.idx = [d._idx(half, out.pt), d._idx(day, out.pt), d._idx(half, { d: '2026-12-23', p: 1 })]; out.read = D.cleanShapes(d.shapes)[0].pts[0].m;""")
        self.assertEqual((out["pt"]["d"], out["pt"]["m"], out["read"]), ("2026-12-23", "10:00", "10:00"))
        self.assertEqual(out["idx"], [4, 2, 3])

    def test_old_page_keeps_new_drawings(self):
        """還沒更新的舊分頁只讀、只寫 2330 那一份，會把不認得的工具丟掉。新工具畫的存在另一份，才不會不見"""
        out = self.run_js("""
        const s = (id, t) => ({ id, t, pts: Array.from({ length: D.NEED[t] }, (_, i) => ({ d: times[i], p: 100 + i })), c: D.COLORS[1], w: 2 }), key = k => JSON.parse(mem.get(`tw-stock-radar.doc.drawings/${k}`) ?? 'null'), ids = () => K.read('2330').map(x => x.id).join('');
        K.write('2330', [s('a', 'trend'), s('b', 'wm'), s('c', 'hline'), s('d', 'hray')]);
        out.order = ids(); out.old = key('2330').shapes.map(x => x.t); out.v = [key('2330').v, key('2330+').v]; out.count = K.count();
        U.set('drawings', '2330', { v: 1, shapes: [...key('2330').shapes.filter(x => x.t !== 'trend'), s('e', 'rect')] });       // 舊分頁刪一條、加一個
        out.after = ids();
        // 更新的網頁加了這裡不認得的工具：存的時候原封不動留著
        U.set('drawings', '2330+', { v: 2, shapes: [...key('2330+').shapes, { t: 'from-the-future', x: 1 }] });
        let sets = 0; U.onChange(() => { sets++; }); K.write('2330', K.read('2330').filter(x => x.id !== 'd')); out.sets = sets; out.keep = key('2330+').shapes.map(x => x.t);
        K.write('2330', [s('z', 'hline')]); out.left = key('2330+').shapes.length; U.set('drawings', '2330+', null); K.write('2330', []); out.empty = [key('2330'), key('2330+'), K.count()];
        // 舊的存檔照樣讀得到
        U.set('drawings', '2317', { v: 1, shapes: [s('o', 'rr')] }); out.legacy = K.read('2317').map(x => x.t);
        K.usedTool('wm'); K.usedTool('hs'); K.usedTool('wm'); K.usedTool('hray'); K.usedTool('tri'); out.recent = K.recentTools();""")
        self.assertEqual((out["order"], out["old"], out["v"], out["count"]), ("abcd", ["trend", "hline"], [1, 2], 1))
        self.assertEqual(sorted(out["after"]), ["b", "c", "d", "e"])
        self.assertEqual((out["sets"], out["keep"], out["left"]), (1, ["wm", "from-the-future"], 1))
        self.assertEqual((out["empty"], out["legacy"]), ([None, None, 0], ["rr"]))
        self.assertEqual(out["recent"], ["tri", "hray", "hs"])


if __name__ == "__main__":
    unittest.main()
