"""警示寄信：資料庫權限、判斷、寄信流程。寄到測試自己開的假 SMTP 伺服器，不會寄出真的信。"""

import contextlib
import io
import json
import re
import shutil
import smtplib
import socketserver
import subprocess
import threading
import unittest
import urllib.error
from datetime import date, datetime, timedelta
from email import message_from_bytes, policy
from pathlib import Path
from unittest import mock

from mailer import send
from tests import test_supabase_schema as S

ROOT = Path(__file__).resolve().parent.parent
DAY = datetime.now(send.TAIPEI).date().isoformat()
NEXT = (datetime.now(send.TAIPEI).date() + timedelta(days=1)).isoformat()


class FakeSMTP(socketserver.ThreadingTCPServer):
    """收下信放進 box。reject 裡的信箱一律拒收；drop=True 時收到內容後直接斷線。"""
    allow_reuse_address = daemon_threads = True

    def __init__(self):
        self.box, self.reject, self.drop = [], set(), False
        super().__init__(("127.0.0.1", 0), self.Handler)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            say = lambda s: self.wfile.write(s.encode() + b"\r\n")  # noqa: E731
            say("220 test")
            while line := self.rfile.readline():
                cmd = line.decode().strip()
                if cmd[:4].upper() == "RCPT" and any(a in cmd for a in self.server.reject):
                    say("550 no such user")
                elif cmd.upper() == "DATA":
                    say("354 go")
                    data = b""
                    while (x := self.rfile.readline()) != b".\r\n":
                        data += x
                    if self.server.drop:
                        return
                    self.server.box.append(message_from_bytes(data, policy=policy.default))
                    say("250 ok")
                elif cmd.upper() == "QUIT":
                    say("221 bye")
                    return
                else:
                    say("250 ok")

    def open(self):
        return smtplib.SMTP("127.0.0.1", self.server_address[1], timeout=5)


def lit(v):
    if v is None:
        return "null"
    if isinstance(v, int):
        return str(v)
    return "'" + (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else str(v)).replace("'", "''") + "'"


@unittest.skipUnless(S.PG_BIN and S.RUNAS is not None and shutil.which("psql") and shutil.which("node"), "PostgreSQL / node not available")
class AlertMailDbTest(unittest.TestCase):
    _B = S.SupabaseSchemaTest
    setUpClass, tearDownClass = classmethod(_B.setUpClass.__func__), classmethod(_B.tearDownClass.__func__)
    psql, sql_file = classmethod(_B.psql.__func__), classmethod(_B.sql_file.__func__)
    admin_sql, as_user, ok, fails, new_user = _B.admin_sql, _B.as_user, _B.ok, _B.fails, _B.new_user

    def setUp(self):
        self.admin_sql("delete from auth.users; delete from mailer.days; update mailer.config set open = true, daily_cap = 300, key_hash = null")
        self.a, self.b = self.new_user("a@example.com", "小明"), self.new_user("b@example.com")
        self.key = self.admin_sql("select mailer.new_key()")
        self.smtp = FakeSMTP()
        self.addCleanup(self.smtp.server_close)
        self.addCleanup(self.smtp.shutdown)

    # 跟真的一樣：用 anon 身分呼叫，只多帶一把寄信金鑰
    def rpc(self, name, **args):
        good, out = self.as_user(None, f"select public.{name}({', '.join(f'{k} => {lit(v)}' for k, v in {'p_key': self.key, **args}.items())})", role="anon")
        if "does not exist" in out and name not in ("mail_due", "mail_claim", "mail_release"):
            raise send.Missing("還沒執行那一份 SQL")                                        # 跟真的資料庫回 404 一樣
        self.assertTrue(good, out)
        try:
            return json.loads(out) if out else None
        except json.JSONDecodeError:
            return out

    def go(self, day=DAY, alerts=None, **more):
        """alerts：{信箱: [警示]}；不給就每個人都有一個。"""
        self.seen = []

        def ev(_, members, _until):
            self.seen += members
            out = {}
            for m in members:
                mail = self.admin_sql(f"select email from auth.users where id = '{m['ref']}'")
                hit = [{"text": "2330 台積電 股價漲到 2000", "more": 0, "label": "當天最高", "rows": [{"code": "2330", "name": "台積電", "d": day, "v": 2130.0}]}]
                out[m["ref"]] = {"ref": m["ref"], "state": {"x": {"last": day}}, "alerts": hit if alerts is None else alerts.get(mail, [])}
            return out
        return send.run(self, self.smtp.open, ("選股雷達", "radar@example.com"), day, pause=0, evaluate=ev, **more)

    def join(self, uid, confirm=True):
        self.ok(uid, "select public.mail_set(true)")
        if confirm:
            self.admin_sql(f"update mailer.members set confirmed_email = (select email from auth.users where id = user_id) where user_id = '{uid}'")

    def to(self):
        return sorted(str(m["To"]) for m in self.smtp.box)

    # ------------------------------------------------------------ 權限

    def test_nobody_reads_the_tables_or_calls_without_key(self):
        self.join(self.a)
        for role, uid in (("anon", None), ("authenticated", self.a)):
            for t in ("members", "config", "days"):
                self.assertIn("permission denied", self.fails(uid, f"select * from mailer.{t}", role))
            self.assertIn("permission denied", self.fails(uid, "select mailer.new_key()", role))
        for bad in ("null", "''", "'mail_x'"):
            self.assertIn("金鑰", self.fails(None, f"select public.mail_due({bad}, '{DAY}')", "anon"))
            self.assertIn("金鑰", self.fails(None, f"select public.mail_claim({bad}, '{self.a}', '{DAY}', 'digest')", "anon"))
            self.assertIn("金鑰", self.fails(None, f"select public.mail_release({bad}, '{self.a}')", "anon"))
        self.assertIn("permission denied", self.fails(self.a, f"select public.mail_due('{self.key}', '{DAY}')"))   # 會員就算拿到金鑰也不是走這裡
        self.assertIn("permission denied", self.fails(None, "select public.mail_set(true)", "anon"))
        self.assertNotIn(self.key, self.admin_sql("select * from mailer.config"))         # 只存雜湊
        self.assertTrue(json.loads(self.ok(None, "select public.mail_status()", "anon"))["available"])

    def test_rerun_of_the_sql_keeps_key_and_members(self):
        self.join(self.a)
        self.sql_file(ROOT / "supabase/migrations/005_alert_mail.sql")
        self.assertEqual([m["email"] for m in self.rpc("mail_due", p_date=DAY)], ["a@example.com"])
        self.admin_sql("select mailer.new_key()")                                          # 換金鑰後舊的失效
        self.assertIn("金鑰", self.fails(None, f"select public.mail_due('{self.key}', '{DAY}')", "anon"))

    def test_due_returns_only_what_is_needed(self):
        self.join(self.a)
        self.ok(self.a, """insert into public.user_docs (kind, key, data) values ('alerts', 'all', '{"items": [{"id": "k"}], "read": 1}'), ('drawings', '2330', '{"secret": 1}')""")
        self.ok(self.a, "update public.watchlists set codes = '{2330}'")
        [m] = self.rpc("mail_due", p_date=DAY)
        self.assertEqual(sorted(set(m) - {"strategies"}), ["codes", "email", "items", "kind", "ref", "state", "token"])
        self.assertEqual((m["kind"], m["items"], m["codes"], m["state"]), ("digest", [{"id": "k"}], ["2330"], {}))
        self.admin_sql(f"update public.profiles set disabled = true where id = '{self.a}'")
        self.assertEqual(self.rpc("mail_due", p_date=DAY), [])

    def test_closed_means_admins_only(self):
        self.join(self.b)
        self.admin_sql(f"update mailer.config set open = false; update public.profiles set role = 'admin' where id = '{self.a}'")
        self.assertIn("還沒開放", self.fails(self.b, "select public.mail_set(true)"))
        self.assertFalse(json.loads(self.ok(self.b, "select public.mail_status()"))["available"])
        self.join(self.a)
        st = json.loads(self.ok(self.a, "select public.mail_status()"))
        self.assertEqual((st["available"], st["on"], st["admin"]["open"], st["admin"]["members"]), (True, True, False, 2))
        self.go()
        self.assertEqual(self.to(), ["a@example.com"])                                    # 先前打開的一般會員也不寄

    # ------------------------------------------------------------ 流程

    def test_confirm_then_digest_then_off(self):
        self.go()
        self.assertEqual(self.smtp.box, [])                                               # 預設關閉
        self.join(self.a, confirm=False)
        self.assertEqual(self.go()["confirm"], 1)
        [m] = self.smtp.box
        self.assertEqual((str(m["To"]), self.seen), ("a@example.com", []))                # 沒確認前，連警示都不會拿出來算
        text = m.get_body(("plain",)).get_content()
        self.assertNotIn("小明", text)
        token = text.split("#/mail-on?t=")[1].split()[0]
        self.go(); self.go(NEXT)                                                          # noqa: E702
        self.assertEqual(len(self.smtp.box), 1)                                           # 確認信不會一直寄
        self.assertEqual(self.ok(None, "select public.mail_confirm(gen_random_uuid())", "anon"), "f")
        self.assertEqual(self.ok(None, f"select public.mail_confirm('{token}')", "anon"), "t")
        self.assertEqual(self.ok(None, f"select public.mail_confirm('{token}')", "anon"), "f")   # 只能用一次
        self.assertEqual(self.go()["sent"], 1)
        d = self.smtp.box[1]
        text = d.get_body(("plain",)).get_content()
        self.assertIn("2330 台積電　當天最高 2,130", text)
        self.assertIn("不是買賣建議", text)
        self.assertEqual(self.go(), {"sent": 0, "confirm": 0, "quiet": 0, "refused": 0, "unknown": 0, "capped": 0})   # 同一天重跑
        off = text.split("#/mail-off?t=")[1].split()[0]
        self.assertIn(off, str(d["List-Unsubscribe"]).replace("\r\n ", ""))
        self.assertEqual(self.ok(None, f"select public.mail_off('{off}')", "anon"), "t")
        self.go(NEXT)
        self.assertEqual(len(self.smtp.box), 2)
        self.join(self.a)                                                                 # 重新打開：同一天不會再多一封
        self.go()
        self.assertEqual(len(self.smtp.box), 2)

    def test_late_run_and_backup_run_send_one_mail(self):
        """22:37 那次晚了，跟 23:43 的備用撞在一起：兩邊都拿到同一批名單之後才開始登記，還是一人一封。"""
        self.join(self.a), self.join(self.b)
        both, sent, errs = threading.Barrier(2, timeout=30), [], []

        def ev(_, members, _until):
            both.wait()
            return {m["ref"]: {"ref": m["ref"], "state": {}, "alerts": [{"text": "x", "more": 0, "label": "", "rows": []}]} for m in members}

        def one():
            try:
                sent.append(send.run(self, self.smtp.open, ("尋牛", "radar@example.com"), DAY, pause=0, evaluate=ev)["sent"])
            except Exception as err:  # noqa: BLE001
                errs.append(err)
        runs = [threading.Thread(target=one) for _ in range(2)]
        for t in runs:
            t.start()
        for t in runs:
            t.join()
        self.assertEqual((errs, sum(sent), len(sent)), ([], 2, 2))
        self.assertEqual(self.to(), ["a@example.com", "b@example.com"])
        self.assertEqual(self.admin_sql("select sent from mailer.days"), "2")
        self.assertEqual(self.go()["sent"], 0)                                            # 之後備用才跑也一樣

    def test_new_address_needs_new_confirmation(self):
        self.join(self.a)
        self.admin_sql(f"update auth.users set email = 'stranger@example.com' where id = '{self.a}'")
        self.assertEqual((self.go()["confirm"], self.go()["confirm"]), (1, 0))

    def test_quiet_members_get_nothing_but_move_on(self):
        self.join(self.a), self.join(self.b)
        n = self.go(alerts={"b@example.com": [{"text": "x", "more": 3, "label": "", "rows": []}]})
        self.assertEqual((n["sent"], n["quiet"], self.to()), (1, 1, ["b@example.com"]))
        self.assertEqual(self.rpc("mail_due", p_date=DAY), [])
        self.assertEqual({m["ref"]: m["state"] for m in self.rpc("mail_due", p_date=NEXT)}[self.a], {"x": {"last": DAY}})

    def test_refused_is_retried_but_unknown_is_not(self):
        self.join(self.a), self.join(self.b)
        self.smtp.reject.add("a@example.com")
        n = self.go()
        self.assertEqual((n["refused"], n["sent"], self.to()), (1, 1, ["b@example.com"]))
        self.assertEqual(self.admin_sql("select sent from mailer.days"), "1")
        self.smtp.reject.clear()
        self.assertEqual((self.go()["sent"], self.to()), (1, ["a@example.com", "b@example.com"]))
        self.smtp.drop = True
        self.assertEqual(self.go(NEXT)["unknown"], 2)
        self.smtp.drop = False
        self.assertEqual(self.go(NEXT)["sent"], 0)

    def test_daily_cap_holds_across_runs(self):
        self.join(self.a), self.join(self.b)
        self.admin_sql("update mailer.config set daily_cap = 1")
        self.assertEqual((self.go()["capped"], self.go()["sent"], len(self.smtp.box)), (1, 0, 1))
        first = self.to()[0]
        self.admin_sql("delete from mailer.days")
        self.go(NEXT)
        self.assertNotEqual(str(self.smtp.box[1]["To"]), first)                            # 上次沒輪到的先寄

    def test_stops_after_repeated_refusals_and_deletes_with_account(self):
        for i in range(8):
            u = self.new_user(f"bad{i}@example.com")
            self.join(u)
        self.smtp.reject.add("bad")
        with self.assertRaises(send.Stop):
            self.go()
        self.assertEqual(len(self.rpc("mail_due", p_date=DAY)), 8)
        self.admin_sql("delete from auth.users")
        self.assertEqual(self.admin_sql("select count(*) from mailer.members"), "0")


@unittest.skipUnless(S.PG_BIN and S.RUNAS is not None and shutil.which("psql") and shutil.which("node"), "PostgreSQL / node not available")
class MailStrategiesDbTest(AlertMailDbTest):
    """跑過 007 之後，上面每一項都還要一樣，再加上策略"""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.sql_file(ROOT / "supabase/strategies.sql")
        for _ in range(2):                                                                # 要能重複執行
            cls.sql_file(ROOT / "supabase/migrations/007_mail_strategies.sql")

    def setUp(self):
        super().setUp()
        self.sql_file(ROOT / "supabase/migrations/007_mail_strategies.sql")               # 有一項會重跑 005，那會把 007 蓋掉

    def test_only_strategies_with_an_active_alert_are_read(self):
        self.join(self.a), self.join(self.b)
        ids = {n: self.ok(self.a, f"insert into public.strategies (name, source) values ('{n}', '買進 {n}') returning id") for n in ("甲", "乙", "丙", "丁")}
        self.ok(self.b, "insert into public.strategies (name, source) values ('甲', '別人的')")
        items = [{"id": "1", "kind": "strategy", "on": True, "strategy": ids["甲"], "name": "甲"}, {"id": "2", "kind": "strategy", "on": False, "strategy": ids["乙"], "name": "乙"},
                 {"id": "3", "kind": "strategy", "on": True, "strategy": "local-1", "name": "丙"}, {"id": "4", "kind": "screen", "on": True, "name": "丁"}]
        self.ok(self.a, f"insert into public.user_docs (kind, key, data) values ('alerts', 'all', {lit({'items': items})})")
        due = {m["ref"]: m for m in self.rpc("mail_due", p_date=DAY)}
        self.assertEqual(sorted(s["source"] for s in due[self.a]["strategies"]), ["買進 丙", "買進 甲"])
        self.assertEqual(sorted(due[self.a]["strategies"][0]), ["id", "name", "settings", "source"])
        self.assertEqual(due[self.b]["strategies"], [])
        self.ok(self.a, "select public.mail_set(false)")                                  # 關掉寄信就看不到
        self.assertNotIn(self.a, [m["ref"] for m in self.rpc("mail_due", p_date=DAY)])
        for role, uid in (("anon", None), ("authenticated", self.a)):
            self.assertIn("permission denied", self.fails(uid, f"select mailer.alert_strategies('{self.a}', '[]')", role))
        self.assertTrue(json.loads(self.ok(None, "select public.mail_status()", "anon"))["scripts"])

    def test_unconfirmed_members_strategies_stay_private(self):
        self.join(self.a, confirm=False)
        self.ok(self.a, "insert into public.strategies (name, source) values ('甲', '買進')")
        self.ok(self.a, """insert into public.user_docs (kind, key, data) values ('alerts', 'all', '{"items": [{"id": "1", "kind": "strategy", "on": true, "name": "甲"}]}')""")
        [m] = self.rpc("mail_due", p_date=DAY)
        self.assertEqual((m["kind"], m["items"], m["strategies"]), ("confirm", None, None))


@unittest.skipUnless(shutil.which("node"), "node not installed")
class EvaluateTest(unittest.TestCase):
    def js(self, body):
        js = f"const E = await import('{(ROOT / 'mailer/evaluate.mjs').as_uri()}'); const out = {{}};\n{body}\nconsole.log(JSON.stringify(out));"
        res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        return json.loads(res.stdout)

    PRE = """
        const bars = [['2026-12-22', 1, 105, 95, 100, 1], ['2026-12-23', 1, 112, 99, 101, 1], ['2026-12-24', 1, 115, 90, 95, 1]];
        const rows = [{ code: '1', chg_pct: 5 }, { code: '2', chg_pct: 1 }, { code: '3', chg_pct: 9 }];
        const c = d => ({ date: d, bars, rows, watch: ['1', '2'] }), T = '2026-12-24', Y = '2026-12-23';
        const P = { id: 'p', kind: 'price', code: '1', op: '>=', value: 110, on: true, hits: [], last: '2026-12-22', created: '2026-12-22' };
        const F = { id: 'f', kind: 'field', code: '*', cond: { field: 'chg_pct', op: '>', value: 3 }, on: true, hits: [] };
        const S = { ...F, id: 's', kind: 'screen', code: undefined, name: 'n', conds: [{ field: 'chg_pct', op: '>', value: 3 }] };
        const n = r => [r.hits.map(h => h.d + h.code), r.state];
    """

    def test_price(self):
        out = self.js(self.PRE + """
        const one = E.checkOne(P, undefined, c(Y)); out.first = n(one);
        out.noRepeat = n(E.checkOne(P, one.state, c(T)));                                   // 會員還沒開網站，隔天還在價位上：不重複寄
        const site = { ...P, on: false, last: Y, hits: [{ d: Y, code: '1', v: 112 }] };
        out.siteFirst = n(E.checkOne(site, undefined, c(Y)));                               // 網站先發現也要寄
        out.siteLater = n(E.checkOne(site, one.state, c(T)));                               // 寄過了，網站才發現：不再寄
        out.siteFirst2 = n(E.checkOne({ ...site, last: T, hits: [{ d: T, code: '1', v: 115 }] }, { last: Y }, c(T)));
        out.rearmed = n(E.checkOne({ ...site, on: true, last: Y }, one.state, c(T)));       // 重新打開後又碰到：再寄
        out.off = n(E.checkOne({ ...P, on: false }, undefined, c(T)));
        out.oldHit = n(E.checkOne(site, undefined, c(T)));                                  // 打開寄信之前的舊紀錄不寄
        out.checked = n(E.checkOne({ ...P, last: T }, undefined, c(T)));""")
        y, t = "2026-12-23", "2026-12-24"
        self.assertEqual(out["first"], [[y + "1"], {"last": y, "fired": y}])
        self.assertEqual(out["noRepeat"], [[], {"last": t, "fired": y}])
        self.assertEqual(out["siteFirst"], [[y + "1"], {"last": y, "fired": y}])
        self.assertEqual(out["siteLater"], [[], {"last": t, "fired": y}])
        self.assertEqual(out["siteFirst2"], [[t + "1"], {"last": t, "fired": t}])
        self.assertEqual(out["rearmed"], [[t + "1"], {"last": t, "fired": t}])
        self.assertEqual((out["off"][0], out["oldHit"][0], out["checked"][0]), ([], [], []))

    def test_conditions(self):
        out = self.js(self.PRE + """
        out.field = n(E.checkOne(F, undefined, c(Y)));
        out.same = n(E.checkOne(F, { last: Y, seen: ['1'] }, c(T)));
        out.siteSaw = n(E.checkOne({ ...F, last: T, seen: ['1'], hits: [{ d: T, code: '1', v: 5 }] }, undefined, c(T)));
        out.siteSaw2 = n(E.checkOne({ ...F, last: T, seen: ['1'], hits: [{ d: T, code: '1', v: 5 }] }, { last: Y, seen: [] }, c(T)));
        out.screen1 = n(E.checkOne(S, undefined, c(Y))); out.screen2 = n(E.checkOne(S, { last: Y, seen: ['1'] }, c(T)));
        const many = { ...c(T), rows: Array.from({ length: 1200 }, (_, i) => ({ code: String(i), chg_pct: 9 })) };
        out.wide = n(E.checkOne(S, { last: Y, seen: [] }, many)); out.narrow = n(E.checkOne(S, { last: Y }, c(T)));
        out.off = n(E.checkOne({ ...F, on: false }, { last: Y, seen: ['9'] }, c(T)));
        const snap = { stocks: rows.map(r => ({ ...r, name: '股' + r.code, market: 'TWSE', date: T })) };
        out.run = await E.run({ date: T, members: [{ ref: 'r', items: [F, { ...P, code: '1' }, { bad: 1 }], codes: ['1', '3'], state: { gone: { last: Y } } }, { ref: 'q', items: null, codes: null, state: null }] },
          { snapshot: snap, bars: async () => { throw new Error('x'); } });""")
        t = "2026-12-24"
        self.assertEqual(out["field"][0], ["2026-12-231"])
        self.assertEqual((out["same"][0], out["siteSaw"][0], out["siteSaw2"][0]), ([], [t + "1"], [t + "1"]))
        self.assertEqual((out["screen1"][0], out["screen2"][0]), ([], [t + "3"]))
        self.assertEqual((out["wide"], out["narrow"]), ([[], {"last": t}], [[], {"last": t, "seen": ["1", "3"]}]))
        self.assertEqual(out["off"], [[], {"last": "2026-12-23", "seen": ["9"]}])
        self.assertEqual(out["run"][1], {"ref": "q", "state": {}, "alerts": []})
        self.assertEqual(out["run"][0]["state"], {"f": {"last": t, "seen": ["1", "3"]}})    # 讀不到股價的下次再看，刪掉的警示不留
        self.assertEqual([r["name"] for r in out["run"][0]["alerts"][0]["rows"]], ["股1", "股3"])

    def test_news(self):
        out = self.js(self.PRE + """
        const N = (code, date, time, title) => ({ code, date, time, title });
        const old = N('1', T, '09:00', '舊的'), later = N('1', T, '21:00', '新的'), other = N('9', T, '21:00', '不在自選'), way = N('2', '2026-12-20', '10:00', '很久以前');
        const { newsId } = await import('ROOT/site/js/alerts.js');
        const W = { id: 'w', kind: 'news', code: '*', on: true, hits: [], last: T, seen: [newsId(old)], created: T }, D = '2026-12-25';
        out.next = E.checkOne(W, { last: T, seen: [newsId(old)] }, { ...c(D), news: [later, other, way, old] });
        out.again = n(E.checkOne(W, out.next.state, { ...c('2026-12-26'), news: [later, other, way, old] }));
        out.none = n(E.checkOne(W, { last: T, seen: [] }, { ...c(D), news: null }));
        const snap = { stocks: rows.map(r => ({ ...r, name: '股' + r.code, market: 'TWSE', date: D })) };
        out.run = await E.run({ date: D, members: [{ ref: 'r', items: [W], codes: ['1', '2'], state: { w: { last: T, seen: [newsId(old)] } } }] }, { snapshot: snap, bars: async () => [], news: [later, other, way, old] });""".replace("ROOT", ROOT.as_uri()))
        self.assertEqual([(h["code"], h["d"], h["t"]) for h in out["next"]["hits"]], [("1", "2026-12-24", "新的")])      # 新加進自選的 2，以前的公告不算
        self.assertEqual((out["again"][0], out["none"]), ([], [[], {"last": "2026-12-24", "seen": []}]))                  # 讀不到公告就下次再看
        [a] = out["run"][0]["alerts"]
        self.assertEqual((a["text"], a["rows"][0]["t"], a["label"]), ("自選清單有新的公告", "新的", ""))

    def test_us(self):
        out = self.js(self.PRE + """
        const us = { days: ['2026-12-22', '2026-12-23'], stocks: [{ code: 'NVDA', name: 'NVIDIA', bars: [[1, 105, 95, 100, 1], [1, 112, 99, 101, 1]] }] };
        const U = { ...P, id: 'u', code: 'NVDA' }, snap = { stocks: rows.map(r => ({ ...r, name: 'x', market: 'TWSE', date: T })) };
        const go = (state, doc) => E.run({ date: T, members: [{ ref: 'r', items: [U, { ...U, id: 'z', code: 'ZZZ' }], codes: null, state }] }, { snapshot: snap, bars: async () => [], us: doc });
        [out.first] = await go({}, us); [out.again] = await go(out.first.state, us); [out.none] = await go({ u: { last: Y } }, null);""")
        [a] = out["first"]["alerts"]
        self.assertEqual((a["text"], a["rows"], a["label"]), ("美股 NVDA NVIDIA 股價漲到 110 美元", [{"code": "NVDA", "name": "NVIDIA", "d": "2026-12-23", "v": None}], ""))   # 不寫 IEX 的價格
        self.assertEqual(a["credit"][2], "https://www.iex.io/legal/hist-data-terms")
        self.assertEqual((out["first"]["state"], out["again"]["alerts"]), ({"u": {"last": "2026-12-23", "fired": "2026-12-23"}}, []))
        self.assertEqual((out["none"]["alerts"], out["none"]["state"]), ([], {"u": {"last": "2026-12-23"}}))
        m = send.digest_mail("x@example.com", "tok", "2026-12-24", out["first"]["alerts"], ("牛牛", "r@example.com"))
        for part in ("plain", "html"):
            self.assertIn("https://www.iex.io/legal/hist-data-terms", m.get_body((part,)).get_content())

    def test_strategies(self):
        out = self.js(self.PRE + """
        const G = { id: 'g', kind: 'strategy', scope: 'watchlist', strategy: 'old-id', name: '我的', on: true, hits: [], last: Y, seen: ['1'] }, H = { ...G, id: 'h', name: '指標', signal: true, scope: 'all' };
        const snap = { stocks: rows.map(r => ({ ...r, name: '股' + r.code, market: 'TWSE', date: T })) }, seen = [];
        const m = state => ({ ref: 'r', items: [G, H, { ...G, id: 'x', name: '刪掉了' }], codes: ['1', '3'], state, strategies: [{ id: 'new', name: '我的', source: 'S', settings: { positions: 5 } }, { id: 'n2', name: '指標', source: 'I', settings: {} }] });
        const go = (state, answer) => E.run({ date: T, until: 5, members: [m(state)] }, { snapshot: snap, bars: async () => [], scan: async (jobs, x) => { seen.push([jobs.map(j => [j.id, j.source, j.scope, j.codes]), x.until, [...x.known.keys()]]); return jobs.map(j => answer[j.id] ?? null); } });
        [out.one] = await go({}, { g: ['1', '3'] }); [out.two] = await go(out.one.state, { h: ['2'] }); out.seen = seen;""")
        self.assertEqual([(a["text"], [r["code"] for r in a["rows"]]) for a in out["one"]["alerts"]], [("策略「我的」在自選清單出現新的買進訊號", ["3"])])
        self.assertEqual(out["one"]["state"], {"g": {"last": "2026-12-24", "seen": ["1", "3"]}})                    # 沒跑完的不記進度，下次再查
        self.assertEqual([(a["text"], len(a["rows"])) for a in out["two"]["alerts"]], [("指標「指標」在全部股票出現新的提醒訊號", 1)])
        self.assertEqual(out["seen"][0], [[["g", "S", "watchlist", ["1", "3"]], ["h", "I", "all", ["1", "3"]]], 5, ["1", "2", "3"]])
        self.assertEqual([j[0] for j in out["seen"][1][0]], ["h"])                                                  # 今天查過的不再跑

    def test_command_line_uses_real_data(self):
        day = json.loads((ROOT / "site/data/meta.json").read_text())["latest_trading_date"]
        item = {"id": "a", "kind": "price", "code": "2330", "op": ">=", "value": 1, "on": True, "hits": [], "last": "2026-01-01"}
        r = send.evaluate(day, [{"ref": "r", "items": [item], "codes": None, "state": {}}])["r"]
        self.assertEqual((r["alerts"][0]["text"], len(r["alerts"][0]["rows"])), ("2330 台積電 股價漲到 1", 1))


class SendTest(unittest.TestCase):
    def test_every_update_has_a_where(self):
        """Supabase 的 API 連線會載入 safeupdate：函式裡 update / delete 沒有 where 會被擋 (21000)。本機 Postgres 不會。"""
        for f in sorted((ROOT / "supabase").rglob("*.sql")):
            sql = re.sub(r"--[^\n]*", "", f.read_text(encoding="utf-8"))
            for body in re.findall(r"\$\$(.*?)\$\$", sql, re.S):
                for stmt in body.split(";"):
                    if re.search(r"\b(update\s+[\w.]+(\s+\w+)?\s+set|delete\s+from)\b", stmt, re.I):
                        self.assertRegex(stmt, r"(?i)\bwhere\b", f.name)

    def test_database_error_prints_code_only(self):
        err = urllib.error.HTTPError("u", 400, "x", {}, io.BytesIO(b'{"code": "21000", "message": "member@example.com"}'))
        with mock.patch("urllib.request.urlopen", side_effect=err), self.assertRaises(send.Stop) as c:
            send.Supabase("k").rpc("mail_due")
        self.assertIn("21000", str(c.exception))
        self.assertNotIn("@", str(c.exception))

    def test_letters_escape_and_stay_neutral(self):
        a = [{"text": "選股條件「<b>x</b>」出現新的股票", "more": 7, "label": "", "rows": [{"code": "1", "name": "A&B", "d": "2026-12-23", "v": 1.5}]}]
        m = send.digest_mail("x@example.com", "tok", "2026-12-24", a, ("牛牛", "r@example.com"))
        page, text = m.get_body(("html",)).get_content(), m.get_body(("plain",)).get_content()
        self.assertIn("&lt;b&gt;x", page)
        self.assertNotIn("<b>x", page)
        self.assertIn("1 A&B　1.5（12/23）", text)
        self.assertIn("還有 7 檔", text)
        self.assertEqual(m["Subject"], "牛牛：12/24 有 1 個警示符合")
        c = send.confirm_mail("x@example.com", "tok", ("牛牛", "r@example.com"))
        self.assertIn("你在 牛牛 打開了", c.get_body(("plain",)).get_content())
        for word in ("建議買", "該買", "進場", "目標價"):
            self.assertNotIn(word, text)

    def test_date_guard(self):
        t = date(2026, 12, 28)
        self.assertEqual([send.is_fresh(d, t) for d in ("2026-12-28", "2026-12-27", "2026-12-24")], [True, True, False])

    def main(self, env, argv=(), **patches):
        out = io.StringIO()
        with mock.patch.dict("os.environ", env, clear=True), contextlib.redirect_stdout(out), contextlib.redirect_stderr(out), \
                (mock.patch.multiple(send, **patches) if patches else contextlib.nullcontext()):
            code = send.main(list(argv))
        return code, out.getvalue()

    def test_logs_never_show_private_things(self):
        env = {"SMTP_USER": "secret-sender@example.com", "SMTP_PASSWORD": "abcd efgh", "MAIL_DB_KEY": "mail_key123"}
        code, out = self.main({})
        self.assertEqual(code, 0)
        self.assertIn("略過", out)
        self.assertEqual(self.main({}, ["--check"])[0], 1)

        def boom(*a, **k):
            raise ValueError("member@example.com 2330")
        for patch, want in (({"run": boom}, 1), ({"run": lambda *a, **k: {"sent": 1, "confirm": 0, "capped": 0, "refused": 1, "unknown": 0}}, 0),
                            ({"run": mock.Mock(side_effect=send.Stop("寄信帳號或應用程式密碼不對"))}, 1)):
            code, out = self.main(env, is_fresh=lambda *a: True, **patch)
            self.assertEqual(code, want)
            for s in ("@", "2330", "abcd", "mail_key"):
                self.assertNotIn(s, out)
        self.assertEqual(self.main(env, is_fresh=lambda *a: False, run=boom)[0], 0)

    def test_confirm_mail_reads_like_a_notice(self):
        token = "00000000-0000-4000-8000-000000000001"
        msg = send.confirm_mail("m@example.com", token, ("尋牛 <b>", "s@example.com"))
        text, page = (msg.get_body((k,)).get_content() for k in ("plain", "html"))
        for body in (text, page):
            self.assertIn("不用理會", body)
            self.assertNotIn("有人用這個信箱", body)
        self.assertEqual(page.count(f"#/mail-on?t={token}"), 2)      # 連到哪裡就顯示哪裡
        self.assertNotIn("<b>", page)
        self.assertNotIn("Message-ID", msg)
        self.assertIn("Message-ID", send.digest_mail("m@example.com", token, "2026-12-24", [], ("a", "s@example.com")))

    def test_check_reports_both_sides(self):
        env = {"SMTP_USER": "a@example.com", "SMTP_PASSWORD": "x", "MAIL_DB_KEY": "k"}
        db = mock.Mock()
        db.return_value.rpc.side_effect = send.Stop("資料庫壞了")
        code, out = self.main(env, ["--check"], Supabase=db, connect=mock.Mock())
        self.assertEqual(code, 1)
        self.assertIn("資料庫：不行。資料庫壞了", out)
        self.assertIn("寄信帳號：可以用", out)
        self.assertEqual(self.main(env, ["--check"], Supabase=mock.Mock(), connect=mock.Mock())[0], 0)

    def test_bad_password_stops_before_any_claim(self):
        db = mock.Mock()
        with self.assertRaises(send.Stop):
            send.run(db, mock.Mock(side_effect=send.Stop("x")), ("a", "b@example.com"), DAY)
        db.rpc.assert_not_called()

    def test_workflow_is_careful(self):
        y = (ROOT / ".github/workflows/alert-mail.yml").read_text()
        self.assertIn("contents: read", y)
        self.assertIn("event == 'schedule'", y)
        self.assertNotIn("pull_request", y)
        self.assertNotIn("${{", y.split("run: |")[1])
        self.assertLess(y.index("docker pull"), y.index("secrets."))                     # 下載容器時還沒有密碼


if __name__ == "__main__":
    unittest.main()
