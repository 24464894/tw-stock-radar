"""用 node 測試會員相關的前端邏輯：store.js（本機 / 雲端切換）、條件清理、金鑰檢查、後台統計。"""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "site/js"

PRELUDE = """
const mem = new Map();
globalThis.localStorage = {
  getItem: k => mem.has(k) ? mem.get(k) : null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
};
"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class AccountsJsTest(unittest.TestCase):
    def run_js(self, body):
        js = PRELUDE + f"const out = {{}};\n(async () => {{\n{body}\nconsole.log(JSON.stringify(out));\n}})();"
        res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        return json.loads(res.stdout)

    def test_store_local_then_cloud(self):
        out = self.run_js(f"""
        const store = await import('{(JS / 'store.js').as_uri()}');
        let changes = 0; store.onChange(() => changes++);
        out.initial = store.getWatchlist();
        await store.setWatchlist(['2330', 'bad<x>', '2330', '00834b']);
        out.local = store.getWatchlist();
        await store.saveScreen({{ name: '爆量', conds: [{{ field: 'volume', op: '>', value: 1 }}] }});
        await store.saveScreen({{ name: '爆量', conds: [], market: 'TWSE' }});   // 同名覆蓋
        await store.saveScreen({{ name: ' 低檔 ', conds: [] }});
        out.localScreens = store.getScreens().map(s => s.name + ':' + s.market);
        try {{ await store.saveScreen({{ name: '  ', conds: [] }}); }} catch (e) {{ out.emptyName = e.message; }}

        // 第一次登入：雲端沒存過清單 → 帶上去；本機條件帶上去後清掉
        const calls = [];
        let n = 0;
        const be = {{
          loadWatchlist: async () => null,
          saveWatchlist: async c => {{ calls.push(['saveWL', c]); if (c.includes('9999')) throw new Error('boom'); }},
          listScreens: async () => [{{ id: 'c1', name: '低檔', conds: [], market: 'all' }}],
          insertScreen: async d => {{ calls.push(['insert', d.name]); return {{ ...d, id: 'n' + (++n) }}; }},
          updateScreen: async (id, d) => {{ calls.push(['update', id]); return {{ ...d, id }}; }},
          deleteScreen: async id => {{ calls.push(['delete', id]); }},
        }};
        out.result = await store.attach(be);
        out.cloud = store.isCloud();
        out.cloudWL = store.getWatchlist();
        out.cloudScreens = store.getScreens().map(s => s.name);
        out.localScreensCleared = JSON.parse(localStorage.getItem('tw-stock-radar.saved-screens'));
        await store.saveScreen({{ name: '低檔', conds: [] }});   // 同名 → update
        await store.deleteScreen('n1');
        try {{ await store.setWatchlist(['2330', '9999']); }} catch (e) {{ out.saveErr = e.message; }}
        out.afterFail = store.getWatchlist();      // 失敗要還原
        out.calls = calls;
        store.detach();
        out.backLocal = store.getWatchlist();
        out.changes = changes > 5;

        // 雲端存過空清單 → 不覆蓋
        const calls2 = [];
        await store.attach({{ ...be, loadWatchlist: async () => [], listScreens: async () => [],
                              saveWatchlist: async c => calls2.push(c) }});
        out.emptyCloud = store.getWatchlist();
        out.calls2 = calls2;
        """)
        self.assertIsNone(out["initial"])
        self.assertEqual(out["local"], ["2330", "00834B"])
        self.assertEqual(out["localScreens"], ["低檔:all", "爆量:TWSE"])
        self.assertIn("名字", out["emptyName"])
        self.assertEqual(out["result"], {"importedCodes": 2, "importedScreens": 1})
        self.assertTrue(out["cloud"])
        self.assertEqual(out["cloudWL"], ["2330", "00834B"])
        self.assertEqual(out["cloudScreens"], ["爆量", "低檔"])
        self.assertEqual(out["localScreensCleared"], [])
        self.assertEqual(out["saveErr"], "boom")
        self.assertEqual(out["afterFail"], ["2330", "00834B"])
        self.assertEqual(out["calls"], [["saveWL", ["2330", "00834B"]], ["insert", "爆量"], ["update", "c1"],
                                        ["delete", "n1"], ["saveWL", ["2330", "9999"]]])
        self.assertEqual(out["backLocal"], ["2330", "00834B"])
        self.assertTrue(out["changes"])
        self.assertEqual(out["emptyCloud"], [])
        self.assertEqual(out["calls2"], [])

    def test_first_login_without_local_list_uses_default(self):
        out = self.run_js(f"""
        const store = await import('{(JS / 'store.js').as_uri()}');
        out.pick = store.pickWatchlist(null, null);
        out.keep = store.pickWatchlist(['1101'], ['2330']);
        out.dedupe = store.screensToImport([{{ name: 'a' }}], [{{ name: 'a' }}, {{ name: 'b' }}, null]).map(s => s.name);
        out.cap = store.cleanCodes(Array.from({{ length: 300 }}, (_, i) => String(1000 + i))).length;
        """)
        self.assertTrue(out["pick"]["upload"])
        self.assertEqual(out["pick"]["list"][0], "2330")
        self.assertEqual(out["keep"], {"list": ["1101"], "upload": False})
        self.assertEqual(out["dedupe"], ["b"])
        self.assertEqual(out["cap"], 200)

    def test_clean_conds(self):
        out = self.run_js(f"""
        const {{ cleanConds }} = await import('{(JS / 'screener.js').as_uri()}');
        out.r = cleanConds([
          {{ field: 'rsi14', op: '<', value: '30' }},
          {{ field: 'close', op: 'DROP', rhsField: 'ma20' }},
          {{ field: 'kd_golden', op: '>', value: 1 }},
          {{ field: 'nope', op: '>', value: 1 }},
          {{ field: 'close', op: '>', rhsField: 'kd_golden' }},
          null, 'x',
        ]);
        out.notArray = cleanConds({{}});
        """)
        self.assertEqual(out["r"], [
            {"field": "rsi14", "op": "<", "value": 30},
            {"field": "close", "op": ">", "rhsField": "ma20"},
            {"field": "kd_golden"},
        ])
        self.assertEqual(out["notArray"], [])

    def test_secret_keys_are_refused(self):
        import base64

        def jwt(role):
            body = base64.urlsafe_b64encode(json.dumps({"iss": "supabase", "role": role}).encode()).decode().rstrip("=")
            return f"eyJhbGciOiJIUzI1NiJ9.{body}.sig"

        out = self.run_js(f"""
        const a = await import('{(JS / 'account.js').as_uri()}');
        out.anon = a.isSecretKey('{jwt('anon')}');
        out.service = a.isSecretKey('{jwt('service_role')}');
        out.secret = a.isSecretKey('sb_secret_abc');
        out.publishable = a.isSecretKey('sb_publishable_abc');
        out.configured = a.configured();
        out.err1 = a.friendlyError({{ code: 'invalid_credentials', message: 'x' }});
        out.err2 = a.friendlyError(new Error('Failed to fetch'));
        out.err3 = a.friendlyError(new Error('自訂訊息'));
        """)
        self.assertFalse(out["anon"])
        self.assertTrue(out["service"])
        self.assertTrue(out["secret"])
        self.assertFalse(out["publishable"])
        self.assertTrue(out["configured"])  # config.js 放的是 publishable key，可以用
        self.assertEqual(out["err1"], "信箱或密碼不對")
        self.assertIn("連不上", out["err2"])
        self.assertEqual(out["err3"], "自訂訊息")

    def test_admin_hidden_members(self):
        out = self.run_js(f"""
        const v = await import('{(JS / 'admin.js').as_uri()}');
        const u = (id, more) => ({{ id, email: id + '@x.com', role: 'user', disabled: false, hidden: false, created_at: '2026-12-23T00:00:00Z', ...more }});
        const users = [u('me', {{ role: 'admin' }}), u('boss', {{ role: 'admin' }}), u('a'), u('b', {{ hidden: true, disabled: true }}), u('c')];
        const all = new Set(users.map(x => x.id)), ids = l => l.map(x => x.id).join('');
        out.stats = v.adminStats(users, Date.parse('2026-12-24T00:00:00Z'));
        out.shown = ids(v.filterUsers(users, '')); out.withHidden = ids(v.filterUsers(users, '', true));
        out.hide = ids(v.hideTargets(users, all, true, 'me')); out.show = ids(v.hideTargets(users, all, false, 'me'));
        out.can = [v.canHide(users), v.canHide([{{ id: 'x' }}])];
        """)
        self.assertEqual(out["stats"], {"total": 4, "hidden": 1, "admins": 2, "disabled": 0, "newWeek": 4, "activeWeek": 0})
        self.assertEqual([out["shown"], out["withHidden"]], ["mebossac", "mebossabc"])
        self.assertEqual([out["hide"], out["show"], out["can"]], ["ac", "b", [True, False]])

    def test_admin_stats_and_filter(self):
        out = self.run_js(f"""
        const v = await import('{(JS / 'admin.js').as_uri()}');
        const now = Date.parse('2026-12-24T00:00:00Z');
        const users = [
          {{ email: 'a@x.com', display_name: '小明', role: 'admin', disabled: false, created_at: '2026-12-20T00:00:00Z', last_sign_in_at: '2026-12-23T00:00:00Z' }},
          {{ email: 'b@x.com', display_name: null, role: 'user', disabled: true, created_at: '2026-11-01T00:00:00Z', last_sign_in_at: null }},
          {{ email: 'c@y.com', display_name: 'Cat', role: 'user', disabled: false, created_at: '2026-12-01T00:00:00Z', last_sign_in_at: '2026-12-01T00:00:00Z' }},
        ];
        out.stats = v.adminStats(users, now);
        out.f1 = v.filterUsers(users, ' X.COM ').length;
        out.f2 = v.filterUsers(users, '小明').map(u => u.email);
        out.f3 = v.filterUsers(users, '').length;
        """)
        self.assertEqual(out["stats"], {"total": 3, "hidden": 0, "admins": 1, "disabled": 1, "newWeek": 1, "activeWeek": 1})
        self.assertEqual(out["f1"], 2)
        self.assertEqual(out["f2"], ["a@x.com"])
        self.assertEqual(out["f3"], 3)


if __name__ == "__main__":
    unittest.main()
