// 試不同數字：選數字和範圍、兩段並排的結果、放進策略。怎麼算、怎麼提醒在 tests/js/tune.test.mjs 測。
import { test, expect, open, hook, stored } from './helpers.mjs';

const CROSS = '短 = 5\n長 = 20\n買進: 上穿(均線(短), 均線(長))\n賣出: 下穿(均線(短), 均線(長))\n', KD = '買進: k(9) < 40\n賣出: k(9) > 60\n';
const PINE = '//@version=6\nstrategy("x", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=90)\nn = input.int(4, "Gap", minval=2)\nif bar_index % 10 == 0\n    strategy.entry("a", strategy.long)\nif bar_index % 10 == n\n    strategy.close("a")\n';
const row = (id, name, source) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] });
const result = page => hook(page, 'tune-result'), part = (page, i) => hook(page, 'tune-cell', `[data-part="${i}"]`);
async function range(page, slot, from, to, step) { for (const [k, v] of Object.entries({ from, to, step })) await hook(page, `tune-${k}`, `[data-slot="${slot}"]`).fill(String(v)); }

test('中文策略：試兩個數字，兩段並排，點一格看細節，放進策略 @phone', async ({ page }) => {
  await open(page, '#/strategy');
  await hook(page, 'st-source').fill(CROSS);
  await hook(page, 'set-universe').selectOption('single'); await hook(page, 'set-code').fill('2330'); await hook(page, 'set-code').press('Tab');
  await hook(page, 'open-tune').click();
  await expect(hook(page, 'tune-pick')).toHaveCount(2);                          // 短和長都先選好了
  await range(page, 1, 20, 5, 5);
  await expect(hook(page, 'tune-run')).toBeDisabled();
  await range(page, 0, 3, 6, 1); await range(page, 1, 5, 15, 5);
  await expect(hook(page, 'tune-count')).toHaveAttribute('data-n', '10');         // 短 5、6 沒有比長 5 小，跳過
  await hook(page, 'tune-run').click();
  await expect(result(page)).toBeVisible({ timeout: 20000 });
  await expect(result(page)).toHaveAttribute('data-n', '10');
  await expect(part(page, 0)).toHaveCount(10); await expect(part(page, 1)).toHaveCount(10);
  expect(await hook(page, 'tune-findings').locator('li').count()).toBeGreaterThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // 換成看交易筆數，再回來
  await hook(page, 'tune-show', '[data-show="n"]').click();
  expect(Number(await part(page, 0).first().getAttribute('data-v')) % 1).toBe(0);
  await hook(page, 'tune-show', '[data-show="ret"]').click();
  // 最後一格：短 6、長 15。放進策略，用驗證段的日期單獨回測，數字要一樣
  const want = Number(await part(page, 1).last().getAttribute('data-v')), from = await result(page).getAttribute('data-split'), to = await result(page).getAttribute('data-to');
  await part(page, 1).last().click();
  await hook(page, 'tune-use').click();
  await expect(hook(page, 'st-source')).toHaveValue(CROSS.replace('短 = 5', '短 = 6').replace('長 = 20', '長 = 15'));
  await hook(page, 'set-start').fill(from); await hook(page, 'set-end').fill(to);
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'bt-result')).toHaveAttribute('data-from', from, { timeout: 20000 });
  expect(Number(await hook(page, 'bt-result').getAttribute('data-return'))).toBeCloseTo(want, 6);
});

test('模擬交易也能試，選好的帶回策略頁；Pine 換 input 的數字', async ({ page }) => {
  test.setTimeout(60000);
  await open(page, '#/paper', { store: { 'tw-stock-radar.strategies': [row('local-p', 'My Pine', PINE), row('local-k', 'KD', KD)] } });
  await hook(page, 'open-tune').click();
  await expect(hook(page, 'tune-pick')).toHaveCount(1);
  await range(page, 0, 1, 6, 1);
  await expect(hook(page, 'tune-run')).toBeDisabled();                            // 程式寫了最小是 2
  await range(page, 0, 3, 5, 1);
  await hook(page, 'tune-run').click();
  await expect(part(page, 1)).toHaveCount(3, { timeout: 40000 });
  const v = await part(page, 0).evaluateAll(l => l.map(x => x.dataset.v));
  expect(new Set(v).size).toBeGreaterThan(1);                                     // 數字真的有換進去
  await part(page, 0).first().click();
  await hook(page, 'tune-use').click();
  await expect(hook(page, 'st-name')).toHaveValue('My Pine');
  await expect(hook(page, 'st-source')).toHaveValue(PINE.replace('int(4', 'int(3'));
  await hook(page, 'st-save').click();
  await expect.poll(async () => (await stored(page, 'tw-stock-radar.strategies')).map(s => s.name).sort()).toEqual(['KD', 'My Pine']);      // 還是同一個，沒有多一份
  expect((await stored(page, 'tw-stock-radar.strategies')).find(s => s.name === 'My Pine').source).toContain('int(3');
});
