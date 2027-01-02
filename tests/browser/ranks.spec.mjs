// 公開策略和公開指標的排行：最新、最多人用、回測表現。回測的數字由 ranker/rank.mjs 算（tests/test_ranks.py），這裡看畫面照著排、說清楚。
import { test, expect, open, go, hook, signIn, isEnglish, USER, ADMIN } from './helpers.mjs';

const RULE = '買進: 收盤 > 均線(20)\n賣出: 收盤 < 均線(20)\n', LINE = '//@version=6\nindicator("t", overlay=true)\nplot(ta.sma(close, 5))\n';
const id = n => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, AT = '2026-12-20T04:00:00+00:00', day = n => `2026-12-${String(n).padStart(2, '0')}T04:00:00+00:00`;
/** 放一個公開的策略或指標，n 也是發表日 */
const put = (page, n, name, more = {}) => page.cloud.table('shared').push({ id: id(n), strategy_id: `s${n}`, user_id: 'author', name, source: RULE, settings: {}, version: 1, description: '', status: 'public', removed_reason: null, updated_at: AT, published_at: day(n), ...more });
const ranks = (page, rows, more = {}) => page.route('**/data/ranks.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 1, from: '2026-06-23', to: '2026-12-23', days: 126, stocks: 1355, hold: -13.24, rows, ...more }) }));
const row = (n, ret, dd = -5, more = {}) => ({ id: id(n), at: AT, ret, dd, trades: 2424, used: 17.9, ...more });
const names = page => hook(page, 'shared-card').locator('h3').evaluateAll(l => l.map(h => [...h.childNodes].filter(x => x.nodeType === 3).map(x => x.data).join('')));
const order = (page, want) => expect.poll(() => names(page)).toEqual(want);
const fits = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);

test('回測表現：照報酬排，寫出回落和筆數，沒有名次的放後面說原因 @phone', async ({ page }) => {
  for (const [n, name] of [[1, 'A'], [2, 'B'], [3, 'C'], [4, 'FEW'], [5, 'EDIT'], [6, 'WAIT'], [7, 'PEEK']]) put(page, n, name);
  put(page, 8, 'LINE', { source: LINE });
  await ranks(page, [row(1, -4.05), row(2, 3.5), row(3, -4.05, -3), { id: id(4), at: AT, bad: 'few' }, row(5, 99, -1, { at: day(1) }), { id: id(7), at: AT, bad: 'ahead' }, row(30, 50)]);
  await open(page, '#/strategy/public?sort=new');
  await order(page, ['PEEK', 'WAIT', 'EDIT', 'FEW', 'C', 'B', 'A']);                              // 最新的在前面，沒有名次
  await expect(hook(page, 'shared-bad')).toHaveCount(0); await expect(hook(page, 'shared-place')).toHaveCount(0);
  await go(page, '#/strategy'); await go(page, '#/strategy/public');                              // 網址沒寫，先看回測表現
  await expect(hook(page, 'sort-test')).toHaveClass(/active/); await expect(hook(page, 'sort-test')).toHaveAttribute('aria-current', 'true');
  await expect.poll(async () => (await names(page)).slice(0, 3)).toEqual(['B', 'C', 'A']);       // 報酬一樣，回落小的在前面
  expect(await hook(page, 'shared-place').allTextContents()).toEqual(['1', '2', '3']);
  const first = hook(page, 'shared-card').first();
  for (const t of ['+3.50%', '-5.00%', '2,424', '18%']) await expect(first).toContainText(t);
  await expect(hook(page, 'shared-rest')).toBeVisible();
  const why = await hook(page, 'shared-card').evaluateAll(l => Object.fromEntries(l.slice(3).map(c => [c.querySelector('h3').textContent, c.querySelector('[data-hook=shared-bad]').dataset.why])));
  expect(why).toEqual({ PEEK: 'ahead', WAIT: 'wait', EDIT: 'edited', FEW: 'few' });                // 改過的不能用舊的成績
  const tops = await page.locator('.sh-top').evaluateAll(l => l.map(x => x.className.match(/sh-top-(\d)/)[1])); expect(tops).toEqual(['1', '2', '3']);      // 前三名有顏色
  const lefts = await hook(page, 'shared-nums').evaluateAll(l => l.map(x => [...x.children].map(c => Math.round(c.getBoundingClientRect().left)).join()));
  expect(new Set(lefts).size, '每一列的數字上下對齊').toBe(1);
  const note = hook(page, 'sort-note');
  for (const t of ['2026-06-23', '2026-12-23', '1,355', '100,000', '-13.24%']) await expect(note).toContainText(t);
  await hook(page, 'sort-how').locator('summary').click();
  await expect(hook(page, 'sort-how').locator('li').first()).toContainText(isEnglish() ? "don't guarantee the future" : '不保證未來');
  await fits(page);
  await first.click(); await expect(hook(page, 'shared-code')).toBeVisible();
  await hook(page, 'shared-back').click();                                                        // 回到剛剛那一種排法
  await expect(page).toHaveURL(/#\/strategy\/public$/); await expect(hook(page, 'shared-place')).toHaveCount(3);
});

test('回測表現：搜尋照樣能用，直接打開網址也可以，還沒算好會說', async ({ page }) => {
  put(page, 1, 'RED one'); put(page, 2, 'BLUE'); put(page, 3, 'RED two');
  await ranks(page, [row(1, 9), row(2, 5), row(3, 1)]);
  await open(page, '#/strategy/public?sort=test');
  await order(page, ['RED one', 'BLUE', 'RED two']);
  await hook(page, 'shared-find').fill('RED'); await hook(page, 'shared-find').press('Enter');
  await order(page, ['RED one', 'RED two']);
  await expect(hook(page, 'shared-place')).toHaveCount(0); await expect(hook(page, 'no-place')).toBeVisible();      // 只列出一部分，不寫名次
  await page.unroute('**/data/ranks.json'); await page.route('**/data/ranks.json', r => r.fulfill({ status: 404, body: '' }));
  await page.reload();
  await order(page, ['RED two', 'BLUE', 'RED one']);
  await expect(hook(page, 'sort-note')).toBeVisible(); await expect(hook(page, 'shared-bad')).toHaveCount(0);
});

test('換頁：名次接著往下排', async ({ page }) => {
  for (let n = 1; n <= 35; n++) put(page, n, `S${n}`, { published_at: day(1) });
  await ranks(page, Array.from({ length: 35 }, (_, i) => row(i + 1, i + 1)));
  await open(page, '#/strategy/public?sort=test');
  await expect(hook(page, 'shared-card')).toHaveCount(30); expect((await names(page))[0]).toBe('S35');
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), '清單很長時，整頁外面不能再多一條捲軸').toBeLessThanOrEqual(0);
  await page.locator('[data-go="1"]').click();
  await expect(hook(page, 'shared-card')).toHaveCount(5); expect(await hook(page, 'shared-place').allTextContents()).toEqual(['31', '32', '33', '34', '35']);
  await hook(page, 'sort-used').click(); await expect(hook(page, 'shared-card')).toHaveCount(30);  // 換排法就回到第一頁
});

test('最多人用：登入後複製、加到線圖各算一個人，沒登入和作者不算', async ({ page }) => {
  put(page, 1, 'OLD'); put(page, 2, 'NEW'); put(page, 3, 'LINE', { source: LINE });
  const uses = () => page.cloud.table('uses').map(u => u.shared_id), copy = async n => { await go(page, `#/strategy/public/${id(n)}`); await hook(page, 'shared-copy').click(); await expect(hook(page, 'st-source')).toHaveValue(RULE); };
  await open(page, '#/strategy/public?sort=used');
  await order(page, ['NEW', 'OLD']); await expect(hook(page, 'sort-note').locator('b')).toBeVisible();      // 都是 0 人：每一列照樣寫人數，不給名次
  expect(await hook(page, 'shared-users').allTextContents()).toEqual(isEnglish() ? ['0', '0'] : ['0 人', '0 人']); await expect(hook(page, 'shared-place')).toHaveCount(0); await expect(hook(page, 'shared-rest')).toHaveCount(0);
  await copy(1); expect(uses()).toEqual([]);                                                      // 沒登入：照樣能複製，只是不算
  await page.reload();
  const me = await signIn(page, USER);
  await copy(1); await expect.poll(uses).toEqual([id(1)]);
  await go(page, '#/strategy/public?sort=used'); await order(page, ['OLD', 'NEW']);
  await expect(hook(page, 'shared-users')).toHaveCount(2); await expect(hook(page, 'shared-place')).toHaveText('1'); await expect(hook(page, 'shared-rest')).toBeVisible();
  await copy(1);                                                                                   // 再按一次還是一個人
  await go(page, `#/strategy/public/${id(3)}`); await hook(page, 'shared-chart').click();
  await expect.poll(uses).toEqual([id(1), id(3)]);
  put(page, 4, 'MINE', { user_id: me }); await copy(4); await go(page, '#/indicators?sort=used');
  await order(page, ['LINE']); await expect(hook(page, 'shared-users')).toBeVisible(); await expect(hook(page, 'sort-test')).toHaveCount(0);      // 指標沒有回測
  expect(uses()).toHaveLength(2); expect(page.cloud.sent('POST', '/rest/v1/rpc/use_shared_strategy').map(b => b.target)).not.toContain(id(4));
});

test('隱藏的會員和下架的策略，三種排法都看不到', async ({ page }) => {
  const bad = page.cloud.addUser('bad@example.com', 'x');
  put(page, 1, 'KEEP'); put(page, 2, 'GONE', { user_id: bad }); put(page, 3, 'DOWN', { status: 'removed' });
  page.cloud.table('uses').push({ shared_id: id(1), user_id: bad }, { shared_id: id(2), user_id: 'u' }, { shared_id: id(3), user_id: 'u' });
  await ranks(page, [row(1, 1), row(2, 50), row(3, 60)]);
  await open(page, '#/strategy/public?sort=test'); await order(page, ['GONE', 'KEEP']);
  await signIn(page, ADMIN, { role: 'admin' });
  page.cloud.table('profiles').find(p => p.id === bad).disabled = true;
  for (const s of ['?sort=test', '?sort=used', '?sort=new']) { await go(page, `#/strategy/public${s}`); await order(page, ['KEEP']); await expect(page.locator('#sh-list')).not.toContainText(/[1-9]\d* 人|Used by [1-9]/); }
});

test('資料庫還沒更新：清單照常，只是沒有「最多人用」 @phone', async ({ page }) => {
  page.cloud.ranking = false;
  put(page, 1, 'A'); put(page, 2, 'B'); await ranks(page, [row(1, 1), row(2, 5)]);
  await open(page, '#/strategy/public?sort=used');
  await expect(hook(page, 'shared-card')).toHaveCount(2); await expect(hook(page, 'sort-used')).toHaveCount(0); await expect(hook(page, 'sort-new')).toHaveClass(/active/);
  await hook(page, 'sort-test').click(); await order(page, ['B', 'A']);
  await signIn(page, USER); await go(page, `#/strategy/public/${id(1)}`); await hook(page, 'shared-copy').click();
  await expect(hook(page, 'st-source')).toHaveValue(RULE);                                        // 記不到人數不影響複製
  await fits(page);
});

test('最多人用：人數一樣就同一名，0 人的放後面不給名次，換頁接著排', async ({ page }) => {
  for (let n = 1; n <= 34; n++) { put(page, n, `S${n}`, { published_at: day(1) }); for (let i = 0; i < [0, 5, 3, 3, 1][n] || (n > 4 && n <= 32 && i < 1); i++) page.cloud.table('uses').push({ shared_id: id(n), user_id: `u${i}` }); }
  await open(page, '#/strategy/public?sort=used');
  await expect(hook(page, 'shared-card')).toHaveCount(30);
  expect((await hook(page, 'shared-place').allTextContents()).slice(0, 6)).toEqual(['1', '2', '2', '4', '4', '4']);
  await page.locator('[data-go="1"]').click();
  await expect(hook(page, 'shared-card')).toHaveCount(4); expect(await hook(page, 'shared-place').allTextContents()).toEqual(['4', '4']);
  await expect(hook(page, 'shared-rest')).toBeVisible(); await expect(hook(page, 'shared-users')).toHaveCount(4);
});

test('公開指標沒寫排法：都沒人用先看最新，有人用過就先看最多人用 @phone', async ({ page }) => {
  put(page, 1, 'OLD', { source: LINE }); put(page, 2, 'NEW', { source: LINE });
  await open(page, '#/indicators');
  await order(page, ['NEW', 'OLD']); await expect(hook(page, 'sort-new')).toHaveClass(/active/); await expect(hook(page, 'shared-users')).toHaveCount(2); await expect(hook(page, 'shared-place')).toHaveCount(0);
  page.cloud.table('uses').push({ shared_id: id(1), user_id: 'u' });
  await page.reload();
  await order(page, ['OLD', 'NEW']); await expect(hook(page, 'sort-used')).toHaveClass(/active/); await expect(hook(page, 'shared-place')).toHaveText('1');
  await hook(page, 'sort-new').click(); await order(page, ['NEW', 'OLD']); await expect(page).toHaveURL(/#\/indicators\?sort=new$/);
  await fits(page);
});
