// ETF 專區：分類、排序、並排比較，和財報、搜尋、股利的連動。一個測試走完，省時間。
import { readFileSync } from 'node:fs';
import { test, expect, open, go, hook, stock } from './helpers.mjs';

const official = JSON.parse(readFileSync(new URL('./.data/etf.json', import.meta.url), 'utf8')).rows;
const codes = page => hook(page, 'etf-row').evaluateAll(r => r.map(x => x.dataset.code));

test('ETF 專區：分類、排序、並排比較，數字跟資料一樣 @phone', async ({ page }) => {
  await open(page, '#/etf');
  await expect(hook(page, 'etf-table')).toHaveAttribute('data-n', '5');
  for (const [g, want] of Object.entries({ broad: ['0050'], income: ['00878'], bond: ['00679B'], lev: ['00631L'], active: ['00980A'] })) {
    await hook(page, `etf-group-${g}`).click();
    expect(await codes(page), g).toEqual(want);
  }
  await expect(hook(page, 'etf-group-other')).toBeDisabled();
  await hook(page, 'etf-group-all').click();
  // 淨值和費用：費用先看低的，再按一次反過來，沒有資料的都排最後
  await hook(page, 'etf-view-cost').click();
  await hook(page, 'etf-sort-fee').click();
  const byFee = Object.keys(official).sort((a, b) => official[a].fee[1] - official[b].fee[1]);
  expect(await codes(page)).toEqual([...byFee, '00980A']);
  await hook(page, 'etf-sort-fee').click();
  expect(await codes(page)).toEqual([...byFee.reverse(), '00980A']);
  await expect(hook(page, 'etf-row', '[data-code="00878"]').locator('[data-k="nav"]')).toContainText(official['00878'].nav[1].toFixed(2));
  // 選兩檔並排，網址記得住，重新整理還在
  for (const c of ['0050', '00679B']) await hook(page, 'etf-row', `[data-code="${c}"]`).locator('[data-hook="etf-pick"]').check();
  await expect(hook(page, 'etf-compare')).toHaveAttribute('data-n', '2');
  expect(page.url()).toContain('c=0050,00679B');
  await page.reload();
  await expect(hook(page, 'etf-compare-head')).toHaveCount(2);
  await expect(hook(hook(page, 'etf-compare-head').first(), 'logo').locator('img')).toBeVisible();
  await expect(hook(page, 'etf-compare')).toContainText(String(stock('00679B').close));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 財報頁的 ETF 換成官方資料的卡片，按回來帶著那一檔；搜尋也找得到這一頁
  await hook(page, 'etf-compare-head').first().locator('a').click();
  await expect(hook(hook(page, 'page-fund'), 'etf-facts')).toContainText(official['0050'].index);
  await hook(page, 'open-etf').click();
  await expect(hook(page, 'etf-compare-head')).toHaveCount(1);       // 換頁後資料讀好才重畫，先等舊的兩檔換掉
  await expect(hook(page, 'etf-compare-head')).toHaveAttribute('data-code', '0050');
  await hook(page, 'etf-clear').click();
  await expect(hook(page, 'etf-compare')).toHaveCount(0);
  await go(page, '#/');
  await hook(page, 'search-input').fill('ETF');
  await hook(page, 'search-etf').click();
  await expect(hook(page, 'page-etf')).toBeVisible();
  await hook(page, 'etf-row', '[data-code="00878"]').locator('td').nth(1).click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '00878');
});
