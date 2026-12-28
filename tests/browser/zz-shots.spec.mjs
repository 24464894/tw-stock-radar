// 暫時：截圖用，看完就刪
import { test, open, openChart, hook, finmind, pasteToken } from './helpers.mjs';
const P = () => test.info().project.name;
test('截圖 @phone', async ({ page }) => {
  test.setTimeout(90000);
  const shot = async n => { await page.waitForTimeout(600); await page.screenshot({ path: `shots/${P()}-${n}.png` }); };
  await finmind(page, '2330', { token: false });
  await open(page, '#/about'); await shot('1-page');
  await page.addStyleTag({ content: 'footer { display: none !important; }' });
  await hook(page, 'about-finmind').screenshot({ path: `shots/${P()}-2-card.png` });
  await openChart(page, '2330'); await hook(page, 'long-open').click(); await shot('3-dialog');
  await hook(page, 'fm-guide').locator('summary').click(); await shot('4-dialog-guide');
  await hook(page, 'fm-guide').locator('summary').click(); await pasteToken(page, 'https://api.finmindtrade.com/api/v4/data?'); await shot('5-url');
  await pasteToken(page); await page.waitForTimeout(1500); await open(page, '#/about'); await shot('6-connected');
});
