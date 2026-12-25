import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = '/tmp/shots'; mkdirSync(OUT, { recursive: true });
const serve = (port, SITE) => spawn('node', ['server.mjs'], { env: { ...process.env, PORT: port, SITE, DATA: '../../site/data' }, stdio: 'inherit' });
const kids = [serve(4181, '../../site'), serve(4182, '/tmp/main/site')];
await new Promise(r => setTimeout(r, 1500));
const P = { overview: '#/', chart: '#/chart/2330', screener: '#/screener', chips: '#/chips', alerts: '#/alerts', strategy: '#/strategy', shared: '#/strategy/public', paper: '#/paper', heatmap: '#/heatmap', breadth: '#/breadth', calendar: '#/calendar',
  news: '#/news', recap: '#/recap', fund: '#/fund/2330', season: '#/season/2330', us: '#/us', about: '#/about', account: '#/account', mail: '#/mail' };
const S = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const b = await chromium.launch(); const report = {};
const han = () => { const out = []; const w = document.createTreeWalker(document.body, 4); for (let n = w.nextNode(); n; n = w.nextNode()) if (/[\u3400-\u9fff]/.test(n.data) && !n.parentElement.closest('[lang="zh-Hant"],script,style')) out.push(n.data.trim().slice(0, 60)); return [...new Set(out)].slice(0, 40); };
const clipped = () => [...document.querySelectorAll('main *, header *, footer *')].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && e.innerText).map(e => `${e.tagName}.${e.className} ${getComputedStyle(e).overflowX} ${e.scrollWidth}/${e.clientWidth}: ${e.innerText.slice(0, 60).replace(/\n/g, ' ')}`).slice(0, 25);
for (const [size, opt] of Object.entries(S)) for (const [who, url] of [['en', 'http://127.0.0.1:4181/en/'], ['zh', 'http://127.0.0.1:4181/'], ['main', 'http://127.0.0.1:4182/']]) {
  const c = await b.newContext({ ...opt, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
  await c.route(u => u.hostname !== '127.0.0.1' && u.protocol.startsWith('http'), r => r.abort());
  for (const [name, hash] of Object.entries(P)) {
    const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(url + hash); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(700);
    if (who === 'en') report[`${size}/${name}`] = { errs, han: await p.evaluate(han), clipped: await p.evaluate(clipped), wide: await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) };
    if (who !== 'main') await p.screenshot({ path: `${OUT}/${who}-${size}-${name}.jpg`, type: 'jpeg', quality: 82 });
    if (who === 'en') { await p.setViewportSize({ width: opt.viewport.width, height: size === 'phone' ? 2600 : 2200 }); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/tall-${size}-${name}.jpg`, type: 'jpeg', quality: 70, scale: 'css' }); }
    else (report[`same/${size}/${name}`] ||= {})[who] = [await p.locator('main').innerText(), (await p.locator('main').screenshot()).toString('base64')];
    await p.close();
  }
  await c.close();
}
for (const [k, v] of Object.entries(report)) if (k.startsWith('same/')) report[k] = { text: v.zh[0] === v.main[0], pixels: v.zh[1] === v.main[1] };
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
await b.close(); kids.forEach(k => k.kill());
