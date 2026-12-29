// 自己寫指標：寫、邊寫邊畫、存、隱藏、移除、調參數、錯誤說明，算不完的不會卡住線圖；還有美股、警示、公開、登入這些連動。
import { test, expect, open, openChart, go, hook, cell, painted, clearOfText, stored, signIn, isEnglish, USER, ADMIN } from './helpers.mjs';

const ST = 'tw-stock-radar.strategies', WB = 'tw-stock-radar.workbench', AL = 'tw-stock-radar.doc.alerts/all';
const ind = (body, more = ', overlay=true') => `//@version=6\nindicator("t"${more})\n${body}\n`;
const LINE = ind('n = input.int(5, "Days", minval=2)\nplot(ta.sma(close, n), "avg", color=color.orange)');
const OWN = ind('plot(ta.rsi(close, 14), "r")\nhline(70, "h")', '');
const row = (id, name, source, more = {}) => ({ id, name, source, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [], ...more });
const state = (page, s, ms = 20000) => expect(hook(page, 'ind-state')).toHaveAttribute('data-state', s, { timeout: ms });
const drawn = (page, v = 'ok', n = 0) => expect(cell(page, n)).toHaveAttribute('data-mine', v, { timeout: 20000 });
const studies = (page, re, n = 0) => expect(cell(page, n)).toHaveAttribute('data-studies', re);
const type = async (page, source, s = 'ok') => { await hook(page, 'indicator-dock').locator('textarea').fill(source); await state(page, s); };
/** 存好一個指標、已經開在線圖上的瀏覽器 */
const ready = (list, on = list) => ({ store: { [ST]: list, [WB]: { studies: [{ key: 'vol' }, ...on.map(r => ({ key: `my:${r.id}`, name: r.name, p: {} }))] } } });

test('寫指標：邊寫邊畫、存、重新整理還在、隱藏、移除 @phone', async ({ page, isMobile }) => {
  await openChart(page, '2330');
  if (!isEnglish()) { const b = await hook(page, 'write-indicator').boundingBox(); expect(b.x + b.width, '一打開就看得到整個按鈕').toBeLessThanOrEqual(await page.evaluate(() => innerWidth)); }
  await hook(page, 'write-indicator').click();
  await state(page, 'ok'); await drawn(page);
  await type(page, LINE);
  await hook(page, 'ind-name').fill('我的均線');
  await hook(page, 'ind-save').click();
  await studies(page, /my:(?!new)\S+/); await drawn(page);
  const [saved] = await stored(page, ST); expect(saved).toMatchObject({ name: '我的均線', source: LINE });
  await hook(page, 'ind-close').click();
  await expect(hook(page, 'indicator-dock')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '頁面不能左右滑').toBeLessThanOrEqual(0);
  await page.reload();
  await drawn(page); await painted(cell(page).locator('canvas').first());
  if (!isMobile) {
    await hook(page, 'legend-hide').click(); await drawn(page, 'off');
    await hook(page, 'legend-hide').click(); await drawn(page);
  }
  await hook(page, 'open-studies').click();
  await expect(hook(page, 'mine-toggle')).toHaveAttribute('aria-pressed', 'true');
  await hook(page, 'mine-toggle').click(); await drawn(page, '');
  await hook(page, 'mine-toggle').click(); await drawn(page);
  await hook(page, 'mine-edit').click();
  await expect(hook(page, 'ind-name')).toHaveValue('我的均線');
  await hook(page, 'ind-more').click(); await hook(page, 'ind-delete').click();
  await drawn(page, ''); expect(await stored(page, ST)).toEqual([]);
});

test('調參數：改了線會變，會記住，可以回預設 @phone', async ({ page }) => {
  await openChart(page, '2330', ready([row('local-a1', '均線', LINE)]));
  await drawn(page);
  const settings = async () => { await hook(page, 'open-studies').click(); await hook(page, 'mine-edit').click(); await state(page, 'ok'); await hook(page, 'ind-set').click(); };
  const saved = async () => (await stored(page, WB)).studies.find(s => s.key === 'my:local-a1').p;
  await settings();
  await hook(page, 'dialog').locator('[name=i0]').fill('30'); await hook(page, 'dialog-ok').click();
  await expect.poll(saved).toEqual({ n: 30 });
  await expect(hook(page, 'ind-state')).toHaveAttribute('data-state', 'ok');
  await hook(page, 'ind-close').click(); await page.reload(); await drawn(page);
  expect(await saved()).toEqual({ n: 30 });
  await settings();
  await expect(hook(page, 'dialog').locator('[name=i0]')).toHaveValue('30');
  await hook(page, 'dialog').locator('[data-def]').click(); await hook(page, 'dialog-ok').click();
  await expect.poll(saved).toEqual({});
});

test('寫錯：說第幾行、哪裡錯，舊的線還在，改好就恢復 @phone', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'write-indicator').click(); await state(page, 'ok');
  for (const [bad, line] of [['plot(ta.sma(close, nn))', 3], ['x = 1\nplot(close', 4], ['plot(ta.nothing(close))', 3]]) {
    await type(page, ind(bad), 'error');
    await expect(hook(page, 'ind-state').locator('[data-line]').first()).toHaveAttribute('data-line', String(line));
    await expect(hook(page, 'ind-state')).not.toContainText(/undefined|\[object|SyntaxError|TypeError/);
    if (isEnglish()) await expect(hook(page, 'ind-state')).not.toContainText(/[\u4e00-\u9fff]/);
  }
  await type(page, '//@version=6\nstrategy("x")\nplot(close)\n', 'error');
  await type(page, LINE);
});

test('K 棒上的標記不會蓋到左上角的說明 @phone', async ({ page }) => {
  const MARK = ind('plotshape(high == ta.highest(high, 10), "a", shape.triangledown, location.abovebar, color.lime, text = "Sell")\nplotshape(low == ta.lowest(low, 10), "b", shape.triangleup, location.belowbar, color.red, text = "Buy")');
  const canvas = cell(page).locator('canvas').first();
  await openChart(page, '2330', ready([row('local-m', '標記', MARK)])); await drawn(page);
  await painted(canvas); await clearOfText(canvas, '看圖');
  await hook(page, 'open-studies').click(); await hook(page, 'mine-edit').click(); await state(page, 'ok');
  await clearOfText(canvas, '寫指標');
});

test('算不完的指標：線圖照常能用，會停下來說明', async ({ page }) => {
  test.setTimeout(60000);
  const loop = ind('x = 0.0\nfor i = 0 to 9999\n    for j = 0 to 9999\n        x += 1\nplot(x)');
  await openChart(page, '2330', ready([row('local-bad', '算不完', loop), row('local-good', '好的', LINE)]));
  await expect(cell(page)).toHaveAttribute('data-mine', 'loading ok', { timeout: 20000 });      // 別的指標不用等它
  await hook(page, 'tf-W').click(); await expect(cell(page)).toHaveAttribute('data-tf', 'W');
  await hook(page, 'tf-D').click(); await expect(cell(page)).toHaveAttribute('data-tf', 'D');
  await painted(cell(page).locator('canvas').first());
  await expect(cell(page)).toHaveAttribute('data-mine', 'error ok', { timeout: 30000 });
  await expect(hook(page, 'legend-again')).toBeVisible();
});

test('日、週、月線、多張圖、回放、版面都跟著用', async ({ page }) => {
  test.setTimeout(60000);
  await openChart(page, '2330', ready([row('local-a1', '均線', LINE), row('local-a2', '強弱', OWN)]));
  await drawn(page, 'ok ok');
  for (const tf of ['W', 'M', 'D']) { await hook(page, `tf-${tf}`).click(); await expect(cell(page)).toHaveAttribute('data-tf', tf); await drawn(page, 'ok ok'); }
  await hook(page, 'toggle-replay').click(); await drawn(page, 'ok ok');
  await hook(page, 'replay-next').click(); await drawn(page, 'ok ok'); await hook(page, 'replay-stop').click();
  await hook(page, 'chart-grid').selectOption('4');
  for (let i = 0; i < 4; i++) await drawn(page, 'ok ok', i);
  await hook(page, 'open-layouts').click(); await hook(page, 'layout-name').fill('四圖'); await hook(page, 'layout-save').click();
  await expect(hook(page, 'layout-load')).toHaveCount(1); await page.keyboard.press('Escape');
  await hook(page, 'chart-grid').selectOption('1');
  await hook(page, 'open-studies').click(); for (const i of [0, 1]) await hook(page, 'mine-toggle').nth(i).click();
  await drawn(page, ''); await page.keyboard.press('Escape');
  await hook(page, 'open-layouts').click(); await hook(page, 'layout-load').click();
  await expect(hook(page, 'chart-cell')).toHaveCount(4); await drawn(page, 'ok ok', 3);
});

test('每個範例都畫得出來，語法點了會放進程式', async ({ page }) => {
  test.setTimeout(90000);
  await openChart(page, '2330');
  await hook(page, 'write-indicator').click(); await state(page, 'ok');
  await hook(page, 'ind-examples').click(); const n = await hook(page, 'ind-example').count(); expect(n).toBeGreaterThanOrEqual(6); await page.keyboard.press('Escape');
  for (let i = 0; i < n; i++) {
    await hook(page, 'ind-examples').click(); const name = await hook(page, 'ind-example').nth(i).locator('b').textContent(); await hook(page, 'ind-example').nth(i).click();
    await expect(hook(page, 'ind-name')).toHaveValue(name); await state(page, 'ok'); await drawn(page);
  }
  await hook(page, 'ind-examples').click(); await hook(page, 'ind-blank').click(); await state(page, 'ok');
  const area = hook(page, 'indicator-dock').locator('textarea'), before = (await area.inputValue()).length;
  await hook(page, 'ind-ref').click(); await hook(page, 'ind-ref-insert').first().click();
  expect((await area.inputValue()).length).toBeGreaterThan(before);
});

test('沒存完的草稿，重新整理還在；放棄就清掉', async ({ page }) => {
  await openChart(page, '2330');
  await hook(page, 'write-indicator').click(); await type(page, LINE);
  await page.reload();
  await hook(page, 'write-indicator').click();
  await expect(hook(page, 'indicator-dock').locator('textarea')).toHaveValue(LINE);
  page.answer = false; await hook(page, 'ind-close').click(); await expect(hook(page, 'indicator-dock')).toBeVisible();
  page.answer = true; await hook(page, 'ind-close').click(); await expect(hook(page, 'indicator-dock')).toBeHidden();
  await hook(page, 'write-indicator').click();
  await expect(hook(page, 'indicator-dock').locator('textarea')).not.toHaveValue(LINE);
});

test('有 alertcondition 的指標：能選股、能設警示', async ({ page }) => {
  test.setTimeout(60000);
  const src = ind('up = close > ta.sma(close, 20)\nplot(close)\nalertcondition(up, "up")');
  await open(page, '#/strategy', { store: { [ST]: [row('local-a1', '站上月線', src)] } });
  await hook(page, 'st-row').click();
  await expect(hook(page, 'st-chart')).toHaveAttribute('href', /ind=local-a1/);
  await hook(page, 'set-universe').selectOption('all');
  await hook(page, 'run-screen').click();
  await expect(hook(page, 'scan-result')).toBeVisible({ timeout: 30000 });
  expect(Number(await hook(page, 'scan-result').getAttribute('data-n'))).toBeGreaterThan(0);
  await go(page, '#/chart/2330?ind=local-a1'); await drawn(page);
  await hook(page, 'open-studies').click(); await hook(page, 'mine-edit').click(); await state(page, 'ok');
  await hook(page, 'ind-more').click(); await hook(page, 'ind-alert').click();
  await hook(page, 'st-alert-scope').selectOption('all'); await hook(page, 'dialog-ok').click();
  await expect(hook(page, 'dialog')).toHaveCount(0);
  await expect.poll(async () => (await stored(page, AL)).items[0]).toMatchObject({ kind: 'strategy', name: '站上月線', scope: 'all', on: true });
  await hook(page, 'ind-close').click(); await go(page, '#/alerts'); await page.reload();
  await expect.poll(async () => (await stored(page, AL)).items[0].last, { timeout: 30000 }).toBe('2026-12-23');
});

test('公開的指標：別人按一下就加到 K 線圖', async ({ page }) => {
  test.setTimeout(60000);
  await signIn(page);
  await go(page, '#/chart/2330?ind=new');
  await type(page, LINE); await hook(page, 'ind-name').fill('公開的'); await hook(page, 'ind-save').click();
  await expect.poll(() => page.cloud.table('strategies').length).toBe(1);
  expect(page.cloud.table('strategies')[0]).toMatchObject({ name: '公開的', source: LINE });
  await hook(page, 'ind-more').click(); await hook(page, 'ind-page').click();
  await hook(page, 'st-share').click(); await hook(page, 'share-desc').fill('說明'); await hook(page, 'share-go').click();
  await expect(hook(page, 'share-box')).toHaveAttribute('data-state', 'public');
  await go(page, '#/account'); await hook(page, 'sign-out').click(); await expect(hook(page, 'form-login')).toBeVisible();
  await go(page, '#/chart/2330'); await drawn(page, 'none');                         // 登出後，帳號裡的不能留在畫面上
  await expect(hook(page, 'indicator-dock')).toBeHidden();
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/indicators'); await hook(page, 'shared-card').click();
  await hook(page, 'shared-chart').click();
  await studies(page, /my:/); await expect(cell(page)).toHaveAttribute('data-mine', /ok/, { timeout: 20000 });
  expect(page.cloud.table('strategies')).toHaveLength(2);
});

test('公開指標和公開策略分開列，舊網址照樣能開 @phone', async ({ page }) => {
  const at = '2026-12-20T00:00:00Z', put = (n, name, source) => page.cloud.table('shared').push({ id: `00000000-0000-4000-8000-00000000000${n}`, strategy_id: `s${n}`, user_id: 'u', name, source, settings: {}, version: 1, description: '', status: 'public', removed_reason: null, updated_at: at });
  await open(page, '#/indicators');
  await expect(hook(page, 'shared-empty')).toBeVisible();                             // 還沒有人公開：說怎麼做，也有按鈕去寫
  await expect(hook(page, 'shared-write')).toHaveAttribute('href', '#/chart?ind=new');
  put(1, 'RULE', '買進: 收盤 > 均線(20)'); put(2, 'LINE', LINE);
  const cards = hook(page, 'shared-card'), nav = id => page.locator(`#main-nav [data-nav="${id}"]`);
  await go(page, '#/strategy/public'); await expect(cards).toHaveCount(1); await expect(cards).toContainText('RULE'); await expect(nav('shared')).toHaveClass(/active/);
  await go(page, '#/indicators'); await expect(cards).toHaveCount(1); await expect(cards).toContainText('LINE'); await expect(nav('shared-ind')).toHaveClass(/active/);
  await go(page, '#/strategy/public/00000000-0000-4000-8000-000000000002');           // 以前分享出去的指標網址
  await expect(hook(page, 'shared-code')).toBeVisible(); await expect(nav('shared-ind')).toHaveClass(/active/);
  await hook(page, 'shared-back').click(); await expect(cards).toContainText('LINE');
});

test('沒登入寫的指標，登入後帶進帳號，線圖上還是那一個', async ({ page }) => {
  await openChart(page, '2330', ready([row('local-local1', '均線', LINE)]));
  await drawn(page);
  await signIn(page, USER);
  await expect.poll(() => page.cloud.table('strategies').map(s => s.name)).toEqual(['均線']);
  await go(page, '#/chart/2330'); await drawn(page);
  await studies(page, new RegExp(`my:${page.cloud.table('strategies')[0].id}`));
});

test('美股自己的資料也能畫自己寫的指標', async ({ page }) => {
  await open(page, '#/us/NVDA', { store: { [ST]: [row('local-a1', '均線', LINE)] } });
  const rows = Array.from({ length: 200 }, (_, i) => { const p = 100 + 20 * Math.sin(i / 8); return [new Date(Date.UTC(2026, 0, 2 + i)).toISOString().slice(0, 10), p, p + 1, p - 1, p + 0.5, 1e6].join(); });
  await hook(page, 'own-file').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date,Open,High,Low,Close,Volume\n${rows.join('\n')}\n`) });
  const canvas = hook(page, 'us-canvas'); await expect(canvas).toHaveAttribute('data-src', 'file');
  await hook(page, 'us-studies').click(); await hook(page, 'us-study-my:local-a1').check();
  await expect(canvas).toHaveAttribute('data-mine', 'ok', { timeout: 20000 });
  await expect(canvas).toContainText('均線');
});

test('別人的程式關在隔離區：碰不到網頁、網路和存檔', async ({ page }) => {
  const asked = []; page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1') && !/supabase|finmind|^blob:|^data:/.test(r.url())) asked.push(r.url()); });
  await openChart(page, '2330');
  await hook(page, 'write-indicator').click(); await state(page, 'ok');
  const evil = '"</script><img src=x onerror=window.__hit=1>"';
  await type(page, `//@version=6\nindicator(${evil}, overlay=true)\nplot(close, ${evil})\nplotshape(bar_index % 9 == 0, ${evil}, text=${evil})\n`);
  await hook(page, 'ind-name').fill('<img src=x onerror=window.__hit=1>'); await hook(page, 'ind-save').click(); await drawn(page);
  await hook(page, 'ind-close').click(); await hook(page, 'open-studies').click();
  expect(await page.evaluate(() => [window.__hit, document.querySelectorAll('.chart-view img[src=x], .pop img').length])).toEqual([undefined, 0]);
  for (const s of ['plot(close)\nfetch("https://example.com")', 'plot(close)\nglobalThis.parent.postMessage("x", "*")', 'x = close.constructor\nplot(close)']) {
    await page.keyboard.press('Escape'); if (await hook(page, 'indicator-dock').isHidden()) { await hook(page, 'write-indicator').click(); await state(page, 'ok'); }
    await type(page, ind(s), 'error');
  }
  expect(asked).toEqual([]);
});
