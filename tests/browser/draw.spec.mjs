// 畫線工具：選單、新工具、存檔、快速鍵、設警示、美股線圖。每一種工具都畫一次在 chart.spec.mjs。
import { test, expect, open, openChart, hook, cell, stored, daily, pickTool, painted } from './helpers.mjs';

const DOC = code => `tw-stock-radar.doc.drawings/${code}`;
const canvas = page => hook(page, 'chart-canvas').first();
/** 點一下。手機用手指 */
async function tap(page, at, x, y) { const b = await at.boundingBox(), p = [b.x + b.width * x, b.y + b.height * y]; if (test.info().project.use.isMobile) await page.touchscreen.tap(...p); else await page.mouse.click(...p); }
const idle = page => page.evaluate(() => new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)); }));

test('從選單拿 W 底：照提示點三下，會存起來、能復原，換週期和對數座標都在 @phone', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'draw-all').click();
  const box = await hook(page, 'popover').boundingBox(), view = page.viewportSize();
  expect(box.x >= 0 && box.x + box.width <= view.width && box.y >= 0 && box.y + box.height <= view.height, '選單整個在畫面裡').toBe(true);
  expect(await hook(page, 'draw-menu').evaluate(e => e.scrollWidth - e.clientWidth), '每一組都看得到，不會跑到右邊外面').toBeLessThanOrEqual(0);
  await hook(page, 'pick-wm').click();
  await expect(hook(page, 'popover')).toHaveCount(0);
  for (const [i, [x, y]] of [[0.3, 0.5], [0.45, 0.3], [0.6, 0.5]].entries()) { await expect(hook(page, 'draw-hint')).toContainText(`${i + 1}/3`); await tap(page, canvas(page), x, y); }
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await expect(hook(page, 'draw-hint')).toHaveCount(0);
  await expect(hook(page, 'shape-bar')).toHaveAttribute('data-tool', 'wm');
  await expect(hook(page, 'tool-wm'), '用過的工具會放到工具列上').toBeVisible();
  const more = await stored(page, `${DOC('2330')}+`);
  expect(more.shapes[0].pts).toHaveLength(3); expect(await stored(page, DOC('2330')), '舊的那一份不能動').toBeNull();
  await hook(page, 'draw-undo').click(); await expect(cell(page)).toHaveAttribute('data-shapes', '0'); expect(await stored(page, `${DOC('2330')}+`)).toBeNull();
  await hook(page, 'draw-redo').click(); await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await hook(page, 'chart-scale').selectOption('log'); await hook(page, 'tf-W').click(); await expect(cell(page)).toHaveAttribute('data-tf', 'W'); await painted(canvas(page));
  await page.reload();
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  expect((await stored(page, `${DOC('2330')}+`)).shapes).toEqual(more.shapes);
});

test('快速鍵拿起水平線，選起來可以設警示', async ({ page }) => {
  await openChart(page, '2330');
  await page.keyboard.press('Alt+h');
  await expect(hook(page, 'tool-hline')).toHaveAttribute('aria-pressed', 'true');
  await tap(page, canvas(page), 0.5, 0.3);
  await expect(hook(page, 'shape-bar')).toBeVisible();
  const { p } = (await stored(page, DOC('2330'))).shapes[0].pts[0];
  await hook(page, 'shape-alert').click();
  const v = Number(await hook(page, 'dialog').locator('[name=v]').inputValue());
  expect(Math.abs(v - p), '價位先填好，靠到升降單位').toBeLessThanOrEqual(0.5);
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  expect((await stored(page, 'tw-stock-radar.doc.alerts/all')).items[0]).toMatchObject({ kind: 'price', code: '2330', value: v });
});

test('回放時，還沒走到的那幾天畫的線先不畫；箭頭可以加字', async ({ page }) => {
  const days = daily('2330').bars, last = days.at(-3), want = { id: 'u1', t: 'up', pts: [{ d: last[0], p: last[3] }], c: '#e24d8b', w: 2, z: 0 };
  const pink = () => canvas(page).evaluate(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 226) + Math.abs(d[i + 1] - 77) + Math.abs(d[i + 2] - 139) < 6) n++; return n; });
  await openChart(page, '2330', { store: { [`${DOC('2330')}+`]: { v: 2, shapes: [want, { t: 'future-tool', keep: 'me' }] } } });
  await expect(cell(page)).toHaveAttribute('data-shapes', '1');
  await expect.poll(pink).toBeGreaterThan(40);
  await hook(page, 'toggle-replay').click();
  await expect.poll(pink).toBe(0);
  await hook(page, 'replay-stop').click();
  await expect.poll(pink).toBeGreaterThan(40);
});

test('美股線圖也能畫線：30 分和日 K 都在，重新整理也在 @phone', async ({ page }) => {
  await open(page, '#/us/NVDA');
  const box = hook(page, 'us-canvas'), rail = hook(page, 'us-rail'), at = box.locator('canvas');
  await expect(box).toHaveAttribute('data-tf', 'm30'); await painted(at);
  await box.scrollIntoViewIfNeeded();
  await pickTool(page, 'hline', rail); await tap(page, at, 0.5, 0.4);
  await expect(box).toHaveAttribute('data-shapes', '1');
  await expect(box.locator('[data-hook="shape-alert"]')).toBeVisible();
  await hook(page, 'us-tf-day').click(); await expect(box).toHaveAttribute('data-tf', 'day'); await painted(at);
  await expect(box).toHaveAttribute('data-shapes', '1');
  await box.scrollIntoViewIfNeeded(); await idle(page);
  await pickTool(page, 'hray', rail); await tap(page, at, 0.5, 0.5);
  await expect(box).toHaveAttribute('data-shapes', '2');
  expect((await stored(page, DOC('NVDA'))).shapes[0]).toMatchObject({ t: 'hline', pts: [{ m: expect.stringMatching(/^\d\d:\d\d$/) }] });
  await page.reload();
  await expect(box).toHaveAttribute('data-shapes', '2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
});
