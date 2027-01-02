// 我的今天：自選和持股當天的漲跌、賺賠、法人、公告、除權息。持股和 token 都是編的。
import { test, expect, open, go, hook, stored, snapshot, stock, signIn, USER, FM_TOKEN, pasteToken, isEnglish } from './helpers.mjs';

const DAY = '2026-12-23', WL = 'tw-stock-radar.watchlist', HD = 'tw-stock-radar.doc.holdings/main', AL = 'tw-stock-radar.doc.alerts/all';
const rows = (...r) => ({ v: 1, discount: 60, rows: r });
const row = (page, code) => hook(page, 'today-row', `[data-code="${code}"]`);
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
/** 當天賺賠：昨天的收盤用漲跌幅推回去 */
const pl = (code, qty) => { const s = stock(code); return Math.round(qty * (s.close - s.close / (1 + s.chg_pct / 100))); };

test('第一次來先看範例，加一檔就變成自己的自選 @phone', async ({ page }) => {
  await open(page);
  await hook(page, 'open-today').click();
  await expect(hook(page, 'today')).toHaveAttribute('data-sample', '1');
  await expect(hook(page, 'today-start')).toBeVisible();
  const n = Number(await hook(page, 'today').getAttribute('data-n'));
  expect(n).toBeGreaterThan(0);
  expect(await stored(page, WL), '看範例不會存東西').toBeNull();
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await hook(page, 'today-find').fill('1'); await hook(page, 'today-add-ok').click();          // 太多檔符合，不能隨便挑一檔
  await expect(hook(page, 'toast')).toBeVisible(); expect(await stored(page, WL)).toBeNull();
  await hook(page, 'today-find').fill('1105'); await hook(page, 'today-add-ok').click();
  await expect(row(page, '1105')).toBeVisible();
  await expect(hook(page, 'today')).toHaveAttribute('data-sample', '0');
  await expect(hook(page, 'today')).toHaveAttribute('data-n', String(n + 1));
  await expect(hook(page, 'today-start')).toHaveCount(0);
  expect(await stored(page, WL)).toContain('1105');
  await expect(row(page, '1105').locator('.tag.warn'), '處置中').toHaveCount(1);
  await row(page, '1105').locator('a').click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '1105');
});

test('有自選和持股：漲跌、賺賠、法人、公告、除權息都跟資料一樣 @phone', async ({ page }) => {
  await open(page, '#/holdings', { store: { [WL]: ['2330', '6488', '1101', '2317'], [HD]: rows(['2026-12-01', '2330', 'b', 2000, 100, 0, 0], ['2026-12-02', '1102', 'b', 1000, 50, 0, 0]) } });
  await hook(page, 'holdings-today').click();
  const codes = ['2330', '1102', '6488', '1101', '2317'];
  await expect(hook(page, 'today-row')).toHaveCount(codes.length);
  expect((await hook(page, 'today-row').evaluateAll(l => l.map(e => e.dataset.code))).sort(), '兩邊都有的只列一次').toEqual([...codes].sort());
  for (const c of codes) await expect(row(page, c)).toHaveAttribute('data-chg', String(stock(c).chg_pct));
  await expect(hook(page, 'today-say')).toHaveAttribute('data-up', String(codes.filter(c => stock(c).chg_pct > 0).length));
  await expect(hook(page, 'today-say')).toHaveAttribute('data-down', String(codes.filter(c => stock(c).chg_pct < 0).length));
  // 持股當天的賺賠，跟持股頁同一個數字
  const total = Number(await hook(page, 'today-pl').getAttribute('data-n'));
  expect(Math.abs(total - pl('2330', 2000) - pl('1102', 1000))).toBeLessThanOrEqual(1 + (2000 * stock('2330').close + 1000 * stock('1102').close) * 1e-4);      // 前一天收盤會對齊升降單位
  // 上櫃有法人，上市的寫沒有資料，不能是 0
  await expect(row(page, '6488')).toHaveAttribute('data-insti', String(stock('6488').insti_total));
  await expect(row(page, '2330')).toHaveAttribute('data-insti', '');
  await expect(row(page, '2330').locator('.td-in')).toContainText(isEnglish() ? 'No data' : '沒有資料');
  await expect(hook(page, 'today-insti')).toHaveAttribute('data-left', String(codes.filter(c => stock(c).market === 'TWSE').length));
  await expect(hook(page, 'today-news')).toHaveCount(3);
  await expect(hook(page, 'today-news-n')).toHaveAttribute('data-n', '2');
  // 12/28 台積電除息 6 元，有 2000 股；1/6 除權息、1/8 測試晶轉上市、1/20 股東會
  await expect(hook(page, 'today-date')).toHaveCount(4);
  await expect(hook(page, 'today-date', '[data-code="6488"]').locator('.tag')).toContainText(isEnglish() ? 'TWSE' : '轉上市');
  await expect(hook(page, 'macro-soon')).toHaveCount(2);                  // 一週內：12/24 美國 PCE、12/28 景氣燈號
  await expect(hook(page, 'today-date', '[data-code="2330"]')).toHaveAttribute('data-cash', '12000');
  await hook(page, 'today-sort').selectOption('up');
  const chg = await hook(page, 'today-row').evaluateAll(l => l.map(e => Number(e.dataset.chg)));
  expect(chg).toEqual([...chg].sort((a, b) => b - a));
  expect(await wide(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  expect(page.url()).not.toContain('2330');
});

test('上市的法人：沒接 token 說清楚，同意後才查，可以反悔 @phone', async ({ page }) => {
  const asked = [];
  await page.route(/api\.finmindtrade\.com/, async r => {
    const q = new URL(r.request().url()).searchParams, code = q.get('data_id'), set = q.get('dataset');
    if (q.get('token') !== FM_TOKEN) { await r.abort('failed'); return; }
    asked.push(`${set} ${code} ${q.get('start_date')}`);
    const data = set === 'TaiwanStockInstitutionalInvestorsBuySell' && code !== '1101' ? [{ date: DAY, name: 'Foreign_Investor', buy: 3e6, sell: 1e6 }, { date: DAY, name: 'Investment_Trust', buy: 0, sell: 5e5 }] : [];
    await r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ status: 200, data }) });
  });
  const twse = ['2330', '2317', '1102'].filter(c => stock(c).market === 'TWSE');
  expect(twse).toHaveLength(3);
  await open(page, '#/today', { store: { [WL]: ['2330', '2317', '6488'], [HD]: rows(['2026-12-01', '1102', 'b', 1000, 50, 0, 0]) } });
  await expect(hook(page, 'today-ask')).toBeVisible();
  expect(asked, '沒同意以前不能連出去').toEqual([]);
  await hook(page, 'today-ask').click(); await pasteToken(page);
  for (const c of twse) await expect(row(page, c)).toHaveAttribute('data-insti', '1500');
  await expect(row(page, '6488'), '上櫃的還是用官方的').toHaveAttribute('data-insti', String(stock('6488').insti_total));
  await expect(hook(page, 'page-today').locator('[data-hook="finmind-credit"]')).toHaveText('Data provided by FinMind');
  const mine = asked.filter(a => a.startsWith('TaiwanStockInstitutional'));
  expect(mine.sort(), '一檔只查一次，只查那一天').toEqual(twse.map(c => `TaiwanStockInstitutionalInvestorsBuySell ${c} ${DAY}`).sort());
  expect(asked.some(a => a.includes('6488'))).toBe(false);
  // 重新打開：同意過就直接有，查過的不再查
  const before = asked.length;
  await page.reload();
  await expect(row(page, '2330')).toHaveAttribute('data-insti', '1500');
  expect(asked.length).toBe(before);
  await hook(page, 'today-stop').click();
  await expect(row(page, '2330')).toHaveAttribute('data-insti', '');
  await expect(hook(page, 'today-ask')).toBeVisible();
  await page.reload();
  await expect(hook(page, 'today-ask')).toBeVisible();
  expect(asked.length, '反悔以後不能再查').toBe(before);
  // 已經有 token 的，先說會查什麼再查
  await hook(page, 'today-ask').click();
  await expect(hook(page, 'dialog')).toBeVisible(); expect(asked.length).toBe(before);
  await hook(page, 'dialog-ok').click();
  await expect(row(page, '2330')).toHaveAttribute('data-insti', '1500');
});

test('接了 token 但看不到我的今天的人，不會被自動查；FinMind 沒資料就說沒有', async ({ page }) => {
  let n = 0;
  await page.route(/api\.finmindtrade\.com/, r => { n++; return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ status: 200, data: [] }) }); });
  await open(page, '#/today', { store: { [WL]: ['2330', '2317'], 'private.finmind-token': FM_TOKEN } });
  await expect(hook(page, 'today-ask')).toBeVisible();
  expect(n).toBe(0);
  await hook(page, 'today-ask').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'today-ask')).toHaveCount(0);
  await expect(hook(page, 'today-insti')).toHaveAttribute('data-left', '2');
  await expect(hook(page, 'today-loading')).toHaveCount(0);
  await expect(row(page, '2330')).toHaveAttribute('data-insti', '');
  expect(n).toBe(2);
});

test('當天觸發的警示會列出來，舊的不會', async ({ page }) => {
  const a = (id, code, d) => ({ id, on: false, kind: 'price', code, op: '>=', value: 1, created: '2026-12-01', last: d, hits: [{ d, code, v: 2, at: 1 }] });
  await open(page, '#/today', { store: { [WL]: ['2330'], [AL]: { read: 0, items: [a('x', '2330', DAY), a('y', '2317', '2026-12-10')] } } });
  await expect(hook(page, 'today-hits')).toHaveAttribute('data-n', '1');
  await hook(page, 'today-alerts').click();
  await expect(hook(page, 'page-alerts')).toBeVisible();
});

test('自選有美股：另外列一塊，附上來源', async ({ page }) => {
  await open(page, '#/today', { store: { [WL]: ['2330', 'NVDA', 'BRK0B'] } });
  await expect(hook(page, 'today-us-row')).toHaveCount(2);
  await expect(hook(page, 'today-row')).toHaveCount(1);
  await expect(hook(hook(page, 'today-us'), 'iex-credit')).toBeVisible();
  await hook(page, 'today-us-row', '[data-code="NVDA"]').locator('a').click();
  await expect(hook(page, 'page-us')).toBeVisible();
});

test('自選清空了：請使用者加，不會塞範例；公告的字不會變成程式', async ({ page }) => {
  await page.route('**/data/news.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ code: '2330', name: 'x', date: DAY, time: '18:00', title: '<img src=x onerror="window.bad=1">' }]) }));
  await open(page, '#/today', { store: { [WL]: [] } });
  await expect(hook(page, 'today-start')).toBeVisible();
  await expect(hook(page, 'today-row')).toHaveCount(0);
  await hook(page, 'today-find').fill('2330'); await hook(page, 'today-add-ok').click();
  await expect(hook(page, 'today-row')).toHaveCount(1);
  await expect(hook(page, 'today-news')).toContainText('<img');
  expect(await page.evaluate(() => window.bad)).toBeUndefined();
});

test('登入後看到帳號裡的自選和持股', async ({ page }) => {
  await open(page, '#/account', { store: { [WL]: ['1103'], [HD]: rows(['2026-12-01', '2317', 'b', 1000, 50, 0, 0]) } });
  await signIn(page, USER);
  await go(page, '#/today');
  await expect(row(page, '2317')).toHaveAttribute('data-held', '1');
  await expect(row(page, '1103')).toHaveAttribute('data-held', '0');
  await expect(hook(page, 'today')).toHaveAttribute('data-sample', '0');
});
