"""公司 logo：清單、圖檔和來源紀錄對得起來，網址和 ETF 發行公司認得出來，抓的時候聽 robots.txt 的話。"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from fetcher.logos.targets import OTHERS, issuer, parse_sites, site_url

ROOT = Path(__file__).resolve().parents[1]
SITE, HERE = ROOT / "site", ROOT / "fetcher/logos"
DOC = json.loads((SITE / "data/logos.json").read_text("utf-8"))
FILES = {p.stem: p for p in (SITE / "img/logos").glob("*.webp")}


def node(code):
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, check=True).stdout)


class LogoFilesTest(unittest.TestCase):
    def test_list_and_files_match(self):
        used = set(DOC["own"]) | set(DOC["same"].values()) | set(DOC["etf"].values())
        self.assertEqual(sorted(used - set(FILES)), [], "清單裡有、圖檔沒有。重跑 python -m fetcher.logos.make")
        self.assertEqual(sorted(set(FILES) - used), [], "圖檔沒有人用。重跑 python -m fetcher.logos.make")

    def test_files_are_small_images(self):
        for name, p in FILES.items():
            head = p.read_bytes()[:12]
            self.assertTrue(head[:4] == b"RIFF" and head[8:] == b"WEBP", name)
            self.assertLess(p.stat().st_size, 12_000, name)
        self.assertLess(sum(p.stat().st_size for p in FILES.values()), 12_000_000, "logo 加起來太大，網站會變慢")

    def test_every_logo_has_a_source(self):
        """公司要我們拿掉時，查得到是哪一張、從哪一頁來的"""
        logos = json.loads((HERE / "sources.json").read_text("utf-8"))["logos"]
        self.assertEqual(sorted(logos), sorted(FILES))
        for name, s in logos.items():
            self.assertRegex(s["page"], r"^https?://", name)

    def test_removed_companies_stay_removed(self):
        skip = json.loads((HERE / "review.json").read_text("utf-8"))["skip"]
        self.assertEqual(sorted({k.removeprefix("us-") for k in skip} & set(FILES)), [])


class TargetsTest(unittest.TestCase):
    def test_messy_addresses(self):
        for text, want in {"www.acc.com.tw": "https://www.acc.com.tw/", "WWW.FOPCO.COM.TW": "https://www.fopco.com.tw/", "https://www.morn-sun.com.tw/　": "https://www.morn-sun.com.tw/",
                           "http:/www.a.com/x": "http://www.a.com/x", "ｗｗｗ.a.com.tw": "https://www.a.com.tw/", "https://b.com/index.php?lang=cht": "https://b.com/index.php?lang=cht",
                           "－": None, "": None, "ir@a.com": None}.items():
            self.assertEqual(site_url(text), want, text)

    def test_reads_official_file(self):
        got = parse_sites("出表日期,公司代號,公司簡稱,網址\n1151229,1101,台泥,https://www.tccgroupholdings.com/tw/\n1151229,1102,亞泥,www.acc.com.tw\n1151229,9999,沒有,無\n")
        self.assertEqual({k: (v["url"], v["bare"]) for k, v in got.items()}, {"1101": ("https://www.tccgroupholdings.com/tw/", False), "1102": ("https://www.acc.com.tw/", True)})

    def test_etf_issuer(self):
        for name, want in {"主動國泰動能高息": "國泰", "元大台灣50": "元大", "期元大S&P黃金": "元大", "期街口布蘭特正2": "街口", "華南永昌優選50": "華南永昌", "FT臺灣Smart": "FT", "沒聽過的50": None}.items():
            self.assertEqual(issuer(name), want, name)

    def test_every_known_etf_has_an_issuer(self):
        etfs = [s["name"] for s in json.loads((SITE / "data/stocks.json").read_text("utf-8")) if s["code"].startswith("00")]
        self.assertGreater(sum(issuer(n) is not None for n in etfs), len(etfs) * 0.95)
        self.assertTrue(set(DOC["etf"]) <= set(OTHERS["etf"]))


@unittest.skipUnless(shutil.which("node"), "node not installed")
class LogoJsTest(unittest.TestCase):
    def test_which_file(self):
        got = node(f"""const m = await import('{(SITE / "js/logos.js").as_uri()}');
          const ask = () => ['2330', '1101', '00400A', '009818', '0050', 'TSM', 'NVDA', 'XX'].map(m.logoUrl);
          const none = ask(), stocks = [{{ code: '00400A', name: '主動國泰動能高息' }}, {{ code: '009818', name: 'HN NASDAQ', zh: '華南永昌NASDAQxT' }}, {{ code: '0050', name: '沒聽過的50' }}, {{ code: '1101', name: '國泰' }}];
          m.setLogos({{ own: ['2330', 'NVDA'], same: {{ TSM: '2330' }}, etf: {{ 國泰: 'etf-1', 華南: 'etf-9', 華南永昌: 'etf-2' }}, before: ['主動', '期'] }}, stocks);
          const some = ask(); m.setLogos(null, stocks); console.log(JSON.stringify([none, some, ask()]));""")
        u = "img/logos/{}.webp".format
        self.assertEqual(got[1], [u("2330"), None, u("etf-1"), u("etf-2"), None, u("2330"), u("NVDA"), None])
        self.assertEqual([got[0], got[2]], [[None] * 8] * 2)

    def test_robots(self):
        cases = [["", "/", True], ["User-agent: *\nDisallow: /", "/", False], ["User-agent: *\nDisallow: /admin", "/", True], ["User-agent: *\nDisallow: /\nAllow: /img/", "/img/logo.png", True],
                 ["User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /", "/", True], ["User-agent: tradeniu\nDisallow: /\n\nUser-agent: *\nAllow: /", "/", False],
                 ["User-agent: *\nDisallow: /*.png$", "/a/b.png", False], ["User-agent: *\nDisallow: /*.png$", "/a/b.png?x", True], ["User-agent: *\nDisallow:", "/", True], ["User-agent: a\nUser-agent: *\nDisallow: /x", "/x", False]]
        got = node(f"const m = await import('{(HERE / 'robots.mjs').as_uri()}'); console.log(JSON.stringify({json.dumps(cases)}.map(c => m.mayFetch(c[0], c[1]))));")
        self.assertEqual(got, [c[2] for c in cases])


if __name__ == "__main__":
    unittest.main()
