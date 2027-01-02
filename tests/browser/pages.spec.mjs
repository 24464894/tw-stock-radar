// 每一頁都打得開、有內容、手機上不會左右捲動。
import { test, expect, open, go, hook, snapshot, stock, painted, stored } from './helpers.mjs';

const PAGES = [
  ['overview', '#/', 'rank-row'], ['today', '#/today', 'today-row'], ['chart', '#/chart/2330', 'chart-canvas'], ['screener', '#/screener', 'screen-count'], ['chips', '#/chips', 'chips-scatter'],
  ['alerts', '#/alerts', 'alert-form'], ['strategy', '#/strategy', 'st-source'], ['paper', '#/paper', 'sim-strategy'], ['holdings', '#/holdings', 'holdings-add'], ['risk', '#/holdings/analysis', 'rk-holdings'], ['dividends', '#/dividends', 'dv-holdings'], ['heatmap', '#/heatmap', 'heat-canvas'],
  ['breadth', '#/breadth', 'chart-canvas'], ['calendar', '#/calendar', 'cal-exdiv'], ['news', '#/news', 'news-row'], ['recap', '#/recap', 'recap-pick'], ['fund', '#/fund/2330', 'fund-peers'], ['season', '#/season/2330', 'season-body'], ['dca', '#/dca/2330', 'dca-value'],
  ['us', '#/us', 'us-canvas'], ['about', '#/about', null], ['account', '#/account', 'form-login'], ['admin', '#/admin', null],
];

for (const [name, hash, has] of PAGES) {
  test(`打得開：${name} @phone`, async ({ page }) => {
    await open(page, hash);
    const view = hook(page, `page-${name}`);
    await expect(view).toBeVisible();
    if (has) await expect(hook(view, has).first()).toBeVisible();
    await expect(view).not.toBeEmpty();
    for (const [other] of PAGES) if (other !== name) await expect(hook(page, `page-${other}`)).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  });
}

test('從一頁走到每一頁，再回到線圖', async ({ page }) => {
  await open(page);
  for (const [name, hash] of PAGES) { await go(page, hash); await expect(hook(page, `page-${name}`)).toBeVisible(); }
  await go(page, '#/chart');
  await painted(hook(hook(page, 'page-chart'), 'chart-canvas'));
});

test('總覽：漲跌家數跟資料一樣，點排行打開線圖', async ({ page }) => {
  await open(page);
  const rows = snapshot.stocks.filter(s => /^\d{4}$/.test(s.code) && !s.code.startsWith('00') && s.chg_pct !== null);
  await expect(hook(page, 'breadth-up')).toHaveAttribute('data-n', String(rows.filter(s => s.chg_pct > 0).length));
  await expect(hook(page, 'breadth-down')).toHaveAttribute('data-n', String(rows.filter(s => s.chg_pct < 0).length));
  const best = rows.filter(s => s.volume >= 500).sort((a, b) => b.chg_pct - a.chg_pct)[0];
  await expect(hook(page, 'rank-row').first()).toHaveAttribute('data-code', best.code);
  await hook(page, 'rank-row').first().click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', best.code);
});

test('搜尋股票：代號、名稱、鍵盤 @phone', async ({ page }) => {
  await open(page);
  const input = hook(page, 'search-input');
  await input.fill('2330');
  await expect(hook(page, 'search-hit').first()).toHaveAttribute('data-code', '2330');
  await input.press('Enter');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  await input.fill(stock('6488').name);
  await hook(page, 'search-hit').first().click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '6488');
});

test('自選清單：加入、移除，重新整理還在', async ({ page }) => {
  await open(page, '#/chart/1103');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '1103');
  const row = hook(page, 'watch-row', '[data-code="1103"]');
  await expect(row).toHaveCount(0);
  await hook(page, 'watch-add').click();
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  expect(await stored(page, 'tw-stock-radar.watchlist')).toContain('1103');
  await row.hover();                 // 移除鈕滑過去才出現
  await hook(row, 'watch-remove').click();
  await expect(row).toHaveCount(0);
  expect(await stored(page, 'tw-stock-radar.watchlist')).not.toContain('1103');
  await hook(page, 'watch-row', '[data-code="2317"]').click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2317');
});

test('找不到的代號不會壞掉', async ({ page }) => {
  await open(page, '#/chart/9999');
  await expect(hook(page, 'toast')).toBeVisible();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
});

test('網站介紹：載入後在總覽最下面，連結都能用 @phone', async ({ page }) => {
  await open(page);
  const intro = hook(page, 'site-intro');
  await expect(hook(page, 'rank-row').first()).toBeVisible();
  await expect(intro).toHaveCount(1);
  expect(await intro.evaluate(el => el.parentElement.classList.contains('ov') && el === el.parentElement.lastElementChild)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const links = await intro.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')));
  for (const href of links) {
    await go(page, '#/');
    await intro.locator(`a[href="${href}"]`).click();
    if (href === '#/tour') { await expect(hook(page, 'tour')).toHaveAttribute('data-step', 'candle'); await hook(page, 'tour-end').click(); continue; }      // 導覽沒有自己的頁面，會在線圖頁開始
    await expect(hook(page, `page-${href.slice(2)}`)).toBeVisible();
  }
});

test('資料檔只下載到一半：介紹還在，也說資料沒有載入 @phone', async ({ page }) => {
  await page.route('**/data/snapshot.json', r => r.fulfill({ contentType: 'application/json', body: '{"date":"2026-12-23","stocks":[{"code":"23' }));
  await page.goto('#/');
  await expect(hook(page, 'load-error')).toBeVisible();
  await expect(hook(page, 'site-intro')).toBeVisible();
});

test('直接打開其他頁：讀資料時不會先閃首頁的介紹', async ({ page }) => {
  let release; const wait = new Promise(r => { release = r; });
  await page.route('**/data/snapshot.json', async r => { await wait; await r.continue(); });
  await page.goto('#/screener');
  await expect(hook(page, 'site-intro')).toBeHidden();
  release();
  await expect(hook(page, 'screen-count')).toBeVisible();
  await go(page, '#/');
  await expect(hook(page, 'site-intro')).toBeVisible();
});
