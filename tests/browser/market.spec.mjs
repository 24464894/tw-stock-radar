// 熱力圖、市場寬度、行事曆、公告、籌碼、財報。
import { test, expect, open, go, hook, snapshot, stock, painted, finmind, downloaded } from './helpers.mjs';

test('熱力圖：畫得出來、能換顏色和產業、點了打開線圖', async ({ page }) => {
  await open(page, '#/heatmap');
  const c = hook(page, 'heat-canvas');
  await painted(c, 10);
  await hook(page, 'heat-size').selectOption('value');
  await hook(page, 'heat-color').selectOption('chg20');
  await hook(page, 'heat-market').selectOption('TPEx');
  await hook(page, 'heat-ind').selectOption('航運業');
  await painted(c, 5);
  const b = await c.boundingBox();
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.5);
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', /^\d{4}$/);
  const s = stock(await hook(page, 'chart-cell').getAttribute('data-code'));
  expect([s.market, s.industry]).toEqual(['TPEx', '航運業']);
});

test('市場寬度', async ({ page }) => {
  await open(page, '#/breadth');
  await painted(hook(hook(page, 'page-breadth'), 'chart-canvas'), 6);
  for (const k of ['main', 'net', 'above', 'hl', 'margin']) await expect(hook(hook(page, 'page-breadth'), `legend-${k}`)).toContainText(/\d/);
});

test('行事曆：除權息、股東會、處置，只看自選', async ({ page }) => {
  await open(page, '#/calendar');
  await expect(hook(page, 'cal-exdiv')).toHaveCount(2);
  await expect(hook(page, 'cal-agm')).toHaveCount(1);
  await expect(hook(page, 'cal-disposal')).toHaveCount(1);
  await hook(page, 'cal-watch').check();
  await expect(hook(page, 'cal-exdiv')).toHaveCount(1);
  await expect(hook(page, 'cal-exdiv')).toHaveAttribute('data-code', '2330');
});

test('行事曆：新股上市分四堆、總經公布日可以存成行事曆檔 @phone', async ({ page }) => {
  await open(page, '#/calendar');
  const row = hook(page, 'cal-ipo-row'), codes = () => row.evaluateAll(l => l.map(e => e.dataset.code));
  expect(await codes(), '照掛牌日排').toEqual(['6488', '7901']);
  await hook(page, 'cal-ipo-waiting').click(); expect(await codes(), '走得遠的在前面').toEqual(['7902', '7903']);
  await hook(page, 'cal-ipo-emerging').click(); expect(await codes()).toEqual(['7905']);
  await hook(page, 'cal-ipo-listed').click(); expect(await codes()).toEqual(['1106']);
  const gain = (stock('1106').close / 50 - 1) * 100;
  await expect(row).toContainText(`${Math.abs(gain).toFixed(2)}%`);
  // 總經：先列 8 個，換地區、全部展開、存檔
  const num = hook(page, 'cal-macro-row'), all = Number(await hook(page, 'cal-macro').getAttribute('data-n'));
  await expect(num).toHaveCount(8);
  await expect(num.first()).toHaveAttribute('data-id', 'us_pce');
  await hook(page, 'cal-area-us').click();
  for (const id of await num.evaluateAll(l => l.map(e => e.dataset.id))) expect(id).toMatch(/^us_/);
  await hook(page, 'cal-area-all').click(); await hook(page, 'cal-macro-all').click();
  await expect(num).toHaveCount(all);
  const ics = (await downloaded(page, () => hook(page, 'cal-ics').click())).toString('utf8');
  expect(ics.match(/BEGIN:VEVENT/g).length).toBe(all);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  // 只看自選：自選裡的上櫃公司要轉上市
  await hook(page, 'cal-ipo-next').click(); await hook(page, 'cal-watch').check();
  for (const c of await codes()) expect(c).toBe('6488');
  await hook(page, 'cal-watch').uncheck(); await hook(page, 'cal-ipo-listed').click();
  await hook(page, 'ipo-chart').click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '1106');
});

test('公告：搜尋、只看自選', async ({ page }) => {
  await open(page, '#/news');
  await expect(hook(page, 'news-row')).toHaveCount(3);
  await hook(page, 'news-find').fill('股利');
  await expect(hook(page, 'news-row')).toHaveCount(1);
  await hook(page, 'news-find').fill('');
  await hook(page, 'news-watch').check();
  await expect(hook(page, 'news-row')).toHaveCount(2);
});

test('籌碼：每個分頁都有內容，排行跟資料一樣', async ({ page }) => {
  await open(page, '#/chips');
  await painted(hook(page, 'chips-scatter'), 5);
  await hook(page, 'chips-min').selectOption('0');
  const rank = async (tab, key) => {
    await hook(page, `chips-tab-${tab}`).click();
    const best = Math.max(...snapshot.stocks.filter(s => !s.code.startsWith('00')).map(s => s[key] ?? -Infinity)), code = await hook(page, 'chips-row').first().getAttribute('data-code');
    expect(stock(code)[key]).toBe(best);
  };
  await rank('holders', 'big1000_chg');
  await rank('short', 'short_ratio');
  for (const t of ['insti', 'money', 'brokers']) { await hook(page, `chips-tab-${t}`).click(); await expect(hook(page, 'chips-body')).toContainText(/\d/); }
  await hook(page, 'chips-tab-holders').click();
  await hook(page, 'chips-industry').selectOption('航運業');
  expect(stock(await hook(page, 'chips-row').first().getAttribute('data-code')).industry).toBe('航運業');
});

test('財報：官方資料和多年歷史', async ({ page }) => {
  const asked = await finmind(page, '2330');
  await open(page, '#/fund/2330');
  await expect(hook(page, 'fund-peers')).toContainText(stock('2330').pe.toFixed(2));
  await expect(hook(page, 'fund-latest')).toContainText(stock('2330').eps_ytd.toFixed(2));
  await expect(hook(page, 'fund-news').locator('li')).toHaveCount(1);
  await painted(hook(hook(page, 'fund-river'), 'chart-canvas'), 6);
  await expect(hook(page, 'fund-table').locator('tbody tr')).toHaveCount(12);
  await hook(page, 'fund-q-60').click();
  await expect(hook(page, 'fund-table').locator('tbody tr')).toHaveCount(23);
  for (const k of ['rev', 'eps', 'mar', 'mon', 'div']) await expect(hook(page, `fund-chart-${k}`).locator('svg path').first()).toBeAttached();
  const say = await hook(page, 'fund-say').textContent();
  await hook(page, 'fund-val-pb').click();
  await expect(hook(page, 'fund-say')).not.toHaveText(say);
  await hook(page, 'long-about').click();             // 關掉之後不再連出去
  await hook(page, 'long-off').click();
  await expect(hook(page, 'fund-open-long')).toBeVisible();
  const n = asked.length;
  await go(page, '#/fund/2317');
  await expect(hook(page, 'fund-open-long')).toBeVisible();
  expect(asked).toHaveLength(n);
});
