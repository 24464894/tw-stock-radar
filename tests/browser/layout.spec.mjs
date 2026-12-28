// 分頁列的位置：切換時要停在同一個地方。這裡測的就是位置，所以是「測試不認位置」的例外。
import { test, expect, open, go, hook } from './helpers.mjs';

// 測試用的瀏覽器平常不畫捲軸。使用者的會畫，而且會把內容往左推，所以這裡要打開
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const PAGES = ['', 'recap', 'heatmap', 'breadth', 'calendar', 'news'];
async function check(page) {
  const at = {};
  for (const p of PAGES) {
    await go(page, `#/${p}`);
    const nav = hook(page, 'subnav', `[data-on="${p}"]`);
    await expect(nav).toBeVisible();
    await page.waitForLoadState('networkidle');       // 內容載進來之後捲軸才會出現
    const b = await nav.boundingBox();
    expect(await nav.evaluate(e => e.scrollWidth - e.clientWidth), '六個分頁都要看得到，不用左右滑').toBeLessThanOrEqual(0);
    at[p || 'today'] = [b.x, b.y, b.width].map(Math.round).join(',');
  }
  expect(at).toEqual(Object.fromEntries(Object.keys(at).map(k => [k, at.today])));
}
test('總覽的六個子頁：分頁列停在同一個位置 @phone', async ({ page }) => { await open(page); await check(page); });
test('總覽的六個子頁：寬螢幕也一樣', async ({ page }) => { await page.setViewportSize({ width: 1920, height: 950 }); await open(page); await check(page); });
