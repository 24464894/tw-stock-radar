// 英文版：看得到的地方沒有中文、換語言停在同一頁、存過的東西兩邊共用、新訪客開哪一版。
// 其他測試也都會在英文版再跑一次（playwright.config.mjs 的 english），這裡只測語言本身。
import { test, expect, open, go, hook, stored, signIn, ADMIN } from './helpers.mjs';
import { FEATURES } from '../../site/js/featureMap.js';

const ONCE = () => test.skip(!test.info().project.name.startsWith('english'), '在英文版的那一輪測就好');
const HOME = '/', EN = '/en/';
// 連動表 (featureMap.js) 裡的每一頁都要有英文版，再加幾個同一頁但內容不同的
const PAGES = [...new Set([...FEATURES.map(f => f.open), '#/fund/6488', '#/us', '#/mail', '#/paper/manual'])];

/** 頁面上看得到的中文，連輸入框的提示和 title 也算。標了 lang="zh-Hant" 的是原文（公告、換語言按鈕），不算 */
export const chinese = page => page.evaluate(() => {
  const han = /[\u3400-\u9fff]/, out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.nodeType === 3 ? n.parentElement : n;
    if (el.closest('[lang="zh-Hant"], script, style')) continue;
    if (n.nodeType === 3) { if (han.test(n.data)) out.push(n.data.trim().slice(0, 80)); continue; }
    for (const a of ['title', 'aria-label', 'placeholder', 'alt']) if (han.test(el.getAttribute(a) || '')) out.push(`${a}: ${el.getAttribute(a).slice(0, 80)}`);
  }
  if (han.test(document.title)) out.push(`document.title: ${document.title}`);
  return [...new Set(out)];
});
// 測試資料自己編的名字，沒有官方英文
const MADE_UP = /^([甲乙丙]券商|測試積 ADR|測試輝)$/;

for (const hash of PAGES) {
  test(`沒有中文：${hash} @phone`, async ({ page }) => {
    ONCE();
    await open(page, hash);
    await page.waitForLoadState('networkidle');
    expect((await chinese(page)).filter(s => !MADE_UP.test(s))).toEqual([]);
    // 手機上超出去時瀏覽器會把整頁縮小，innerWidth 跟著變大，所以跟設定的寬度比
    expect(await page.evaluate(() => document.documentElement.scrollWidth), '整頁不能左右捲動').toBeLessThanOrEqual(page.viewportSize().width);
  });
}

test('英文版：打開選單和對話框也沒有中文', async ({ page }) => {
  ONCE();
  const none = async at => expect(await chinese(page), at).toEqual([]);
  await open(page, '#/chart/2330');
  for (const name of ['open-studies', 'open-layouts', 'open-types', 'open-shortcuts']) {
    const b = hook(page, name).first();
    if (!await b.count() || !await b.isVisible()) continue;
    await b.click(); await none(name); await page.keyboard.press('Escape');
  }
  await go(page, '#/screener');
  await expect(hook(page, 'screen-count')).toBeVisible();
  const options = await page.locator('option').allTextContents();
  expect(options.filter(t => /[\u3400-\u9fff]/.test(t))).toEqual([]);
});

test('英文版：管理頁和連動表沒有中文', async ({ page }) => {
  ONCE();
  await page.route('**/data/release.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ sha: 'abcdef1234567', at: '2026-12-23T12:00:00Z', run: 'https://github.com/x/y/actions/runs/1' }) }));
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/admin');
  await expect(hook(page, 'feature-check')).toHaveAttribute('data-state', 'passed');
  await hook(page, 'feature-row', '[data-id="us"]').locator('th button').click();
  expect(await chinese(page)).toEqual([]);
});

test('換語言：停在同一頁，記住選擇，存過的東西還在 @phone', async ({ page }) => {
  ONCE();
  await page.goto(`${HOME}#/chart/2330`);
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  await page.evaluate(() => localStorage.setItem('tw-stock-radar.watchlist', '["6488"]'));
  await hook(page, 'lang-link').click();
  await expect(page).toHaveURL(/\/en\/#\/chart\/2330$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  expect(await stored(page, 'tw-stock-radar.lang')).toBe('en');
  expect(await stored(page, 'tw-stock-radar.watchlist')).toEqual(['6488']);
  await page.goto(`${HOME}#/news`);                       // 選過英文，開中文版的網址也會換過來
  await expect(page).toHaveURL(/\/en\/#\/news$/);
  await hook(page, 'lang-link').click();
  await expect(page).toHaveURL(/:\d+\/#\/news$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
  await page.goto(`${EN}#/news`);                         // 選回中文，開英文版的網址也會換回來
  await expect(page).toHaveURL(/:\d+\/#\/news$/);
});

test('選股條件：存的內容不分語言', async ({ page }) => {
  ONCE();
  await open(page, '#/screener', { store: { 'tw-stock-radar.conditions': [{ field: 'chg_pct', op: '>', value: 0 }, { field: '_industry', value: '航運業' }] } });
  const n = await hook(page, 'screen-count').getAttribute('data-n');
  expect(Number(n)).toBeGreaterThan(0);
  expect(await chinese(page)).toEqual([]);
  await hook(page, 'lang-link').click();
  await expect(page).toHaveURL(/:\d+\/#\/screener$/);
  await expect(hook(page, 'screen-count')).toHaveAttribute('data-n', n);
});

test.describe('第一次來的人', () => {
  const land = async (browser, opts, url, store = {}) => {
    const { baseURL } = test.info().project.use, at = new URL(url, baseURL).href;
    const c = await browser.newContext({ timezoneId: 'America/New_York', locale: 'en-US', ...opts });
    await c.addInitScript(s => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store);
    const p = await c.newPage();
    await p.goto(at);
    await p.waitForTimeout(300);
    const out = p.url();
    await c.close();
    return new URL(out).pathname + new URL(out).search + new URL(out).hash;
  };
  test('只有瀏覽器不是中文、也不在台灣的新訪客先看英文版', async ({ browser }) => {
    ONCE();
    expect(await land(browser, {}, '/?ref=abc#/about')).toBe('/en/?ref=abc#/about');
    expect(await land(browser, { locale: 'zh-TW' }, '/#/about')).toBe('/#/about');
    expect(await land(browser, { timezoneId: 'Asia/Taipei' }, '/#/about')).toBe('/#/about');
    expect(await land(browser, {}, '/#/about', { 'tw-stock-radar.watchlist': '["2330"]' }), '以前來過的人不變').toBe('/#/about');
    expect(await land(browser, { locale: 'zh-TW' }, '/en/#/about'), '別人分享的英文網址照開').toBe('/en/#/about');
    expect(await land(browser, { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }, '/#/about')).toBe('/#/about');
  });
});
