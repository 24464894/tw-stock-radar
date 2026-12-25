import { chromium } from 'playwright';
import fs from 'node:fs';
const B = 'http://127.0.0.1:8000/', out = 'shots'; fs.mkdirSync(out, { recursive: true });
const hook = (p, n) => p.locator(`[data-hook="${n}"]`);
const b = await chromium.launch(), log = (...a) => console.log(...a);
async function ctx(opts, name) {
  const c = await b.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...opts }), p = await c.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/supabase|Failed to load/.test(m.text())) p.errors.push(m.text()); });
  p.fm = [];
  p.on('requestfinished', async r => { if (/finmind/.test(r.url())) { const s = await r.sizes().catch(() => ({})), res = await r.response(); p.fm.push([new URL(r.url()).searchParams.get('dataset'), new URL(r.url()).searchParams.get('data_id'), res.status(), s.responseBodySize, (await res.body().catch(() => '')).length, Math.round(r.timing().responseEnd)]); } });
  p.tag = name; return p;
}
const D = { viewport: { width: 1440, height: 900 } }, M = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const state = (p, s, t = 40000) => p.waitForFunction(x => document.querySelector('[data-hook=history-note]')?.dataset.state === x, s, { timeout: t });
const note = async p => (await hook(p, 'history-note').innerText());
let p = await ctx(D, 'desktop');
await p.goto(`${B}#/chart/2330`); await p.waitForSelector('[data-hook=chart-cell][data-code="2330"]');
await p.waitForTimeout(150); log('loading:', await note(p)); await p.screenshot({ path: `${out}/d0-loading.jpg`, type: 'jpeg', quality: 72 });
const t0 = Date.now(); await state(p, 'on'); log('2330 on after', Date.now() - t0, 'ms;', await note(p)); await p.waitForTimeout(400);
await p.screenshot({ path: `${out}/d1-default.jpg`, type: 'jpeg', quality: 72 });
for (const k of ['1y', '5y', 'all']) { await hook(p, `span-${k}`).click(); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/d2-${k}.jpg`, type: 'jpeg', quality: 72 }); }
log(JSON.stringify(p.fm));
await p.goto(`${B}#/chart/6488`); await p.waitForSelector('[data-hook=chart-cell][data-code="6488"]'); await state(p, 'on'); log('6488', await note(p), 'gaps=', await hook(p, 'chart-cell').getAttribute('data-gaps')); await hook(p, 'span-6m').click(); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/d3-6488-on.jpg`, type: 'jpeg', quality: 72 });
await hook(p, 'long-about').click(); await p.waitForTimeout(200); await p.screenshot({ path: `${out}/d4-about.jpg`, type: 'jpeg', quality: 72 }); await hook(p, 'long-off').click(); await state(p, 'off'); await p.waitForTimeout(400); log('off', await note(p), 'gaps=', await hook(p, 'chart-cell').getAttribute('data-gaps')); await p.screenshot({ path: `${out}/d5-6488-off.jpg`, type: 'jpeg', quality: 72 });
await p.waitForTimeout(3000); await p.screenshot({ path: `${out}/d5-6488-off.jpg`, type: 'jpeg', quality: 72 }); await hook(p, 'long-open').click(); await hook(p, 'dialog-ok').click(); await state(p, 'on');
await p.goto(`${B}#/season/2330`); await p.waitForSelector('[data-hook=season-stat]', { timeout: 40000 }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/d6-season.jpg`, type: 'jpeg', quality: 72 });
await p.goto(`${B}#/fund/2330`); await p.waitForSelector('[data-hook=fund-table] tbody tr', { timeout: 40000 }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/d7-fund.jpg`, type: 'jpeg', quality: 72 });
await p.goto(`${B}#/about`); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/d8-about.jpg`, fullPage: true, type: 'jpeg', quality: 72 });
await p.goto(`${B}#/breadth`); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/d9-breadth.jpg`, type: 'jpeg', quality: 72 });
// 新補的上市資料跟 FinMind 比
const cmp = await p.evaluate(async codes => {
  const L = await import('./js/longHistory.js'), r = { n: 0, bad: [], vol: 0, chg: 0, err: [] };
  for (const c of codes) { try {
    const d = await (await fetch(`data/daily/${c}.json`)).json(), l = await L.getLong(c), m = new Map(l.bars.map(b => [b[0], b]));
    for (const b of d.bars) { const x = m.get(b[0]); if (!x) { r.bad.push([c, b[0], 'none']); continue; } r.n++; if ([1, 2, 3, 4].some(k => Math.abs(b[k] - x[k]) > 0.005)) r.bad.push([c, b, x]); if (Math.abs(b[5] - x[5]) > 1) r.vol++; if (b.length > 6 && b[6] !== null && x[6] !== null && Math.abs(b[6] - x[6]) > 0.011) r.chg++; }
    const own = new Set(d.bars.map(b => b[0])), miss = l.bars.filter(b => b[0] >= d.bars[0][0] && !own.has(b[0])).map(b => b[0]); if (miss.length) r.err.push([c, 'own lacks', miss.slice(0, 5), miss.length]);
  } catch (e) { r.err.push([c, e.message]); } }
  return r; }, ['2317', '2603', '0050', '1101', '2412', '2882', '3008', '2454', '9910', '1216', '00878', '2002', '6488', '5483', '8069']);
log('compare', JSON.stringify(cmp).slice(0, 1500));
log('desktop errors', p.errors); await p.context().close();
p = await ctx(M, 'phone'); await p.goto(`${B}#/chart/2330`); await p.waitForSelector('[data-hook=chart-cell][data-code="2330"]'); await state(p, 'on'); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/m1-default.jpg`, type: 'jpeg', quality: 72 });
await hook(p, 'span-all').tap(); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/m2-all.jpg`, type: 'jpeg', quality: 72 }); log('phone overflow', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), p.errors); await p.context().close();
p = await ctx(M, 'phone-fail'); await p.route(/finmind/, r => r.fulfill({ status: 402, json: {}, headers: { 'access-control-allow-origin': '*' } })); await p.goto(`${B}#/chart/6488`); await state(p, 'failed'); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/m3-failed.jpg`, type: 'jpeg', quality: 72 }); log('failed:', await note(p), p.errors); await p.context().close();
// 全市場回測
p = await ctx(D, 'strategy'); await p.goto(`${B}#/strategy`); await p.waitForSelector('[data-hook=run-backtest]'); await hook(p, 'set-universe').selectOption('all'); const t1 = Date.now(); await hook(p, 'run-backtest').click(); await p.waitForSelector('[data-hook=bt-result]', { timeout: 90000 }); log('backtest ms', Date.now() - t1); await p.waitForTimeout(800); await p.screenshot({ path: `${out}/s1-all.jpg`, type: 'jpeg', quality: 72 }); log((await p.locator('.st-caution').innerText()).slice(0, 400), p.errors);
await b.close();
