// 新手導覽：每一步都要框得到真的頁面上的東西。改版時把它指著的元件拿掉、改名或藏起來，這裡會失敗，不會等到訪客碰到。
import { test, expect, open, go, hook, stored, daily, signIn, isEnglish } from './helpers.mjs';
import { chinese } from './chinese.mjs';
import { STEPS, NEXT, firstOf } from '../../site/js/tour.js';

const KEY = 'tw-stock-radar.tour', WL = 'tw-stock-radar.watchlist';
const tour = page => hook(page, 'tour'), next = page => hook(page, 'tour-next'), hash = page => new URL(page.url()).hash;
const at = (page, id) => expect(tour(page), `要走到「${id}」`).toHaveAttribute('data-step', id, { timeout: 20000 });
/** 框框真的圍著那幾個元件（露在畫面裡的部分），說明整張都在畫面裡，也沒有把要看的東西整個蓋住 */
async function framed(page, step) {
  await expect.poll(() => page.evaluate(({ view, hooks, top }) => {
    const box = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, w = box(document.querySelector('.workspace'));
    const els = hooks.map(h => [...document.querySelectorAll(`[data-hook="page-${view}"] [data-hook="${h}"]`)].find(e => e.getClientRects().length));
    if (els.some(e => !e)) return `頁面上找不到 ${hooks.filter((_, i) => !els[i])}`;
    const r = els.map(box), all = [0, 1, 2, 3].map(k => Math[k < 2 ? 'min' : 'max'](...r.map(b => b[k])));
    const want = [Math.max(w[0], all[0] - 5), Math.max(w[1], all[1] - 5), Math.min(w[2], all[2] + 5), Math.min(w[3], all[3] + 5)];
    const ring = document.querySelector('[data-hook="tour-ring"]'), got = box(ring), t = box(document.querySelector('[data-hook="tour"]'));
    if (ring.hidden || want.some((v, k) => Math.abs(v - got[k]) > 3)) return `框在 ${got.map(Math.round)}，應該在 ${want.map(Math.round)}`;
    if (t[0] < -1 || t[1] < -1 || t[2] > innerWidth + 1 || t[3] > innerHeight + 1) return `說明跑出畫面：${t.map(Math.round)}`;
    if (top && innerWidth > 760 && document.elementFromPoint(got[0] + 60, got[1] + 40)?.closest('[data-hook="tour"]')) return '說明蓋住了最左邊，那裡是最重要的';
    const over = Math.max(0, Math.min(t[2], got[2]) - Math.max(t[0], got[0])) * Math.max(0, Math.min(t[3], got[3]) - Math.max(t[1], got[1])), area = (got[2] - got[0]) * (got[3] - got[1]);
    return over / area > 0.5 ? `說明蓋住了 ${Math.round(over / area * 100)}%` : 'ok';
  }, { view: step.page, hooks: step.hook, top: step.top }), { message: `「${step.title}」` }).toBe('ok');
}

test('從首頁走完九步：每一步都框得到真的東西 @phone', async ({ page, isMobile }) => {
  test.setTimeout(90000);
  await open(page);
  await expect(hook(page, 'tour-invite')).toHaveAttribute('data-at', '0');
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
  await hook(page, 'tour-start').click();
  for (const step of STEPS) {
    await at(page, step.id); await framed(page, step);
    expect((await stored(page, KEY))).toEqual({ state: 'going', step: step.id });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
    if (isEnglish()) expect(await chinese(page), step.id).toEqual([]);
    if (step.id === 'candle') {        // 圖上的數字是真的最新一天
      const [day, o, h, l, c] = daily('2330').bars.at(-1), pic = hook(page, 'tour-candle');
      await expect(pic).toHaveAttribute('data-day', day); await expect(pic).toHaveAttribute('data-up', c >= o ? '1' : '0');
      for (const v of [o, h, l, c]) await expect(pic).toContainText(String(+v.toFixed(2)));
    }
    if (step.id === 'period') {        // 照著做：頁面沒有被擋住
      await hook(page, 'tf-W').click(); await expect(hook(page, 'tf-W')).toHaveClass(/active/); await hook(page, 'tf-D').click();
      await at(page, 'period');
    }
    if (step.id === 'results') await expect.poll(() => hook(page, 'screen-count').getAttribute('data-n').then(Number)).toBeGreaterThanOrEqual(0);
    await next(page).click();
  }
  await at(page, 'end');
  expect(await stored(page, KEY)).toEqual({ state: 'done' });
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
  for (const [to, , name] of NEXT) await expect(hook(page, name)).toHaveAttribute('href', to);
  await hook(page, 'tour-to-today').click();
  await expect(tour(page)).toHaveCount(0); await expect(hook(page, 'page-today')).toBeVisible();
  await go(page, '#/'); await expect(hook(page, 'open-recap')).toBeVisible(); await expect(hook(page, 'tour-invite')).toHaveCount(0);
  // 走完了還是找得到
  await hook(page, 'open-tour').filter({ visible: true }).first().click();
  await at(page, STEPS[0].id);
  expect(await hook(page, 'open-tour').filter({ visible: true }).count(), isMobile ? '手機在最下面' : '電腦在左邊').toBe(1);
});

test('不用了、中途結束：重新整理也不再問 @phone', async ({ page }) => {
  await open(page);
  await hook(page, 'tour-no').click();
  await expect(hook(page, 'tour-invite')).toHaveCount(0); await expect(hook(page, 'toast')).toHaveClass(/show/);
  await page.reload(); await expect(hook(page, 'open-recap')).toBeVisible(); await expect(hook(page, 'tour-invite')).toHaveCount(0);
  await go(page, '#/tour'); await at(page, 'candle');
  await hook(page, 'tour-end').click();
  await expect(tour(page)).toHaveCount(0); await expect(hook(page, 'tour-ring')).toHaveCount(0);
  await page.reload(); await go(page, '#/'); await expect(hook(page, 'open-recap')).toBeVisible(); await expect(hook(page, 'tour-invite')).toHaveCount(0);
});

test('從別的網址進來不會被打斷；已經在用的人不會被問 @phone', async ({ page }) => {
  await open(page, '#/chart/2317');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2317');
  await expect(tour(page)).toHaveCount(0); await expect(hook(page, 'tour-invite')).toHaveCount(0);
  await go(page, '#/'); await expect(hook(page, 'tour-invite')).toBeVisible();           // 之後自己到首頁才問
  await page.evaluate(([k, w]) => { localStorage.removeItem(k); localStorage.setItem(w, '["2330"]'); }, [KEY, WL]);
  await page.reload(); await expect(hook(page, 'open-recap')).toBeVisible(); await expect(hook(page, 'tour-invite')).toHaveCount(0);
});
test('登入的人不會被問', async ({ page }) => {
  await signIn(page); await go(page, '#/');
  await expect(hook(page, 'open-recap')).toBeVisible(); await expect(hook(page, 'tour-invite')).toHaveCount(0);
  await page.evaluate(k => localStorage.removeItem(k), KEY); await page.reload();         // 換一台裝置：登入要等一下才讀到
  await expect(hook(page, 'open-recap')).toBeVisible(); await expect(hook(page, 'tour-invite')).toHaveCount(0);
  await expect.poll(() => stored(page, KEY)).toEqual({ state: 'skipped' });
});

test('走到一半去別頁：縮到旁邊，可以回去；重新整理從停的那一步接著 @phone', async ({ page }) => {
  await open(page, '#/tour/screener');
  await at(page, 'say');
  await go(page, '#/news');
  await expect(tour(page)).toHaveAttribute('data-here', '0'); await expect(hook(page, 'tour-ring')).toBeHidden();
  await hook(page, 'news-row').first().locator('a[href^="#/fund/"]').click(); await expect(hook(page, 'page-fund')).toBeVisible();      // 別頁照常用
  await hook(page, 'tour-resume').click();
  await expect(tour(page)).toHaveAttribute('data-here', '1'); await framed(page, STEPS[firstOf('screener')]);
  await go(page, '#/'); await page.reload();
  await expect(hook(page, 'tour-invite')).toHaveAttribute('data-at', String(firstOf('screener')));
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
  await hook(page, 'tour-start').click(); await at(page, 'say');
});

test('自己按、自己打條件也會往下走，回上一步不會又被帶走', async ({ page }) => {
  await open(page, '#/tour/screener');
  await at(page, 'say'); await framed(page, STEPS[firstOf('screener')]);
  await hook(page, 'plain-text').fill('市值大於 100 億'); await hook(page, 'plain-run').click();
  await at(page, 'read');
  await hook(page, 'tour-back').click(); await at(page, 'say');
  await page.waitForTimeout(300); await at(page, 'say');
  await next(page).click(); await at(page, 'read');
  await expect(hook(page, 'plain-text')).toHaveValue('市值大於 100 億');           // 做過了，「下一步」不會把他打的蓋掉
  await hook(page, 'tour-part', '[data-part="backtest"]').click(); await at(page, 'rule');
  await next(page).click(); await at(page, 'run'); await framed(page, STEPS.find(s => s.id === 'run'));
  await hook(page, 'page-paper').locator('[data-hook="run-backtest"]').click();
  await at(page, 'result');
});

test('頁面少了東西：沒有框，但是文字和下一步照常，不會卡住', async ({ page }) => {
  await open(page, '#/tour');
  await page.addStyleTag({ content: `[data-hook="plain-box"], [data-hook="plain-example"], [data-hook="run-backtest"], [data-hook="bt-tiles"], [data-hook="screen-table"] { display: none !important; }` });
  for (const step of STEPS) { await at(page, step.id); await next(page).click(); }
  await at(page, 'end');
  await tour(page).press('Escape'); await expect(tour(page)).toHaveCount(0);
});

test('選股和模擬交易可以直接看那一段，按上一頁不會又回到導覽 @phone', async ({ page }) => {
  await open(page, '#/screener');
  await hook(page, 'page-screener').locator('[data-hook="open-tour"]').click(); await at(page, 'say');
  await hook(page, 'tour-end').click();
  await go(page, '#/paper'); await hook(page, 'page-paper').locator('[data-hook="open-tour"]').click(); await at(page, 'rule');
  await hook(page, 'tour-end').click();
  await page.goBack(); await expect(tour(page)).toHaveCount(0);
  expect(hash(page)).not.toContain('tour');
});
