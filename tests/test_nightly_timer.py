"""每晚的定時器 (supabase/nightly_timer.sql)：真的 PostgreSQL，GitHub、Vault 和 pg_cron 是假的。"""

import json
import re
import shutil
import unittest
from pathlib import Path

from tests import test_supabase_schema as S

ROOT = Path(__file__).resolve().parent.parent
TIMER = (ROOT / "supabase/nightly_timer.sql").read_text(encoding="utf-8")
TITLE = "每晚自動更新"

# 只模擬用到的部分。型別照 pgsql-http 1.6 / 1.7 和 pg_cron 1.6。
STUB = """
create schema if not exists extensions; create schema if not exists vault; create schema if not exists cron;
create domain extensions.http_method as text;
create type extensions.http_header as (field varchar, value varchar);
create type extensions.http_request as (method extensions.http_method, uri varchar, headers extensions.http_header[], content_type varchar, content varchar);
create type extensions.http_response as (status integer, content_type varchar, headers extensions.http_header[], content varchar);
create function extensions.http_header(field varchar, value varchar) returns extensions.http_header language sql as $$ select $1, $2 $$;
create function extensions.http_set_curlopt(curlopt varchar, value varchar) returns boolean language sql as $$ select true $$;
create table extensions.calls (id serial, r extensions.http_request);
create table extensions.answer (status int);
insert into extensions.answer values (204);
create function extensions.http(request extensions.http_request) returns extensions.http_response language plpgsql as $$
begin
  insert into extensions.calls (r) values (request);
  return row((select status from extensions.answer), 'application/json', null, 'secret echo')::extensions.http_response;
end $$;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
  insert into cron.job values ($1, $2, $3) on conflict (jobname) do update set schedule = $2, command = $3; select 1::bigint $$;
"""


@unittest.skipUnless(S.PG_BIN and S.RUNAS is not None and shutil.which("psql"), "PostgreSQL not available")
class NightlyTimerTest(unittest.TestCase):
    _B = S.SupabaseSchemaTest
    tearDownClass = classmethod(_B.tearDownClass.__func__)
    psql, sql_file = classmethod(_B.psql.__func__), classmethod(_B.sql_file.__func__)
    admin_sql, as_user, fails = _B.admin_sql, _B.as_user, _B.fails

    @classmethod
    def setUpClass(cls):
        cls._B.setUpClass.__func__(cls)
        body, n = re.subn(r"^create extension .*$", "", TIMER, flags=re.M)     # 一般的 PostgreSQL 沒有這兩個
        assert n == 2
        for sql in (STUB, body, body):                                          # 要能重複執行
            res = cls.psql(sql)
            if res.returncode:
                raise AssertionError(res.stderr)

    def setUp(self):
        self.admin_sql("delete from vault.decrypted_secrets; insert into vault.decrypted_secrets values ('github_actions', E' github_pat_x\\n');"
                       "delete from extensions.calls; update extensions.answer set status = 204")

    def call(self, arg=""):
        self.admin_sql(f"select nightly.start_update({arg})")
        return json.loads(self.admin_sql("select to_jsonb(r) from extensions.calls order by id desc limit 1"))

    def test_asks_github_to_update_main(self):
        r = self.call()
        self.assertEqual((r["method"], r["content_type"]), ("POST", "application/json"))
        self.assertEqual(r["uri"], "https://api.github.com/repos/24464894/tw-stock-radar/actions/workflows/daily-data.yml/dispatches")
        self.assertEqual(json.loads(r["content"]), {"ref": "main", "inputs": {"auto": "true"}})
        heads = {h["field"]: h["value"] for h in r["headers"]}
        self.assertEqual(heads["Authorization"], "Bearer github_pat_x")          # 貼上時多的空白和換行會去掉
        self.assertTrue(heads["User-Agent"])                                     # GitHub 規定要有
        self.assertEqual(json.loads(self.call("false")["content"])["inputs"], {"auto": "false"})

    def test_us_collection_is_its_own_job(self):
        self.admin_sql("select nightly.start_us()")
        r = json.loads(self.admin_sql("select to_jsonb(r) from extensions.calls order by id desc limit 1"))
        self.assertTrue(r["uri"].endswith("/actions/workflows/us-data.yml/dispatches"))
        self.assertEqual(json.loads(r["content"]), {"ref": "main", "inputs": {}})      # us-data 沒有選項，多給 GitHub 會拒絕
        jobs = self.admin_sql("select command from cron.job order by jobname").splitlines()
        self.assertEqual(jobs, ["select nightly.start_us()", "select nightly.start_update()", "select nightly.start_update()"])

    def test_failure_is_visible_and_never_shows_the_token(self):
        for code in (401, 403, 404, 422, 500):
            self.admin_sql(f"update extensions.answer set status = {code}")
            err = self.psql("select nightly.start_update()").stderr
            self.assertIn(f"GitHub 回應 {code}", err)
            self.assertNotIn("github_pat_x", err)
            self.assertNotIn("secret echo", err)
        self.admin_sql("delete from vault.decrypted_secrets")
        self.assertIn("Vault 裡沒有 github_actions", self.psql("select nightly.start_update()").stderr)

    def test_visitors_and_members_cannot_call_it(self):
        for role in ("anon", "authenticated"):
            for call in ("start_update()", "start_us()", "start_workflow('pages.yml')"):
                self.assertIn("permission denied", self.fails(None, f"select nightly.{call}", role))

    def test_weekday_evenings_taipei_and_no_duplicates(self):
        jobs = dict(x.split("|") for x in self.admin_sql("select jobname, schedule from cron.job order by 1").splitlines())
        self.assertEqual(jobs, {"daily-us": "24 9 * * *", "nightly-update": "42 14 * * 1-5", "nightly-update-backup": "32 15 * * 1-5"})


class WorkflowTitleTest(unittest.TestCase):
    """手動更新和定時器對 GitHub 來說都是 workflow_dispatch，只能靠標題分辨要不要寄警示信。"""

    def test_both_files_use_the_same_title(self):
        data = (ROOT / ".github/workflows/daily-data.yml").read_text(encoding="utf-8")
        mail = (ROOT / ".github/workflows/alert-mail.yml").read_text(encoding="utf-8")
        self.assertIn(f"run-name: ${{{{ (github.event_name == 'schedule' || inputs.auto) && '{TITLE}' || '手動更新' }}}}", data)
        self.assertIn(f"github.event.workflow_run.display_title == '{TITLE}'", mail)
        self.assertRegex(data, r"auto:\n\s+description: .*\n\s+type: boolean\n\s+default: false")     # 手動按的時候預設不寄

    def test_us_run_republishes_the_site_whoever_starts_it(self):
        pages = (ROOT / ".github/workflows/pages.yml").read_text(encoding="utf-8")
        us = (ROOT / ".github/workflows/us-data.yml").read_text(encoding="utf-8")
        self.assertIn("workflows: [daily-data, us-data]", pages)
        self.assertNotIn("workflow_run.event", pages)                              # 只看有沒有成功，不看是誰叫的
        self.assertIn("  workflow_dispatch:\npermissions:", us)                    # 有人加選項的話，定時器也要跟著改

    def test_no_token_in_the_repo_file(self):
        self.assertNotRegex(TIMER, r"github_pat_|ghp_")


if __name__ == "__main__":
    unittest.main()
