"""畫面和功能有沒有分開。改 UI 時如果這裡失敗，代表有東西寫錯地方了，說明在 docs/改UI指南.md。

  site/js/ui/       畫面：可以碰網頁，不能直接存檔、連網路或讀資料庫
  site/js/ 其他檔案  功能：計算、存檔、連線，不能碰網頁，也不能用 ui/ 裡的東西
  site/css/theme.css 顏色、字級、間距只寫在這裡
"""
import re
import unittest
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"
JS, CSS = SITE / "js", SITE / "css"

# 一定要碰網頁的功能檔案，和原因
EXEMPT = {
    "app.js": "舊入口，只有一行",
    "account.js": "載入會員程式庫要插一個 <script>",
    "strategy/pine/sandbox.js": "用看不見的 iframe 把別人寫的策略隔離起來",
    "strategy/pine/guest.js": "在那個隔離區裡執行，不屬於網頁",
}
PAGE = re.compile(
    r"\bdocument\b|\bwindow\b|\binnerHTML\b|\binsertAdjacentHTML\b|\bquerySelector|\bclassList\b|\bgetComputedStyle\b|\bgetContext\("
    r"|(?<![\w.])(?:alert|confirm|prompt)\("
    r"|</?(?:div|span|b|i|em|small|button|a|p|table|tr|td|th|li|ul|ol|svg|path|label|input|select|option|section|h[1-6])[\s>]")
STORE = re.compile(r"\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|(?<![\w.])fetch\(|\bXMLHttpRequest\b|\bgetClient\b|\.rpc\(|\bcreateClient\b")
COLOR = re.compile(r"#[0-9a-fA-F]{6}\b|(?<!\(')#[0-9a-fA-F]{3}\b(?![\w-])|\brgba?\(\s*\d")


def code(text, line_comments=True):
    text = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    return re.sub(r"(^|\s)//.*", r"\1", text) if line_comments else text


def find(pattern, path, line_comments=True):
    return [f"{path.relative_to(SITE)}:{i} {m.group(0)}" for i, line in enumerate(code(path.read_text("utf-8"), line_comments).splitlines(), 1) for m in pattern.finditer(line)]


def scripts():
    for p in sorted(JS.rglob("*.js")):
        rel = p.relative_to(JS).as_posix()
        yield rel, p, rel.startswith("ui/")


class LayerTest(unittest.TestCase):
    maxDiff = None

    def test_logic_never_touches_the_page(self):
        bad = [x for rel, p, ui in scripts() if not ui and rel not in EXEMPT for x in find(PAGE, p)]
        self.assertEqual(bad, [], "功能檔案碰了網頁，請把這段搬到 site/js/ui/")

    def test_logic_never_imports_ui(self):
        bad = [f"{rel} → {m}" for rel, p, ui in scripts() if not ui and rel != "app.js"
               for m in re.findall(r"""(?:from|import)\s*\(?\s*['"]([^'"]*\bui/[^'"]*)['"]""", p.read_text("utf-8"))]
        self.assertEqual(bad, [], "功能檔案用到了畫面檔案")

    def test_ui_never_touches_storage_or_network(self):
        bad = [x for _, p, ui in scripts() if ui for x in find(STORE, p)]
        self.assertEqual(bad, [], "畫面檔案直接存檔或連線了，請改用功能檔案裡的函式")

    def test_every_import_exists(self):
        bad = []
        for rel, p, _ in scripts():
            for m in re.findall(r"""(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]""", p.read_text("utf-8")):
                if not (p.parent / m).resolve().is_file():
                    bad.append(f"{rel} → {m}")
        self.assertEqual(bad, [])

    def test_colors_live_in_theme(self):
        # drawings.js 的顏色會跟著使用者畫的線存進帳號，不能改成變數
        bad = [x for rel, p, _ in scripts() if rel != "drawings.js" for x in find(COLOR, p)]
        bad += [x for p in sorted(CSS.glob("*.css")) if p.name != "theme.css" for x in find(COLOR, p, False)]
        self.assertEqual(bad, [], "色碼只能寫在 site/css/theme.css")

    def test_every_variable_is_defined(self):
        theme = (CSS / "theme.css").read_text("utf-8")
        defined = set(re.findall(r"(--[\w-]+)\s*:", theme)) | {"--c"}      # --c 是畫線工具列每顆按鈕自己的顏色
        used = {}
        for p in [*CSS.glob("*.css"), *JS.rglob("*.js")]:
            for name in re.findall(r"var\((--[\w-]+)[),/]|token\('(--[\w-]+)'\)", code(p.read_text("utf-8"), p.suffix == ".js")):
                used[name[0] or name[1]] = p.name
        self.assertEqual({k: v for k, v in used.items() if k not in defined}, {}, "用到了 theme.css 沒有的變數")


if __name__ == "__main__":
    unittest.main()
