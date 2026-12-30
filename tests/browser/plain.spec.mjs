// 白話選股：打一句話，條件、檔數、提醒和回測都要跟著。句子怎麼讀在 tests/js/plain.test.mjs，這裡測畫面和連動。
import { test, expect, open, hook, snapshot, stored, isEnglish } from './helpers.mjs';
import { chinese } from './chinese.mjs';

const match = fn => snapshot.stocks.filter(fn);
const count = (page, n) => expect(hook(page, 'screen-count')).toHaveAttribute('data-n', String(n));
async function say(page, text) { await hook(page, 'plain-text').fill(text); await hook(page, 'plain-run').click(); await expect(hook(page, 'plain-read')).toBeVisible(); }
const states = page => hook(page, 'plain-part').evaluateAll(l => l.map(x => x.dataset.state));
const wide = page => page.evaluate(() => document.documentElement.scrollWidth);

test('一句話設好條件：檔數對，看不懂的會說 @phone', async ({ page }) => {
  await open(page, '#/screener');
  await say(page, '本益比低於 25、殖利率大於 2%');
  await count(page, match(s => s.pe < 25 && s.yield > 2).length);
  expect(match(s => s.pe < 25 && s.yield > 2).length).toBeGreaterThan(5);
  await expect(hook(page, 'cond')).toHaveCount(2); expect(await states(page)).toEqual(['ok', 'ok']);
  await expect(hook(page, 'plain-read')).toHaveAttribute('data-left', '0');
  await expect(hook(page, 'plain-see')).toHaveAttribute('data-n', String(match(s => s.pe < 25 && s.yield > 2).length));
  await hook(page, 'plain-see').click(); await expect(hook(page, 'screen-row').first()).toBeInViewport();
  // 少了數字的要問，按了建議就補上
  await say(page, '高殖利率，本益比低於 25，主力買超');
  expect(await states(page)).toEqual(['ask', 'ok', 'no']); await expect(hook(page, 'plain-read')).toHaveAttribute('data-left', '2');
  await count(page, match(s => s.pe < 25).length);
  await hook(page, 'plain-pick').nth(1).click();
  await count(page, match(s => s.pe < 25 && s.yield > 5).length);
  expect(await states(page)).toEqual(['ok', 'ok', 'no']);
  expect(await wide(page), '整頁不能左右捲動').toBeLessThanOrEqual(page.viewportSize().width);
  // 一段都沒設好，原來的條件不能動；不推薦股票
  await say(page, '明天會漲的股票');
  expect(await states(page)).toEqual(['no']); await expect(hook(page, 'plain-read')).toHaveAttribute('data-done', 'false');
  await expect(hook(page, 'cond')).toHaveCount(2); await count(page, match(s => s.pe < 25 && s.yield > 5).length);
  // 自己改了條件，上面的說明就過時了，要收起來
  await hook(page, 'cond-remove').first().click(); await expect(hook(page, 'plain-read')).toBeHidden();
});

test('市場、自選、產業和排序也能用說的', async ({ page }) => {
  await open(page, '#/screener');
  await say(page, '上市的航運股，股價最高的 10 檔');
  const ships = match(s => s.market === 'TWSE' && s.industry === '航運業').sort((a, b) => b.close - a.close);
  await count(page, ships.length); await expect(hook(page, 'screen-market')).toHaveValue('TWSE'); await expect(hook(page, 'screen-industry')).toHaveValue('航運業');
  await expect(hook(page, 'screen-row').first()).toHaveAttribute('data-code', ships[0].code);
  await say(page, '自選股，股價大於 1 元');
  await expect(hook(page, 'screen-market')).toHaveValue('all'); await expect(hook(page, 'screen-only-watch')).toBeChecked();
  await count(page, match(s => ['2330', '2317', '0050', '6488'].includes(s.code)).length);
  await say(page, '7 天內除息');
  await expect(hook(page, 'screen-only-watch')).not.toBeChecked(); await count(page, match(s => s.exdiv_in !== undefined && s.exdiv_in !== null && s.exdiv_in <= 7).length);
  // 使用者自己勾的市場，句子沒寫就不動
  await hook(page, 'screen-market').selectOption('TPEx'); await say(page, '本益比低於 25'); await count(page, match(s => s.market === 'TPEx' && s.pe < 25).length);
});

test('只有上櫃有的資料會先說', async ({ page }) => {
  await open(page, '#/screener');
  await say(page, '投信買超');
  await count(page, match(s => s.trust > 0).length); expect(match(s => s.trust > 0).every(s => s.market === 'TPEx')).toBe(true);
  await expect(hook(page, 'plain-note')).toContainText(isEnglish() ? 'Only TPEx' : '只有上櫃');
  await say(page, 'EPS 年增率超過 30%');          // 還沒有任何一檔算得出來
  expect(await states(page)).toEqual(['no']);
});

test('設好的條件照樣能存、能提醒、能回測', async ({ page }) => {
  await open(page, '#/screener');
  await say(page, '本益比低於 25，股價站上月線');
  await expect(hook(page, 'screen-name')).toHaveValue('本益比低於 25，股價站上月線');
  await hook(page, 'screen-alert').click();
  await expect.poll(async () => (await stored(page, 'tw-stock-radar.saved-screens'))?.[0]).toMatchObject({ name: '本益比低於 25，股價站上月線', conds: [{ field: 'pe', op: '<', value: 25 }, { field: 'above_ma20' }] });
  await expect.poll(async () => JSON.stringify(await stored(page, 'tw-stock-radar.doc.alerts/main'))).toContain('"kind":"screen"');
  await say(page, '股價站上月線');
  await expect(hook(page, 'screen-name')).toHaveValue('股價站上月線');
  await hook(page, 'screen-test').click(); await expect(page).toHaveURL(/#\/strategy/);
});

test('中文版和英文版都讀得懂兩種語言', async ({ page }) => {
  await open(page, '#/screener');
  const n = match(s => s.pe < 25 && s.close > s.ma20).length;
  for (const text of ['本益比低於 25，股價站上月線', 'P/E below 25 and price above MA20']) { await say(page, text); await count(page, n); }
  const list = hook(page, 'plain-example');
  for (let i = 0; i < await list.count(); i++) { await list.nth(i).click(); expect(new Set(await states(page))).toEqual(new Set(['ok'])); }
  await say(page, 'high dividend, cheap, or not, AI stocks, foreign buying 3 days, no banks, EPS above 3, turnover rate, price around 50');
  expect((await states(page)).length).toBeGreaterThan(5);
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
});

test('上方搜尋框：找不到股票但看得懂是條件，就拿去選股 @phone', async ({ page }) => {
  await open(page, '#/');
  await hook(page, 'search-input').fill('本益比低於 25'); await expect(hook(page, 'search-say')).toBeVisible();
  await hook(page, 'search-input').press('Enter');
  await expect(hook(page, 'plain-text')).toHaveValue('本益比低於 25'); await count(page, match(s => s.pe < 25).length);
  await expect(page).toHaveURL(/#\/screener$/);
  await hook(page, 'search-input').fill('股價低於 100 元'); await hook(page, 'search-say').click();        // 已經在選股頁也要換
  await count(page, match(s => s.close < 100).length);
  await hook(page, 'search-input').fill('不存在的公司'); await expect(hook(page, 'search-say')).toHaveCount(0);
});
