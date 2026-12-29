// 我的持股：記一筆、改、刪、匯出匯入、完整歷史（股利、分割、跟 0050 比）、登入後合併。持股都是編的。
import { test, expect, open, hook, go, stored, stock, daily, downloaded, csvRows, finmind, pasteToken, signIn, USER, painted, isEnglish, FM_TOKEN } from './helpers.mjs';

const KEY = 'tw-stock-radar.doc.holdings/main';
const seed = (...rows) => ({ store: { [KEY]: { v: 1, discount: 60, rows } } });
const form = page => hook(page, 'dialog');
async function fill(page, { kind = 'b', d, code, qty, px }) {
  await hook(page, `hd-kind-${kind}`).click();
  for (const [k, v] of Object.entries({ d, code, qty, px })) if (v !== undefined) await form(page).locator(`[name=${k}]`).fill(String(v));
}
const n = (page, name) => hook(page, name).getAttribute('data-n').then(Number);

test('記一筆買進再賣出一部分，算出成本和損益，重新整理還在 @phone', async ({ page }) => {
  const day = daily('2330').bars.at(-10), now = stock('2330').close;
  await open(page, '#/holdings');
  await hook(page, 'holdings-add').click();
  await fill(page, { d: day[0], code: '2330', qty: 1000, px: day[4] });
  const fee = Math.max(20, Math.floor(1000 * day[4] * 0.001425 * 0.6));
  await expect(form(page).locator('[name=fee]')).toHaveValue(String(fee));
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'toast')).toContainText(isEnglish() ? 'Buy' : '買進');
  await expect(hook(page, 'hd-pos')).toHaveAttribute('data-qty', '1000');
  expect(await n(page, 'hd-mv')).toBe(Math.round(1000 * now));
  expect(await n(page, 'hd-float')).toBe(Math.round(1000 * now - 1000 * day[4] - fee));
  await hook(page, 'hd-sell').click();
  await expect(form(page).locator('[name=qty]')).toHaveValue('1000');
  await form(page).locator('[name=qty]').fill('400');
  await form(page).locator('[name=px]').fill('100');
  await form(page).locator('[name=d]').fill('2026-12-23');
  await expect(form(page).locator('[name=tax]')).toHaveValue('120');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-pos')).toHaveAttribute('data-qty', '600');
  await page.reload();
  await expect(hook(page, 'hd-pos')).toHaveAttribute('data-qty', '600');
  expect((await stored(page, KEY)).rows).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  expect(page.url()).not.toContain('2330');
  expect(await hook(page, 'hd-list').evaluate(e => e.scrollHeight - e.clientHeight), '庫存要整個攤開，不能在小框裡捲').toBeLessThanOrEqual(1);
});

test('連續記、改一筆、刪一筆、全部刪除', async ({ page }) => {
  await open(page, '#/chart/2317');
  await hook(page, 'open-holdings').click();
  await expect(form(page).locator('[name=code]')).toHaveValue('2317');
  await fill(page, { d: '2026-12-01', qty: 100, px: 50 });
  await hook(page, 'hd-next').click();
  await expect(hook(page, 'hd-pos')).toHaveCount(1);
  await fill(page, { kind: 'i', code: '6488', qty: 300, px: 20 });
  await expect(form(page).locator('[name=fee]')).toBeHidden();
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-pos')).toHaveCount(2);
  const row = hook(page, 'hd-log', '[data-code="2317"]');
  await hook(row, 'hd-edit').click();
  await form(page).locator('[name=qty]').fill('250');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-pos', '[data-code="2317"]')).toHaveAttribute('data-qty', '250');
  await hook(row, 'hd-del').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-pos')).toHaveCount(1);
  await hook(page, 'holdings-clear').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'holdings')).toHaveAttribute('data-n', '0');
  expect(await stored(page, KEY)).toBeNull();
});

test('填錯會說明，不會存進去；賣太多和沒看過的代號會提醒', async ({ page }) => {
  await open(page, '#/holdings', seed(['2026-12-01', '2330', 'b', 1000, 100, 0, 0]));
  await hook(page, 'holdings-add').click();
  await fill(page, { kind: 's', d: '2026-12-02', code: '2330', qty: 2000, px: 0 });
  await expect(hook(page, 'hd-est').locator('.warn-text')).not.toHaveCount(0);
  await hook(page, 'dialog-ok').click();
  await expect(form(page).locator('.dlg-msg')).not.toBeEmpty();
  expect((await stored(page, KEY)).rows).toHaveLength(1);
  await form(page).locator('[name=px]').fill('100');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'holdings-gaps').locator('[data-k=short]')).toBeVisible();
});

test('匯出再匯入：一樣的不重複；別的檔案看不懂的行會說', async ({ page }) => {
  await open(page, '#/holdings', seed(['2026-12-01', '0050', 'b', 1000, 100, 85, 0], ['2026-12-02', '2330', 'b', 5, 100, 1, 0]));
  const csv = await downloaded(page, () => hook(page, 'holdings-csv').click());
  expect(csvRows(csv)).toHaveLength(3);
  const pick = async buf => { await hook(page, 'holdings-import').click(); await hook(page, 'hd-file').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: buf }); await hook(page, 'dialog-ok').click(); };
  await pick(csv);
  await expect(hook(page, 'hd-found')).toHaveAttribute('data-n', '2');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'toast')).toBeVisible();
  expect((await stored(page, KEY)).rows).toHaveLength(2);
  await pick(Buffer.from('日期,代號,買賣,股數,成交價\n2026/12/3,50,買進,"2,000",90\n2026/12/4,2330,融券賣出,1,1\n'));
  await expect(hook(page, 'hd-found')).toHaveAttribute('data-bad', '1');
  await page.locator('[name=how][value=replace]').check();
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-pos')).toHaveCount(1);
  await expect(hook(page, 'hd-pos')).toHaveAttribute('data-code', '0050');
  await expect(hook(page, 'hd-pos')).toHaveAttribute('data-qty', '2000');
});

test('沒接 token 不連出去；接上後算進股利、分割，跟 0050 比；可以反悔 @phone', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false }), sent = [];
  page.on('request', r => { if ([r.url(), JSON.stringify(r.headers()), r.postData() || ''].join().includes(FM_TOKEN)) sent.push(new URL(r.url()).hostname); });
  const cors = { 'access-control-allow-origin': '*' }, reply = (re, rows) => page.route(re, r => (r.request().url().includes('data_id=2330') ? r.fulfill({ json: { status: 200, data: rows }, headers: cors }) : r.fallback()));
  await reply(/TaiwanStockDividendResult/, [{ date: '2024-07-01', before_price: 100, after_price: 97, stock_and_cache_dividend: 3, stock_or_cache_dividend: '息' }]);
  await reply(/dataset=TaiwanStockDividend&/, [{ CashExDividendTradingDate: '2024-07-01', CashEarningsDistribution: 3 }]);
  await reply(/TaiwanStockSplitPrice/, [{ date: '2025-03-03', before_price: 200, after_price: 100 }]);
  await open(page, '#/holdings', seed(['2024-01-02', '2330', 'b', 1000, 100, 0, 0], ['2024-01-02', '2317', 'i', 10, 100, 0, 0]));
  await expect(hook(page, 'holdings-gaps').locator('[data-k=long]')).toBeVisible();
  await expect(hook(page, 'hd-pos', '[data-code="2330"]')).toHaveAttribute('data-qty', '1000');
  await expect(hook(page, 'finmind-credit')).toHaveCount(0);
  expect(asked).toEqual([]);
  await hook(page, 'holdings-long').click(); await pasteToken(page);
  await expect(hook(page, 'hd-pos', '[data-code="2330"]')).toHaveAttribute('data-qty', '2000');
  expect(await n(page, 'hd-divs')).toBe(3000);
  await expect(hook(page, 'hd-me')).toHaveAttribute('data-pl', String(Math.round(2000 * stock('2330').close - 100000 + 3000)));
  await expect(hook(page, 'hd-bench')).toHaveAttribute('data-pl', /^-?\d+$/);
  await painted(hook(page, 'hd-chart').locator('canvas'), 3);
  await expect(hook(page, 'holdings-gaps')).toHaveCount(0);
  await expect(hook(page, 'finmind-credit')).toHaveText('Data provided by FinMind');
  expect([...new Set(sent)], 'token 只送給 FinMind').toEqual(['api.finmindtrade.com']);
  // FinMind 查來的除權息不能下載
  expect(csvRows(await downloaded(page, () => hook(page, 'holdings-csv').click()))).toHaveLength(3);
  expect(asked.filter(a => a !== '拒絕' && !/ (2330|2317|0050)$/.test(a))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 自動算的可以換成實際領到的
  await hook(hook(page, 'hd-log', '[data-auto][data-d="2024-07-01"]'), 'hd-fix').click();
  await form(page).locator('[name=px]').fill('2990');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-divs')).toHaveAttribute('data-n', '2990');
  await hook(page, 'holdings-nolook').click();
  await expect(hook(page, 'holdings-long')).toBeVisible();
  expect((await stored(page, KEY)).look).toBe(false);
  const kept = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('tw-stock-radar-history', 1); r.onsuccess = () => { const q = r.result.transaction('stock').objectStore('stock').getAllKeys(); q.onsuccess = () => res(q.result.filter(k => k.endsWith('#hold'))); }; }));
  expect(kept, '反悔之後，這台裝置不留查過的代號').toEqual([]);
});

test('token 已經接在別頁：持股還是先問過才查；token 移除了就不再查', async ({ page }) => {
  const asked = await finmind(page, '2330');
  await open(page, '#/holdings', seed(['2024-01-02', '2330', 'b', 1000, 100, 0, 0]));
  await expect(hook(page, 'holdings-long')).toBeVisible();
  expect(asked).toEqual([]);
  await hook(page, 'holdings-long').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-me')).toBeVisible();
  await go(page, '#/about');
  await hook(page, 'about-connect').click(); await hook(page, 'fm-remove').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  const before = asked.length;
  await go(page, '#/holdings');
  await expect(hook(page, 'holdings-long')).toBeVisible();
  await expect(hook(page, 'hd-me')).toHaveCount(0);
  expect(asked.length).toBe(before);
});

test('跟其他頁連動：全部加進自選、設警示、點股票看線圖 @phone', async ({ page }) => {
  await open(page, '#/holdings', { store: { ...seed(['2026-12-01', '2317', 'b', 1000, 100, 0, 0], ['2026-12-01', '6488', 'b', 1000, 100, 0, 0], ['2026-12-01', '2330', 'b', 1000, 100, 0, 0]).store, 'tw-stock-radar.watchlist': ['2330', '2317'] } });
  await hook(page, 'holdings-watch').click();
  await expect(hook(page, 'toast')).toBeVisible();
  expect(await stored(page, 'tw-stock-radar.watchlist')).toEqual(['2330', '2317', '6488']);
  await hook(hook(page, 'hd-pos', '[data-code="6488"]'), 'hd-alert').click();
  await expect(hook(page, 'dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await hook(page, 'hd-calendar').click();
  await expect(hook(page, 'page-calendar')).toBeVisible();
  await go(page, '#/holdings');
  await hook(page, 'hd-pos', '[data-code="2317"]').locator('.hd-code').click();
  await expect(hook(page, 'page-chart')).toBeVisible();
  expect(page.url()).toContain('#/chart/2317');
});

test('查不到歷史資料時說清楚，可以再查', async ({ page }) => {
  await finmind(page, '2330');
  let block = true;
  await page.route(/data_id=2330/, r => (block ? r.fulfill({ status: 402, json: { status: 402 }, headers: { 'access-control-allow-origin': '*' } }) : r.fallback()));
  await open(page, '#/holdings', seed(['2024-01-02', '2330', 'b', 1000, 100, 0, 0]));
  await hook(page, 'holdings-long').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'holdings-bad')).toBeVisible();
  await expect(hook(page, 'hd-pos')).toHaveAttribute('data-qty', '1000');
  block = false;
  await hook(page, 'holdings-retry').click();
  await expect(hook(page, 'hd-me')).toBeVisible();
});

test('登入後帶進帳號，和帳號裡的合併；登出後這台裝置看不到', async ({ page }) => {
  const id = page.cloud.addUser(USER.email, USER.password);
  page.cloud.table('user_docs').push({ user_id: id, kind: 'holdings', key: 'main', data: { v: 1, discount: 28, rows: [['2026-12-01', '6488', 'b', 100, 50, 1, 0]] } });
  await open(page, '#/', seed(['2026-12-02', '2330', 'b', 1000, 100, 0, 0]));
  await signIn(page, USER, { add: false });
  await go(page, '#/holdings');
  await expect(hook(page, 'hd-pos')).toHaveCount(2);
  expect(page.cloud.table('user_docs').find(d => d.kind === 'holdings').data.rows).toHaveLength(2);
  expect(await stored(page, KEY)).toBeNull();
  await go(page, '#/account');
  await hook(page, 'sign-out').click();
  await go(page, '#/holdings');
  await expect(hook(page, 'holdings')).toHaveAttribute('data-n', '0');
});
