import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
const OUT = '/tmp/shots'; mkdirSync(OUT, { recursive: true });
const serve = (port, SITE) => spawn('node', ['server.mjs'], { env: { ...process.env, PORT: port, SITE, DATA: '../../site/data' }, stdio: 'inherit' });
const kids = [serve(4181, '../../site'), serve(4182, '/tmp/main/site')];
await new Promise(r => setTimeout(r, 1500));
const P = { overview: '#/', chart: '#/chart/2330', screener: '#/screener', chips: '#/chips', alerts: '#/alerts', strategy: '#/strategy', shared: '#/strategy/public', paper: '#/paper', heatmap: '#/heatmap', breadth: '#/breadth', calendar: '#/calendar',
  news: '#/news', recap: '#/recap', fund: '#/fund/2330', chartMenu: '#/chart/2330', season: '#/season/2330', us: '#/us', about: '#/about', account: '#/account', mail: '#/mail' };
const S = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const b = await chromium.launch(); const report = {};
const han = () => { const out = []; const w = document.createTreeWalker(document.body, 4); for (let n = w.nextNode(); n; n = w.nextNode()) if (/[\u3400-\u9fff]/.test(n.data) && !n.parentElement.closest('[lang="zh-Hant"],script,style')) out.push(n.data.trim().slice(0, 60)); return [...new Set(out)].slice(0, 40); };
const clipped = () => [...document.querySelectorAll('main *, header *, footer *')].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && e.innerText).map(e => `${e.tagName}.${e.className} ${getComputedStyle(e).overflowX} ${e.scrollWidth}/${e.clientWidth}: ${e.innerText.slice(0, 60).replace(/\n/g, ' ')}`).slice(0, 25);
await Promise.all(Object.entries(S).flatMap(([size, opt]) => [['en', 'http://127.0.0.1:4181/en/'], ['zh', 'http://127.0.0.1:4181/'], ['main', 'http://127.0.0.1:4182/']].map(async ([who, url]) => {
  const c = await b.newContext({ ...opt, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
  await c.route(u => u.hostname !== '127.0.0.1' && u.protocol.startsWith('http'), r => r.abort());
  for (const [name, hash] of Object.entries(P)) {
    const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(url + hash); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(700);
    if (name === 'chartMenu') { await p.locator('[data-hook="open-studies"], .chart-toolbar button:has-text("Indicators")').first().click().catch(() => {}); await p.waitForTimeout(400); }
    if (who === 'en') report[`${size}/${name}`] = { errs, han: await p.evaluate(han), clipped: await p.evaluate(clipped), wide: await p.evaluate(w => document.documentElement.scrollWidth > w ? [document.documentElement.scrollWidth, ...[...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > w + 1 && !e.closest('.tabs, .chart-toolbar, .table-wrap'); }).slice(0, 14).map(e => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)} ${(e.innerText || '').slice(0, 40)}`)] : 0, opt.viewport.width) };
    if (who !== 'main' && true) await p.screenshot({ path: `${OUT}/${who}-${size}-${name}.jpg`, type: 'jpeg', quality: 78 });
    if (who === 'en') { await p.setViewportSize({ width: opt.viewport.width, height: size === 'phone' ? 2600 : 2200 }); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/tall-${size}-${name}.jpg`, type: 'jpeg', quality: 55, scale: 'css' }); }
    else (report[`same/${size}/${name}`] ||= {})[who] = [await p.locator('main').innerText(), (await p.locator('main').screenshot()).toString('base64')];
    await p.close();
  }
  await c.close();
})));
for (const [k, v] of Object.entries(report)) if (k.startsWith('same/')) report[k] = { text: v.zh[0] === v.main[0], pixels: v.zh[1] === v.main[1] };
for (const [k, v] of Object.entries(report)) if (k.startsWith('same/') && !v.pixels) {   // 同時跑太多頁時圖還沒畫完，單獨再比一次
  const [, size, name] = k.split('/'), got = [];
  for (const url of ['http://127.0.0.1:4181/', 'http://127.0.0.1:4182/']) {
    const c = await b.newContext({ ...S[size], locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), p = await c.newPage();
    await c.route(u => u.hostname !== '127.0.0.1' && u.protocol.startsWith('http'), r => r.abort());
    await p.goto(url + P[name]); await p.waitForTimeout(3500); got.push((await p.locator('main').screenshot()).toString('base64')); await c.close();
  }
  v.again = got[0] === got[1];
}
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
await b.close();
// 附件的主機連不到，圖片寫進記錄裡帶走
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (const f of readdirSync(OUT)) { const t = readFileSync(`${OUT}/${f}`).toString('base64'); for (let i = 0; i < t.length; i += 30000) { if (!process.stdout.write(`IMG ${f} ${t.slice(i, i + 30000)}\n`)) await new Promise(r => process.stdout.once('drain', r)); } await sleep(20); }
kids.forEach(k => k.kill());
