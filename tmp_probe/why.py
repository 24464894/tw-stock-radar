import json
exec(open("tmp_probe/check.py").read().split("snap=")[0])
for code in "4419 1817 8482 3322 4949".split():
    px=[r for r in q("TaiwanStockPrice",code)]; ev={r["date"] for r in q("TaiwanStockDividendResult",code)}|{r["date"] for r in q("TaiwanStockCapitalReductionReferencePrice",code)}|{r["date"] for r in q("TaiwanStockSplitPrice",code)}
    print("==",code,len(px),px[0]["date"]); n={}; ex=[]; p=None; z=0
    for r in px:
        if r["close"]<=0: z+=1; gap=True; continue
        if p and not any(p["date"]<e<=r["date"] for e in ev):
            d=r["close"]-p["close"]; s=r["spread"]
            k=None
            if s==0 and abs(d)>1e-9: k="spread0"
            elif abs(d-s)>max(.011,p["close"]*.003): k="offref"
            if k: n.setdefault(r["date"][:4],{}).setdefault(k+("+aftergap" if z else ""),0); n[r["date"][:4]][k+("+aftergap" if z else "")]+=1; r["date"]>"2009" and ex.append((r["date"],p["date"],p["close"],r["close"],s,z))
        p=r; z=0
    print(n); print(ex[:6],ex[-8:])
