"""supabase/strategies.sql 的權限規則：私人策略只有本人讀得到，公開區只露出該露出的東西。"""

import unittest

from tests.test_supabase_schema import ROOT, SupabaseSchemaTest as Base


class StrategiesSqlTest(Base):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.sql_file(ROOT / "supabase/strategies.sql")
        cls.sql_file(ROOT / "supabase/strategies.sql")  # 要能重複執行

    def setUp(self):
        super().setUp()
        self.boss = self.new_user("boss@example.com", "站長")
        self.admin_sql(f"update public.profiles set role = 'admin' where id = '{self.boss}'")

    def add(self, uid, name="我的策略", source="買進: 收盤 > 均線(20)"):
        return self.ok(uid, f"""insert into public.strategies (name, source, settings)
            values ('{name}', '{source}', '{{"universe": "all", "capital": 7654321}}') returning id""")

    def share(self, uid, sid, text="說明"):
        return self.ok(uid, f"select public.publish_strategy('{sid}', '{text}')")

    # ------------------------------------------------------------ 私人策略

    def test_private_to_author(self):
        sid = self.add(self.a, source="買進: 收盤 > 12345")
        self.assertEqual(self.ok(self.a, "select count(*) from public.strategies"), "1")
        for other in (self.b, self.boss):   # 別的會員和管理員都一樣
            self.assertEqual(self.ok(other, "select count(*) from public.strategies"), "0")
            self.assertEqual(self.ok(other, "select count(*) from public.strategy_versions"), "0")
            self.ok(other, f"update public.strategies set source = 'x' where id = '{sid}'")
            self.ok(other, f"delete from public.strategies where id = '{sid}'")
            self.assertIn("找不到", self.fails(other, f"select public.publish_strategy('{sid}', '')"))
            self.ok(other, f"select public.unpublish_strategy('{sid}')")
            self.assertEqual(self.ok(other, f"select count(*) from public.get_shared_strategy('{sid}')"), "0")
        self.assertEqual(self.admin_sql(f"select source from public.strategies where id = '{sid}'"), "買進: 收盤 > 12345")
        self.assertEqual(self.ok(self.boss, "select count(*) from public.admin_shared_strategies()"), "0")
        for table in ("strategies", "strategy_versions", "shared_strategies", "strategy_reports"):
            self.assertIn("permission denied", self.fails(None, f"select * from public.{table}", role="anon"))

    def test_cannot_forge_owner_or_version(self):
        for col, val in (("user_id", f"'{self.b}'"), ("version", "99"), ("id", "gen_random_uuid()")):
            self.assertIn("permission denied", self.fails(
                self.a, f"insert into public.strategies (name, source, {col}) values ('x', 'y', {val})"))
        self.add(self.a)
        self.assertIn("permission denied", self.fails(self.a, f"update public.strategies set user_id = '{self.b}'"))
        self.assertIn("permission denied", self.fails(self.a, "update public.strategies set version = 1"))
        for sql in ("insert into public.strategy_versions select * from public.strategy_versions",
                    "update public.strategy_versions set source = 'x'", "delete from public.strategy_versions"):
            self.assertIn("permission denied", self.fails(self.a, sql))

    def test_versions_and_conflict(self):
        sid = self.add(self.a)
        self.ok(self.a, f"update public.strategies set name = ' 改名 ' where id = '{sid}'")
        self.assertEqual(self.ok(self.a, "select version, name from public.strategies"), "1|改名")   # 只改名不算新版本
        # 兩台裝置都從第 1 版改：慢的那台改不到
        self.assertEqual(self.ok(self.a, f"update public.strategies set source = 'A' where id = '{sid}' and version = 1 returning version"), "2")
        self.assertEqual(self.ok(self.a, f"update public.strategies set source = 'B' where id = '{sid}' and version = 1 returning version"), "")
        for i in range(30):
            self.ok(self.a, f"update public.strategies set source = 's{i}' where id = '{sid}'")
        self.assertEqual(self.ok(self.a, "select version, source from public.strategies"), "32|s29")
        self.assertEqual(self.ok(self.a, "select count(*), min(version), max(version) from public.strategy_versions"), "21|12|32")
        self.ok(self.a, "delete from public.strategies")
        self.assertEqual(self.admin_sql("select count(*) from public.strategy_versions"), "0")

    def test_limits(self):
        self.ok(self.a, "insert into public.strategies (name, source) select 'n' || i, 'x' from generate_series(1, 30) i")
        self.assertIn("30", self.fails(self.a, "insert into public.strategies (name, source) values ('多', 'x')"))
        for name, source, settings in (("' '", "'x'", "'{}'"), ("repeat('字', 41)", "'x'", "'{}'"), ("'a'", "''", "'{}'"),
                                       ("'a'", "repeat('字', 6001)", "'{}'"), ("'a'", "'x'", "'[]'"),
                                       ("'a'", "'x'", "jsonb_build_object('a', repeat('x', 2001))")):
            self.assertIn("check", self.fails(
                self.b, f"insert into public.strategies (name, source, settings) values ({name}, {source}, {settings})"))
        self.ok(self.b, "insert into public.strategies (name, source) values ('a', repeat('字', 6000))")

    def test_longer_pine_after_migration(self):
        """003 放寬長度後可以存長的 Pine；可以重複執行，既有的策略不變。"""
        sid = self.add(self.a)
        for _ in range(2):
            self.sql_file(ROOT / "supabase/migrations/003_pine_length.sql")
        try:
            self.assertEqual(self.ok(self.a, f"select source from public.strategies where id = '{sid}'"), "買進: 收盤 > 均線(20)")
            self.ok(self.a, "insert into public.strategies (name, source, lang_version) values ('長', repeat('x', 20000), 2)")
            for bad in ("repeat('x', 20001)", "repeat('字', 14000)", "''"):   # 錯誤訊息要含這個名字，網頁靠它判斷
                self.assertIn("strategies_source_check", self.fails(self.a, f"insert into public.strategies (name, source) values ('b', {bad})"))
        finally:
            self.admin_sql("delete from public.strategies where char_length(source) > 6000")
            self.admin_sql("alter table public.strategies drop constraint strategies_source_check")
            self.admin_sql("alter table public.strategies add constraint strategies_source_check check (char_length(source) between 1 and 6000)")

    def test_hide_members(self):
        """隱藏：停用、公開的東西不見、不能登入；取消後恢復。一次好幾個，權限和重跑都檢查"""
        mig = ROOT / "supabase/migrations/009_hide_members.sql"
        c = self.new_user("c@example.com", "本來就停用")
        self.ok(self.boss, f"select public.admin_set_disabled('{c}', true)")
        pub = self.share(self.a, self.add(self.a, "甲的"))
        self.share(self.b, self.add(self.b, "乙的"))
        self.admin_sql(f"insert into auth.sessions (user_id) values ('{self.a}')")
        for path in (mig, ROOT / "supabase/schema.sql", mig, ROOT / "supabase/strategies.sql"):   # 任何順序重跑都可以
            self.sql_file(path)
        seen = "select string_agg(name, ',' order by name) from public.list_shared_strategies()"
        state = "select string_agg(disabled::int || '' || hidden::int, ' ' order by email) from public.admin_list_users()"
        self.assertEqual(self.ok(self.boss, state), "00 00 00 10")
        for who in (self.a, None):
            self.fails(who, f"select public.admin_set_hidden(array['{self.b}']::uuid[], true)", role="authenticated" if who else "anon")
        self.assertIn("管理員不能隱藏", self.fails(self.boss, f"select public.admin_set_hidden(array['{self.a}', '{self.boss}']::uuid[], true)"))
        self.assertEqual(self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}', '{c}']::uuid[], true)"), "2")
        self.assertEqual(self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}', '{c}']::uuid[], true)"), "0")
        self.assertEqual(self.ok(self.boss, state), "11 00 00 11")
        self.assertEqual(self.ok(None, seen, role="anon"), "乙的")
        one = f"select status from public.get_shared_strategy('{pub}')"
        self.assertEqual(self.ok(None, one, role="anon"), "")
        self.assertEqual(self.ok(self.b, one), "")
        self.assertEqual(self.ok(self.boss, one), "hidden")            # 站長打得開，看得出來別人看不到
        self.assertEqual(self.ok(self.a, "select count(*) from public.strategies"), "0")
        self.assertEqual(self.admin_sql(f"select banned_until is not null, (select count(*) from auth.sessions where user_id = '{self.a}') from auth.users where id = '{self.a}'"), "t|0")
        self.assertEqual(self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}', '{c}']::uuid[], false)"), "2")
        self.assertEqual(self.ok(self.boss, state), "00 00 00 10")      # 本來就停用的還是停用
        self.assertEqual(self.admin_sql(f"select string_agg((banned_until is null)::int::text, '' order by email) from auth.users where id in ('{self.a}', '{c}')"), "10")
        self.assertEqual(self.ok(None, seen, role="anon"), "乙的,甲的")
        self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}']::uuid[], true)")
        self.ok(self.boss, f"select public.admin_set_disabled('{self.a}', false)")   # 直接啟用，也就不再隱藏
        self.assertEqual(self.ok(self.boss, state), "00 00 00 10")

    def test_disabled_and_deleted_accounts(self):
        sid = self.add(self.a)
        pub = self.share(self.a, sid)
        self.ok(self.boss, f"select public.admin_set_disabled('{self.a}', true)")
        self.assertEqual(self.ok(self.a, "select count(*) from public.strategies"), "0")
        self.assertIn("row-level security", self.fails(self.a, "insert into public.strategies (name, source) values ('x', 'y')"))
        self.assertIn("登入", self.fails(self.a, f"select public.publish_strategy('{sid}', '')"))
        self.assertEqual(self.ok(None, "select count(*) from public.list_shared_strategies()", role="anon"), "0")
        self.assertEqual(self.ok(None, f"select count(*) from public.get_shared_strategy('{pub}')", role="anon"), "0")
        self.ok(self.boss, f"select public.admin_set_disabled('{self.a}', false)")
        self.assertEqual(self.ok(None, "select count(*) from public.list_shared_strategies()", role="anon"), "1")
        self.ok(self.a, "select public.delete_my_account()")
        for t in ("strategies", "strategy_versions", "shared_strategies"):
            self.assertEqual(self.admin_sql(f"select count(*) from public.{t}"), "0")

    # ------------------------------------------------------------ 公開

    def test_publish_exposes_only_the_snapshot(self):
        secret = self.add(self.a, "祕密", "買進: 收盤 > 999")
        sid = self.add(self.a, "公開的", "買進: 收盤 > 1")
        self.assertEqual(self.ok(None, "select count(*) from public.list_shared_strategies()", role="anon"), "0")  # 預設不公開
        pub = self.share(self.a, sid, "五日線")
        self.assertNotIn(pub, (sid, secret))
        for uid, role in ((None, "anon"), (self.b, "authenticated"), (self.boss, "authenticated")):
            rows = self.ok(uid, "select row_to_json(t) from public.list_shared_strategies() t", role=role)
            one = self.ok(uid, f"select row_to_json(t) from public.get_shared_strategy('{pub}') t", role=role)
            self.assertEqual(len(rows.splitlines()), 1)
            for text in (rows, one):
                self.assertIn("小明", text)
                for leak in ("a@example.com", self.a, sid, secret, "祕密", "999", "capital", "7654321"):
                    self.assertNotIn(leak, text)
            self.assertIn("買進: 收盤 > 1", one)
            self.assertIn("permission denied", self.fails(uid, "select * from public.shared_strategies", role=role))
        # 之後的修改不會自動公開，要再按一次
        self.ok(self.a, f"update public.strategies set source = '買進: 收盤 > 2' where id = '{sid}'")
        self.assertEqual(self.ok(self.b, f"select source from public.get_shared_strategy('{pub}')"), "買進: 收盤 > 1")
        self.assertEqual(self.ok(self.a, "select version, status from public.my_shared_strategies()"), "1|public")
        self.assertEqual(self.share(self.a, sid), pub)
        self.assertEqual(self.ok(self.b, f"select source from public.get_shared_strategy('{pub}')"), "買進: 收盤 > 2")
        self.assertEqual(self.ok(self.b, "select count(*) from public.my_shared_strategies()"), "0")
        # 別人改不了、取消不了；作者可以
        self.ok(self.b, f"select public.unpublish_strategy('{sid}')")
        self.assertEqual(self.ok(self.b, "select count(*) from public.list_shared_strategies()"), "1")
        self.ok(self.a, f"select public.unpublish_strategy('{sid}')")
        self.assertEqual(self.ok(self.b, "select count(*) from public.list_shared_strategies()"), "0")
        self.assertEqual(self.ok(self.b, f"select count(*) from public.get_shared_strategy('{pub}')"), "0")
        self.assertEqual(self.ok(self.a, "select count(*) from public.strategies"), "2")   # 私人的還在

    def test_author_name_never_shows_email(self):
        self.share(self.b, self.add(self.b))   # 沒取名字
        self.assertEqual(self.ok(None, "select author from public.list_shared_strategies()", role="anon"), "匿名會員")
        self.ok(self.b, "update public.profiles set display_name = 'b@example.com' where id = auth.uid()")
        self.assertEqual(self.ok(None, "select author from public.list_shared_strategies()", role="anon"), "匿名會員")

    def test_search_and_paging(self):
        for i in range(30):
            self.share(self.a, self.add(self.a, f"均線{i}"), "100%_測試")
        self.share(self.b, self.add(self.b, "KD 交叉"), "")
        count = lambda q: self.ok(None, f"select count(*) from public.list_shared_strategies({q})", role="anon")  # noqa: E731
        self.assertEqual([count(""), count("null, 1"), count("null, -5"), count("'kd'"), count("'0%_測'"), count("'%'"), count("'沒有'")],
                         ["30", "1", "30", "1", "30", "30", "0"])

    # ------------------------------------------------------------ 排行

    def test_ranking_counts_people_once(self):
        """人數：一人一次，作者和沒登入的不算，停用或隱藏的扣掉；誰用過什麼讀不到。重跑不會歸零"""
        mig = ROOT / "supabase/migrations/010_shared_ranking.sql"
        old, mid, new = (self.share(self.a, self.add(self.a, n)) for n in ("舊", "中", "新"))
        for i, x in enumerate((old, mid, new)):
            self.admin_sql(f"update public.shared_strategies set published_at = '2026-12-0{i + 1}' where id = '{x}'")
        order = lambda sort, who=None: self.ok(who, f"select string_agg(name || users, ' ') from public.list_shared_ranked(null, 0, '{sort}')", role="authenticated" if who else "anon")  # noqa: E731
        use = lambda who, x: self.ok(who, f"select public.use_shared_strategy('{x}')")  # noqa: E731
        self.assertEqual((order("new"), order("used"), order("亂打")), ("新0 中0 舊0",) * 3)      # 都沒有人用：新的在前面
        for _ in range(3):
            use(self.b, old)
        use(self.boss, old); use(self.b, mid); use(self.a, new); use(self.a, old)            # 作者自己不算
        use(self.b, "00000000-0000-4000-8000-000000000000")                                    # 不存在的不報錯
        self.assertIn("permission denied", self.fails(None, f"select public.use_shared_strategy('{new}')", role="anon"))
        self.assertEqual((order("used"), order("new")), ("舊2 中1 新0", "新0 中1 舊2"))
        since = self.admin_sql("select since from public.shared_uses_since")
        for path in (mig, ROOT / "supabase/strategies.sql", mig):
            self.sql_file(path)
        self.assertEqual((order("used"), self.admin_sql("select since from public.shared_uses_since")), ("舊2 中1 新0", since))
        for who, role in ((None, "anon"), (self.a, "authenticated"), (self.boss, "authenticated")):
            for table in ("shared_uses", "shared_uses_since"):
                self.assertIn("permission denied", self.fails(who, f"select * from public.{table}", role=role))
        self.assertIn("permission denied", self.fails(self.b, f"insert into public.shared_uses (shared_id, user_id) values ('{new}', '{self.a}')"))
        row = self.ok(None, "select row_to_json(t) from public.list_shared_ranked('舊') t", role="anon")
        self.assertEqual(len(row.splitlines()), 1)
        for leak in ("a@example.com", self.a, self.b, self.boss):
            self.assertNotIn(leak, row)
        # 隱藏灌人數的帳號，人數就扣回來；他自己也不能再記
        self.ok(self.boss, f"select public.admin_set_hidden(array['{self.b}']::uuid[], true)")
        use(self.b, new)
        self.assertEqual(order("used"), "舊1 新0 中0")
        self.ok(self.boss, f"select public.admin_set_hidden(array['{self.b}']::uuid[], false)")
        self.assertEqual(order("used"), "舊2 中1 新0")
        # 更新內容不會跑到「最新」的最前面；下架、作者隱藏的不在任何排行裡
        self.ok(self.a, f"select public.publish_strategy((select strategy_id from public.my_shared_strategies() where id = '{old}'), '改過')")
        self.assertEqual(order("new"), "新0 中1 舊2")
        self.ok(self.boss, f"select public.admin_set_shared_removed('{old}', true, 'x')")
        use(self.boss, old)
        self.assertEqual((order("used"), order("new")), ("中1 新0", "新0 中1"))
        self.assertEqual(self.admin_sql("select count(*) from public.shared_uses"), "3")
        self.ok(self.boss, f"select public.admin_set_hidden(array['{self.a}']::uuid[], true)")
        self.assertEqual((order("used"), order("new")), ("", ""))
        self.ok(self.b, "select public.delete_my_account()")
        self.assertEqual(self.admin_sql("select count(*) from public.shared_uses"), "1")

    # ------------------------------------------------------------ 檢舉、下架

    def test_report_and_takedown(self):
        sid = self.add(self.a)
        pub = self.share(self.a, sid)
        self.assertIn("permission denied", self.fails(None, f"select public.report_shared_strategy('{pub}', 'x')", role="anon"))
        self.assertIn("自己", self.fails(self.a, f"select public.report_shared_strategy('{pub}', 'x')"))
        self.assertIn("原因", self.fails(self.b, f"select public.report_shared_strategy('{pub}', '  ')"))
        self.assertIn("找不到", self.fails(self.b, f"select public.report_shared_strategy('{sid}', 'x')"))
        self.ok(self.b, f"select public.report_shared_strategy('{pub}', '廣告')")
        self.ok(self.b, f"select public.report_shared_strategy('{pub}', '拉人進群')")   # 同一人只算一次
        for sql in ("select * from public.admin_shared_strategies()", f"select public.admin_set_shared_removed('{pub}', true)"):
            self.assertIn("管理員", self.fails(self.b, sql))
            self.assertIn("permission denied", self.fails(None, sql, role="anon"))
        row = self.ok(self.boss, "select report_count, reasons, author_email from public.admin_shared_strategies()")
        self.assertEqual(row, "1|{拉人進群}|a@example.com")

        self.ok(self.boss, f"select public.admin_set_shared_removed('{pub}', true, '拉群組')")
        self.assertEqual(self.ok(self.b, "select count(*) from public.list_shared_strategies()"), "0")
        self.assertEqual(self.ok(self.b, f"select count(*) from public.get_shared_strategy('{pub}')"), "0")
        self.assertEqual(self.ok(self.boss, f"select status from public.get_shared_strategy('{pub}')"), "removed")
        self.assertEqual(self.ok(self.a, "select status, removed_reason from public.my_shared_strategies()"), "removed|拉群組")
        # 取消再公開不能繞過下架；私人的那份不受影響
        self.ok(self.a, f"select public.unpublish_strategy('{sid}')")
        self.assertIn("下架", self.fails(self.a, f"select public.publish_strategy('{sid}', '')"))
        self.assertEqual(self.ok(self.a, "select count(*) from public.strategies"), "1")
        self.ok(self.boss, f"select public.admin_set_shared_removed('{pub}', false)")
        self.assertEqual(self.ok(self.b, "select count(*) from public.list_shared_strategies()"), "1")
        self.assertEqual(self.ok(self.boss, "select count(*) from public.admin_shared_strategies()"), "0")


def load_tests(loader, tests, pattern):   # 不要把繼承來的帳號測試再跑一遍
    names = [n for n in vars(StrategiesSqlTest) if n.startswith("test_")]
    return unittest.TestSuite(StrategiesSqlTest(n) for n in names)


if __name__ == "__main__":
    unittest.main()
