// 照功能連動表 (site/js/featureMap.js) 打開每個功能，把每一條「已連動」真的按一次。
// 新功能只要在表裡寫好檢查，這裡就會自己測到，不用再加程式。看不出來的連動寫在下面，表裡用測試名稱指過來。
import { test, expect, open, go, hook, stored, snapshot, stock, daily, signIn, ADMIN } from './helpers.mjs';
import { readFileSync } from 'node:fs';
import { FEATURES, GROUPS, nameOf, cells, counts, missing, related, SYNCED } from '../../site/js/featureMap.js';

const act = {
  click: (page, h) => hook(page, h).first().click(),
  fill: (page, h, v) => hook(page, h).first().fill(v),
  check: (page, h) => hook(page, h).first().check(),
  select: (page, h, v) => hook(page, h).first().selectOption(v),
};
/** 按下去會不會到 to：先看裡面有沒有連過去的 <a>，沒有就真的按 */
async function leads(page, el, to, say) {
  const link = el.locator(`a[href^="${to}"]`).or(el.and(page.locator(`a[href^="${to}"]`)));
  if (await link.count()) { await link.first().click(); await expect.poll(() => new URL(page.url()).hash, say).toMatch(new RegExp(`^${to.replace(/[/?]/g, '\\$&')}`)); return; }
  const before = new URL(page.url()).hash;
  await (before.startsWith(to) ? el.last() : el.first()).click();       // 已經在同一種頁面時，按最後一個，網址才會變
  await expect.poll(() => { const h = new URL(page.url()).hash; return h !== before && h.startsWith(to); }, say).toBe(true);
}

/** 重新打開網站，存過的東西還在 */
const reopen = async (page, hash) => { await go(page, hash); await page.reload(); await expect(hook(page, 'data-date')).toContainText('2026-12-23'); };
const on = (page, view, name) => hook(hook(page, `page-${view}`), name);        // 換頁時舊的那頁只是藏起來，要指定是哪一頁的按鈕

for (const f of FEATURES) {
  test(`連動：${f.id} ${f.name}`, async ({ page }) => {
    test.setTimeout(90000);
    const todo = cells(f).filter(([, c]) => c.state === 'ok' && c.check.hook);
    if (todo.some(([, c]) => c.check.as === 'admin')) await signIn(page, ADMIN, { role: 'admin' });
    await open(page, f.open);
    if (f.page) await expect(hook(page, `page-${f.page}`)).toBeVisible();
    for (const [col, { how, check }] of todo) {
      const say = `${f.name} → ${nameOf(col)}：${how}`;
      await page.goto('about:blank');               // 每一條都從頭打開，前一條留下的東西不影響
      await open(page, check.at || f.open);
      for (const [what, h, v] of check.do || []) await act[what](page, h, v);
      const el = hook(page, check.hook);
      await expect(el.first(), say).toBeVisible();
      if (check.to) await leads(page, el, check.to, say);
    }
  });
}

test('管理頁的連動表：數字跟表一樣，點一格看原因，一般會員看不到 @phone', async ({ page }) => {
  await open(page, '#/admin/map');
  await expect(hook(page, 'feature-map')).toHaveCount(0); await expect(hook(page, 'site-map')).toHaveCount(0);
  await page.route('**/data/release.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ sha: 'abcdef1234567', at: '2026-12-23T12:00:00Z', run: 'https://github.com/24464894/tw-stock-radar/actions/runs/1' }) }));
  await signIn(page, ADMIN, { role: 'admin' });
  await expect(hook(page, 'account-synced')).toHaveText(new RegExp(`${SYNCED.length > 3 ? '.+' : ''}`));
  await go(page, '#/admin');
  await expect(hook(page, 'admin-find')).toBeVisible();
  await hook(page, 'admin-tab-map').click();
  const map = hook(page, 'feature-map'), n = counts();
  await expect(map).toHaveAttribute('data-ok', String(n.ok));
  await expect(hook(map, 'feature-row')).toHaveCount(FEATURES.length);
  await expect(hook(map, 'feature-todo')).toHaveCount(missing().length);
  await expect(hook(map, 'feature-check')).toHaveAttribute('data-state', 'passed');
  await expect(hook(map, 'feature-check').locator('a').first()).toHaveAttribute('href', 'https://github.com/24464894/tw-stock-radar/actions/runs/1');
  await expect(hook(map, 'feature-check')).toContainText('abcdef1');
  await map.locator('[data-f="us"][data-c="alerts"]').click();
  await expect(hook(map, 'feature-one').locator('li.on.ok')).toHaveCount(1);
  await hook(page, 'admin-tab-users').click(); await hook(page, 'admin-find').fill('nobody');
  await hook(page, 'admin-tab-map').click();                // 換分頁再回來，打開的說明還在
  await expect(hook(map, 'feature-one').locator('li.on.ok')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
});

test('網站地圖：每個功能都在，點了看得到跟誰有關，也打得開那一頁 @phone', async ({ page, isMobile }) => {
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/admin/map');
  const map = hook(page, 'site-map'), one = hook(map, 'map-one'), at = id => map.locator(`.sm-groups [data-f="${id}"]`);
  await expect(hook(map, 'map-group')).toHaveCount(GROUPS.length);
  await expect(hook(map, 'map-feature')).toHaveCount(FEATURES.length);
  await at('indicator').click();
  await expect(at('indicator')).toHaveAttribute('aria-pressed', 'true');
  await expect(hook(one, 'map-related')).toHaveCount(related('indicator').length);
  await expect(hook(one, 'map-related', '[data-id="strategy"]')).toBeVisible();
  if (!isMobile) await expect(at('strategy')).toHaveClass(/rel/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  await hook(one, 'map-related', '[data-id="strategy"]').locator('button').click();        // 從說明再跳到另一個功能
  await expect(one).toHaveAttribute('data-id', 'strategy');
  await go(page, '#/admin'); await expect(hook(page, 'admin-find')).toBeVisible(); await go(page, '#/admin/map');
  await expect(one).toHaveAttribute('data-id', 'strategy');
  await hook(one, 'map-open').click();
  await expect(hook(page, 'page-strategy')).toBeVisible();
});

const us = JSON.parse(readFileSync(new URL('./.data/us/daily.json', import.meta.url), 'utf8')), of = code => us.stocks.find(s => s.code === code);
const WL = 'tw-stock-radar.watchlist', AL = 'tw-stock-radar.doc.alerts/all', ST = 'tw-stock-radar.strategies';
const strategy = (name, source) => ({ id: `local-${name}`, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] });

test('美股：加入自選、設警示、從搜尋找到 @phone', async ({ page }) => {
  await open(page, '#/');
  await hook(page, 'search-input').fill('brk.b');
  await hook(page, 'search-input').press('Enter');
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'BRK.B');
  await hook(page, 'stock-star').click();
  await expect(hook(page, 'stock-star')).toHaveAttribute('aria-pressed', 'true');
  const codes = await stored(page, WL);
  expect(codes.every(c => /^[0-9A-Z]{1,8}$/.test(c)), '帳號的資料庫只收這種代號').toBe(true);
  expect(codes).toEqual(expect.arrayContaining(['2330', '0050', 'BRK0B']));
  await hook(page, 'us-watch').check();
  await expect(hook(page, 'us-count')).toHaveAttribute('data-n', '1');
  await expect(hook(page, 'us-row')).toHaveAttribute('data-code', 'BRK.B');
  await page.reload();
  await go(page, '#/chart/2330');
  const row = hook(page, 'watch-row', '[data-code="BRK.B"]');
  await expect(row).toContainText(String(of('BRK.B').bars.at(-1)[3]));
  await expect(hook(page, 'watchlist').locator('[data-hook="iex-credit"]')).toContainText('Data provided for free by IEX.');
  await go(page, '#/screener');                                  // 台股頁的「只看自選」不受影響
  await hook(page, 'screen-only-watch').check();
  await go(page, '#/chart/2330');
  await row.click();
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'BRK.B');
  // 警示：價位用美股的收盤價判斷漲到還是跌到
  await hook(page, 'stock-alert').click();
  await hook(page, 'dialog').locator('[name=v]').fill('1');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  expect((await stored(page, AL)).items[0]).toMatchObject({ kind: 'price', code: 'BRK.B', op: '<=', value: 1, last: us.days.at(-1) });
  await go(page, '#/alerts');
  const f = hook(page, 'alert-form');
  await f.locator('[name=code]').fill('nvda'); await f.locator('[name=value]').fill('99999');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(2);
  await f.locator('[name=code]').fill('ZZZZ'); await f.locator('[name=value]').fill('5');
  await hook(page, 'alert-add').click();
  await expect(f.locator('[role=alert]')).not.toBeEmpty();
  await go(page, '#/us/BRK.B');
  await hook(page, 'us-watch').check();
  await hook(page, 'stock-star').click();
  await expect(hook(page, 'us-count')).toHaveAttribute('data-n', '0');      // 還勾著只看自選，清單馬上跟著變
  expect(await stored(page, WL)).not.toContain('BRK0B');
});

test('美股警示：打開網站就用美股的價格檢查', async ({ page }) => {
  const b = of('NVDA').bars, high = Math.max(...b.slice(-2).map(x => x[1]));
  const base = { kind: 'price', on: true, hits: [], created: us.days.at(-3), last: us.days.at(-3) };
  await open(page, '#/', { store: { [AL]: { read: 0, items: [{ ...base, id: 'a', code: 'NVDA', op: '>=', value: high }, { ...base, id: 'b', code: 'NVDA', op: '>=', value: 99999 }] } } });
  await expect(hook(page, 'alert-count')).toHaveText('1');
  const [x, y] = (await stored(page, AL)).items;
  expect(x).toMatchObject({ on: false, hits: [{ code: 'NVDA', v: high }] });
  expect(y).toMatchObject({ on: true, hits: [], last: us.days.at(-1) });
  await go(page, '#/alerts');
  await hook(page, 'alert-hit').locator('a').first().click();
  await expect(hook(page, 'us-price')).toHaveAttribute('data-code', 'NVDA');
});

test('美股：匯入自己的股價，用自己存的策略回測', async ({ page }) => {
  await open(page, '#/us/NVDA', { store: { [ST]: [strategy('我的', '買進: 收盤 > 均線(5)\n賣出: 收盤 < 均線(5)\n')] } });
  const rows = Array.from({ length: 200 }, (_, i) => { const p = 100 + 20 * Math.sin(i / 8); return [new Date(Date.UTC(2026, 0, 2 + i)).toISOString().slice(0, 10), p, p + 1, p - 1, p + 0.5, 1e6].join(); });
  await hook(page, 'own-file').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date,Open,High,Low,Close,Volume\n${rows.join('\n')}\n`) });
  await expect(hook(page, 'us-canvas')).toHaveAttribute('data-src', 'file');
  await hook(page, 'ut-strategy').selectOption({ label: '我的' });
  await hook(page, 'ut-run').click();
  await expect(hook(page, 'ut-trades')).toHaveAttribute('data-n', /^[1-9]/, { timeout: 15000 });
});

test('選股條件帶去回測，選出來的股票一樣 @phone', async ({ page }) => {
  const conds = [{ field: 'above_ma20' }, { field: 'rsi14', op: '<', value: 60 }, { field: 'margin_chg_5d', op: '<', value: 0 }, { field: 'pe', op: '<', value: 1000 }];
  await open(page, '#/screener', { store: { 'tw-stock-radar.conditions': conds.slice(0, 3) } });
  const n = await hook(page, 'screen-count').getAttribute('data-n');
  expect(Number(n)).toBeGreaterThan(0);
  await hook(page, 'screen-name').fill('月線上');
  await hook(page, 'screen-test').click();
  await expect(hook(page, 'st-name')).toHaveValue('月線上');
  await expect(hook(page, 'st-check')).toHaveAttribute('data-ok', 'true');
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toHaveAttribute('data-n', n, { timeout: 20000 });
  await hook(page, 'run-backtest').click();
  await expect(hook(page, 'bt-result')).toBeVisible({ timeout: 20000 });
  // 沒有每天歷史的條件要說出來；全部都不行就不要帶過去
  await go(page, '#/screener');
  await hook(page, 'screen-preset').last().click();
  await page.evaluate(c => localStorage.setItem('tw-stock-radar.conditions', JSON.stringify([c])), conds[3]);
  await reopen(page, '#/screener');
  await hook(page, 'screen-test').click();
  await expect(hook(page, 'screen-msg')).not.toBeEmpty();
  await expect(hook(page, 'page-screener')).toBeVisible();
});

test('選股條件：一按就存好並設成警示，不會重複', async ({ page }) => {
  await open(page, '#/screener');
  await hook(page, 'screen-alert').click();
  await expect(hook(page, 'screen-msg')).not.toBeEmpty();        // 還沒取名字
  await hook(page, 'screen-name').fill('強勢');
  await hook(page, 'screen-alert').click();
  await expect.poll(async () => (await stored(page, AL))?.items.map(a => [a.kind, a.name])).toEqual([['screen', '強勢']]);
  await expect(hook(page, 'saved-load')).toHaveCount(1);
  await hook(page, 'screen-alert').click();
  await expect(hook(page, 'screen-msg')).not.toBeEmpty();
  expect((await stored(page, AL)).items).toHaveLength(1);
});

test('策略：存好就能設警示，有新的買進訊號會提醒', async ({ page }) => {
  const RULE = '買進: 收盤 > 均線(20)\n賣出: 收盤 < 均線(20)\n';
  await open(page, '#/strategy', { store: { [ST]: [strategy('月線', RULE)] } });
  await hook(page, 'st-row').click();
  await hook(page, 'st-alert').click();
  await hook(page, 'st-alert-scope').selectOption('all');
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  expect((await stored(page, AL)).items[0]).toMatchObject({ kind: 'strategy', name: '月線', scope: 'all', on: true });
  // 第一次只記下現在有哪些，不提醒
  await go(page, '#/chart/2330');
  await expect.poll(async () => (await stored(page, AL)).items[0].last, { timeout: 20000 }).toBe('2026-12-23');
  const [a] = (await stored(page, AL)).items, now = snapshot.stocks.filter(s => s.above_ma20).map(s => s.code);
  expect(a.hits).toEqual([]); expect([...a.seen].sort()).toEqual(now.sort());
  // 昨天還沒有 2 檔，今天就要提醒這 2 檔
  await page.evaluate(([k, code]) => { const d = JSON.parse(localStorage.getItem(k)), x = d.items[0]; x.last = '2026-12-22'; x.seen = x.seen.filter(c => !code.includes(c)); localStorage.setItem(k, JSON.stringify(d)); }, [AL, now.slice(0, 2)]);
  await reopen(page, '#/alerts');
  await expect(hook(page, 'alert-hit')).toHaveCount(2, { timeout: 20000 });
  const f = hook(page, 'alert-form');                            // 表單也能加，同一個不能加兩次
  await hook(page, 'alert-kind').selectOption('strategy');
  await f.locator('[name=scope]').selectOption('all');
  await hook(page, 'alert-add').click();
  await expect(f.locator('[role=alert]')).not.toBeEmpty();
  await f.locator('[name=scope]').selectOption('watchlist');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(2);
});

test('警示頁：查完重畫時，填到一半的表單還在，加完才清空', async ({ page }) => {
  await open(page, '#/alerts');
  const f = hook(page, 'alert-form');
  await hook(page, 'alert-kind').selectOption('field');
  await f.locator('[name=note]').fill('我的備註');
  await f.locator('[name=num]').fill('7');
  await page.evaluate(async () => (await import(new URL('js/alerts.js', document.baseURI))).addPrice('2330', 1, '', { close: 2, date: '2026-12-23' }));
  await expect(hook(page, 'alert-item')).toHaveCount(1);
  await expect(hook(page, 'alert-kind')).toHaveValue('field');
  await expect(f.locator('[name=num]')).toHaveValue('7');
  await expect(f.locator('[name=note]')).toHaveValue('我的備註');
  await expect(f.locator('[name=num]')).toBeFocused();
  await f.locator('[name=code]').fill('2330');
  await hook(page, 'alert-add').click();
  await expect(hook(page, 'alert-item')).toHaveCount(2);
  await expect(f.locator('[name=note]')).toHaveValue('');
});

test('季節性頁帶股票去回測，選好的策略不變', async ({ page }) => {
  await open(page, '#/paper', { store: { [ST]: [strategy('甲', '買進: 收盤 > 均線(5)\n賣出: 收盤 < 均線(5)\n'), strategy('乙', '買進: 收盤 > 均線(10)\n賣出: 收盤 < 均線(10)\n')] } });
  await hook(page, 'sim-strategy').selectOption('mine:local-乙');
  await go(page, '#/season/6488');
  await on(page, 'season', 'open-simulate').click();
  await expect(on(page, 'paper', 'set-universe')).toHaveValue('single');
  await expect(on(page, 'paper', 'set-code')).toHaveValue('6488');
  await expect(hook(page, 'sim-strategy')).toHaveValue('mine:local-乙');
  await on(page, 'paper', 'run-backtest').click();
  await expect(on(page, 'paper', 'bt-result')).toBeVisible({ timeout: 20000 });
  for (const row of await on(page, 'paper', 'bt-trade').all()) await expect(row).toHaveAttribute('data-code', '6488');
});

test('財報和季節性：加自選、設警示 @phone', async ({ page }) => {
  await open(page, '#/fund/1103');
  await on(page, 'fund', 'stock-star').click();
  await expect.poll(() => stored(page, WL)).toContain('1103');
  await go(page, '#/season/1103');
  await expect(on(page, 'season', 'stock-star')).toHaveAttribute('aria-pressed', 'true');
  await on(page, 'season', 'stock-alert').click();
  await hook(page, 'dialog').locator('[name=v]').fill(String(stock('1103').close + 5));
  await hook(page, 'dialog-ok').click();
  await expect.poll(async () => (await stored(page, AL))?.items[0]).toMatchObject({ kind: 'price', code: '1103', op: '>=' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
});

test('籌碼：只看自選', async ({ page }) => {
  await open(page, '#/chips', { store: { [WL]: ['2330', '2317', '6488'] } });
  await hook(page, 'chips-watch').check();
  await hook(page, 'chips-tab-holders').click();
  const codes = new Set(await hook(page, 'chips-row').evaluateAll(l => l.map(x => x.dataset.code)));
  expect([...codes].sort()).toEqual(['2317', '2330', '6488']);
});

test('警示和模擬交易：點股票回到線圖', async ({ page }) => {
  const bars = daily('2330').bars, at = Date.parse(`${bars.at(-4)[0]}T20:00:00+08:00`);
  await open(page, '#/alerts', { store: {
    [AL]: { read: 0, items: [{ id: 'p', kind: 'price', code: '2317', op: '>=', value: 1, on: false, hits: [{ d: '2026-12-22', code: '2317', v: 2, at: 5 }] }] },
    'tw-stock-radar.doc.paper/main': { v: 1, cash: 1000000, discount: 60, at: at - 3600e3, divs: [], orders: [{ id: 'p1', code: '2330', side: 'buy', type: 'open', qty: 1000, at, st: 'wait' }] } } });
  await hook(page, 'alert-hit').locator('a').click();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2317');
  await go(page, '#/paper?code=2330');
  await hook(page, 'paper-pos').locator('td').first().click();
  await expect(hook(page, 'page-chart')).toBeVisible();
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
});
