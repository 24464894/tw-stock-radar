import { chromium } from 'playwright-core'; import fs from 'node:fs';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1360, height: 820 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
let reqs = 0; p.on('request', r => { if (r.url().includes('finmind')) reqs++; });
const U = 'http://localhost:8123/', wait = ms => p.waitForTimeout(ms);
const shot = async n => { const d = await p.screenshot({ type: 'jpeg', quality: 45 }); console.log(`IMG ${n} ${d.toString('base64')}`); };
const side = () => p.locator('#details .q-asof').first().innerText();
await p.goto(U + '#/chart/2330'); await wait(1500); console.log('before', await side(), 'reqs', reqs);
await p.click('[data-act=long]'); await wait(300); await shot('dialog');
let t = Date.now(); await p.click('dialog .btn.primary');
await p.waitForFunction(() => /199\d/.test(document.querySelector('#details .q-asof')?.textContent || ''), null, { timeout: 40000 }).catch(e => console.log('WAIT FAIL'));
console.log('after', await side(), `${Date.now() - t}ms`, 'reqs', reqs); await wait(500); await shot('day');
t = Date.now(); await p.click('[data-tf=M]'); await wait(400); await shot('month'); console.log('month ok');
await p.click('[data-tf=D]'); await wait(300);
await p.mouse.move(900, 300); t = Date.now(); for (let i = 0; i < 40; i++) await p.mouse.wheel(0, 300); await wait(500); console.log('month zoom', Date.now() - t); await shot('zoom');
await p.goto(U + '#/chart/6488'); await wait(5000); await shot('otc'); console.log('6488', await side(), 'reqs', reqs);
await p.goto(U + '#/chart/0050'); await wait(5000); console.log('0050', await side());
const before = reqs; await p.reload(); await wait(3000); console.log('reload cached', await side(), 'new reqs', reqs - before);
// 策略單檔回測用到長歷史
const r = await p.evaluate(async () => {
  const { run } = await import('./js/strategy/runner.js'); const ex = await import('./js/strategy/examples.js');
  const list = Object.values(ex).find(Array.isArray); const src = list[0].source || list[0].code || list[0].text;
  const { DEFAULTS } = await import('./js/strategy/backtest.js');
  const t = performance.now(); const x = await run('backtest', { source: src, settings: { ...DEFAULTS, universe: 'single', code: '2330' }, base: new URL('data/', document.baseURI).href });
  return [x.dates[0], x.dates.at(-1), x.dates.length, x.trades.length, x.stats.totalReturn, Math.round(performance.now() - t)];
}).catch(e => 'BT ' + e.message); console.log('backtest', JSON.stringify(r));
// 抽樣比對 FinMind 跟本站的重疊期間
const cmp = await p.evaluate(async () => {
  const L = await import('./js/longHistory.js'); const all = await (await fetch('data/stocks.json')).json(); const out = [];
  let n = 0, same = 0, io = 0, is = 0, mo = 0, ms = 0; const bad = [];
  for (const s of all.filter((_, i) => i % 97 === 5)) {
    try {
      const d = await (await fetch(`data/daily/${s.code}.json`)).json(), g = await L.getLong(s.code); const m = new Map(g.bars.map(b => [b[0], b]));
      for (const b of d.bars) { const r = m.get(b[0]); if (!r) continue; n++; if ([1, 2, 3, 4].every(k => Math.abs(r[k] - b[k]) < 0.006)) same++; else if (bad.length < 6) bad.push([s.code, b, r]); }
      const im = new Map(g.insti.map(b => [b[0], b])); for (const b of d.insti || []) { const r = im.get(b[0]); if (r) { io++; if (Math.abs(r[4] - b[4]) <= 1) is++; } }
      const mm = new Map(g.margin.map(b => [b[0], b])); for (const b of d.margin || []) { const r = mm.get(b[0]); if (r) { mo++; if (r[1] === b[1] && r[3] === b[3]) ms++; else if (bad.length < 12) bad.push([s.code, b, r]); } }
      L.mergeDoc(d, g); out.push(`${s.code}:${g.bars[0][0].slice(0, 4)}/${g.bars.length}/${g.insti.length}`);
    } catch (e) { out.push(`${s.code}:ERR ${e.message}`); }
  }
  return { n, same, io, is, mo, ms, bad, out };
}); console.log('compare', JSON.stringify(cmp));
await p.click('[data-act=long]').catch(() => {}); await p.goto(U + '#/chart/2330'); await wait(1500); console.log('off', await side());
console.log('errors', JSON.stringify([...new Set(errs)])); await b.close();
