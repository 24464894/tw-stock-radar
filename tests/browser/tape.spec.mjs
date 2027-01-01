// 最上面的行情帶：自己往左跑、滑過停、可以拖、拖完不會打開股票、鍵盤也走得到。
import { test, expect, open, go, hook, stored } from './helpers.mjs';

const moving = { contextOptions: { reducedMotion: 'no-preference' } };
const tape = page => hook(page, 'tape'), view = page => hook(page, 'tape-view');
/** 往左跑了多少 px，和一圈多長 */
const at = page => view(page).evaluate(v => { const t = v.firstElementChild; return { x: -new DOMMatrix(getComputedStyle(t).transform).m41, set: t.firstElementChild.getBoundingClientRect().width }; });
/** 從 a 到 b 往左跑了多少。跑過一圈會從頭算，所以要接起來 */
const ran = (a, b) => ((b.x - a.x) % a.set + a.set) % a.set;
/** 停著的時候完全不動 */
async function still(page) {
  await expect(tape(page)).toHaveAttribute('data-moving', 'false');
  const a = await at(page); await page.waitForTimeout(300); expect((await at(page)).x).toBeCloseTo(a.x, 1); return a;
}
async function runs(page) {
  await expect(tape(page)).toHaveAttribute('data-moving', 'true');
  const a = await at(page); await expect.poll(async () => { const d = ran(a, await at(page)); return d > 4 && d < a.set / 2; }, '慢慢往左跑').toBe(true);
}
/** 把它移到某個地方，不用等它自己跑到 */
const jump = (page, part) => view(page).evaluate((v, k) => { const a = v.firstElementChild.getAnimations()[0]; a.currentTime = a.effect.getTiming().duration * k; }, part);
const middle = async page => { const b = await view(page).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, left: b.x, width: b.width }; };

test.describe('會動', () => {
  test.use(moving);

  test('行情帶：自己往左跑，一圈接一圈，不會露出空白 @phone', async ({ page, isMobile }) => {
    await open(page);
    await runs(page);
    for (const width of isMobile ? [390] : [1440, 3840]) {
      if (!isMobile) await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => { await jump(page, 0.9999); return view(page).evaluate(v => v.firstElementChild.lastElementChild.getBoundingClientRect().right - v.getBoundingClientRect().right); }, `${width} 寬，跑到最後面`).toBeGreaterThan(-1);
    }
    await jump(page, 0.9999); await runs(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
  });

  test('行情帶：滑鼠移上去就停，點了打開那一檔，移開繼續跑', async ({ page }) => {
    await open(page);
    await jump(page, 0.5);
    const m = await middle(page);
    await page.mouse.move(m.x, m.y);
    const was = await still(page);
    const code = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('a')?.dataset.code, m);
    expect(code).toBeTruthy();
    await page.mouse.down(); await page.mouse.move(m.x + 2, m.y); await page.mouse.up();       // 手抖一下還是算點
    await expect(page).toHaveURL(new RegExp(`#/chart/${code}$`));
    await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', code);
    expect((await at(page)).x, '換頁不會從頭跑').toBeCloseTo(was.x, 0);
    await page.mouse.move(m.x, 500);
    await runs(page);
  });

  test('行情帶：抓著左右拖，放開不會打開股票', async ({ page }) => {
    await open(page);
    await jump(page, 0.3);
    const m = await middle(page);
    await page.mouse.move(m.x, m.y);
    const a = await still(page), url = page.url();
    await page.mouse.down(); await page.mouse.move(m.x - 10, m.y); await page.mouse.move(m.x - 210, m.y, { steps: 5 });
    const b = await at(page);
    expect(ran(a, b)).toBeGreaterThan(190); expect(ran(a, b)).toBeLessThan(215);
    await page.mouse.move(m.x + 500, m.y + 300, { steps: 5 });                                 // 往回拖、離開行情帶也跟著手
    expect(ran(await at(page), a)).toBeGreaterThan(480);
    await page.waitForTimeout(120); await page.mouse.up();
    await runs(page);                                                                          // 手在別的地方放開，照樣繼續跑
    expect(page.url()).toBe(url);
    await page.mouse.move(m.x, m.y); await still(page);
    await page.mouse.click(m.x, m.y);                                                          // 拖過以後，點還是會打開
    await expect(page).toHaveURL(/#\/chart\/\w+$/);
  });

  test('行情帶：手指滑得動，滑完繼續跑，輕點打開股票 @phone', async ({ page, isMobile }) => {
    test.skip(!isMobile, '觸控螢幕才有');
    await open(page);
    await runs(page);
    const m = await middle(page), cdp = await page.context().newCDPSession(page), url = page.url();
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: m.y }] });
    await touch('touchStart', m.x + 80);
    const a = await still(page);
    for (let x = 60; x >= -120; x -= 20) await touch('touchMove', m.x + x);
    expect(ran(a, await at(page))).toBeGreaterThan(120);
    await touch('touchEnd');
    await runs(page);
    expect(page.url()).toBe(url);
    await page.touchscreen.tap(m.x, m.y);
    await expect(page).toHaveURL(/#\/chart\/\w+$/);
    await runs(page);
  });

  test('行情帶：Tab 鍵走到哪一檔就停在哪一檔，重複的那幾組會跳過', async ({ page }) => {
    await open(page);
    const n = await hook(page, 'tape-item').count();
    await expect(tape(page).getByRole('link')).toHaveCount(n);
    await jump(page, 0.6);
    await page.locator('#account-link').focus();
    for (let i = 0; i < n; i++) {
      await page.keyboard.press('Tab');
      const item = hook(page, 'tape-item').nth(i);
      await expect(item).toBeFocused();
      const [l, r] = await item.evaluate(e => { const b = e.getBoundingClientRect(), v = e.closest('[data-hook="tape-view"]').getBoundingClientRect(); return [b.left - v.left, v.right - b.right]; });
      expect(Math.min(l, r), `第 ${i + 1} 檔整個看得到`).toBeGreaterThanOrEqual(-1);
    }
    await still(page);
    await page.keyboard.press('Tab');
    await expect(hook(page, 'tape-toggle')).toBeFocused();
    await runs(page);
  });

  test('行情帶：按暫停會記住，重新整理還是停著，再按就跑 @phone', async ({ page }) => {
    await open(page);
    await runs(page);
    await hook(page, 'tape-toggle').click();
    await still(page);
    await page.reload(); await expect(hook(page, 'data-date')).toContainText('2026-12-23');
    await still(page);
    await hook(page, 'tape-toggle').click();
    await runs(page);
    expect(await stored(page, 'tw-stock-radar.tape')).toBe('on');
  });

  test('行情帶：加一檔自選，原本看到的留在原地', async ({ page }) => {
    await open(page, '#/chart/2330', { store: { 'tw-stock-radar.watchlist': ['2330', '2317', '2454'] } });
    await expect(hook(page, 'watch-row')).toHaveCount(3);
    await hook(page, 'tape-toggle').click(); await still(page);
    await jump(page, 0.4);
    const first = () => view(page).evaluate(v => { const l = v.getBoundingClientRect().left, a = [...v.querySelectorAll('a')].find(e => e.getBoundingClientRect().right > l + 1); return [a.dataset.code, Math.round(a.getBoundingClientRect().left - l)]; });
    const was = await first(), codes = await hook(page, 'tape-item').evaluateAll(es => es.map(e => e.dataset.code));
    const other = await page.evaluate(async skip => (await (await fetch(new URL('data/snapshot.json', location.href.split('#')[0].replace(/en\/$/, '')))).json()).stocks.map(s => s.code).find(c => !skip.includes(c)), codes);
    await go(page, `#/chart/${other}`);
    await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', other);
    await hook(page, 'watch-add').click();
    await expect(hook(page, 'tape-item').nth(3)).toHaveAttribute('data-code', other);
    const now = await first();
    expect(now[0]).toBe(was[0]); expect(Math.abs(now[1] - was[1])).toBeLessThanOrEqual(1);
  });
});

test('行情帶：電腦設定減少動態效果就不動，想看的可以自己按開始', async ({ page }) => {
  await open(page);
  expect((await still(page)).x).toBeCloseTo(0, 1);
  await hook(page, 'tape-toggle').click();
  await runs(page);
});
