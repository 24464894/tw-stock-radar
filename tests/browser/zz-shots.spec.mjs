// 暫時：只用來拍照
import { test, expect, open, openChart, hook, cell, daily, dragChart, pickTool } from './helpers.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const B = daily('2330').bars, C = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
const H = i => ({ d: B[i][0], p: B[i][2] }), L = i => ({ d: B[i][0], p: B[i][3] });
let k = 0; const s = (t, pts, c, more = {}) => ({ id: `s${k++}`, t, pts, c: C[c], w: 2, z: k, ...more });
const SET = {
  A: [s('hray', [H(44)], 0), s('regress', [H(52), L(92)], 1), s('tri', [H(104), L(100), H(112), L(108)], 2), s('pitch', [H(12), L(32), H(48)], 6)],
  B: [s('wm', [L(100), H(109), L(121)], 2), s('wave5', [H(12), L(33), H(48), L(80), H(92), L(100)], 3), s('fibext', [H(12), L(33), H(48)], 0, { w: 1 })],
  C: [s('frvp', [H(36), L(76)], 0), s('ellipse', [{ ...H(104), p: 114 }, { ...L(113), p: 105 }], 4), s('plabel', [L(100)], 3, { s: '支撐' }), s('up', [L(120)], 5, { s: '買' }), s('down', [H(48)], 4, { s: '賣' }), s('marker', [70, 74, 78, 82, 86].map(i => ({ d: B[i][0], p: B[i][2] + 6 })), 3)],
  D: [s('hs', [H(26), L(32), H(48), L(64), H(67)], 1), s('fibtime', [L(100)], 6), s('wave3', [L(100), H(109), L(114), H(117)], 2)],
};
const store = x => ({ store: { 'tw-stock-radar.doc.drawings/2330+': { v: 2, shapes: SET[x] }, 'tw-stock-radar.workbench': { studies: [{ key: 'vol' }], v: 2 } } });
const shot = async (page, name, at = page) => { await page.waitForTimeout(350); await at.screenshot({ path: `shots/${test.info().project.name}-${name}.png` }); };
for (const x of ['A', 'B', 'C', 'D']) test(`拍照 ${x} @phone`, async ({ page, isMobile }) => {
  await openChart(page, '2330', store(x)); await shot(page, `1${x}-圖形`);
  if (x === 'B') {
    await hook(page, 'draw-all').click(); await shot(page, '2-選單'); await page.keyboard.press('Escape');
    await pickTool(page, 'hs'); const b = await hook(page, 'chart-canvas').first().boundingBox(); await page.mouse.click(b.x + b.width * .3, b.y + b.height * .3); await page.mouse.click(b.x + b.width * .4, b.y + b.height * .4); await shot(page, '3-提示');
    await page.keyboard.press('Escape');
    await hook(page, 'chart-scale').selectOption('log'); await hook(page, 'tf-W').click(); await shot(page, '4-週線對數', cell(page)); await hook(page, 'tf-D').click(); await hook(page, 'chart-scale').selectOption('linear');
    if (!isMobile) { await dragChart(page, hook(page, 'chart-canvas').first(), [0.9, 0.2], [-60, 110]); await shot(page, '5-拖過', cell(page)); }
  }
  if (x === 'C') { await hook(page, 'share-chart').click(); await page.waitForTimeout(2500); await shot(page, '6-分享圖', page.locator('dialog')); }
});
test('拍照 美股 @phone', async ({ page }) => {
  await open(page, '#/us/NVDA');
  const box = hook(page, 'us-canvas'); await hook(page, 'us-tf-day').click(); await box.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const at = box.locator('canvas'), rail = hook(page, 'us-rail'), tap = async (x, y) => { const b = await at.boundingBox(); await page.mouse.click(b.x + b.width * x, b.y + b.height * y); };
  await pickTool(page, 'hray', rail); await tap(.3, .4); await pickTool(page, 'ellipse', rail); await tap(.5, .4); await tap(.6, .6); await shot(page, '7-美股');
});
