// 暫時：編一份假的持股，用真的股價和真的 FinMind 拍照
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('out', { recursive: true });
const rows = [['2020-03-19', '2330', 'b', 1000, 250, 213, 0], ['2021-05-17', '2603', 'b', 3000, 80, 205, 0], ['2022-01-10', '2884', 'b', 5000, 28.5, 121, 0], ['2023-02-01', '0050', 'b', 1000, 118, 100, 0], ['2023-06-05', '00878', 'b', 5000, 20.1, 85, 0], ['2023-10-02', '2603', 's', 600, 113, 57, 203], ['2024-08-05', '2317', 'b', 1000, 162, 138, 0], ['2025-04-09', '0050', 'b', 500, 145, 61, 0], ['2026-09-01', '2317', 's', 500, 253, 108, 379], ['2024-03-01', '2454', 'b', 100, 1130, 96, 0], ['2025-03-03', '2454', 's', 100, 1500, 128, 450]].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const b = await chromium.launch();
for (const [name, w, h, mobile] of [['desktop', 1440, 900, false], ['phone', 390, 844, true]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), p = await c.newPage(), err = [];
  p.on('pageerror', e => err.push(e.message)); p.on('console', m => m.type() === 'error' && err.push(m.text()));
  const tall = async f => { const H = await p.evaluate(() => document.querySelector('.view:not([hidden])').scrollHeight + 170); await p.setViewportSize({ width: w, height: Math.min(4500, Math.max(h, H)) }); await p.waitForTimeout(700); await p.screenshot({ path: `out/${name}-${f}.jpg`, type: 'jpeg', quality: 72 }); await p.setViewportSize({ width: w, height: h }); };
  await p.goto('http://127.0.0.1:8000/#/holdings'); await p.waitForSelector('[data-hook=holdings-add]'); await p.waitForTimeout(500); await p.screenshot({ path: `out/${name}-1-empty.jpg`, type: 'jpeg', quality: 72 });
  await p.evaluate(r => localStorage.setItem('tw-stock-radar.doc.holdings/main', JSON.stringify({ v: 1, discount: 60, look: false, rows: r })), rows);
  await p.reload(); await p.waitForSelector('[data-hook=hd-pos]'); await p.waitForTimeout(600); await p.screenshot({ path: `out/${name}-2-before.jpg`, type: 'jpeg', quality: 72 });
  await p.click('[data-hook=holdings-add]'); await p.fill('[name=d]', '2026-12-22'); await p.fill('[name=code]', '2330'); await p.fill('[name=qty]', '100'); await p.fill('[name=px]', '2150'); await p.waitForTimeout(900); await p.screenshot({ path: `out/${name}-3-form.jpg`, type: 'jpeg', quality: 72 }); await p.click('[data-hook=dialog-cancel]');
  await p.click('[data-hook=holdings-long]'); await p.click('[data-hook=dialog-ok]');
  await p.waitForSelector('[data-hook=hd-me], [data-hook=holdings-bad]', { timeout: 90000 }); await p.waitForTimeout(1500); await tall('4-full'); await p.click('[data-hook=hd-log] [data-hook=hd-edit] >> nth=0'); await p.waitForTimeout(400); await p.screenshot({ path: `out/${name}-6-edit.jpg`, type: 'jpeg', quality: 72 }); await p.click('[data-hook=dialog-cancel]');
  writeFileSync(`out/${name}.txt`, await p.innerText('#view-holdings') + '\n\nERR ' + JSON.stringify(err));
  if (!mobile) { await p.goto('http://127.0.0.1:8000/#/chart/2330'); await p.waitForTimeout(2500); await p.screenshot({ path: `out/${name}-5-chart.jpg`, type: 'jpeg', quality: 72 }); }
  await c.close();
}
await b.close();
