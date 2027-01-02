"""每晚自選日報：誰收得到、跟警示信合成一封、名額和每天的上限、信的內容。寄到測試自己開的假 SMTP 伺服器，不會寄出真的信。"""

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path
from unittest import mock

from mailer import daily, send
from tests import test_alert_mail as A

ROOT = Path(__file__).resolve().parent.parent
SQL = ROOT / "supabase/migrations/012_daily_mail.sql"
DAY, NEXT = A.DAY, A.NEXT
TOKEN = "00000000-0000-4000-8000-00000000000"
REPORT = {"n": 3, "up": 2, "down": 1, "flat": 0, "quiet": 0, "market": {"up": 800, "down": 700}, "us": 1, "top": {"code": "2330", "name": "台積電", "chg": 3.2}, "bottom": {"code": "1101", "name": "台<b>泥", "chg": -1.5},
          "rows": [{"code": "2330", "name": "台積電", "close": 2130.0, "chg": 3.2, "stale": None, "tags": ["60 日新高"]}, {"code": "1101", "name": "台<b>泥", "close": 30.55, "chg": -1.5, "stale": None, "tags": []},
                   {"code": "9999", "name": "", "close": None, "chg": None, "stale": "2026-12-20", "tags": []}],
          "more": 4, "news": [{"code": "2330", "name": "台積電", "d": "2026-12-24", "t": "公告<script>"}], "moreNews": 2, "dates": [{"code": "1101", "name": "台<b>泥", "d": "2026-12-28", "t": "除息，每股 1 元"}], "moreDates": 0, "state": {"news": "x"}}


class DailyDbTest(A.MailStrategiesDbTest):
    """跑過 012 之後，警示寄信的每一項都還要一樣，再加上日報"""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for _ in range(2):                                                                # 要能重複執行
            cls.sql_file(SQL)

    def setUp(self):
        super().setUp()
        self.admin_sql("update mailer.daily_config set seats = 150")

    def daily(self, uid, codes="{2330}", confirm=True):
        self.ok(uid, "select public.mail_daily_set(true)")
        self.ok(uid, f"update public.watchlists set codes = '{codes}'")
        if confirm:
            self.admin_sql(f"insert into mailer.members (user_id, confirmed_email) select id, email from auth.users where id = '{uid}' on conflict (user_id) do update set confirmed_email = excluded.confirmed_email")

    def night(self, day=DAY, alerts=None, compute=None):
        """alerts 預設沒有人的警示符合"""
        self.asked = []

        def made(_, members):
            self.asked += members
            return {m["ref"]: {**REPORT, "state": {"news": day}} for m in members if m["codes"]}
        return self.go(day, alerts=alerts or {}, compute=compute or made)

    def status(self, uid):
        return json.loads(self.ok(uid, "select public.mail_daily_status()"))

    def subjects(self):
        return sorted((str(m["To"])[0], str(m["Subject"]).split("：", 1)[1]) for m in self.smtp.box)

    # ------------------------------------------------------------ 誰看得到、誰收得到

    def test_daily_needs_key_and_is_off_for_everyone(self):
        self.join(self.a)
        self.assertEqual(self.rpc("mail_daily_due", p_date=DAY), [])                       # 打開警示信不等於要收日報
        self.night()
        self.assertEqual(self.smtp.box, [])
        for role, uid in (("anon", None), ("authenticated", self.a)):
            for t in ("daily", "daily_config"):
                self.assertIn("permission denied", self.fails(uid, f"select * from mailer.{t}", role))
        for bad in ("null", "'mail_x'"):
            self.assertIn("金鑰", self.fails(None, f"select public.mail_daily_due({bad}, '{DAY}')", "anon"))
            self.assertIn("金鑰", self.fails(None, f"select public.mail_daily_claim({bad}, '{self.a}', '{DAY}', 'alone')", "anon"))
            self.assertIn("金鑰", self.fails(None, f"select public.mail_daily_release({bad}, '{self.a}')", "anon"))
        self.assertIn("permission denied", self.fails(self.a, f"select public.mail_daily_due('{self.key}', '{DAY}')"))
        self.assertIn("permission denied", self.fails(None, "select public.mail_daily_set(true)", "anon"))
        self.assertEqual(json.loads(self.ok(None, "select public.mail_daily_status()", "anon")), {"available": True})
        self.assertEqual(self.status(self.a)["on"], False)

    def test_daily_due_returns_only_the_watchlist(self):
        self.daily(self.a), self.daily(self.b, confirm=False)
        self.ok(self.a, "insert into public.user_docs (kind, key, data) values ('holdings', 'main', '{\"rows\": [[\"2026-01-01\", \"2317\"]]}')")
        due = {m["email"][0]: m for m in self.rpc("mail_daily_due", p_date=DAY)}
        self.assertEqual(sorted(due["a"]), ["codes", "email", "kind", "ref", "state", "token"])
        self.assertEqual((due["a"]["kind"], due["a"]["codes"]), ("daily", ["2330"]))
        self.assertEqual((due["b"]["kind"], due["b"]["codes"]), ("confirm", None))         # 沒確認信箱前，自選也不拿出來
        self.admin_sql(f"update public.profiles set disabled = true where id = '{self.a}'; update mailer.config set open = false")
        self.assertEqual(self.rpc("mail_daily_due", p_date=DAY), [])

    def test_daily_confirm_once_then_every_night_then_off(self):
        self.daily(self.a, confirm=False)
        self.assertEqual((self.night()["confirm"], self.asked), (1, []))
        self.assertTrue(self.status(self.a)["confirm_sent"])
        text = self.smtp.box[0].get_body(("plain",)).get_content()
        token = text.split("#/daily-on?t=")[1].split()[0]
        self.assertEqual(self.night()["confirm"], 0)
        self.assertEqual(self.ok(None, f"select public.mail_daily_confirm('{token}')", "anon"), "t")
        self.assertEqual(self.ok(None, f"select public.mail_daily_confirm('{token}')", "anon"), "f")
        self.assertFalse(json.loads(self.ok(self.a, "select public.mail_status()"))["on"])  # 確認日報不會順便打開警示信
        self.assertTrue(json.loads(self.ok(self.a, "select public.mail_status()"))["confirmed"])
        self.assertEqual((self.night()["sent"], self.night()["sent"]), (1, 0))               # 同一天重跑不寄第二封
        self.assertEqual(self.night(NEXT)["sent"], 1)
        self.assertEqual(self.asked[0]["state"], {"news": DAY})                              # 記得上次寄到哪一則公告
        letter = self.smtp.box[-1]
        off = letter.get_body(("plain",)).get_content().split("#/daily-off?t=")[1].split()[0]
        self.assertIn(off, str(letter["List-Unsubscribe"]).replace("\r\n ", ""))
        self.assertEqual(self.ok(None, f"select public.mail_daily_off('{off}')", "anon"), "t")
        self.assertEqual(self.rpc("mail_daily_due", p_date="2026-01-01"), [])
        self.assertFalse(self.status(self.a)["on"])

    def test_one_confirmation_covers_both_mails(self):
        self.join(self.a, confirm=False), self.daily(self.a, confirm=False)
        self.assertEqual(self.night()["confirm"], 1)
        self.assertIn("#/mail-on?t=", self.smtp.box[0].get_body(("plain",)).get_content())
        self.admin_sql("update mailer.members set enabled = false")                          # 警示關掉了：日報自己寄一封確認信
        self.assertEqual(self.night()["confirm"], 1)
        self.assertIn("#/daily-on?t=", self.smtp.box[1].get_body(("plain",)).get_content())

    # ------------------------------------------------------------ 一晚一封

    def test_one_mail_when_alerts_match_too(self):
        for u in (self.a, self.b):
            self.join(u), self.daily(u)
        hit = [{"text": "2330 台積電 股價漲到 2000", "more": 0, "label": "", "rows": []}]
        n = self.night(alerts={"a@example.com": hit})
        self.assertEqual((n["sent"], n["quiet"]), (2, 1))
        both, alone = self.subjects()
        self.assertIn("有 1 個警示符合，附自選日報", both[1])
        self.assertIn("自選日報，2 漲 1 跌", alone[1])
        letter = next(m for m in self.smtp.box if "警示" in str(m["Subject"]))
        text = letter.get_body(("plain",)).get_content()
        self.assertLess(text.index("股價漲到 2000"), text.index("自選日報"))                    # 警示在前
        head = re.sub(r"\s", "", str(letter["List-Unsubscribe"]))
        self.assertRegex(head, r"#/mail-off\?t=[0-9a-f-]{36}&d=[0-9a-f-]{36}>")                 # 信箱的「取消訂閱」兩種都停
        self.assertEqual(self.admin_sql("select sent from mailer.days"), "2")                # 合在一起只算一封
        self.assertEqual(self.night(alerts={"a@example.com": hit})["sent"], 0)

    def test_refused_goes_back_to_both(self):
        self.join(self.a), self.daily(self.a), self.daily(self.b)
        hit = {"a@example.com": [{"text": "x", "more": 0, "label": "", "rows": []}]}
        self.smtp.reject |= {"a@example.com", "b@example.com"}
        self.assertEqual(self.night(alerts=hit)["refused"], 3)                               # a 的警示信退回後，日報單獨再試一次
        self.assertEqual(self.admin_sql("select sent from mailer.days"), "0")
        self.smtp.reject.clear()
        self.assertEqual(self.night(alerts=hit)["sent"], 2)
        self.assertIn("附自選日報", self.subjects()[0][1])
        self.smtp.drop = True
        self.assertEqual(self.night(NEXT, alerts=hit)["unknown"], 2)
        self.smtp.drop = False
        self.assertEqual(self.night(NEXT, alerts=hit)["sent"], 0)                            # 不知道有沒有寄出去的不重寄

    def test_empty_watchlist_gets_nothing(self):
        self.daily(self.a, codes="{}")
        self.assertEqual((self.night()["sent"], self.smtp.box), (0, []))
        self.ok(self.a, "update public.watchlists set codes = '{2330}'")
        self.assertEqual(self.night()["sent"], 1)                                            # 當晚補跑就有

    def test_broken_report_never_blocks_alerts(self):
        self.join(self.a), self.daily(self.a), self.daily(self.b)

        def broken(*_):
            raise RuntimeError("a@example.com 2330")
        with self.assertRaises(send.Stop) as c:
            self.night(alerts={"a@example.com": [{"text": "x", "more": 0, "label": "", "rows": []}]}, compute=broken)
        self.assertEqual(str(c.exception), "計算自選日報時出錯")
        self.assertEqual(self.to(), ["a@example.com"])
        self.assertEqual(self.night()["sent"], 2)                                            # 修好後日報補寄

    # ------------------------------------------------------------ 太多人的時候

    def test_alerts_come_first_and_keep_a_third_of_the_day(self):
        people = [self.a, self.b, *(self.new_user(f"{c}@example.com") for c in "cdef")]
        for u in people[:4]:
            self.daily(u)
        self.join(people[4]), self.join(people[5])
        self.admin_sql("update mailer.config set daily_cap = 6")
        hit = [{"text": "x", "more": 0, "label": "", "rows": []}]
        n = self.night(alerts={"e@example.com": hit})
        self.assertEqual((n["capped"], n["sent"], n["quiet"]), (1, 4, 1))                    # 1 封警示、3 封日報，剩 2 封留給警示
        first = [t for t in self.to() if t != "e@example.com"]
        self.assertIn("e@example.com", self.to())
        self.assertEqual(self.go(NEXT, alerts={"f@example.com": hit, "e@example.com": hit}, compute=lambda *_: {})["sent"], 2)     # 警示還寄得出去
        self.smtp.box.clear(), self.admin_sql("delete from mailer.days")
        self.night(NEXT)
        self.assertNotIn(str(self.smtp.box[0]["To"]), first)                                 # 上次沒輪到的先寄

    def test_seats(self):
        self.admin_sql("update mailer.daily_config set seats = 1")
        self.daily(self.a)
        self.assertEqual((self.status(self.a)["full"], self.status(self.b)["full"]), (False, True))
        self.assertIn("名額滿了", self.fails(self.b, "select public.mail_daily_set(true)"))
        self.ok(self.a, "select public.mail_daily_set(true)")                                # 已經有名額的再按一次沒事
        self.ok(self.a, "select public.mail_daily_set(false)")
        self.daily(self.b, confirm=False)
        self.assertTrue(self.status(self.a)["full"])
        self.admin_sql("update mailer.daily set enabled_at = now() - interval '8 days'")     # 一直沒確認信箱的不佔名額
        self.assertFalse(self.status(self.a)["full"])
        self.admin_sql(f"update public.profiles set role = 'admin' where id = '{self.a}'")
        self.assertEqual(self.status(self.a)["admin"], {"taken": 0, "seats": 1})
        self.assertNotIn("admin", self.status(self.b))

    def test_rerun_and_delete(self):
        self.daily(self.a)
        self.admin_sql("update mailer.daily_config set seats = 7")
        self.sql_file(SQL)
        self.assertEqual(self.admin_sql("select seats from mailer.daily_config"), "7")
        self.assertEqual(len(self.rpc("mail_daily_due", p_date=DAY)), 1)
        self.admin_sql("delete from auth.users")
        self.assertEqual(self.admin_sql("select count(*) from mailer.daily"), "0")


@unittest.skipUnless(shutil.which("node"), "node not installed")
class ReportTest(unittest.TestCase):
    """信的數字從哪裡來"""
    PRE = """
        const T = '2026-12-28', s = (code, chg_pct, more = {}) => ({ code, name: '股' + code, market: 'TWSE', date: T, close: 50, chg_pct, ...more });
        const stocks = [s('1101', 3), s('1102', -2), s('1103', 0), s('1104', 9, { date: '2026-12-24' }), s('1105', 10, { new_high60: true, close: 110 }), s('9901', 1)];
        const events = { exdiv: [{ code: '1101', date: '2027-01-05', type: '息', cash: 2.5 }, { code: '1102', date: '2027-02-05', type: '息', cash: 1 }, { code: '9901', date: '2026-12-29', type: '息', cash: 1 }], agm: [{ code: '1103', date: '2027-01-04', type: '股東臨時會' }], disposal: [{ code: '1102', from: '2026-12-20', to: '2026-12-30' }] };
        const N = (code, date, time, title = 't') => ({ code, name: '', date, time, title });
        const news = [N('1101', T, '21:00', '  新  的\\n'), N('1101', '2026-12-26', '10:00', '週末的'), N('1101', '2026-12-25', '18:00', '寄過的'), N('1101', '2026-12-10', '18:00', '很舊'), N('9901', T, '20:00', '不在自選')];
        const go = (codes, state = {}) => E.run({ date: T, members: [{ ref: 'r', codes, state }] }, { snapshot: { date: T, stocks }, events, news })[0].report;
    """

    def js(self, body):
        js = f"const E = await import('{(ROOT / 'mailer/daily.mjs').as_uri()}'); const out = {{}};\n{self.PRE}{body}\nconsole.log(JSON.stringify(out));"
        res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        return json.loads(res.stdout)

    def test_report_matches_the_site(self):
        out = self.js("""
        out.r = go(['1101', '1102', '1103', '1104', '1105', '8888', 'NVDA']);
        const { build } = await import('""" + (ROOT / "site/js/today.js").as_uri() + """');
        const m = build({ snapshot: { date: T, stocks }, byCode: new Map(stocks.map(x => [x.code, x])), watch: ['1101', '1102', '1103', '1104', '1105', '8888'], ev: events, news });
        out.site = [m.up, m.down, m.flat, m.quiet, m.market.up, m.market.down];""")
        r = out["r"]
        self.assertEqual([r["up"], r["down"], r["flat"], r["quiet"], r["market"]["up"], r["market"]["down"]], out["site"])
        self.assertEqual((r["n"], r["us"], r["top"]["code"], r["bottom"]["code"]), (6, 1, "1105", "1102"))
        self.assertEqual([(x["code"], x["chg"], x["stale"], x["tags"]) for x in r["rows"]], [
            ("1101", 3, None, []), ("1102", -2, None, ["處置到 12/30"]), ("1103", 0, None, []), ("1104", None, "2026-12-24", []),     # 當天沒成交：不把舊的漲跌當今天的
            ("1105", 10, None, ["漲停", "60 日新高"]), ("8888", None, None, [])])
        self.assertEqual([(d["d"], d["code"], d["t"]) for d in r["dates"]], [("2027-01-04", "1103", "股東臨時會"), ("2027-01-05", "1101", "除息，每股 2.5 元")])   # 只看兩週內、自己的
        self.assertNotIn("NVDA", json.dumps(r))

    def test_news_since_the_last_mail(self):
        out = self.js("""
        out.first = go(['1101']).news.map(n => n.t); const next = go(['1101'], { news: '2026-12-25 18:00' }); out.next = next.news.map(n => n.t); out.state = next.state;
        out.again = go(['1101'], next.state).news; out.late = go(['1101'], { news: '2026-12-01 00:00' }).news.map(n => n.t); out.ahead = go(['1101'], { news: '2026-12-31 00:00' }).state;""")
        self.assertEqual((out["first"], out["next"], out["again"]), (["新 的"], ["新 的", "週末的"], []))
        self.assertEqual(out["state"], {"news": "2026-12-28 21:00"})
        self.assertEqual((out["late"], out["ahead"]), (["新 的", "週末的", "寄過的"], {"news": "2026-12-31 00:00"}))

    def test_nothing_to_send(self):
        out = self.js("""
        out.none = [go([]), go(null), go(['NVDA'])]; out.down = go(['1102']).top; out.quiet = [go(['8888']).top, go(['8888']).bottom];
        const many = Array.from({ length: 60 }, (_, i) => String(2000 + i)); out.many = [go(many).rows.length, go(many).more];
        try { E.run({ date: '2026-12-27', members: [] }, { snapshot: { date: T, stocks }, events, news }); } catch { out.wrong = true; }""")
        self.assertEqual(out, {"none": [None] * 3, "down": None, "quiet": [None, None], "many": [50, 10], "wrong": True})

    def test_command_line_uses_real_data(self):
        day = json.loads((ROOT / "site/data/meta.json").read_text())["latest_trading_date"]
        got = daily.compute(day, [{"ref": "r", "codes": ["2330", "AAPL"], "state": {}}, {"ref": "e", "codes": [], "state": {}}])
        self.assertEqual((list(got), got["r"]["n"], got["r"]["rows"][0]["name"]), (["r"], 1, "台積電"))
        with self.assertRaises(RuntimeError) as c:
            daily.compute("2000-01-01", [{"ref": "r", "codes": ["2330"], "state": {}}])
        self.assertEqual(str(c.exception), "")


class LetterTest(unittest.TestCase):
    FROM = ("牛牛", "r@example.com")

    def parts(self, m):
        return [m.get_body((k,)).get_content() for k in ("plain", "html")]

    def test_letter(self):
        m = send.daily_mail("x@example.com", TOKEN + "1", "2026-12-24", REPORT, self.FROM)
        text, page = self.parts(m)
        self.assertEqual(m["Subject"], "牛牛：12/24 自選日報，2 漲 1 跌")
        for want in ("自選 3 檔，2 漲 1 跌", "2330 台積電　2,130　+3.20%　[60 日新高]", "1101 台<b>泥　30.55　−1.50%", "9999 沒有資料　—　12/20 的價格", "還有 4 檔", "1 檔美股，信裡不放美股的價格", "還有 2 則", "12/28 1101 台<b>泥　除息，每股 1 元"):
            self.assertIn(want, text)
        for bad in ("<script>", "台<b>泥"):
            self.assertNotIn(bad, page)
        self.assertIn("#/chart/2330", page)
        self.assertIn(send.SOURCE, page)
        for body in (text, page):
            self.assertIn("不是買賣建議", body)
            self.assertIn(f"#/daily-off?t={TOKEN}1", body)
            self.assertNotIn("FinMind", body)
            for word in ("建議買", "該買", "進場", "目標價", "優惠", "推薦"):
                self.assertNotIn(word, body)

    def test_together(self):
        alerts = [{"text": "警示甲", "more": 0, "label": "", "rows": []}]
        m = send.digest_mail("x@example.com", TOKEN + "1", "2026-12-24", alerts, self.FROM, (TOKEN + "2", REPORT))
        for body in self.parts(m):
            self.assertIn(f"#/daily-off?t={TOKEN}2", body)
            self.assertIn(f"#/mail-off?t={TOKEN}1", body)
            self.assertLess(body.index("警示甲"), body.index("自選日報：自選 3 檔"))
        self.assertEqual(str(send.digest_mail("x@example.com", TOKEN + "1", "2026-12-24", alerts, self.FROM)["Subject"]), "牛牛：12/24 有 1 個警示符合")

    def test_confirm_says_which_one(self):
        text, page = self.parts(send.confirm_mail("x@example.com", TOKEN + "1", self.FROM, True))
        self.assertIn("「每晚自選日報」", text)
        self.assertEqual(page.count(f"#/daily-on?t={TOKEN}1"), 2)
        self.assertIn("就不會寄日報給你", text)

    def test_long_watchlist_is_not_cut_by_gmail(self):
        """Gmail 超過 102 KB 的信會截斷，最下面的「停止日報」就看不到"""
        big = {**REPORT, "rows": [{**REPORT["rows"][0], "name": "名稱很長的一檔基金", "tags": ["漲停", "60 日新高", "處置到 12/30"]}] * 50, "news": [{**REPORT["news"][0], "t": "公" * 90}] * 10, "dates": REPORT["dates"] * 8}
        for m in (send.daily_mail("x@example.com", TOKEN + "1", "2026-12-24", big, self.FROM), ):
            self.assertLess(len(self.parts(m)[1].encode()), 60_000)

    def test_missing_sql_is_a_404(self):
        import io
        import urllib.error
        err = urllib.error.HTTPError("u", 404, "x", {}, io.BytesIO(b'{"code": "PGRST202"}'))
        with mock.patch("urllib.request.urlopen", side_effect=err), self.assertRaises(send.Missing):
            send.Supabase("k").rpc("mail_daily_due")

    def test_check_says_whether_the_sql_ran(self):
        env = {"SMTP_USER": "a@example.com", "SMTP_PASSWORD": "x", "MAIL_DB_KEY": "k"}
        db = mock.Mock()
        db.return_value.rpc.side_effect = lambda name, **_: (_ for _ in ()).throw(send.Missing("x")) if name == "mail_daily_due" else []
        code, out = A.SendTest.main(self, env, ["--check"], Supabase=db, connect=mock.Mock())
        self.assertEqual(code, 0)
        self.assertIn("還沒執行 012_daily_mail.sql", out)


if __name__ == "__main__":
    unittest.main()
