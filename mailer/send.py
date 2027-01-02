"""每晚把符合的警示、自選日報寄給有打開寄信的會員。在 GitHub Actions 跑 (.github/workflows/alert-mail.yml)。

環境變數（前三個放 GitHub Secrets，沒設定就什麼都不做）：
  SMTP_USER      寄信帳號，例如網站專用的 Gmail
  SMTP_PASSWORD  應用程式密碼 (app password)，不是登入密碼
  MAIL_DB_KEY    在 Supabase 執行 select mailer.new_key(); 得到的金鑰
  SMTP_HOST / SMTP_PORT / MAIL_FROM   換寄信服務時才要設（GitHub Variables）
  MAIL_FROM_NAME / SITE_URL                    網站名字、網址改了才要設（GitHub Variables）

原則：
  * repo 和執行紀錄都是公開的。絕對不印信箱、名字、警示內容、金鑰，也不印例外訊息的內文。
  * 每封信先在資料庫登記再寄，所以重跑不會寄第二封。伺服器明確拒收才退回登記；
    連線斷掉、不知道有沒有寄出去時，寧可少寄一封。
  * 一個會員一晚最多一封：兩種都打開、當天也有警示符合，日報就放在警示信下面一起寄。
  * 警示信先寄。今天的額度不夠時，日報先停，沒輪到的明天排第一個 (mail_daily_claim)。
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import smtplib
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from pathlib import Path

from mailer import daily

ROOT = Path(__file__).resolve().parent.parent
SITE = os.environ.get("SITE_URL") or "https://24464894.github.io/tw-stock-radar/"
BRAND = "尋牛 TradeNiu"     # 信裡和寄件人的名字，用 GitHub Variables 的 MAIL_FROM_NAME 可以換
TAIPEI = timezone(timedelta(hours=8))
NOT_ADVICE = "這是盤後資料的整理，不是即時行情，也不是買賣建議。"
SOURCE = "資料來源：臺灣證券交易所、證券櫃檯買賣中心等政府開放資料"
MAX_BAD = 5          # 連續失敗幾封就停，免得一直撞
PAUSE = 1.0          # 每封之間停一下（秒）
SCAN = 900           # 一次最多花幾秒跑會員的策略。跑不完的下次再查，其他警示照寄


class Stop(Exception):
    """整個停下來。訊息是我們自己寫的，可以印。"""


class Missing(Stop):
    """資料庫沒有這個函式：那一份 SQL 還沒執行。"""


# ---------------------------------------------------------------- 資料庫


class Supabase:
    """只用公開的 publishable key 加上寄信金鑰，呼叫 mail_* 函式。"""

    def __init__(self, key: str):
        cfg = (ROOT / "site/js/config.js").read_text(encoding="utf-8")
        self.url = re.search(r"^export const SUPABASE_URL = '([^']+)'", cfg, re.M)[1]
        self.anon = re.search(r"^export const SUPABASE_ANON_KEY = '([^']+)'", cfg, re.M)[1]
        self.key = key

    def rpc(self, name: str, **args):
        req = urllib.request.Request(
            f"{self.url}/rest/v1/rpc/{name}", method="POST",
            data=json.dumps({"p_key": self.key, **args}).encode(),
            headers={"apikey": self.anon, "Authorization": f"Bearer {self.anon}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                body = res.read()
        except urllib.error.HTTPError as err:
            try:     # 只印資料庫的錯誤代碼（五個字），不印訊息內容
                code = str(json.loads(err.read()).get("code"))
            except (ValueError, AttributeError, OSError):
                code = ""
            code = f"，代碼 {code}" if re.fullmatch(r"[0-9A-Z]{5}|PGRST\d{3}", code) else ""
            hint = {401: "寄信金鑰不對", 403: "寄信金鑰不對", 404: "還沒執行警示寄信的 SQL"}.get(err.code, "請看 Supabase 的狀態")
            raise (Missing if err.code == 404 else Stop)(f"資料庫回應 {err.code}{code}：{hint}") from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise Stop("連不上資料庫（免費專案太久沒用會暫停，到 Supabase 按 Restore）") from None
        return json.loads(body) if body.strip() else None


# ---------------------------------------------------------------- 信的內容


def _link(page: str, token: str) -> str:
    return f"{SITE}#/{page}?t={token}"    # 代碼放在 # 後面，不會送到任何伺服器的紀錄裡


def _num(v: float) -> str:
    return f"{v:,.2f}".rstrip("0").rstrip(".")


def _md(d: str) -> str:
    return f"{int(d[5:7])}/{int(d[8:10])}"


def _html(blocks: list[str]) -> str:
    body = "".join(blocks)
    return ('<!doctype html><html lang="zh-Hant"><body style="margin:0;padding:20px;background:#f4f6fa;'
            "font-family:-apple-system,'Noto Sans TC','Microsoft JhengHei',sans-serif;color:#1b2333;line-height:1.6\">"
            f'<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;padding:22px 24px">{body}</div></body></html>')


def _message(to: str, subject: str, text: str, page: str, sender: tuple[str, str], off: str | None = None) -> EmailMessage:
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, formataddr(sender), to
    if off:              # 確認信不自己編號，讓 Gmail 產生：外面編的 @gmail.com 編號看起來像假的
        msg["Message-ID"] = make_msgid(domain=sender[1].rpartition("@")[2] or "localhost")
    msg["Date"] = datetime.now(TAIPEI)
    msg["Auto-Submitted"] = "auto-generated"
    if off:
        msg["List-Unsubscribe"] = f"<{off}>"
    msg.set_content(text)
    msg.add_alternative(page, subtype="html")
    return msg


def confirm_mail(to: str, token: str, sender, for_daily: bool = False) -> EmailMessage:
    """會員收到的第一封信，最容易被當成垃圾信：寫法像一般通知，網址直接看得到，不放按鈕。"""
    brand, url = sender[0], _link("daily-on" if for_daily else "mail-on", token)
    what, when, name = ("每晚自選日報", "每個交易日晚上會寄一封自選股的整理給你。", "日報") if for_daily else (
        "每晚寄信給我", "有警示符合的晚上才會寄信給你，一晚最多一封。", "警示")
    lines = [f"你在 {brand} 打開了「{what}」。", "請打開下面的網址，在網頁上按「開始收信」：", url, f"按過以後，{when}",
             f"如果你沒有打開過這個功能，不用理會這封信。沒有按「開始收信」，我們就不會寄{name}給你。"]
    page = _html([f"<p>{html.escape(x)}</p>" if x != url else
                  f"<p style='word-break:break-all'><a href='{url}' style='color:#1c62c4'>{url}</a></p>" for x in lines])
    return _message(to, f"{brand}：請確認要收{'自選日報' if for_daily else '警示信'}", "\n\n".join(lines) + "\n", page, sender)


def _credit(alerts: list[dict]) -> tuple[str, str] | None:
    """美股用到 IEX 的資料，條款規定要附這段文字和連結。文字在 site/js/us.js，不能改"""
    got = next((a["credit"] for a in alerts if a.get("credit")), None)
    if not got:
        return None
    say, link, url = got
    return f"{say}{link}: {url}", f"{html.escape(say)}<a href='{html.escape(url)}' style='color:#66718a'>{html.escape(link)}</a>"


def daily_mail(to: str, token: str, day: str, report: dict, sender) -> EmailMessage:
    """單獨一封自選日報"""
    off, title = _link("daily-off", token), f"{_md(day)} 自選日報"
    text, body = daily.section(report, day, SITE)
    lines = [f"{title}：{daily.headline(report)}", "", *text, "", f"打開「我的今天」：{SITE}#/today", "", NOT_ADVICE, SOURCE, "", f"不想再收到：{off}", ""]
    page = _html([f"<p style='margin:0;color:#66718a'>{title}</p><h2 style='margin:0 0 8px;font-size:19px'>{daily.headline(report)}</h2>", body,
                  f"<p style='margin:20px 0'><a href='{SITE}#/today' style='color:#1c62c4'>打開「我的今天」</a></p>",
                  f"<p style='color:#66718a;font-size:12px;border-top:1px solid #e4e8f0;padding-top:12px'>{NOT_ADVICE}<br>{SOURCE}<br>"
                  f"<a href='{off}' style='color:#66718a'>停止日報</a></p>"])
    return _message(to, f"{sender[0]}：{title}，{report['up']} 漲 {report['down']} 跌", "\n".join(lines), page, sender, off)


def digest_mail(to: str, token: str, day: str, alerts: list[dict], sender, extra: tuple[str, dict] | None = None) -> EmailMessage:
    """警示信。extra = (停止日報的代碼, 日報)：這個會員也要收日報，放在下面一起寄"""
    off, more = _link("mail-off", token), f"{SITE}#/alerts"
    lines, blocks = [f"{_md(day)} 收盤後，你設的警示有 {len(alerts)} 個符合：", ""], []
    for a in alerts:
        lines.append(f"■ {a['text']}")
        items = []
        for r in a["rows"]:
            s = f"{r['code']} {r['name']}".strip()
            if r["v"] is not None:
                s += f"　{a['label']} {_num(r['v'])}" if a["label"] else f"　{_num(r['v'])}"
            if r.get("t"):
                s += f"　{r['t']}"
            if r["d"] != day:
                s += f"（{_md(r['d'])}）"
            items.append(s)
        if a["more"]:
            items.append(f"還有 {a['more']} 檔，請到網站看")
        lines += [f"  {s}" for s in items] + [""]
        blocks.append(f"<div style='border-top:1px solid #e4e8f0;padding:12px 0'><b>{html.escape(a['text'])}</b>"
                      + "".join(f"<div style='color:#3d4964'>{html.escape(s)}</div>" for s in items) + "</div>")
    note = "這是盤後資料的整理，只說明你設的條件有沒有符合，不是買賣建議。"
    credit = _credit(alerts)
    both, tail, stop, subject = off, [], "停止寄信", ""
    if extra:
        text, body = daily.section(extra[1], day, SITE)
        no_daily, both, stop, subject = _link("daily-off", extra[0]), f"{off}&d={extra[0]}", "停止警示信", "，附自選日報"
        lines += ["────────", f"自選日報：{daily.headline(extra[1])}", "", *text, "", f"打開「我的今天」：{SITE}#/today"]
        tail = [f"<h2 style='margin:24px 0 8px;padding-top:20px;border-top:3px solid #e4e8f0;font-size:19px'>自選日報：{daily.headline(extra[1])}</h2>", body,
                f"<p style='margin:20px 0'><a href='{SITE}#/today' style='color:#1c62c4'>打開「我的今天」</a></p>"]
    lines += [f"看全部警示：{more}", "", note, SOURCE, *([credit[0]] if credit else []), "", *([f"不想再收到日報：{no_daily}", f"不想再收到警示信：{off}"] if extra else [f"不想再收到：{off}"]), ""]
    page = _html([f"<h2 style='margin:0 0 12px;font-size:19px'>{html.escape(lines[0].rstrip('：'))}</h2>", *blocks,
                  f"<p><a href='{more}' style='color:#1c62c4'>看全部警示</a></p>", *tail,
                  f"<p style='color:#66718a;font-size:12px;border-top:1px solid #e4e8f0;padding-top:12px'>{note}<br>{SOURCE}<br>{credit[1] + '<br>' if credit else ''}"
                  + (f"<a href='{no_daily}' style='color:#66718a'>停止日報</a>　" if extra else "")
                  + f"<a href='{off}' style='color:#66718a'>{stop}</a></p>"])
    return _message(to, f"{sender[0]}：{_md(day)} 有 {len(alerts)} 個警示符合{subject}", "\n".join(lines), page, sender, both)


# ---------------------------------------------------------------- 流程


def evaluate(day: str, members: list[dict], until: float | None = None) -> dict[str, dict]:
    """until：到幾點（epoch 秒）就不再開新的策略，沒查到的下次再查"""
    until = until or time.time() + SCAN
    # 只給它找得到 node 和 docker 的設定，寄信密碼和金鑰都不傳進去
    env = {k: os.environ[k] for k in ("PATH", "HOME", "DOCKER_HOST") if k in os.environ}
    res = subprocess.run(["node", str(ROOT / "mailer/evaluate.mjs")], input=json.dumps({"date": day, "members": members, "until": until * 1000}),
                         capture_output=True, text=True, timeout=max(0, until - time.time()) + 300, env=env)
    if res.returncode:
        raise Stop("計算警示時出錯")          # 不印 stderr，裡面可能有會員的警示內容
    return {r["ref"]: r for r in json.loads(res.stdout)}


def connect(host: str, port: int, user: str, password: str) -> smtplib.SMTP:
    ctx = ssl.create_default_context()
    try:
        if port == 465:
            smtp = smtplib.SMTP_SSL(host, port, timeout=60, context=ctx)
        else:
            smtp = smtplib.SMTP(host, port, timeout=60)
            smtp.starttls(context=ctx)
    except (smtplib.SMTPException, OSError):
        raise Stop("連不上寄信伺服器") from None
    try:
        smtp.login(user, password)
    except (smtplib.SMTPException, OSError):
        raise Stop("寄信帳號或應用程式密碼不對") from None
    return smtp


def alive(smtp, open_smtp):
    """跑會員的策略可能要好幾分鐘，寄信伺服器會先斷線。斷了才寄會變成「不知道有沒有寄出去」，所以先確認，斷了就重連"""
    try:
        if smtp.noop()[0] == 250:
            return smtp
    except (smtplib.SMTPException, OSError):
        pass
    return open_smtp()


class Daily:
    """今天要收自選日報的會員。這裡出任何錯都不能擋住警示信，所以先記在 error，警示寄完才說。"""

    def __init__(self, db, day: str, compute):
        self.db, self.day, self.compute = db, day, compute
        self.due, self.reports = {}, {}
        self.load()

    def load(self) -> None:
        self.error = None
        try:
            self.due = {m["ref"]: m for m in self.db.rpc("mail_daily_due", p_date=self.day, p_limit=1000)}
            todo = [{k: m[k] for k in ("ref", "codes", "state")} for m in self.due.values() if m["kind"] == "daily" and m["ref"] not in self.reports]
            if todo:
                self.reports.update(self.compute(self.day, todo))
        except Missing:          # 還沒執行 012_daily_mail.sql：當作沒有這個功能
            self.due = {}
        except Stop as err:
            self.due, self.error = {}, str(err)
        except (RuntimeError, subprocess.SubprocessError, ValueError, KeyError, TypeError):      # 不帶內文，裡面可能有會員的自選
            self.due, self.error = {}, "計算自選日報時出錯"

    def claim(self, ref: str, kind: str) -> str:
        return self.db.rpc("mail_daily_claim", p_ref=ref, p_date=self.day, p_kind=kind, p_state=self.reports[ref]["state"] if kind != "confirm" else {})

    def join(self, ref: str) -> tuple[str, dict] | None:
        """這個會員的警示信要不要附日報。要的話先登記，晚一點就不會再單獨寄一封"""
        m, r = self.due.get(ref), self.reports.get(ref)
        if not m or not r or m["kind"] != "daily":
            return None
        try:
            return (m["token"], r) if self.claim(ref, "with") == "ok" else None
        except Stop:             # 警示已經登記了，一定要寄出去
            return None


def run(db, open_smtp, sender: tuple[str, str], day: str, pause: float = PAUSE, evaluate=evaluate, compute=daily.compute) -> dict:
    """回傳各種數量。只給測試用，不要印出來。"""
    n = {"sent": 0, "confirm": 0, "quiet": 0, "refused": 0, "unknown": 0, "capped": 0}
    smtp, tried, bad = open_smtp(), set(), 0       # 先登入，密碼錯的話一封都還沒登記
    until = time.time() + SCAN

    def post(msg: EmailMessage, count: str, undo: list[str], ref: str) -> None:
        """寄一封已經登記好的信。undo：明確沒收的話，要退回哪幾種登記"""
        nonlocal smtp, bad
        try:
            smtp.send_message(msg)
            n[count] += 1
            bad = 0
        except (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError):   # 明確沒收
            for name in undo:
                db.rpc(name, p_ref=ref)
            n["refused"] += 1
            bad += 1
            try:
                smtp.rset()
            except (smtplib.SMTPException, OSError):
                smtp = open_smtp()
        except (smtplib.SMTPException, OSError):        # 不知道有沒有寄出去：不重寄
            n["unknown"] += 1
            bad += 1
            smtp = open_smtp()
        if bad >= MAX_BAD:
            raise Stop("寄信伺服器連續拒收，先停下來（可能是今天的額度用完了）")
        time.sleep(pause)

    try:
        extra = Daily(db, day, compute)
        # 先寄警示信
        while batch := [m for m in db.rpc("mail_due", p_date=day, p_limit=100) if m["ref"] not in tried]:
            tried.update(m["ref"] for m in batch)
            digests = [m for m in batch if m["kind"] == "digest"]
            result = evaluate(day, [{**{k: m[k] for k in ("ref", "items", "codes", "state")}, "strategies": m.get("strategies")} for m in digests], until) if digests else {}
            if digests:
                smtp = alive(smtp, open_smtp)
            for m in batch:
                r = result.get(m["ref"], {"state": {}, "alerts": []})
                kind = "confirm" if m["kind"] == "confirm" else "digest" if r["alerts"] else "quiet"
                claim = db.rpc("mail_claim", p_ref=m["ref"], p_date=day, p_kind=kind, p_state=r["state"])
                if claim == "cap":
                    n["capped"] = 1
                    return n
                if claim != "ok":
                    continue
                if kind == "quiet":
                    n["quiet"] += 1
                elif kind == "confirm":
                    post(confirm_mail(m["email"], m["token"], sender), "confirm", ["mail_release"], m["ref"])
                else:
                    more = extra.join(m["ref"])
                    post(digest_mail(m["email"], m["token"], day, r["alerts"], sender, more), "sent", ["mail_release"] + ["mail_daily_release"] * bool(more), m["ref"])
        # 再寄日報。重新問一次：跟警示一起寄掉的、剛剛才關掉的不在裡面
        extra.load()
        if extra.due:
            smtp = alive(smtp, open_smtp)
        for ref, m in extra.due.items():
            report = extra.reports.get(ref)
            if m["kind"] == "daily" and not report:      # 自選是空的
                continue
            claim = extra.claim(ref, "confirm" if m["kind"] == "confirm" else "alone")
            if claim == "cap":
                n["capped"] = 1
                break
            if claim == "ok":
                msg = confirm_mail(m["email"], m["token"], sender, True) if m["kind"] == "confirm" else daily_mail(m["email"], m["token"], day, report, sender)
                post(msg, "confirm" if m["kind"] == "confirm" else "sent", ["mail_daily_release"], ref)
        if extra.error:
            raise Stop(extra.error)
        return n
    finally:
        try:
            smtp.quit()
        except (smtplib.SMTPException, OSError):
            pass


def is_fresh(day: str, today: date) -> bool:
    """只寄當天的資料（排程晚了、過了午夜也算）。放假那天重跑不會拿舊資料寄信。"""
    return date.fromisoformat(day) >= today - timedelta(days=1)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只檢查金鑰和寄信帳號能不能用，不寄信")
    args = ap.parse_args(argv)
    env = {k: (os.environ.get(k) or "").strip() for k in (
        "SMTP_USER", "SMTP_PASSWORD", "MAIL_DB_KEY", "SMTP_HOST", "SMTP_PORT", "MAIL_FROM", "MAIL_FROM_NAME")}
    missing = [k for k in ("SMTP_USER", "SMTP_PASSWORD", "MAIL_DB_KEY") if not env[k]]
    if missing:
        print("還沒設定寄信，略過。缺：" + "、".join(missing))
        return 1 if args.check else 0
    sender = (env["MAIL_FROM_NAME"] or BRAND, env["MAIL_FROM"] or env["SMTP_USER"])
    host = env["SMTP_HOST"] or "smtp.gmail.com"
    # Google 顯示的應用程式密碼中間有空格，貼上時常會一起貼到
    password = env["SMTP_PASSWORD"].replace(" ", "") if host == "smtp.gmail.com" else env["SMTP_PASSWORD"]
    opener = lambda: connect(host, int(env["SMTP_PORT"] or 465), env["SMTP_USER"], password)  # noqa: E731
    db = Supabase(env["MAIL_DB_KEY"])
    day = json.loads((ROOT / "site/data/meta.json").read_text(encoding="utf-8"))["latest_trading_date"]
    try:
        if args.check:
            bad = 0      # 兩邊各查各的，一次就知道缺什麼
            for name, test in (("資料庫", lambda: db.rpc("mail_due", p_date=day, p_limit=1)), ("寄信帳號", lambda: opener().quit())):
                try:
                    test()
                    print(f"{name}：可以用")
                except Stop as err:
                    bad = 1
                    print(f"{name}：不行。{err}")
            try:
                db.rpc("mail_daily_due", p_date=day, p_limit=1)
                print("自選日報：可以用")
            except Missing:
                print("自選日報：還沒執行 012_daily_mail.sql，先略過")
            except Stop:
                pass          # 上面已經說過資料庫怎麼了
            print("只檢查，沒有寄出任何信")
            return bad
        if not is_fresh(day, datetime.now(TAIPEI).date()):
            print("今天沒有新的交易日資料，不寄信")
            return 0
        n = run(db, opener, sender, day)
    except Stop as err:
        print(f"停止：{err}")
        return 1
    except Exception as err:  # noqa: BLE001  只印種類，訊息裡可能有信箱
        print(f"停止：沒預料到的錯誤 {type(err).__name__}")
        return 1
    # 只說有沒有，不說幾封、寄給誰
    print("完成" + ("，有寄出信" if n["sent"] or n["confirm"] else "，這次沒有寄出信") + ("，今天的寄信上限到了，剩下的明天再處理" if n["capped"] else "")
          + ("，有信沒寄成功" if n["refused"] or n["unknown"] else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
