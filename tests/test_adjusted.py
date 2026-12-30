"""選股和回測用還原股價：fetcher/adjusted.py（每晚算好的選股欄位）和 site/js/strategy/adjusted.js（回測）。
換算本身在 site/js/adjust.js，test_adjust_js.py 有另外算過答案；這裡看三邊是不是同一個答案，還有資料不夠時有沒有老實留白。"""
import json
import os
import tempfile
import unittest
from datetime import date
from pathlib import Path

from fetcher import adjusted, bundle
from fetcher.demo import trading_days
from tests import test_workbench_js as base

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site/data"
DAYS = trading_days(80, date(2026, 12, 23))
SINCE = DAYS[40]
SETUP = """
const { readFileSync } = await import('node:fs');
const D = process.env.D, read = f => JSON.parse(readFileSync(`${D}/${f}`));
const J = await import(B + 'strategy/adjusted.js'), { decode, sinceFirst } = await import(B + 'strategy/data.js'), BT = await import(B + 'strategy/backtest.js'), { compile } = await import(B + 'strategy/lang.js');
const { adjust, ownSource } = await import(B + 'adjust.js'), S = await import(B + 'screener.js'), { fromScreen } = await import(B + 'strategy/fromScreen.js');
const free = { capital: 1e6, discount: 0, slippage: 0 };
"""


def stock(code, market, px, ex=None, cut=0.9, official=True):
    """每天漲 1% 的股票；ex 那天除息，價格少一成。official=False：SINCE 以前沒有官方漲跌（上櫃補的歷史）"""
    bars, prev, v = [], None, float(px)
    for i, d in enumerate(DAYS):
        ref = prev
        if i:
            v = v * 1.01 * (cut if i == ex else 1)
        c = round(v, 2)
        bars.append([d, c, c, c, c, 1000, None if i == ex else 0.0 if prev is None else round(c - ref, 2)][: 7 if official or i >= 40 else 6])
        prev = c
    return {"code": code, "name": code, "market": market, "bars": bars}


def ref_of(doc, i, cut=0.9):
    return [doc["bars"][i][0], doc["bars"][i - 1][4], round(doc["bars"][i - 1][4] * cut, 2), "息"]


class AdjustedTest(unittest.TestCase):
    def js(self, body, data=DATA):
        os.environ["D"] = str(data)
        return base.WorkbenchJsTest.run_js(self, SETUP + body)

    def site(self, docs, refs):
        """docs → 一個臨時的 data 資料夾"""
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (tmp / "daily").mkdir()
        for d in docs:
            (tmp / f"daily/{d['code']}.json").write_text(json.dumps(d))
        (tmp / "refs.json").write_text(json.dumps(refs))
        bundle.main(["--data", str(tmp)])
        return tmp

    def test_python_and_js_agree_on_real_data(self):
        refs = json.loads((DATA / "refs.json").read_text(encoding="utf-8"))
        codes = [*list(refs["rows"])[:60], *[p.stem for p in sorted((DATA / "daily").glob("*.json"))[::40]]]
        docs = [json.loads(p.read_text(encoding="utf-8")) for c in dict.fromkeys(codes) if (p := DATA / f"daily/{c}.json").exists()]
        mine = {d["code"]: adjusted.adjust(d["bars"], refs["rows"].get(d["code"], []), refs["since"].get(d["market"])) for d in docs if d["bars"]}
        out = self.js("""const refs = read('refs.json');
        for (const c of %s) { const d = read(`daily/${c}.json`); out[c] = adjust(d, [ownSource(refs, c, d.market)]).doc.bars; }""" % json.dumps(list(mine)))
        self.assertGreater(len(mine), 100)
        for c, bars in mine.items():
            self.assertEqual([b[0] for b in bars], [b[0] for b in out[c]], c)
            for a, b in zip(bars, out[c]):
                for x, y in zip(a[1:], b[1:]):
                    self.assertAlmostEqual(x or 0, y or 0, delta=2e-4, msg=c)

    def test_screener_fields(self):
        """每天漲 1%、中間除息一成：原始股價會說跌破月線，還原以後是在月線之上"""
        a, b, c = stock("1101", "TWSE", 100, 70), stock("1102", "TWSE", 100, 70), stock("6488", "TPEx", 100, official=False)
        r = adjusted.build([a, b, c], {"since": {"TWSE": SINCE, "TPEx": SINCE}, "rows": {"1101": [ref_of(a, 70)]}})
        ok, unknown, young = r["stocks"]["1101"], r["stocks"]["1102"], r["stocks"]["6488"]
        px = 1.01 ** -(len(DAYS) - 1 - 70)
        self.assertAlmostEqual(ok["chg20"], (1.01 ** 20 - 1) * 100, delta=0.05)
        self.assertAlmostEqual(ok["ma20"], sum(a["bars"][-1][4] * 1.01 ** -i for i in range(20)) / 20, delta=0.05)
        self.assertEqual(ok["up_streak"], len(DAYS) - 1)
        self.assertLess(px, 1)
        # 查不到參考價：只剩除息以後的 10 天，20 天以上的都算不出來，不拿原始股價充數
        self.assertTrue(all(unknown[k] is None for k in ("ma20", "ma60", "chg20", "rsi14", "dif")), unknown)
        self.assertNotIn("ma5", unknown)
        # 沒有官方漲跌的日子不知道有沒有除權息，所以只從 since 開始
        self.assertTrue("ma20" not in young and young["ma60"] is None and "k" not in {k for k, v in young.items() if v is None})

    def test_backtest_counts_the_dividend(self):
        a, z = stock("1101", "TWSE", 100, 70), stock("0050", "TWSE", 50)
        tmp = self.site([a, z], {"since": {"TWSE": SINCE}, "rows": {"1101": [ref_of(a, 70)]}})
        out = self.js("""
        const c = compile('買進: 收盤 > 0'), raw = sinceFirst(decode(read('history.json'))), refs = read('refs.json'), set = { ...free, universe: 'single', code: '1101' };
        const go = (d, s = {}) => { const r = BT.backtest(c.prog, d, { ...set, ...s }); return [r.stats.totalReturn, r.stats.benchReturn, r.dates[0], r.trades.map(t => t.reason)]; };
        const adj = o => J.withAdjusted(raw, { ...set, adj: true, ...o }, { readRefs: async () => refs });
        out.raw = go(raw); out.adj = go(await adj()); out.stop = [BT.backtest(compile('買進: 收盤 > 0\\n移動停損: 5%').prog, raw, set).trades.length, BT.backtest(compile('買進: 收盤 > 0\\n移動停損: 5%').prog, await adj(), set).trades.length];
        const many = await J.withAdjusted(raw, { ...set, universe: 'all', adj: true }, { readRefs: async () => refs }); const m = BT.backtest(c.prog, many, { ...set, universe: 'all' });
        out.many = [m.dates[0], m.period.since, many.adj]; const scan = await J.withAdjusted(raw, { universe: 'all', adj: true }, { readRefs: async () => refs, today: true }); out.scan = [scan.floor, scan.adj.since];
        out.none = (await J.withAdjusted(raw, { ...set, adj: true }, { readRefs: async () => null })).stocks.map(s => [s.code, s.n]);
        out.same = (await J.withAdjusted(raw, set, { readRefs: async () => refs })) === raw;
        try { await J.withAdjusted(raw, { universe: 'all', adj: true }, { readRefs: async () => null }); } catch (e) { out.err = e.message; }
        out.clean = [BT.cleanSettings({ adj: 'yes' }).adj, BT.cleanSettings({ adj: true }).adj];""", tmp)
        n = len(DAYS) - 1
        self.assertAlmostEqual(out["adj"][0], (1.01 ** (n - 1) - 1) * 100, delta=0.5)            # 第 2 天開盤買
        self.assertAlmostEqual(out["raw"][0], (1.01 ** (n - 1) * 0.9 - 1) * 100, delta=0.5)      # 沒有還原，少掉股利
        self.assertAlmostEqual(out["adj"][1], (1.01 ** n - 1) * 100, delta=0.5)                  # 對照的「一直抱著」也一樣
        self.assertEqual(out["stop"], [1, 0])                                                    # 除息不會觸發停損
        self.assertEqual(out["many"], [SINCE, SINCE, {"since": SINCE, "one": False}])            # 很多檔時從有參考價那天開始
        self.assertEqual(out["scan"], [0, None])
        self.assertEqual(out["none"], [["0050", 80], ["1101", 10]])
        self.assertTrue(out["same"])
        self.assertIn("用還原股價", out["err"])
        self.assertEqual(out["clean"], [None, True])

    def test_screen_and_strategy_pick_the_same_stocks(self):
        """真的資料：選股頁用還原股價選出來的，跟同樣條件換成策略選出來的一樣"""
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        docs = bundle.load(DATA)
        (tmp / "history.json").write_text(json.dumps(bundle.build(DATA, docs)))
        (tmp / "adj.json").write_text(json.dumps(adjusted.build(docs, json.loads((DATA / "refs.json").read_text(encoding="utf-8")))))
        for f in ("snapshot.json", "refs.json"):
            (tmp / f).symlink_to(DATA / f)
        out = self.js("""
        const snap = read('snapshot.json'), rows = S.freshRows(snap.stocks), adjRows = S.adjustRows(rows, read('adj.json')), refs = read('refs.json'), all = decode(read('history.json'));
        const data = await J.withAdjusted(all, { universe: 'all', adj: true }, { readRefs: async () => refs, today: true });
        for (const conds of [[{ field: 'above_ma20' }, { field: 'k', op: '>', value: 60 }], [{ field: 'chg20', op: '>', value: 10 }], [{ field: 'above_ma60' }]]) {
          const saved = [...conds, { field: '_adj' }], item = fromScreen({ name: 'x', conds: saved }), got = BT.screenLatest(compile(item.source).prog, data, item.settings);
          const page = S.screen(S.rowsFor(saved, rows, adjRows), S.cleanConds(saved)).map(r => r.code), was = S.screen(rows, conds).filter(r => !page.includes(r.code)).length;
          (out.r ||= []).push([page.length, page.filter(c => !got.rows.some(r => r.code === c)).length, got.rows.filter(r => !page.includes(r.code)).length, was, item.settings.adj]);
        }""", tmp)
        for n, missing, extra, was, adj in out["r"]:
            self.assertGreater(n, 20)
            self.assertLessEqual(missing + extra, n * 0.02, out)      # 四捨五入的差別
            self.assertTrue(adj)
        self.assertTrue(any(was for _, _, _, was, _ in out["r"]), out)       # 跟原始股價選出來的不一樣

    def test_saved_screens_and_alerts_remember(self):
        out = self.js("""
        const A = await import(B + 'alerts.js'), rows = [{ code: '1101', market: 'TWSE', date: '2026-12-23', ma20: 10, close: 9, days: 80 }, { code: '1102', market: 'TWSE', date: '2026-12-23', ma20: 10, close: 9, days: 80 }];
        const file = { date: '2026-12-23', since: {}, stocks: { 1101: { ma20: 8 }, 1102: { ma20: null } } }, s = new S.Screener({ date: '2026-12-23', stocks: rows }, null);
        s.useSaved({ conds: [{ field: 'close', op: '>', rhsField: 'ma20' }, { field: '_adj' }], market: 'all' }); out.took = [s.adj, s.conds.length, s.saving.length];
        out.ready = s.setAdj(file); s.run(); out.adj = s.results.map(r => r.code); out.lack = s.lacking('ma20'); s.removeCond(0); out.keep = s.saving; s.adj = false; s.run(); out.off = s.results.length;
        out.stale = S.adjustRows(rows, { ...file, date: '2026-12-22' });
        out.text = S.condText({ field: '_adj' }); out.twice = S.cleanConds([{ field: '_adj' }, { field: '_adj', x: 1 }]);
        const a = { id: 'a', kind: 'screen', on: true, name: 'x', market: 'all', conds: [{ field: 'close', op: '>', rhsField: 'ma20' }, { field: '_adj' }], hits: [], seen: [], last: '2026-12-22' };
        const adjRows = S.adjustRows(rows, file); out.hit = A.evaluate(a, { date: '2026-12-23', rows, adjRows, now: 1 }).hits.map(h => h.code); out.wait = A.evaluate(a, { date: '2026-12-23', rows, now: 1 }) === a;
        const M = await import(new URL('../../mailer/evaluate.mjs', B)), bars = async () => [], ask = adj => M.run({ date: '2026-12-23', members: [{ ref: 1, items: [a], codes: [], state: { a: { last: '2026-12-22', seen: [] } } }] }, { snapshot: { stocks: rows.map(r => ({ ...r, name: r.code })) }, bars, adj });
        out.mail = (await ask(file))[0].alerts.map(x => x.rows.map(r => r.code)); out.none = await ask(null);""")
        self.assertEqual(out["took"], [True, 1, 2])
        self.assertEqual((out["ready"], out["adj"], out["lack"], out["off"], out["stale"]), (True, ["1101"], 1, 2, None))
        self.assertEqual((out["keep"], out["twice"], out["text"]), ([{"field": "_adj"}], [{"field": "_adj"}], "用還原股價"))
        self.assertEqual((out["hit"], out["wait"], out["mail"]), (["1101"], True, [["1101"]]))
        self.assertEqual(out["none"], [{"ref": 1, "state": {"a": {"last": "2026-12-22", "seen": []}}, "alerts": []}])      # 讀不到就下次再看，不用原始股價充數


if __name__ == "__main__":
    unittest.main()
