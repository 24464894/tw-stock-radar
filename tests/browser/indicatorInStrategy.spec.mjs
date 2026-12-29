// 指標當策略的條件：從選單放進策略，再跟著走到回測、選股、模擬交易、警示、美股和公開。數字算得對不對在 tests/js/indicatorInStrategy.test.mjs。
import { test, expect, open, openChart, go, hook, cell, stored, signIn, snapshot } from './helpers.mjs';

const ST = 'tw-stock-radar.strategies', WB = 'tw-stock-radar.workbench', AL = 'tw-stock-radar.doc.alerts/all';
const ind = (body, more = '') => `//@version=6\nindicator("t"${more})\n${body}\n`;
const OVER = ind('n = input.int(20, "Days", minval=2)\nplot(ta.sma(close, n), "avg")', ', overlay=true');       // 跟內建的 20 日均線一樣，才能對答案
const row = (id, name, source, more = {}) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [], ...more });
const above = snapshot.stocks.filter(s => s.above_ma20).map(s => s.code).sort();
const source = page => hook(page, 'st-source'), result = page => hook(page, 'bt-result');
const good = page => expect(hook(page, 'st-check')).toHaveAttribute('data-ok', 'true');
const narrow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
/** 選單裡選好一個指標和比法，按確定 */
async function choose(page, { what, a, op, b, n, side = 'buy', how = 'and' }) {
  if (what) await hook(page, 'pick-what').selectOption(what);
  if (a) await hook(page, 'pick-a').selectOption(a);
  if (op) await hook(page, 'pick-op').selectOption(op);
  if (b) await hook(page, 'pick-b').selectOption(b);
  if (n !== undefined) await hook(page, 'pick-n').fill(String(n));
  await hook(page, `pick-side-${side}`).check(); await hook(page, `pick-how-${how}`).check();
  await expect(hook(page, 'pick-code')).not.toBeEmpty();
  await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
}
const chinese = async page => { await hook(page, 'st-zh').locator('summary').click(); await hook(page, 'st-new').click(); };

test('自己寫的指標當條件：回測、選股、模擬交易、警示 @phone', async ({ page }) => {
  test.setTimeout(120000);
  await open(page, '#/strategy', { store: { [ST]: [row('local-a1', '我的均線', OVER)] } });
  await expect(hook(page, 'st-write-indicator')).toHaveAttribute('href', /chart/);
  await chinese(page);
  await hook(page, 'st-indicator').click();
  await hook(page, 'pick-what').selectOption('my:local-a1');
  await expect(hook(page, 'pick-tune')).toBeVisible({ timeout: 20000 });
  expect(await page.evaluate(() => { const d = document.querySelector('.pk-dlg'); return d.scrollWidth - d.clientWidth; }), '選單裡不能左右捲動').toBeLessThanOrEqual(0);
  await choose(page, { a: 'close', op: '>', b: 'o1', how: 'only' });
  await good(page); await narrow(page);
  await expect(source(page)).toHaveValue(/"我的均線", "avg"/);
  await expect(source(page), '指標的程式不用塞在編輯器裡').not.toHaveValue(/#\|/);
  await expect(hook(page, 'used-indicator')).toHaveAttribute('data-state', 'same');
  await hook(page, 'st-name').fill('站上我的均線'); await hook(page, 'st-save').click();
  await expect.poll(async () => (await stored(page, ST)).length).toBe(2);
  const saved = (await stored(page, ST)).find(s => s.name === '站上我的均線'); expect(saved.source).toContain('#| //@version=6');
  // 選股：跟網站自己算的 20 日均線選出來一樣
  await hook(page, 'set-universe').selectOption('all');
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toBeVisible({ timeout: 40000 });
  expect((await hook(page, 'scan-row').evaluateAll(l => l.map(x => x.dataset.code))).sort()).toEqual(above);
  await hook(page, 'set-universe').selectOption('single');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 40000 });
  const trades = await result(page).getAttribute('data-trades'); expect(Number(trades)).toBeGreaterThan(0);
  await narrow(page);
  // 重新整理後還在，模擬交易也能選
  await hook(page, 'st-save').click();
  await go(page, `#/paper/test?code=2330&s=mine:${saved.id}`);
  await expect(hook(page, 'sim-strategy')).toHaveValue(`mine:${saved.id}`);
  await expect(hook(hook(page, 'page-paper'), 'shared-indicator')).toHaveCount(1);
  await hook(hook(page, 'page-paper'), 'set-period', '[data-period="all"]').click();
  await hook(hook(page, 'page-paper'), 'run-backtest').click();
  await expect(result(hook(page, 'page-paper'))).toHaveAttribute('data-trades', trades, { timeout: 40000 });
  // 警示：第一次只記下現在有哪些
  await go(page, `#/strategy?edit=${saved.id}`);
  await hook(page, 'st-alert').click(); await hook(page, 'st-alert-scope').selectOption('all'); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  await go(page, '#/chart/2330');
  await expect.poll(async () => (await stored(page, AL)).items[0].last, { timeout: 40000 }).toBe('2026-12-23');
  expect([...(await stored(page, AL)).items[0].seen].sort()).toEqual(above);
});

test('從線圖把內建指標帶去寫策略，參數一起帶', async ({ page }) => {
  await openChart(page, '2330', { store: { [WB]: { studies: [{ key: 'vol' }, { key: 'kd', p: { n: 14 } }] } } });
  await hook(page, 'open-studies').click(); await hook(page, 'study-set-kd').click();
  await hook(page, 'study-use').click();
  await expect(hook(page, 'page-strategy')).toBeVisible();
  await expect(hook(page, 'pick-what')).toHaveValue('kd');
  await expect(hook(page, 'dialog').locator('[name=p_n]')).toHaveValue('14');
  await choose(page, {});
  await good(page); await expect(source(page)).toHaveValue(/k\(14\), d\(14\)/);
  await expect(page).toHaveURL(/#\/strategy$/);
  // 再加一個，用「或」和「賣出」
  await hook(page, 'st-indicator').click(); await choose(page, { what: 'rsi', op: '>', n: 80, side: 'sell' });
  await good(page); await expect(source(page)).toHaveValue(/rsi\(14\) > 80/);
  // 選單裡沒辦法用的要說原因，不能加
  await hook(page, 'st-indicator').click(); await hook(page, 'pick-what').selectOption('vprofile');
  await expect(hook(page, 'pick-no')).toBeVisible();
  const before = await source(page).inputValue(); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(1); await hook(page, 'dialog-cancel').click();
  await expect(source(page)).toHaveValue(before);
  // 線圖選單下面的連結，取消就回到剛剛的策略
  await go(page, '#/chart/2330'); await hook(page, 'open-studies').click(); await hook(page, 'ind-to-strategy').click();
  await expect(hook(page, 'pick-what')).toBeVisible(); await hook(page, 'dialog-cancel').click();
  await expect(source(page)).toHaveValue(before);
});

test('放進 Pine 策略：跑得動，指標改過會說，換成新的，刪掉不影響', async ({ page }) => {
  test.setTimeout(90000);
  await open(page, '#/strategy', { store: { [ST]: [row('local-a1', '我的均線', OVER)] } });
  await hook(page, 'st-indicator').click();
  await choose(page, { what: 'my:local-a1', a: 'close', op: '>', b: 'o1', how: 'only' });
  await good(page); await expect(source(page)).toHaveValue(/buy1_ok = close > i1_o1/);
  await expect(hook(page, 'st-check')).toHaveAttribute('data-deep', 'true', { timeout: 20000 });
  await hook(page, 'st-name').fill('Pine 站上均線'); await hook(page, 'st-save').click();
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 40000 });
  expect(Number(await result(page).getAttribute('data-trades'))).toBeGreaterThan(0);
  // 到線圖把指標改掉
  await go(page, '#/chart/2330?ind=local-a1'); await expect(cell(page)).toHaveAttribute('data-mine', 'ok', { timeout: 20000 });
  await hook(page, 'open-studies').click(); await hook(page, 'mine-edit').click();
  await hook(page, 'indicator-dock').locator('textarea').fill(OVER.replace('20', '10'));
  await expect(hook(page, 'ind-state')).toHaveAttribute('data-state', 'ok', { timeout: 20000 });
  await hook(page, 'ind-save').click();
  await expect.poll(async () => (await stored(page, ST)).find(s => s.id === 'local-a1').source).toContain('input.int(10');
  await hook(page, 'ind-close').click();
  await go(page, '#/strategy');
  await expect(hook(page, 'used-indicator')).toHaveAttribute('data-state', 'changed');
  await expect(source(page)).toHaveValue(/i1_n = input\.int\(20/);
  await hook(page, 'used-swap').click();
  await expect(source(page)).toHaveValue(/i1_n = input\.int\(10/);
  await expect(hook(page, 'used-indicator')).toHaveAttribute('data-state', 'same'); await good(page);
  await hook(page, 'st-save').click();
  await hook(page, 'st-row', '[data-id="local-a1"]').click();
  await expect(hook(page, 'st-use')).toBeVisible(); await expect(hook(page, 'st-indicator')).toBeHidden();
  await hook(page, 'st-delete').click();
  await hook(page, 'st-row').click();
  await expect(hook(page, 'used-indicator')).toHaveAttribute('data-state', 'gone'); await good(page);
});

test('用到自己寫的指標的策略，也能測自己的美股資料', async ({ page }) => {
  test.setTimeout(60000);
  const rule = `買進: 收盤 > 指標("均線", "avg")\n賣出: 收盤 < 指標("均線", "avg")\n\n#@ indicator {"name":"均線","p":{"n":5}}\n${OVER.trimEnd().split('\n').map(l => `#| ${l}`).join('\n')}\n`;
  await open(page, '#/us/NVDA', { store: { [ST]: [row('local-u', '我的', rule), row('local-v', '對照', '買進: 收盤 > 均線(5)\n賣出: 收盤 < 均線(5)\n')] } });
  const rows = Array.from({ length: 200 }, (_, i) => { const p = 100 + 20 * Math.sin(i / 8); return [new Date(Date.UTC(2026, 0, 2 + i)).toISOString().slice(0, 10), p, p + 1, p - 1, p + 0.5, 1e6].join(); });
  await hook(page, 'own-file').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date,Open,High,Low,Close,Volume\n${rows.join('\n')}\n`) });
  await expect(hook(page, 'us-canvas')).toHaveAttribute('data-src', 'file');
  const n = {};
  for (const name of ['對照', '我的']) { await hook(page, 'ut-strategy').selectOption({ label: name }); await hook(page, 'ut-run').click(); await expect(hook(page, 'ut-trades')).toHaveAttribute('data-n', /^[1-9]/, { timeout: 30000 }); await page.waitForTimeout(name === '我的' ? 4000 : 0); n[name] = await hook(page, 'ut-trades').getAttribute('data-n'); }
  expect(n.我的).toBe(n.對照);
});

test('公開用到指標的策略：先說指標的程式也會公開，別人看得到、複製過去跑得動', async ({ page }) => {
  test.setTimeout(90000);
  await signIn(page); await go(page, '#/strategy');
  await chinese(page);
  const text = `買進: 收盤 > 指標("我的均線")\n停損: 8%\n\n#@ indicator {"name":"我的均線"}\n${OVER.trimEnd().split('\n').map(l => `#| ${l}`).join('\n')}\n`;
  await source(page).fill(text); await good(page);
  await hook(page, 'st-name').fill('公開的'); await hook(page, 'st-save').click();
  await expect.poll(() => page.cloud.table('strategies').length).toBe(1);
  await hook(page, 'st-share').click();
  await expect(hook(page, 'share-indicators')).toBeVisible();
  await hook(page, 'share-go').click();
  await expect(hook(page, 'share-box')).toHaveAttribute('data-state', 'public');
  await go(page, '#/account'); await hook(page, 'sign-out').click(); await expect(hook(page, 'form-login')).toBeVisible();
  await go(page, '#/strategy/public'); await hook(page, 'shared-card').click();
  await expect(hook(page, 'shared-indicator')).toHaveCount(1);
  await hook(page, 'shared-indicator').locator('summary').click();
  await expect(hook(page, 'shared-indicator')).toContainText('ta.sma(close, n)');
  await hook(page, 'shared-copy').click();
  await good(page);
  await hook(page, 'set-universe').selectOption('single');
  await hook(page, 'run-backtest').click();
  await expect(result(page)).toBeVisible({ timeout: 40000 });
});
