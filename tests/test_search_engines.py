"""給 Google 等搜尋引擎看的東西：正式網址、中英文互指、網站地圖、分享預覽、網站介紹。說明見 docs/改UI指南.md 的「讓搜尋引擎找得到」。"""
import re
import struct
import unittest
import xml.etree.ElementTree as ET

from english.build import HOME, SITE, Words, index_page

NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9", "x": "http://www.w3.org/1999/xhtml"}
PAIR = {"zh-Hant": HOME, "en": HOME + "en/", "x-default": HOME}


def head(html):
    return re.sub(r"<!--.*?-->|<script\b.*?</script>", "", html.split("</head>")[0], flags=re.S)


class SearchEngines(unittest.TestCase):
    def setUp(self):
        self.pages = {HOME: (SITE / "index.html").read_text("utf-8"), HOME + "en/": index_page(Words("index.html"))}

    def test_each_language_names_itself(self):
        for url, html in self.pages.items():
            h = head(html)
            self.assertEqual(re.findall(r'<link rel="canonical" href="([^"]+)"', h), [url])
            self.assertEqual(re.findall(r'<meta property="og:url" content="([^"]+)"', h), [url])
            self.assertEqual(dict(re.findall(r'hreflang="([^"]+)" href="([^"]+)"', h)), PAIR)

    def test_not_hidden_from_search(self):
        for url, html in self.pages.items():
            self.assertNotRegex(head(html), r"(?i)noindex|nofollow|http-equiv=.refresh", url)
            self.assertRegex(head(html), r'<title>[^<]*TradeNiu')

    def test_sitemap_lists_the_same_pages(self):
        root = ET.parse(SITE / "sitemap.xml").getroot()
        self.assertEqual([u.findtext("s:loc", namespaces=NS) for u in root.findall("s:url", NS)], list(self.pages))
        for u in root.findall("s:url", NS):
            self.assertEqual({a.get("hreflang"): a.get("href") for a in u.findall("x:link", NS)}, PAIR)

    def test_share_picture(self):
        for html in self.pages.values():
            url = re.search(r'<meta property="og:image" content="([^"]+)"', html)[1]
            self.assertTrue(url.startswith(HOME))
            png = (SITE / url[len(HOME):]).read_bytes()
            self.assertEqual(struct.unpack(">II", png[16:24]), tuple(int(re.search(rf'og:image:{k}" content="(\d+)"', html)[1]) for k in ("width", "height")))

    def test_intro_is_in_the_page_itself(self):
        """Google 每個檔案最多讀 2MB，snapshot.json 比較大，所以介紹要直接寫在網頁裡"""
        for html in self.pages.values():
            intro = re.search(r'<section id="site-intro".*?</section>', html, re.S)[0]
            self.assertIn("TradeNiu", intro)
            self.assertGreaterEqual(len(re.findall(r'<a href="#/\w+"', intro)), 5)

    def test_crawlers_stay_on_the_page(self):
        pattern = re.search(r"!/([\w|]+)/i\.test\(navigator\.userAgent\)", self.pages[HOME])[1]
        for ua in ("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Mozilla/5.0 (compatible; Google-InspectionTool/1.0)", "Mozilla/5.0 (compatible; bingbot/2.0)", "facebookexternalhit/1.1"):
            self.assertRegex(ua, re.compile(pattern, re.I))
        for ua in ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"):
            self.assertNotRegex(ua, re.compile(pattern, re.I))


if __name__ == "__main__":
    unittest.main()
