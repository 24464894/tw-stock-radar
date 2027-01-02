"""公開策略的回測排行 (ranker/rank.mjs、site/js/strategy/ranks.js)：每個策略用同一把尺、作弊的排不進去、容器說的不能信。"""
import json
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path

from tests.test_mail_box import CI, has_docker

ROOT = Path(__file__).resolve().parent.parent
R, BOX, RANKS = ((ROOT / p).as_uri() for p in ("ranker/rank.mjs", "mailer/box.mjs", "site/js/strategy/ranks.js"))


def node(body: str, timeout=300):
    js = f"const R = await import('{R}'), B = await import('{BOX}'), K = await import('{RANKS}'); const out = {{}};\n{body}\nconsole.log(JSON.stringify(out));"
    res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, timeout=timeout, cwd=ROOT)
    if res.returncode:
        raise AssertionError(res.stderr[-3000:])
    return json.loads(res.stdout.strip().splitlines()[-1])


# 60 檔、220 天，上上下下好幾輪，每檔的步調不同；最後一檔是上櫃，不該算進來
HISTORY = """
const days = []; for (let d = Date.UTC(2026, 1, 2); days.length < 220; d += 864e5) if (![0, 6].includes(new Date(d).getUTCDay())) days.push(new Date(d).toISOString().slice(0, 10));
const pack = (c, m, f) => { const px = days.map((_, i) => Math.round(f(i) * 100)); return { c, n: '股' + c, m, d: days.map((_, i) => (i ? 1 : 0)), p: px.map((v, i) => v - (px[i - 1] ?? 0)), o: px.map(() => 0), h: px.map(() => 30), l: px.map(() => -30), v: px.map(() => 5000), g: px.map((v, i) => (i ? v - px[i - 1] : null)) }; };
const wave = k => i => 50 + 6 * Math.sin((i + k * 3) / (4 + k % 5)) + 2 * Math.sin((i * 7 + k) / 3);
const history = { version: 1, dates: days, stocks: [...Array.from({ length: 60 }, (_, k) => pack(String(1101 + k), 'TWSE', wave(k))), pack('6488', 'TPEx', wave(1))] };
const field = R.arena(history), box = job => B.rank(JSON.parse(JSON.stringify(job)), history), go = async (source, pine = true) => R.score(await box({ source, settings: K.RULES, cut: field.cut }), field, pine);
const P = (args, body) => `//@version=6\\nstrategy("x", default_qty_type=strategy.percent_of_equity, default_qty_value=100${args})\\n${body}\\n`;
const CROSS = 'if ta.crossover(close, ta.sma(close, 10))\\n    strategy.entry("L", strategy.long)\\nif ta.crossunder(close, ta.sma(close, 10))\\n    strategy.close("L")';
const WEEK = la => `c = request.security(syminfo.tickerid, "W", close${la})\\nif c > close * 1.01\\n    strategy.entry("L", strategy.long)\\nif c < close\\n    strategy.close("L")`;
"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class RanksTest(unittest.TestCase):
    def test_same_ruler_for_everyone(self):
        out = node(HISTORY + """
        out.head = R.frame(field); out.days = days.slice(-1)[0];
        [out.zh, out.pine, out.lev, out.close] = await Promise.all([go('買進: 上穿(收盤, 均線(10))\\n賣出: 下穿(收盤, 均線(10))', false), go(P('', CROSS)), go(P(', margin_long=10, margin_short=10', CROSS)), go(P(', process_orders_on_close=true', CROSS))]);""")
        self.assertEqual((out["head"]["stocks"], out["head"]["to"]), (60, out["days"]))                # 只有上市的
        for k in ("zh", "pine"):
            self.assertEqual(sorted(out[k]), ["dd", "ret", "trades", "used"])
        self.assertAlmostEqual(out["zh"]["ret"], out["pine"]["ret"], delta=abs(out["pine"]["ret"]) * 0.1 + 0.5)   # 同一條規則，兩種寫法差不多
        self.assertEqual(out["pine"], out["lev"])                                                       # 借錢、收盤價成交都不算數
        self.assertEqual(out["pine"], out["close"])

    def test_cheats_and_idle_ones_are_not_ranked(self):
        out = node(HISTORY + """
        const all = { off: P('', WEEK('')), on: P('', WEEK(', lookahead=barmerge.lookahead_on')), sly: P('', `z = close > 0\\n${WEEK(', lookahead=z')}`), flag: P('', WEEK(', barmerge.gaps_off, true')),
          few: P('', 'if syminfo.ticker == "1101"\\n    strategy.entry("L", strategy.long)'), crash: P('', `if close < 46\\n    runtime.error("x")\\n${CROSS}`) };
        for (const [k, s] of Object.entries(all)) out[k] = (await go(s)).bad ?? 'ok';
        out.zhFew = (await go('買進: 收盤 > 1000\\n賣出: 收盤 < 1', false)).bad; out.syntax = (await go('買進 這是什麼(', false)).bad; out.ind = (await go('//@version=6\\nindicator("x")\\nplot(close)')).bad;""")
        self.assertEqual(out, {"off": "ok", "on": "ahead", "sly": "ahead", "flag": "ahead", "few": "few", "crash": "error", "zhFew": "few", "syntax": "error", "ind": "error"})

    def test_container_answers_are_checked(self):
        out = node(HISTORY + """
        const good = await box({ source: P('', CROSS), settings: K.RULES, cut: field.cut }), copy = () => JSON.parse(JSON.stringify(good)), say = a => { const r = R.score(a, field, true); return r.bad ?? 'ok'; };
        out.good = say(good);
        let a = copy(); a.rows.find(r => r.t.length).t[0][1] = 1; out.cheap = say(a);                 // 那天沒有的價格
        a = copy(); a.rows.find(r => r.t.length).t[0][0] = 9999; out.day = say(a);
        a = copy(); a.rows.splice(0, 20); out.missing = say(a);                                         // 把賠錢的股票藏起來
        a = copy(); a.cut = []; out.nocut = say(a);
        out.junk = [null, {}, { rows: 'x' }, { rows: [null, 5, { c: 1 }] }, { rows: [{ c: '1101', t: 'x', o: [7] }], cut: [] }].map(say);
        a = copy(); for (const r of a.rows) for (const t of r.t) t[4] *= 1e6; const big = R.score(a, field, true); out.capped = big.bad ?? Number.isFinite(big.ret);""")
        self.assertEqual((out["good"], out["cheap"], out["day"], out["missing"], out["nocut"]), ("ok", "error", "error", "error", "ahead"))
        self.assertEqual(out["junk"], ["error"] * 5)
        self.assertIs(out["capped"], True)                                                              # 一次最多買當天成交量的 10%

    def test_queue(self):
        """沒變的不重跑、指標不跑、時間不夠的不寫、太慢的寫 slow、順序照報酬"""
        out = node(HISTORY + """
        const ran = [], fake = async job => { ran.push(job.source); return job.source.includes('SLOW') ? null : box(job); };
        const zh = n => `買進: 上穿(收盤, 均線(${n}))\\n賣出: 下穿(收盤, 均線(${n}))`, list = [['a', zh(10)], ['b', zh(5)], ['c', '//@version=6\\nindicator("x")\\nplot(close)'], ['d', 'SLOW']].map(([id, source]) => ({ id, updated_at: 't1', source }));
        out.rows = await R.rankAll(list, field, { box: fake }); out.ran = ran.length; ran.length = 0;
        const before = K.cleanRanks({ version: 1, ...R.frame(field), rows: out.rows }).by;
        out.again = await R.rankAll(list.map(s => (s.id === 'b' ? { ...s, updated_at: 't2' } : s)), field, { box: fake, before }); out.ranAgain = ran;
        out.late = await R.rankAll(list, field, { box: fake, until: Date.now() });""")
        rows = {r["id"]: r for r in out["rows"]}
        self.assertEqual((sorted(rows), out["ran"], rows["d"]["bad"], rows["a"]["at"]), (["a", "b", "d"], 3, "error", "t1"))
        self.assertGreaterEqual(out["rows"][0]["ret"], out["rows"][1]["ret"])
        self.assertEqual((len(out["ranAgain"]), {r["id"]: r["at"] for r in out["again"]}), (1, {"a": "t1", "b": "t2", "d": "t1"}))
        self.assertEqual(out["late"], [])

    def test_page_arranges_them(self):
        out = node("""
        const head = { version: 1, from: '2026-06-30', to: '2026-12-31', days: 126, stocks: 3, hold: 1 }, n = (id, ret, dd, at = 't') => ({ id, at, ret, dd, trades: 200, used: 20 });
        const r = K.cleanRanks({ ...head, rows: [n('a', 1, -5), n('b', 2, -9), n('c', 1, -3), n('x', 99, 0, 'old'), { id: 'f', at: 't', bad: 'few' }, { id: 'h', at: 't', bad: '<b>' }, { id: 'i', at: 't', ret: '9' }, null] });
        out.list = K.arrange(['i', 'a', 'f', 'x', 'b', 'c', 'h'].map(id => ({ id, updated_at: 't' })), r).map(s => [s.id, s.test.place ?? s.test.bad]);
        out.bad = [null, {}, { ...head, rows: 1 }, { ...head, rows: [], version: 2 }, { ...head, rows: [], from: '<b>' }].map(K.cleanRanks);
        out.none = K.arrange([{ id: 'a', updated_at: 't' }], null).map(s => s.test.bad);""")
        self.assertEqual(out["list"], [["b", 1], ["c", 2], ["a", 3], ["i", "wait"], ["f", "few"], ["x", "edited"], ["h", "wait"]])
        self.assertEqual((out["bad"], out["none"]), ([None] * 5, ["wait"]))

    def test_reads_what_a_visitor_sees(self):
        """讀清單用的是網站公開的函式；資料庫連不上就留著上一次的排行"""
        made = not (ROOT / "site/data/history.json").exists()
        if made:
            subprocess.run(["python3", "-m", "fetcher.bundle"], cwd=ROOT, check=True, capture_output=True)
            self.addCleanup((ROOT / "site/data/history.json").unlink)
        out = node("""
        const { readFileSync, mkdtempSync } = await import('node:fs'), file = `${mkdtempSync(`${process.env.TMPDIR || '/tmp'}/ranks-`)}/r.json`, asked = [], read = () => JSON.parse(readFileSync(file, 'utf8')), log = console.log; console.log = () => {};
        let down = false, old = null;
        const rows = Array.from({ length: 31 }, (_, i) => ({ id: `id${i}`, updated_at: 't', source: '買進 (' })), reply = body => ({ ok: true, json: async () => body });
        globalThis.fetch = async (url, { body } = {}) => {
          if (url.endsWith('/data/ranks.json')) return old ? reply(old) : { ok: false };
          if (down) throw new Error('down');
          const name = url.split('/').at(-1), a = JSON.parse(body); asked.push(name);
          return reply(name === 'list_shared_strategies' ? rows.slice(a.page * 30, a.page * 30 + 30) : rows.filter(r => r.id === a.target && r.id !== 'id3'));      // id3 剛好被隱藏
        };
        await R.main(file); old = read(); out.first = [old.rows.length, [...new Set(old.rows.map(r => r.bad))], K.cleanRanks(old) !== null];
        out.asked = [...new Set(asked)].sort();
        down = true; await R.main(file); out.kept = JSON.stringify(read()) === JSON.stringify(old); console.log = log;""")
        self.assertEqual((out["first"], out["kept"]), ([30, ["error"], True], True))
        self.assertEqual(out["asked"], ["get_shared_strategy", "list_shared_strategies"])

    def test_no_secrets_and_never_blocks_publishing(self):
        """算排行的工作跟發佈分開：沒有密碼、只能讀，失敗了網站照樣發佈；測試沒過還是不能發佈"""
        yml = (ROOT / ".github/workflows/pages.yml").read_text("utf-8")
        job = re.search(r"^  ranks:\n(.*?)(?=^  \w+:\n)", yml, re.S | re.M)[1]
        self.assertNotIn("secrets.", job)
        self.assertIn("permissions:\n      contents: read\n", job)
        self.assertIn("persist-credentials: false", job)
        deploy = yml[yml.index("\n  deploy:"):]
        self.assertIn("needs: [pick, test, ranks]", deploy)
        self.assertIn("needs.pick.result == 'success' && needs.test.result == 'success'", deploy)
        src = (ROOT / "ranker/rank.mjs").read_text("utf-8")
        for log in re.findall(r"console\.log\((.*)\);", src):
            self.assertIsNone(re.search(r"\.(id|name|source|author)\b", log), "執行紀錄是公開的，不能印策略的內容")

    def test_in_a_real_container(self):
        if not has_docker():
            if CI:
                self.fail("GitHub Actions 上一定要有 Docker")
            self.skipTest("Docker not running")
        made = not (ROOT / "site/data/history.json").exists()
        if made:
            subprocess.run(["python3", "-m", "fetcher.bundle"], cwd=ROOT, check=True, capture_output=True)
            self.addCleanup((ROOT / "site/data/history.json").unlink)
        out = node("""
        const field = R.arena(JSON.parse((await import('node:fs')).readFileSync('site/data/history.json', 'utf8')));
        out.rows = await R.rankAll([['a', '買進: 上穿(收盤, 均線(10))\\n賣出: 下穿(收盤, 均線(10))'], ['b', '//@version=6\\nstrategy("x", default_qty_type=strategy.percent_of_equity, default_qty_value=100)\\nif close > open\\n    strategy.entry("L", strategy.long)\\nif close < open\\n    strategy.close("L")'], ['c', '買進 (']].map(([id, source]) => ({ id, updated_at: 't', source })), field);""")
        rows = {r["id"]: r for r in out["rows"]}
        self.assertEqual(rows["c"]["bad"], "error")
        for k in "ab":
            self.assertNotIn("bad", rows[k])
            self.assertGreater(rows[k]["trades"], 100)


if __name__ == "__main__":
    unittest.main()
