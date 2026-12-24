// 暫時：用真的資料截圖，圖用 base64 印在紀錄裡
import { chromium } from 'playwright';
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path';
const SITE = path.resolve('../../site'), TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
http.createServer(async (q, r) => { const p = new URL(q.url, 'http://x').pathname; try { const b = await readFile(path.join(SITE, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'Content-Type': TYPE[path.extname(p === '/' ? 'x.html' : p)] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(4180);
const b = await chromium.launch();
for (const [name, vp, list] of [['desk', { viewport: { width: 1360, height: 900 } }, process.env.DESK.split(' ')], ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 }, process.env.PHONE.split(' ')]]) {
  const c = await b.newContext({ ...vp, locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), p = await c.newPage();
  p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await p.goto(`http://127.0.0.1:4180/#/season/${list[0]}`);
  await p.locator('[data-hook=season-open-long]').waitFor(); 
  const send = async (n, full) => { const s = (await p.screenshot({ type: 'jpeg', quality: 78, fullPage: false })).toString('base64'); console.log(`IMG ${n}`); for (let i = 0; i < s.length; i += 4000) console.log(`B64 ${s.slice(i, i + 4000)}`); console.log('ENDIMG'); };
  if (name === 'phone') await send('phone-off');
  await p.locator('[data-hook=season-open-long]').click(); await p.locator('[data-hook=dialog-ok]').click();
  for (const code of list) {
    await p.evaluate(h => { location.hash = h; }, `#/season/${code}`);
    await p.locator(`[data-hook=season-body][data-code="${code}"] [data-hook=season-stats], [data-hook=season-error]`).first().waitFor({ timeout: 60000 });
    await p.waitForTimeout(300);
    console.log(name, code, await p.locator('[data-hook=season-say], [data-hook=season-few], [data-hook=season-error]').allInnerTexts(), await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));
    if (name === 'desk') await p.setViewportSize({ width: 1360, height: Math.min(2600, await p.evaluate(() => Math.max(...[...document.querySelectorAll('main, .view, .wrap')].map(e => e.scrollHeight))) + 90) });
    else await p.setViewportSize({ width: 390, height: Math.min(3600, await p.evaluate(() => Math.max(...[...document.querySelectorAll('main, .view, .wrap')].map(e => e.scrollHeight))) + 160) });
    await p.waitForTimeout(200); await send(`${name}-${code}`);
    await p.setViewportSize(vp.viewport);
  }
  if (name === 'desk') { await p.evaluate(() => { location.hash = '#/chart/2330'; }); await p.waitForTimeout(2500); await send('desk-chart'); }
}
await b.close(); process.exit(0);
