// 美股試用頁的截圖（真資料）。只給試用排程用，上線前拿掉。圖用 base64 印在執行紀錄裡。
import { chromium, devices } from 'playwright';
const b = await chromium.launch(), url = process.argv[2];
async function shot(name, opt, hash, act) {
  const p = await (await b.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...opt })).newPage();
  p.on('pageerror', e => console.log('PAGEERROR', name, e.message));
  await p.goto(url + hash); await p.waitForSelector('[data-hook="us-canvas"] canvas', { timeout: 15000 });
  await p.waitForTimeout(800); if (act) { await act(p); await p.waitForTimeout(600); }
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const jpg = (await p.screenshot({ type: 'jpeg', quality: 78 })).toString('base64');
  console.log(`SHOT ${name} overflow=${wide} ${jpg.length}`);
  for (let i = 0; i < jpg.length; i += 4000) console.log(`B64 ${name} ${jpg.slice(i, i + 4000)}`);
}
const desk = { viewport: { width: 1440, height: 900 } }, phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
await shot('01', desk, '#/us/NVDA');
await shot('02', desk, '#/us/TSM', async p => { await p.locator('[data-hook="us-tf-day"]').click(); await p.locator('[data-hook="us-sort-up"]').click(); });
await shot('03', phone, '#/us/AAPL');
await shot('04', phone, '#/us/AAPL', async p => { await p.locator('[data-hook="us-canvas"]').scrollIntoViewIfNeeded(); });
await b.close();
