// 策略：中文規則和 Pine 的檢查、回測、選股、存檔、版本，公開、檢舉、下架。
import { test, expect, open, go, hook, snapshot, stored, signIn, downloaded, csvRows, finmind, USER, ADMIN } from './helpers.mjs';

const RULE = '買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))\n停損: 8%\n';
const PINE = '//@version=6\nstrategy("x", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=90)\nif ta.crossover(ta.sma(close, 5), ta.sma(close, 20))\n    strategy.entry("a", strategy.long)\nif ta.crossunder(ta.sma(close, 5), ta.sma(close, 20))\n    strategy.close("a")\nplot(ta.sma(close, 5))\n';
const check = (page, ok) => expect(hook(page, 'st-check')).toHaveAttribute('data-ok', String(ok));
const result = page => hook(page, 'bt-result');
async function write(page, text) { await hook(page, 'st-source').fill(text); await check(page, true); }

test('中文規則：檢查、全市場回測、單一股票、下載明細 @phone', async ({ page }) => {
  await open(page, '#/strategy');
  await hook(page, 'st-source').fill('買進: 不存在的東西(5)');
  await check(page, false);
  await write(page, RULE);
  await hook(page, 'set-universe').selectOption('all');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 20000 });
  const n = Number(await result(page).getAttribute('data-trades'));
  expect(n).toBeGreaterThan(20);
  expect(Number(await result(page).getAttribute('data-return'))).not.toBeNaN();
  expect(csvRows(await downloaded(page, () => hook(page, 'bt-csv').click()))).toHaveLength(n + 1);
  await hook(page, 'set-universe').selectOption('single');
  await hook(page, 'set-code').fill('2317'); await hook(page, 'set-code').blur();
  await hook(page, 'run-backtest').click();
  await expect.poll(async () => Number(await result(page).getAttribute('data-trades'))).toBeLessThan(20);
  for (const row of await hook(page, 'bt-trade').all()) await expect(row).toHaveAttribute('data-code', '2317');
});

test('用策略選今天符合的股票', async ({ page }) => {
  await open(page, '#/strategy');
  await write(page, '買進: 收盤 > 均線(20)\n賣出: 收盤 < 均線(20)\n');
  await hook(page, 'set-universe').selectOption('all');
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toBeVisible({ timeout: 20000 });
  expect(Number(await hook(page, 'scan-result').getAttribute('data-n'))).toBe(await hook(page, 'scan-row').count());
  await hook(page, 'scan-row').first().click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', /^\d{4}$/);
});

test('季報條件：選股跟選股頁一樣，單一股票打開完整歷史可以回測多年', async ({ page }) => {
  await finmind(page, '2330');
  await open(page, '#/strategy');
  await write(page, '買進: 累計EPS >= 5 而且 累計營收年增 >= 0\n最長持有: 20\n');
  await hook(page, 'set-universe').selectOption('all');
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toHaveAttribute('data-n', String(snapshot.stocks.filter(s => s.eps_ytd >= 5 && s.rev_cum_yoy >= 0).length), { timeout: 20000 });
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toHaveAttribute('data-trades', '0', { timeout: 20000 });   // 本站剛開始存季報，以前的日子不能算成立
  await go(page, '#/fund/2330');
  await hook(page, 'fund-open-long').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'fund-table')).toBeVisible();
  await go(page, '#/strategy');
  await write(page, '買進: 單季EPS > 0 而且 EPS年增 > 0\n最長持有: 20\n');
  await hook(page, 'set-universe').selectOption('single');
  await hook(page, 'run-backtest').click();
  await expect.poll(async () => Number(await result(page).getAttribute('data-trades')), { timeout: 20000 }).toBeGreaterThan(10);
  // 2021 年的季報沒有去年可以比，2022 年第 1 季要到 5/15 之後才看得到
  await expect.poll(() => hook(page, 'bt-trade').last().innerText()).toMatch(/2022-05-1[6-9]/);
});

test('Pine Script：在隔離區裡回測', async ({ page }) => {
  test.setTimeout(60000);
  await open(page, '#/strategy');
  await write(page, PINE);
  await expect(hook(page, 'st-check')).toHaveAttribute('data-deep', 'true', { timeout: 20000 });
  await hook(page, 'set-universe').selectOption('single');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 30000 });
  expect(Number(await result(page).getAttribute('data-trades'))).toBeGreaterThan(0);
  await hook(page, 'st-source').fill(`${PINE}\nfoo = notAFunction(1)\n`);
  await expect(hook(page, 'st-check')).toHaveAttribute('data-ok', 'false', { timeout: 20000 });
});

test('每個範例都通過檢查', async ({ page }) => {
  await open(page, '#/strategy');
  await hook(page, 'st-zh').locator('summary').click();
  for (const kind of ['st-example', 'st-example-pine']) for (let i = 0; i < await hook(page, kind).count(); i++) { await hook(page, kind).nth(i).click(); await check(page, true); }
});

test('語法速查：搜尋、點了插進編輯器', async ({ page }) => {
  await open(page, '#/strategy');
  await write(page, RULE);
  await hook(page, 'ref-find').fill('rsi');
  const ins = hook(page, 'ref-insert').first(), text = await ins.getAttribute('data-ins');
  await ins.click();
  expect(await hook(page, 'st-source').inputValue()).toContain(text.trim());
});

test('存檔、版本、重新整理、刪除（沒登入）', async ({ page }) => {
  await open(page, '#/strategy');
  await write(page, RULE);
  await hook(page, 'st-name').fill('我的均線');
  await hook(page, 'st-save').click();
  await expect(hook(page, 'st-mine').locator('[data-hook=st-row]')).toHaveCount(1);
  await write(page, RULE.replace('8%', '5%'));
  await hook(page, 'st-save').click();
  await expect.poll(async () => (await stored(page, 'tw-stock-radar.strategies'))[0].version).toBe(2);
  const [s] = await stored(page, 'tw-stock-radar.strategies');
  expect(s).toMatchObject({ name: '我的均線', source: RULE.replace('8%', '5%') });
  expect(s.history).toHaveLength(2);
  await page.reload();
  await hook(page, 'st-row').click();
  await expect(hook(page, 'st-source')).toHaveValue(RULE.replace('8%', '5%'));
  await hook(page, 'st-versions-open').click();
  await hook(page, 'st-version').last().click();
  await expect(hook(page, 'st-source')).toHaveValue(RULE);
  page.answer = true;
  await hook(page, 'st-delete').click();
  await expect(hook(page, 'st-row')).toHaveCount(0);
});

test('重新整理後，沒存的草稿還在', async ({ page }) => {
  await open(page, '#/strategy');
  await write(page, RULE);
  await hook(page, 'st-name').fill('草稿');
  await page.reload();
  await expect(hook(page, 'st-source')).toHaveValue(RULE);
  await expect(hook(page, 'st-name')).toHaveValue('草稿');
});

test('登入後存進帳號，公開、別人複製、檢舉、管理員下架', async ({ page }) => {
  test.setTimeout(60000);
  await signIn(page);
  await go(page, '#/strategy');
  await write(page, RULE);
  await hook(page, 'st-name').fill('公開的');
  await hook(page, 'st-save').click();
  await expect.poll(() => page.cloud.table('strategies').length).toBe(1);
  expect(page.cloud.table('strategies')[0]).toMatchObject({ name: '公開的', source: RULE, version: 1 });
  await hook(page, 'st-share').click();
  await hook(page, 'share-desc').fill('測試說明');
  await hook(page, 'share-go').click();
  await expect(hook(page, 'share-box')).toHaveAttribute('data-state', 'public');
  expect(page.cloud.table('shared')).toHaveLength(1);
  await go(page, '#/account'); await hook(page, 'sign-out').click();
  await expect(hook(page, 'form-login')).toBeVisible();

  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/strategy/public');
  await hook(page, 'shared-card').click();
  await expect(hook(page, 'shared-code')).toContainText('均線(20)');
  await hook(page, 'shared-report').click();
  await hook(page, 'shared-report-form').locator('[name=reason]').fill('廣告');
  await hook(page, 'shared-report-form').locator('[name=reason]').press('Enter');
  await expect.poll(() => page.cloud.table('reports').length).toBe(1);
  await hook(page, 'shared-copy').click();
  await expect(hook(page, 'st-source')).toHaveValue(RULE);
  await go(page, '#/strategy/review');
  page.answer = '違反規定';
  await hook(page, 'review-remove').click();
  await expect(hook(page, 'review-restore')).toBeVisible();
  expect(page.cloud.table('shared')[0]).toMatchObject({ status: 'removed', removed_reason: '違反規定' });
});
