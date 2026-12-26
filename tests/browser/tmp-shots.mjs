import { test, expect, open, go, hook, signIn, ADMIN } from './helpers.mjs';
const AL = 'tw-stock-radar.doc.alerts/all', ST = 'tw-stock-radar.strategies', WL = 'tw-stock-radar.watchlist';
const S = { id: 'local-a', name: '站上月線', source: '買進: 收盤 > 均線(20)\n賣出: 收盤 < 均線(20)\n', settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] };
const shot = async (page, name, full = false) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); await page.screenshot({ path: `shots/${name}-${test.info().project.name}.png`, fullPage: full }); };
test('admin', async ({ page }) => {
  const vp = page.viewportSize();
  await page.route('**/data/release.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ sha: 'b3934da71ac2', at: '2026-12-23T10:59:00Z', run: 'https://github.com/24464894/tw-stock-radar/actions/runs/1' }) }));
  await signIn(page, ADMIN, { role: 'admin' }); await go(page, '#/admin');
  await expect(hook(page, 'feature-check')).toHaveAttribute('data-state', 'passed');
  await page.setViewportSize({ width: vp.width, height: vp.width < 500 ? 1500 : 1500 }); await hook(page, 'feature-map').evaluate(e => e.scrollIntoView()); await shot(page, 'admin-map');
  await hook(page, 'feature-map').locator('[data-f="us"][data-c="alerts"]').click();
  await shot(page, 'admin', true);
});
test('us', async ({ page }) => { await open(page, '#/us/NVDA', { store: { [WL]: ['2330', '6488', 'NVDA', 'BRK0B'] } }); await hook(page, 'us-watch').check(); await page.evaluate(() => { document.querySelector('.workspace').scrollTop = 0; document.querySelectorAll('.view,.workspace *').forEach(e => { if (e.scrollTop) e.scrollTop = 0; }); }); await shot(page, 'us'); });
test('watch', async ({ page }) => { await open(page, '#/chart/2330', { store: { [WL]: ['2330', '6488', 'NVDA', 'BRK0B'] } }); await hook(page, 'watchlist').scrollIntoViewIfNeeded(); await shot(page, 'watch'); });
test('screener', async ({ page }) => { await open(page, '#/screener', { store: { 'tw-stock-radar.conditions': [{ field: 'above_ma20' }, { field: 'rsi14', op: '<', value: 60 }] } }); await hook(page, 'screen-name').fill('站上月線'); await hook(page, 'screen-test').evaluate(e => e.scrollIntoView({ block: 'center' })); await shot(page, 'screener'); await hook(page, 'screen-test').click(); await expect(hook(page, 'st-name')).toHaveValue('站上月線'); await shot(page, 'handoff'); });
test('fund', async ({ page }) => { await open(page, '#/fund/2330'); await shot(page, 'fund'); await go(page, '#/season/2330'); await expect(hook(page, 'page-season')).toBeVisible(); await shot(page, 'season'); });
test('alerts', async ({ page }) => {
  await open(page, '#/alerts', { store: { [ST]: [S], [AL]: { read: 0, items: [{ id: 's', kind: 'strategy', name: '站上月線', strategy: 'local-a', scope: 'watchlist', on: true, last: '2026-12-22', seen: [], hits: [] }, { id: 'u', kind: 'price', code: 'NVDA', op: '>=', value: 1, on: true, last: '2026-12-21', hits: [] }] } } });
  await expect(hook(page, 'alert-hit').first()).toBeVisible({ timeout: 20000 }); await hook(page, 'alert-kind').selectOption('strategy'); await shot(page, 'alerts', true);
});
test('strategy', async ({ page }) => { await open(page, '#/strategy', { store: { [ST]: [S] } }); await hook(page, 'st-row').click(); await hook(page, 'st-alert').click(); await shot(page, 'strategy'); });
test('about-account', async ({ page }) => { await signIn(page); await shot(page, 'account'); });
