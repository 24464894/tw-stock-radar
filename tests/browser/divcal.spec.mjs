// 股利月曆：已除息、已公告、照前一年推估分開；除息日和發放日分開；跟持股、行事曆、警示、我的今天連動。持股和 token 都是編的。
import { test, expect, open, go, hook, stored, stock, FM_TOKEN, pasteToken, isEnglish } from './helpers.mjs';

const HD = 'tw-stock-radar.doc.holdings/main', AL = 'tw-stock-radar.doc.alerts/all';
const seed = (...rows) => ({ store: { [HD]: { v: 1, discount: 60, rows } } });
const TWO = seed(['2026-12-01', '2330', 'b', 2000, 100, 0, 0], ['2026-12-02', '1102', 'b', 1000, 50, 0, 0]);
const month = (page, ym) => hook(page, 'dv-month', `[data-ym="${ym}"]`), item = (at, code, more = '') => hook(at, 'dv-item', `[data-code="${code}"]${more}`);
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('股利排進每個月：已除息、已公告分開，數字跟持股頁一樣 @phone', async ({ page }) => {
  // 另外記一筆 12/10 自己領到的，當成已經除息
  await open(page, '#/holdings', seed(['2026-12-01', '2330', 'b', 2000, 100, 0, 0], ['2026-12-02', '1102', 'b', 1000, 50, 0, 0], ['2026-12-10', '1102', 'a', 0, 700, 0, 0]));
  await hook(page, 'hd-divcal').click();
  await expect(hook(page, 'dv-month')).toHaveCount(12);
  // 12/28 台積電除息 6 元、1/6 亞泥除權息 1 元加配股；現在有 2000 股和 1000 股
  await expect(month(page, '2026-12')).toHaveAttribute('data-cash', '12700');
  await expect(month(page, '2027-01')).toHaveAttribute('data-cash', '1000');
  await expect(hook(page, 'dv-coming')).toHaveAttribute('data-n', '13000');
  await expect(hook(page, 'dv-done')).toHaveAttribute('data-n', '700');
  await expect(item(month(page, '2026-12'), '2330')).toHaveAttribute('data-state', 'coming');
  await expect(item(month(page, '2026-12'), '2330')).toHaveAttribute('data-pay', '2027-01-20');
  await expect(item(month(page, '2027-01'), '1102')).toContainText(isEnglish() ? '50 new shares' : '配 50 股');
  await expect(item(month(page, '2027-01'), '1102')).toContainText(isEnglish() ? 'payment date unknown' : '發放日查不到');
  await expect(hook(hook(page, 'page-dividends'), 'logo')).toHaveCount(3);
  await expect(hook(page, 'finmind-credit'), '沒用到 FinMind 的資料就不寫').toHaveCount(0);
  expect(await wide(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 照發放日：台積電換到 1 月，亞泥查不到，另外列，不能塞進哪個月
  await hook(page, 'dv-basis-pay').click();
  await expect(month(page, '2026-12')).toHaveAttribute('data-cash', '0');
  await expect(month(page, '2027-01')).toHaveAttribute('data-cash', '12000');
  await expect(hook(page, 'dv-paying')).toHaveAttribute('data-n', '12000');
  await expect(hook(page, 'dv-missing')).toHaveAttribute('data-n', '2');
  await expect(hook(page, 'dv-missing-sum')).toHaveAttribute('data-n', '1700');
  await hook(page, 'dv-basis-ex').click(); await hook(page, 'dv-period-2026').click();
  await expect(hook(page, 'dv-year')).toHaveAttribute('data-n', '700');
  await expect(month(page, '2026-01')).toBeVisible();
  expect(await wide(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await go(page, '#/holdings');
  await expect(hook(page, 'hd-divs')).toHaveAttribute('data-n', '700');
  await go(page, '#/dividends'); await hook(page, 'dv-period-next').click();
  await item(month(page, '2026-12'), '2330').locator('a').click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
});

test('除息前提醒：按一下就在警示頁，不會重複設', async ({ page }) => {
  await open(page, '#/dividends', TWO);
  const b = hook(item(month(page, '2027-01'), '1102'), 'dv-remind');
  await b.click();
  await expect(b).toBeDisabled();
  await expect(hook(item(month(page, '2026-12'), '2330'), 'dv-remind'), '再五天就除息，不用提醒').toHaveCount(0);
  expect((await stored(page, AL)).items).toMatchObject([{ kind: 'field', code: '1102', cond: { field: 'exdiv_in', op: '<=', value: 7 }, on: true }]);
  await go(page, '#/alerts');
  await expect(hook(page, 'alert-item')).toHaveCount(1);
  await expect(hook(page, 'alert-item')).toContainText('1102');
});

test('接上 token：有發放日和前一年推估，推估的不混進已公告 @phone', async ({ page }) => {
  const asked = [], cors = { 'access-control-allow-origin': '*' };
  const DIV = [['2025-12-30', 5, '2026-01-25'], ['2026-06-20', 4, '2026-07-15'], ['2026-12-28', 6, '2027-01-20']].map(([d, cash, pay]) => ({ date: d, year: '114年', CashExDividendTradingDate: d, CashEarningsDistribution: cash, CashDividendPaymentDate: pay }));
  const more = { TaiwanStockDividend: { 2330: DIV, 1102: [{ date: '2027-01-06', year: '114年', CashExDividendTradingDate: '2027-01-06', CashEarningsDistribution: 1, StockExDividendTradingDate: '2027-01-06', StockEarningsDistribution: 0.5, CashDividendPaymentDate: '2027-02-05' }] },
    TaiwanStockDividendResult: { 2330: DIV.slice(0, 2).map(r => ({ date: r.date, before_price: 100, after_price: 100 - r.CashEarningsDistribution, stock_and_cache_dividend: r.CashEarningsDistribution, stock_or_cache_dividend: '息' })) } };
  await page.route(/api\.finmindtrade\.com/, async r => {
    const q = new URL(r.request().url()).searchParams, set = q.get('dataset'), code = q.get('data_id'), from = q.get('start_date');
    if (q.get('token') !== FM_TOKEN) { await r.abort('failed'); return; }
    asked.push(`${set} ${code} ${from}`);
    await r.fulfill({ json: { status: 200, data: (more[set]?.[code] || []).filter(x => x.date >= from) }, headers: cors });
  });
  await open(page, '#/dividends', TWO);
  await expect(hook(page, 'dv-long')).toBeVisible(); await expect(hook(page, 'dv-est')).toHaveCount(0);
  expect(asked, '沒同意以前不能連出去').toEqual([]);
  await hook(page, 'dv-long').click();
  await hook(page, 'holdings-long').click(); await pasteToken(page);
  await expect(hook(page, 'finmind-credit')).toBeVisible();
  await hook(page, 'main-nav').locator('summary').last().click(); await hook(page, 'main-nav').locator('[data-nav="dividends"]').click();
  await expect(item(month(page, '2027-01'), '1102')).toHaveAttribute('data-pay', '2027-02-05');
  await expect(hook(hook(page, 'page-dividends'), 'finmind-credit')).toHaveText('Data provided by FinMind');
  expect(asked.some(a => /^TaiwanStockDividend 2330 2025-/.test(a)), '剛買的也要查到前一年').toBe(true);
  // 12/28 已經公告，前一年 12/30 那次就是它，不再推估；6/20 那次還沒公告
  await expect(hook(page, 'dv-item', '[data-state="est"]')).toHaveCount(0);
  await hook(page, 'dv-est').check();
  await expect(hook(page, 'dv-item', '[data-state="est"]')).toHaveCount(1);
  await expect(month(page, '2027-06')).toHaveAttribute('data-est', '8000'); await expect(month(page, '2027-06')).toHaveAttribute('data-cash', '0');
  await expect(hook(page, 'dv-coming')).toHaveAttribute('data-n', '13000'); await expect(hook(page, 'dv-est-sum')).toHaveAttribute('data-n', '8000');
  await hook(page, 'dv-basis-pay').click();
  await expect(hook(page, 'dv-missing')).toHaveCount(0);
  await expect(month(page, '2027-02')).toHaveAttribute('data-cash', '1000'); await expect(month(page, '2027-07')).toHaveAttribute('data-est', '8000');
  expect(await wide(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
});

test('持股有美股：說明只有已經除息的', async ({ page }) => {
  await open(page, '#/dividends', { store: { [HD]: { v: 1, discount: 60, rows: [['2026-12-01', '2330', 'b', 2000, 100, 0, 0]], us: [['2026-12-18', 'NVDA', 'b', 1, 100, 0, 0]] } } });
  await expect(hook(page, 'dv-us')).toBeVisible();
  await expect(hook(page, 'dv-coming')).toHaveAttribute('data-n', '12000');
});

test('從行事曆和我的今天過來；沒有持股時教怎麼開始', async ({ page }) => {
  await open(page, '#/calendar');
  await hook(page, 'cal-divcal').click();
  await expect(hook(page, 'divcal')).toHaveAttribute('data-n', '0');
  await hook(hook(page, 'page-dividends'), 'dv-holdings').click();
  await expect(hook(page, 'page-holdings')).toBeVisible();
  await go(page, '#/today'); await hook(page, 'today-divcal').click();
  await expect(hook(page, 'page-dividends')).toBeVisible();
  expect(stock('2330').close).toBeGreaterThan(0);
});
