import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
const OUT = '/tmp/shots'; mkdirSync(OUT, { recursive: true });
const kid = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: 4181, DATA: '../../site/data' }, stdio: 'inherit' });
await new Promise(r => setTimeout(r, 1500));
const D = { viewport: { width: 1440, height: 1000 } }, M = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const b = await chromium.launch(), h = (p, n, x = '') => p.locator(`[data-hook="${n}"]${x}`);
const row = (id, name, source) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] });
const S = [row('local-a', '我的均線策略', '買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))\n停損: 8%\n')];
async function ctx(opt) {
  const c = await b.newContext({ ...opt, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
  await c.route(u => !['127.0.0.1', 'api.finmindtrade.com'].includes(u.hostname) && u.protocol.startsWith('http'), r => r.abort());
  await c.addInitScript(s => { if (origin === 'null') return; if (!localStorage.getItem('tw-stock-radar.strategies')) { localStorage.setItem('tw-stock-radar.strategies', JSON.stringify(s)); localStorage.setItem('tw-stock-radar.lang', location.pathname.startsWith('/en') ? 'en' : 'zh'); } }, S);
  const p = await c.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message)); return p;
}
const shot = (p, name, full = false) => p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 72, ...(full && { fullPage: true }) });
async function tall(p, name, w, hgt) { await p.setViewportSize({ width: w, height: hgt }); await p.waitForTimeout(500); await p.evaluate(() => document.querySelectorAll('.view').forEach(v => { v.scrollTop = 0; })); await shot(p, name); }
const done = async p => { await h(p, 'run-backtest').click(); await p.locator('[data-hook="run-stop"]:visible').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {}); await h(p, 'bt-result').first().waitFor({ timeout: 60000 }).catch(async () => console.log('NO RESULT', await h(p, 'run-busy').first().innerText())); await p.waitForTimeout(700); };
const say = async (p, t) => console.log('INFO', t, '|', await h(p, 'set-range').first().innerText(), '|', await h(p, 'bt-result').first().evaluate(e => JSON.stringify(e.dataset)).catch(() => 'none'));
for (const [name, opt, base, w] of [['desktop', D, '', 1440], ['phone', M, '', 390], ['en', D, 'en/', 1440], ['en-phone', M, 'en/', 390]]) {
  const p = await ctx(opt), url = `http://127.0.0.1:4181/${base}#/paper`;
  await p.goto(url); await h(p, 'sim-strategy').waitFor(); await p.waitForTimeout(name === 'desktop' ? 15000 : 9000); await say(p, `${name} before`);
  await shot(p, `${name}-1-before`);
  await h(p, 'set-start').fill('2022-01-03'); await h(p, 'set-end').fill('2022-12-30'); await done(p); await say(p, `${name} 2022`);
  await tall(p, `${name}-2-single-2022`, w, w > 1000 ? 2300 : 3600);
  await p.setViewportSize(opt.viewport);
  if (name === 'desktop' || name === 'phone') {
    await h(p, 'set-universe').selectOption('all'); await p.waitForTimeout(500); await h(p, 'set-period', '[data-period="6m"]').click(); await done(p); await say(p, `${name} all 6m`);
    await tall(p, `${name}-3-all-6m`, w, w > 1000 ? 1500 : 2200); await p.setViewportSize(opt.viewport);
    await h(p, 'sim-strategy').selectOption('pine:0'); await h(p, 'set-universe').selectOption('single'); await p.waitForTimeout(500); await h(p, 'set-start').fill('2023-01-03'); await h(p, 'set-end').fill('2024-12-31'); await done(p); await say(p, `${name} pine`);
    await tall(p, `${name}-4-pine`, w, w > 1000 ? 2300 : 3600); await p.setViewportSize(opt.viewport);
    await p.goto(url.replace('#/paper', '#/chart/2330')); await p.waitForTimeout(4000); await shot(p, `${name}-7-chart`); await p.goto(url); await p.waitForTimeout(800);
    await h(p, 'paper-tab-manual').click(); await p.waitForTimeout(800); await shot(p, `${name}-5-manual`);
    await p.goto(url.replace('#/paper', '#/strategy')); await p.waitForTimeout(1500); await tall(p, `${name}-6-strategy`, w, w > 1000 ? 1000 : 1500);
  }
  await p.context().close();
}
await b.close();
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (const f of readdirSync(OUT)) { const t = readFileSync(`${OUT}/${f}`).toString('base64'); for (let i = 0; i < t.length; i += 30000) { if (!process.stdout.write(`IMG ${f} ${t.slice(i, i + 30000)}\n`)) await new Promise(r => process.stdout.once('drain', r)); } await sleep(20); }
kid.kill();
