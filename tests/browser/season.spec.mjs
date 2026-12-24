// 季節性頁：要先同意完整歷史；換月份、年數、含不含股利。
import { test, expect, open, go, openChart, hook, finmind } from './helpers.mjs';

const stat = (page, m) => hook(page, 'season-stat', `[data-m="${m}"]`);

test('季節性：同意前不連出去，同意後算出 12 個月 @phone', async ({ page }) => {
  const asked = await finmind(page, '2330');
  await open(page, '#/season/2330');
  await expect(hook(page, 'season-open-long')).toBeVisible();
  expect(asked).toEqual([]);
  await hook(page, 'season-open-long').click();
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'season-stat')).toHaveCount(12);
  // 假資料從 2021-01 到 2026-05，本站的資料從 2026-06 接上，接不起來的六月不算，十二月還沒過完
  await expect(stat(page, 2)).toHaveAttribute('data-years', '6');
  await expect(stat(page, 6)).toHaveAttribute('data-years', '5');
  await expect(stat(page, 12)).toHaveAttribute('data-years', '5');
  await expect(hook(page, 'season-year')).toHaveCount(6);
  await expect(hook(page, 'season-say')).toHaveAttribute('data-best', /^\d+$/);
  await expect(hook(page, 'season-few')).toBeVisible();              // 不到 10 年要提醒
  expect(await hook(page, 'season-chart').locator('circle').count()).toBeGreaterThan(50);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 三種參考價都查過
  for (const set of ['TaiwanStockDividendResult', 'TaiwanStockCapitalReductionReferencePrice', 'TaiwanStockSplitPrice']) expect(asked).toContain(`${set} 2330`);
});

test('季節性：選月份、換成不含股利，數字一致', async ({ page }) => {
  await finmind(page, '2330');
  await open(page, '#/season/2330');
  await hook(page, 'season-open-long').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'season-one')).toHaveAttribute('data-m', '12');     // 一開始是現在這個月
  await hook(page, 'season-month', '[data-m="3"]').click();
  await expect(hook(page, 'season-one')).toHaveAttribute('data-m', '3');
  await expect(hook(page, 'season-month', '[data-m="3"]')).toHaveAttribute('aria-pressed', 'true');
  await hook(page, 'season-key-raw').click();
  await expect(hook(page, 'season-key-raw')).toHaveAttribute('aria-pressed', 'true');
  await expect(hook(page, 'season-one')).toHaveAttribute('data-m', '3');
  // 逐年表的三月平均起來，要等於統計表的平均
  const cells = await hook(page, 'season-year').evaluateAll(l => l.map(r => r.querySelectorAll('td')[2].dataset.v).filter(Boolean).map(Number));
  const avg = Number(await stat(page, 3).getAttribute('data-avg'));
  expect(cells).toHaveLength(Number(await stat(page, 3).getAttribute('data-years')));
  expect(cells.reduce((a, b) => a + b, 0) / cells.length).toBeCloseTo(avg, 3);
  await expect(hook(page, 'season-years-10')).toHaveCount(0);        // 只有六年，沒有「10 年」可以選
});

test('季節性：查不到參考價就不顯示數字，可以再試', async ({ page }) => {
  await finmind(page, '2330');
  let block = true;
  await page.route(/TaiwanStockDividendResult/, r => (block ? r.fulfill({ status: 402, json: { status: 402 }, headers: { 'access-control-allow-origin': '*' } }) : r.fallback()));
  await open(page, '#/season/2330');
  await hook(page, 'season-open-long').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'season-error')).toBeVisible();
  await expect(hook(page, 'season-stat')).toHaveCount(0);
  block = false;
  await hook(page, 'season-error').locator('button').click();
  await expect(hook(page, 'season-stat')).toHaveCount(12);
});

test('從線圖右側打開季節性，再換一檔', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'open-season').click();
  await expect(hook(page, 'season-body')).toHaveAttribute('data-code', '2330');
  await go(page, '#/season/2317');
  await expect(hook(page, 'season-body')).toHaveAttribute('data-code', '2317');
});
