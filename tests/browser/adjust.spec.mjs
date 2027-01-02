// 還原股價開關和除權息的記號。算得對不對在 tests/test_adjust_js.py，這裡看按下去有沒有跟著換。
import { test, expect, open, snapshot, go, openChart, hook, cell, painted, stored, daily, downloaded, csvRows, finmind } from './helpers.mjs';

const CODE = '2317', K = 100, canvas = page => hook(page, 'chart-canvas').first();
/** 讓 2317 在第 100 根除息一成，參考價可以選擇要不要給 */
async function exDividend(page, known = true) {
  const d = daily(CODE), day = d.bars[K][0], prev = d.bars[K - 1][4], cut = v => Math.round(v * 0.9 * 100) / 100, ref = cut(prev);
  await page.route(`**/data/daily/${CODE}.json`, async r => {
    const x = await r.fetch(), j = await x.json();
    j.bars = j.bars.map((b, i) => (i < K ? b : [b[0], ...b.slice(1, 5).map(cut), b[5], i === K ? null : Math.round((cut(b[4]) - cut(j.bars[i - 1][4])) * 100) / 100]));
    await r.fulfill({ response: x, json: j });
  });
  if (known) await page.route('**/data/refs.json', async r => { const x = await r.fetch(), j = await x.json(); j.rows[CODE] = [[day, prev, ref, '息']]; await r.fulfill({ response: x, json: j }); });
  return { d, day, prev, ref };
}
const csv = async page => { await hook(page, 'open-export').click(); return csvRows(await downloaded(page, () => hook(page, 'export-csv').click())); };

test('還原股價：缺口接起來，記號和數字都對 @phone', async ({ page }) => {
  const { d, prev, ref } = await exDividend(page);
  await openChart(page, CODE);
  await expect(cell(page)).toHaveAttribute('data-events', '1');          // 沒打開也看得到哪天除權息
  await expect(cell(page)).toHaveAttribute('data-adj', '');
  const last = await hook(page, 'legend-close').textContent();
  expect((await csv(page))[K].split(',')[4]).toBe(String(prev));
  await hook(page, 'toggle-adj').click();
  await expect(hook(page, 'toggle-adj')).toHaveAttribute('aria-pressed', 'true');
  await expect(cell(page)).toHaveAttribute('data-adj', d.bars[0][0]);
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  await expect(hook(page, 'adj-pill')).toBeVisible();
  await expect(hook(page, 'legend-close')).toHaveText(last);             // 現在的價格不變
  expect(Number((await csv(page))[K].split(',')[4])).toBeCloseTo(ref, 2);
  await painted(canvas(page), 8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await page.reload();
  await expect(cell(page)).toHaveAttribute('data-adj', d.bars[0][0]);
  await hook(page, 'toggle-adj').click();
  await expect(cell(page)).toHaveAttribute('data-adj', '');
  await expect(hook(page, 'adj-pill')).toHaveCount(0);
});

test('查不到參考價：還原股價停在那一天，並說出來', async ({ page }) => {
  const { day } = await exDividend(page, false);
  await openChart(page, CODE);
  await expect(cell(page)).toHaveAttribute('data-events', '0');
  await expect(hook(page, 'adj-stop')).toHaveCount(0);
  await hook(page, 'toggle-adj').click();
  await expect(cell(page)).toHaveAttribute('data-adj', day);
  await expect(cell(page)).toHaveAttribute('data-bars', String(130 - K));
  await expect(hook(page, 'adj-stop')).toContainText(day);
  await hook(page, 'span-all').click();
  await expect(hook(page, 'adj-note')).toContainText(day);
  await hook(page, 'toggle-adj').click();
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  await expect(hook(page, 'adj-stop')).toHaveCount(0);
});

test('還原股價跟著週線、線圖類型、比較、回放、畫線和版面', async ({ page }) => {
  await exDividend(page);
  await openChart(page, CODE);
  await hook(page, 'tool-trend').click();
  const b = await canvas(page).boundingBox();
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.3); await page.mouse.click(b.x + b.width * 0.8, b.y + b.height * 0.25);
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  const doc = `tw-stock-radar.doc.drawings/${CODE}`, saved = await stored(page, doc);
  await hook(page, 'toggle-adj').click();
  for (const t of ['heikin', 'renko', 'pf', 'line', 'candle']) { await hook(page, 'chart-type').selectOption(t); await expect(cell(page)).toHaveAttribute('data-type', t); await painted(canvas(page)); }
  for (const tf of ['W', 'M', 'D']) { await hook(page, `tf-${tf}`).click(); await expect(cell(page)).toHaveAttribute('data-tf', tf); await expect(cell(page)).toHaveAttribute('data-events', '1'); await painted(canvas(page)); }
  expect(await stored(page, doc), '切換時不能改到存好的畫線').toEqual(saved);
  await hook(page, 'open-compare').click();
  await hook(page, 'compare-find').fill('2330'); await hook(page, 'compare-hit').first().click();
  await hook(page, 'compare-@TAIEX').click();
  await expect(cell(page)).toHaveAttribute('data-compare', '2330 @TAIEX');
  await expect(hook(page, 'adj-taiex')).toBeVisible();
  await page.keyboard.press('Escape');
  await hook(page, 'toggle-replay').click();
  await expect(cell(page)).toHaveAttribute('data-events', '0');          // 停在除息以前，不能先看到以後的除息
  await hook(page, 'replay-stop').click();
  await hook(page, 'open-layouts').click(); await hook(page, 'layout-name').fill('還原的'); await hook(page, 'layout-save').click();
  await page.keyboard.press('Escape');
  await hook(page, 'toggle-adj').click();
  await hook(page, 'open-layouts').click(); await hook(page, 'layout-load').click();
  await expect(hook(page, 'toggle-adj')).toHaveAttribute('aria-pressed', 'true');
});

test('多年歷史：還原股價一起往前推，查不到除權息就說', async ({ page }) => {
  await finmind(page, '2330');
  let broken = true;
  await page.route(/dataset=TaiwanStockDividendResult/, async r => {
    if (broken) { await r.fulfill({ status: 500, body: '', headers: { 'access-control-allow-origin': '*' } }); return; }
    await r.fallback();
  });
  await openChart(page, '2330');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'on');
  await hook(page, 'toggle-adj').click();
  await expect(hook(page, 'adj-stop')).toBeVisible();
  const from = await cell(page).getAttribute('data-adj');
  expect(from > '2021-01-04').toBe(true);
  broken = false;
  await page.reload();
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'on');
  await expect.poll(() => cell(page).getAttribute('data-adj').then(x => x <= from)).toBe(true);
  const rows = await csv(page), days = rows.filter(r => /^\d{4}-/.test(r));      // FinMind 的資料不能下載：匯出只有本站自己的日子
  expect(days.length).toBeLessThanOrEqual(130);
  expect(rows.join('\n')).not.toContain('FinMind');
  await go(page, '#/about');
  await expect(hook(page, 'about-adjust')).toBeVisible();
});

test('還原股價：自己寫的指標跟著重算', async ({ page }) => {
  const { d } = await exDividend(page), back = d.bars.at(-41)[4];         // 除息以前的收盤價
  const source = '//@version=6\nindicator("t", overlay=true)\nplot(close[40], "back40")\n';
  await openChart(page, CODE, { store: { 'tw-stock-radar.strategies': [{ id: 'local-a1', name: '以前', source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] }], 'tw-stock-radar.workbench': { v: 2, studies: [{ key: 'my:local-a1', name: '以前', p: {} }] } } });
  const shows = async v => expect.poll(async () => Number((await cell(page).innerText()).match(/back40\s*([\d.,]+)/)?.[1]?.replace(/,/g, '')), { timeout: 20000 }).toBeCloseTo(v, 0);
  await shows(back);
  await hook(page, 'toggle-adj').click();
  await shows(back * 0.9);
  await expect(cell(page)).toHaveAttribute('data-mine', 'ok');
  await hook(page, 'toggle-adj').click();
  await shows(back);
});

test('選股用還原股價：換成還原的數字，會記住，帶去回測也一樣 @phone', async ({ page }) => {
  const n = v => expect(hook(page, 'screen-count')).toHaveAttribute('data-n', String(v)), was = snapshot.stocks.filter(s => s.close > s.ma20), gone = was[0].code, came = snapshot.stocks.find(s => s.ma20 && s.close <= s.ma20).code;
  let ready = false;
  await page.route('**/data/adj.json', r => (ready ? r.fulfill({ json: { date: snapshot.date, since: { TWSE: '2026-11-16', TPEx: '2026-11-16' }, stocks: { [gone]: { ma20: null, ma60: null }, [came]: { ma20: 0.01 } } } }) : r.fulfill({ status: 404 })));
  await open(page, '#/screener', { store: { 'tw-stock-radar.conditions': [{ field: 'close', op: '>', rhsField: 'ma20' }] } });
  await n(was.length);
  await hook(page, 'screen-adj').click();                       // 還沒有資料：說出來，關掉，不拿原始股價充數
  await expect(hook(page, 'toast')).toBeVisible(); await expect(hook(page, 'screen-adj')).not.toBeChecked(); await n(was.length);
  ready = true;
  await hook(page, 'screen-adj').check();
  await expect(hook(page, 'screen-adj-note')).toContainText('2026-11-16');
  await n(was.length);                                          // 少一檔、多一檔
  const codes = () => hook(page, 'screen-row').evaluateAll(l => l.map(x => x.dataset.code));
  expect(await codes()).toContain(came); expect(await codes()).not.toContain(gone);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await page.reload();
  await expect(hook(page, 'screen-adj')).toBeChecked(); await expect.poll(codes).toContain(came);
  await hook(page, 'screen-name').fill('還原月線'); await hook(page, 'screen-alert').click();
  await expect.poll(async () => (await stored(page, 'tw-stock-radar.saved-screens'))?.[0]?.conds.map(c => c.field)).toEqual(['close', '_adj']);
  await hook(page, 'screen-test').click();
  await expect(hook(page, 'st-name')).toHaveValue('還原月線');
  await expect(hook(page, 'set-adj')).toBeChecked();
});

test('回測用還原股價：股利算進報酬，查不到參考價就說從哪天開始', async ({ page }) => {
  let known = true;
  const { day } = await exDividend(page, false), d = daily(CODE), prev = d.bars[K - 1][4], ref = Math.round(prev * 0.9 * 100) / 100;
  await page.route('**/data/refs.json', r => r.fulfill({ json: { since: { TWSE: d.bars[0][0], TPEx: d.bars[0][0] }, rows: known ? { [CODE]: [[day, prev, ref, '息']] } : {} } }));
  await page.route('**/data/history.json', r => r.fulfill({ status: 404 }));      // 沒有打包檔就讀單檔，才會用到上面改過的
  await open(page, '#/strategy');
  await hook(page, 'st-source').fill('買進: 收盤 > 0\n'); await expect(hook(page, 'st-check')).toHaveAttribute('data-ok', 'true');
  await hook(page, 'set-universe').selectOption('single');
  await hook(page, 'set-code').fill(CODE); await hook(page, 'set-code').blur();
  const res = hook(page, 'bt-result'), run = async () => {
    if (await res.count()) await res.evaluate(e => { e.dataset.old = '1'; });           // 上一次的結果還在畫面上，要等到換成新的
    await hook(page, 'run-backtest').click(); await expect(page.locator('[data-hook="bt-result"]:not([data-old])')).toBeVisible({ timeout: 20000 }); return 1 + Number(await res.getAttribute('data-return')) / 100;
  };
  const raw = await run(), from = await res.getAttribute('data-from');
  await hook(page, 'set-adj').check();
  const adj = await run();
  expect(adj / raw).toBeCloseTo(prev / ref, 2);
  expect(await res.getAttribute('data-from')).toBe(from);
  known = false;
  await run();
  expect(await res.getAttribute('data-from') >= day).toBeTruthy();
  await expect(res.locator('.st-caution')).toContainText(day);
  await hook(page, 'bt-share').click();                          // 分享圖上寫的是用還原股價
  await expect(hook(page, 'share-image')).toBeVisible();
});

test('網頁重畫時，打到一半的股票代號不會被蓋掉 @phone', async ({ page }) => {
  await open(page, '#/strategy');
  await hook(page, 'set-universe').selectOption('single');
  const code = hook(page, 'set-code');
  await code.fill('231');
  await page.evaluate(() => dispatchEvent(new HashChangeEvent('hashchange')));      // 網頁載入新資料時也是這樣重畫
  await page.evaluate(() => new Promise(r => setTimeout(r, 300)));
  await expect(code).toHaveValue('231');
  await code.pressSequentially('7'); await code.blur();
  await expect(code).toHaveValue('2317');
  await go(page, '#/'); await go(page, '#/strategy');
  await expect(code).toHaveValue('2317');
});
