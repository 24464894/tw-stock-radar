// 使用者自己的 FinMind token：沒接時完全不連出去，接上後線圖、財報、回測、美股有多年歷史，token 只送給 FinMind，也能移除。
import { test, expect, open, openChart, go, hook, cell, painted, downloaded, csvRows, finmind, pasteToken, stored, isEnglish, daily, FM_TOKEN } from './helpers.mjs';
import { chinese } from './chinese.mjs';

const CREDIT = 'Data provided by FinMind';
const note = page => hook(page, 'history-note');
const bars = page => cell(page).getAttribute('data-bars').then(Number);
/** 瀏覽器裡每個存東西的地方，連 IndexedDB 一起倒出來 */
const everything = page => page.evaluate(async () => {
  const out = [];
  for (const { name } of await indexedDB.databases()) { const db = await new Promise((r, e) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); q.onerror = e; }); for (const s of db.objectStoreNames) out.push(await new Promise((r, e) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(JSON.stringify(q.result)); q.onerror = e; })); db.close(); }
  return { db: out.join(), local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage), url: location.href, html: document.documentElement.outerHTML };
});
/** 以前不用 token 時留下的暫存 */
const oldCache = page => page.evaluate(() => new Promise((ok, no) => {
  const r = indexedDB.open('tw-stock-radar-history', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('stock', { keyPath: 'code' }); r.result.createObjectStore('meta'); };
  r.onerror = no; r.onsuccess = () => { const t = r.result.transaction(['stock', 'meta'], 'readwrite'); t.objectStore('stock').put({ code: '2330', at: Date.now(), bars: [['1994-09-05', 1, 1, 1, 1, 1, 0]], insti: [], margin: [] }); t.objectStore('meta').put(true, 'on'); t.oncomplete = () => { r.result.close(); ok(); }; };
}));

test('沒接 token：每一頁都看本站的資料，一次都不連 FinMind，以前的暫存也清掉', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false }), out = [];
  page.on('request', r => { if (/finmind/i.test(new URL(r.url()).hostname)) out.push(r.url()); });
  await page.route('**/blank', r => r.fulfill({ contentType: 'text/html', body: '<p>' }));
  await page.goto('blank'); await oldCache(page);
  await openChart(page, '2330');
  await expect(note(page)).toHaveAttribute('data-state', 'off');
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  await expect(hook(page, 'toggle-long')).toHaveAttribute('aria-pressed', 'false');
  await expect(note(page)).not.toContainText(CREDIT);
  await go(page, '#/fund/2330'); await expect(hook(page, 'fund-open-long')).toBeVisible(); await expect(hook(page, 'fund-latest')).toContainText(/\d/);
  await go(page, '#/season/2330'); await expect(hook(page, 'season-open-long')).toBeVisible();
  await go(page, '#/us/NVDA'); await expect(hook(page, 'us-finmind')).toHaveAttribute('data-state', 'off'); await expect(hook(page, 'us-canvas')).toHaveAttribute('data-src', 'iex'); await expect(hook(page, 'us-test')).toHaveCount(0);
  await go(page, '#/strategy');
  await hook(page, 'set-universe').selectOption('single');
  await expect(hook(page, 'set-long')).toBeVisible();
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'bt-result')).toBeVisible({ timeout: 20000 });
  await expect(hook(page, 'bt-result').locator('[data-hook="finmind-credit"]')).toHaveCount(0);
  expect(asked).toEqual([]); expect(out).toEqual([]);
  expect((await everything(page)).db).not.toContain('1994-09-05');
});

test('接上 token：線圖有多年歷史，token 只送給 FinMind @phone', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false }), sent = [];
  page.on('request', r => { const all = [r.url(), JSON.stringify(r.headers()), r.postData() || ''].join(); if (all.includes(FM_TOKEN)) sent.push(r); });
  await openChart(page, '2330');
  await hook(page, 'long-open').click();
  await expect(hook(page, 'fm-token')).toHaveAttribute('type', 'password');
  await pasteToken(page, 'abc');                       // 太短，不用問 FinMind 就知道不對
  await expect(hook(page, 'dialog').locator('.dlg-msg')).toContainText('token'); expect(asked).toEqual([]);
  await pasteToken(page, 'wrong-token-0123456789');    // FinMind 不認得
  await expect(hook(page, 'dialog').locator('.dlg-msg')).toContainText(isEnglish() ? "didn't accept" : '沒有接受'); expect(asked).toEqual(['拒絕']);
  expect(await stored(page, 'private.finmind-token')).toBeNull();
  await pasteToken(page, ` Bearer ${FM_TOKEN}\n`);     // 多複製到的空白和 Bearer 會去掉
  await expect(hook(page, 'dialog')).toHaveCount(0);
  await expect(note(page)).toHaveAttribute('data-state', 'on'); await expect(note(page)).toContainText(CREDIT);
  expect(await bars(page)).toBeGreaterThan(1000);
  await expect(hook(page, 'toggle-long')).toHaveAttribute('aria-pressed', 'true');
  await expect(cell(page)).toContainText(CREDIT);
  await painted(hook(page, 'chart-canvas').first());
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 下載的資料只有本站自己的日子
  await hook(page, 'open-export').click();
  const rows = csvRows(await downloaded(page, () => hook(page, 'export-csv').click()));
  expect(rows.filter(r => /^"?\d{4}-/.test(r))).toHaveLength(daily('2330').bars.length);
  expect(rows.join()).not.toContain('FinMind');
  expect(sent.length).toBeGreaterThan(0);
  for (const r of sent) expect(new URL(r.url()).host).toBe('api.finmindtrade.com');
  const kept = await everything(page);
  expect(kept.db + kept.session + kept.url + kept.html).not.toContain(FM_TOKEN); expect(kept.local).toContain(FM_TOKEN);
  expect(Object.keys(await page.evaluate(() => ({ ...localStorage }))).filter(k => k.startsWith('tw-stock-radar')).join()).not.toContain('finmind');
  await page.reload();                                 // 接一次就好
  await expect(note(page)).toHaveAttribute('data-state', 'on');
});

test('不勾記住：只用到關掉分頁；移除 token 後什麼都不留，也不再連出去', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false });
  await open(page, '#/about');
  await hook(page, 'about-connect').click();
  await pasteToken(page, FM_TOKEN, { keep: false });
  await expect(hook(page, 'dialog')).toHaveCount(0);
  let kept = await everything(page);
  expect(kept.local).not.toContain(FM_TOKEN); expect(kept.session).toContain(FM_TOKEN);
  await go(page, '#/fund/2330');
  await expect(hook(page, 'fund-table').locator('tbody tr')).toHaveCount(12);
  await expect(hook(page, 'page-fund').locator('[data-hook="finmind-credit"]')).toHaveText(CREDIT);
  expect((await everything(page)).db).toContain('2330#fund');
  await hook(page, 'long-about').click();
  await expect(hook(page, 'fm-state')).toHaveAttribute('data-state', 'tab');
  await hook(page, 'fm-remove').click();
  await expect(hook(page, 'fund-open-long')).toBeVisible();
  kept = await everything(page);
  expect(JSON.stringify(kept)).not.toContain(FM_TOKEN); expect(kept.db).not.toContain('2330');
  const n = asked.length;
  await go(page, '#/season/2330'); await expect(hook(page, 'season-open-long')).toBeVisible();
  await go(page, '#/chart/2317'); await expect(cell(page)).toHaveAttribute('data-code', '2317'); await expect(note(page)).toHaveAttribute('data-state', 'off');
  expect(asked).toHaveLength(n);
});

test('token 在 FinMind 換過了：線圖先看本站的，可以直接換一個', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false });
  await open(page, '#/', { store: { 'private.finmind-token': 'replaced-token-0123456789' } });
  await go(page, '#/chart/2330');
  await expect(note(page)).toHaveAttribute('data-state', 'failed');
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  const n = asked.length; expect(n).toBeLessThanOrEqual(3);
  await go(page, '#/chart/2317');                      // 被拒絕之後先停，不要一直用錯的查
  await expect(cell(page)).toHaveAttribute('data-code', '2317'); await expect(note(page)).toHaveAttribute('data-state', 'failed');
  expect(asked).toHaveLength(n);
  await go(page, '#/chart/2330'); await expect(cell(page)).toHaveAttribute('data-code', '2330');
  await hook(page, 'long-change').click();
  await pasteToken(page);
  await expect(note(page)).toHaveAttribute('data-state', 'on');
});

test('回測：沒接時可以從時段下面接上，接上就能選以前的時段', async ({ page }) => {
  await finmind(page, '2330', { token: false });
  await open(page, '#/paper');
  await hook(page, 'set-universe').selectOption('single'); await hook(page, 'set-code').fill('2330'); await hook(page, 'set-code').blur();
  await expect(hook(page, 'set-range')).not.toContainText('2021-01-04');
  await hook(page, 'set-long').click();
  await pasteToken(page);
  await expect(hook(page, 'set-range')).toContainText('2021-01-04');
  await expect(hook(page, 'set-long')).toBeHidden();
  await hook(page, 'set-start').fill('2022-03-01'); await hook(page, 'set-end').fill('2022-12-30');
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'bt-result')).toHaveAttribute('data-from', '2022-03-01', { timeout: 20000 });
  await expect(hook(page, 'bt-result').locator('[data-hook="finmind-credit"]')).toHaveText(CREDIT);
});

test('美股：接上 token 就有多年日 K，可以換回 IEX，也能回測 @phone', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false }), canvas = hook(page, 'us-canvas');
  await open(page, '#/us/BRK.B');
  await expect(canvas).toHaveAttribute('data-src', 'iex');
  await hook(page, 'us-fm-open').click();
  await pasteToken(page);
  await expect(canvas).toHaveAttribute('data-src', 'finmind');
  expect(asked.filter(a => a.startsWith('US'))).toEqual(['USStockPrice BRK-B']);
  const n = Number(await hook(page, 'us-fm-got').getAttribute('data-n')); expect(n).toBeGreaterThan(1000);
  await expect(canvas).toHaveAttribute('data-n', String(n));
  await expect(hook(page, 'us-tip')).toContainText(CREDIT);
  await painted(canvas.locator('canvas'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '頁面不能左右滑').toBeLessThanOrEqual(0);
  await hook(page, 'ut-run').click(); await expect(hook(page, 'ut-return')).toBeVisible({ timeout: 15000 });
  await expect(hook(page, 'own-save'), 'FinMind 的資料不能下載').toHaveCount(0);
  await hook(page, 'us-src-iex').click(); await expect(canvas).toHaveAttribute('data-src', 'iex');
  await go(page, '#/us/NVDA');                         // 選過 IEX 就留在 IEX，多年的還是查好了
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'NVDA'); await expect(hook(page, 'us-finmind')).toHaveAttribute('data-state', 'on');
  await expect(canvas).toHaveAttribute('data-src', 'iex');
  await hook(page, 'us-src-finmind').click(); await expect(canvas).toHaveAttribute('data-src', 'finmind');
  await go(page, '#/us/BRK.B'); await expect(canvas).toHaveAttribute('data-src', 'finmind');
  expect(asked.filter(a => a === 'USStockPrice BRK-B'), '看過的不用再查').toHaveLength(1);
});

test('接了 token，自己寫的指標也用多年歷史算', async ({ page }) => {
  const mine = { id: 'local-a1', name: '均線', source: '//@version=6\nindicator("t", overlay=true)\nplot(ta.sma(close, 5), "avg", color=color.orange)\n', settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] };
  await finmind(page, '2330');
  await openChart(page, '2330', { store: { 'tw-stock-radar.strategies': [mine], 'tw-stock-radar.workbench': { studies: [{ key: 'vol' }, { key: 'my:local-a1', name: '均線', p: {} }] } } });
  await expect.poll(() => cell(page).getAttribute('data-bars').then(Number)).toBeGreaterThan(1000);
  await expect(cell(page)).toHaveAttribute('data-mine', 'ok', { timeout: 30000 });
  await go(page, '#/us/NVDA');
  const canvas = hook(page, 'us-canvas'); await expect(canvas).toHaveAttribute('data-src', 'finmind');
  await hook(page, 'us-studies').click(); await hook(page, 'us-study-my:local-a1').check();
  await expect(canvas).toHaveAttribute('data-mine', 'ok', { timeout: 30000 });
  await expect(canvas).toContainText('均線');
});

test('資料頁教怎麼註冊和拿到 token；貼成 API 的網址會說清楚；接上後教學收起來 @phone', async ({ page }) => {
  const asked = await finmind(page, '2330', { token: false }), guide = hook(page, 'about-guide');
  await open(page, '#/about');
  await expect(guide.locator('li')).toHaveCount(6); await expect(guide.locator('li').first()).toBeVisible();       // 沒接過的人不用先展開
  const urls = ['https://finmindtrade.com/analysis/#/account/register', 'https://finmindtrade.com/analysis/#/account/user'];
  for (const u of urls) await expect(guide.locator(`a[href="${u}"]`)).toHaveAttribute('target', '_blank');
  await expect(guide.locator('[data-hook="fm-not-url"]')).toContainText('api.finmindtrade.com');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '頁面不能左右滑').toBeLessThanOrEqual(0);
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
  await hook(page, 'about-connect').click();
  await hook(page, 'fm-guide').locator('summary').click();                                  // 其他頁也是打開這個視窗，在這裡就看得到同一份教學
  await expect(hook(page, 'fm-guide').locator('li')).toHaveCount(6); await expect(hook(page, 'fm-guide').locator('li').last()).toBeVisible();
  const b = await hook(page, 'dialog').boundingBox(); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height, '比畫面高就在視窗裡捲').toBeLessThanOrEqual(page.viewportSize().height);
  await hook(page, 'fm-guide').locator('summary').click();
  await pasteToken(page, 'https://api.finmindtrade.com/api/v4/data?');
  await expect(hook(page, 'dialog').locator('.dlg-msg')).toContainText(isEnglish() ? 'web address' : '網址，不是 token'); expect(asked).toEqual([]);
  await pasteToken(page);
  await expect(hook(page, 'dialog')).toHaveCount(0);
  await expect(guide).not.toHaveAttribute('open');
});

test('對話框：英文版沒有中文，手機不會超出去 @phone', async ({ page }) => {
  await finmind(page, '2330', { token: false });
  await open(page, '#/about');
  const fits = async () => { const b = await hook(page, 'dialog').boundingBox(), v = page.viewportSize(); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(v.width); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(v.height); };
  const none = async () => { if (isEnglish()) expect(await chinese(page)).toEqual([]); };
  await hook(page, 'about-connect').click();
  await hook(page, 'fm-more').locator('summary').click(); await fits(); await none();
  await pasteToken(page);
  await expect(hook(page, 'dialog')).toHaveCount(0); await none();
  await hook(page, 'about-connect').click();
  await expect(hook(page, 'fm-state')).toHaveAttribute('data-state', 'device'); await fits(); await none();
});
