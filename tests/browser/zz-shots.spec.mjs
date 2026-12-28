// 暫時：截圖用，看完就刪
import { test, open, openChart, go, hook, finmind, pasteToken } from './helpers.mjs';
const P = () => test.info().project.name;
const see = async (page, h) => { await hook(page, h).last().evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' })); };
const shot = async (page, n) => { await page.waitForTimeout(700); await page.screenshot({ path: `shots/${P()}-${n}.png` }); };
test('截圖：沒接 @phone', async ({ page }) => {
  test.setTimeout(90000);
  await finmind(page, '2330', { token: false });
  await openChart(page, '2330'); await shot(page, '01-chart-off');
  await hook(page, 'long-open').click(); await shot(page, '02-dialog');
  await hook(page, 'dialog').locator('summary').click(); await shot(page, '02b-dialog-more');
  await pasteToken(page, 'wrong-token-0123456789'); await shot(page, '02c-dialog-wrong');
  await hook(page, 'dialog-cancel').click();
  await go(page, '#/fund/2330'); await see(page, 'fund-open-long'); await shot(page, '03-fund-off');
  await go(page, '#/season/2330'); await shot(page, '04-season-off');
  await go(page, '#/us/NVDA'); await see(page, 'us-own'); await shot(page, '05-us-off');
  await go(page, '#/about'); await see(page, 'about-finmind'); await shot(page, '06-about');
  await go(page, '#/paper'); await hook(page, 'set-universe').selectOption('single'); await shot(page, '07-paper-off');
});
test('截圖：接上 @phone', async ({ page }) => {
  test.setTimeout(90000);
  await finmind(page, '2330');
  await openChart(page, '2330'); await page.waitForTimeout(1500); await hook(page, 'span-all').click(); await shot(page, '11-chart-on');
  await hook(page, 'long-about').click(); await shot(page, '12-manage'); await hook(page, 'dialog-ok').click();
  await go(page, '#/fund/2330'); await page.waitForTimeout(1000); await see(page, 'fund-river'); await shot(page, '13-fund-on'); await see(page, 'long-about'); await shot(page, '13b-fund-credit');
  await go(page, '#/season/2330'); await page.waitForTimeout(1000); await shot(page, '14-season-on');
  await go(page, '#/us/NVDA'); await page.waitForTimeout(1000); await shot(page, '15-us-on'); await see(page, 'us-finmind'); await shot(page, '15b-us-own');
  await go(page, '#/paper'); await hook(page, 'set-universe').selectOption('single'); await page.waitForTimeout(800); await hook(page, 'run-backtest').click(); await page.waitForTimeout(4000); await shot(page, '17-paper-on'); await see(page, 'finmind-credit'); await shot(page, '17b-paper-credit');
});
