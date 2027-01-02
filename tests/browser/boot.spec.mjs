// 程式沒有全部下載到：自己重新整理一次，還是不行就說，不會一直重來。index.html 開頭的那一段。
import { test, expect, hook, isEnglish } from './helpers.mjs';
import { chinese } from './chinese.mjs';

/** 打開首頁，pick 決定那個檔案這一次要怎麼回。回傳 { page, opened 打開了幾次 } */
async function land(page, file, answer) {
  const n = { opened: 0 };
  page.on('response', r => { if (r.request().isNavigationRequest()) n.opened++; });
  await page.route(`**/js/${file}`, r => answer(r, n));
  await page.goto('#/chart/2330');
  return n;
}
const works = page => expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');

test('少下載一個程式檔：自己重新整理一次就好', async ({ page }) => {
  const n = await land(page, 'recap.js', (r, x) => (x.opened === 1 ? r.abort() : r.fallback()));
  await works(page);
  await expect(hook(page, 'boot-note')).toBeHidden();
  expect(n.opened).toBe(2);
});

test('一直下載不到：只重來一次，然後說要重新整理', async ({ page }) => {
  let broken = true;
  const n = await land(page, 'recap.js', r => (broken ? r.abort() : r.fallback()));
  await expect(hook(page, 'boot-note')).toBeVisible();
  await page.waitForTimeout(1200);
  expect(n.opened, '不能一直重新整理').toBe(2);
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
  broken = false;
  await hook(page, 'boot-again').click();
  await works(page);
  await expect(hook(page, 'boot-note')).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem('tradeniu.boot')), '好了就忘掉，下次出事還會幫忙重來').toBeNull();
});

test('新舊檔案混在一起：重新下載一次就好', async ({ browser }) => {      // 這一種本來就會有程式錯誤，所以不用會檢查錯誤的那個 page
  const c = await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), page = await c.newPage();
  await page.route(u => u.hostname !== '127.0.0.1', r => r.abort());
  const n = await land(page, 'recap.js', (r, x) => (x.opened === 1 ? r.fulfill({ contentType: 'text/javascript', body: 'export const old = 1;' }) : r.fallback()));
  await works(page);
  expect(n.opened).toBe(2);
  await c.close();
});
