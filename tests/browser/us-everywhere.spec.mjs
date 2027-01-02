// 美股也能用的舊功能：我的持股、季節性、模擬交易，和它們之間的按鈕。持股都是編的，FinMind 是假的 (cloud.mjs)。
import { readFileSync } from 'node:fs';
import { test, expect, open, go, hook, stored, stock, finmind, pasteToken, downloaded, csvRows, signIn, USER, FM_TOKEN } from './helpers.mjs';

const data = name => JSON.parse(readFileSync(new URL(`./.data/${name}`, import.meta.url), 'utf8'));
const us = data('us/daily.json'), iex = code => us.stocks.find(s => s.code === code).bars.at(-1)[3];
const fx = data('fx.json').rows, now = fx.at(-1)[1], rate = d => fx.filter(r => r[0] <= d).at(-1)[1];
const KEY = 'tw-stock-radar.doc.holdings/main', seed = doc => ({ store: { [KEY]: { v: 1, discount: 60, rows: [], ...doc } } });
const form = page => hook(page, 'dialog'), n = (page, name, k = 'n') => hook(page, name).getAttribute(`data-${k}`).then(Number);
const pos = (page, code) => hook(page, 'hd-pos', `[data-code="${code}"]`);
const fits = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
/** 跟 cloud.mjs 的假美股一樣：每一天的 [日期, 收盤, 這天除息每股配多少] */
const fake = (() => {
  const days = []; for (let t = Date.UTC(2021, 0, 4); t < Date.UTC(2026, 5, 20); t += 864e5) if (new Date(t).getUTCDay() % 6) days.push(new Date(t).toISOString().slice(0, 10));
  const px = i => Math.round((180 * (0.6 + 0.0002 * i + 0.1 * Math.sin(i / 60))) * 100) / 100, step = i => Math.floor((i + 23) / 63);
  return days.map((d, i) => [d, px(i), i && step(i) !== step(i - 1) ? px(i - 1) * 0.005 : 0]);
})();

test('美股持股：美元記帳、照當天匯率換台幣，拆股和股利都算 @phone', async ({ page }) => {
  const asked = await finmind(page, '', { token: false }), day = '2024-01-02', close = fake.find(b => b[0] === day)[1], tw = stock('2330').close;
  // 台股 1000 股；美股買 4 股，成交價是現在股價基準的兩倍：後來 1 股拆成 2 股
  await open(page, '#/holdings', seed({ rows: [['2026-12-22', '2330', 'b', 1000, tw, 0, 0]], us: [[day, 'NVDA', 'b', 4, close * 2, 1, 0]] }));
  await expect(hook(page, 'hd-us')).toBeVisible();
  await expect(pos(page, 'NVDA')).toHaveAttribute('data-qty', '4');
  await expect(hook(page, 'holdings-gaps').locator('[data-k=usLong]')).toBeVisible();
  expect(Number(await hook(page, 'hd-rate').textContent())).toBe(now);
  await expect(hook(page, 'iex-credit').first()).toBeVisible();
  expect(asked).toEqual([]);
  await hook(page, 'holdings-long').click(); await pasteToken(page);
  await expect(pos(page, 'NVDA')).toHaveAttribute('data-qty', '8');
  await expect(hook(page, 'holdings-gaps').locator('[data-k=usSplit]')).toBeVisible();
  const paid = fake.filter(b => b[0] > day && b[2]), usd = paid.reduce((s, b) => s + 8 * b[2] * 0.7, 0), twd = paid.reduce((s, b) => s + 8 * b[2] * 0.7 * rate(b[0]), 0);
  expect(paid.length).toBeGreaterThan(5);
  expect(Math.abs(Number(await pos(page, 'NVDA').getAttribute('data-usd')) - (8 * iex('NVDA') - 8 * close - 1 + usd))).toBeLessThan(0.05);
  const total = 8 * iex('NVDA') * now - (8 * close + 1) * rate(day) + twd;
  expect(Math.abs(Number(await pos(page, 'NVDA').getAttribute('data-total')) - total)).toBeLessThan(3);
  expect(Math.abs(await n(page, 'hd-mv') - (1000 * tw + 8 * iex('NVDA') * now))).toBeLessThan(2);         // 上面的合計是台股加美股，都是台幣
  expect(Math.abs(await n(page, 'hd-divs') - twd)).toBeLessThan(3);
  expect(asked.filter(a => a.startsWith('US')), '美股一檔只查一次').toEqual(['USStockPrice NVDA']);
  await expect(hook(page, 'finmind-credit')).toHaveText('Data provided by FinMind');
  await fits(page);
  // 自動算的股利可以換成實際領到的美元
  await hook(hook(page, 'hd-log', `[data-auto][data-code="NVDA"][data-d="${paid.at(-1)[0]}"]`), 'hd-fix').click();
  await expect(form(page).locator('[name=code]')).toHaveValue('NVDA');
  await form(page).locator('[name=px]').fill('100');
  await hook(page, 'dialog-ok').click();
  await expect.poll(async () => Math.abs(await n(page, 'hd-divs') - (twd + (100 - 8 * paid.at(-1)[2] * 0.7) * rate(paid.at(-1)[0])))).toBeLessThan(3);
  const doc = await stored(page, KEY);
  expect(doc.rows, '台股的紀錄還是原本的樣子').toEqual([['2026-12-22', '2330', 'b', 1000, tw, 0, 0]]);
  expect(doc.us.map(r => r.slice(0, 3))).toEqual([[day, 'NVDA', 'b'], [paid.at(-1)[0], 'NVDA', 'a']]);
});

test('美股持股：從美股頁記一筆、自己填匯率、賣掉一部分，匯出再匯入都在 @phone', async ({ page }) => {
  await open(page, '#/us/NVDA');
  await hook(page, 'open-holdings').click();
  await expect(form(page).locator('[name=code]')).toHaveValue('NVDA');
  await expect(hook(page, 'hd-fx')).toBeVisible();
  await expect(form(page).locator('[name=tax]')).toBeHidden();
  const fill = async o => { for (const [k, v] of Object.entries(o)) await form(page).locator(`[name=${k}]`).fill(String(v)); };
  await fill({ d: '2026-12-18', qty: 2.5, px: 100 });
  await expect(hook(page, 'hd-fx')).toHaveAttribute('placeholder', new RegExp(String(rate('2026-12-18'))));
  await fill({ fx: 31.5, fee: 1 });
  await expect(hook(page, 'hd-est')).toContainText('$251.00');
  await expect(hook(page, 'hd-est')).toContainText(Math.round(251 * 31.5).toLocaleString('en-US'));
  await fits(page);
  await hook(page, 'dialog-ok').click();
  await expect(pos(page, 'NVDA')).toHaveAttribute('data-qty', '2.5');
  expect((await stored(page, KEY)).us).toEqual([['2026-12-18', 'NVDA', 'b', 2.5, 100, 1, 0, 31.5]]);
  expect(await n(page, 'hd-float')).toBe(Math.round(2.5 * iex('NVDA') * now - 251 * 31.5));
  await hook(page, 'hd-sell').click();
  await expect(form(page).locator('[name=qty]')).toHaveValue('2.5');
  await fill({ d: '2026-12-22', qty: 1, px: 120 });
  await hook(page, 'dialog-ok').click();
  await expect(pos(page, 'NVDA')).toHaveAttribute('data-qty', '1.5');
  const file = await downloaded(page, () => hook(page, 'holdings-csv').click());
  expect(csvRows(file)).toHaveLength(3); expect(csvRows(file)[1]).toContain('USD');
  await hook(page, 'holdings-clear').click(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'holdings')).toHaveAttribute('data-n', '0');
  await hook(page, 'holdings-import').click();
  await form(page).locator('input[type=file]').setInputFiles({ name: 'h.csv', mimeType: 'text/csv', buffer: file });
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'hd-found')).toHaveAttribute('data-n', '2');
  await hook(page, 'dialog-ok').click();
  await expect(pos(page, 'NVDA')).toHaveAttribute('data-qty', '1.5');
  expect((await stored(page, KEY)).us.map(r => [r[0], r[2], r[3], r[7] ?? null])).toEqual([['2026-12-18', 'b', 2.5, 31.5], ['2026-12-22', 's', 1, null]]);
});

test('美股持股：查不到匯率就只算美元，不會拿別的數字湊；台股不受影響', async ({ page }) => {
  await page.route('**/data/fx.json', r => r.fulfill({ status: 404 }));
  await open(page, '#/holdings', seed({ rows: [['2026-12-22', '2330', 'b', 1000, 100, 0, 0]], us: [['2026-12-18', 'NVDA', 'b', 1, 100, 0, 0]] }));
  await expect(hook(page, 'holdings-gaps').locator('[data-k=fx]')).toBeVisible();
  expect(Number(await pos(page, 'NVDA').getAttribute('data-usd'))).toBeCloseTo(iex('NVDA') - 100, 2);
  await expect(pos(page, 'NVDA')).toHaveAttribute('data-total', '');
  expect(await n(page, 'hd-mv')).toBe(Math.round(1000 * stock('2330').close));
});

test('美股持股：登入後跟台股一起存進帳號；加進自選、設警示都可以', async ({ page }) => {
  await open(page, '#/holdings', seed({ rows: [['2026-12-22', '2330', 'b', 1000, 100, 0, 0]], us: [['2026-12-18', 'BRK.B', 'b', 1, 100, 0, 0]] }));
  await hook(page, 'holdings-watch').click();
  await expect.poll(() => stored(page, 'tw-stock-radar.watchlist')).toEqual(expect.arrayContaining(['2330', 'BRK0B']));
  await hook(pos(page, 'BRK.B'), 'hd-alert').click();
  await form(page).locator('[name=v]').fill('1'); await hook(page, 'dialog-ok').click();
  await expect(form(page)).toHaveCount(0);
  expect((await stored(page, 'tw-stock-radar.doc.alerts/all')).items[0]).toMatchObject({ kind: 'price', code: 'BRK.B' });
  await signIn(page, USER);
  await expect.poll(() => page.cloud.table('user_docs').find(d => d.kind === 'holdings')?.data).toMatchObject({ rows: [['2026-12-22', '2330', 'b', 1000, 100, 0, 0]], us: [['2026-12-18', 'BRK.B', 'b', 1, 100, 0, 0]] });
  await go(page, '#/holdings');
  await expect(pos(page, 'BRK.B')).toBeVisible();
  await pos(page, 'BRK.B').locator('.hd-code').click();
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'BRK.B');
});

test('美股季節性：接上 token 才算，選月份、換成不含股利都可以 @phone', async ({ page }) => {
  const asked = await finmind(page, '', { token: false });
  await open(page, '#/us/NVDA');
  await hook(page, 'open-season').click();
  await expect(hook(page, 'season-open-long')).toBeVisible();
  expect(asked).toEqual([]);
  await hook(page, 'season-open-long').click(); await pasteToken(page);
  await expect(hook(page, 'season-stat')).toHaveCount(12);
  await hook(page, 'season-month', '[data-m="3"]').click();
  const three = () => hook(page, 'season-stat', '[data-m="3"]').getAttribute('data-avg').then(Number), all = async () => (await hook(page, 'season-stat').evaluateAll(l => l.map(r => Number(r.dataset.avg)))).reduce((a, b) => a + b, 0);
  // 三月的平均，自己用假資料的收盤價算一次
  const last = m => fake.filter(b => b[0].startsWith(m)).at(-1)[1], own = [2021, 2022, 2023, 2024, 2025, 2026].map(y => (last(`${y}-03`) / last(`${y}-02`) - 1) * 100);
  const withDiv = await all();
  await hook(page, 'season-key-raw').click();
  expect(await three()).toBeCloseTo(own.reduce((a, b) => a + b, 0) / own.length, 2);
  expect(withDiv, '含股利的一定比較高').toBeGreaterThan(await all());
  await expect(hook(page, 'season-others')).toBeVisible();
  await expect(hook(page, 'finmind-credit').first()).toHaveText('Data provided by FinMind');
  expect(asked.filter(a => !/ 2330$/.test(a)), '2330 是接 token 時試一下能不能用').toEqual(['USStockPrice NVDA']);
  await fits(page);
  await hook(hook(page, 'page-season'), 'open-simulate').click();
  await expect(hook(page, 'set-code')).toHaveValue('NVDA');
});

const row = (id, name, source) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] });
const ST = 'tw-stock-radar.strategies', DAILY = row('local-a', '天天買', '買進: 收盤 > 0\n最長持有: 5\n');
const PINE = row('local-p', '我的 Pine', '//@version=6\nstrategy("x", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=90)\nif bar_index % 10 == 0\n    strategy.entry("a", strategy.long)\nif bar_index % 10 == 5\n    strategy.close("a")\n');

test('美股模擬交易：選美股、時段、換成台幣，籌碼策略說不能跑 @phone', async ({ page }) => {
  const asked = await finmind(page, '', { token: false }), CHIPS = row('local-c', '看法人', '買進: 投信 > 0\n賣出: 投信 < 0\n');
  await open(page, '#/paper/test?code=NVDA&s=mine:local-a', { store: { [ST]: [DAILY, CHIPS] } });
  await expect(hook(page, 'set-code')).toHaveValue('NVDA');
  await expect(hook(page, 'set-capital-us')).toBeVisible(); await expect(hook(page, 'set-capital')).toBeHidden();
  await expect(hook(page, 'set-range')).toContainText(us.days[0]);                  // 沒接 token 只有本站的幾天
  expect(asked).toEqual([]);
  await hook(page, 'set-long').click(); await pasteToken(page);
  await expect(hook(page, 'set-range')).toContainText('2021-01-04');
  await hook(page, 'set-start').fill('2022-03-01'); await hook(page, 'set-end').fill('2022-12-30');
  await hook(page, 'set-capital-us').fill('5000'); await hook(page, 'set-fee-us').fill('0');
  await hook(page, 'run-backtest').click();
  const result = hook(page, 'bt-result');
  await expect(result).toBeVisible({ timeout: 20000 });
  expect([await result.getAttribute('data-from'), await result.getAttribute('data-to')]).toEqual(['2022-03-01', '2022-12-30']);
  await expect(hook(page, 'bt-twd')).toHaveAttribute('data-v', /^-?\d/);
  await expect(result).toContainText('NVDA');
  await expect(hook(page, 'finmind-credit').first()).toBeVisible();
  expect([...new Set(asked)].filter(a => !/ 2330$/.test(a))).toEqual(['USStockPrice NVDA']);
  await fits(page);
  // 用到籌碼的策略：說清楚，不是跑出沒有交易的結果
  await go(page, '#/paper/test?code=NVDA&s=mine:local-c');
  await expect(hook(page, 'sim-strategy')).toHaveValue('mine:local-c');
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'run-busy')).not.toBeEmpty({ timeout: 15000 });
  await expect(hook(page, 'bt-trade')).toHaveCount(0);
  // 換回台股，用回台幣的本金
  await hook(page, 'set-code').fill('2330'); await hook(page, 'set-code').press('Tab');
  await expect(hook(page, 'set-capital')).toBeVisible(); await expect(hook(page, 'set-capital-us')).toBeHidden();
});

test('美股模擬交易：Pine 策略也能跑', async ({ page }) => {
  await finmind(page, '');
  await open(page, '#/paper/test?code=NVDA&s=mine:local-p', { store: { [ST]: [PINE] } });
  await expect(hook(page, 'set-range')).toContainText('2021-01-04');
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'bt-result')).toBeVisible({ timeout: 25000 });
  await expect(hook(page, 'bt-trade').first()).toBeVisible();
  await expect(hook(page, 'bt-twd')).toBeVisible();
});

test('美股財報：近四季、本益比、單季和全年，沒有的會說 @phone', async ({ page }) => {
  const asked = await finmind(page, '', { token: false }), doc = data('us/fin/NVDA.json'), last4 = doc.q.slice(-4), sum = i => last4.reduce((a, r) => a + r[i], 0);
  await open(page, '#/us/NVDA');
  await hook(page, 'open-fund').click();
  await expect(hook(page, 'fund-us')).toHaveAttribute('data-state', 'ok');
  expect(await n(page, 'fus-rev')).toBe(sum(1)); expect(await n(page, 'fus-net')).toBe(sum(4));
  expect(await n(page, 'fus-pe')).toBeCloseTo(iex('NVDA') / sum(5), 6);
  await expect(hook(page, 'fus-row')).toHaveCount(9);
  await expect(hook(page, 'fus-row', '[data-end="2026-01-25"]')).toContainText(/推算|Derived/);
  await expect(hook(page, 'fus-row').first()).toContainText('+21.6%');              // 每季多 5%，四季就是 1.05 的四次方
  await expect(hook(page, 'fus-source')).toContainText('SEC'); await expect(hook(page, 'iex-credit')).toBeVisible();
  await fits(page);
  await hook(page, 'fus-y').click();
  await expect(hook(page, 'fus-row')).toHaveCount(3); await expect(hook(page, 'fus-row').first()).toContainText('+50.0%');
  await go(page, '#/fund/TSM');                                                      // 外國公司沒有，要說，不能空白或跳到別檔
  await expect(hook(page, 'fund-us')).toHaveAttribute('data-state', 'none');
  await expect(hook(page, 'fund-us')).toHaveAttribute('data-code', 'TSM');
  await go(page, '#/fund/2330');
  await expect(hook(page, 'fund-latest')).toBeVisible();
  expect(asked).toEqual([]);
});

test('美股自己下單：另外一本美元的帳，隔天成交、算手續費，跟台股分開 @phone', async ({ page }) => {
  const BOOK = 'tw-stock-radar.doc.paper/main', bars = us.stocks.find(s => s.code === 'NVDA').bars;
  await page.clock.setFixedTime(new Date('2026-12-24T12:00:00+08:00'));                  // 美東 12/23 晚上：12/23 已經收盤，現在下的單要等下一個交易日
  await open(page, '#/us/NVDA');
  await hook(page, 'open-paper').click();
  await expect(hook(page, 'paper-market-us')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-pane=manual] [name=cash]').fill('5000'); await page.locator('[data-pane=manual] [name=disc]').fill('0.5');
  await hook(page, 'paper-start').click();
  const f = hook(page, 'paper-form');
  await expect(f.locator('[name=code]')).toHaveValue('NVDA');
  await f.locator('[name=qty]').fill('3'); await hook(page, 'paper-send').click();
  await expect(hook(page, 'paper-wait')).toHaveCount(1);
  await fits(page);
  const { us: doc, cash } = await stored(page, BOOK); expect(doc).toMatchObject({ cash: 5000, fee: 0.5 }); expect(cash, '台股那本還沒開始').toBeUndefined();
  // 當成 12/21 美東收盤後下的單：12/22 開盤成交
  const at = Date.parse('2026-12-21T22:00:00Z');
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [BOOK, JSON.stringify({ us: { ...doc, at, orders: doc.orders.map(o => ({ ...o, at })) } })]);
  await go(page, '#/paper/manual'); await page.reload();
  await hook(page, 'paper-market-us').click();
  const book = hook(page, 'paper-book'); await expect(book).toHaveAttribute('data-market', 'us');
  const px = bars[3][0], cost = 3 * px + Math.round(3 * px * 0.5) / 100;
  expect(Number(await book.getAttribute('data-cash'))).toBeCloseTo(5000 - cost, 1);
  expect(Number(await book.getAttribute('data-equity'))).toBeCloseTo(5000 - cost + 3 * bars[4][3], 1);
  await expect(hook(page, 'iex-credit')).toBeVisible();
  await expect.poll(async () => (await stored(page, BOOK)).us.curve?.length).toBe(3);
  await hook(page, 'paper-market-tw').click();                                       // 台股那本還沒開始，不會用到美元的錢
  await expect(hook(page, 'paper-start')).toBeVisible();
  await go(page, '#/chart/2330'); await go(page, '#/paper?code=2330');
  await expect(hook(page, 'paper-market-tw')).toHaveAttribute('aria-pressed', 'true');
});

test('自己下單：已經有台股的帳也能再開美股的，登入後兩本都在，帳號裡只佔一份', async ({ page }) => {
  const BOOK = 'tw-stock-radar.doc.paper/main', at = Date.parse('2026-12-22T18:00:00+08:00');
  await page.clock.setFixedTime(new Date('2026-12-24T12:00:00+08:00'));
  await open(page, '#/paper?code=NVDA', { store: { [BOOK]: { v: 1, cash: 300000, discount: 60, at, orders: [], divs: [] } } });
  await hook(page, 'paper-start').click();
  await expect(hook(page, 'paper-book')).toHaveAttribute('data-market', 'us');
  expect(await stored(page, BOOK)).toMatchObject({ cash: 300000, discount: 60, us: { cash: 10000 } });
  await signIn(page, USER);
  const docs = () => page.cloud.table('user_docs').filter(d => d.kind === 'paper');
  await expect.poll(() => docs().map(d => [d.key, d.data.cash, d.data.us?.cash])).toEqual([['main', 300000, 10000]]);
  await go(page, '#/paper/manual');
  await hook(page, 'paper-market-tw').click(); await expect(hook(page, 'paper-book')).toHaveAttribute('data-market', 'tw');
  await hook(page, 'paper-market-us').click(); await expect(hook(page, 'paper-book')).toHaveAttribute('data-market', 'us');
});
