"""會員寫的策略在寄信的機器上怎麼跑：mailer/scan.mjs 開容器，mailer/box.mjs 在裡面跑。

容器那幾項要有 Docker。本機沒有就略過，在 GitHub Actions 上一定要跑：隔離沒有測過，就不能上線。
"""
import json
import os
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCAN = (ROOT / "mailer/scan.mjs").as_uri()
CI = os.environ.get("GITHUB_ACTIONS") == "true"


def has_docker() -> bool:
    return bool(shutil.which("docker")) and subprocess.run(["docker", "info"], capture_output=True).returncode == 0


def node(body: str, env=None, timeout=300):
    js = f"const S = await import('{SCAN}'); const out = {{}};\n{body}\nconsole.log(JSON.stringify(out));"
    res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, timeout=timeout, env=env, cwd=ROOT)
    if res.returncode:
        raise AssertionError(res.stderr[-3000:])
    return json.loads(res.stdout.strip().splitlines()[-1])


# 三檔股票、80 天：A 一路漲、B 一路跌、C 最後一天跳空大漲
HISTORY = """
const days = [], n = 80; for (let d = Date.UTC(2026, 8, 1); days.length < n; d += 864e5) if (![0, 6].includes(new Date(d).getUTCDay())) days.push(new Date(d).toISOString().slice(0, 10));
const pack = (c, f) => { const px = days.map((_, i) => Math.round(f(i) * 100)); return { c, n: '股' + c, m: 'TWSE', d: days.map((_, i) => (i ? 1 : 0)), p: px.map((v, i) => v - (px[i - 1] ?? 0)), o: px.map(() => 0), h: px.map(() => 10), l: px.map(() => -10), v: px.map(() => 5000), g: px.map((v, i) => (i ? v - px[i - 1] : null)) }; };
const history = { version: 1, dates: days, stocks: [pack('1101', i => 50 + i * .2), pack('1102', i => 80 - i * .2), pack('1103', i => (i === n - 1 ? 55 : 50))] }, date = days.at(-1);
"""
PINE = '//@version=6\nindicator("x")\nalertcondition(ta.crossover(close, ta.sma(close, 20)), "上穿")'
PINE_BUY = '//@version=6\nstrategy("x")\nif ta.crossover(close, ta.sma(close, 20))\n    strategy.entry("L", strategy.long)'


@unittest.skipUnless(shutil.which("node"), "node not installed")
class BoxTest(unittest.TestCase):
    def test_same_answer_as_the_site(self):
        out = node(HISTORY + f"""
        const {{ today }} = await import('{(ROOT / "mailer/box.mjs").as_uri()}');
        const go = (source, settings = {{ universe: 'all' }}, d = date) => today({{ source, settings, date: d }}, history);
        out.up = await go('買進: 收盤 > 均線(20)\\n賣出: 收盤 < 均線(20)');
        out.watch = await go('買進: 收盤 > 均線(20)\\n賣出: 收盤 < 均線(20)', {{ universe: 'watchlist', codes: ['1103', '1102'] }});
        out.old = await go('買進: 收盤 > 1\\n賣出: 收盤 < 1', undefined, '2020-01-01'); out.bad = await go('買進 這是什麼(');
        out.pine = await go({json.dumps(PINE)}); out.buy = await go({json.dumps(PINE_BUY)});
        out.noAlert = await go('//@version=6\\nindicator("x")\\nplot(close)');""")
        self.assertEqual((sorted(out["up"]), out["watch"]), (["1101", "1103"], ["1103"]))
        self.assertEqual((out["old"], out["bad"], out["noAlert"]), (None, None, None))
        self.assertEqual((out["pine"], out["buy"]), (["1103"], ["1103"]))

    def test_answers_are_not_trusted(self):
        out = node("""
        const known = new Map([['1101', ''], ['1102', '']]);
        out.ok = S.clean({ codes: ['1101', '1101', '<b>', 7, { a: 1 }, '__proto__'] }, known);
        out.bad = [null, 5, {}, { codes: 'x' }, { codes: null }].map(x => S.clean(x, known));
        const say = text => () => ['node', '-e', text];
        out.junk = await S.runBox({}, { make: say("process.stdout.write('not json')") });
        out.crash = await S.runBox({}, { make: say("process.stdout.write('{\\"codes\\":[]}'); process.exit(3)") });
        out.long = await S.runBox({}, { make: say("setInterval(() => process.stdout.write('x'.repeat(1e5)), 1)") });
        out.slow = await S.runBox({}, { limit: 300, make: say('setInterval(() => {}, 1000)') });
        out.none = await S.runBox({}, { make: () => ['no-such-program'] });
        out.env = await S.runBox({}, { make: say("process.stdout.write(JSON.stringify(Object.keys(process.env)))") });""", env={**os.environ, "SMTP_PASSWORD": "x", "MAIL_DB_KEY": "y"})
        self.assertEqual((out["ok"], out["bad"]), (["1101"], [None] * 5))
        self.assertEqual([out[k] for k in ("junk", "crash", "long", "slow", "none")], [None] * 5)      # 容器開不起來也是 null，不會改成直接跑
        self.assertLessEqual(set(out["env"]), {"PATH", "HOME"})

    def test_everyone_gets_a_turn(self):
        out = node("""
        const jobs = (who, n) => Array.from({ length: n }, (_, i) => ({ who, source: `${who}${i}`, settings: {}, scope: 'all', codes: [] })), known = new Set(['1']), ran = [];
        const box = async j => { ran.push(j.source); return { codes: ['1'] }; };
        const got = await S.scanAll([...jobs('a', 14), ...jobs('b', 2)], { date: 'd', known, box, workers: 1 });
        out.ran = ran; out.nulls = got.filter(x => x === null).length;
        const same = { who: 'a', source: 's', settings: {}, scope: 'watchlist', codes: ['1'] }; let n = 0;
        out.shared = await S.scanAll([same, { ...same, who: 'b' }, { ...same, who: 'c', codes: ['2'] }], { date: 'd', known, box: async () => { n++; return { codes: ['1'] }; } }); out.times = n;
        out.late = await S.scanAll(jobs('a', 2), { date: 'd', known, box, until: Date.now() - 1 });""")
        self.assertEqual(out["ran"][:4], ["a0", "b0", "a1", "b1"])
        self.assertEqual((len(out["ran"]), out["nulls"]), (12, 4))                                      # 一人一晚最多 10 個
        self.assertEqual((out["shared"], out["times"]), ([["1"]] * 3, 2))                               # 一樣的只跑一次
        self.assertEqual(out["late"], [None, None])

    def test_container_is_locked_down(self):
        cmd = node("out.cmd = S.command('x');")["cmd"]
        for flag in ("--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--user=65534:65534", "--pull=never", "--rm"):
            self.assertIn(flag, cmd)
        self.assertFalse([x for x in cmd if x in ("-e", "--env", "--env-file", "--privileged")])
        mounts = [cmd[i + 1] for i, x in enumerate(cmd) if x == "-v"]
        self.assertEqual(sorted(m.split(":", 1)[1] for m in mounts), ["/app/mailer/box.mjs:ro", "/app/site:ro"])


class DockerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not has_docker():
            if CI:
                raise AssertionError("GitHub Actions 上一定要有 Docker，才測得到隔離")
            raise unittest.SkipTest("Docker not running")

    def test_nothing_gets_in_or_out(self):
        """同樣的容器設定，換成一支想偷東西的程式"""
        evil = """
        const fs = require('fs'), net = require('net'), out = {};
        const tryIt = f => { try { return f(); } catch (e) { return 'no'; } };
        out.env = Object.entries(process.env).filter(([k, v]) => /SMTP|MAIL|KEY|SECRET|TOKEN/i.test(k) || v === 'hunter2').length;
        out.uid = process.getuid(); out.write = tryIt(() => { fs.writeFileSync('/app/site/x', '1'); return 'wrote'; }); out.tmp = tryIt(() => { fs.writeFileSync('/tmp/x', '1'); return 'wrote'; });
        out.procs = fs.readdirSync('/proc').filter(x => /^\\d+$/.test(x)).length; out.sock = fs.existsSync('/var/run/docker.sock'); out.app = fs.readdirSync('/app').sort();
        out.nics = Object.keys(require('os').networkInterfaces());
        const go = (host, port) => new Promise(r => { const s = net.connect({ host, port, timeout: 3000 }); s.on('connect', () => r('connected')); s.on('error', () => r('no')); s.on('timeout', () => r('no')); });
        Promise.all([go('1.1.1.1', 443), go('172.17.0.1', 22), fetch('https://example.com').then(() => 'connected', () => 'no')]).then(n => { out.net = n; process.stdout.write(JSON.stringify(out)); process.exit(0); });
        """
        out = node(f"""
        const make = name => {{ const c = S.command(name), i = c.indexOf(S.IMAGE); return [...c.slice(0, i + 1), '-e', {json.dumps(evil)}]; }};
        out.r = await S.runBox({{}}, {{ make }});""", env={**os.environ, "SMTP_PASSWORD": "hunter2", "MAIL_DB_KEY": "hunter2"})["r"]
        self.assertEqual((out["env"], out["uid"], out["write"], out["tmp"]), (0, 65534, "no", "no"))
        self.assertEqual((out["net"], out["sock"], out["app"]), (["no", "no", "no"], False, ["mailer", "site"]))
        self.assertLessEqual(set(out["nics"]), {"lo"})
        self.assertLessEqual(out["procs"], 2)

    def test_real_run_and_a_stuck_one(self):
        made = not (ROOT / "site/data/history.json").exists()
        if made:
            subprocess.run(["python3", "-m", "fetcher.bundle"], cwd=ROOT, check=True, capture_output=True)
            self.addCleanup((ROOT / "site/data/history.json").unlink)
        out = node(f"""
        const day = JSON.parse((await import('node:fs')).readFileSync('site/data/meta.json', 'utf8')).latest_trading_date;
        const job = source => ({{ source, date: day, settings: {{ universe: 'watchlist', codes: ['2330', '0050'] }} }});
        out.own = await S.runBox(job('買進: 收盤 > 1\\n賣出: 收盤 < 1'));
        out.pine = await S.runBox(job('//@version=6\\nindicator("x")\\nalertcondition(close > 1, "a")'));
        const make = name => {{ const c = S.command(name), i = c.indexOf(S.IMAGE); out.name = name; return [...c.slice(0, i + 1), '-e', 'for (;;) {{}}']; }};
        out.stuck = await S.runBox({{}}, {{ limit: 4000, make }});
        await new Promise(r => setTimeout(r, 3000));""")
        self.assertEqual((sorted(out["own"]["codes"]), sorted(out["pine"]["codes"]), out["stuck"]), (["0050", "2330"], ["0050", "2330"], None))
        left = subprocess.run(["docker", "ps", "-aq", "--filter", f"name={out['name']}"], capture_output=True, text=True).stdout
        self.assertEqual(left.strip(), "")                                                              # 卡住的容器有關掉


if __name__ == "__main__":
    unittest.main()
