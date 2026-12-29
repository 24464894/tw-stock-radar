// 暫時：截圖用，看完就刪
import { test, hook, go, ADMIN } from './helpers.mjs';
const P = () => test.info().project.name, SIDE = process.env.SIDE || 'new';
const shot = async (page, n, wait = 900) => { await page.waitForTimeout(wait); await page.screenshot({ path: `shots/${SIDE}-${P()}-${n}.png` }); };
const step = async (n, f) => { try { await f(); } catch (e) { console.log(`STEP-FAIL ${SIDE} ${P()} ${n} ${e.message.split('\n')[0]}`); } };
const AL = { 'tw-stock-radar.doc.alerts/all': { v: 1, items: [], log: [{ id: 'l1', at: '2026-12-29', code: '2330', text: 'x', read: false }] } };
test.beforeEach(async ({ page }) => { test.setTimeout(200000); await page.clock.setFixedTime(new Date('2026-12-29T23:59:00+08:00')); page.setDefaultTimeout(8000); });
test("截圖：選單 @phone", async ({ page, isMobile }) => {
  await page.goto('#/'); await hook(page, 'rank-row').first().waitFor(); await shot(page, 'home');
  await go(page, '#/strategy'); await hook(page, 'st-source').waitFor(); await shot(page, 'strategy');
  if (SIDE === 'old') return;
  const sum = page.locator('#main-nav summary');
  for (const i of [0, 1, 2, 3]) await step(`m${i}`, async () => { await sum.nth(i).click(); await shot(page, `menu${i}`, 500); await page.keyboard.press('Escape'); });
  await step('mine', async () => { await go(page, '#/chart?ind=mine'); await shot(page, 'ind-mine', 2500); await page.keyboard.press('Escape'); });
  await step('ind', async () => { await go(page, '#/indicators'); await hook(page, 'shared-empty').waitFor(); await shot(page, 'indicators'); });
  await step('pub', async () => { await go(page, '#/strategy/public'); await hook(page, 'shared-empty').waitFor(); await shot(page, 'public'); });
  await step('badge', async () => { await page.evaluate(() => document.querySelectorAll('[data-alert-n]').forEach(e => { e.textContent = '3'; e.hidden = false; })); await sum.nth(3).click(); await shot(page, 'badge', 500); await page.keyboard.press('Escape'); });
  for (const w of isMobile ? [360, 320] : [1920, 1100, 800]) await step(`w${w}`, async () => { await page.setViewportSize({ width: w, height: isMobile ? 740 : 800 }); await go(page, '#/chart/2330'); await sum.nth(3).click(); await shot(page, `w${w}`); await page.keyboard.press('Escape');
    console.log(`FIT ${P()} ${w} ${await page.locator('#main-nav').evaluate(e => `${e.scrollWidth}/${e.clientWidth} ${[...e.children].map(c => Math.round(c.getBoundingClientRect().width)).join(',')}`)}`); });
});
test("截圖：管理 @phone", async ({ page }) => {
  if (SIDE === 'old') return;
  await page.goto('#/account'); page.cloud.addUser(ADMIN.email, ADMIN.password, { role: 'admin' });
  const f = hook(page, 'form-login'); await f.locator('[name=email]').fill(ADMIN.email); await f.locator('[name=password]').fill(ADMIN.password); await f.locator('[name=password]').press('Enter');
  await hook(page, 'account-email').waitFor(); await go(page, '#/admin/map'); await shot(page, 'admin-map', 1500);
});
