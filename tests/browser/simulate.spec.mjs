// 模擬交易的「選策略回測」，和策略頁共用的時段選擇。
import { test, expect, open, go, hook, stored, signIn, finmind, daily } from './helpers.mjs';

const CROSS = '買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))\n', DAILY = '買進: 收盤 > 0\n最長持有: 5\n';
const PINE = '//@version=6\nstrategy("x", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=90)\nif bar_index % 10 == 0\n    strategy.entry("a", strategy.long)\nif bar_index % 10 == 5\n    strategy.close("a")\n';
const row = (id, name, source) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] });
const MINE = { 'tw-stock-radar.strategies': [row('local-a', '天天買', DAILY), row('local-p', '我的 Pine', PINE), row('local-x', '寫錯的', '買進: 收般 > 1')] };
const result = page => hook(page, 'bt-result'), attr = (page, k) => result(page).getAttribute(`data-${k}`);
const period = (page, k) => hook(page, 'set-period', `[data-period="${k}"]`);
const days = daily('2330').bars.map(b => b[0]);
/** 每一筆買賣都在時段裡 */
async function inside(page, from, to) {
  const text = await hook(page, 'bt-trade').allInnerTexts();
  expect(text.length).toBeGreaterThan(0);
  for (const t of text) for (const d of t.match(/\d{4}-\d\d-\d\d/g)) { expect(d >= from).toBeTruthy(); expect(d <= to).toBeTruthy(); }
}

test('選自己的策略和日期，只算那段時間 @phone', async ({ page }) => {
  await open(page, '#/paper', { store: MINE });
  await expect(hook(page, 'sim-strategy')).toHaveValue('mine:local-a');       // 自己的策略排在最前面
  await expect(hook(page, 'run-screen')).toBeHidden();
  await expect(period(page, '1y')).toHaveAttribute('aria-pressed', 'true');
  await expect(hook(page, 'set-end')).toHaveValue(days.at(-1));
  await hook(page, 'set-start').fill(days[40]); await hook(page, 'set-end').fill(days[90]);
  await expect(period(page, '1y')).toHaveAttribute('aria-pressed', 'false');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 20000 });
  expect([await attr(page, 'from'), await attr(page, 'to')]).toEqual([days[40], days[90]]);
  await inside(page, days[40], days[90]);
  await page.reload();                                                          // 上次選的還在
  await expect(hook(page, 'set-start')).toHaveValue(days[40]);
  await expect(hook(page, 'set-end')).toHaveValue(days[90]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('Pine 策略也能選時段', async ({ page }) => {
  test.setTimeout(60000);
  await open(page, '#/paper', { store: MINE });
  await hook(page, 'sim-strategy').selectOption('mine:local-p');
  await expect(hook(page, 'set-cost')).toBeVisible();
  await hook(page, 'set-start').fill(days[50]); await hook(page, 'set-end').fill(days[110]);
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 30000 });
  expect([await attr(page, 'from'), await attr(page, 'to')]).toEqual([days[50], days[110]]);
  await inside(page, days[50], days[110]);
});

test('單一股票有多年歷史時可以選以前的時段；全市場選不到那麼早', async ({ page }) => {
  await finmind(page, '2330');
  await open(page, '#/paper', { store: MINE });
  await expect(hook(page, 'set-range')).toContainText('2021-01-04');
  await expect(period(page, '3y')).toBeEnabled();
  await hook(page, 'set-start').fill('2022-03-01'); await hook(page, 'set-end').fill('2022-12-30');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 20000 });
  expect([await attr(page, 'from'), await attr(page, 'to')]).toEqual(['2022-03-01', '2022-12-30']);
  await inside(page, '2022-03-01', '2022-12-30');
  await hook(page, 'set-universe').selectOption('all');
  await expect(hook(page, 'set-range')).toContainText(days[0]);
  await expect(period(page, '3y')).toBeDisabled();
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'run-busy')).toContainText(days[0]);                 // 說可以選哪一段
  await period(page, '3m').click();
  await expect(hook(page, 'set-start')).toHaveValue('2026-09-23');
  await hook(page, 'run-backtest').click();
  await expect.poll(() => attr(page, 'from'), { timeout: 20000 }).toBe('2026-09-23');
});

test('寫錯的策略不能跑，會說哪裡錯；範例可以直接用', async ({ page }) => {
  await open(page, '#/paper', { store: MINE });
  await hook(page, 'sim-strategy').selectOption('mine:local-x');
  await expect(hook(page, 'sim-note')).toContainText('1');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toHaveCount(0);
  await hook(page, 'sim-strategy').selectOption('zh:0');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 20000 });
  await hook(page, 'sim-strategy').selectOption('mine:local-a');                // 換策略時，上一個的結果要收起來
  await expect(result(page)).toHaveCount(0);
});

test('兩個分頁互相切換，自己下單的紀錄還在', async ({ page }) => {
  const KEY = 'tw-stock-radar.doc.paper/main', s = { v: 1, cash: 300000, discount: 60, at: Date.parse('2026-12-23T18:00:00+08:00'), orders: [], divs: [] };
  await open(page, '#/paper', { store: { ...MINE, [KEY]: s } });
  await hook(page, 'paper-tab-manual').click();
  await expect(hook(page, 'paper-book')).toHaveAttribute('data-equity', '300000');
  await expect(hook(page, 'sim-strategy')).toBeHidden();
  await hook(page, 'paper-tab-sim').click();
  await expect(hook(page, 'sim-strategy')).toBeVisible();
  await expect(hook(page, 'paper-book')).toBeHidden();
  expect(await stored(page, KEY)).toMatchObject(s);
});

test('登入後看得到帳號裡的策略；登出後連結果一起收掉', async ({ page }) => {
  const id = await signIn(page);
  page.cloud.table('strategies').push({ ...row('00000000-0000-4000-8000-0000000000aa', '帳號裡的', DAILY), user_id: id, lang_version: 1 });
  await go(page, '#/paper');
  await expect(hook(page, 'sim-strategy')).toHaveValue(/^mine:0000/);
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 20000 });
  await go(page, '#/account'); await hook(page, 'sign-out').click();
  await expect(hook(page, 'form-login')).toBeVisible();
  await go(page, '#/paper');
  await expect(hook(page, 'sim-strategy')).toHaveValue('zh:0');
  await expect(result(page)).toHaveCount(0);
});

test('策略頁：時段跟著策略一起存；選今天符合的股票不受影響', async ({ page }) => {
  await open(page, '#/strategy');
  await hook(page, 'st-source').fill(CROSS);
  await expect(hook(page, 'st-check')).toHaveAttribute('data-ok', 'true');
  await hook(page, 'set-universe').selectOption('all');
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toBeVisible({ timeout: 20000 });
  const n = await hook(page, 'scan-result').getAttribute('data-n');
  await hook(page, 'set-start').fill(days[60]); await hook(page, 'set-end').fill(days[100]);
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toHaveAttribute('data-to', days[100], { timeout: 20000 });
  await inside(page, days[60], days[100]);
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toHaveAttribute('data-n', n, { timeout: 20000 });
  await hook(page, 'st-name').fill('有時段的'); await hook(page, 'st-save').click();
  await expect.poll(async () => (await stored(page, 'tw-stock-radar.strategies'))?.[0].settings).toMatchObject({ period: 'custom', start: days[60], end: days[100] });
  await hook(page, 'st-new').evaluate(b => b.click());
  await period(page, 'all').click();
  page.answer = true;
  await hook(page, 'st-row').click();
  await expect(hook(page, 'set-start')).toHaveValue(days[60]);
});

test('從個股和財報頁帶股票過來，回測和下單都先選好', async ({ page }) => {
  await open(page, '#/chart/6488', { store: MINE });
  await hook(page, 'open-simulate').first().click();
  await expect(hook(page, 'set-code')).toHaveValue('6488');
  await expect(hook(page, 'set-universe')).toHaveValue('single');
  await go(page, '#/fund/2317');
  await hook(hook(page, 'page-fund'), 'open-simulate').click();
  await expect(hook(page, 'set-code')).toHaveValue('2317');
  await expect(hook(page, 'sim-strategy')).toHaveValue('mine:local-a');         // 只換股票，策略不變
  await go(page, '#/fund/2330');
  await hook(hook(page, 'page-fund'), 'open-paper').click();
  await hook(page, 'paper-start').click();
  await expect(hook(page, 'paper-form').locator('[name=code]')).toHaveValue('2330');
});

test('策略頁和模擬交易來回：帶同一個策略', async ({ page }) => {
  await open(page, '#/strategy', { store: MINE });
  await hook(page, 'st-row', '[data-id="local-p"]').click();
  await hook(page, 'st-simulate').click();
  await expect(hook(page, 'sim-strategy')).toHaveValue('mine:local-p');
  await hook(page, 'sim-strategy').selectOption('mine:local-a');
  await hook(page, 'sim-edit').click();
  await expect(hook(page, 'st-source')).toHaveValue(DAILY);
  await expect(hook(page, 'st-name')).toHaveValue('天天買');
  await hook(page, 'st-source').fill(DAILY.replace('5', '8')); await hook(page, 'st-save').click();
  await expect.poll(async () => (await stored(page, 'tw-stock-radar.strategies')).find(s => s.id === 'local-a').version).toBe(2);
  await hook(page, 'st-simulate').click();
  await hook(page, 'page-paper').locator('summary').first().click();
  await expect(hook(page, 'page-paper')).toContainText(/最長持有: 8/);          // 改過的內容馬上用得到
});

test('登入後從網址直接打開帳號裡的策略', async ({ page }) => {
  const id = await signIn(page);
  page.cloud.table('strategies').push({ ...row('00000000-0000-4000-8000-0000000000ab', '帳號裡的', CROSS), user_id: id, lang_version: 1 });
  await go(page, '#/strategy?edit=00000000-0000-4000-8000-0000000000ab');
  await expect(hook(page, 'st-source')).toHaveValue(CROSS);
});
