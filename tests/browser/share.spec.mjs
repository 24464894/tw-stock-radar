// 分享圖：線圖和回測結果變成圖片。圖裡的字看不出來，所以看 share-view 上記的「圖裡有什麼」。
import { test, expect, open, openChart, go, hook, cell, daily, downloaded, finmind, isEnglish } from './helpers.mjs';

const view = page => hook(page, 'share-view'), at = (page, k) => view(page).getAttribute(`data-${k}`);
const ready = (page, size) => expect(view(page)).toHaveAttribute('data-state', 'ready', { timeout: 20000 }).then(() => expect(view(page)).toHaveAttribute('data-size', size));
const SIZE = { wide: [1600, 900], tall: [1080, 1350], story: [1080, 1920] };
const png = buf => [buf.readUInt32BE(16), buf.readUInt32BE(20)];
const days = code => daily(code).bars.map(b => b[0]);
/** 圖上真的有畫東西：四塊（標題、標誌、中間、來源文字）都不是空白 */
const drawn = page => hook(page, 'share-image').evaluate(async i => {
  await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
  const W = c.width, H = c.height, kinds = (a, b, w, h) => { const d = x.getImageData(a, b, w, h).data, s = new Set(); for (let k = 0; k < d.length; k += 4 * 7) s.add((d[k] >> 4 << 8) | (d[k + 1] >> 4 << 4) | d[k + 2] >> 4); return s.size; };
  return [kinds(0, 0, W * .5 | 0, H * .05 | 0), kinds(W * .7 | 0, 0, W * .3 | 0, H * .05 | 0), kinds(0, H * .3 | 0, W, H * .4 | 0), kinds(0, H * .93 | 0, W, H * .07 | 0)];
});
const everyShape = async page => { for (const id of ['story', 'wide', 'tall']) {
  await hook(page, `share-${id}`).click(); await ready(page, id);
  expect([Number(await hook(page, 'share-image').getAttribute('width')), Number(await hook(page, 'share-image').getAttribute('height'))]).toEqual(SIZE[id]);
  for (const n of await drawn(page)) expect(n, id).toBeGreaterThan(3);
} };

test('線圖的分享圖：三種形狀、來源、存檔，原本的圖不動 @phone', async ({ page, isMobile }) => {
  await openChart(page, '2330'); await expect(cell(page)).toHaveAttribute('data-from', /^\d{4}-/);      // 等圖畫好
  const before = await cell(page).getAttribute('data-from');
  await hook(page, 'share-chart').click();
  await ready(page, isMobile ? 'tall' : 'wide');
  await everyShape(page);
  expect(await at(page, 'to')).toBe(days('2330').at(-1));
  await expect(view(page)).toHaveAttribute('data-credit', isEnglish() ? /Taiwan Stock Exchange 2026.*data\.gov\.tw\/license/ : /臺灣證券交易所 2026.*data\.gov\.tw\/license/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  const box = await hook(page, 'dialog-ok').boundingBox(), h = page.viewportSize().height; expect(box.y + box.height, '按鈕要看得到').toBeLessThanOrEqual(h);
  expect(png(await downloaded(page, () => hook(page, 'dialog-ok').click()))).toEqual(SIZE.tall);
  await expect(hook(page, 'dialog')).toHaveCount(0); await expect(hook(page, 'share-stage')).toHaveCount(0);
  expect(await cell(page).getAttribute('data-from')).toBe(before); await expect(hook(page, 'chart-cell')).toHaveCount(1);
});

test('分享圖跟著正在看的那一段；畫線會放進去，警示價位不會', async ({ page }) => {
  const d = days('2330'), shape = { id: 'a', t: 'hline', c: '#4da3ff', w: 1, pts: [{ d: d[100], p: daily('2330').bars[100][4] }] };
  await openChart(page, '2330', { store: { 'tw-stock-radar.doc.drawings/2330': { v: 1, shapes: [shape] }, 'tw-stock-radar.doc.alerts/all': { read: 0, items: [{ id: 'p', kind: 'price', code: '2330', op: '>=', value: 99999, on: true, hits: [], created: d.at(-1), last: d.at(-1) }] } } });
  await hook(page, 'span-3m').click();
  await expect.poll(() => cell(page).getAttribute('data-from')).not.toBe(d[0]);
  await hook(page, 'open-export').click(); await expect(hook(page, 'export-png'), '沒有 FinMind 的歷史就只有一種圖').toHaveCount(0);
  await hook(page, 'export-share').click(); await ready(page, 'wide');
  const from = await cell(page).getAttribute('data-from'); expect(Math.abs(d.indexOf(await at(page, 'from')) - d.indexOf(from))).toBeLessThanOrEqual(1);
  await expect(view(page)).toHaveAttribute('data-shapes', '1');
  await expect(hook(page, 'share-note')).toBeVisible();
});

test('自己寫的指標、還原股價、週線都照畫面上的樣子', async ({ page }) => {
  const mine = { id: 'local-a1', name: '以前', source: '//@version=6\nindicator("t")\nplot(ta.rsi(close, 5), "r")\n', settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] };
  await openChart(page, '2330', { store: { 'tw-stock-radar.strategies': [mine], 'tw-stock-radar.workbench': { v: 2, adj: true, compare: ['2317'], studies: [{ key: 'vol' }, { key: 'margin' }, { key: 'insti' }, { key: 'my:local-a1', name: '以前', p: {} }] } } });
  await expect(cell(page)).toHaveAttribute('data-mine', 'ok', { timeout: 20000 });
  await hook(page, 'share-chart').click(); await ready(page, 'wide');
  await expect(view(page)).toHaveAttribute('data-mine', 'ok'); await expect(view(page)).toHaveAttribute('data-adj', /^\d{4}-/); await expect(view(page)).toHaveAttribute('data-compare', '2317');
  expect((await at(page, 'panes')).split(' ')).toEqual(['main', 'margin', 'my:local-a1']);        // 沒有資料的三大法人不佔位置
  await expect(view(page)).toHaveAttribute('data-credit', isEnglish() ? /margin balances/ : /融資融券餘額/);
  await hook(page, 'dialog-cancel').click();
  await hook(page, 'tf-W').click(); const n = await cell(page).getAttribute('data-bars'); expect(Number(n)).toBeLessThan(40);
  await hook(page, 'share-chart').click(); await ready(page, 'wide'); await expect(view(page)).toHaveAttribute('data-bars', n);
  await hook(page, 'dialog-cancel').click();
  await hook(page, 'chart-type').selectOption('renko'); await hook(page, 'share-chart').click(); await ready(page, 'wide');
});

test('接了 FinMind：分享圖只放本站自己的資料，回測先問再重跑', async ({ page }) => {
  test.setTimeout(60000);
  const own = days('2330');
  await finmind(page, '2330');
  await openChart(page, '2330');
  await expect.poll(() => cell(page).getAttribute('data-bars').then(Number)).toBeGreaterThan(1000);
  await hook(page, 'span-all').click();
  await hook(page, 'share-chart').click(); await ready(page, 'wide');
  await expect(view(page)).toHaveAttribute('data-bars', String(own.length)); expect(await at(page, 'from')).toBe(own[0]);
  await expect(hook(page, 'share-note')).toContainText(own[0]); expect(await at(page, 'credit')).not.toContain('FinMind');
  await hook(page, 'dialog-cancel').click();
  await hook(page, 'open-export').click(); await expect(hook(page, 'export-png')).toBeVisible();          // 只給自己看的那一張還在
  await go(page, '#/strategy');
  await hook(page, 'set-universe').selectOption('single'); await hook(page, 'run-backtest').click();
  const result = hook(page, 'bt-result'); await expect(result).toBeVisible({ timeout: 20000 });
  await expect(result.locator('[data-hook="finmind-credit"]')).toHaveCount(1); expect(await result.getAttribute('data-from') < own[0]).toBeTruthy();
  await hook(page, 'bt-share').click(); await expect(hook(page, 'share-rerun')).toBeVisible();
  await hook(page, 'dialog-cancel').click(); await expect(view(page)).toHaveCount(0);
  await hook(page, 'bt-share').click(); await hook(page, 'dialog-ok').click();
  await ready(page, 'wide');
  expect(await at(page, 'from') >= own[0]).toBeTruthy(); await expect(result.locator('[data-hook="finmind-credit"]')).toHaveCount(0);
  expect(await result.getAttribute('data-from')).toBe(await at(page, 'from'));                            // 畫面上的結果也換了，跟圖一樣
  await hook(page, 'dialog-cancel').click();
  await go(page, '#/chart/2330'); await expect.poll(() => cell(page).getAttribute('data-bars').then(Number)).toBeGreaterThan(1000);     // 沒有動到他的歷史
});

test('回測的分享圖：策略頁和模擬交易都有，三種形狀 @phone', async ({ page, isMobile }) => {
  test.setTimeout(60000);
  const mine = { id: 'local-a', name: '均線交叉測試', source: '買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))\n', settings: { universe: 'all' }, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] };
  await open(page, '#/strategy?edit=local-a', { store: { 'tw-stock-radar.strategies': [mine] } });
  await hook(page, 'set-universe').selectOption('all'); await hook(page, 'run-backtest').click();
  await expect(hook(page, 'bt-result')).toBeVisible({ timeout: 20000 });
  await hook(page, 'bt-share').click(); await ready(page, isMobile ? 'tall' : 'wide');
  await expect(view(page)).toHaveAttribute('data-title', '均線交叉測試');
  const ret = Number(await hook(page, 'bt-result').getAttribute('data-return'));
  expect(parseFloat((await at(page, 'tiles')).replace(/,/g, ''))).toBeCloseTo(ret, 0);
  await expect(view(page)).toHaveAttribute('data-credit', isEnglish() ? /Taiwan Stock Exchange.*Taipei Exchange/ : /臺灣證券交易所.*證券櫃檯買賣中心/);
  await everyShape(page);
  expect(png(await downloaded(page, () => hook(page, 'dialog-ok').click()))).toEqual(SIZE.tall);
  await go(page, '#/paper/test?code=2317&s=mine:local-a');
  const sim = hook(page, 'page-paper'); await hook(sim, 'run-backtest').click();
  await expect(hook(sim, 'bt-result')).toBeVisible({ timeout: 20000 });
  await hook(sim, 'bt-share').click(); await ready(page, 'tall');
  await expect(view(page)).toHaveAttribute('data-title', '均線交叉測試'); expect(await at(page, 'from')).toBe(await hook(sim, 'bt-result').getAttribute('data-from'));
});
