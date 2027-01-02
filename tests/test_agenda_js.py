"""行事曆的新股上市和總經公布日 (site/js/agenda.js)，還有「我的今天」、盤後重點怎麼用它。"""
import json
import unittest

from fetcher import macro
from tests.test_cards_js import PAGE, PICKS
from tests.test_today_js import SETUP
from tests.test_workbench_js import WorkbenchJsTest as _Base

IPO = {"date": "2026-12-30", "emerging": [{"code": "7548", "name": "偉喬生醫", "ind": "生技醫療業", "date": "2026-12-08"}], "list": [
    {"code": "7729", "name": "仲恩生醫", "m": "TWSE", "board": "", "move": 0, "step": 4, "apply": "2026-09-02", "review": "2026-10-28", "pass": "2026-11-24", "contract": "2026-12-02", "list": None, "price": None, "uw": "台中銀"},
    {"code": "7853", "name": "政美應用", "m": "TWSE", "board": "", "move": 0, "step": 1, "apply": "2026-11-24", "review": None, "pass": None, "contract": None, "list": None, "price": None, "uw": "元大"},
    {"code": "6488", "name": "N6488", "m": "TWSE", "board": "", "move": 1, "step": 4, "apply": "2026-07-27", "review": None, "pass": "2026-09-15", "contract": "2026-09-24", "list": "2027-01-04", "price": None, "uw": "第一金"},
    {"code": "3595", "name": "山太士", "m": "TPEx", "board": "", "move": 0, "step": 4, "apply": "2026-08-01", "review": None, "pass": None, "contract": None, "list": "2027-01-20", "price": 252.0, "uw": "永豐金"},
    {"code": "2330", "name": "N2330", "m": "TWSE", "board": "", "move": 0, "step": 4, "apply": "2026-05-01", "review": None, "pass": None, "contract": None, "list": "2026-12-30", "price": 100.0, "uw": ""},
    {"code": "2317", "name": "N2317", "m": "TWSE", "board": "", "move": 0, "step": 4, "apply": "2026-05-01", "review": None, "pass": None, "contract": None, "list": "2026-12-29", "price": 100.0, "uw": ""}]}
HEAD = f"const A = await import(B + 'agenda.js'), ipo = {json.dumps(IPO)}, mac = {json.dumps(macro.build())};\n"


class AgendaJsTest(unittest.TestCase):
    def run_js(self, body):
        return _Base.run_js(self, HEAD + SETUP + body)

    def test_every_number_has_a_name_and_a_page(self):
        out = self.run_js("out.ids = Object.keys(A.MACRO); out.bad = Object.entries(A.MACRO).filter(([, m]) => !m.name || !m.why || !m.more.startsWith('https://') || !['tw', 'us'].includes(m.area)).map(x => x[0]);")
        self.assertEqual((sorted(out["ids"]), out["bad"]), (sorted({r["id"] for r in macro.build()["rows"]}), []))

    def test_periods_areas_and_running_out(self):
        out = self.run_js("""
        out.p = ['2026-12', '2026Q4', null, 'x'].map(A.period);
        out.us = A.macroDays(mac, '2027-01-04', { area: 'us', to: '2027-01-15' }).map(r => [r.id, r.d, r.left]);
        out.soon = A.soon(mac, '2027-01-04').map(r => r.id);
        out.none = [A.macroDays(null, day).length, A.soon(null, day).length];
        out.end = [A.runsOut(mac, '2027-11-01'), A.runsOut(mac, '2027-11-15'), A.runsOut(null, day)];""")
        self.assertEqual(out["p"], ["12 月", "第 4 季", "", ""])
        self.assertIn(["us_cpi", "2027-01-13", 9], out["us"])
        self.assertEqual(out["soon"], ["tw_cpi", "tw_trade", "us_jobs"], "一週內、大盤會看的；PMI 不算")
        self.assertEqual((out["none"], out["end"]), ([0, 0], [False, True, False]))

    def test_calendar_file(self):
        """行事曆檔：照 RFC 5545 換行、每行不超過 75 個位元組、時間是 UTC"""
        out = self.run_js("""
        const rows = A.macroDays(mac, '2027-01-01').filter(r => (r.id === 'us_cpi' && r.p === '2026-12') || (r.id === 'us_fomc' && r.d < '2027-02') || (r.id === 'tw_pmi' && r.by && r.p === '2027-01'));
        out.ics = A.toICS(rows, new Date('2027-01-01T00:00:00Z')); out.n = rows.length;""")
        raw = out["ics"]
        self.assertEqual(raw.count("\n"), raw.count("\r\n"))
        self.assertLessEqual(max(len(x.encode()) for x in raw.split("\r\n")), 75)
        text = raw.replace("\r\n ", "")
        self.assertEqual((out["n"], text.count("BEGIN:VEVENT"), text.count("END:VEVENT")), (3, 3, 3))
        self.assertIn("DTSTART:20270113T133000Z", text)
        self.assertIn("SUMMARY:美國消費者物價 (CPI) 12 月", text)
        self.assertIn("TRIGGER:-PT1H", text)
        self.assertIn("DTSTART:20270127T190000Z", text)
        self.assertIn("TRIGGER:-PT6H", text, "半夜的前一天晚上提醒")
        by = text.split("UID:tw_pmi")[1].split("END:VEVENT")[0]
        self.assertIn("DTSTART;VALUE=DATE:", by)
        self.assertIn("（最晚這天）", by)
        self.assertNotIn("VALARM", by, "不確定哪一天的不提醒")
        self.assertEqual(len(set(x for x in text.split("\r\n") if x.startswith("UID:"))), 3)

    def test_ipo_groups(self):
        out = self.run_js("""
        const x = A.ipo(ipo, day, byCode); out.next = x.next.map(e => e.code); out.wait = x.waiting.map(e => [e.code, e.since, e.trading]);
        out.listed = x.listed.map(e => [e.code, e.trading, e.gain]); out.em = x.emerging.length;
        const w = A.ipo(ipo, day, byCode, ['6488']); out.only = [w.next.length, w.waiting.length, w.listed.length, w.emerging.length];
        out.none = A.ipo(null, day, byCode);""")
        self.assertEqual(out["next"], ["6488", "3595"])
        self.assertEqual(out["wait"], [["7729", "2026-12-02", False], ["7853", "2026-11-24", False]], "走得遠的在前面")
        self.assertEqual([e[:2] for e in out["listed"]], [["2330", True], ["2317", True]])
        self.assertAlmostEqual(out["listed"][0][2], 10)
        self.assertIsNone(out["listed"][1][2], "掛牌以後還沒有新的收盤價，就不能拿舊的算")
        self.assertEqual((out["em"], out["only"]), (1, [1, 0, 0, 0]))
        self.assertEqual(out["none"], {"next": [], "listed": [], "waiting": [], "emerging": []})

    def test_today_lists_moves_and_numbers(self):
        out = self.run_js("""
        const m = T.build({ ...base, ipo, macro: mac }), old = T.build(base);
        out.dates = m.dates.filter(d => d.kind === 'move'); out.soon = m.soon.map(r => [r.id, r.d]); out.old = [old.soon.length, old.dates.some(d => d.kind === 'move')];
        out.held = T.build({ ...base, watch: [], sum: hold([['2026-11-02', '6488', 'b', 1000, 50, 0, 0]]), ipo }).dates.filter(d => d.kind === 'move').length;
        out.other = T.build({ ...base, watch: ['1101'], ipo }).dates.filter(d => d.kind === 'move').length;""")
        self.assertEqual(out["dates"], [{"d": "2027-01-04", "kind": "move", "code": "6488", "type": ""}], "7729、3595 不在自選裡，不列")
        self.assertEqual((out["soon"], out["old"], out["held"], out["other"]), ([], [0, False], 1, 0))
        out = self.run_js("out.soon = T.build({ ...base, snapshot: { ...snapshot, date: '2027-01-11' }, macro: mac }).soon.map(r => [r.id, r.d]);")
        self.assertIn(["us_cpi", "2027-01-13"], out["soon"])

    def test_recap_lists_numbers(self):
        page = PAGE | {"date": "2027-01-11", "picks": PICKS, "ahead": PAGE["ahead"] | {"exdiv": [], "agm": []}}
        out = self.run_js(f"const R = await import(B + 'recap.js'), p = {json.dumps(page)};\nout.list = R.ahead(p, mac).list; out.text = R.copyText(p, mac); out.plain = R.copyText(p); out.bare = R.ahead(p).list;")
        got = [e for e in out["list"] if e["kind"] == "總經數據"]
        self.assertIn({"date": "2027-01-13", "kind": "總經數據", "text": "美國消費者物價 (CPI) 12 月，台灣時間 21:30"}, got)
        self.assertEqual([e["date"] for e in out["list"]], sorted(e["date"] for e in out["list"]))
        self.assertTrue(all(e["date"] > "2027-01-11" for e in got))
        self.assertIn("接下來要公布的數據：", out["text"])
        self.assertIn("總經公布日：主計總處、中央銀行和美國官方的時間表。", out["text"], "文字會貼出去，來源要跟著")
        self.assertNotIn("總經公布日", out["plain"])
        self.assertEqual([e for e in out["bare"] if e["kind"] == "總經數據"], [])


if __name__ == "__main__":
    unittest.main()
