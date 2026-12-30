"""分享圖：圖是要公開的，所以來源一定要寫對，FinMind 的資料不能放進去，回測不能只剩報酬。畫面在 tests/browser/share.spec.mjs。"""
import json
import re
import unittest
from pathlib import Path

from fetcher import extras
from fetcher.sources import SOURCES
from tests.test_workbench_js import WorkbenchJsTest as _Base

ALL = SOURCES | extras.SOURCES
META = [{"key": k, "name": v["name"]} for k, v in ALL.items()]
UI = Path(__file__).resolve().parents[1] / "site/js/ui"


class ShareJsTest(unittest.TestCase):
    maxDiff = None

    def run_js(self, body):
        return _Base.run_js(self, f"const S = await import(B + 'share.js'), META = {json.dumps(META)};\n{body}")

    def test_chart_names_every_source_it_shows(self):
        out = self.run_js("""
        out.plain = S.chartKeys({ market: 'TWSE', studies: ['ma', 'kd'] });
        out.chips = S.chartKeys({ market: 'TPEx', studies: ['insti', 'margin', 'short', 'sbl', 'holders', 'my:abc'], exdiv: true });
        out.listed = S.chartKeys({ market: 'TWSE', studies: ['insti', 'margin', 'holders'], exdiv: true });
        out.compare = S.chartKeys({ market: 'TWSE', compare: [['6488', 'TPEx'], ['@TAIEX', undefined], ['@EW', undefined]] });""")
        self.assertEqual(out["plain"], ["twse_quotes"])
        self.assertEqual(out["chips"], ["tpex_quotes", "tpex_insti", "tpex_margin", "sbl_tpex", "holders", "exright_tpex"])
        self.assertEqual(out["listed"], ["twse_quotes", "twse_margin", "holders", "exdiv_twse"])     # 上市的三大法人只有 FinMind 有，不會出現在圖裡
        self.assertEqual(out["compare"], ["twse_quotes", "tpex_quotes", "index"])

    def test_backtest_sources(self):
        out = self.run_js("""
        out.one = S.testKeys({ market: 'TWSE', uses: ['margin', 'fin'] }); out.all = S.testKeys({ uses: ['insti'] }); out.otc = S.testKeys({ market: 'TPEx', uses: ['insti', 'fin'] });""")
        self.assertEqual(out["one"], ["twse_quotes", "twse_margin", "ratio_twse", "rev_twse"])
        self.assertEqual(out["all"], ["twse_quotes", "tpex_quotes", "tpex_insti"])
        self.assertEqual(out["otc"], ["tpex_quotes", "tpex_insti", "ratio_tpex", "rev_tpex"])

    def test_every_source_has_an_official_name(self):
        """share.js 寫的每一個 key 都要在 fetcher 的來源清單裡，不然圖上會少寫來源"""
        text = (UI.parent / "share.js").read_text("utf-8")
        keys = set(re.findall(r"'((?:twse|tpex|exdiv|exright|sbl|ratio|rev)_\w+|holders|index)'", text))
        self.assertGreater(len(keys), 12)
        self.assertEqual(sorted(keys - set(ALL)), [])

    def test_credit_follows_the_licence(self):
        out = self.run_js("""
        out.text = S.credit(META, ['twse_quotes', 'twse_margin', 'tpex_quotes'], '2026');
        try { S.credit([], ['twse_quotes'], '2026'); out.missing = 'made'; } catch (e) { out.missing = 'refused'; }""")
        first, licence = out["text"]
        self.assertEqual(first, "資料來源：臺灣證券交易所 2026［盤後資訊 > 個股日成交資訊、融資融券與可借券賣出額度 > 融資融券餘額］；證券櫃檯買賣中心 2026［上櫃股票行情］。")
        self.assertEqual(licence, "此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。政府資料開放授權條款：https://data.gov.tw/license")
        self.assertEqual(out["missing"], "refused")       # 寫不出來源就不做圖

    def test_same_view(self):
        out = self.run_js("""
        const t = Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
        out.same = S.sameView(t, t[50], t[120]); out.older = S.sameView(t, '2001-01-01', t[120]); out.gone = S.sameView(t, '2001-01-01', '2003-01-01'); out.few = S.sameView(t.slice(0, 30), '2001-01-01', '2003-01-01');""")
        self.assertEqual(out, {"same": [50, 120], "older": [0, 120], "gone": [80, 199], "few": [0, 29]})

    def test_backtest_card_never_shows_return_alone(self):
        out = self.run_js("""
        const r = { settings: { universe: 'single', code: '2330', capital: 100 }, stocks: 1, dates: ['2026-01-05', '2026-01-06'], equity: [100, 130], bench: { name: '一直抱著台積電', equity: [null, 110] },
          stats: { totalReturn: 30, benchReturn: 10, maxDrawdown: -5, trades: 3, winRate: 66.7 } };
        out.one = S.testCard(r, { name: '均線交叉', stock: '台積電', universe: '單一股票' });
        out.many = S.testCard({ ...r, bench: null, settings: { universe: 'all', capital: 100 }, stocks: 1900, stats: { ...r.stats, benchReturn: null, winRate: null, trades: 500 } }, { name: '', universe: '全部股票' });""")
        one, many = out["one"], out["many"]
        self.assertEqual([t["value"] for t in one["tiles"]], ["+30.0%", "+10.0%", "-5.0%", "67%"])
        self.assertIn("2026-01-05 到 2026-01-06", one["period"])
        self.assertEqual([[v if v is None else round(v, 6) for v in line["values"]] for line in one["lines"]], [[0, 30], [None, 10]])
        self.assertEqual(one["warn"][0], "過去的結果不代表未來，也不是投資建議。")
        self.assertIn("只有 3 筆", one["warn"][1])
        self.assertEqual(one["file"], "2330_回測_2026-01-06_尋牛.png")
        self.assertEqual((many["title"], many["tiles"][1]["value"], many["tiles"][3]["value"], len(many["lines"])), ("我的策略", "—", "—", 1))
        self.assertIn("只有 2 個交易日", many["warn"][1])

    def test_company_logos_stay_out(self):
        """公司 logo 是各公司的商標，公開的圖不放"""
        self.assertNotRegex((UI / "shareView.js").read_text("utf-8"), r"logoUrl|logo\.js|img/logos")


if __name__ == "__main__":
    unittest.main()
