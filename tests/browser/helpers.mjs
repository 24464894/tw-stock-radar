// 所有瀏覽器測試共用的部分。
//
// 測試只認 data-hook（和旁邊的 data-n、data-code 這類數值），不認文字、顏色、class 或位置，
// 所以改版面、改字、換配色都不會讓測試失敗；把 data-hook 拿掉或功能壞了才會。
import { test as base, expect } from 'playwright/test';
import { readFileSync } from 'node:fs';
import { Cloud, installFinMind, FM_TOKEN } from './cloud.mjs';

export { expect, FM_TOKEN };
/** 現在測的是英文版嗎？只有要打字給程式比對、或檢查文字的測試才需要分 */
export const isEnglish = () => test.info().project.name.startsWith('english');
const data = name => JSON.parse(readFileSync(new URL(`./.data/${name}`, import.meta.url), 'utf8'));
export const snapshot = data('snapshot.json');
export const stock = code => snapshot.stocks.find(s => s.code === code);
export const daily = code => data(`daily/${code}.json`);
export const NOW = '2026-12-23T20:00:00+08:00';     // 測試裡的「現在」：最後一個交易日的晚上

export const test = base.extend({
  /** 沒登入、不能連外的瀏覽器。頁面有任何錯誤，測試就失敗。 */
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
    await page.route(u => !['127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http'), r => r.abort());
    page.cloud = await new Cloud().install(page);
    await page.clock.setFixedTime(new Date(NOW));
    page.on('dialog', d => (page.answer === false ? d.dismiss() : d.accept(typeof page.answer === 'string' ? page.answer : undefined)));
    await use(page);
    expect(errors, '頁面上不能有程式錯誤').toEqual([]);
  },
});

export const hook = (at, name, more = '') => at.locator(`[data-hook="${name}"]${more}`);
/** 打開一頁。給 store 的話，先寫進瀏覽器的儲存空間（模擬以前存過的資料） */
export async function open(page, hash = '#/', { store = null } = {}) {
  if (store) await page.addInitScript(s => { if (origin === 'null') return; if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, store);
  await page.goto(hash);
  await expect(hook(page, 'data-date')).toContainText('2026-12-23');
}
export const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
export const stored = (page, key) => page.evaluate(k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return localStorage.getItem(k); } }, key);
export const cell = (page, n = 0) => hook(page, 'chart-cell').nth(n);
export async function openChart(page, code, opts) {
  await open(page, `#/chart/${code}`, opts);
  await expect(cell(page)).toHaveAttribute('data-code', code);
}
/** canvas 上真的有畫東西：數一數有幾種顏色 */
export async function painted(canvas, atLeast = 5) {
  await expect.poll(() => canvas.evaluate(c => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 37) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return seen.size;
  })).toBeGreaterThanOrEqual(atLeast);
}
/** 左上角的說明不能蓋到圖：說明那一塊範圍裡不能有漲跌的顏色 */
export const clearOfText = (canvas, t) => expect.poll(() => canvas.evaluate(c => {
  const box = c.parentElement.querySelector('.kchart-legend.main').getBoundingClientRect(), at = c.getBoundingClientRect(), k = c.width / at.width;
  const d = c.getContext('2d').getImageData((box.left - at.left) * k, (box.top - at.top) * k, box.width * k, box.height * k).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 150) n++;
  return n;
}), t).toBe(0);
/** 按下去、把下載的檔案讀成文字 */
export async function downloaded(page, press) {
  const [d] = await Promise.all([page.waitForEvent('download'), press()]);
  return readFileSync(await d.path());
}
export const csvRows = buf => buf.toString('utf8').replace(/^\ufeff/, '').trim().split('\r\n');
/** 假的 FinMind。token：像使用者已經接上、記在這個瀏覽器；false 就是還沒接 */
export async function finmind(page, code, { token = true } = {}) {
  if (token) await page.addInitScript(t => { if (origin === 'null' || localStorage.getItem('fm-seeded')) return; localStorage.setItem('fm-seeded', '1'); localStorage.setItem('private.finmind-token', t); }, FM_TOKEN);
  return installFinMind(page, { snapshotClose: stock(code)?.close ?? 180 });
}
/** 在打開的對話框貼上 token 並送出 */
export async function pasteToken(page, token = FM_TOKEN, { keep = true } = {}) {
  await hook(page, 'fm-token').fill(token);
  await hook(page, 'fm-keep').setChecked(keep);
  await hook(page, 'dialog-ok').click();
}

export const USER = { email: 'member@example.com', password: 'correct-horse-9' }, ADMIN = { email: 'admin@example.com', password: 'correct-horse-8' };
export async function signIn(page, who = USER, { role = 'user', add = true } = {}) {
  const id = add ? page.cloud.addUser(who.email, who.password, { role }) : null;
  await open(page, '#/account');
  const f = hook(page, 'form-login');
  await f.locator('[name=email]').fill(who.email);
  await f.locator('[name=password]').fill(who.password);
  await f.locator('[name=password]').press('Enter');
  await expect(hook(page, 'account-email')).toHaveText(who.email);
  return id;
}
/** 主圖最高的那根 K 棒頂端畫在多高 (px)：找漲跌兩種顏色，成交量是半透明的，不算。只看頂端，往下拖時底下會被切掉 */
export const candleTop = canvas => canvas.evaluate(c => {
  const css = getComputedStyle(document.documentElement), rgb = n => css.getPropertyValue(n).match(/\d+/g).slice(0, 3).map(Number), want = [rgb('--up-rgb'), rgb('--down-rgb')];
  const box = c.getBoundingClientRect(), k = c.width / box.width, sub = [...c.parentElement.querySelectorAll('.kchart-legend')].find(l => !l.classList.contains('main'));
  const w = Math.floor((box.width - 70) * k), h = Math.floor((sub ? sub.offsetTop - 6 : box.height - 26) * k), d = c.getContext('2d').getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4) if (want.some(q => Math.abs(q[0] - d[i]) + Math.abs(q[1] - d[i + 1]) + Math.abs(q[2] - d[i + 2]) < 6)) return Math.floor(i / 4 / w) / k;
  return null;
});
/** 從 (x, y) 拖 (dx, dy) 像素。x、y 是佔寬、高的比例 */
export async function dragChart(page, canvas, [x, y], [dx, dy]) {
  const b = await canvas.boundingBox(), px = b.x + b.width * x, py = b.y + b.height * y;
  await page.mouse.move(px, py); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(px + dx * i / 8, py + dy * i / 8);
  await page.mouse.up();
}
/** 拿起一個畫線工具：在工具列上就直接按，不在就從「全部畫線工具」選。at 是工具列在哪裡（美股頁另外有一排） */
export async function pickTool(page, tool, at = page) {
  const b = hook(at, `tool-${tool}`);
  if (await b.count()) { await b.click(); return; }
  await hook(at, 'draw-all').click();
  await hook(page, `pick-${tool}`).click();
}
