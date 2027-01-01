// 美股（試用）：排行、篩選、搜尋、換股票、30 分 K 和日 K，還有條款規定要放的文字。
import { readFileSync } from 'node:fs';
import { test, expect, open, hook, painted, finmind, isEnglish, candleTop, dragChart } from './helpers.mjs';

const doc = JSON.parse(readFileSync(new URL('./.data/us/daily.json', import.meta.url), 'utf8'));
const chg = s => (s.bars[4][3] / s.bars[3][3] - 1) * 100;

test('美股：來源文字、排行、篩選、搜尋、線圖 @phone', async ({ page }) => {
  await open(page, '#/us');
  const credit = hook(page, 'us-credit');
  await expect(credit).toHaveText('Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the IEX Historical Data Terms of Use.');
  await expect(credit.locator('a')).toHaveAttribute('href', 'https://www.iex.io/legal/hist-data-terms');
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'NVDA');
  const list = hook(page, 'us-rows').locator('xpath=ancestor::div[1]');
  expect(await list.evaluate(e => e.scrollWidth - e.clientWidth), '排行表不能超出卡片').toBeLessThanOrEqual(0);
  await expect(hook(page, 'us-yahoo')).toHaveAttribute('href', 'https://finance.yahoo.com/quote/NVDA/');
  const canvas = hook(page, 'us-canvas');
  await expect(canvas).toHaveAttribute('data-n', '65');
  await painted(canvas.locator('canvas'));
  await hook(page, 'us-tf-day').click();
  await expect(canvas).toHaveAttribute('data-n', '5');

  await hook(page, 'us-sort-up').click();
  const best = [...doc.stocks].sort((a, b) => chg(b) - chg(a))[0];
  await expect(hook(page, 'us-row').first()).toHaveAttribute('data-code', best.code);
  await hook(page, 'us-min-chg').fill('1');
  await expect(hook(page, 'us-count')).toHaveAttribute('data-n', String(doc.stocks.filter(s => chg(s) >= 1).length));
  await hook(page, 'us-min-chg').fill('');
  await hook(page, 'us-q').fill('積');
  await hook(page, 'us-row').first().click();
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'TSM');
});

test('美股：沒有的代號、只有日 K 的股票', async ({ page }) => {
  await open(page, '#/us/ZZZZ');
  await expect(hook(page, 'us-lost')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/us/T001'; });
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'T001');
  await expect(hook(page, 'us-canvas')).toHaveAttribute('data-tf', 'day');
});

test('美股：拆股和原因不明的跳動有標出來', async ({ page }) => {
  await open(page, '#/us/TSM');
  await expect(hook(page, 'us-canvas')).toHaveAttribute('data-marks', '1');
  await expect(hook(page, 'us-events')).toHaveText(isEnglish() ? '2026-12-21 split: 1 share became 10 shares. Earlier prices are adjusted. See the company announcement ↗' : '2026-12-21 拆股：1 股拆成 10 股，之前的價格已還原。看公司公告 ↗');
  await expect(hook(page, 'us-events').locator('a')).toHaveAttribute('href', 'https://www.sec.gov/Archives/edgar/data/1/a-index.htm');
  await page.evaluate(() => { location.hash = '#/us/BRK.B'; });
  await expect(hook(page, 'us-events')).toContainText(isEnglish() ? /2026-12-22 .*1\.8/ : '2026-12-22 原因不明的大跳動：收盤變成前一天的 1.8 倍。沒有查到拆股公告');
  await expect(hook(page, 'us-src')).toBeHidden();
  await expect(hook(page, 'us-studies')).toBeHidden();
});

const KEY = 'TEST_KEY_abc123456789';
/** 編出來的 Massive 回應：500 個交易日。真的 Massive 不會被呼叫 */
const history = () => { const results = []; let p = 100; for (let t = Date.UTC(2024, 11, 26, 5); results.length < 500; t += 864e5) { const d = new Date(t).getUTCDay(); if (d === 0 || d === 6) continue; const o = p; p = Math.max(20, p + Math.sin(results.length / 9) * 3 + 0.1); results.push({ t, o, h: Math.max(o, p) + 1, l: Math.min(o, p) - 1, c: p, v: 3e6 }); } return { status: 'OK', results }; };
/** 把總開關切到指定的狀態。兩種狀態都要能用，不管現在正式的設定是哪一種 */
const connector = (page, on) => page.route('**/js/usOwn.js*', async r => { const res = await r.fetch(), text = await res.text(); expect(text).toMatch(/KEY_CONNECTOR = (true|false);/); await r.fulfill({ response: res, body: text.replace(/KEY_CONNECTOR = (true|false);/, `KEY_CONNECTOR = ${on};`) }); });
/** 瀏覽器裡每個存東西的地方，連 IndexedDB 一起倒出來 */
const everything = page => page.evaluate(async () => {
  const dbs = await indexedDB.databases(), out = [];
  for (const { name } of dbs) { const db = await new Promise((r, e) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); q.onerror = e; }); for (const s of db.objectStoreNames) out.push(await new Promise((r, e) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(JSON.stringify(q.result)); q.onerror = e; })); db.close(); }
  return { db: out.join(), local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage), url: location.href };
});

test('美股：用自己的金鑰看歷史，金鑰只送給 Massive @phone', async ({ page }) => {
  const seen = [];
  page.on('request', r => seen.push([r.url(), JSON.stringify(r.headers()), r.postData() || '']));
  let status = 401;
  await connector(page, true);
  await page.route('https://api.massive.com/**', r => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(status === 200 ? history() : { error: 'no' }) }));
  await open(page, '#/us/NVDA');
  await expect(hook(page, 'own-key-untested')).toBeVisible();
  await expect(hook(page, 'us-test')).toHaveCount(0);
  expect(await hook(page, 'own-key').getAttribute('type')).toBe('password');
  await hook(page, 'own-key').fill(KEY); await hook(page, 'own-key-ok').click();
  await hook(page, 'own-get').click();
  await expect(hook(page, 'own-key-msg')).toContainText(isEnglish() ? 'key' : '金鑰');
  status = 200;
  await hook(page, 'own-get').click();
  const canvas = hook(page, 'us-canvas');
  await expect(canvas).toHaveAttribute('data-src', 'key'); await expect(canvas).toHaveAttribute('data-n', '500');
  await painted(canvas.locator('canvas'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '頁面不能左右滑').toBeLessThanOrEqual(0);
  await hook(page, 'us-tf-W').click(); await expect(canvas).toHaveAttribute('data-tf', 'W');
  await hook(page, 'us-studies').click(); await hook(page, 'us-study-macd').check();
  await expect(canvas).toContainText('MACD'); await expect(canvas).not.toContainText(isEnglish() ? 'lots' : '張');
  await page.keyboard.press('Escape');
  await hook(page, 'ut-run').click();
  await expect(hook(page, 'ut-return')).toBeVisible({ timeout: 15000 });
  const saved = page.waitForEvent('download'); await hook(page, 'own-save').click();
  const text = readFileSync(await (await saved).path(), 'utf8');
  expect(text.trim().split('\n').length).toBe(501); expect(text).not.toContain(KEY);
  const kept = await everything(page);
  expect(kept.local + kept.db + kept.url, '沒有勾記住，就只在這個分頁').not.toContain(KEY); expect(kept.session).toContain(KEY);
  await hook(page, 'us-src-iex').click(); await expect(canvas).toHaveAttribute('data-src', 'iex');
  await hook(page, 'own-unkey').click();
  await expect(hook(page, 'own-key')).toBeVisible(); await expect(hook(page, 'us-test')).toHaveCount(0);
  expect(JSON.stringify(await everything(page))).not.toContain(KEY);
  const sent = seen.filter(r => r.join().includes(KEY));
  expect(sent.length).toBeGreaterThan(0);
  for (const [url, head] of sent) { expect(url.startsWith('https://api.massive.com/')).toBe(true); expect(url).not.toContain(KEY); expect(head).toContain(`Bearer ${KEY}`); }
});

test('美股：接金鑰關掉時完全看不到，IEX 還在 @phone', async ({ page }) => {
  await connector(page, false);
  await open(page, '#/us/NVDA');
  await expect(hook(page, 'own-file')).toHaveCount(1); await expect(hook(page, 'us-canvas')).toHaveAttribute('data-n', '65');
  for (const h of ['own-key-box', 'own-key', 'own-get', 'own-key-form']) await expect(hook(page, h)).toHaveCount(0);
  await expect(hook(page, 'us-own')).not.toContainText(/金鑰|Massive|API|\bkey\b/);
});

for (const on of [false, true]) test(`美股：匯入自己的 CSV，重新整理還在，可以移除（接金鑰${on ? '打開' : '關掉'}）`, async ({ page }) => {
  await connector(page, on);
  const outside = []; page.on('request', r => { if (r.postData()) outside.push(r.url()); });
  await open(page, '#/us/NVDA');
  const rows = history().results.slice(0, 120).map(r => [new Date(r.t).toISOString().slice(0, 10), r.o, r.h, r.l, r.c, r.v].join());
  await hook(page, 'own-file').setInputFiles({ name: 'a<b>.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date,Open,High,Low,Close,Volume\n${rows.join('\n')}\n<img src=x onerror=window.bad=1>,1,1,1,1,1\n`) });
  await expect(hook(page, 'own-skipped')).toHaveText(isEnglish() ? "Row 122: The date can't be read" : '第 122 列：日期看不懂');
  await page.getByRole('button', { name: isEnglish() ? 'Got it' : '知道了' }).click();
  const canvas = hook(page, 'us-canvas');
  await expect(canvas).toHaveAttribute('data-src', 'file'); await expect(canvas).toHaveAttribute('data-n', '120');
  await page.reload();
  await expect(hook(page, 'own-file-state')).toContainText('a<b>.csv');
  await expect(canvas).toHaveAttribute('data-src', 'iex');
  await hook(page, 'us-src-file').click(); await expect(canvas).toHaveAttribute('data-n', '120');
  await hook(page, 'ut-run').click(); await expect(hook(page, 'ut-return')).toBeVisible({ timeout: 15000 });
  await hook(page, 'own-unfile').click();
  await expect(canvas).toHaveAttribute('data-src', 'iex'); await expect(hook(page, 'own-file-state')).toHaveCount(0);

  await hook(page, 'own-file').setInputFiles({ name: 'odd.csv', mimeType: 'text/csv', buffer: Buffer.from('when,<b>last</b>\n02/01/2024,5\n03/01/2024,6\n') });
  await hook(page, 'map-date').selectOption('0'); await hook(page, 'map-close').selectOption('1'); await hook(page, 'map-order').selectOption('d');
  await page.getByRole('button', { name: isEnglish() ? 'Import' : '匯入', exact: true }).click();
  await expect(hook(page, 'own-file-state')).toContainText(isEnglish() ? /2024-01-02 to 2024-01-03.*2/ : '2024-01-02 到 2024-01-03，2 天');
  expect(await page.evaluate(() => window.bad)).toBeUndefined(); expect(outside).toEqual([]);
});

test('美股的線圖也能上下拖，按「自動」回到原位，換日 K 從自動開始', async ({ page }) => {
  await open(page, '#/us/NVDA');
  const box = hook(page, 'us-canvas'), canvas = box.locator('canvas'), auto = hook(box, 'chart-auto');
  await expect(box).toHaveAttribute('data-n', '65'); await painted(canvas);
  const was = await candleTop(canvas), moved = by => expect.poll(async () => Math.abs(await candleTop(canvas) - was - by)).toBeLessThan(3);
  await dragChart(page, canvas, [0.5, 0.5], [0, 46]); await moved(40);
  await auto.click(); await moved(0); await expect(auto).toBeHidden();
  await dragChart(page, canvas, [0.5, 0.5], [0, -46]); await moved(-40);
  await hook(page, 'us-tf-day').click(); await expect(box).toHaveAttribute('data-n', '5');
  await expect(auto).toBeHidden();
});

test('美股的線圖拖完放開滑鼠，不會自己彈回原位', async ({ page }) => {
  await finmind(page, 'NVDA');
  await open(page, '#/us/NVDA');
  const box = hook(page, 'us-canvas'), canvas = box.locator('canvas');
  for (const src of ['finmind', 'iex']) {
    await hook(page, `us-src-${src}`).click(); await expect(box).toHaveAttribute('data-src', src); await painted(canvas);
    const shot = () => canvas.evaluate(c => c.toDataURL());
    await page.mouse.move(2, 2); await page.waitForTimeout(300); const was = await shot();
    await canvas.evaluate(c => { c.same = true; });
    await dragChart(page, canvas, [0.7, 0.4], [-180, 40]);
    await page.mouse.move(2, 2); await page.waitForTimeout(500);
    expect(await canvas.evaluate(c => c.same), '還是同一張圖').toBe(true);
    expect(await shot()).not.toBe(was);
    await expect(hook(box, 'chart-auto')).toBeVisible();
  }
});
