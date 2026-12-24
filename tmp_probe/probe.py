import json, urllib.request, urllib.parse, time
def q(ds, code, start="1990-01-01"):
    u="https://api.finmindtrade.com/api/v4/data?"+urllib.parse.urlencode(dict(dataset=ds,data_id=code,start_date=start))
    for k in range(3):
        try:
            with urllib.request.urlopen(u,timeout=60) as r: return json.load(r)["data"]
        except Exception as e: err=e; time.sleep(2)
    print("  ERR",ds,code,err, getattr(err,'read',lambda:b'')()[:200]); return []
for code in "2330 2317 2603 2327 0050 1301 6488 8070 6531 2882 2409 2303 00632R 5483 2498 00646".split():
    px=[r for r in q("TaiwanStockPrice",code) if r["close"]>0]
    div=q("TaiwanStockDividendResult",code); red=q("TaiwanStockCapitalReductionReferencePrice",code); sp=q("TaiwanStockSplitPrice",code); par=q("TaiwanStockParValueChange",code)
    ev={}
    for r in div: ev.setdefault(r["date"],[]).append(("D"+str(r["stock_or_cache_dividend"]),r["before_price"],r["after_price"],r["stock_and_cache_dividend"]))
    for r in red: ev.setdefault(r["date"],[]).append(("R",r["ClosingPriceonTheLastTradingDay"],r["PostReductionReferencePrice"],r["OpeningReferencePrice"],r["ExrightReferencePrice"]))
    for r in sp: ev.setdefault(r["date"],[]).append(("S",r["before_price"],r["after_price"],r["type"]))
    for r in par: ev.setdefault(r["date"],[]).append(("P",r["before_close"],r["after_ref_close"]))
    print("==",code,len(px),px[0]["date"],px[-1]["date"],"div",len(div),div and div[0]["date"],"red",len(red),"split",len(sp),"par",len(par))
    dates=[r["date"] for r in px]; idx={d:i for i,d in enumerate(dates)}
    offday=[d for d in ev if d not in idx]; print("  events off trading day",offday[:8])
    kinds={}; bad=[]
    for d,l in ev.items():
        if d not in idx or idx[d]==0: continue
        i=idx[d]; p=px[i-1]["close"]; s=px[i]["spread"]; c=px[i]["close"]
        k=("spread0" if s==0 else "vsRef" if abs(c-s-l[0][2])<=0.02*l[0][2]+.01 and abs(c-s-p)>1e-6 else "vsPrev" if abs(c-s-p)<1e-6 else "other")
        kinds[k]=kinds.get(k,0)+1
        if abs(l[0][1]/p-1)>.003 or len(l)>1 or l[0][0] in "RSP" or k=="other": bad.append((d,"prev",p,"close",c,"spr",s,l))
    print("  spread on event day",kinds); 
    for b in bad[:12]: print("   ev",b)
    un=[];big=[]
    for i in range(1,len(px)):
        d=dates[i]; p=px[i-1]["close"]; s=px[i]["spread"]; c=px[i]["close"]
        if any(dates[i-1]<e<=d for e in ev): continue
        if s==0 and c!=p: un.append((d,p,c,round(c/p-1,3)))
        elif abs(c-s-p)>0.011: big.append((d,p,c,s))
        elif abs(c/p-1)>.105: big.append((d,p,c,s,"jump"))
    print("  unexplained spread0",len(un),"after2003-05",[u for u in un if u[0]>"2003-05"][:12]); print("   early",un[:14])
    print("  ref!=prev, no event",len(big),big[:14])
