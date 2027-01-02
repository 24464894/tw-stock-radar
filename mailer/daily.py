"""每晚自選日報的內容：數字由 daily.mjs 算（跟網站「我的今天」同一份程式），這裡排成信裡的一段。

誰要收、一人一天一封、寄出去，都在 send.py。這個檔案不連資料庫、不寄信，也不印任何東西。
"""

from __future__ import annotations

import html
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LINK, MUTED, RED, GREEN, LINE = "#1c62c4", "#66718a", "#c8283c", "#0b7a55", "#e4e8f0"     # 台股的習慣：紅漲綠跌


def compute(day: str, members: list[dict]) -> dict[str, dict]:
    """{ref: 日報}。自選沒有台股的不在裡面。失敗就丟 RuntimeError，不帶任何內容"""
    env = {k: os.environ[k] for k in ("PATH", "HOME") if k in os.environ}      # 寄信密碼和金鑰不傳進去
    res = subprocess.run(["node", str(ROOT / "mailer/daily.mjs")], input=json.dumps({"date": day, "members": members}),
                         capture_output=True, text=True, timeout=300, env=env)
    if res.returncode:
        raise RuntimeError          # 不看 stderr，裡面可能有會員的自選
    return {r["ref"]: r["report"] for r in json.loads(res.stdout) if r["report"]}


def md(d: str) -> str:
    return f"{int(d[5:7])}/{int(d[8:10])}"


def price(v) -> str:
    return "—" if v is None else f"{v:,.2f}".rstrip("0").rstrip(".")


def pct(v) -> str:
    return "—" if v is None else f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v):.2f}%"


def _color(v) -> str:
    return RED if (v or 0) > 0 else GREEN if (v or 0) < 0 else MUTED


def headline(r: dict) -> str:
    return f"自選 {r['n']} 檔，{r['up']} 漲 {r['down']} 跌"


def section(r: dict, day: str, site: str) -> tuple[list[str], str]:
    """(純文字的每一行, HTML)。股票名稱、公告標題是別人寫的字，一律跳脫"""
    esc = html.escape
    who = lambda x: f"{x['code']} {x['name']}".strip()  # noqa: E731
    stock = lambda x: f"<a href='{esc(site)}#/chart/{esc(x['code'])}' style='color:#1b2333;text-decoration:none'><b>{esc(x['code'])}</b> {esc(x['name'])}</a>"  # noqa: E731
    rest = "、".join(s for s in (f"{r['flat']} 檔平盤" if r["flat"] else "", f"{r['quiet']} 檔沒有當天的漲跌" if r["quiet"] else "") if s)
    intro = (f"另外 {rest}。" if rest else "") + f"全市場 {r['market']['up']:,} 家上漲、{r['market']['down']:,} 家下跌。"
    ends = [(k, r[i]) for k, i in (("漲最多", "top"), ("跌最多", "bottom")) if r[i]]

    lines = [intro, *(f"{k}：{who(x)}　{pct(x['chg'])}" for k, x in ends), "", "■ 我的自選"]
    page = [f"<p style='margin:0 0 4px;color:#3d4964'>{esc(intro)}</p>"]
    if ends:
        page.append("<p style='margin:0 0 4px'>" + "".join(f"<span style='display:inline-block;margin-right:16px'>{k} {esc(who(x))} <b style='color:{_color(x['chg'])}'>{pct(x['chg'])}</b></span>" for k, x in ends) + "</p>")

    cells = []
    for x in r["rows"]:
        last = f"{md(x['stale'])} 的價格" if x["stale"] else pct(x["chg"])
        name = x["name"] or "沒有資料"
        lines.append(f"  {x['code']} {name}　{price(x['close'])}　{last}" + "".join(f"　[{t}]" for t in x["tags"]))
        tags = "".join(f" <span style='white-space:nowrap;color:#8a5a00;font-size:12px'>{esc(t)}</span>" for t in x["tags"])
        cells.append(f"<tr><td style='padding:8px 8px 8px 0;border-top:1px solid {LINE}'>{stock({**x, 'name': name})}{tags}</td>"
                     f"<td align='right' style='padding:8px 0;border-top:1px solid {LINE};white-space:nowrap'>{price(x['close'])}</td>"
                     f"<td align='right' width='84' style='padding:8px 0 8px 8px;border-top:1px solid {LINE};white-space:nowrap;color:{MUTED if x['stale'] else _color(x['chg'])}'>"
                     + (f"<span style='font-size:12px'>{last}</span>" if x["stale"] else f"<b>{last}</b>") + "</td></tr>")
    page.append(f"<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='border-collapse:collapse;margin:12px 0 0'>{''.join(cells)}</table>")

    def more(text: str) -> None:
        lines.append(f"  {text}")
        page.append(f"<p style='margin:6px 0 0;color:{MUTED};font-size:13px'>{esc(text)}</p>")

    if r["more"]:
        more(f"還有 {r['more']} 檔，到「我的今天」看。")
    if r["us"]:
        more(f"另外有 {r['us']} 檔美股，信裡不放美股的價格，到「我的今天」看。")

    def block(title: str, items: list[dict], left: int, where: str) -> None:
        if not items:
            return
        lines.extend(["", f"■ {title}", *(f"  {md(x['d'])} {who(x)}　{x['t']}" for x in items)])
        page.append(f"<h3 style='margin:20px 0 4px;font-size:15px'>{title}</h3>" + "".join(
            f"<div style='padding:8px 0;border-top:1px solid {LINE}'><span style='color:{MUTED}'>{md(x['d'])}</span> {stock(x)}<br>"
            f"<span style='color:#3d4964;overflow-wrap:anywhere'>{esc(x['t'])}</span></div>" for x in items))
        if left:
            more(f"還有 {left} {where}")

    block("公司公告", r["news"], r["moreNews"], "則，到「公告」頁勾「只看自選」。")
    block("接下來兩週", r["dates"], r["moreDates"], "個，到「行事曆」看。")
    return lines, "".join(page)
