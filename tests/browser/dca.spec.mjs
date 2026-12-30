// 定期定額試算：沒接 token 可以自己填報酬率；接上後用過去的股價和股利算，數字另外用一種算法核對。
import { readFileSync } from 'node:fs';
import { test, expect, open, go, openChart, hook, daily, finmind, pasteToken } from './helpers.mjs';

const n = async (page, name) => Number(await hook(page, name).getAttribute('data-n'));
const fits = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const EX = '2021-08-02', CASH = 5;

/** 十年多的假股價，最後接上本站的測試資料；2021-08-02 除息 5 元。回傳 [[日期, 收盤]] */
async function longPrices(page, code = '2330') {
  const own = daily(code).bars, days = [], rows = [];
  for (let t = Date.UTC(2014, 0, 2); ; t += 864e5) { const d = new Date(t), s = d.toISOString().slice(0, 10); if (s >= own[0][0]) break; if (d.getUTCDay() % 6) days.push(s); }
  // 從最新的往回推，最後一天剛好等於本站第一天的收盤價
  let c = own[0][4]; const px = [];
  for (let i = days.length - 1; i >= 0; i--) { px.unshift([days[i], Math.round(c * 100) / 100]); c = days[i] === EX ? c + CASH : c / (1 + 0.0002 + 0.004 * Math.sin(i / 40)); }
  px.forEach(([date, close], i) => rows.push({ date, open: close, max: close, min: close, close, spread: !i || date === EX ? 0 : close - px[i - 1][1], Trading_Volume: 1e6 }));
  const all = [...px, ...own.map(b => [b[0], b[4]])], i = all.findIndex(p => p[0] === EX);
  const reply = (r, data) => r.fulfill({ json: { status: 200, data }, headers: { 'access-control-allow-origin': '*' } });
  await page.route(/dataset=TaiwanStockPrice&/, r => (/fake-finmind-token/.test(r.request().url()) ? reply(r, rows) : r.fallback()));
  await page.route(/TaiwanStockDividendResult/, r => reply(r, [{ date: EX, before_price: all[i - 1][1], after_price: all[i - 1][1] - CASH, stock_or_cache_dividend: '息' }]));
  return all;
}
/** 一股一股記：每個月 day 號買，除息的現金照參考價再買 */
function byHand(px, { amount, years, day }) {
  const last = px.at(-1)[0], from = `${Number(last.slice(0, 4)) - years}${last.slice(4)}`, due = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) for (let m = 1; m <= 12; m++) { const d = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`; if (d > from && d <= last) due.push(d); }
  let q = 0, plain = 0, k = 0;
  px.forEach(([d, c], i) => { if (d === EX) q += q * CASH / (px[i - 1][1] - CASH); for (; due[k] <= d; k++) { q += amount / 1.001425 / c; plain += amount / 1.001425 / c; } });
  return { n: k, paid: k * amount, value: q * px.at(-1)[1], plain: plain * px.at(-1)[1] };
}

test('定期定額：沒接 token 也能自己填報酬率試算，不連出去 @phone', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false });
  await open(page, '#/dca/2330');
  await expect(hook(page, 'dca-mode-rate')).toHaveAttribute('aria-pressed', 'true');
  expect(await n(page, 'dca-paid')).toBe(600000);
  const want = (a, y, r) => { let v = 0; for (let k = 1; k <= y * 12; k++) v += a * (1 + r / 100) ** (k / 12); return Math.round(v); };
  expect(await n(page, 'dca-value')).toBe(want(5000, 10, 5));
  await hook(page, 'dca-amount-3000').click(); await hook(page, 'dca-years-20').click(); await hook(page, 'dca-rate').fill('-3.5');
  await expect(hook(page, 'dca-amount')).toHaveValue('3000');
  expect(await n(page, 'dca-value')).toBe(want(3000, 20, -3.5)); expect(await n(page, 'dca-profit')).toBeLessThan(0);
  await expect(hook(page, 'dca-row')).toHaveCount(20);
  expect(await hook(page, 'dca-chart').locator('path').count()).toBeGreaterThan(1);
  // 填錯就說，不顯示舊的數字
  await hook(page, 'dca-amount').fill('5');
  await expect(hook(page, 'dca-bad')).toHaveAttribute('data-k', 'amount'); await expect(hook(page, 'dca-value')).toHaveCount(0);
  await hook(page, 'dca-amount').fill('10000');
  expect(await n(page, 'dca-paid')).toBe(2400000);
  expect(await fits(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 想用過去的股價，要先接 token
  await hook(page, 'dca-mode-past').click();
  await expect(hook(page, 'dca-value')).toHaveCount(0); await expect(hook(page, 'dca-open-long')).toBeVisible();
  expect(asked).toEqual([]);
});

test('定期定額：接上 token 後用過去的股價算，數字對得起來 @phone', async ({ page }) => {
  await finmind(page, '2330', { token: false });
  const px = await longPrices(page);
  await open(page, '#/dca/2330');
  await hook(page, 'dca-open-long').click();
  await pasteToken(page);
  await expect(hook(page, 'dca-mode-past')).toHaveAttribute('aria-pressed', 'true');
  await expect(hook(page, 'dca-year')).toHaveAttribute('data-n', /\d/);
  const check = async o => { const w = byHand(px, o); expect(await n(page, 'dca-paid')).toBe(w.paid); expect(Math.abs(await n(page, 'dca-value') - w.value)).toBeLessThan(2); expect(Math.abs(await n(page, 'dca-plain') - w.plain)).toBeLessThan(2); return w; };
  expect((await check({ amount: 5000, years: 10, day: 6 })).n).toBe(120);
  await expect(hook(page, 'dca-short')).toHaveCount(0);
  await hook(page, 'dca-years-3').click(); await hook(page, 'dca-day').selectOption('26'); await hook(page, 'dca-amount-10000').click();
  const w = await check({ amount: 10000, years: 3, day: 26 }); expect(Math.round(w.value)).toBe(Math.round(w.plain));       // 這三年沒有除息
  await expect(hook(page, 'dca-row').first()).toHaveAttribute('data-value', String(await n(page, 'dca-value')));
  await expect(hook(page, 'finmind-credit').filter({ visible: true })).toHaveText('Data provided by FinMind');
  // 上市（查得到）的時間比選的短，要說
  await hook(page, 'dca-years').fill('30');
  await expect(hook(page, 'dca-short')).toBeVisible();
  expect(await fits(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
});

test('定期定額：沒載到就不顯示數字，可以再試；換一檔時填過的數字還在', async ({ page }) => {
  await finmind(page, '2330');
  await longPrices(page);
  let block = true;
  await page.route(/TaiwanStockSplitPrice/, r => (block ? r.fulfill({ status: 402, json: { status: 402 }, headers: { 'access-control-allow-origin': '*' } }) : r.fallback()));
  await open(page, '#/dca/2330');
  await expect(hook(page, 'dca-error')).toBeVisible(); await expect(hook(page, 'dca-value')).toHaveCount(0);
  block = false;
  await hook(page, 'dca-retry').click();
  await expect(hook(page, 'dca-value')).toBeVisible();
  await hook(page, 'dca-amount').fill('7000'); await hook(page, 'dca-mode-rate').click();
  await hook(page, 'dca-code').fill('2317'); await hook(page, 'dca-code').press('Enter');
  await expect(hook(page, 'dca-body')).toHaveAttribute('data-code', '2317');
  await expect(hook(page, 'dca-amount')).toHaveValue('7000'); await expect(hook(page, 'dca-value')).toBeVisible();
  await hook(page, 'dca-code').fill('沒有這檔'); await hook(page, 'dca-code').press('Enter');
  await expect(hook(page, 'dca-code')).toHaveValue('2317');
});

test('從線圖上面打開定期定額，再換一檔', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'open-dca').first().click();
  await expect(hook(page, 'dca-body')).toHaveAttribute('data-code', '2330');
  await go(page, '#/dca/2317');
  await expect(hook(page, 'dca-body')).toHaveAttribute('data-code', '2317');
});

test('美股定期定額：照每天的匯率換成台幣，股利扣稅再買進 @phone', async ({ page }) => {
  const asked = await finmind(page, 'NVDA', { token: false }), data = f => JSON.parse(readFileSync(new URL(`./.data/${f}`, import.meta.url), 'utf8')), fx = data('fx.json').rows;
  await open(page, '#/us/NVDA');
  await hook(page, 'open-dca').click();
  await expect(hook(page, 'dca-body')).toHaveAttribute('data-code', 'NVDA');
  expect(await n(page, 'dca-paid')).toBe(600000);                          // 沒接 token 也能自己填報酬率
  await hook(page, 'dca-mode-past').click(); await hook(page, 'dca-open-long').click();
  await pasteToken(page);
  await hook(page, 'dca-years-3').click();
  await expect(hook(page, 'dca-paid')).toHaveAttribute('data-n', '180000');
  // 自己從假資料再算一次
  const days = []; for (let t = Date.UTC(2021, 0, 4); t < Date.UTC(2026, 5, 20); t += 864e5) if (new Date(t).getUTCDay() % 6) days.push(new Date(t).toISOString().slice(0, 10));
  const px = i => Math.round((180 * (0.6 + 0.0002 * i + 0.1 * Math.sin(i / 60))) * 100) / 100, step = i => Math.floor((i + 23) / 63), rate = d => fx.filter(r => r[0] <= d).at(-1)[1];
  const last = days.at(-1), since = `${Number(last.slice(0, 4)) - 3}${last.slice(4)}`, due = []; for (let k = 1; k <= 36; k++) { const m = 5 + k; due.push(`${2023 + Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}-06`); }
  let q = 0, k = 0; days.forEach((d, i) => { if (i && step(i) !== step(i - 1)) q += q * px(i - 1) * 0.005 * 0.7 / (px(i - 1) * 0.995); for (; due[k] <= d && d > since; k++) q += 5000 / 1.001 / rate(d) / px(i); });
  expect(k).toBe(36);
  expect(Math.abs(await n(page, 'dca-value') / (q * px(days.length - 1) * rate(last)) - 1)).toBeLessThan(0.002);
  await expect(hook(page, 'dca-fx')).toContainText(String(rate(due[0])));
  await expect(hook(page, 'finmind-credit').filter({ visible: true })).toHaveText('Data provided by FinMind');
  expect(asked.filter(a => a !== 'TaiwanStockPrice 2330')).toEqual(['USStockPrice NVDA']);                  // 一開始那頁是 2330；股利不跟 FinMind 查
  expect(await fits(page), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await hook(page, 'dca-code').fill('2330'); await hook(page, 'dca-code').press('Enter');      // 換回台股
  await expect(hook(page, 'dca-body')).toHaveAttribute('data-code', '2330');
});
