// 美股（試用）：排行、篩選、搜尋、換股票、30 分 K 和日 K，還有條款規定要放的文字。
import { readFileSync } from 'node:fs';
import { test, expect, open, hook, painted } from './helpers.mjs';

const doc = JSON.parse(readFileSync(new URL('./.data/us/daily.json', import.meta.url), 'utf8'));
const chg = s => (s.bars[4][3] / s.bars[3][3] - 1) * 100;

test('美股：來源文字、排行、篩選、搜尋、線圖 @phone', async ({ page }) => {
  await open(page, '#/us');
  const credit = hook(page, 'us-credit');
  await expect(credit).toHaveText('Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the IEX Historical Data Terms of Use.');
  await expect(credit.locator('a')).toHaveAttribute('href', 'https://www.iex.io/legal/hist-data-terms');
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'NVDA');
  const list = hook(page, 'us-rows').locator('xpath=ancestor::div[1]');
  expect(await list.evaluate(e => e.scrollWidth - e.clientWidth), '排行表不能超出卡片').toBeLessThanOrEqual(0);
  await expect(hook(page, 'us-yahoo')).toHaveAttribute('href', 'https://finance.yahoo.com/quote/NVDA/');
  const canvas = hook(page, 'us-canvas');
  await expect(canvas).toHaveAttribute('data-n', '65');
  await painted(canvas.locator('canvas'));
  await hook(page, 'us-tf-day').click();
  await expect(canvas).toHaveAttribute('data-n', '5');

  await hook(page, 'us-sort-up').click();
  const best = [...doc.stocks].sort((a, b) => chg(b) - chg(a))[0];
  await expect(hook(page, 'us-row').first()).toHaveAttribute('data-code', best.code);
  await hook(page, 'us-min-chg').fill('1');
  await expect(hook(page, 'us-count')).toHaveAttribute('data-n', String(doc.stocks.filter(s => chg(s) >= 1).length));
  await hook(page, 'us-min-chg').fill('');
  await hook(page, 'us-q').fill('積');
  await hook(page, 'us-row').first().click();
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'TSM');
});

test('美股：沒有的代號、只有日 K 的股票', async ({ page }) => {
  await open(page, '#/us/ZZZZ');
  await expect(hook(page, 'us-lost')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/us/T001'; });
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'T001');
  await expect(hook(page, 'us-canvas')).toHaveAttribute('data-tf', 'day');
});
