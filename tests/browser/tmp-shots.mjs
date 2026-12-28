import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const A = `.wrap.wide{max-width:1320px}.page-fill{max-width:1320px;margin:0 auto}`;
const SUB = ['', 'recap', 'heatmap', 'breadth', 'calendar', 'news'];
const br = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
const box = (p, sel) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width].map(v => Math.round(v * 10) / 10).join(',') + (e.scrollWidth > e.clientWidth ? ` scroll${e.scrollWidth}/${e.clientWidth}` : ''); }, sel);
const jobs = [];
for (const [ver, port] of [['before', 5001], ['after', 5002]]) for (const lang of ['zh', 'en']) for (const [w, h] of [[1920, 950], [1440, 900], [1280, 720], [390, 844], [360, 740]]) jobs.push({ ver, port, lang, w, h });
async function run({ ver, port, lang, w, h }) {
  const phone = w < 500, tag = `${ver}-${lang}-${w}`;
  const ctx = await br.newContext({ viewport: { width: w, height: h }, locale: 'zh-TW', timezoneId: 'Asia/Taipei', isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const page = await ctx.newPage();
  await page.route(u => u.hostname !== '127.0.0.1', r => r.abort());
  const go = async x => { await page.evaluate(v => { location.hash = v; }, x); await page.waitForLoadState('networkidle'); await page.waitForTimeout(350); };
  const shot = n => page.screenshot({ path: `shots/${n}-${tag}.jpg`, type: 'jpeg', quality: 72 });
  await page.goto(`http://127.0.0.1:${port}/${lang === 'en' ? 'en/' : ''}#/`); await page.waitForSelector('nav.subnav'); await page.waitForTimeout(500);
  const out = {};
  for (const s of SUB) {
    await go(`#/${s}`); out[`ov/${s || 'today'}`] = await box(page, 'nav.subnav');
    const want = lang === 'zh' ? [1920, 390].includes(w) && ['recap', 'heatmap', 'breadth'].includes(s) : ver === 'after' && [1440, 390].includes(w) && ['recap', 'heatmap'].includes(s);
    if (want) await shot(s);
    if (ver === 'after' && lang === 'zh' && w === 1920 && ['heatmap', 'breadth'].includes(s)) { const t = await page.addStyleTag({ content: A }); await page.waitForTimeout(400); await page.screenshot({ path: `shots/${s}-narrow1320.jpg`, type: 'jpeg', quality: 72 }); await t.evaluate(e => e.remove()); }
  }
  for (const s of ['strategy', 'strategy/public']) { await go(`#/${s}`); await page.waitForTimeout(500); out[s] = await box(page, '.st nav.seg-tabs'); }
  for (const s of ['paper', 'paper/manual']) { await go(`#/${s}`); await page.waitForTimeout(500); out[s] = await box(page, '.pp-tabs'); }
  await go('#/chips');
  for (const k of await page.$$eval('[data-hook^="chips-tab-"]', l => l.map(e => e.dataset.hook))) { await page.click(`[data-hook="${k}"]`); await page.waitForTimeout(250); out[k] = await box(page, '.toolbar .seg'); }
  for (const s of ['fund/2330', 'season/2330', 'screener', 'alerts', 'us', 'about']) { await go(`#/${s}`); out[s] = await box(page, s === 'us' ? '.us .page-head h2' : '.page-head h2'); }
  await ctx.close();
  console.log(`POS ${tag} ${JSON.stringify(out)}`);
}
const q = [...jobs]; await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) { const j = q.shift(); await run(j).catch(e => console.log('ERR', JSON.stringify(j), e.message)); } }));
await br.close();
