// 暫時：截圖用，看完就刪
import { test, hook, go } from './helpers.mjs';
const P = () => test.info().project.name;
const shot = async (page, n) => { await page.waitForTimeout(900); await page.screenshot({ path: `shots/${P()}-${n}.png` }); };
const open = async (page, hash = '#/', { store = {} } = {}) => { await page.addInitScript(d => { if (origin === 'null') return; for (const [k, v] of Object.entries(d)) if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(v)); }, store); await page.goto(hash); await page.waitForTimeout(2500); };
const H = [['2026-11-03', '2454', 'b', 1000, 1200, 0, 0], ['2026-11-03', '6488', 'b', 2000, 300, 0, 0], ['2026-11-03', '2330', 'b', 1000, 1500, 0, 0]];
test.beforeEach(async ({ page }) => { test.setTimeout(200000); page.setDefaultTimeout(15000); await page.clock.setFixedTime(new Date('2026-12-31T08:30:00+08:00')); });
test('第一次來 @phone', async ({ page }) => {
  await open(page); await shot(page, '1-home');
  await hook(page, 'tour-start').click(); await shot(page, '2-tour');
});
test('已經在用 @phone', async ({ page }) => {
  await open(page, '#/dividends', { store: { 'tw-stock-radar.doc.holdings/main': { v: 1, discount: 60, rows: H }, 'tw-stock-radar.doc.paper/main': { v: 1, cash: 1000000, discount: 60, at: Date.now() - 864e5, orders: [], divs: [] } } });
  await hook(page, 'dv-month').first().waitFor(); await shot(page, '3-dividends');
  await go(page, '#/recap'); await hook(page, 'recap-cards').click(); await page.waitForTimeout(2500); await shot(page, '4-cards'); await page.keyboard.press('Escape');
  await go(page, '#/paper?code=NVDA'); await hook(page, 'paper-start').click(); await shot(page, '5-us-paper');
  await go(page, '#/'); await shot(page, '6-home-no-invite');
  await hook(page, 'main-nav').locator('summary').last().click(); await shot(page, '7-menu');
  await go(page, '#/tour/backtest'); await page.waitForTimeout(1500); await shot(page, '8-tour-backtest');
});
