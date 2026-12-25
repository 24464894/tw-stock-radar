"""把 IEX 整理出來的開高低收，跟全市場的收盤價比對。只印統計，不存對照用的資料。

對照用的是 DoltHub 上的公開資料庫 post-no-preference/stocks（全市場日 K，沒寫原始來源，所以只拿來核對，不放上網站）。
用法：python -m fetcher.iex.compare 20261223.tsv ...
"""
import json, statistics as S, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

API = "https://www.dolthub.com/api/v1alpha1/post-no-preference/stocks/master?q="
BIG = "AAPL MSFT NVDA AMZN GOOGL META TSLA AVGO TSM JPM V LLY XOM KO WMT SPY QQQ AMD NFLX INTC BRK.B".split()


def page(day, codes):
    names = ",".join("'" + c.replace("'", "''") + "'" for c in codes)
    q = f"select act_symbol,open,high,low,close,volume from ohlcv where date='{day}' and act_symbol in ({names})"
    for wait in (1, 3, 0):
        try:
            with urllib.request.urlopen(API + urllib.parse.quote(q), timeout=25) as r:
                j = json.load(r)
            if j["query_execution_status"] in ("Success", "RowLimit"):
                return j["rows"]
            print("  ", j["query_execution_message"][:200])
        except OSError as e:
            print("  retry:", e)
        time.sleep(wait)
    return []


def reference(day, codes):
    begin, codes = time.time(), sorted(codes)
    with ThreadPoolExecutor(4) as pool:
        got = pool.map(lambda i: page(day, codes[i:i + 250]), range(0, len(codes), 250))
        out = {x["act_symbol"]: [float(x[k]) if x[k] is not None else None for k in ("open", "high", "low", "close", "volume")] for rows in got for x in rows}
    print(f"  reference {day}: asked {len(codes)} got {len(out)} in {time.time() - begin:.0f}s")
    return out


def read(path):
    lines = Path(path).read_text().splitlines()
    names = lines[1].split("\t")
    rows = [dict(zip(names, l.split("\t"))) for l in lines[2:]]
    return {r["symbol"]: [int(r[k]) / 1e4 for k in ("open", "high", "low", "close")] + [int(r["volume"]), int(r["amount"]) / 1e4 if "." not in r["amount"] else float(r["amount"]) / 1e4] for r in rows if int(r["close"]) > 0}


def q(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(p * len(v)))]


def main(paths):
    prev = {}
    for path in sorted(paths):
        d = Path(path).stem
        day = f"{d[:4]}-{d[4:6]}-{d[6:]}"
        iex = read(path)
        order = sorted(iex, key=lambda s: -iex[s][5])[:3000]       # IEX 成交值最大的 3000 檔
        ref = reference(day, set(order) | set(BIG))
        print(f"DAY {day} iex_symbols={len(iex)} ref_symbols={len(ref)}")
        if not ref:
            continue
        both = [s for s in iex if s in ref and ref[s][3]]
        total = sum(ref[s][3] * ref[s][4] for s in both if ref[s][4])
        print(f"  share of dollar volume: {sum(iex[s][5] for s in both) / total * 100:.2f}%")
        order = sorted(both, key=lambda s: -(ref[s][3] * (ref[s][4] or 0)))
        for name, group in (("top100", order[:100]), ("top500", order[:500]), ("501-1000", order[500:1000]), ("1001-3000", order[1000:])):
            if not group:
                continue
            err = [abs(iex[s][3] / ref[s][3] - 1) * 100 for s in group]
            hl = [max(abs(iex[s][1] / ref[s][1] - 1), abs(iex[s][2] / ref[s][2] - 1)) * 100 for s in group if ref[s][1] and ref[s][2]]
            op = [abs(iex[s][0] / ref[s][0] - 1) * 100 for s in group if ref[s][0]]
            line = f"  {name:10} n={len(group)} close err% median={S.median(err):.3f} p90={q(err, .9):.3f} p99={q(err, .99):.3f} max={max(err):.2f} within0.1%={sum(e <= .1 for e in err) / len(err) * 100:.0f}% within0.5%={sum(e <= .5 for e in err) / len(err) * 100:.0f}% exact={sum(e < 1e-6 for e in err) / len(err) * 100:.0f}% | open median={S.median(op):.3f} p90={q(op, .9):.3f} | high/low median={S.median(hl):.3f} p90={q(hl, .9):.3f}"
            if prev:
                ch = [(iex[s][3] / prev["iex"][s][3] - 1, ref[s][3] / prev["ref"][s][3] - 1) for s in group if s in prev["iex"] and s in prev["ref"] and prev["ref"][s][3]]
                line += f" | day change: same sign={sum(a * b > 0 or abs(b) < 1e-4 for a, b in ch) / len(ch) * 100:.1f}% diff median={S.median(abs(a - b) * 100 for a, b in ch):.3f}pt p99={q([abs(a - b) * 100 for a, b in ch], .99):.2f}pt"
            print(line)
        worst = sorted(order[:1000], key=lambda s: -abs(iex[s][3] / ref[s][3] - 1))[:6]
        print("  worst in top1000:", ", ".join(f"{s} iex {iex[s][3]:.2f} vs {ref[s][3]:.2f}" for s in worst))
        print("  big:", "; ".join(f"{s} {iex[s][3]:.2f}/{ref[s][3]:.2f} vol {iex[s][4] / ref[s][4] * 100:.1f}%" for s in BIG if s in iex and s in ref and ref[s][4]))
        prev = {"iex": iex, "ref": ref}


if __name__ == "__main__":
    main(sys.argv[1:])
