"""用本機 PostgreSQL 檢查 supabase/schema.sql 的權限規則 (RLS)。

會用 initdb 開一個暫時的資料庫，套上 tests/supabase_stub.sql（模擬 Supabase 的 auth）
再跑 schema.sql，然後用 anon / authenticated 角色模擬會員和管理員。
找不到 PostgreSQL 時自動略過。
"""

import glob
import os
import pwd
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _pg_bin():
    for name in ("initdb", "pg_ctl", "psql"):
        if not shutil.which(name):
            break
    else:
        return str(Path(shutil.which("initdb")).parent)
    found = sorted(glob.glob("/usr/lib/postgresql/*/bin/initdb"))
    return str(Path(found[-1]).parent) if found else None


def _runas():
    """initdb 不肯用 root 跑；root 時改用系統的 postgres 帳號。"""
    if os.geteuid() != 0:
        return []
    try:
        pwd.getpwnam("postgres")
    except KeyError:
        return None
    return ["runuser", "-u", "postgres", "--"] if shutil.which("runuser") else None


PG_BIN = _pg_bin()
RUNAS = _runas()


@unittest.skipUnless(PG_BIN and RUNAS is not None and shutil.which("psql"), "PostgreSQL not available")
class SupabaseSchemaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="pgtest-")
        os.chmod(cls.tmp, 0o777)
        cls.data = os.path.join(cls.tmp, "data")
        cls.sock = cls.tmp
        subprocess.run(RUNAS + [f"{PG_BIN}/initdb", "-D", cls.data, "-U", "postgres", "--auth=trust", "-E", "UTF8"],
                       check=True, capture_output=True)
        subprocess.run(RUNAS + [f"{PG_BIN}/pg_ctl", "-D", cls.data, "-w", "-l", os.path.join(cls.tmp, "log"),
                                "-o", f"-k {cls.sock} -c listen_addresses=''", "start"], check=True, capture_output=True)
        cls.sql_file(ROOT / "tests/supabase_stub.sql")
        cls.sql_file(ROOT / "supabase/schema.sql")
        cls.sql_file(ROOT / "supabase/schema.sql")  # 要能重複執行
        cls.sql_file(ROOT / "supabase/migrations/002_user_docs.sql")
        cls.sql_file(ROOT / "supabase/migrations/002_user_docs.sql")
        cls.sql_file(ROOT / "supabase/migrations/004_paper_trading.sql")
        cls.sql_file(ROOT / "supabase/migrations/004_paper_trading.sql")
        cls.sql_file(ROOT / "supabase/migrations/005_alert_mail.sql")
        cls.sql_file(ROOT / "supabase/migrations/005_alert_mail.sql")
        cls.sql_file(ROOT / "supabase/migrations/006_holdings.sql")
        cls.sql_file(ROOT / "supabase/migrations/006_holdings.sql")

    @classmethod
    def tearDownClass(cls):
        subprocess.run(RUNAS + [f"{PG_BIN}/pg_ctl", "-D", cls.data, "-m", "immediate", "stop"], capture_output=True)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    @classmethod
    def psql(cls, sql):
        return subprocess.run(["psql", "-h", cls.sock, "-U", "postgres", "-d", "postgres", "-X", "-q", "-A", "-t",
                               "-v", "ON_ERROR_STOP=1", "-c", sql], capture_output=True, text=True)

    @classmethod
    def sql_file(cls, path):
        res = subprocess.run(["psql", "-h", cls.sock, "-U", "postgres", "-d", "postgres", "-X", "-q",
                              "-v", "ON_ERROR_STOP=1", "-f", str(path)], capture_output=True, text=True)
        if res.returncode:
            raise AssertionError(f"{path}: {res.stderr}")

    def admin_sql(self, sql):
        res = self.psql(sql)
        self.assertEqual(res.returncode, 0, res.stderr)
        return res.stdout.strip()

    def as_user(self, uid, sql, role="authenticated"):
        """用某個會員 (uid) 的身分跑 SQL；回傳 (成功?, 輸出或錯誤訊息)。"""
        wrapped = (f"begin; select set_config('request.jwt.claim.sub', '{uid or ''}', true) \\g /dev/null\n"
                   f"set local role {role};\n{sql};\ncommit;")
        res = subprocess.run(["psql", "-h", self.sock, "-U", "postgres", "-d", "postgres", "-X", "-q", "-A", "-t",
                              "-v", "ON_ERROR_STOP=1"], input=wrapped, capture_output=True, text=True)
        return res.returncode == 0, (res.stdout if res.returncode == 0 else res.stderr).strip()

    def ok(self, uid, sql, role="authenticated"):
        good, out = self.as_user(uid, sql, role)
        self.assertTrue(good, out)
        return out

    def fails(self, uid, sql, role="authenticated"):
        good, out = self.as_user(uid, sql, role)
        self.assertFalse(good, f"應該失敗卻成功：{sql}")
        return out

    def new_user(self, email, name=None):
        meta = f"""'{{"display_name": "{name}"}}'""" if name else "'{}'"
        return self.admin_sql(f"insert into auth.users (email, raw_user_meta_data) values ('{email}', {meta}) returning id")

    def setUp(self):
        self.admin_sql("delete from auth.users")
        self.a = self.new_user("a@example.com", "小明")
        self.b = self.new_user("b@example.com")

    # ------------------------------------------------------------ 註冊

    def test_signup_creates_profile_and_watchlist(self):
        self.assertEqual(self.admin_sql(f"select email || '|' || display_name || '|' || role || '|' || disabled "
                                        f"from public.profiles where id = '{self.a}'"), "a@example.com|小明|user|false")
        self.assertEqual(self.admin_sql(f"select codes is null from public.watchlists where user_id = '{self.b}'"), "t")
        self.admin_sql(f"update auth.users set email = 'a2@example.com' where id = '{self.a}'")
        self.assertEqual(self.admin_sql(f"select email from public.profiles where id = '{self.a}'"), "a2@example.com")

    # ------------------------------------------------------------ 未登入

    def test_anon_cannot_read_or_call_anything(self):
        for sql in ("select * from public.profiles", "select * from public.watchlists",
                    "select * from public.saved_screens", "select * from public.admin_list_users()",
                    "select public.delete_my_account()"):
            self.assertIn("permission denied", self.fails(None, sql, role="anon"))

    # ------------------------------------------------------------ 自選清單

    def test_watchlist_only_own_row(self):
        self.ok(self.a, "update public.watchlists set codes = '{2330,00834B}'")
        self.assertEqual(self.ok(self.a, "select user_id from public.watchlists"), self.a)
        self.assertEqual(self.ok(self.b, "select codes is null from public.watchlists"), "t")
        # 改別人的：RLS 讓它看不到那一列，所以 0 列被改
        self.ok(self.a, f"update public.watchlists set codes = '{{1101}}' where user_id = '{self.b}'")
        self.assertEqual(self.admin_sql(f"select codes is null from public.watchlists where user_id = '{self.b}'"), "t")
        self.assertIn("row-level security",
                      self.fails(self.a, f"insert into public.watchlists (user_id) values ('{self.b}')"))
        # upsert 自己的那一列可以
        self.ok(self.a, f"insert into public.watchlists (user_id, codes) values ('{self.a}', '{{2317}}') "
                        "on conflict (user_id) do update set codes = excluded.codes")
        self.assertEqual(self.admin_sql(f"select codes from public.watchlists where user_id = '{self.a}'"), "{2317}")

    def test_watchlist_rejects_garbage(self):
        self.ok(self.a, "update public.watchlists set codes = '{}'")  # 清空可以
        self.assertIn("check", self.fails(self.a, "update public.watchlists set codes = '{\"<script>\"}'"))
        self.assertIn("check", self.fails(self.a, "update public.watchlists set codes = "
                                                  "(select array_agg(lpad(i::text, 4, '0')) from generate_series(1, 201) i)"))

    # ------------------------------------------------------------ 畫線、版面、警示 (migrations/002)

    def test_user_docs_only_own_rows(self):
        put = ("insert into public.user_docs (user_id, kind, key, data) values (auth.uid(), '{}', '{}', '{}') "
               "on conflict (user_id, kind, key) do update set data = excluded.data")
        self.ok(self.a, put.format("drawings", "2330", '{"v":1}'))
        self.ok(self.a, put.format("drawings", "2330", '{"v":2}'))
        self.assertEqual(self.ok(self.a, "select data ->> 'v' from public.user_docs"), "2")
        self.assertEqual(self.ok(self.b, "select count(*) from public.user_docs"), "0")
        self.ok(self.b, "delete from public.user_docs")
        self.assertEqual(self.admin_sql("select count(*) from public.user_docs"), "1")
        self.assertIn("row-level security", self.fails(self.b, f"insert into public.user_docs (user_id, kind, key, data) values ('{self.a}', 'layout', 'x', '{{}}')"))
        self.assertIn("permission denied", self.fails(None, "select * from public.user_docs", role="anon"))
        self.assertIn("check", self.fails(self.a, put.format("evil", "x", "{}")))
        self.ok(self.a, put.format("paper", "main", '{"v":1}'))
        self.assertIn("存滿", self.fails(self.a, put.format("paper", "two", "{}")))
        # 我的持股 (migrations/006)：每人一份，別的會員和管理員都讀不到
        self.ok(self.a, put.format("holdings", "main", '{"v":1}'))
        self.assertIn("存滿", self.fails(self.a, put.format("holdings", "two", "{}")))
        self.assertEqual(self.ok(self.b, "select count(*) from public.user_docs"), "0")
        self.admin_sql(f"update public.profiles set role = 'admin' where id = '{self.b}'")
        self.assertEqual(self.ok(self.b, "select count(*) from public.user_docs"), "0")
        self.admin_sql(f"update public.profiles set role = 'user' where id = '{self.b}'")
        self.ok(self.a, "delete from public.user_docs where kind in ('paper', 'holdings')")
        self.assertIn("check", self.fails(self.a, "insert into public.user_docs (kind, key, data) values ('layout', 'big', to_jsonb(repeat('x', 100001)))"))
        self.ok(self.a, put.format("alerts", "all", "{}"))
        self.assertIn("存滿", self.fails(self.a, put.format("alerts", "two", "{}")))
        self.ok(self.a, put.format("alerts", "all", '{"items":[]}'))     # 滿了還是可以改既有的
        self.admin_sql(f"update public.profiles set disabled = true where id = '{self.a}'")
        self.assertEqual(self.ok(self.a, "select count(*) from public.user_docs"), "0")   # 停用後讀不到
        self.admin_sql(f"delete from auth.users where id = '{self.a}'")
        self.assertEqual(self.admin_sql("select count(*) from public.user_docs"), "0")

    # ------------------------------------------------------------ 個人資料

    def test_profile_user_can_only_rename_self(self):
        self.ok(self.a, "update public.profiles set display_name = '新名字' where id = auth.uid()")
        self.assertEqual(self.admin_sql(f"select display_name from public.profiles where id = '{self.a}'"), "新名字")
        self.assertIn("permission denied", self.fails(self.a, "update public.profiles set role = 'admin' where id = auth.uid()"))
        self.assertIn("permission denied", self.fails(self.a, "update public.profiles set disabled = false where id = auth.uid()"))
        self.ok(self.a, f"update public.profiles set display_name = 'x' where id = '{self.b}'")
        self.assertEqual(self.admin_sql(f"select coalesce(display_name, '') from public.profiles where id = '{self.b}'"), "")
        self.assertEqual(self.ok(self.a, "select count(*) from public.profiles"), "1")

    # ------------------------------------------------------------ 選股條件

    def test_saved_screens_private_and_limited(self):
        self.ok(self.a, """insert into public.saved_screens (name, conds) values ('爆量', '[{"field":"volume","op":">","value":1}]')""")
        self.assertEqual(self.ok(self.a, "select count(*) from public.saved_screens"), "1")
        self.assertEqual(self.ok(self.b, "select count(*) from public.saved_screens"), "0")
        self.assertIn("row-level security", self.fails(
            self.a, f"insert into public.saved_screens (user_id, name, conds) values ('{self.b}', 'x', '[]')"))
        self.ok(self.b, "delete from public.saved_screens")  # 刪不到別人的
        self.assertEqual(self.admin_sql("select count(*) from public.saved_screens"), "1")
        self.ok(self.a, "insert into public.saved_screens (name, conds) select 'n' || i, '[]' from generate_series(1, 49) i")
        self.assertIn("50", self.fails(self.a, "insert into public.saved_screens (name, conds) values ('太多', '[]')"))
        self.assertIn("check", self.fails(self.b, "insert into public.saved_screens (name, conds) values ('  ', '[]')"))
        self.assertIn("check", self.fails(self.b, "insert into public.saved_screens (name, conds) values ('x', '{}')"))

    # ------------------------------------------------------------ 管理員

    def test_admin_functions_need_admin(self):
        for sql in ("select * from public.admin_list_users()",
                    f"select public.admin_set_role('{self.b}', 'admin')",
                    f"select public.admin_set_disabled('{self.b}', true)",
                    f"select public.admin_delete_user('{self.b}')"):
            self.assertIn("需要管理員權限", self.fails(self.a, sql))

    def test_admin_manages_accounts(self):
        self.admin_sql(f"update public.profiles set role = 'admin' where id = '{self.a}'")
        self.admin_sql(f"insert into auth.sessions (user_id) values ('{self.b}')")
        self.ok(self.b, "update public.watchlists set codes = '{2330,2317}'")
        rows = self.ok(self.a, "select email, watch_count from public.admin_list_users() order by email")
        self.assertEqual(rows.splitlines(), ["a@example.com|0", "b@example.com|2"])
        self.assertEqual(self.ok(self.a, "select count(*) from public.profiles"), "2")
        # 管理員看不到別人的自選清單內容
        self.assertEqual(self.ok(self.a, f"select count(*) from public.watchlists where user_id = '{self.b}'"), "0")

        # 停用：讀寫不到自己的資料、被登出、擋登入
        self.ok(self.a, f"select public.admin_set_disabled('{self.b}', true)")
        self.assertEqual(self.ok(self.b, "select count(*) from public.watchlists"), "0")
        self.assertIn("row-level security", self.fails(self.b, "insert into public.saved_screens (name, conds) values ('x', '[]')"))
        self.assertEqual(self.admin_sql(f"select banned_until > now() + interval '50 years' from auth.users where id = '{self.b}'"), "t")
        self.assertEqual(self.admin_sql(f"select count(*) from auth.sessions where user_id = '{self.b}'"), "0")
        self.ok(self.a, f"select public.admin_set_disabled('{self.b}', false)")
        self.assertEqual(self.ok(self.b, "select cardinality(codes) from public.watchlists"), "2")
        self.assertEqual(self.admin_sql(f"select banned_until is null from auth.users where id = '{self.b}'"), "t")

        # 不能對自己動手
        self.assertIn("自己", self.fails(self.a, f"select public.admin_set_role('{self.a}', 'user')"))
        self.assertIn("自己", self.fails(self.a, f"select public.admin_set_disabled('{self.a}', true)"))
        self.assertIn("自己", self.fails(self.a, f"select public.admin_delete_user('{self.a}')"))
        self.assertIn("user 或 admin", self.fails(self.a, f"select public.admin_set_role('{self.b}', 'root')"))

        # 設成管理員、再刪除
        self.ok(self.a, f"select public.admin_set_role('{self.b}', 'admin')")
        self.assertEqual(self.admin_sql(f"select role from public.profiles where id = '{self.b}'"), "admin")
        self.ok(self.a, f"select public.admin_delete_user('{self.b}')")
        self.assertEqual(self.admin_sql(f"select count(*) from public.watchlists where user_id = '{self.b}'"), "0")
        self.assertEqual(self.admin_sql("select count(*) from auth.users"), "1")

    def test_disabled_admin_loses_powers(self):
        self.admin_sql(f"update public.profiles set role = 'admin', disabled = true where id = '{self.a}'")
        self.assertIn("需要管理員權限", self.fails(self.a, "select * from public.admin_list_users()"))

    def test_delete_my_account(self):
        self.ok(self.a, """insert into public.saved_screens (name, conds) values ('x', '[]')""")
        self.ok(self.a, "select public.delete_my_account()")
        self.assertEqual(self.admin_sql(f"select count(*) from public.profiles where id = '{self.a}'"), "0")
        self.assertEqual(self.admin_sql("select count(*) from public.saved_screens"), "0")
        self.assertEqual(self.admin_sql("select count(*) from auth.users"), "1")


if __name__ == "__main__":
    unittest.main()
