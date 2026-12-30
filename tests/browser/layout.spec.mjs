// 分頁列的位置：切換時要停在同一個地方。這裡測的就是位置，所以是「測試不認位置」的例外。
import { test, expect, open, go, hook } from './helpers.mjs';

// 測試用的瀏覽器平常不畫捲軸。使用者的會畫，而且會把內容往左推，所以這裡要打開
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

// 每一頁都等內容出現再量：載入中會重畫，而且內容夠長才會有捲軸
const PAGES = { overview: ['', 'open-recap'], today: ['today', 'today-row'], recap: ['recap', 'recap'], heatmap: ['heatmap', 'heat-canvas'], breadth: ['breadth', 'chart-canvas'], calendar: ['calendar', 'cal-exdiv'], news: ['news', 'news-row'] };
async function check(page) {
  const at = {}, hidden = {};
  for (const [name, [hash, ready]] of Object.entries(PAGES)) {
    await go(page, `#/${hash}`);
    const view = hook(page, `page-${name}`);
    await expect(hook(view, ready).first()).toBeVisible();
    [at[name], hidden[name]] = await hook(view, 'subnav').evaluate(e => { const b = e.getBoundingClientRect(); return [[b.x, b.y, b.width].map(Math.round).join(','), Math.max(0, e.scrollWidth - e.clientWidth)]; });
  }
  expect(at).toEqual(Object.fromEntries(Object.keys(at).map(k => [k, at.overview])));
  expect(Math.max(...Object.values(hidden)), '七個分頁都要看得到，不用左右滑').toBe(0);
}
test('總覽的七個子頁：分頁列停在同一個位置 @phone', async ({ page }) => { await open(page); await check(page); });
test('總覽的七個子頁：寬螢幕也一樣', async ({ page }) => { await page.setViewportSize({ width: 1920, height: 950 }); await open(page); await check(page); });

test('搜尋的下拉選單整個在畫面裡 @phone', async ({ page }) => {
  await open(page);
  await hook(page, 'search-input').fill('2');
  await expect(hook(page, 'search-hit').first()).toBeVisible();
  const [left, right] = await hook(page, 'search-results').evaluate(e => { const b = e.getBoundingClientRect(); return [b.left, innerWidth - b.right]; });
  expect(Math.min(left, right), '代號和市場都要看得到').toBeGreaterThanOrEqual(0);
});
test('個股頁：小筆電上每個畫線工具都看得到，不會被蓋住', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page, '#/chart/2330');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  await expect.poll(() => page.locator('#wb-rail').evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
});
