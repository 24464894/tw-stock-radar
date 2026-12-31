// 影片小卡：盤後重點變成幾張 1080×1920 的圖。圖裡的字看不出來，所以看每一張上面記的「圖裡有什麼」。
import { readFileSync } from 'node:fs';
import { test, expect, open, hook, isEnglish } from './helpers.mjs';

const page0 = JSON.parse(readFileSync(new URL('./.data/recap/2026-12-23.json', import.meta.url), 'utf8'));
const days = JSON.parse(readFileSync(new URL('./.data/recap/index.json', import.meta.url), 'utf8')).map(d => d.date);
const cards = page => hook(page, 'card'), one = (page, id) => hook(page, 'card', `[data-id="${id}"]`);
const make = async (page, hash = '#/recap') => { await open(page, hash); await hook(page, 'recap-cards').click(); await expect(hook(page, 'cards')).toHaveAttribute('data-state', 'ready', { timeout: 20000 }); };
const saved = async page => { const [d] = await Promise.all([page.waitForEvent('download'), hook(page, 'dialog-ok').click()]); return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) }; };
const size = buf => [buf.readUInt32BE(16), buf.readUInt32BE(20)];
/** ZIP 裡有哪些檔案（沒有再壓縮，直接讀） */
const inside = buf => { const out = []; for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) { const n = buf.readUInt32LE(at + 18), l = buf.readUInt16LE(at + 26); out.push({ name: buf.toString('utf8', at + 30, at + 30 + l), buf: buf.subarray(at + 30 + l, at + 30 + l + n) }); at += 30 + l + n; } return out; };

test('影片小卡：每張的標題跟盤後重點一樣，個股那張有股價線 @phone', async ({ page }) => {
  await make(page);
  await expect(one(page, 'market')).toHaveAttribute('data-title', await hook(page, 'recap-title').textContent());
  const titles = await hook(page, 'recap-pick').locator('h3').allTextContents(); expect(titles.length).toBe(page0.picks.length);
  for (const [i, t] of titles.entries()) {
    await expect(one(page, `pick${i + 1}`)).toHaveAttribute('data-title', t);
    if (page0.picks[i].k === 'stock') await expect(one(page, `pick${i + 1}`)).toHaveAttribute('data-blocks', 'line text');
  }
  expect(page0.picks.some(k => k.k === 'stock'), '測試資料要有一檔個股').toBeTruthy();
  await expect(one(page, 'movers')).toHaveCount(1); await expect(one(page, 'dates')).toHaveCount(1);
});

test('影片小卡：每張都有來源，字沒有超出去 @phone', async ({ page }) => {
  await make(page);
  const all = await cards(page).evaluateAll(list => list.map(e => ({ ...e.dataset, w: e.querySelector('img').naturalWidth, h: e.querySelector('img').naturalHeight })));
  expect(all.length).toBeGreaterThanOrEqual(4);
  for (const c of all) {
    expect([c.w, c.h], c.id).toEqual([1080, 1920]); expect(Number(c.room), `${c.id} 放得下`).toBeGreaterThanOrEqual(0);
    expect(c.credit, c.id).toMatch(isEnglish() ? /(Exchange|Bureau).* 2026.*data\.gov\.tw\/license/ : /資料來源：.+ 2026.*data\.gov\.tw\/license/); expect(c.credit).not.toContain('FinMind');
    if (isEnglish()) expect(c.credit + c.title.replace(/測試\S+/g, '')).not.toMatch(/資料來源|成交|漲停/);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  const box = await hook(page, 'dialog-ok').boundingBox(); expect(box.y + box.height, '按鈕要看得到').toBeLessThanOrEqual(page.viewportSize().height);
});

test('影片小卡：挑幾張存成 ZIP，只挑一張就是圖片 @phone', async ({ page }) => {
  await make(page);
  const n = await cards(page).count(), ok = hook(page, 'dialog-ok');
  await expect(ok).toContainText(String(n));
  await one(page, 'movers').locator('input').uncheck(); await expect(ok).toContainText(String(n - 1));
  const zip = await saved(page), files = inside(zip.buf);
  expect(zip.name).toMatch(/2026-12-23\.zip$/); expect(files.length).toBe(n - 1);
  for (const f of files) { expect(f.name).toMatch(/^\d_.+\.png$/); expect(size(f.buf)).toEqual([1080, 1920]); }
  await expect(hook(page, 'dialog')).toHaveCount(0);
  await hook(page, 'recap-cards').click(); await expect(hook(page, 'cards')).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  for (const box of await hook(page, 'card-pick').all()) await box.uncheck();
  await expect(ok).toBeDisabled();
  await one(page, 'market').locator('input').check();
  const png = await saved(page); expect(png.name).toMatch(/2026-12-23_.+\.png$/); expect(size(png.buf)).toEqual([1080, 1920]);
});

test('影片小卡：以前的日子也能做；股價讀不到就不畫線，其他照常', async ({ page }) => {
  await page.route('**/data/daily/*.json', r => r.fulfill({ status: 404, body: '' }));
  await make(page, `#/recap/${days[1]}`);
  await expect(one(page, 'dates')).toHaveCount(0);                      // 補做的日子沒有接下來的日期
  for (const c of await cards(page).all()) { await expect(c).toHaveAttribute('data-state', 'ready'); expect(await c.getAttribute('data-blocks')).not.toContain('line'); }
  await hook(page, 'dialog-cancel').click(); await expect(hook(page, 'dialog')).toHaveCount(0);
});

test('影片小卡：能分享的裝置一次送出全部', async ({ page }) => {
  await page.addInitScript(() => { navigator.canShare = () => true; navigator.share = async x => { window.sent = x.files.map(f => [f.name, f.type]); }; });
  await make(page);
  await hook(page, 'cards-send').click();
  const sent = await page.evaluate(() => window.sent); expect(sent.length).toBe(await cards(page).count()); expect(sent[0][1]).toBe('image/png');
});

test('影片小卡：標題在看得懂的地方換行', async ({ page }) => {
  test.skip(isEnglish(), '英文照空格換行');
  const market = { ...page0.market, value: 6343.4, value20: 8855.7 }, sector = { ...page0.sectors.in[0], name: '電子零組件業', share: 30.5 };
  await page.route('**/data/recap/2026-12-23.json', r => r.fulfill({ json: { ...page0, market, sectors: { in: [sector], out: [] }, picks: [{ k: 'value_low', rank: [2, 60] }, { k: 'sector', name: '電子零組件業' }] } }));
  await make(page);
  await expect(one(page, 'pick1')).toHaveAttribute('data-lines', '成交值約 6,343 億，／近 60 個交易日第 2 低');
  await expect(one(page, 'pick2')).toHaveAttribute('data-lines', '電子零組件業／佔個股成交值 30.5%');
});
