import { chromium } from 'playwright';
const b = await chromium.launch(), url = process.argv[2];
const history = () => { const results = []; let p = 60, s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5; for (let t = Date.UTC(2024, 11, 26, 5); results.length < 500; t += 864e5) { const d = new Date(t).getUTCDay(); if (d === 0 || d === 6) continue; const o = p * (1 + rnd() * 0.01); p = p * (1 + rnd() * 0.05 + 0.0015); results.push({ t, o, h: Math.max(o, p) * 1.01, l: Math.min(o, p) * 0.99, c: p, v: 2e8 * (1 + rnd()) }); } return { results }; };
async function shot(name, opt, hash, act, full) {
  const p = await (await b.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...opt })).newPage();
  p.on('pageerror', e => console.log('PAGEERROR', name, e.message));
  await p.route('https://api.massive.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(history()) }));
  await p.goto(url + hash); await p.waitForSelector('[data-hook="us-canvas"] canvas', { timeout: 15000 });
  await p.waitForTimeout(600); if (act) { await act(p); await p.waitForTimeout(800); }
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const jpg = (await p.screenshot({ type: 'jpeg', quality: 80, fullPage: !!full })).toString('base64');
  console.log(`SHOT ${name} overflow=${wide} ${jpg.length}`);
  for (let i = 0; i < jpg.length; i += 4000) console.log(`B64 ${name} ${jpg.slice(i, i + 4000)}`);
}
const h = (p, k) => p.locator(`[data-hook="${k}"]`);
const key = async p => { await h(p, 'own-key').fill('MADE_UP_KEY_12345'); await h(p, 'own-key-ok').click(); await h(p, 'own-get').click(); await h(p, 'ut-run').click(); await h(p, 'ut-return').waitFor(); };
const desk = { viewport: { width: 1440, height: 900 } }, phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
await shot('04', desk, '#/us/IRE', p => h(p, 'us-tf-day').count().then(n => n && h(p, 'us-tf-day').click()));
await shot('05', desk, '#/us/NVDA', key, true);
await shot('06', phone, '#/us/NVDA', key, true);
await shot('07', desk, '#/us/NVDA', async p => { await h(p, 'own-file').setInputFiles({ name: '我的股價.csv', mimeType: 'text/csv', buffer: Buffer.from('when,first,top,bottom,last,shares\n02/01/2026,180,184,179,183,1000\n03/01/2026,183,186,181,185,1200\n') }); });
await shot('08', phone, '#/us/NVDA', null, true);
await b.close();
