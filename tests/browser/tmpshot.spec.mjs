import { test, open, hook, finmind, pasteToken, expect } from './helpers.mjs';
// 2
const rows = [['2024-01-02', '2330', 'b', 1000, 100, 85, 0], ['2024-06-03', '2317', 'b', 2000, 60, 103, 0], ['2025-02-10', '0050', 'b', 1000, 90, 77, 0], ['2025-08-01', '2317', 's', 1000, 90, 77, 270], ['2026-10-05', '6488', 'b', 300, 150, 38, 0]];
test('照片 @phone', async ({ page }) => {
  test.setTimeout(60000);
  const p = test.info().project.name, tall = async f => { const v = page.viewportSize(), H = await page.evaluate(() => document.querySelector('.view:not([hidden])').scrollHeight + 170); await page.setViewportSize({ width: v.width, height: Math.min(4500, Math.max(v.height, H)) }); await page.waitForTimeout(600); await page.screenshot({ path: `out/${p}-${f}.jpg`, type: 'jpeg', quality: 72 }); await page.setViewportSize(v); };
  await finmind(page, '2330', { token: false });
  await page.route(/dataset=TaiwanStockDividendResult.*data_id=2330/, r => r.fulfill({ json: { status: 200, data: [{ date: '2024-07-01', before_price: 100, after_price: 97, stock_and_cache_dividend: 3, stock_or_cache_dividend: '息' }] }, headers: { 'access-control-allow-origin': '*' } }));
  await open(page, '#/holdings', { store: { 'tw-stock-radar.doc.holdings/main': { v: 1, discount: 60, rows } } });
  await tall('1-before');
  await hook(page, 'holdings-long').click(); await page.waitForTimeout(400); await page.screenshot({ path: `out/${p}-2-token.jpg`, type: 'jpeg', quality: 72 });
  await pasteToken(page); await expect(hook(page, 'hd-me')).toBeVisible(); await page.waitForTimeout(800); await tall('3-after');
});
