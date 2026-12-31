// 暫時：截圖用，看完就刪
import { test, hook, go, FM_TOKEN, pasteToken } from './helpers.mjs';
const P = () => test.info().project.name;
const shot = async (page, n) => { await page.waitForTimeout(900); await page.screenshot({ path: `shots/${P()}-${n}.png`, fullPage: false }); };
const tall = async (page, n, view = 'dividends') => { const v = page.viewportSize(), h = await page.evaluate(id => document.getElementById(`view-${id}`).scrollHeight, view); await page.setViewportSize({ width: v.width, height: Math.min(4200, h + 160) }); await shot(page, n); await page.setViewportSize(v); };
const rows = [['2026-11-03', '2454', 'b', 1000, 1200, 0, 0], ['2026-11-03', '6488', 'b', 2000, 300, 0, 0], ['2026-11-03', '5483', 'b', 3000, 100, 0, 0], ['2026-11-03', '1707', 'b', 1000, 110, 0, 0], ['2026-11-03', '2330', 'b', 1000, 1500, 0, 0], ['2026-11-03', '00940', 'b', 10000, 9.6, 0, 0]];
const D = { 2330: [['2025-12-11', 5, '2026-01-08'], ['2026-03-17', 6, '2026-04-09'], ['2026-06-11', 6, '2026-07-09'], ['2026-09-16', 6, '2026-10-08'], ['2026-12-11', 6, '2027-01-07']], 2454: [['2026-01-06', 25, '2026-01-30'], ['2026-07-02', 29, '2026-07-31'], ['2027-01-05', 24.5, '2027-01-29']], 5483: [['2026-01-08', 2.5, '2026-02-05'], ['2026-07-15', 3, '2026-08-12'], ['2027-01-05', 2.8, '2027-02-03']], 6488: [['2025-12-30', 6, '2026-01-27'], ['2026-06-30', 6, '2026-07-28'], ['2026-12-29', 6, '2027-01-26']], 1707: [['2026-07-08', 4, '2026-08-07'], ['2026-12-30', 1.9, '2027-01-22']], '00940': [['2026-02-10', 0.05, '2026-03-10'], ['2026-05-11', 0.05, '2026-06-08'], ['2026-08-11', 0.05, '2026-09-08'], ['2026-11-10', 0.05, '2026-12-08']] };
test.beforeEach(async ({ page }) => { test.setTimeout(240000); page.setDefaultTimeout(15000); await page.clock.setFixedTime(new Date('2026-12-31T08:30:00+08:00'));
  await page.route('**/data/events.json', async r => { const j = await (await r.fetch()).json(); j.pay = [{ code: '2454', date: '2027-01-05', pay: '2027-01-29' }, { code: '6488', date: '2026-12-29', pay: '2027-01-26' }]; await r.fulfill({ json: j }); });
  await page.route(/api\.finmindtrade\.com/, async r => { const q = new URL(r.request().url()).searchParams, set = q.get('dataset'), code = q.get('data_id'), from = q.get('start_date'); if (q.get('token') !== FM_TOKEN) { await r.abort('failed'); return; }
    const l = (D[code] || []).filter(x => x[0] >= from), data = set === 'TaiwanStockDividend' ? l.map(([d, c, p]) => ({ date: d, CashExDividendTradingDate: d, CashEarningsDistribution: c, CashDividendPaymentDate: p })) : set === 'TaiwanStockDividendResult' ? l.filter(x => x[0] <= '2026-12-30').map(([d, c]) => ({ date: d, before_price: 100, after_price: 100 - c, stock_and_cache_dividend: c, stock_or_cache_dividend: '息' })) : [];
    await r.fulfill({ json: { status: 200, data }, headers: { 'access-control-allow-origin': '*' } }); });
  await page.addInitScript(d => { if (origin === 'null') return; if (!localStorage.getItem('tw-stock-radar.doc.holdings/main')) localStorage.setItem('tw-stock-radar.doc.holdings/main', JSON.stringify(d)); }, { v: 1, discount: 60, rows }); });
test('股利月曆 @phone', async ({ page }) => {
  await page.goto('#/dividends'); await hook(page, 'dv-month').first().waitFor(); await tall(page, '1-ex');
  await hook(page, 'dv-basis-pay').click(); await tall(page, '2-pay');
  await go(page, '#/holdings'); await hook(page, 'holdings-long').click(); await pasteToken(page); await page.waitForTimeout(1500);
  await go(page, '#/dividends'); await hook(page, 'dv-est').waitFor(); await hook(page, 'dv-est').check(); await tall(page, '3-token-pay-est');
  await go(page, '#/calendar'); await shot(page, '4-calendar'); await go(page, '#/today'); await page.waitForTimeout(500); await hook(page, 'today-dates').scrollIntoViewIfNeeded(); await shot(page, '5-today');
  await go(page, '#/holdings'); await page.waitForTimeout(800); await hook(page, 'hd-divcal').scrollIntoViewIfNeeded(); await shot(page, '6-holdings');
  await hook(page, 'main-nav').locator('summary').last().click(); await shot(page, '7-menu');
});
