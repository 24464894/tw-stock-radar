// 選股：條件、排序、儲存、下載。符合的檔數由測試自己從資料算一次來比。
import { test, expect, open, hook, snapshot, stored, downloaded, csvRows } from './helpers.mjs';

const count = (page, n) => expect(hook(page, 'screen-count')).toHaveAttribute('data-n', String(n));
const match = fn => snapshot.stocks.filter(fn);
async function setCond(page, i, field, op, value) {
  const c = hook(page, 'cond').nth(i);
  await hook(c, 'cond-field').selectOption(field);
  await hook(c, 'cond-op').selectOption(op);
  await hook(c, 'cond-value').fill(String(value)); await hook(c, 'cond-value').blur();
}
async function clear(page) { while (await hook(page, 'cond').count()) await hook(page, 'cond-remove').first().click(); }

test('條件：數值、欄位比欄位、市場、產業、只看自選 @phone', async ({ page }) => {
  await open(page, '#/screener');
  await clear(page);
  await hook(page, 'screen-run').click();
  await count(page, snapshot.stocks.length);
  await hook(page, 'cond-add').click();
  await setCond(page, 0, 'pe', '<', 15);
  await hook(page, 'screen-run').click();
  await count(page, match(s => s.pe < 15).length);
  await hook(page, 'cond-add').click();
  const second = hook(page, 'cond').nth(1);
  await hook(second, 'cond-field').selectOption('close');
  await hook(second, 'cond-op').selectOption('>');
  await hook(second, 'cond-rhsMode').selectOption('field');
  await hook(second, 'cond-rhsField').selectOption('ma60');
  await hook(page, 'screen-run').click();
  const both = match(s => s.pe < 15 && s.close > s.ma60);
  await count(page, both.length);
  await hook(page, 'screen-market').selectOption('TPEx');
  await count(page, both.filter(s => s.market === 'TPEx').length);
  await hook(page, 'screen-market').selectOption('all');
  await clear(page);
  const ind = snapshot.stocks.find(s => s.code === '2330').industry;
  await hook(page, 'screen-industry').selectOption(ind);
  await count(page, match(s => s.industry === ind).length);
  await hook(page, 'screen-only-watch').check();
  await count(page, match(s => s.industry === ind && ['2330', '2317', '0050', '6488'].includes(s.code)).length);
});

test('季報選股：三格填了才算，金融業沒有毛利率，會列出季報算到哪一季 @phone', async ({ page }) => {
  await open(page, '#/screener');
  await expect(hook(page, 'quick-note')).toContainText('2026');
  await hook(page, 'quick-eps_ytd').fill('5'); await hook(page, 'quick-gm').fill('10'); await hook(page, 'quick-rev_cum_yoy').fill('-10');
  await hook(page, 'quick-run').click();
  const hit = match(s => s.eps_ytd >= 5 && s.gm >= 10 && s.rev_cum_yoy >= -10);
  expect(hit.length).toBeGreaterThan(5);
  await count(page, hit.length);
  await expect(hook(page, 'cond')).toHaveCount(3);
  await expect(hook(page, 'sort-fin_q')).toBeVisible();
  await hook(page, 'quick-gm').fill(''); await hook(page, 'quick-rev_cum_yoy').fill('');
  await hook(page, 'quick-eps_ytd').press('Enter');
  await count(page, match(s => s.eps_ytd >= 5).length);
  await hook(page, 'screen-industry').selectOption('金融保險業');
  await count(page, match(s => s.eps_ytd >= 5 && s.industry === '金融保險業').length);
  await hook(page, 'quick-eps_ytd').fill(''); await hook(page, 'quick-gm').fill('0'); await hook(page, 'quick-run').click();
  await count(page, match(s => s.gm >= 0).length);
  expect(match(s => s.gm >= 0 && s.industry === '金融保險業')).toHaveLength(0);
  // 還沒有任何一檔算得出來的欄位先不列；手動改條件，上面三格會跟著變
  await expect(hook(page, 'cond-field').locator('option[value=eps_q]')).toHaveCount(0);
  await setCond(page, 0, 'eps_ytd', '>=', 8);
  await expect(hook(page, 'quick-eps_ytd')).toHaveValue('8');
  await expect(hook(page, 'quick-gm')).toHaveValue('');
});

test('是非條件和每一組快速範例', async ({ page }) => {
  await open(page, '#/screener');
  await clear(page);
  await hook(page, 'cond-add').click();
  await hook(page, 'cond-field').selectOption('above_ma20');
  await hook(page, 'screen-run').click();
  await count(page, match(s => s.above_ma20).length);
  const n = await hook(page, 'screen-preset').count();
  expect(n).toBeGreaterThan(8);
  for (let i = 0; i < n; i++) { await hook(page, 'screen-preset').nth(i).click(); await expect(hook(page, 'cond').first()).toBeVisible(); await expect(hook(page, 'screen-count')).toHaveAttribute('data-n', /^\d+$/); }
});

test('排序、換欄位、點一列打開線圖', async ({ page }) => {
  await open(page, '#/screener');
  await clear(page); await hook(page, 'screen-run').click();
  const order = [...snapshot.stocks].sort((a, b) => b.close - a.close);
  await hook(page, 'sort-close').click();
  await expect(hook(page, 'screen-row').first()).toHaveAttribute('data-code', order[0].code);
  await hook(page, 'sort-close').click();
  await expect(hook(page, 'screen-row').first()).toHaveAttribute('data-code', order.at(-1).code);
  const sets = await page.locator('[data-hook^="screen-cols-"]').evaluateAll(l => l.map(b => b.dataset.hook));
  expect(sets.length).toBeGreaterThan(2);
  for (const s of sets) { await hook(page, s).click(); await expect(hook(page, 'screen-row').first()).toBeVisible(); }
  await hook(page, 'screen-row').first().click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', order.at(-1).code);
});

test('儲存條件：重新整理後叫得回來，也刪得掉', async ({ page }) => {
  await open(page, '#/screener');
  await clear(page);
  await hook(page, 'cond-add').click();
  await setCond(page, 0, 'yield', '>=', 4);
  await hook(page, 'screen-market').selectOption('TWSE');
  await hook(page, 'screen-name').fill('高殖利率');
  await hook(page, 'screen-save').click();
  await expect(hook(page, 'saved-load')).toHaveCount(1);
  const [s] = await stored(page, 'tw-stock-radar.saved-screens');
  expect(s).toMatchObject({ name: '高殖利率', market: 'TWSE', conds: [{ field: 'yield', op: '>=', value: 4 }] });
  await page.reload();
  await hook(page, 'screen-preset').first().click();
  await hook(page, 'saved-load').click();
  await count(page, match(x => x.yield >= 4 && x.market === 'TWSE').length);
  await hook(page, 'saved-delete').click();
  await expect(hook(page, 'saved-load')).toHaveCount(0);
});

test('讀得到以前存的條件', async ({ page }) => {
  await open(page, '#/screener', { store: { 'tw-stock-radar.conditions': [{ field: 'chg_pct', op: '>', value: 0 }, { field: '_industry', value: '航運業' }],
    'tw-stock-radar.saved-screens': [{ id: 'local-1', name: '舊的', market: 'all', conds: [{ field: 'pb', op: '<', value: 1 }], updated_at: '2026-12-01T00:00:00Z' }] } });
  await count(page, match(s => s.chg_pct > 0 && s.industry === '航運業').length);
  await hook(page, 'saved-load').click();
  await count(page, match(s => s.pb < 1).length);
});

test('下載 CSV', async ({ page }) => {
  await open(page, '#/screener');
  await clear(page); await hook(page, 'screen-run').click();
  const rows = csvRows(await downloaded(page, () => hook(page, 'screen-csv').click()));
  expect(rows.filter(r => /^\d{4}\w*,/.test(r))).toHaveLength(snapshot.stocks.length);
});
