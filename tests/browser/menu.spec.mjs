// 上方選單：每一項到得了、展開和收合、鍵盤、放得下，以前存的網址照樣能開而且亮對的那一項。
import { test, expect, open, go, hook, signIn, ADMIN } from './helpers.mjs';

const nav = page => page.locator('#main-nav'), item = (page, id) => nav(page).locator(`[data-nav="${id}"]`);
const group = (page, id) => nav(page).locator('details', { has: page.locator(`[data-nav="${id}"]`) });
const openGroups = page => nav(page).locator('details[open]');
/** 選單的每一項：打開哪一頁 */
const ITEMS = { overview: 'overview', chart: 'chart', screener: 'screener', chips: 'chips', strategy: 'strategy', shared: 'strategy', indicator: 'chart', 'shared-ind': 'strategy', paper: 'paper', holdings: 'holdings', dividends: 'dividends', alerts: 'alerts', community: 'community', us: 'us' };

test('每一項都按得到，按了選單會收起來 @phone', async ({ page }) => {
  await open(page, '#/about');
  expect((await nav(page).locator('a:not([hidden])').evaluateAll(as => as.map(a => a.dataset.nav))).sort()).toEqual(Object.keys(ITEMS).sort());
  for (const [id, view] of Object.entries(ITEMS)) {
    const g = group(page, id), inside = await g.count();
    if (inside) { await expect(item(page, id)).toBeHidden(); await g.locator('summary').click(); }
    await item(page, id).click();
    await expect(hook(page, `page-${view}`)).toBeVisible();
    await expect(openGroups(page)).toHaveCount(0);
    await expect(item(page, id)).toHaveAttribute('aria-current', 'page');
    if (inside) await expect(g).toHaveClass(/active/);
    await expect(page.locator('[aria-current="page"][data-nav]')).toHaveCount(1);
  }
});

test('「自己寫的指標」打開線圖的指標選單', async ({ page }) => {
  await open(page);
  await group(page, 'indicator').locator('summary').click();
  await item(page, 'indicator').click();
  await expect(hook(page, 'popover')).toBeVisible();
  await expect(hook(page, 'mine-new')).toBeVisible();
  await page.keyboard.press('Escape');
  await item(page, 'chart').click();                              // 網址一樣，也要亮回「個股」
  await expect(item(page, 'chart')).toHaveClass(/active/);
});

test('一次只開一組，點外面、按 Esc 會關 @phone', async ({ page, isMobile }) => {
  await open(page, '#/chart/2330');
  const a = group(page, 'screener'), b = group(page, 'alerts');
  await a.locator('summary').click(); await expect(item(page, 'screener')).toBeVisible();
  await b.locator('summary').click(); await expect(item(page, 'alerts')).toBeVisible(); await expect(item(page, 'screener')).toBeHidden();
  await b.locator('summary').click(); await expect(openGroups(page)).toHaveCount(0);
  await a.locator('summary').click();
  const box = await hook(page, 'chart-canvas').first().boundingBox();
  if (isMobile) await page.touchscreen.tap(box.x + box.width - 20, box.y + box.height - 20); else await page.mouse.click(box.x + box.width - 20, box.y + box.height - 20);
  await expect(openGroups(page)).toHaveCount(0);
  await a.locator('summary').click(); await page.keyboard.press('Escape');
  await expect(openGroups(page)).toHaveCount(0);
});

test('只用鍵盤也能選', async ({ page }) => {
  await open(page);
  const s = group(page, 'strategy').locator('summary');
  await s.focus(); await page.keyboard.press('Enter');
  await expect(item(page, 'strategy')).toBeVisible();
  await page.keyboard.press('ArrowDown'); await expect(item(page, 'strategy')).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(item(page, 'shared')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(s).toBeFocused(); await expect(item(page, 'shared')).toBeHidden();
  await page.keyboard.press('ArrowDown'); await expect(item(page, 'strategy')).toBeFocused();
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');           // 走出這一組就收起來
  await expect(openGroups(page)).toHaveCount(0);
  await s.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(hook(page, 'page-strategy')).toBeVisible();
});

test('放得下：最上層不用左右滑，打開的選單整個在畫面裡 @phone', async ({ page, isMobile }) => {
  await open(page);
  for (const width of isMobile ? [430, 390, 360] : [1920, 1440, 1100, 1024, 800]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await nav(page).evaluate(e => e.scrollWidth - e.clientWidth), `寬 ${width}`).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `寬 ${width}：整頁不能左右捲動`).toBeLessThanOrEqual(0);
    for (const s of await nav(page).locator('summary').all()) {
      await s.click();
      const [l, r, t] = await openGroups(page).evaluate(g => { const b = g.querySelector('.nav-menu').getBoundingClientRect(); return [b.left, innerWidth - b.right, b.top - g.querySelector('summary').getBoundingClientRect().bottom]; });
      expect(Math.min(l, r), `寬 ${width}`).toBeGreaterThanOrEqual(0); expect(t).toBeGreaterThanOrEqual(0);
    }
    await page.keyboard.press('Escape');
  }
});

test('以前存的網址都還能開，選單亮對的那一項 @phone', async ({ page }) => {
  await open(page);
  const OLD = [['#/today', 'today', 'overview'], ['#/recap', 'recap', 'overview'], ['#/heatmap', 'heatmap', 'overview'], ['#/breadth', 'breadth', 'overview'], ['#/calendar', 'calendar', 'overview'], ['#/news', 'news', 'overview'], ['#/chart/2330', 'chart', 'chart'], ['#/stock/2330', 'chart', 'chart'], ['#/fund/2330', 'fund', 'chart'], ['#/season/2330', 'season', 'chart'], ['#/dca/2330', 'dca', 'chart'],
    ['#/screener', 'screener', 'screener'], ['#/chips', 'chips', 'chips'], ['#/strategy', 'strategy', 'strategy'], ['#/strategy/public', 'strategy', 'shared'], ['#/chart?ind=new', 'chart', 'indicator'], ['#/paper', 'paper', 'paper'], ['#/paper/manual', 'paper', 'paper'], ['#/paper?code=2330', 'paper', 'paper'], ['#/paper/test?code=2330', 'paper', 'paper'],
    ['#/holdings', 'holdings', 'holdings'], ['#/dividends', 'dividends', 'dividends'], ['#/alerts', 'alerts', 'alerts'], ['#/mail-on', 'mail', 'alerts'], ['#/community', 'community', 'community'], ['#/community?code=2330', 'community', 'community'], ['#/us', 'us', 'us'], ['#/us/NVDA', 'us', 'us'], ['#/about', 'about', 'about'], ['#/account', 'account', 'account']];
  for (const [hash, view, on] of OLD) {
    await go(page, hash);
    await expect(hook(page, `page-${view}`), hash).toBeVisible();
    await expect(page.locator(`[data-nav="${on}"]`), hash).toHaveClass(/active/);
  }
});

test('資料說明和管理：手機、電腦都找得到 @phone', async ({ page, isMobile }) => {
  await signIn(page, ADMIN, { role: 'admin' });
  await (isMobile ? hook(page, 'about-link') : page.locator('[data-rail="about"]')).click();
  await expect(hook(page, 'page-about')).toBeVisible();
  await hook(page, 'admin-link').click();
  await expect(hook(page, 'admin-find')).toBeVisible();
  expect(await nav(page).evaluate(e => e.scrollWidth - e.clientWidth), '管理員多一項也放得下').toBeLessThanOrEqual(0);
});
