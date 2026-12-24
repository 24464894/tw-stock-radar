"""每日盤後抓資料 (daily after-close fetch).

用法：
  python -m fetcher.fetch_daily                 # 抓最新一天，寫進 site/data
  python -m fetcher.fetch_daily --date 2026-12-23   # 官方檔案沒有日期欄位時，手動指定交易日
  python -m fetcher.fetch_daily --rebuild-only  # 不下載，只重算 snapshot.json

建議在台北時間 22:30 之後跑：行情約 14:30 後就有，但融資融券要到晚上才更新。
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import extras, parse
from .sources import LICENSE, SOURCES, download
from .store import Store

TAIPEI = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parent.parent

PARSERS = {
    "twse_quotes": parse.parse_twse_quotes,
    "tpex_quotes": parse.parse_tpex_quotes,
    "twse_margin": parse.parse_twse_margin,
    "tpex_margin": parse.parse_tpex_margin,
    "tpex_insti": parse.parse_tpex_insti,
}


def _dates_in(rows: list[dict]) -> set[str]:
    return {r["date"].isoformat() for r in rows if r.get("date")}


def run(data_dir: Path, date_arg: str | None, assume_today: bool) -> dict:
    store = Store(data_dir)
    status: dict[str, dict] = {}
    parsed: dict[str, list[dict]] = {}

    for key, src in SOURCES.items():
        try:
            rows = PARSERS[key](download(src["url"]))
            parsed[key] = rows
            status[key] = {"ok": True, "rows": len(rows)}
        except Exception as err:  # 單一來源失敗不影響其他來源
            status[key] = {"ok": False, "error": str(err)[:300]}
            print(f"[warn] {key}: {err}", file=sys.stderr)

    # 1) 決定交易日：優先用官方檔案裡的日期欄位
    found = set()
    for rows in parsed.values():
        found |= _dates_in(rows)
    if date_arg:
        day = date_arg
    elif found:
        day = max(found)
    elif assume_today:
        day = datetime.now(TAIPEI).date().isoformat()
    else:
        raise SystemExit("官方檔案裡沒有日期欄位，請用 --date YYYY-MM-DD 指定交易日，或加 --assume-today")
    print(f"交易日 (trading date): {day}")

    def usable(key: str, stale_check) -> bool:
        rows = parsed.get(key)
        if not rows:
            return False
        ds = _dates_in(rows)
        if ds:
            if day not in ds:
                status[key].update(skipped=f"檔案日期 {sorted(ds)[-1]} 不是 {day}")
                return False
            return True
        if stale_check(rows, day):
            status[key].update(skipped="看起來官方還沒更新 (跟上一個交易日相同)")
            return False
        return True

    # 2) 行情：檔案有日期就用檔案自己的日期。兩個市場更新時間不同，
    #    其中一邊比較慢時，仍要把它前一天的資料存起來，不然那天就永遠補不回來。
    for key, market in (("twse_quotes", "TWSE"), ("tpex_quotes", "TPEx")):
        own_dates = _dates_in(parsed.get(key, []))
        if own_dates or usable(key, store.looks_stale_quotes):
            own_day = max(own_dates) if own_dates else day
            for q in parsed[key]:
                if q.get("date") and q["date"].isoformat() != own_day:
                    continue
                store.put_bar(q, own_day, market)
            status[key]["date"] = own_day
            chg = [q["change"] for q in parsed[key] if q.get("change")]
            status[key]["change_up_down"] = [sum(c > 0 for c in chg), sum(c < 0 for c in chg)]

    # 3) 融資融券、三大法人 (只存有日 K 的股票)
    for key in ("twse_margin", "tpex_margin"):
        if usable(key, store.looks_stale_margin):
            for r in parsed[key]:
                if (store.daily / f"{r['code']}.json").exists() or r["code"] in store._cache:
                    store.put_margin(r, day)
            status[key]["date"] = day
    if usable("tpex_insti", lambda rows, d: False):
        for r in parsed["tpex_insti"]:
            if (store.daily / f"{r['code']}.json").exists() or r["code"] in store._cache:
                store.put_insti(r, day)
        status["tpex_insti"]["date"] = day

    # 4) 估值、集保大戶、月營收、除權息、處置股等第二批開放資料
    status.update(extras.run(store, download, datetime.now(TAIPEI).date()))

    store.save_all()
    return status


def write_outputs(data_dir: Path, status: dict | None, demo: bool = False) -> None:
    store = Store(data_dir)
    snapshot = store.build_snapshot()
    latest = max((s["date"] for s in snapshot), default=None)
    stocks = [{"code": s["code"], "name": s["name"], "market": s["market"]} for s in snapshot]
    (data_dir / "snapshot.json").write_text(
        json.dumps({"date": latest, "stocks": snapshot}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    (data_dir / "stocks.json").write_text(json.dumps(stocks, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    (data_dir / "market.json").write_text(
        json.dumps(store.build_market(), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    meta_path = data_dir / "meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    meta.update(
        {
            "demo": demo,
            "latest_trading_date": latest,
            "generated_at": datetime.now(TAIPEI).isoformat(timespec="seconds"),
            "stock_count": len(snapshot),
            "license": LICENSE,
            "sources": [{"key": k, "name": v["name"], "dataset": v["dataset"]} for k, v in (SOURCES | extras.SOURCES).items()],
            "coverage": {
                "twse_insti": False,
                "note": "上市股票的三大法人個股資料 (T86) 不在政府資料開放平臺上，第一版沒有抓。",
            },
        }
    )
    if status is not None:
        meta["last_run"] = status
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"snapshot: {len(snapshot)} 檔，最新交易日 {latest}")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="抓證交所、櫃買中心開放資料並產生網站用的 JSON")
    ap.add_argument("--data-dir", default=str(ROOT / "site" / "data"))
    ap.add_argument("--date", help="交易日 YYYY-MM-DD (官方檔案沒有日期欄位時使用)")
    ap.add_argument("--assume-today", action="store_true", help="找不到日期時用台北今天的日期")
    ap.add_argument("--rebuild-only", action="store_true", help="不下載，只重算 snapshot")
    ap.add_argument("--extras-only", action="store_true", help="只抓第二批開放資料 (extras.py)，不動行情")
    args = ap.parse_args(argv)
    data_dir = Path(args.data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    status = None
    if args.extras_only:
        store = Store(data_dir)
        meta_path = data_dir / "meta.json"
        status = json.loads(meta_path.read_text(encoding="utf-8")).get("last_run", {}) if meta_path.exists() else {}
        status.update(extras.run(store, download, datetime.now(TAIPEI).date()))
        store.save_all()
        print(json.dumps(status, ensure_ascii=False, indent=1))
    elif not args.rebuild_only:
        status = run(data_dir, args.date, args.assume_today)
        print(json.dumps(status, ensure_ascii=False, indent=1))
    write_outputs(data_dir, status)
    if status is not None and not any(s.get("ok") for s in status.values()):
        raise SystemExit("所有來源都下載失敗")


if __name__ == "__main__":
    main()
