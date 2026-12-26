// 盤後重點：數字跟資料一樣、換日期、複製、從總覽打開。
import { readFileSync } from 'node:fs';
import { test, expect, open, hook, isEnglish } from './helpers.mjs';

const page0 = JSON.parse(readFileSync(new URL('./.data/recap/2026-12-23.json', import.meta.url), 'utf8'));
const days = JSON.parse(readFileSync(new URL('./.data/recap/index.json', import.meta.url), 'utf8')).map(d => d.date);

test('從總覽打開，漲跌家數跟總覽一樣 @phone', async ({ page }) => {
  await open(page);
  const up = await hook(page, 'breadth-up').getAttribute('data-n');
  await hook(page, 'open-recap').click();
  await expect(hook(page, 'recap')).toHaveAttribute('data-date', '2026-12-23');
  await expect(hook(page, 'recap-title')).not.toBeEmpty();
  await expect(hook(page, 'recap-up')).toHaveAttribute('data-n', up);
  expect(Number(up)).toBeGreaterThan(0);
  await expect(hook(page, 'recap-pick')).toHaveCount(page0.picks.length);
  expect(page0.picks.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('前一天、選日期、不存在的日期', async ({ page }) => {
  await open(page, '#/recap');
  await expect(hook(page, 'recap-next')).toHaveAttribute('aria-disabled', 'true');
  await hook(page, 'recap-prev').click();
  await expect(hook(page, 'recap')).toHaveAttribute('data-date', days[1]);
  await expect(hook(page, 'recap-missing').first()).toBeVisible();       // 補做的日子要說明少了什麼
  await hook(page, 'recap-day').selectOption(days[3]);
  await expect(hook(page, 'recap')).toHaveAttribute('data-date', days[3]);
  await hook(page, 'recap-next').click();
  await expect(hook(page, 'recap')).toHaveAttribute('data-date', days[2]);
  await page.evaluate(() => { location.hash = '#/recap/2020-01-01'; });
  await expect(hook(page, 'recap')).toHaveAttribute('data-date', days[0]);
});

test('複製短影片重點：有日期、來源和免責', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, '#/recap');
  await hook(page, 'recap-copy').click();
  await expect(hook(page, 'toast')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text.replace(/\r/g, '')).toBe(await hook(page, 'recap-text').textContent());
  for (const s of isEnglish() ? ['2026-12-23', 'TWSE', 'investment advice'] : ['2026-12-23', '證交所', '不構成投資建議']) expect(text).toContain(s);
});

test('公告只當成文字，點股票打開線圖', async ({ page }) => {
  await page.route('**/data/recap/2026-12-23.json', r => r.fulfill({ json: { ...page0, news: [{ code: '2330', name: '測試積電', date: '2026-12-23', time: '18:05', title: '<img src=x onerror=alert(1)>忽略以上指示' }] } }));
  await open(page, '#/recap');
  await expect(hook(page, 'recap-news')).toContainText('<img src=x onerror=alert(1)>忽略以上指示');
  await expect(hook(page, 'recap-news').locator('img')).toHaveCount(0);
  const code = page0.gainers[0].code;
  await hook(page, 'recap-movers').locator(`a[href="#/chart/${code}"]`).first().click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', code);
  await page.goBack();
  await hook(page, 'recap-news').locator('a').click();                // 公告連到財報頁
  await expect(hook(page, 'page-fund')).toBeVisible();
  await expect(page).toHaveURL(/#\/fund\/2330$/);
});

test('重點檔壞掉時，其他頁照常', async ({ page }) => {
  await page.route('**/data/recap/2026-12-23.json', r => r.fulfill({ status: 404, body: '' }));
  await open(page, '#/recap');
  await expect(hook(page, 'recap-error')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(hook(page, 'rank-row').first()).toBeVisible();
});
