// 持股分析：佔比、產業、跟 0050 比的波動，沒有的資料要說。持股和 token 都是編的。
import { test, expect, open, go, hook, stock, daily, finmind, pasteToken, isEnglish } from './helpers.mjs';

const KEY = 'tw-stock-radar.doc.holdings/main', seed = doc => ({ store: { [KEY]: { v: 1, discount: 60, rows: [], ...doc } } });
const n = (page, name, k = 'n') => hook(page, name).getAttribute(`data-${k}`).then(Number);
const fits = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);

test('持股分析：佔比、產業、跟 0050 比的數字都對，點股票到線圖 @phone', async ({ page }) => {
  const have = [['2330', 300], ['2317', 500], ['6488', 200]], mv = have.map(([c, q]) => q * stock(c).close), all = mv.reduce((a, b) => a + b, 0), asked = [];
  page.on('request', r => asked.push(new URL(r.url()).pathname));
  await open(page, '#/holdings', seed({ rows: have.map(([c, q]) => ['2026-12-22', c, 'i', q, 50, 0, 0]) }));
  await hook(page, 'tab-risk').click();
  await expect(hook(page, 'risk')).toHaveAttribute('data-ok', 'true');
  expect(await n(page, 'rk-top')).toBeCloseTo(Math.max(...mv) / all * 100, 1);
  expect(await n(page, 'rk-even')).toBeCloseTo(1 / mv.reduce((a, v) => a + (v / all) ** 2, 0), 2);
  const inds = new Map(); have.forEach(([c], i) => inds.set(stock(c).industry, (inds.get(stock(c).industry) || 0) + mv[i] / all * 100));
  for (const [k, w] of inds) expect(Number(await hook(page, 'rk-group', `[data-key="${k}"]`).getAttribute('data-w'))).toBeCloseTo(w, 1);
  // 用個股檔自己再算一次：現在的比例乘每天的漲跌，對 0050 的斜率
  const move = c => daily(c).bars.slice(1).map((b, i, l) => b[4] / (i ? l[i - 1] : daily(c).bars[0])[4] - 1), lines = have.map(([c]) => move(c)), mk = move('0050');
  const me = mk.map((_, i) => lines.reduce((a, l, j) => a + l[i] * mv[j] / all, 0)), mean = l => l.reduce((a, b) => a + b, 0) / l.length, m0 = mean(mk), m1 = mean(me);
  expect(await n(page, 'rk-beta')).toBeCloseTo(mean(mk.map((v, i) => (v - m0) * (me[i] - m1))) / mean(mk.map(v => (v - m0) ** 2)), 1);
  expect(await n(page, 'rk-move')).toBeCloseTo(mean(me.map(Math.abs)) * 100, 1);
  expect(await n(page, 'rk-swing', 'days')).toBe(mk.length);
  const parts = await hook(page, 'rk-part').evaluateAll(l => l.map(e => Number(e.dataset.part)));
  expect(parts).toHaveLength(3); expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0);
  await expect(hook(page, 'rk-line').locator('svg path')).toHaveCount(2);
  await expect(hook(hook(page, 'page-risk'), 'logo')).toHaveCount(6);
  await expect(hook(page, 'finmind-credit')).toHaveCount(0);
  expect(asked.filter(p => p.includes('/daily/')), '不一檔一檔下載').toEqual([]);
  await fits(page);
  await hook(page, 'rk-stock', '[data-key="2317"]').locator('a').click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2317');
});

test('持股分析：美股沒接 token 會說，接上就算進去 @phone', async ({ page }) => {
  await finmind(page, '2330', { token: false });
  await open(page, '#/holdings/analysis', seed({ rows: [['2026-12-22', '0050', 'i', 20000, 50, 0, 0]], us: [['2024-01-02', 'NVDA', 'b', 1, 100, 0, 0]] }));
  await expect(hook(page, 'rk-left')).toContainText(isEnglish() ? 'NVDA' : '測試輝');
  await expect(hook(page, 'rk-usd')).toBeVisible(); await expect(hook(page, 'rk-group', '[data-key=us]')).toBeVisible();
  await expect(hook(page, 'rk-part')).toHaveCount(1);
  expect(await n(page, 'rk-beta')).toBeCloseTo(1, 5);
  await hook(page, 'rk-long').click();
  await hook(page, 'holdings-long').click(); await pasteToken(page);
  await expect(hook(page, 'finmind-credit')).toHaveText('Data provided by FinMind');
  await go(page, '#/holdings/analysis');
  await expect(hook(page, 'rk-part')).toHaveCount(2);
  await expect(hook(page, 'rk-left')).toHaveCount(0);
  await expect(hook(hook(page, 'page-risk'), 'finmind-credit')).toHaveText('Data provided by FinMind');
  await fits(page);
});
