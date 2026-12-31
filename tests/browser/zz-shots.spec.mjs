// 暫時：截圖用，看完就刪
import { test, hook, go, ADMIN } from './helpers.mjs';
const P = () => test.info().project.name;
const shot = async (page, n, wait = 900) => { await page.waitForTimeout(wait); await page.screenshot({ path: `shots/${P()}-${n}.png` }); };
const tall = async (page, n, h) => { const v = page.viewportSize(); await page.setViewportSize({ width: v.width, height: h }); await shot(page, n); await page.setViewportSize(v); };
const step = async (n, f) => { try { await f(); } catch (e) { console.log('STEP', P(), n, e.message.split('\n').slice(0, 3).join(' ')); } };
test.beforeEach(async ({ page }) => { test.setTimeout(240000); await page.clock.setFixedTime(new Date('2026-12-31T08:30:00+08:00')); page.setDefaultTimeout(15000); });
test('管理頁 @phone', async ({ page }) => {
  await page.goto('#/account'); page.cloud.addUser(ADMIN.email, ADMIN.password, { role: 'admin' });
  const f = hook(page, 'form-login'); await f.locator('[name=email]').fill(ADMIN.email); await f.locator('[name=password]').fill(ADMIN.password); await f.locator('[name=password]').press('Enter');
  await hook(page, 'account-email').waitFor(); await go(page, '#/admin/map');
  const map = hook(page, 'feature-map'); await map.waitFor(); await page.waitForTimeout(1500);
  if (P() === 'desktop') await page.setViewportSize({ width: 2300, height: 1700 }); await page.addStyleTag({ content: '.fm-wrap{max-height:none!important;overflow:visible!important}.wrap{max-width:none!important}.fm{width:max-content}' }); await map.screenshot({ path: `shots/${P()}-map.png` });
});
test.skip('新的頁面 @phone', async ({ page }) => {
  await page.goto('#/fund/NVDA'); await step('fund', () => hook(page, 'fus-row').first().waitFor()); await tall(page, 'usfund', 1700);
  await step('paper', async () => { await go(page, '#/paper?code=NVDA'); await hook(page, 'paper-start').click(); await hook(page, 'paper-form').locator('[name=qty]').fill('10'); await shot(page, 'uspaper-est'); await hook(page, 'paper-send').click(); await tall(page, 'uspaper', 1500); });
  await step('screen', async () => { await go(page, '#/screener'); await hook(page, 'screen-adj').check(); await tall(page, 'screener', 1300); console.log('N', await hook(page, 'screen-adj-note').textContent()); });
  for (const [n, u] of [['one', 'single'], ['all', 'all']]) await step(n, async () => {
    await go(page, '#/strategy'); await hook(page, 'set-universe').selectOption(u); if (u === 'single') { await hook(page, 'set-code').fill('2105'); await hook(page, 'set-code').blur(); }
    await hook(page, 'set-adj').setChecked(true); await hook(page, 'run-backtest').click(); await hook(page, 'run-busy').filter({ hasText: /^$/ }).waitFor({ state: 'attached', timeout: 40000 }); await page.waitForTimeout(1500); await tall(page, `bt-${n}`, 1900); console.log('BT', n, await hook(page, 'run-busy').textContent(), await page.locator('.st-caution').textContent().catch(() => '')); });
  await step('mail', async () => { await go(page, '#/alerts'); await tall(page, 'alerts', 1200); });
});
