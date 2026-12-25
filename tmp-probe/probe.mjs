// 暫時：用真的 FinMind 核對 toEvents。每個事件都應該能從前一天收盤算出官方參考價
import { toHold } from '../site/js/longHistory.js';
import * as H from '../site/js/holdings.js';
const codes = '2330 2317 2454 2884 2882 2887 2603 2609 2615 2409 3481 2337 2327 6415 1301 2002 0050 0056 00878 00919 6488 8069 3293 5483 6182 8299 4123 3105 5347 1101 2344 2371 2915 1802 9910 8454 3008 2345'.split(' ');
const q = async (dataset, id) => { const r = await fetch(`https://api.finmindtrade.com/api/v4/data?${new URLSearchParams({ dataset, data_id: id, start_date: '2000-01-01' })}`); const j = await r.json(); if (!Array.isArray(j.data)) throw new Error(JSON.stringify(j).slice(0, 100)); return j.data; };
let n = 0, ok = 0; const bad = [], guess = [], rights = [], reasons = {}, orphan = [];
const work = async () => { for (let c = codes.shift(); c; c = codes.shift()) {
  const [res, pay, cut, split] = await Promise.all(['TaiwanStockDividendResult', 'TaiwanStockDividend', 'TaiwanStockCapitalReductionReferencePrice', 'TaiwanStockSplitPrice'].map(s => q(s, c)));
  cut.forEach(r => { reasons[r.ReasonforCapitalReduction] = (reasons[r.ReasonforCapitalReduction] || 0) + 1; });
  const rec = toHold([[], res, pay, cut, split]), ev = H.toEvents(rec), ref = [...rec.res.map(r => [...r, 'div']), ...rec.cut.map(r => [r[0], r[1], r[2], null, r[3], 'cut']), ...rec.split.map(r => [r[0], r[1], r[2], null, null, 'split'])];
  for (const [d, before, after, , what, kind] of ref) {
    const e = ev.find(x => x.d === d && x.kind === kind); n++;
    if (e?.rights) { rights.push(`${c} ${d}`); continue; }
    const p = e ? (before - e.cash - e.back) / (e.mult * (1 + e.stock)) : null;
    if (e && Math.abs(p / after - 1) < 0.004) ok++; else bad.push([c, d, kind, what, before, after, p && +p.toFixed(2), e && [e.cash, +e.stock.toFixed(5), e.guess || false]].join(' '));
    if (e?.guess) guess.push(`${c} ${d} ${kind} ${what} mult=${e.mult.toFixed(5)} back=${e.back.toFixed(3)} before=${before} after=${after} stock=${e.stock.toFixed(5)} cash=${e.cash}`);
  }
  for (const e of ev) if (!ref.some(r => r[0] === e.d)) orphan.push(`${c} ${e.d} cash=${e.cash} stock=${e.stock} ${e.guess || ''}`);
} };
await Promise.all([work(), work(), work(), work()]);
console.log({ n, ok, bad: bad.length, rights, reasons }); console.log('BAD\n' + bad.join('\n')); console.log('GUESS\n' + guess.join('\n')); console.log('ORPHAN\n' + orphan.join('\n'));
