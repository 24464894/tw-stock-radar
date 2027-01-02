import { test } from 'playwright/test';
const WL = 'tw-stock-radar.watchlist';
const shot = async (page, name, where, full = false) => { const b = await (where || page).screenshot({ type: 'jpeg', quality: 50, ...(where ? {} : { fullPage: full }) }); console.log(`SHOT ${test.info().project.name}-${name} ${b.toString('base64')} END`); };
const hook = (p, n) => p.locator(`[data-hook="${n}"]`);
test('shots @phone', async ({ page }) => {
  await page.route(u => u.hostname !== '127.0.0.1' && u.protocol.startsWith('http'), r => r.abort());
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00+08:00'));
  await page.goto('#/calendar'); await hook(page, 'cal-ipo').waitFor(); 
  await page.waitForTimeout(500); await shot(page, 'calendar', null, page.viewportSize().width < 500);
  await shot(page, 'macro', hook(page, 'cal-macro')); await shot(page, 'grid', page.locator('.cal-grid')); await hook(page, 'cal-ipo-listed').click(); await shot(page, 'listed', hook(page, 'cal-ipo'));
  await hook(page, 'cal-ipo-emerging').click(); await shot(page, 'emerging', hook(page, 'cal-ipo'));
  await page.goto('#/today'); await hook(page, 'today-dates').waitFor(); await shot(page, 'today', hook(page, 'today-dates'));
  await page.goto('#/recap'); await hook(page, 'recap-ahead').first().waitFor(); await shot(page, 'recap', page.locator('.card', { has: hook(page, 'recap-ahead') }).last());
  await page.goto('#/about'); await hook(page, 'about-macro').waitFor(); await shot(page, 'about', hook(page, 'about-macro'));
});
