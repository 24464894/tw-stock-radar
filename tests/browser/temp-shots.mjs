import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('shots', { recursive: true });
const b = await chromium.launch(), H = n => `[data-hook="${n}"]`, U = 'http://127.0.0.1:8000/';
const errs = [];
async function make(o) { const c = await b.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...o }), p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); return p; }
const step = async (name, fn) => { try { await fn(); } catch (e) { errs.push(`${name}: ${e.message.split('\n')[0]}`); } };
const p = await make({ viewport: { width: 1440, height: 1000 } });
await step('screener', async () => {
  await p.goto(`${U}#/screener`); await p.fill(H('quick-eps_ytd'), '3'); await p.fill(H('quick-gm'), '30'); await p.fill(H('quick-rev_cum_yoy'), '20'); await p.click(H('quick-run')); await p.click(H('screen-cols-profit')); await p.waitForTimeout(500); await p.setViewportSize({ width: 1440, height: 1320 });
  console.log(await p.textContent(H('screen-count')), await p.textContent(H('quick-note')));
  await p.screenshot({ path: 'shots/01-screener.png', fullPage: true });
});
await step('strategy', async () => {
  await p.goto(`${U}#/strategy`); await p.click(`${H('st-zh')} summary`); await p.locator(H('st-example')).filter({ hasText: '季報' }).click(); await p.selectOption(H('set-universe'), 'all'); await p.click(H('run-screen')); await p.waitForSelector(H('scan-result')); await p.waitForTimeout(1200);
  await p.setViewportSize({ width: 1440, height: 1500 }); await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await p.waitForTimeout(900);
  await p.screenshot({ path: 'shots/02-strategy.png', fullPage: true });
});
await step('long', async () => {
  await p.goto(`${U}#/fund/2330`); await p.click(H('fund-open-long')); await p.click(H('dialog-ok')); await p.waitForSelector(`${H('fund-table')} tbody tr`, { timeout: 60000 });
  await p.goto(`${U}#/strategy`);
  await p.fill(H('st-source'), '買進: EPS年增 >= 20 而且 毛利率 >= 50 而且 收盤 > 均線(60)\n賣出: EPS年增 < 0 或 收盤 < 均線(120)\n停損: 15%\n'); await p.selectOption(H('set-universe'), 'single'); await p.waitForTimeout(600); await p.click(H('run-backtest')); await p.waitForSelector(H('bt-result'), { timeout: 60000 }); await p.waitForTimeout(1200);
  console.log((await p.innerText(H('bt-result'))).slice(0, 900));
  await p.setViewportSize({ width: 1440, height: 2100 }); await p.waitForTimeout(500); await p.locator(H('bt-result')).screenshot({ path: 'shots/03-long-backtest.png' });
});
const m = await make({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await step('phone', async () => {
  await m.goto(`${U}#/screener`); await m.fill(H('quick-eps_ytd'), '3'); await m.fill(H('quick-gm'), '30'); await m.fill(H('quick-rev_cum_yoy'), '20'); await m.click(H('quick-run')); await m.waitForTimeout(500); await m.evaluate(() => scrollTo(0, 0));
  console.log('scrollWidth', await m.evaluate(() => document.documentElement.scrollWidth));
  await m.screenshot({ path: 'shots/04-phone.png' });
});
console.log(`::notice title=errors::${errs.join('%0A') || 'none'}`);
await b.close();
