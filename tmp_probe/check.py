"""暫時：用另一種算法 (持有股數、參考價再投入) 核對網站的季節性數字。"""
import json, urllib.request, urllib.parse, time, subprocess, random, sys, statistics as S, os
from concurrent.futures import ThreadPoolExecutor
def q(ds, code):
    u="https://api.finmindtrade.com/api/v4/data?"+urllib.parse.urlencode(dict(dataset=ds,data_id=code,start_date="1990-01-01"))
    for k in range(3):
        try:
            with urllib.request.urlopen(u,timeout=60) as r: return json.load(r)["data"]
        except Exception as e: err=e; time.sleep(3)
    raise RuntimeError((ds,code,str(err)))
snap=json.load(open("site/data/snapshot.json"))["stocks"]
random.seed(5); pool=[s["code"] for s in snap if len(s["code"])==4]
codes="2330 2317 2603 2327 0050 1301 6488 8070 6531 2882 2409 2303 00632R 5483 2498 3008 2454 0056".split()+random.sample(pool,26)
def get(code):
    return code,{k:q(d,code) for k,d in dict(price="TaiwanStockPrice",div="TaiwanStockDividendResult",cut="TaiwanStockCapitalReductionReferencePrice",split="TaiwanStockSplitPrice").items()}
with ThreadPoolExecutor(6) as ex: D=dict(ex.map(get,codes))
json.dump(D,open("/tmp/d.json","w"))
js=json.loads(subprocess.run(["node","tmp_probe/run.mjs"],capture_output=True,text=True,check=True).stdout)
SB=0; tot=diff=drop=0; worst=0
for code in codes:
    d=D[code]; px=sorted([(r["date"],r["close"]) for r in d["price"] if r["close"]>0])
    ev={}
    for r in d["div"]: ev.setdefault(r["date"],{})[("d",round(r["after_price"]/r["before_price"],4))]=r["before_price"]/r["after_price"]
    sh={}
    for r in d["cut"]: sh.setdefault(r["date"],{})[round(r["PostReductionReferencePrice"]/r["ClosingPriceonTheLastTradingDay"],3)]=r["ClosingPriceonTheLastTradingDay"]/r["PostReductionReferencePrice"]
    for r in d["split"]: sh.setdefault(r["date"],{})[round(r["after_price"]/r["before_price"],3)]=r["before_price"]/r["after_price"]
    # 1 股開始，遇到除權息、分割就把股數乘上去；每月最後一天的市值相除
    A=B=1.0; ea=sorted(ev); es=sorted(sh); ends={}
    for dt,c in px:
        while ea and ea[0]<=dt:
            for f in ev[ea[0]].values(): A*=f
            ea.pop(0)
        while es and es[0]<=dt:
            for f in sh[es[0]].values(): A*=f; B*=f
            es.pop(0)
        ends[dt[:7]]=(A*c,B*c)
    yms=sorted(ends); mine={}
    for p,n in zip(yms,yms[1:]): mine[n]=((ends[n][0]/ends[p][0]-1)*100,(ends[n][1]/ends[p][1]-1)*100)
    got=js[code]["months"]; bad=[]; null=[]
    for m in got:
        if m["adj"] is None: null.append(m["ym"]); continue
        tot+=1; e=max(abs(m["adj"]-mine[m["ym"]][0]),abs(m["raw"]-mine[m["ym"]][1])); worst=max(worst,e)
        if e>1e-5: bad.append((m["ym"],m["adj"],mine[m["ym"]])); diff+=1
    late=[y for y in null if y>"2008-09"]; drop+=len(late)
    # 統計也重算一次
    st=js[code]["stats"]; sb=0
    for k in range(12):
        v=[mine[m["ym"]][0] for m in got if m["adj"] is not None and int(m["ym"][5:])==k+1]
        if v and (st[k]["n"]!=len(v) or st[k]["up"]!=sum(round(x,8)>0 for x in v) or abs(st[k]["avg"]-S.fmean(v))>1e-6 or abs(st[k]["median"]-S.median(v))>1e-6): sb+=1
    SB+=sb
    jumps=[(m["ym"],round(m["raw"])) for m in got if m["raw"] is not None and (m["raw"]>90 or m["raw"]<-55)]
    print(code,"months",len(got),got and got[0]["ym"],got and got[-1]["ym"],"null",len(null),"null since 2008-10",late[:8],"mismatch",bad[:2],"stat mismatch",sb,"extreme",jumps[:6])
print('STATBAD',SB)
print("TOTAL",tot,"differ",diff,"worst diff pct-pt",worst,"dropped since 2008-10",drop)
for c in ("2330","0050","2603"):
    s=js[c]["stats"]; print(c,[(x["month"],x["n"],x["up"],round(x["avg"],2),round(x["median"],2)) for x in s])
    print(c,"years",[(r["year"],round(r["total"],1)) for r in js[c]["years"] if r["total"] is not None][:12], "raw",[(r["year"],round(r["total"],1)) for r in js[c]["rawYears"] if r["total"] is not None][:6])
