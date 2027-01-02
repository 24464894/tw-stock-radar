// 股票比一比：選哪幾檔寫在網址裡、數字跟其他頁一樣、沒有的資料寫原因。token 和資料都是假的。
import { test, expect, open, go, hook, stock, daily, snapshot, finmind, pasteToken } from './helpers.mjs';

const HD = 'tw-stock-radar.doc.holdings/main';
const cmp = page => hook(page, 'compare'), cellOf = (page, row, code) => hook(page, 'cmp-row', `[data-id="${row}"]`).locator(`[data-hook="cmp-cell"][data-code="${code}"]`);
const codes = async (page, want) => { await expect(cmp(page)).toHaveAttribute('data-codes', want); await expect(cmp(page)).toHaveAttribute('data-ready', '2'); };
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('並排的數字跟其他頁一樣，沒有的寫原因 @phone', async ({ page }) => {
  await open(page, '#/compare/2330,6488,0050'); await codes(page, '2330,6488,0050');
  await expect(hook(hook(page, 'page-compare'), 'logo')).toHaveCount(3);
  const s = stock('2330'), o = stock('6488');
  await expect(cellOf(page, 'chg20', '2330')).toContainText(`${s.chg20 > 0 ? '+' : ''}${s.chg20.toFixed(2)}%`);
  await expect(cellOf(page, 'foreign5', '6488')).toContainText(Math.round(o.foreign_5d).toLocaleString());
  for (const [row, code] of [['foreign5', '2330'], ['eps', '0050'], ['pe', '0050'], ['rev', '0050']]) { await expect(cellOf(page, row, code), `${row} ${code}`).toHaveAttribute('data-has', '0'); await expect(cellOf(page, row, code)).not.toBeEmpty(); }
  // 走勢：最後一天跟自己拿收盤價算的一樣
  const from = await hook(page, 'cmp-trend').getAttribute('data-from');
  for (const c of ['2330', '0050']) { const b = daily(c).bars, base = b.find(x => x[0] === from)[4]; expect(Math.abs(Number(await hook(page, 'cmp-stock', `[data-code="${c}"]`).getAttribute('data-n')) - (b.at(-1)[4] / base - 1) * 100)).toBeLessThan(0.001); }
  expect(await hook(page, 'cmp-trend').locator('path').count()).toBe(3);
  await expect(hook(page, 'finmind-credit'), '沒用到 FinMind 的資料就不寫').toHaveCount(0);
  expect(await wide(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  const same = (await cellOf(page, 'yield', '2330').locator('b').textContent()).trim();
  await hook(page, 'cmp-fund').first().click();
  await expect(hook(page, 'fund-peers')).toContainText(same);
});

test('加一檔、拿掉一檔、換期間，都寫在網址裡 @phone', async ({ page }) => {
  await open(page, '#/compare', { store: { 'tw-stock-radar.watchlist': ['1101', '1102', '1103', '1104'] } });
  await codes(page, '1101,1102,1103');
  await hook(page, 'cmp-find').fill('2330'); await hook(page, 'cmp-find').press('Enter');
  await codes(page, '1101,1102,1103,2330');
  const color = () => hook(page, 'cmp-stock', '[data-code="2330"]').locator('.cmp-dot').getAttribute('style'), before = await color();
  await hook(page, 'cmp-stock', '[data-code="1102"]').locator('[data-hook="cmp-remove"]').click();
  await codes(page, '1101,1103,2330');
  expect(await color(), '拿掉別檔，顏色不變').toBe(before);
  await hook(page, 'cmp-add', '[data-add="1104"]').click(); await codes(page, '1101,1103,2330,1104');
  const three = await hook(page, 'cmp-trend').getAttribute('data-from');
  await hook(page, 'cmp-span-1m').click(); await hook(page, 'cmp-adj').check();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/compare/1101,1103,2330,1104?p=1m&adj=1');
  const one = await hook(page, 'cmp-trend').getAttribute('data-from'); expect(one > three).toBe(true);
  await page.reload(); await codes(page, '1101,1103,2330,1104');            // 別人打開這個網址，看到的一樣
  await expect(hook(page, 'cmp-adj')).toBeChecked(); await expect(hook(page, 'cmp-trend')).toHaveAttribute('data-from', one);
  await hook(page, 'cmp-find').fill('0050'); await hook(page, 'cmp-find').press('Enter');
  await expect(hook(page, 'cmp-form'), '五檔就滿了').toBeHidden();
  expect(await wide(page), '五檔也只在表格裡左右捲').toBeLessThanOrEqual(0);
});

test('從持股過來；美股和找不到的代號會說 @phone', async ({ page }) => {
  await open(page, '#/holdings', { store: { [HD]: { v: 1, discount: 60, rows: [['2026-12-01', '2330', 'b', 1000, 100, 0, 0], ['2026-12-02', '1102', 'b', 1000000, 50, 0, 0]] } } });
  await hook(page, 'holdings-compare').click(); await codes(page, '1102,2330');
  await go(page, '#/compare/2330,NVDA'); await codes(page, '2330');
  await expect(hook(page, 'toast')).toContainText('NVDA');
  await go(page, '#/compare/2330,9999,1102'); await codes(page, '2330,1102');
  await expect(hook(page, 'toast')).toContainText('9999');
});

test('接上 token：可以比更久，多了上市的三大法人和每年股利，寫明來源', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false });
  const days = daily('2330').bars.slice(-5).map(b => b[0]), cors = { 'access-control-allow-origin': '*' };
  // 以前的股價：接得上本站第一天的收盤價，不然會被當成分割
  await page.route(/dataset=TaiwanStockPrice&/, r => {
    const q = new URL(r.request().url()).searchParams, own = daily(q.get('data_id')).bars[0], rows = []; if (!/fake-finmind-token/.test(q.get('token'))) return r.fallback();
    for (let t = Date.UTC(2021, 0, 4); ; t += 864e5) { const d = new Date(t), date = d.toISOString().slice(0, 10); if (date >= own[0]) break; if (d.getUTCDay() % 6) rows.push({ date, open: own[4], max: own[4], min: own[4], close: own[4], spread: 0, Trading_Volume: 1e6 }); }
    return r.fulfill({ json: { status: 200, data: rows }, headers: cors });
  });
  await page.route(/dataset=TaiwanStockInstitutionalInvestorsBuySell&/, r => (/fake-finmind-token/.test(r.request().url()) ? r.fulfill({ json: { status: 200, data: days.map(date => ({ date, name: 'Foreign_Investor', buy: 3e6, sell: 2e6 })) }, headers: cors }) : r.fallback()));
  await open(page, '#/compare/2330,1102?p=3y'); await codes(page, '2330,1102');
  await expect(hook(page, 'cmp-short')).toBeVisible(); await expect(hook(page, 'cmp-span-3y')).toHaveCount(0);
  expect(asked, '沒接 token 不連出去').toEqual([]);
  await hook(page, 'cmp-open-long').click(); await pasteToken(page);
  await expect(hook(page, 'cmp-span-3y')).toHaveAttribute('aria-pressed', 'true'); await codes(page, '2330,1102');
  expect(await hook(page, 'cmp-trend').getAttribute('data-from') < '2024-01-10').toBe(true);
  await expect(cellOf(page, 'foreign5', '2330')).toContainText('5,000');
  await expect(hook(page, 'cmp-row', '[data-id="div2025"]')).toContainText('4');
  await expect(hook(page, 'finmind-credit').first()).toHaveText('Data provided by FinMind');
  expect(snapshot.date).toBe('2026-12-23');
});
