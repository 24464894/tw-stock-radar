"""功能之間的連動（不開瀏覽器）：美股加入自選、美股和策略的警示、上方搜尋、選股條件換成策略。瀏覽器裡的在 tests/browser/links.spec.mjs。"""
import json
import re
import shutil
import tempfile
import unittest
from pathlib import Path

from fetcher.iex import build
from tests.browser import make_data
from tests import test_workbench_js as base

ROOT = Path(__file__).resolve().parents[1]
MEMORY = "const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };\n"


@unittest.skipUnless(shutil.which("node"), "node not installed")
class LinksJsTest(unittest.TestCase):
    def js(self, body):
        return base.WorkbenchJsTest.run_js(self, MEMORY + body)

    def test_us_codes_in_the_watchlist(self):
        out = self.js("""
        const W = await import(B + 'watchlist.js'), by = new Map([['2330', {}], ['0050', {}], ['9999', {}]]);
        const KEY = 'tw-stock-radar.watchlist', raw = () => JSON.parse(mem.get(KEY));
        for (const c of ['BRK.B', 'JPM-D', 'NVDA', 'SKYD+']) await W.addTo(by, c);
        out.raw = raw(); out.us = W.getUsList(); out.tw = W.getList(by);
        await W.addTo(by, '9999'); out.order = raw();                       // 台股排在美股前面
        await W.addTo(by, 'NVDA'); out.again = raw().length;
        out.toggle = [await W.toggleWatch(by, 'BRK.B'), W.isWatched(by, 'BRK.B'), await W.toggleWatch(by, 'BRK.B')];
        await W.removeFrom(by, '2330'); out.left = [W.getList(by), W.getUsList()];
        out.bad = await W.addTo(by, 'A@B').then(() => '', e => e.message);
        mem.set(KEY, JSON.stringify(Array.from({ length: 200 }, (_, i) => String(1000 + i))));
        out.full = await W.addTo(by, 'NVDA').then(() => '', e => e.message);""")
        self.assertTrue(all(re.fullmatch(r"[0-9A-Z]{1,8}", c) for c in out["raw"]), "帳號的資料庫只收英文和數字")
        self.assertEqual(out["us"], ["BRK.B", "JPM-D", "NVDA", "SKYD+"])
        self.assertEqual((sorted(out["tw"]), len(out["raw"])), (["0050", "2330"], out["again"] - 1))
        self.assertEqual(out["order"].index("9999"), out["order"].index("BRK0B") - 1)
        self.assertEqual(out["toggle"], [False, False, True])
        self.assertEqual((out["left"][0], sorted(out["left"][1])), (["0050", "9999"], ["BRK.B", "JPM-D", "NVDA", "SKYD+"]))
        self.assertTrue(out["bad"] and out["full"])

    def test_alerts_for_us_stocks_and_strategies(self):
        out = self.js("""
        const A = await import(B + 'alerts.js'), by = new Map([['2330', { name: 'X', close: 100 }]]);
        const us = { date: '2026-12-22', by: new Map([['BRK.B', { close: 500 }]]), doc: async () => ({ days: ['2026-12-21', '2026-12-22'], stocks: [{ code: 'BRK.B', bars: [[500, 520, 490, 510, 1], [510, 511, 505, 506, 1]] }] }) };
        const env = { byCode: by, date: '2026-12-23', screens: [{ id: 's', name: '甲', conds: [{ field: 'close', op: '>', value: 1 }], market: 'all' }], strategies: [{ id: 't', name: '乙' }], us };
        const f = o => ({ kind: 'price', code: '', watch: false, value: '', field: 'close', op: '>', num: '1', screen: '', strategy: '', scope: 'watchlist', note: '', ...o });
        const tryAdd = o => { try { A.addFromForm(f(o), env); return ''; } catch (e) { return e.message; } };
        out.ok = [tryAdd({ code: 'brk.b', value: '520' }), tryAdd({ kind: 'strategy', strategy: 't' }), tryAdd({ kind: 'strategy', strategy: 't', scope: 'all' }), tryAdd({ kind: 'screen', screen: 's' })];
        out.bad = [tryAdd({ code: 'ZZZ', value: '5' }), tryAdd({ code: 'BRK.B', kind: 'field' }), tryAdd({ kind: 'strategy', strategy: 't' }), tryAdd({ kind: 'strategy', strategy: 'gone' }), tryAdd({ kind: 'screen', screen: 's' })];
        const get = k => A.getAll().find(k);
        out.price = [get(a => a.code === 'BRK.B').op, get(a => a.code === 'BRK.B').last];
        const snapshot = { date: '2026-12-23', stocks: [{ code: '2330', date: '2026-12-23', close: 100 }] }, base = { snapshot, byCode: by, loadStock: async () => ({ bars: [] }) };
        // 沒給策略和美股的資料：先不動，下次再查
        await A.checkAll(base); out.waiting = [A.waiting('2026-12-23'), get(a => a.kind === 'strategy').last ?? null];
        let ran = []; const scan = codes => async a => { ran.push(a.scope); return codes; };
        await A.checkAll({ ...base, scan: scan(['2330']) }); out.first = [[...ran].sort(), A.getAll().filter(a => a.kind === 'strategy').map(a => [a.seen, a.hits.length]), A.waiting('2026-12-23')];
        out.fired = await A.checkAll({ ...base, snapshot: { ...snapshot, date: '2026-12-24' }, scan: scan(['2330', '6488']) });
        out.hits = A.getAll().filter(a => a.kind === 'strategy').map(a => a.hits.map(h => [h.d, h.code, h.v]));
        // 美股用美股的日期補查；已經查到美股最新一天的不會因為台股日期比較新就重跑
        const E = (a, o) => A.evaluate({ id: 'x', on: true, hits: [], kind: 'price', code: 'BRK.B', value: 520, op: '>=', ...a }, { now: 1, ...o });
        const bars = [['2026-12-21', 500, 520, 490, 510], ['2026-12-22', 510, 511, 505, 506]];
        out.us = [E({ last: '2026-12-18' }, { date: '2026-12-22', bars }), E({ last: '2026-12-21' }, { date: '2026-12-22', bars })];
        out.text = A.getAll().map(a => A.describe(a, by));
        out.clean = A.cleanAlerts([{ id: 'a', kind: 'strategy', name: 'x', scope: 'other' }, { id: 'b', kind: 'price', code: '<b>', op: '>=', value: 1 }, { id: 'c', kind: 'strategy', name: 'x', scope: 'all' }]).map(a => a.id);
        // 查到一半使用者又加了一個、關了一個，都要留著
        const slow = async () => { A.addPrice('2330', 200, 'mid', { close: 100, date: '2026-12-24' }); A.setOn(A.getAll().find(a => a.kind === 'screen').id, false); return ['2330', '1101']; };
        let once = false; await A.checkAll({ ...base, snapshot: { ...snapshot, date: '2026-12-25' }, scan: async a => { if (once) return []; once = true; return slow(); } });
        out.race = [A.getAll().filter(a => a.note === 'mid').length, get(a => a.kind === 'screen').on];""")
        self.assertEqual(out["ok"], [""] * 4)
        self.assertTrue(all(out["bad"]), out["bad"])
        self.assertEqual(out["price"], [">=", "2026-12-22"])
        self.assertEqual(out["waiting"], [True, None])
        self.assertEqual(out["first"], [["all", "watchlist"], [[["2330"], 0], [["2330"], 0]], False])
        self.assertEqual((out["fired"], out["hits"]), (2, [[["2026-12-24", "6488", None]]] * 2))
        hit, none = out["us"]
        self.assertEqual((hit["on"], hit["hits"][0]["d"], hit["hits"][0]["v"]), (False, "2026-12-21", 520))
        self.assertEqual((none["on"], none["last"], none["hits"]), (True, "2026-12-22", []))
        self.assertIn("美股 BRK.B 股價漲到 520 美元", out["text"])
        self.assertEqual(out["clean"], ["c"])
        self.assertEqual(out["race"], [1, False])

    def test_mail_waits_when_it_has_no_strategy_or_us_prices(self):
        out = self.js(f"""
        const {{ run }} = await import('{(ROOT / "mailer/evaluate.mjs").as_uri()}');
        const items = [{{ id: 's', kind: 'strategy', name: 'x', scope: 'all', on: true, hits: [] }}, {{ id: 'u', kind: 'price', code: 'NVDA', op: '>=', value: 1, on: true, hits: [] }}];
        let read = 0;
        out.r = await run({{ date: '2026-12-23', members: [{{ ref: 'r', items, codes: ['2330', 'NVDA'], state: {{}} }}] }}, {{ snapshot: {{ date: '2026-12-23', stocks: [] }}, bars: async () => {{ read++; return []; }} }});
        out.read = read;""")
        self.assertEqual(out["read"], 0)
        self.assertNotIn("NVDA", str(out["r"]))

    def test_search_finds_both_markets(self):
        out = self.js("""
        const { findAll } = await import(B + 'search.js');
        const tw = [{ code: '2330', name: '台積電', zh: '' }, ...Array.from({ length: 40 }, (_, i) => ({ code: String(1101 + i), name: `A 股 ${i}` }))];
        const us = [{ code: 'A', name: '安捷倫' }, { code: 'TSM', name: '台積電 ADR' }, ...Array.from({ length: 40 }, (_, i) => ({ code: `A${String.fromCharCode(65 + i % 26)}${i}`, name: '' }))];
        const c = q => findAll(tw, us, q).map(s => s.code);
        out.tsmc = c('台積'); out.exact = c('a')[0]; const many = c('a'); out.many = [many.length, many.filter(x => /^\\d/.test(x)).length]; out.empty = c('  '); out.tw = c('2330');""")
        self.assertEqual((out["tsmc"], out["exact"], out["empty"], out["tw"]), (["2330", "TSM"], "A", [], ["2330"]))
        self.assertEqual(out["many"][0], 30)
        self.assertTrue(12 <= out["many"][1] <= 18, "兩邊都很多時各留一些")

    def test_small_us_file_matches_the_us_page(self):
        """搜尋、自選、警示用的小檔案，價格和漲跌要跟美股頁算的一樣，包括來歷不明的大跳動不顯示漲跌"""
        bars = lambda *c: [[x, x, x, x, 1] for x in c]
        daily = {"days": ["a", "b"], "stocks": [{"code": "UP", "name": "甲", "amt": 1, "bars": bars(100, 103)}, {"code": "ODD", "name": "", "amt": 1, "bars": bars(1, 30), "jumps": [[1, 30]]},
                                                {"code": "MID", "name": "", "amt": 1, "bars": bars(10, 18), "jumps": [[1, 1.8]]}, {"code": "NEW", "name": "", "amt": 1, "bars": bars(5)}]}
        out = self.js(f"const U = await import(B + 'us.js'); out.r = U.rows({json.dumps(daily)}).map(r => [r.code, r.close, r.chg === null ? null : Math.round(r.chg * 100) / 100]);")
        self.assertEqual([[s["code"], s["close"], s["chg_pct"]] for s in build.index(daily)["stocks"]], out["r"])

    def test_screen_conditions_mean_the_same_as_a_strategy(self):
        """每個能換的選股欄位，換成策略後算出來的數字要跟選股頁用的 snapshot.json 一樣"""
        with tempfile.TemporaryDirectory() as tmp:
            make_data.generate(Path(tmp))
            out = self.js(f"""
            const {{ readFileSync }} = await import('node:fs'), D = '{tmp}/';
            const {{ RULE_OF, fromScreen }} = await import(B + 'strategy/fromScreen.js'), {{ FIELD }} = await import(B + 'fields.js');
            const {{ compile }} = await import(B + 'strategy/lang.js'), {{ signals }} = await import(B + 'strategy/engine.js'), {{ decode }} = await import(B + 'strategy/data.js');
            const snap = JSON.parse(readFileSync(D + 'snapshot.json')), by = new Map(decode(JSON.parse(readFileSync(D + 'history.json'))).stocks.map(s => [s.code, s]));
            out.bad = []; out.same = 0;
            for (const [f, x] of Object.entries(RULE_OF)) {{
              const bool = FIELD[f].type === 'bool', c = compile(bool ? `買進: ${{x}}\\n` : `買進: 收盤 > 0\\n排序: ${{x}}\\n`);
              if (!c.ok) {{ out.bad.push([f, c.errors[0].message]); continue; }}
              for (const r of snap.stocks) {{
                const s = by.get(r.code); if (!s || r.date !== snap.date) continue;
                const g = signals(c.prog, s), i = s.n - 1, v = bool ? Boolean(g.buy[i]) : g.rank[i], w = r[f];
                const ok = bool ? v === (w === true) : w === null || w === undefined ? Number.isNaN(v) : Math.abs(v - w) <= (f === 'vol_ma20' ? 0.51 : 0.051 + Math.abs(w) * 1e-6);
                if (ok) out.same++; else out.bad.push([f, r.code, String(v), String(w)]);
              }}
            }}
            const r = fromScreen({{ name: ' 我的 ', conds: [{{ field: 'above_ma20' }}, {{ field: 'close', op: '>', rhsField: 'ma5' }}, {{ field: 'pe', op: '<', value: 20 }}], onlyWatch: true }});
            out.made = [r.name, r.settings, r.skipped.length, compile(r.source).ok];
            const err = c => {{ try {{ fromScreen({{ conds: c }}); return ''; }} catch (e) {{ return e.message; }} }}; out.err = [err([]), err([{{ field: 'pe', op: '<', value: 20 }}])];""")
        self.assertEqual(out["bad"][:10], [])
        self.assertGreater(out["same"], 3000)
        self.assertEqual(out["made"], ["我的", {"universe": "watchlist"}, 1, True])
        self.assertTrue(all(out["err"]))


if __name__ == "__main__":
    unittest.main()
