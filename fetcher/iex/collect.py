"""每天把 IEX 的歷史檔整理成小檔案存起來（us-data/）。

IEX 只留最近五個交易日的檔案，所以每次都問最近十天有哪幾天、我們缺哪幾天，缺的全部補上。
一天的原始檔有 4 到 10 GB：邊下載邊整理，不存原始檔。沒讀完整的一天不存，下次再抓。

    python -m fetcher.iex.collect            補齊缺的日子
    python -m fetcher.iex.collect --list     只列出 IEX 上有哪幾天、缺哪幾天

一天兩個檔案，存了就不再改：
    us-data/daily/2026/2026-12-24.csv.gz   有成交的每一檔：code,open,high,low,close,volume,amount,trades
    us-data/m30/2026/2026-12-24.csv.gz     IEX 成交值最大的 1000 檔，每 30 分鐘一根：code,slot,open,high,low,close,volume
"""
import datetime
import gzip
import io
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STORE = ROOT / "us-data"
SITE = "https://marketdata.iex.io/equities/pcaps/"
LOOK_BACK = 10               # 往前問幾天。五個交易日加上週末和連假
INTRADAY = 1000              # 30 分 K 只存 IEX 成交值最大的幾檔
FEWEST = 5000                # 正常一天有九千多檔成交。少這麼多，多半是檔案有問題
LIMIT = 1500                 # 一天最多抓幾秒
BUDGET = 3600                # 開始超過這麼久，就不再抓新的一天，先把抓到的存起來。剩下的下次補
TEST = re.compile(r"Z[A-Z]ZZT|Z(IEXT|EXIT|XIET|TEST|BZX|VV|TST)")      # 交易所測試用的代號


def iso(day: str) -> str:
    return f"{day[:4]}-{day[4:6]}-{day[6:]}"


def paths(day: str, store: Path = STORE) -> tuple[Path, Path]:
    return tuple(store / kind / day[:4] / f"{iso(day)}.csv.gz" for kind in ("daily", "m30"))


def url(day: str) -> str:
    return f"{SITE}{day[:4]}/{day[4:6]}/{day}_IEXTP1_TOPS1.6.pcap.gz"


def ask(day: str) -> int:
    """只問檔案在不在，不下載。200 有，404 沒有（休市，或超過五個交易日）"""
    for wait in (5, 30, 0):
        r = subprocess.run(["curl", "-sS", "-I", "-m", "30", "-o", "/dev/null", "-w", "%{http_code}", url(day)], capture_output=True, text=True)
        if r.stdout in ("200", "404"):
            break
        time.sleep(wait)
    return int(r.stdout or 0)


def offered(today: datetime.date, ask=ask) -> list[str]:
    """IEX 上現在有哪幾天。問不到，或一天都沒有，就是下載站有變動，要讓排程失敗才會有人知道。"""
    days = [f"{today - datetime.timedelta(days=i):%Y%m%d}" for i in range(LOOK_BACK, 0, -1)]
    codes = {d: ask(d) for d in days}
    odd = {d: c for d, c in codes.items() if c not in (200, 404)}
    if odd or 200 not in codes.values():
        raise SystemExit(f"IEX 下載站回應不正常：{odd or '最近十天都沒有檔案'}")
    return [d for d in days if codes[d] == 200]


def missing(days: list[str], store: Path = STORE) -> list[str]:
    return [d for d in days if not all(p.exists() for p in paths(d, store))]


def price(v) -> str:
    """tops.c 的價格是一萬分之一美元的整數"""
    return f"{int(v) / 1e4:.4f}".rstrip("0").rstrip(".")


def pack(header: str, rows) -> bytes:
    out = io.BytesIO()
    with gzip.GzipFile(fileobj=out, mode="wb", compresslevel=9, mtime=0) as f:     # 同樣的內容，存出來的檔案一模一樣
        f.write("\n".join([header, *rows, ""]).encode())
    return out.getvalue()


def shrink(tsv: str, bars: str, fewest: int = FEWEST) -> tuple[bytes, bytes, int]:
    """tops.c 的輸出 → 要存的兩個檔案。讀不完整或少太多就不收。"""
    head, names, *lines = tsv.splitlines()
    if "#complete=1 " not in head or " gaps=0 " not in head:
        raise ValueError(f"檔案沒讀完整：{head}")
    names = names.split("\t")
    rows = [dict(zip(names, x.split("\t"))) for x in lines]
    rows = sorted((r for r in rows if int(r["close"]) > 0 and not TEST.fullmatch(r["symbol"])), key=lambda r: r["symbol"])
    if len(rows) < fewest:
        raise ValueError(f"只有 {len(rows)} 檔成交，太少")
    daily = [",".join([r["symbol"], *(price(r[k]) for k in ("open", "high", "low", "close")), r["volume"], f"{float(r['amount']) / 1e4:.0f}", r["n"]]) for r in rows]
    top = {r["symbol"] for r in sorted(rows, key=lambda r: -float(r["amount"]))[:INTRADAY]}
    half = sorted((x for x in (b.split("\t") for b in bars.splitlines()) if x[0] in top), key=lambda x: (x[0], int(x[1])))
    m30 = [",".join([c, k, *(price(v) for v in ohlc), vol]) for c, k, *ohlc, vol in half]
    return pack("code,open,high,low,close,volume,amount,trades", daily), pack("code,slot,open,high,low,close,volume", m30), len(rows)


def fetch(day: str, tops: Path, work: Path) -> tuple[str, str]:
    """下載一天，直接餵給 tops，原始檔不落地"""
    bars = work / f"{day}.bars"
    r = subprocess.run(["bash", "-c", 'set -o pipefail; curl -sS --fail --connect-timeout 30 --speed-limit 100000 --speed-time 60 --max-time "$4" "$1" | gzip -dc | "$2" "$3"', "-", url(day), tops, bars, str(LIMIT)],
                       capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"結束代碼 {r.returncode}：{r.stderr.strip()[-300:]}")
    return r.stdout, bars.read_text(encoding="utf-8")


def main(argv: list[str]) -> None:
    days = offered(datetime.datetime.now(datetime.timezone.utc).date())
    todo = missing(days)
    print(f"IEX 有 {', '.join(map(iso, days))}；要補 {', '.join(map(iso, todo)) or '無'}", flush=True)
    if "--list" in argv or not todo:
        return
    failed, start = [], time.time()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        tops = work / "tops"
        subprocess.run(["gcc", "-O2", "-o", tops, Path(__file__).with_name("tops.c")], check=True)
        for day in todo:                               # 最舊的先抓，因為它最先消失
            for attempt in (1, 2):
                if time.time() - start > BUDGET:
                    break
                begin = time.time()
                try:
                    daily, m30, count = shrink(*fetch(day, tops, work))
                except (ValueError, RuntimeError) as e:
                    print(f"{iso(day)} 第 {attempt} 次沒成功：{e}", flush=True)
                    continue
                for path, data in zip(paths(day), (daily, m30)):
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(data)
                print(f"{iso(day)} 存好了：{count} 檔，日 K {len(daily):,} bytes，30 分 K {len(m30):,} bytes，{time.time() - begin:.0f} 秒", flush=True)
                break
            if missing([day]):
                failed.append(iso(day))
    if failed:
        raise SystemExit(f"沒存到：{', '.join(failed)}。下次會再抓。")


if __name__ == "__main__":
    main(sys.argv[1:])
