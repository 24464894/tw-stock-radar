"""supabase/migrations/011_community.sql：交流區的權限、上限、檢舉、封鎖和站長的管理。"""

import json
import re

from tests.test_supabase_schema import ROOT, SupabaseSchemaTest as Base

SQL = ROOT / "supabase/migrations/011_community.sql"
TABLES = ("community_posts", "community_comments", "community_reports", "community_blocks", "community_usage", "community_bans")
WRITES = ("select public.community_post('2330', 'manual', 'open', '2026-12-01', 3, 5)", "select public.community_comment('{p}', '嗨')", "select public.community_delete('post', '{p}')",
          "select public.community_report('post', '{p}', '廣告')", "select public.community_block('post', '{p}')", "select * from public.community_blocked()",
          "select public.community_unblock('{p}')", "select * from public.community_me()")
ADMIN = ("select * from public.admin_community()", "select public.admin_community_set('post', '{p}', true, '')", "select public.admin_community_ban('post', '{p}', '')",
         "select * from public.admin_community_banned()", "select public.admin_community_unban('{p}')")


class CommunitySqlTest(Base):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        # 正式的資料庫已經跑過這些，交流區要能接在後面
        for f in ("supabase/strategies.sql", "supabase/migrations/009_hide_members.sql", "supabase/migrations/010_shared_ranking.sql"):
            cls.sql_file(ROOT / f)
        cls.sql_file(SQL)
        cls.sql_file(SQL)  # 要能重複執行

    def setUp(self):
        super().setUp()
        self.boss, self.c, self.d = self.new_user("boss@example.com", "老闆"), self.new_user("c@example.com", "小華"), self.new_user("d@example.com", "阿德")
        self.admin_sql(f"update public.profiles set role = 'admin' where id = '{self.boss}'")
        self.admin_sql("update public.profiles set created_at = now() - interval '2 days'")

    def post(self, uid, code="2330", body="", ret=5, more="", day="2026-12-01"):
        return self.ok(uid, f"select public.community_post('{code}', 'manual', 'closed', '{day}', 3, {ret}{more}, p_body => '{body}')")

    def say(self, uid, pid, body="同意"):
        return self.ok(uid, f"select public.community_comment('{pid}', '{body}')")

    def feed(self, uid=None, args="", role=None):
        out = self.ok(uid, f"select coalesce(json_agg(t), '[]') from public.community_list({args}) t", role=role or ("authenticated" if uid else "anon"))
        return json.loads(out)

    def thread(self, uid, pid):
        return json.loads(self.ok(uid, f"select coalesce(json_agg(t), '[]') from public.community_thread('{pid}') t", role="authenticated" if uid else "anon"))

    # ------------------------------------------------------------ 誰能讀寫

    def test_signed_out_can_only_read(self):
        pid = self.post(self.a, body="看好")
        self.say(self.c, pid)
        rows = self.feed()
        self.assertEqual([(r["code"], r["author"], r["body"], r["comments"], r["mine"]) for r in rows], [("2330", "小明", "看好", 1, False)])
        self.assertEqual(len(self.thread(None, pid)), 1)
        text = json.dumps([rows, self.thread(None, pid)], ensure_ascii=False)
        for leak in ("example.com", self.a, self.c, "user_id"):
            self.assertNotIn(leak, text)
        for sql in WRITES + ADMIN:
            self.assertIn("permission denied", self.fails(None, sql.format(p=pid), role="anon"), sql)

    def test_tables_and_helpers_are_closed(self):
        self.post(self.a)
        for t in TABLES:
            for uid, role in ((None, "anon"), (self.a, "authenticated"), (self.boss, "authenticated")):
                for sql in (f"select * from public.{t}", f"delete from public.{t}", f"insert into public.{t} default values"):
                    self.assertIn("permission denied", self.fails(uid, sql, role=role))
        for sql in ("select public.community_use('post')", f"select public.community_owner('post', '{self.a}')", f"select public.community_tag('{self.a}')", f"select public.community_author_hidden('{self.a}')"):
            self.assertIn("permission denied", self.fails(self.a, sql))

    def test_only_own_content_can_be_deleted(self):
        pid = self.post(self.a)
        cid = self.say(self.c, pid)
        for uid in (self.d, self.boss):
            self.assertIn("找不到", self.fails(uid, f"select public.community_delete('post', '{pid}')"))
            self.assertIn("找不到", self.fails(uid, f"select public.community_delete('comment', '{cid}')"))
        self.ok(self.c, f"select public.community_delete('comment', '{cid}')")
        self.assertEqual(self.feed()[0]["comments"], 0)
        self.ok(self.a, f"select public.community_delete('post', '{pid}')")
        self.assertEqual(self.feed(), [])

    def test_hidden_member_disappears(self):
        """管理後台按「隱藏」：貼文、留言、留言數、檢舉都不算，取消隱藏就回來"""
        pid, other = self.post(self.a, body="我的單"), self.post(self.c, "2317")
        self.say(self.a, other, "同意你")
        self.ok(self.d, f"select public.community_report('post', '{pid}', '廣告')")
        self.assertEqual(self.ok(self.boss, "select count(*) from public.admin_community()"), "1")
        self.assertEqual(self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}']::uuid[], true)"), "1")
        for uid in (None, self.c, self.d, self.boss):
            self.assertEqual([(r["code"], r["comments"]) for r in self.feed(uid)], [("2317", 0)])
            self.assertEqual([r["body"] for r in self.thread(uid, other)], ["同意你"] if uid == self.boss else [])
        for uid in (None, self.c, self.a):
            self.assertEqual(self.feed(uid, f"p_id => '{pid}'"), [])
        self.assertEqual(self.feed(self.boss, f"p_id => '{pid}'")[0]["status"], "author")      # 站長打得開，會寫別人看不到
        self.assertEqual(self.thread(self.boss, other)[0]["status"], "author")
        self.assertEqual(self.ok(self.boss, "select count(*) from public.admin_community()"), "0")
        for sql in WRITES[:4]:
            self.assertIn("請先登入", self.fails(self.a, sql.format(p=other)))
        self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}']::uuid[], false)")
        self.assertEqual([(r["code"], r["comments"]) for r in self.feed()], [("2317", 1), ("2330", 0)])
        self.assertEqual(self.ok(self.boss, "select count(*) from public.admin_community()"), "1")

    def test_earlier_functions_still_work(self):
        """接在隱藏會員、排行後面跑，原本的函式和權限都沒有動到"""
        self.ok(None, "select * from public.list_shared_ranked()", role="anon")
        self.ok(self.boss, "select * from public.admin_list_users()")
        self.assertIn("需要管理員權限", self.fails(self.a, "select * from public.admin_list_users()"))

    def test_account_delete_takes_everything(self):
        pid = self.post(self.a)
        self.say(self.a, self.post(self.c, "2317"))
        self.ok(self.c, f"select public.community_report('post', '{pid}', '廣告')")
        self.ok(self.a, "select public.delete_my_account()")
        self.assertEqual(self.admin_sql("select count(*) from public.community_posts"), "1")
        for t in ("community_comments", "community_reports"):
            self.assertEqual(self.admin_sql(f"select count(*) from public.{t}"), "0")

    def test_page_calls_match_the_database(self):
        """網頁叫的函式和參數名稱要跟資料庫一樣，不然網頁會以為還沒開放"""
        js = (ROOT / "site/js/communityApi.js").read_text("utf-8")
        calls = re.findall(r"rpc\('(\w+)', \{([^}]*)\}", js)
        self.assertGreaterEqual(len({n for n, _ in calls}), 15)
        for name, body in calls:
            names = set(re.findall(r"(p_\w+):", body))
            got = self.admin_sql(f"select coalesce(array_to_string(proargnames[1:pronargs], ','), '') || '|' || pronargdefaults from pg_proc where proname = '{name}'")
            args, defaults = got.split("|")
            args = [a for a in args.split(",") if a]
            self.assertEqual(sorted(names - set(args)), [], name)
            self.assertEqual(sorted(set(args[:len(args) - int(defaults)]) - names), [], f"{name} 少送了必填的")
        sql = SQL.read_text("utf-8")
        for name in {n for n, _ in calls}:
            self.assertRegex(sql, rf"'public\.{name}\(", f"{name} 沒有開放給網頁呼叫")

    # ------------------------------------------------------------ 內容

    def test_optional_numbers(self):
        self.post(self.a, ret=9.6, more=", 100, 110, 2000")
        self.post(self.a, "2317", ret=9.6)
        by = {r["code"]: r for r in self.feed()}
        self.assertEqual((by["2330"]["cost"], by["2330"]["price"], by["2330"]["qty"]), (100, 110, 2000))
        self.assertEqual((by["2317"]["cost"], by["2317"]["price"], by["2317"]["qty"]), (None, None, None))
        # 價格和報酬率對不起來、數字亂填
        for ret, more in ((50, ", 100, 110"), (-10, ", 100, 110"), (5, ", 100"), (99999, ""), (-101, ""), ("'NaN'", ""), (5, ", null, null, -1")):
            self.assertIn("check", self.fails(self.c, f"select public.community_post('2330', 'manual', 'closed', '2026-12-01', 3, {ret}{more})"), (ret, more))
        for bad in ("'NVDA', 'manual', 'open', '2026-12-01'", "'2330', 'verified', 'open', '2026-12-01'", "'2330', 'manual', 'x', '2026-12-01'", "'<b>', 'manual', 'open', '2026-12-01'"):
            self.assertIn("check", self.fails(self.c, f"select public.community_post({bad}, 3, 5)"))
        self.assertIn("以後", self.fails(self.c, "select public.community_post('2330', 'manual', 'open', (now() + interval '3 days')::date, 3, 5)"))
        self.assertIn("500", self.fails(self.c, "select public.community_post('2330', 'manual', 'open', '2026-12-01', 3, 5, p_body => repeat('字', 501))"))

    def test_links_contacts_and_promises_are_refused(self):
        bad = {
            "不能放網址": ["看 https://a.b/c", "ＷＷＷ．abc．ｃｏｍ", "abc-stock.com.tw 有詳細", "line.me/ti/p/abc", "l i n . e e / abc", "到 good.vip加入", "寫信到 a@gmail.com"],
            "不能放聯絡方式或群組": ["加LINE abc123", "加 賴 聊", "＋賴", "L I N E ID：abc", "line@abc", "賴群", "a.b＠gmail", "搜 @stock88", "Telegram 找我", "加微信", "私訊我", "加入群組", "進群領飆股", "免費群",
                                  "0912-345-678", "電話 0912345678", "+886 912 345 678", "加\u200bL\u200bINE", "IG: abc"],
            "不能寫保證獲利": ["保證獲利", "穩賺不賠", "代操 三成", "跟我 帶單", "這是內線消息", "guaranteed profit"],
        }
        for why, texts in bad.items():
            for t in texts:
                self.assertIn(why, self.fails(self.a, f"select public.community_post('2330', 'manual', 'open', '2026-12-01', 3, 5, p_body => '{t}')"), t)
        pid = self.post(self.c)
        self.assertIn("不能放", self.fails(self.a, f"select public.community_comment('{pid}', '加LINE 老師帶你')"))
        fine = ["跌破均線就賣，trend line: 580", "站上 60MA，停損 5.5%，2026-12-01 買", "買進群創和群聯，投資群光也不錯", "baseline 不變，online 銷售成長", "信賴區間，沒有保證獲利，不保證賺", "bought @ 100, sold @110",
                "成交量 912345678 股", "EPS 1.2.再看", "AI 概念股，毛利率 53.1%。這不是建議", "依賴度高、無賴", "營收 (YoY) +12.5% / MoM -3%"]
        for t in fine:
            self.assertEqual(self.admin_sql(f"select public.community_problem('{t}') is null"), "t", t)

    def test_invisible_characters_are_removed(self):
        self.post(self.a, body="看\u202e好\u200b\n\n\n\n\n下一段 ")
        self.assertEqual(self.feed()[0]["body"], "看好\n\n下一段")

    def test_names_cannot_pretend(self):
        for name, shown in (("站長", "匿名會員"), ("尋 牛 客服", "匿名會員"), ("Trade Niu", "匿名會員"), ("x@y.com", "匿名會員"), ("加LINE abc", "匿名會員"), ("", "匿名會員"), ("  王 小\u202e明 ", "王 小明")):
            self.assertEqual(self.admin_sql(f"select public.community_name('{name}', false)"), shown, name)
        self.assertEqual(self.admin_sql("select public.community_name('尋牛站長', true)"), "尋牛站長")
        self.post(self.boss)
        self.post(self.b, "2317")
        rows = {r["code"]: r for r in self.feed()}
        self.assertTrue(rows["2330"]["staff"])
        self.assertEqual((rows["2317"]["staff"], rows["2317"]["author"]), (False, "匿名會員"))
        self.assertNotEqual(rows["2317"]["tag"], rows["2330"]["tag"])
        self.assertRegex(rows["2317"]["tag"], r"^[0-9A-F]{5}$")

    # ------------------------------------------------------------ 上限

    def test_new_accounts_wait_a_day(self):
        self.admin_sql(f"update public.profiles set created_at = now() where id in ('{self.a}', '{self.boss}')")
        self.assertIn("滿一天", self.fails(self.a, "select public.community_post('2330', 'manual', 'open', '2026-12-01', 3, 5)"))
        self.assertIn("滿一天", self.fails(self.a, f"select public.community_comment('{self.post(self.c)}', '嗨')"))
        self.assertEqual(self.ok(self.a, "select why from public.community_me()"), "new")
        self.post(self.boss)

    def test_daily_limits_survive_deleting(self):
        for i in range(5):
            pid = self.post(self.a, str(2301 + i))
            self.ok(self.a, f"select public.community_delete('post', '{pid}')")
        self.assertIn("5 篇", self.fails(self.a, "select public.community_post('2330', 'manual', 'open', '2026-12-01', 3, 5)"))
        self.assertEqual(self.ok(self.a, "select posts_left, comments_left, name from public.community_me()"), "0|30|小明")
        pid = self.post(self.c)
        self.admin_sql(f"update public.community_usage set comments = 30 where user_id = '{self.a}'")
        self.assertIn("30 則", self.fails(self.a, f"select public.community_comment('{pid}', '嗨')"))

    def test_no_repeats(self):
        pid = self.post(self.a, body="同一段話同一段話同一段話")
        self.assertIn("一樣", self.fails(self.a, "select public.community_post('2330', 'manual', 'closed', '2026-12-01', 3, 5)"))
        self.assertIn("一樣", self.fails(self.a, "select public.community_post('2317', 'manual', 'closed', '2026-12-01', 3, 5, p_body => '同一段話同一段話同一段話')"))
        self.assertEqual(self.ok(self.a, "select posts_left from public.community_me()"), "4")        # 沒貼成功的不算次數
        self.say(self.c, pid, "同一段話同一段話同一段話")
        self.assertIn("一樣", self.fails(self.c, f"select public.community_comment('{pid}', '同一段話同一段話同一段話')"))
        for text in ("", "   ", "字" * 301):
            self.assertIn("300", self.fails(self.c, f"select public.community_comment('{pid}', '{text}')"))

    def test_paging_and_filters(self):
        self.admin_sql(f"insert into public.community_posts (user_id, code, source, state, day, ret, created_at) select '{self.a}', case when i % 2 = 0 then '2330' else '2317' end, 'paper', 'open', '2026-12-01', i, now() - i * interval '1 minute' from generate_series(1, 25) i")
        self.assertEqual([r["ret"] for r in self.feed()], list(range(1, 21)))
        self.assertEqual([r["ret"] for r in self.feed(args="p_page => 1")], list(range(21, 26)))
        self.assertEqual({r["code"] for r in self.feed(args="p_code => '2317'")}, {"2317"})
        self.assertEqual(len(self.feed(self.a, "p_mine => true")), 20)
        self.assertEqual(self.feed(self.c, "p_mine => true"), [])
        self.assertEqual(self.feed(args="p_mine => true"), [])

    # ------------------------------------------------------------ 檢舉、封鎖

    def test_three_reports_hide_until_admin_decides(self):
        pid = self.post(self.a)
        self.assertIn("自己", self.fails(self.a, f"select public.community_report('post', '{pid}', '廣告')"))
        self.assertIn("原因", self.fails(self.c, f"select public.community_report('post', '{pid}', ' ')"))
        late = self.new_user("late@example.com")                                  # 剛註冊的檢舉有效，但不算進三個人
        for uid in (self.c, self.c, self.d, late):
            self.ok(uid, f"select public.community_report('post', '{pid}', '廣告')")
        self.assertEqual(len(self.feed()), 1)
        self.ok(self.b, f"select public.community_report('post', '{pid}', '詐騙')")
        self.assertEqual(self.feed(), [])
        self.assertEqual(self.feed(self.c, f"p_id => '{pid}'"), [])
        self.assertIn("不能留言", self.fails(self.c, f"select public.community_comment('{pid}', '嗨')"))
        self.assertEqual(self.feed(self.a, "p_mine => true")[0]["status"], "hidden")
        row = json.loads(self.ok(self.boss, "select json_agg(t) from public.admin_community() t"))[0]
        self.assertEqual((row["kind"], row["status"], row["report_count"], row["author_email"]), ("post", "hidden", 4, "a@example.com"))
        self.assertNotIn("c@example.com", json.dumps(row))
        self.ok(self.boss, f"select public.admin_community_set('post', '{pid}', false)")          # 看過沒問題
        self.assertEqual(len(self.feed()), 1)
        for uid in (self.b, self.c, self.d):
            self.ok(uid, f"select public.community_report('post', '{pid}', '廣告')")
        self.assertEqual(len(self.feed()), 1)                                    # 不會再自動隱藏，但站長看得到新的檢舉
        self.ok(self.boss, f"select public.admin_community_set('post', '{pid}', true, '廣告')")
        self.assertEqual(self.feed(), [])
        mine = self.feed(self.a, "p_mine => true")[0]
        self.assertEqual((mine["status"], mine["removed_reason"]), ("removed", "廣告"))

    def test_comment_reports(self):
        pid = self.post(self.a)
        cid = self.say(self.c, pid, "亂講話")
        for uid in (self.a, self.b, self.d):
            self.ok(uid, f"select public.community_report('comment', '{cid}', '亂罵人')")
        self.assertEqual(self.thread(None, pid), [])
        self.assertEqual([x["status"] for x in self.thread(self.c, pid)], ["hidden"])             # 自己看得到，知道被隱藏了
        self.assertEqual([x["status"] for x in self.thread(self.boss, pid)], ["hidden"])
        self.assertEqual(self.feed()[0]["comments"], 0)

    def test_block(self):
        pid = self.post(self.a)
        mine = self.post(self.c, "2317")
        self.say(self.a, mine)
        self.ok(self.c, f"select public.community_block('post', '{pid}')")
        self.assertEqual([r["code"] for r in self.feed(self.c)], ["2317"])
        self.assertEqual(self.thread(self.c, mine), [])
        self.assertEqual(self.feed(self.c, f"p_id => '{pid}'"), [])
        self.assertEqual(len(self.feed(self.d)), 2)                               # 別人不受影響
        self.assertIn("不能留言", self.fails(self.a, f"select public.community_comment('{mine}', '再來')"))
        self.assertIn("自己", self.fails(self.c, f"select public.community_block('post', '{mine}')"))
        bid, name = self.ok(self.c, "select id, name from public.community_blocked()").split("|")
        self.assertEqual(name, "小明")
        self.ok(self.d, f"select public.community_unblock('{bid}')")               # 別人解不掉
        self.assertEqual(len(self.feed(self.c)), 1)
        self.ok(self.c, f"select public.community_unblock('{bid}')")
        self.assertEqual(len(self.feed(self.c)), 2)

    # ------------------------------------------------------------ 站長

    def test_members_cannot_use_admin_functions(self):
        pid = self.post(self.a)
        for sql in ADMIN:
            self.assertIn("管理員", self.fails(self.c, sql.format(p=pid)), sql)
        self.assertEqual(len(self.feed()), 1)

    def test_ban_hides_everything_and_can_be_undone(self):
        pid = self.post(self.a)
        other = self.post(self.c, "2317")
        self.say(self.a, other)
        self.assertIn("管理員", self.fails(self.boss, f"select public.admin_community_ban('post', '{self.post(self.boss, '2454')}', '')"))
        self.ok(self.boss, f"select public.admin_community_ban('post', '{pid}', '拉群組')")
        self.assertEqual({r["code"]: r["comments"] for r in self.feed()}, {"2317": 0, "2454": 0})
        self.assertIn("不能在交流區發言", self.fails(self.a, f"select public.community_comment('{other}', '嗨')"))
        self.assertEqual(self.ok(self.a, "select why, reason from public.community_me()"), "banned|拉群組")
        self.assertEqual(self.ok(self.a, "select count(*) from public.watchlists"), "1")            # 其他功能照常
        self.assertEqual(self.ok(self.boss, "select name, email, reason from public.admin_community_banned()"), "小明|a@example.com|拉群組")
        self.ok(self.boss, f"select public.admin_community_unban('{self.a}')")
        self.assertEqual(len(self.feed()), 3)

    def test_disabled_account(self):
        pid = self.post(self.a)
        self.ok(self.boss, f"select public.admin_set_disabled('{self.a}', true)")
        self.assertEqual(self.feed(), [])
        self.assertIn("請先登入", self.fails(self.a, f"select public.community_comment('{pid}', '嗨')"))
        self.assertIn("請先登入", self.fails(self.a, f"select public.community_delete('post', '{pid}')"))
        self.assertEqual(self.feed(self.a, "p_mine => true"), [])


for _name in [n for n in dir(Base) if n.startswith("test_") and n not in vars(CommunitySqlTest)]:
    setattr(CommunitySqlTest, _name, None)      # 會員資料庫自己的測試在 test_supabase_schema.py 跑過了，這裡不用再跑
del Base
