// 公司 logo。測試資料 (make_data.py) 只有 2330、2317、NVDA 和「測試」開頭的 ETF 有 logo，圖用 site/img/logos/ 裡真的檔案。
import { test, expect, open, go, hook, daily } from './helpers.mjs';

const ico = at => hook(at, 'logo').first();
/** 圖真的下載而且看得懂 */
const drawn = el => expect.poll(() => el.locator('img').evaluate(i => i.complete && i.naturalWidth)).toBeGreaterThan(40);
const WATCH = ['0050', '2330', '2317', '6488'], store = (codes, more = {}) => ({ store: { 'tw-stock-radar.watchlist': codes, ...more } });

test('公司 logo：有圖的放圖，沒有的放文字，圖壞了也換回文字 @phone', async ({ page }) => {
  await page.route('**/img/logos/2317.webp', r => r.fulfill({ status: 404 }));
  await open(page, '#/chart/2330', store([...WATCH, 'NVDA', 'BRK0B']));
  const of = code => ico(hook(page, 'watch-row', `[data-code="${code}"]`));
  for (const c of ['2330', '0050', 'NVDA']) { await of(c).scrollIntoViewIfNeeded(); await drawn(of(c)); }
  await of('2317').scrollIntoViewIfNeeded();
  await expect(of('2317').locator('img')).toHaveCount(0);
  for (const c of ['2317', '6488', 'BRK.B']) { await expect(of(c)).toHaveAttribute('data-logo', '0'); expect((await of(c).textContent()).length).toBe(1); }
});

test('沒有 logo 的資料檔，網站照樣能用', async ({ page }) => {
  await page.route('**/data/logos.json', r => r.fulfill({ status: 404 }));
  await open(page, '#/chart/2330');
  await expect(ico(hook(page, 'watch-row', '[data-code="2330"]'))).toHaveAttribute('data-logo', '0');
  await expect(hook(page, 'logo', ' img')).toHaveCount(0);
});

test('公司 logo：每一個列出股票的地方都有圓圈', async ({ page }) => {
  test.setTimeout(90000);
  const day = daily('2330').bars, at = Date.parse(`${day.at(-3)[0]}T21:00:00+08:00`);
  await open(page, '#/', store(WATCH, {
    'tw-stock-radar.doc.holdings/main': { v: 1, discount: 60, rows: [[day.at(-10)[0], '2330', 'b', 1000, day.at(-10)[4], 20, 0]] },
    'tw-stock-radar.doc.paper/main': { v: 1, cash: 1000000, discount: 60, at: at - 3600e3, divs: [], orders: [{ id: 'p1', code: '2330', side: 'buy', type: 'open', qty: 1000, at, st: 'wait' }] },
    'tw-stock-radar.doc.alerts/all': { read: 0, items: [{ id: 'p', kind: 'price', code: '2330', op: '>=', value: 1, on: true, hits: [], created: day.at(-5)[0], last: day.at(-5)[0] }] },
  }));
  // 圓圈和旁邊的字要對齊：中心最多差 3 px
  const off = el => el.evaluate(i => { const t = i.nextElementSibling, y = x => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; }; return i.classList.contains('sm') && t ? Math.abs(y(i) - y(t)) : 0; });
  const has = async (hash, row) => { if (hash) await go(page, hash); const i = ico(hook(page, row)); await expect.soft(i, `${hash} ${row}`).toBeVisible(); if (await i.count()) expect.soft(await off(i), `${hash} ${row} 沒對齊`).toBeLessThan(3); };
  await has('', 'rank-row');
  await hook(page, 'search-input').fill('2330'); await has('', 'search-hit'); await drawn(ico(hook(page, 'search-hit'))); await hook(page, 'search-input').fill('');
  for (const [hash, row] of [['#/today', 'today-row'], ['#/recap', 'recap-unusual'], ['#/calendar', 'cal-exdiv'], ['#/news', 'news-row'], ['#/chart/2330', 'page-chart'], ['#/fund/2330', 'page-fund'], ['#/season/2330', 'page-season'], ['#/dca/2330', 'page-dca'],
    ['#/holdings', 'hd-pos'], ['#/paper/manual', 'paper-pos'], ['#/alerts', 'alert-hit'], ['#/us/NVDA', 'us-row']]) await has(hash, row);
  await drawn(ico(hook(page, 'page-us').locator('header')));
  await go(page, '#/chips'); await hook(page, 'chips-tab-holders').click(); await has('', 'chips-row');
  await go(page, '#/screener'); await hook(page, 'quick-eps_ytd').fill('-99'); await hook(page, 'quick-run').click(); await has('', 'screen-row');
  await go(page, '#/strategy'); await hook(page, 'set-universe').selectOption('all'); await hook(page, 'run-screen').click(); await expect(hook(page, 'scan-result')).toBeVisible({ timeout: 20000 });
  if (await hook(page, 'scan-row').count()) await has('', 'scan-row');
});
