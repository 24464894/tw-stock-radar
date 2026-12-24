# 暫時的：故意改壞（或大改外觀），看測試抓不抓得到。
import re, sys
from pathlib import Path
UI = Path("site/js/ui"); CSS = Path("site/css")
def sub(f, a, b):
    p = Path(f); s = p.read_text("utf-8"); assert a in s, (f, a); p.write_text(s.replace(a, b, 1), "utf-8")
def restyle():   # 大改版：配色、字級、間距、圓角、選單位置、class 名稱、按鈕文字都換掉。應該全部通過
    t = CSS / "theme.css"; s = t.read_text("utf-8")
    s = s.replace("255, 176, 32;", "120, 220, 90;").replace("#070b14", "#f7f7f2").replace("--text: #e8edf7", "--text: #111111").replace("14, 21, 39;", "255, 255, 255;")
    s = re.sub(r"(--fs-\d+: )(\d+)px", lambda m: f"{m[1]}{int(m[2]) + 1}px", s); s = re.sub(r"(--gap-\d+: )(\d+)px", lambda m: f"{m[1]}{int(m[2]) + 3}px", s); t.write_text(s, "utf-8")
    names = {"chip-btn": "pill-x", "ov-card": "panel-a", "page-head": "head-z", "side-act": "acts", "table-wrap": "tw", "seg-btn": "tabb"}
    words = {"開始回測": "跑看看", "開始選股": "篩選", "儲存條件": "收藏", "送出委託": "下單去", "儲存": "存檔", "登入": "進入", "比較": "對照"}
    for p in [*UI.rglob("*.js"), *CSS.glob("*.css")]:
        s = p.read_text("utf-8")
        for a, b in names.items(): s = re.sub(rf"(?<![\w-]){a}(?![\w-])", b, s)
        if p.suffix == ".js":
            for a, b in words.items(): s = s.replace(f">{a}</", f">{b}</")
        p.write_text(s, "utf-8")
    with (CSS / "style.css").open("a", encoding="utf-8") as f: f.write("\n.app { grid-template-columns: 1fr; } .chart-view { grid-template-columns: 300px 1fr; } .chart-view .sidebar { order: -1; } .ov-grid { grid-template-columns: 1fr 1fr; }\n")
    i = Path("site/index.html"); s = i.read_text("utf-8"); s = s.replace('<aside class="sidebar">', '<aside class="sidebar" style="border:3px solid">'); i.write_text(s, "utf-8")
M = {
 "restyle": restyle,
 "alert-field-name": lambda: sub(UI / "alertsView.js", 'input name="value"', 'input name="price"'),
 "drawing-not-saved": lambda: sub(UI / "workbenchView.js", "wb.desk.saveShapes(this.code, shapes);", ""),
 "order-button-dead": lambda: sub(UI / "paperView.js", "  f.onsubmit = e => {", "  f.onsubmitx = e => {"),
 "screener-run-dead": lambda: sub(UI / "screenerView.js", 'id="run" data-hook="screen-run"', 'id="run2" data-hook="screen-run"'),
 "backtest-wrong-setting": lambda: sub(UI / "strategy/runPanel.js", 'id="s-code" data-hook="set-code"', 'id="s-codes" data-hook="set-code"'),
 "hidden-tools-on-phone": lambda: (CSS / "workbench.css").open("a", encoding="utf-8").write("\n@media (max-width:760px){.chart-toolbar{display:none}}\n"),
}
M[sys.argv[1]]()
