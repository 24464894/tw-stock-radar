// 暫時：只用來拍照
import { test, expect, openChart, hook, cell, dragChart, isEnglish } from './helpers.mjs';
import { INDICATOR_EXAMPLES } from '../../site/js/indicator/examples.js';
import { mkdirSync, readFileSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const ST = 'tw-stock-radar.strategies', WB = 'tw-stock-radar.workbench';
const row = (id, name, source) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] });
const store = (l, more = {}) => ({ store: { [ST]: l, [WB]: { studies: [{ key: 'vol' }, { key: 'ma', p: {} }, ...l.map(r => ({ key: `my:${r.id}`, name: r.name, p: /缺口|gaps/.test(r.name) ? { least: 0.1 } : {} }))], ...more } } });
const H = (t, m = ', overlay=true') => `//@version=6\nindicator("${t}"${m})\n`;
const LOOKS = H('樣子') + `
looks = array.from(label.style_label_down, label.style_label_up, label.style_label_left, label.style_label_right, label.style_label_lower_left, label.style_label_upper_right, label.style_label_center, label.style_circle, label.style_square, label.style_diamond, label.style_flag, label.style_arrowup, label.style_arrowdown, label.style_cross, label.style_xcross, label.style_triangleup, label.style_triangledown, label.style_none, label.style_text_outline)
if barstate.islast
    for [i, s] in looks
        label.new(bar_index - 5 - i * 5, high[5 + i * 5] + (i % 3) * 20, "字" + str.tostring(i), style=s, color=i % 2 == 0 ? color.blue : color.orange, textcolor=color.black, size=i % 4 == 0 ? size.small : size.normal, tooltip="說明")
    line.new(bar_index - 60, low[60], bar_index - 20, low[20], style=line.style_arrow_both, color=color.yellow, width=2)
    line.new(bar_index - 30, low[30], bar_index - 30, high[30], extend=extend.both, color=color.gray, style=line.style_dotted)
    a = line.new(bar_index - 50, high[50] + 30, bar_index, high + 30, color=color.red)
    b = line.new(bar_index - 50, high[50] + 10, bar_index, high + 10, color=color.green)
    linefill.new(a, b, color.new(color.purple, 70))
    pts = array.new<chart.point>()
    for i = 0 to 6
        pts.push(chart.point.from_index(bar_index - 100 + i * 6, low[100 - i * 6] - 10))
    polyline.new(pts, curved=true, closed=true, fill_color=color.new(color.teal, 60), line_color=color.teal)
    box.new(bar_index - 75, high[75], bar_index - 55, low[75] - 40, bgcolor=color.new(color.blue, 75), border_color=color.blue, text="很長的一段文字要在框裡自動換行", text_wrap=text.wrap_auto, text_color=color.white)
    t = table.new(position.bottom_left, 3, 4, border_width=1, border_color=color.gray, frame_color=color.orange, frame_width=2)
    table.cell(t, 0, 0, "合併的標題（黑字沒有底色）", text_color=color.black)
    table.merge_cells(t, 0, 0, 2, 0)
    for r = 1 to 3
        for c = 0 to 2
            table.cell(t, c, r, str.tostring(close[r * 3 + c]), bgcolor=c == 1 ? color.new(color.green, 20) : na, text_color=color.white)
`;
const OWNP = H('自己分窗', '') + `
r = ta.rsi(close, 14)
plot(r)
if ta.crossunder(r, 65)
    label.new(bar_index, r, "熱", style=label.style_label_down, color=color.red, textcolor=color.white, size=size.tiny)
if barstate.islast
    t = table.new(position.middle_left, 2, 3, bgcolor=color.new(color.blue, 60))
    for i = 0 to 2
        table.cell(t, 0, i, "列 " + str.tostring(i), text_color=color.white)
        table.cell(t, 1, i, str.tostring(r[i], "#.#"), text_color=color.white)
`;
const BIG = H('大表格') + `
if barstate.islast
    t = table.new(position.top_right, 6, 14, bgcolor=color.new(color.black, 10), border_width=1, border_color=color.gray)
    for c = 0 to 5
        for r = 0 to 13
            table.cell(t, c, r, c == 0 ? "很長的名稱第 " + str.tostring(r) + " 列" : str.tostring(close[r + c * 5]), text_color=color.white)
`;
const shot = async (page, name) => { await page.waitForTimeout(400); await cell(page).screenshot({ path: `shots/${test.info().project.name}-${name}.png` }); };
const ok = (page, v = 'ok') => expect(cell(page)).toHaveAttribute('data-mine', v, { timeout: 20000 });
test('拍照 @phone', async ({ page, isMobile }) => {
  test.setTimeout(120000);
  const ex = INDICATOR_EXAMPLES.slice(-3).map((e, i) => row(`local-e${i}`, e.name, e.source));
  await openChart(page, '2330', store(ex)); await ok(page, 'ok ok ok'); await shot(page, '1-三個範例');
  if (!isMobile) { await dragChart(page, cell(page).locator('canvas').first(), [0.4, 0.5], [-150, 90]); await page.mouse.move(0, 0); await shot(page, '2-拖過'); }
  await hook(page, 'chart-scale').selectOption('log'); await hook(page, 'tf-W').click(); await ok(page, 'ok ok ok'); await shot(page, '3-週線對數');
  await hook(page, 'chart-scale').selectOption('linear'); await hook(page, 'tf-D').click(); await ok(page, 'ok ok ok');
  await hook(page, 'toggle-replay').click(); await ok(page, 'ok ok ok'); await shot(page, '4-回放');
  await hook(page, 'replay-stop').click(); await ok(page, 'ok ok ok');
  await hook(page, 'share-chart').click(); await expect(hook(page, 'share-view').or(page.locator('dialog canvas')).first()).toBeVisible(); await page.waitForTimeout(3000); await page.locator('dialog').screenshot({ path: `shots/${test.info().project.name}-5-分享圖.png` });
});
for (const [n, s] of [['6-樣子', LOOKS], ['7-自己分窗', OWNP], ['8-大表格', BIG]]) test(`拍照 ${n} @phone`, async ({ page }) => {
  await openChart(page, '2330', store([row('local-x', n, s)])); await ok(page); await shot(page, n);
});
test('拍照 編輯器 @phone', async ({ page }) => {
  await openChart(page, '2330', store([]));
  await hook(page, 'write-indicator').click(); await hook(page, 'ind-examples').click(); await hook(page, 'ind-example').nth(10).click();
  await expect(hook(page, 'ind-state')).toHaveAttribute('data-state', 'ok', { timeout: 20000 }); await hook(page, 'ind-ref').click(); await page.waitForTimeout(500);
  await page.screenshot({ path: `shots/${test.info().project.name}-9-編輯器.png` });
});
