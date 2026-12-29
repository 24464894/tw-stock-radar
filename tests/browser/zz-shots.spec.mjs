// 暫時：截圖用，看完就刪
import { test, hook } from './helpers.mjs';
const P = () => test.info().project.name;
test('截圖 @phone', async ({ page }) => {
  test.setTimeout(90000);
  const shot = async n => { await page.waitForTimeout(500); await page.screenshot({ path: `shots/${P()}-${n}.png` }); };
  let release; const wait = new Promise(r => { release = r; });
  await page.route('**/data/snapshot.json', async r => { await wait; await r.continue(); });
  await page.goto('#/'); await shot('1-loading');
  release(); await hook(page, 'rank-row').first().waitFor();
  await hook(page, 'site-intro').scrollIntoViewIfNeeded(); await shot('2-bottom');
  await page.route('**/data/snapshot.json', r => r.fulfill({ contentType: 'application/json', body: '{"date":"2026' }));
  await page.reload(); await hook(page, 'load-error').waitFor(); await shot('3-cut');
});
