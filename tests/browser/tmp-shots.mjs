import { chromium, devices } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const br = await chromium.launch(), D = '2025-06-12';
const kinds = { desktop: { viewport: { width: 1360, height: 900 } }, phone: { ...devices['Pixel 7'] } };
const h = (p, k) => p.locator(`[data-hook="${k}"]`).first();
async function near(page, day) {              // 移到那一天，放大
  const c = await h(page, 'chart-canvas').boundingBox(), y = c.y + 120;
  const text = async x => { await page.mouse.move(x, y); await page.waitForTimeout(60); return (await page.locator('[data-hook="chart-cell"]').first().innerText()).match(/20\d\d[-/]\d\d[-/]\d\d/)?.[0]?.replaceAll('/', '-') || ''; };
  const seek = async () => { let a = c.x + 2, b = c.x + c.width - 70; for (let i = 0; i < 14; i++) { const m = (a + b) / 2, t = await text(m); if (!t) return null; if (t === day) return m; if (t < day) a = m; else b = m; } return (a + b) / 2; };
  let x = await seek(); console.log('seek', x);
  for (let i = 0; i < 12 && x; i++) { await page.mouse.move(x, y); await page.mouse.wheel(0, -240); await page.waitForTimeout(120); }
  x = await seek(); console.log('found', x, x && await text(x));
  return x;
}
for (const [name, opt] of Object.entries(kinds)) for (const [port, what] of [[8001, 'before'], [8002, 'after']]) {
  const ctx = await br.newContext({ ...opt, locale: 'zh-TW', timezoneId: 'Asia/Taipei', acceptDownloads: true }), page = await ctx.newPage();
  page.on('pageerror', e => console.log('ERR', e.message));
  try {
    await page.goto(`http://localhost:${port}/#/chart/2105`);
    await page.locator('[data-hook="history-note"][data-state="on"]').waitFor({ timeout: 90000 });
    await page.waitForTimeout(3000);
    const csv = async tag => { await h(page, 'open-export').click(); const [d] = await Promise.all([page.waitForEvent('download'), h(page, 'export-csv').click()]); const f = `shots/${name}-${tag}.csv`; await d.saveAs(f); const t = readFileSync(f, 'utf8').split('\n'); const i = t.findIndex(r => r.startsWith(D)); console.log(name, tag, t.length, t[1], '\n' + t.slice(i - 3, i + 3).join('\n'), '\n' + t.slice(-3).join('\n')); await page.keyboard.press('Escape'); };
    const cell = h(page, 'chart-cell');
    if (port === 8002) { console.log(name, 'events', await cell.getAttribute('data-events'), 'bars', await cell.getAttribute('data-bars')); await csv('raw'); await h(page, 'toggle-adj').click(); await page.waitForTimeout(6000); console.log(name, 'adj', await cell.getAttribute('data-adj'), 'bars', await cell.getAttribute('data-bars')); await csv('adj'); await page.screenshot({ path: `shots/${name}-after-today.png` }); }
    await h(page, 'span-3y').click(); await page.waitForTimeout(800);
    await near(page, D); await page.waitForTimeout(400);
    await page.screenshot({ path: `shots/${name}-${what}.png` });
    if (port === 8002) { await h(page, 'toggle-adj').click(); await page.waitForTimeout(900); await page.screenshot({ path: `shots/${name}-marks-only.png` }); }
  } catch (e) { console.log('FAIL', name, what, e.message.slice(0, 600)); await page.screenshot({ path: `shots/${name}-${what}-fail.png` }); }
  await ctx.close();
}
await br.close();
