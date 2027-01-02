// 個股線圖：週期、指標、比較、畫線、多圖、回放、版面、匯出、完整歷史。
import { test, expect, open, go, openChart, hook, cell, painted, stored, stock, daily, downloaded, csvRows, finmind, clearOfText, candleTop, dragChart, pickTool } from './helpers.mjs';
import { TOOLS } from '../../site/js/drawings.js';

const canvas = (page, n = 0) => hook(page, 'chart-canvas').nth(n);
const has = (page, name, word) => expect(cell(page)).toHaveAttribute(`data-${name}`, new RegExp(`(^| )${word}( |$)`));
const hasNot = (page, name, word) => expect(cell(page)).not.toHaveAttribute(`data-${name}`, new RegExp(`(^| )${word}( |$)`));
/** 在主圖上點一下。x、y 是佔寬、高的比例 */
async function tap(page, x, y, n = 0) { const b = await canvas(page, n).boundingBox(); await page.mouse.click(b.x + b.width * x, b.y + b.height * y); }
const DOC = code => `tw-stock-radar.doc.drawings/${code}`;

test('打開個股：價格、K 線根數 @phone', async ({ page }) => {
  await openChart(page, '2330');
  const d = daily('2330');
  await expect(cell(page)).toHaveAttribute('data-bars', String(d.bars.length));
  await expect(hook(page, 'legend-close')).toContainText(String(d.bars.at(-1)[4]));
  await expect(hook(page, 'quote-price')).toContainText(String(stock('2330').close));
  await painted(canvas(page), 8);
});

test('換週線、月線，重新整理還記得 @phone', async ({ page }) => {
  await openChart(page, '2330');
  const day = Number(await cell(page).getAttribute('data-bars'));
  await hook(page, 'tf-W').click();
  await expect(cell(page)).toHaveAttribute('data-tf', 'W');
  const week = Number(await cell(page).getAttribute('data-bars'));
  expect(week).toBeLessThan(day / 4); expect(week).toBeGreaterThan(day / 6);
  await page.reload();
  await expect(cell(page)).toHaveAttribute('data-tf', 'W');
  await expect(cell(page)).toHaveAttribute('data-bars', String(week));
  await hook(page, 'tf-M').click();
  await expect(cell(page)).toHaveAttribute('data-bars', '7');
});

test('每一種線圖類型和座標都畫得出來', async ({ page }) => {
  await openChart(page, '2330');
  for (const t of ['hollow', 'volcandle', 'heikin', 'bar', 'highlow', 'line', 'markers', 'step', 'area', 'hlc', 'baseline', 'columns', 'candle']) {
    await hook(page, 'chart-type').selectOption(t);
    await expect(cell(page)).toHaveAttribute('data-type', t);
    await painted(canvas(page));
  }
  for (const s of ['log', 'pct', 'linear']) { await hook(page, 'chart-scale').selectOption(s); await expect(cell(page)).toHaveAttribute('data-scale', s); }
});

test('說明文字不蓋到 K 線和其他每天一根的線圖 @phone', async ({ page }) => {
  await openChart(page, '2330');
  for (const t of ['candle', 'volcandle', 'highlow', 'markers', 'hlc', 'columns']) {
    await hook(page, 'chart-type').selectOption(t);
    await expect(cell(page)).toHaveAttribute('data-type', t);
    await painted(canvas(page));
    await clearOfText(canvas(page), t);
  }
});

test('磚形圖、新價線、卡吉圖、圈叉圖：畫得出來，設定會記住 @phone', async ({ page }) => {
  await openChart(page, '2330');
  await expect(hook(page, 'open-price-set')).toBeHidden();
  const seen = {};
  for (const t of ['renko', 'break', 'kagi', 'pf']) {
    await hook(page, 'chart-type').selectOption(t);
    await expect(cell(page)).toHaveAttribute('data-type', t);
    await expect(hook(page, 'price-note')).not.toBeEmpty();
    seen[t] = Number(await cell(page).getAttribute('data-bars'));
    expect(seen[t], t).toBeGreaterThan(2); expect(seen[t], t).toBeLessThan(130);
    await painted(canvas(page));
    await clearOfText(canvas(page), t);
  }
  await hook(page, 'open-price-set').click();
  await hook(page, 'dialog').locator('[name=m]').selectOption('pct');
  await hook(page, 'dialog').locator('[name=pct]').fill('3');
  await hook(page, 'dialog').locator('[name=rev]').fill('2');
  await hook(page, 'dialog-ok').click();
  await expect(cell(page)).not.toHaveAttribute('data-bars', String(seen.pf));
  const n = await cell(page).getAttribute('data-bars');
  await page.reload();
  await expect(cell(page)).toHaveAttribute('data-type', 'pf');
  await expect(cell(page)).toHaveAttribute('data-bars', n);
  expect((await stored(page, 'tw-stock-radar.workbench')).price.pf).toMatchObject({ m: 'pct', pct: 3, rev: 2 });
});

test('不看時間的線圖：用不到的功能會收起來，換回 K 線就回來', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'open-compare').click(); await hook(page, 'compare-@EW').click();
  await expect(cell(page)).toHaveAttribute('data-scale', 'pct');
  await page.keyboard.press('Escape');
  await pickTool(page, 'avwap');
  await hook(page, 'chart-type').selectOption('renko');
  await expect(hook(page, 'open-compare')).toBeDisabled();
  await expect(hook(page, 'tool-avwap')).toBeDisabled();
  await expect(cell(page)).toHaveAttribute('data-scale', 'linear');
  await expect(hook(page, 'legend-kd')).toHaveCount(1);             // 只看價格的指標還在
  await hook(page, 'chart-type').selectOption('kagi');
  await expect(hook(page, 'legend-kd')).toHaveCount(0);
  await hook(page, 'chart-type').selectOption('candle');
  await expect(hook(page, 'legend-kd')).toHaveCount(1);
  await expect(cell(page)).toHaveAttribute('data-compare', '@EW');
  await expect(cell(page)).toHaveAttribute('data-scale', 'pct');
});

test('磚形圖上可以畫線、回放、存版面，下載的還是每天的資料', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'chart-type').selectOption('renko');
  await hook(page, 'tool-trend').click(); await tap(page, 0.55, 0.3); await tap(page, 0.8, 0.2);
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await hook(page, 'chart-type').selectOption('candle');
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await hook(page, 'chart-type').selectOption('renko');
  const all = Number(await cell(page).getAttribute('data-bars'));
  await hook(page, 'toggle-replay').click();
  const day = (await hook(page, 'replay-date').textContent()).trim();
  await expect(cell(page)).toHaveAttribute('data-last', day);
  expect(Number(await cell(page).getAttribute('data-bars'))).toBeLessThan(all);
  await hook(page, 'replay-stop').click();
  await expect(cell(page)).toHaveAttribute('data-bars', String(all));
  await hook(page, 'open-layouts').click(); await hook(page, 'layout-name').fill('磚'); await hook(page, 'layout-save').click();
  await page.keyboard.press('Escape');
  await hook(page, 'chart-type').selectOption('candle');
  await hook(page, 'open-layouts').click(); await hook(page, 'layout-load').click();
  await expect(cell(page)).toHaveAttribute('data-type', 'renko');
  await hook(page, 'open-export').click();
  const rows = csvRows(await downloaded(page, () => hook(page, 'export-csv').click()));
  expect(rows[130].split(',')[0]).toBe(daily('2330').bars.at(-1)[0]);
});

test('指標：打開、改參數、關掉，重新整理還記得', async ({ page }) => {
  await openChart(page, '2330');
  await has(page, 'studies', 'ma'); await hasNot(page, 'studies', 'rsi');
  await hook(page, 'open-studies').click();
  await hook(page, 'study-rsi').click();
  await has(page, 'studies', 'rsi');
  await expect(hook(page, 'legend-rsi')).toContainText(String(stock('2330').rsi14));
  await hook(page, 'study-set-rsi').click();
  await hook(page, 'dialog').locator('[name=b]').fill('20');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'legend-rsi')).not.toContainText(String(stock('2330').rsi14));
  await page.reload();
  await has(page, 'studies', 'rsi');
  const saved = await stored(page, 'tw-stock-radar.workbench');
  expect(saved.studies.find(s => s.key === 'rsi').p).toEqual({ a: 6, b: 20 });
  await hook(page, 'open-studies').click();
  await hook(page, 'study-rsi').click();
  await hasNot(page, 'studies', 'rsi');
});

test('全部指標一個一個打開都不會出錯', async ({ page }) => {
  await openChart(page, '6488');     // 上櫃股票，籌碼資料最齊
  await hook(page, 'open-studies').click();
  const keys = await page.locator('[data-hook^="study-"][data-s]').evaluateAll(l => l.map(b => b.dataset.s));
  expect(keys.length).toBeGreaterThan(25);
  for (const k of keys) {
    const on = (await cell(page).getAttribute('data-studies')).split(' ').includes(k);
    if (!on) { await hook(page, `study-${k}`).click(); await has(page, 'studies', k); }
    if (!['ma', 'vol', 'kd', 'macd'].includes(k)) { await hook(page, `study-${k}`).click(); await hasNot(page, 'studies', k); }
  }
});

test('比較：股票和大盤，固定用漲跌幅座標', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'open-compare').click();
  await hook(page, 'compare-find').fill('2317');
  await hook(page, 'compare-hit').first().click();
  await hook(page, 'compare-@EW').click();
  await expect(cell(page)).toHaveAttribute('data-compare', '2317 @EW');
  await expect(cell(page)).toHaveAttribute('data-scale', 'pct');
  await hook(page, 'compare-@IND').click();
  await hook(page, 'compare-@TAIEX').click();
  for (const c of ['2317', '@EW', '@IND', '@TAIEX']) await hook(page, `compare-${c}`).click();
  await expect(cell(page)).toHaveAttribute('data-compare', '');
  await expect(cell(page)).toHaveAttribute('data-scale', 'linear');
});

test('畫線：存得住，選得到，能刪除和復原', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'tool-hline').click();
  await tap(page, 0.4, 0.3);
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  const doc = await stored(page, DOC('2330'));
  expect(doc.v).toBe(1); expect(doc.shapes[0]).toMatchObject({ t: 'hline', w: 2 });
  expect(doc.shapes[0].pts[0].d).toMatch(/^2026-/);
  await page.reload();
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await painted(canvas(page));
  await tap(page, 0.6, 0.3);            // 點到那條線就會選起來
  await expect(hook(page, 'shape-bar')).toBeVisible();
  await hook(page, 'shape-delete').click();
  await expect(cell(page)).toHaveAttribute('data-shapes', '0');
  await hook(page, 'draw-undo').click();
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await hook(page, 'draw-redo').click();
  await expect(cell(page)).toHaveAttribute('data-shapes', '0');
  expect(await stored(page, DOC('2330'))).toBeNull();
});

test('每一種畫線工具都畫得上去，每檔股票分開存', async ({ page }) => {
  await openChart(page, '2330');
  test.setTimeout(60000);
  const clicks = TOOLS.filter(t => t[2] > 0 && t[0] !== 'text').map(t => [t[0], t[2]]), at = [[0.3, 0.42], [0.5, 0.24], [0.42, 0.34], [0.56, 0.3], [0.6, 0.38], [0.64, 0.26]];
  let n = 0;
  for (const [tool, k] of clicks) {
    await pickTool(page, tool);
    for (let i = 0; i < k; i++) await tap(page, at[i][0] + n * 0.007, at[i][1]);
    await expect(cell(page), tool).toHaveAttribute('data-shapes', String(++n));
  }
  await hook(page, 'tool-text').click();
  await tap(page, 0.2, 0.3);
  await hook(page, 'dialog').locator('input').fill('支撐');
  await hook(page, 'dialog-ok').click();
  await expect(cell(page)).toHaveAttribute('data-shapes', String(++n));
  const b = await canvas(page).boundingBox();
  for (const free of ['brush', 'marker']) {
    await pickTool(page, free);
    await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.3); await page.mouse.down();
    for (let i = 1; i < 6; i++) await page.mouse.move(b.x + b.width * (0.15 + i * 0.02), b.y + b.height * (0.3 + (i % 2) * 0.03));
    await page.mouse.up();
    await expect(cell(page), free).toHaveAttribute('data-shapes', String(++n));
  }
  expect(n, '三十種都畫過一次').toBe(TOOLS.length - 1);
  await openChartFromSearch(page, '2317');
  await expect(cell(page)).toHaveAttribute('data-shapes', '0');
  await openChartFromSearch(page, '2330');
  await expect(cell(page)).toHaveAttribute('data-shapes', String(n));
  await hook(page, 'draw-clear').click();
  await expect(cell(page)).toHaveAttribute('data-shapes', '0');
});
async function openChartFromSearch(page, code) {
  await hook(page, 'search-input').fill(code); await hook(page, 'search-input').press('Enter');
  await expect(cell(page)).toHaveAttribute('data-code', code);
}

test('讀得到以前存的畫線和線圖設定', async ({ page }) => {
  // 這兩份是網站現在的存檔格式。格式一改，會員存過的東西就讀不到，這個測試會先失敗。
  await openChart(page, '2330', { store: {
    [DOC('2330')]: { v: 1, shapes: [{ id: 'a1', t: 'trend', pts: [{ d: '2026-10-01', p: 280 }, { d: '2026-12-01', p: 300 }], c: '#e76624', w: 2 }, { id: 'a2', t: 'hline', pts: [{ d: '2026-11-02', p: 290 }], c: '#e8edf7', w: 1, lock: true }] },
    'tw-stock-radar.workbench': { grid: '1', cells: [{ code: '2330', tf: 'W' }], type: 'hollow', scale: 'log', studies: [{ key: 'boll', p: { n: 10, m: 1.5 } }, { key: 'rsi', p: { a: 5, b: 10 }, h: 120 }], compare: [] } } });
  await expect(cell(page)).toHaveAttribute('data-shapes', '2');
  await expect(cell(page)).toHaveAttribute('data-tf', 'W');
  await expect(cell(page)).toHaveAttribute('data-type', 'hollow');
  await expect(cell(page)).toHaveAttribute('data-scale', 'log');
  await expect(cell(page)).toHaveAttribute('data-studies', 'boll rsi events');       // 除權息的記號是後來加的，舊設定會補上一次
  await page.reload();
  const s = await stored(page, 'tw-stock-radar.workbench');
  expect(s.studies).toEqual([{ key: 'boll', p: { n: 10, m: 1.5 } }, { key: 'rsi', p: { a: 5, b: 10 }, h: 120 }, { key: 'events', p: {} }]);
});

test('四張圖、版面存檔再叫回來', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'chart-grid').selectOption('4');
  await expect(hook(page, 'chart-cell')).toHaveCount(4);
  for (let i = 0; i < 4; i++) { await expect(cell(page, i)).toHaveAttribute('data-bars', '130'); await painted(canvas(page, i)); }
  await hook(page, 'open-layouts').click();
  await hook(page, 'layout-name').fill('四圖');
  await hook(page, 'layout-save').click();
  await expect(hook(page, 'layout-load')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await hook(page, 'chart-grid').selectOption('1');
  await expect(hook(page, 'chart-cell')).toHaveCount(1);
  await page.reload();
  await hook(page, 'open-layouts').click();
  await hook(page, 'layout-load').click();
  await expect(hook(page, 'chart-cell')).toHaveCount(4);
});

test('歷史回放：從過去往後走，結束後回到現在', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'toggle-replay').click();
  const n = Number(await cell(page).getAttribute('data-bars')), day = await hook(page, 'replay-date').textContent();
  expect(n).toBeLessThan(130);
  await expect(cell(page)).toHaveAttribute('data-last', day.trim());
  await hook(page, 'replay-next').click();
  await expect(cell(page)).toHaveAttribute('data-bars', String(n + 1));
  await hook(page, 'replay-prev').click();
  await expect(cell(page)).toHaveAttribute('data-bars', String(n));
  await hook(page, 'replay-play').click();
  await expect.poll(async () => Number(await cell(page).getAttribute('data-bars'))).toBeGreaterThan(n + 1);
  await hook(page, 'replay-stop').click();
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
});

test('匯出 CSV 和 PNG', async ({ page }) => {
  await openChart(page, '6488');
  await hook(page, 'open-export').click();
  const rows = csvRows(await downloaded(page, () => hook(page, 'export-csv').click())), d = daily('6488');
  expect(rows[0].split(',')).toHaveLength(12);
  const last = d.bars.at(-1);
  expect(rows[d.bars.length].split(',').slice(0, 6)).toEqual([last[0], ...last.slice(1, 6).map(String)]);
  await hook(page, 'open-export').click(); await hook(page, 'export-share').click();
  await expect(hook(page, 'share-view')).toHaveAttribute('data-state', 'ready');
  const png = await downloaded(page, () => hook(page, 'dialog-ok').click());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
});

test('從線圖加價位警示', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'open-alert').click();
  await hook(page, 'dialog').locator('[name=v]').fill('999');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  const [a] = (await stored(page, 'tw-stock-radar.doc.alerts/all')).items;
  expect(a).toMatchObject({ kind: 'price', code: '2330', op: '>=', value: 999, on: true });
});

const bars = page => cell(page).getAttribute('data-bars').then(Number);

test('完整歷史：接了 token，打開個股就自動載入，關掉會記得，也能再打開 @phone', async ({ page }) => {
  const asked = await finmind(page, '2330');
  await openChart(page, '2330');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'on');
  expect(await bars(page)).toBeGreaterThan(1000);
  expect(asked.filter(a => a.startsWith('TaiwanStockPrice'))).toEqual(['TaiwanStockPrice 2330']);
  await expect(hook(page, 'toggle-long')).toHaveAttribute('aria-pressed', 'true');
  await painted(canvas(page));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await expect.poll(() => asked.length, '股價、法人、融資券，再加除權息、減資、分割').toBe(6);
  await page.reload();                              // 暫存過的不再查
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'on');
  expect(asked).toHaveLength(6);
  await hook(page, 'long-about').click();
  await hook(page, 'long-off').click();
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'off');
  await page.reload();
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  await expect(hook(page, 'toggle-long')).toHaveAttribute('aria-pressed', 'false');
  expect(asked).toHaveLength(6);                     // 關掉之後不能連出去
  await hook(page, 'long-open').click();             // token 還在，不用再貼
  await expect.poll(() => bars(page)).toBeGreaterThan(1000);
});

test('完整歷史查不到：先顯示本站的資料，次數用完不再一直查，可以再試', async ({ page }) => {
  await finmind(page, '2330');
  let block = true, tried = 0;
  await page.route(/api\.finmindtrade\.com/, r => { tried++; return block ? r.fulfill({ status: 402, json: { status: 402 }, headers: { 'access-control-allow-origin': '*' } }) : r.fallback(); });
  await openChart(page, '2330');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'failed');
  await expect(cell(page)).toHaveAttribute('data-bars', '130');
  await painted(canvas(page), 8);
  const n = tried;
  await openChartFromSearch(page, '2317');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'failed');
  expect(tried).toBe(n);
  await openChartFromSearch(page, '2330');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'failed');
  block = false;
  await hook(page, 'long-retry').click();
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'on');
});

test('多年歷史載入到一半就離開線圖，不會把人拉回來', async ({ page }) => {
  await finmind(page, '2330');
  let go1; const wait = new Promise(r => { go1 = r; });
  await page.route(/api\.finmindtrade\.com/, async r => { await wait; await r.fallback(); });
  await openChart(page, '2330');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'loading');
  await go(page, '#/screener');
  await expect(hook(page, 'page-screener')).toBeVisible();
  const title = await page.title();
  go1();
  await expect.poll(() => bars(page)).toBeGreaterThan(1000);
  expect(await page.evaluate(() => location.hash)).toBe('#/screener');
  expect(await page.title()).toBe(title);
});

test('期間按鈕：看多久就有多久 @phone', async ({ page }) => {
  await finmind(page, '2330');
  await openChart(page, '2330');
  await expect(hook(page, 'history-note')).toHaveAttribute('data-state', 'on');
  const seen = [], from = () => cell(page).getAttribute('data-from');
  await hook(page, 'span-all').click();
  await expect(cell(page)).toHaveAttribute('data-from', '2021-01-04');
  for (const k of ['5y', '3y', '1y', '3m']) { const was = await from(); await hook(page, `span-${k}`).click(); await expect(cell(page)).not.toHaveAttribute('data-from', was); seen.push(await from()); }
  expect([...seen].sort()).toEqual(seen);           // 期間越短，畫面最左邊越近
  expect(seen[3] >= '2026-09-15').toBe(true);
  await painted(canvas(page));
});

test('本站缺一天資料：線圖標出來，多年歷史補上就不標', async ({ page }) => {
  const day = daily('2330').bars[60][0];
  await page.route('**/data/meta.json', async r => { const x = await r.fetch(), j = await x.json(); j.backfill = { gaps: { TWSE: [day], TPEx: [] } }; await r.fulfill({ response: x, json: j }); });
  await page.route('**/data/daily/2330.json', async r => { const x = await r.fetch(), j = await x.json(); j.bars = j.bars.filter(b => b[0] !== day); await r.fulfill({ response: x, json: j }); });
  await openChart(page, '2330');
  await expect(cell(page)).toHaveAttribute('data-bars', '129');
  await expect(cell(page)).toHaveAttribute('data-gaps', day);
  await hook(page, 'tf-W').click();
  await expect(cell(page)).toHaveAttribute('data-gaps', '');
  await hook(page, 'tf-D').click();
  await openChartFromSearch(page, '6488');
  await expect(cell(page)).toHaveAttribute('data-gaps', '');
});

test('滑鼠滾輪縮放、拖曳、十字線', async ({ page }) => {
  await openChart(page, '2330');
  const b = await canvas(page).boundingBox(), shot = () => canvas(page).evaluate(c => c.toDataURL().length + c.toDataURL().slice(-4000));
  await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.3);
  const close = await hook(page, 'legend-close').textContent();
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.3);
  await expect(hook(page, 'legend-close')).not.toHaveText(close);
  const before = await shot();
  await page.mouse.wheel(0, -400);
  await expect.poll(shot).not.toBe(before);
});

const auto = (page, n = 0) => hook(cell(page, n), 'chart-auto');
/** K 棒跟原本比，上下移了多少 px */
const movedBy = (page, was, by, n = 0) => expect.poll(async () => Math.abs(await candleTop(canvas(page, n)) - was - by)).toBeLessThan(3);

test('線圖上下也能拖：K 棒跟著滑鼠走，按「自動」回到原位', async ({ page }) => {
  await openChart(page, '2330');
  await painted(canvas(page), 8);
  const was = await candleTop(canvas(page));
  await expect(auto(page)).toBeHidden();
  await dragChart(page, canvas(page), [0.5, 0.3], [0, 76]);          // 前 6 px 是手晃的範圍
  await movedBy(page, was, 70);
  await expect(auto(page)).toBeVisible();
  await dragChart(page, canvas(page), [0.5, 0.3], [0, -56]);
  await movedBy(page, was, 20);
  await hook(page, 'open-studies').click(); await hook(page, 'study-rsi').click(); await page.keyboard.press('Escape');      // 開指標會重畫，位置要留著
  await has(page, 'studies', 'rsi'); await expect(auto(page)).toBeVisible();
  await hook(page, 'open-studies').click(); await hook(page, 'study-rsi').click(); await page.keyboard.press('Escape');
  await hasNot(page, 'studies', 'rsi'); await movedBy(page, was, 20);
  await auto(page).click();
  await movedBy(page, was, 0);
  await expect(auto(page)).toBeHidden();
  const b = await canvas(page).boundingBox();
  await dragChart(page, canvas(page), [0.5, 0.3], [0, 76]); await movedBy(page, was, 70);
  await page.mouse.dblclick(b.x + b.width - 20, b.y + b.height * 0.3);              // 在價格上點兩下也會回來
  await movedBy(page, was, 0);
  await dragChart(page, canvas(page), [0.5, 0.3], [0, 76]); await movedBy(page, was, 70);
  await openChartFromSearch(page, '2317');                                          // 換股票從自動開始
  await expect(auto(page)).toBeHidden();
});

test('左右拖的時候手晃一下，K 棒不會上下跑', async ({ page }) => {
  await openChart(page, '2330');
  const from = await cell(page).getAttribute('data-from');
  await dragChart(page, canvas(page), [0.8, 0.3], [-260, 18]);
  await expect(cell(page)).not.toHaveAttribute('data-from', from);
  await expect(auto(page)).toBeHidden();
  const b = await canvas(page).boundingBox();                                       // 從下面的指標拖，只會左右動
  const y = await hook(page, 'legend-kd').evaluate(e => e.offsetTop) + 30;
  await dragChart(page, canvas(page), [0.5, y / b.height], [0, 40]);
  await expect(auto(page)).toBeHidden();
});

test('每一種座標和線圖類型都能上下拖，換座標後還是有圖', async ({ page }) => {
  await openChart(page, '2330');
  for (const [type, scale] of [['candle', 'log'], ['candle', 'pct'], ['heikin', 'linear'], ['bar', 'linear'], ['renko', 'linear'], ['break', 'log']]) {
    await hook(page, 'chart-type').selectOption(type); await hook(page, 'chart-scale').selectOption(scale);
    await expect(cell(page)).toHaveAttribute('data-type', type); await expect(cell(page)).toHaveAttribute('data-scale', scale);
    await expect(async () => { if (await auto(page).isVisible()) await auto(page).click({ timeout: 500 }); await expect(auto(page)).toBeHidden({ timeout: 300 }); }).toPass();
    await painted(canvas(page));
    const was = await candleTop(canvas(page));
    await dragChart(page, canvas(page), [0.5, 0.3], [0, 46]);
    await movedBy(page, was, 40);
  }
  for (const t of ['kagi', 'pf', 'line', 'area', 'hlc', 'baseline', 'columns']) {
    await hook(page, 'chart-type').selectOption(t); await expect(cell(page)).toHaveAttribute('data-type', t);
    await dragChart(page, canvas(page), [0.5, 0.3], [0, 46]); await expect(auto(page)).toBeVisible(); await painted(canvas(page));
  }
});

test('上下拖過以後：畫的線、警示的價位跟著走，多張圖各拖各的', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'draw-magnet').click();                                          // 關掉磁鐵，線才會剛好在點的地方
  await hook(page, 'tool-hline').click(); await tap(page, 0.4, 0.3);
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await page.keyboard.press('Escape');
  const b = await canvas(page).boundingBox(), price = (await stored(page, DOC('2330'))).shapes[0].pts[0].p;
  await dragChart(page, canvas(page), [0.6, 0.15], [0, 66]);                        // 抓空白的地方，不是抓線
  await expect(auto(page)).toBeVisible();
  await page.evaluate(() => new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)); }));     // 等拖完的樣子畫好再點
  await page.mouse.click(b.x + b.width * 0.7, b.y + b.height * 0.3 + 60);
  await expect(hook(page, 'shape-bar')).toBeVisible();
  expect((await stored(page, DOC('2330'))).shapes[0].pts[0].p).toBe(price);         // 拖圖不會改到線的價位
  await page.mouse.click(b.x + b.width * 0.7, b.y + b.height * 0.3 + 60, { button: 'right' });
  const at = Number(await hook(page, 'dialog').locator('[name=v]').inputValue());
  expect(Math.abs(at / price - 1)).toBeLessThan(0.02);
  await page.keyboard.press('Escape');
  await hook(page, 'chart-grid').selectOption('2h');
  await expect(hook(page, 'chart-cell')).toHaveCount(2);
  await painted(canvas(page, 1));
  await dragChart(page, canvas(page, 1), [0.5, 0.12], [0, 40]);
  await expect(auto(page, 1)).toBeVisible(); await expect(auto(page, 0)).toBeHidden();
});

test('手機上用手指上下拖線圖，按「自動」回到原位 @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只在手機尺寸測');
  await openChart(page, '2330');
  await canvas(page).scrollIntoViewIfNeeded(); await painted(canvas(page), 8);
  const was = await candleTop(canvas(page)), b = await canvas(page).boundingBox(), cdp = await page.context().newCDPSession(page);
  const x = b.x + b.width * 0.5, y = b.y + b.height * 0.25, touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] });
  await touch('touchStart', 0); for (let i = 1; i <= 8; i++) await touch('touchMove', i * 7); await touch('touchEnd');
  await movedBy(page, was, 50);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await auto(page).tap();
  await movedBy(page, was, 0);
  await expect(auto(page)).toBeHidden();
});

test('手機上用手指畫線 @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只在手機尺寸測');
  await openChart(page, '2330');
  await hook(page, 'tool-hline').tap();
  const b = await canvas(page).boundingBox();
  await page.touchscreen.tap(b.x + b.width * 0.4, b.y + b.height * 0.35);
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
});
