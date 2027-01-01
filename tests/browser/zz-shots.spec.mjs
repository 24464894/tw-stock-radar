// 暫時：截圖用，看完就刪
import { test, hook, finmind, painted } from './helpers.mjs';
const P = () => test.info().project.name, W = process.env.WHEN;
const shot = async (page, n) => { await page.mouse.move(2, 2); await page.waitForTimeout(700); await page.screenshot({ path: `shots/${W}-${P()}-${n}.png` }); };
test.beforeEach(async ({ page }) => { test.setTimeout(120000); page.setDefaultTimeout(15000); await page.clock.setFixedTime(new Date('2026-12-31T20:00:00+08:00')); });
async function drag(page, c, [fx, fy], [dx, dy], mobile) {
  const b = await c.boundingBox(), x = b.x + b.width * fx, y = b.y + b.height * fy;
  if (!mobile) { await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(x + dx * i / 10, y + dy * i / 10); await page.mouse.up(); return; }
  const cdp = await page.context().newCDPSession(page), t = (type, i) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * i / 10, y: y + dy * i / 10 }] });
  await t('touchStart', 0); for (let i = 1; i <= 10; i++) { await t('touchMove', i); await page.waitForTimeout(16); } await t('touchEnd', 10); await page.waitForTimeout(400);
}
test('台股 @phone', async ({ page, isMobile }) => {
  await page.goto('#/chart/2330'); const c = hook(page, 'chart-canvas').first(); await c.waitFor(); await painted(c, 8);
  if (isMobile) await c.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await shot(page, '1-tw-start');
  const h = (await c.boundingBox()).height, s0 = await c.evaluate(e => Math.round(e.getBoundingClientRect().top));
  await drag(page, c, [0.7, 0.3], [isMobile ? -70 : -330, h * 0.16], isMobile); await shot(page, '2-tw-dragged');
  const s1 = await c.evaluate(e => Math.round(e.getBoundingClientRect().top)); await drag(page, c, [0.5, 0.85], [0, -120], isMobile); const s2 = await c.evaluate(e => Math.round(e.getBoundingClientRect().top));
  await drag(page, c, [0.5, 0.3], [0, -120], isMobile); const s3 = await c.evaluate(e => Math.round(e.getBoundingClientRect().top));
  console.log('SCROLL', W, P(), JSON.stringify({ s0, s1, s2, s3, h, legend: await page.evaluate(() => [...document.querySelectorAll('.kchart-legend')].map(e => e.offsetTop)) }));
});
test('美股 FinMind @phone', async ({ page, isMobile }) => {
  await finmind(page, 'NVDA');
  await page.route(/api\.finmindtrade\.com.*USStockPrice/, r => { const from = new URL(r.request().url()).searchParams.get('start_date'); let p = 120, k = 7; const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647; const data = []; for (let t = Date.UTC(2024, 0, 2); t < Date.UTC(2026, 11, 31); t += 864e5) { const d = new Date(t); if (!(d.getUTCDay() % 6)) continue; const o = p; p = Math.max(40, p * (1 + (rnd() - (t > Date.UTC(2026, 9, 1) ? 0.56 : 0.47)) * 0.05)); data.push({ date: d.toISOString().slice(0, 10), stock_id: 'NVDA', Open: +o.toFixed(2), High: +(Math.max(o, p) * (1 + rnd() * 0.015)).toFixed(2), Low: +(Math.min(o, p) * (1 - rnd() * 0.015)).toFixed(2), Close: +p.toFixed(2), Adj_Close: +p.toFixed(2), Volume: Math.round(1e8 + rnd() * 1e8) }); } return r.fulfill({ json: { status: 200, data: data.filter(q => q.date >= from) }, headers: { 'access-control-allow-origin': '*' } }); });
  await page.goto('#/us/NVDA'); await page.locator('[data-hook=us-canvas][data-src=finmind]').waitFor(); const c = page.locator('[data-hook=us-canvas] canvas'); await painted(c, 5);
  await c.evaluate(e => e.scrollIntoView({ block: 'center' })); await shot(page, '3-us-start');
  const h = (await c.boundingBox()).height;
  await c.evaluate(e => { window.LOG = []; for (const t of ['mousedown', 'mousemove', 'mouseup', 'dblclick']) addEventListener(t, q => { if (window.LOG.length < 40) window.LOG.push([t, q.target.tagName + '.' + q.target.className, q.clientX | 0, q.clientY | 0, e.isConnected].join(' ')); }, true); });
  await drag(page, c, [0.7, 0.3], [isMobile ? -70 : -200, -h * 0.14], isMobile); console.log('PROBE', P(), JSON.stringify(await c.boundingBox()), JSON.stringify(await page.evaluate(() => ({ n: window.LOG.length, log: window.LOG.slice(0, 16), auto: document.querySelector('[data-hook=us-canvas] [data-hook=chart-auto]')?.hidden })))); await shot(page, '4-us-dragged'); console.log('PROBE2', P(), await page.evaluate(() => document.querySelector('[data-hook=us-canvas] [data-hook=chart-auto]')?.hidden));
});
