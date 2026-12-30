// 警示：新增三種、觸發、開關、刪除，還有信裡連結打開的頁面。
import { test, expect, open, go, hook, stored, daily, snapshot, signIn, ADMIN } from './helpers.mjs';

const KEY = 'tw-stock-radar.doc.alerts/all';
const items = async page => (await stored(page, KEY)).items;
const form = page => hook(page, 'alert-form');

test('新增價位、條件、選股警示 @phone', async ({ page }) => {
  await open(page, '#/alerts', { store: { 'tw-stock-radar.saved-screens': [{ id: 's1', name: '便宜', market: 'TWSE', conds: [{ field: 'pe', op: '<', value: 12 }] }] } });
  await form(page).locator('[name=code]').fill('2330');
  await form(page).locator('[name=value]').fill('10');
  await form(page).locator('[name=note]').fill('備註');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(1);
  expect((await items(page))[0]).toMatchObject({ kind: 'price', code: '2330', op: '<=', value: 10, note: '備註', on: true, last: '2026-12-23' });
  await form(page).locator('[name=kind]').selectOption('field');
  await form(page).locator('[name=watch]').check();
  await form(page).locator('[name=field]').selectOption('chg_pct');
  await form(page).locator('[name=op]').selectOption('>=');
  await form(page).locator('[name=num]').fill('3');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(2);
  expect((await items(page))[0]).toMatchObject({ kind: 'field', code: '*', cond: { field: 'chg_pct', op: '>=', value: 3 } });
  await form(page).locator('[name=kind]').selectOption('screen');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(3);
  expect((await items(page))[0]).toMatchObject({ kind: 'screen', name: '便宜', market: 'TWSE', conds: [{ field: 'pe', op: '<', value: 12 }] });
});

test('填錯會擋下來', async ({ page }) => {
  await open(page, '#/alerts');
  await form(page).locator('[name=code]').fill('9999');
  await form(page).locator('[name=value]').fill('10');
  await hook(page, 'alert-add').click();
  await expect(form(page).locator('[role=alert]')).not.toBeEmpty();
  await expect(hook(page, 'alert-item')).toHaveCount(0);
});

test('以前設的警示，打開網站就會檢查並觸發', async ({ page }) => {
  const bars = daily('2330').bars, high = Math.max(...bars.slice(-4).map(b => b[2])), up = snapshot.stocks.filter(s => s.chg_pct > 0).map(s => s.code);
  await open(page, '#/', { store: { [KEY]: { read: 0, items: [
    { id: 'p', kind: 'price', code: '2330', op: '>=', value: high, on: true, hits: [], created: bars.at(-5)[0], last: bars.at(-5)[0] },
    { id: 'f', kind: 'field', code: '*', cond: { field: 'chg_pct', op: '>', value: 0 }, on: true, hits: [], last: bars.at(-2)[0] },
    { id: 'n', kind: 'price', code: '2317', op: '>=', value: 99999, on: true, hits: [], last: bars.at(-5)[0] }] } } });
  const watch = ['0050', '2330', '2317', '6488'].filter(c => up.includes(c));
  await expect(hook(page, 'alert-count')).toHaveText(String(1 + watch.length));
  const [p, f, n] = await items(page);
  expect(p).toMatchObject({ on: false, hits: [{ code: '2330', v: high }] });
  expect(f.hits.map(h => h.code).sort()).toEqual(watch.sort());
  expect(n).toMatchObject({ on: true, hits: [], last: '2026-12-23' });
  await go(page, '#/alerts');
  await expect(hook(page, 'alert-hit')).toHaveCount(1 + watch.length);
  await expect(hook(page, 'alert-count')).toBeHidden();
  await hook(page, 'alert-item').first().locator('label').click();       // 重新打開已觸發的
  await expect.poll(async () => (await items(page))[0].on).toBe(true);
  await hook(page, 'alert-delete').first().click();
  await expect(hook(page, 'alert-item')).toHaveCount(2);
});

test('公告警示：自選有新公告就提醒 @phone', async ({ page }) => {
  await open(page, '#/news');
  await hook(page, 'news-alert').click();
  await expect.poll(async () => (await items(page))?.[0]?.kind).toBe('news');
  const [a] = await items(page);
  expect(a).toMatchObject({ code: '*', on: true, hits: [], last: '2026-12-23' });
  expect(a.seen.length).toBeGreaterThan(0);                              // 已經有的先記下來，不算新的
  await hook(page, 'news-alert').click();                                // 一樣的不會加第二次
  expect(await items(page)).toHaveLength(1);
  // 當成昨天設的，而且那時候還沒有這些公告
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ read: 0, items: [{ ...a, last: '2026-12-22', seen: [] }] })]);
  await go(page, '#/alerts'); await page.reload();
  const hit = hook(page, 'alert-hit').first();
  await expect(hit).toHaveAttribute('data-code', '2330');
  await expect(hook(page, 'alert-title').first()).toHaveText('公告本公司董事會決議股利');
  await form(page).locator('[name=kind]').selectOption('news');
  await form(page).locator('[name=code]').fill('2317');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(2);
  expect((await items(page))[0]).toMatchObject({ kind: 'news', code: '2317', on: true });
});

test('信裡的確認、停止連結：按了才算', async ({ page }) => {
  const t = n => `${n}0000000-0000-4000-8000-000000000000`;
  await open(page, `#/mail-on?t=${t(1)}`);
  await expect(hook(page, 'mail-page-go')).toBeVisible();
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_confirm')).toEqual([]);
  await hook(page, 'mail-page-go').click();
  await expect(hook(page, 'mail-page')).toHaveAttribute('data-state', 'done');
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_confirm')).toEqual([{ p_token: t(1) }]);
  await go(page, `#/mail-off?t=${t(2)}`);
  await hook(page, 'mail-page-go').click();
  await expect(hook(page, 'mail-page')).toHaveAttribute('data-state', 'bad');
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_off')).toEqual([{ p_token: t(2) }]);
});

test('登入後打開每晚寄信', async ({ page }) => {
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/alerts');
  const box = hook(page, 'mail-switch');
  await expect(box).not.toBeChecked();
  await expect(hook(page, 'mail-scripts')).toContainText('10 個');        // 會讀策略內容，要先說
  await hook(page, 'mail-card').locator('label').click();
  await expect(box).toBeChecked();
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_set')).toEqual([{ p_on: true }]);
});
