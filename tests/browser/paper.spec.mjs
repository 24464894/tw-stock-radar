// 模擬交易的「自己下單」：開始、下單、取消、成交、賣出、匯出、重來。
import { test, expect, open, go, hook, stored, daily, downloaded, csvRows } from './helpers.mjs';

const KEY = 'tw-stock-radar.doc.paper/main';
const form = page => hook(page, 'paper-form');

test('開始、下單、取消，重新整理還在 @phone', async ({ page }) => {
  await open(page, '#/paper/manual');
  await page.locator('[name=cash]').fill('500000');
  await hook(page, 'paper-start').click();
  await expect(hook(page, 'paper-book')).toHaveAttribute('data-equity', '500000');
  await form(page).locator('[name=code]').fill('2330');
  await form(page).locator('[name=qty]').fill('1000');
  await hook(page, 'paper-send').click();
  await expect(hook(page, 'paper-wait')).toHaveCount(1);
  const s = await stored(page, KEY);
  expect(s).toMatchObject({ v: 1, cash: 500000, discount: 60, orders: [{ code: '2330', side: 'buy', type: 'open', qty: 1000, st: 'wait' }] });
  await page.reload();
  await expect(hook(page, 'paper-wait')).toHaveCount(1);
  await hook(page, 'paper-cancel').click();
  await expect(hook(page, 'paper-wait')).toHaveCount(0);
  expect((await stored(page, KEY)).orders[0].st).toBe('cancel');
});

test('以前下的單會用真的開盤價成交，賣出、匯出、重來', async ({ page }) => {
  const bars = daily('2330').bars, day = bars.at(-3), before = bars.at(-4)[0], at = Date.parse(`${before}T20:00:00+08:00`);
  await open(page, '#/paper/manual', { store: { [KEY]: { v: 1, cash: 1000000, discount: 60, at: at - 3600e3, divs: [], orders: [{ id: 'p1', code: '2330', side: 'buy', type: 'open', qty: 2000, at, st: 'wait' }] } } });
  await expect(hook(page, 'paper-pos')).toHaveAttribute('data-code', '2330');
  const o = (await stored(page, KEY)).orders[0], fee = Math.max(20, Math.floor(2000 * day[1] * 0.001425 * 0.6));
  expect(o).toMatchObject({ st: 'done', d: day[0], px: day[1], fee, tax: 0 });
  await expect(hook(page, 'paper-book')).toHaveAttribute('data-cash', String(Math.round(1000000 - 2000 * day[1] - fee)));
  await expect(hook(page, 'paper-book')).toHaveAttribute('data-equity', String(Math.round(1000000 - 2000 * day[1] - fee + 2000 * bars.at(-1)[4])));
  await hook(page, 'paper-sell').click();
  await expect(form(page).locator('[name=qty]')).toHaveValue('2000');
  await hook(page, 'paper-send').click();
  await expect(hook(page, 'paper-wait')).toHaveCount(1);
  expect((await stored(page, KEY)).orders[1]).toMatchObject({ side: 'sell', qty: 2000, st: 'wait' });
  await form(page).locator('[name=qty]').fill('999999');          // 庫存不夠要擋
  await hook(page, 'paper-side-sell').click();
  await hook(page, 'paper-send').click();
  await expect(form(page).locator('[role=alert]')).not.toBeEmpty();
  expect(csvRows(await downloaded(page, () => hook(page, 'paper-csv').click()))).toHaveLength(3);
  await hook(page, 'paper-reset').click();
  await hook(page, 'dialog').locator('[name=cash]').fill('300000');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'paper-book')).toHaveAttribute('data-equity', '300000');
});

test('限價單和從線圖帶代號過來', async ({ page }) => {
  await open(page, '#/paper?code=6488', { store: { [KEY]: { v: 1, cash: 1000000, discount: 60, at: Date.parse('2026-12-23T18:00:00+08:00'), orders: [], divs: [] } } });
  await expect(form(page).locator('[name=code]')).toHaveValue('6488');
  await expect(form(page).locator('[name=limit]')).toBeHidden();
  await form(page).locator('[name=type]').selectOption('limit');
  await form(page).locator('[name=limit]').fill('12.5');
  await hook(page, 'paper-send').click();
  await expect(hook(page, 'paper-wait')).toHaveCount(1);
  expect((await stored(page, KEY)).orders[0]).toMatchObject({ code: '6488', type: 'limit', limit: 12.5 });
});

test('個股頁下單：跟模擬交易頁同一本帳，也能取消 @phone', async ({ page }) => {
  await open(page, '#/chart/2330');
  await hook(page, 'quick-start').click();
  const f = hook(page, 'quick-form'), close = daily('2330').bars.at(-1)[4];
  await f.locator('[data-part="50"]').click();
  const qty = Number(await f.locator('[name=qty]').inputValue());
  expect(qty).toBeGreaterThan(0); expect(qty * close).toBeLessThanOrEqual(500000);
  await hook(page, 'quick-type-limit').click();
  await f.locator('[name=limit]').fill('10');
  await hook(page, 'quick-send').click();
  await expect(hook(page, 'quick-wait')).toHaveAttribute('data-code', '2330');
  expect((await stored(page, KEY)).orders).toMatchObject([{ code: '2330', side: 'buy', type: 'limit', limit: 10, qty, st: 'wait' }]);
  await hook(page, 'quick-sell').click(); await f.locator('[name=qty]').fill('1000');
  await hook(page, 'quick-send').click();
  await expect(f.locator('[role=alert]')).not.toBeEmpty();      // 沒有庫存不能賣
  await go(page, '#/paper/manual');
  await expect(hook(page, 'paper-wait')).toHaveAttribute('data-code', '2330');
  await go(page, '#/chart/2330');
  await hook(page, 'quick-cancel').click();
  await expect(hook(page, 'quick-wait')).toHaveCount(0);
  expect((await stored(page, KEY)).orders[0].st).toBe('cancel');
});

test('個股頁左邊的排行和行情帶：點了換股票', async ({ page }) => {
  await open(page, '#/chart/2330');
  await hook(page, 'list-up').click();
  const row = hook(page, 'list-row').first(), code = await row.getAttribute('data-code');
  await row.click();
  await expect(page).toHaveURL(new RegExp(`#/chart/${code}$`));
  await hook(page, 'tape-item').first().click();
  await expect(page).not.toHaveURL(new RegExp(`#/chart/${code}$`));
});
