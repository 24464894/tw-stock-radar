import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const b = await chromium.launch(), U = 'http://127.0.0.1:4190/', h = (p, n, m = '') => p.locator(`[data-hook="${n}"]${m}`);
const sizes = { 電腦: { viewport: { width: 1440, height: 900 } }, 手機: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
for (const [lang, base] of [['中文', U], ['英文', `${U}en/`]]) for (const [size, opt] of Object.entries(sizes)) {
  const c = await b.newContext({ ...opt, reducedMotion: 'reduce', locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), p = await c.newPage(), tag = `${lang}-${size}`;
  p.on('dialog', d => d.accept()); p.on('pageerror', e => console.log(tag, 'ERR', e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load/.test(m.text())) console.log(tag, m.text()); });
  try {
    await p.goto(`${base}#/strategy`); await h(p, 'st-zh').locator('summary').click();
    await h(p, 'st-example').first().click();
    await h(p, 'set-universe').selectOption('all'); await h(p, 'open-tune').click();
    await h(p, 'tune-box').scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    await p.screenshot({ path: `shots/${tag}-1-設定.png` });
    const t = Date.now(); await h(p, 'tune-run').click(); await p.waitForTimeout(6000); await p.screenshot({ path: `shots/${tag}-2-進度.png` }); console.log(tag, await h(p, 'run-busy').innerText());
    await h(p, 'tune-result').waitFor({ timeout: 180000 }); console.log(tag, 'all market', Date.now() - t, 'ms', await h(p, 'tune-result').getAttribute('data-n'));
    await p.setViewportSize({ width: opt.viewport.width, height: 3400 }); await p.mouse.move(5, 5); await p.waitForTimeout(600); await h(p, 'tune-result').screenshot({ path: `shots/${tag}-3-全部上市上櫃.png` }); console.log(await h(p, 'tune-findings').innerText());
    await h(p, 'tune-show', '[data-show="dd"]').click(); await h(p, 'tune-result').screenshot({ path: `shots/${tag}-4-最大回落.png` });
    console.log(tag, 'overflow', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));
    await h(p, 'tune-use').click().catch(() => {}); await p.setViewportSize(opt.viewport); await p.waitForTimeout(600); await p.screenshot({ path: `shots/${tag}-5-放進策略.png` });
    // Pine，單一股票，只換一個數字
    await h(p, 'st-example-pine').first().click(); await h(p, 'set-universe').selectOption('single');
    await h(p, 'tune-pick', '[data-slot="1"]').selectOption('');
    const t2 = Date.now(); await h(p, 'tune-run').click(); await p.locator('.tn-maps.one').waitFor({ timeout: 120000 }); console.log(tag, 'pine', Date.now() - t2, 'ms'); await p.setViewportSize({ width: opt.viewport.width, height: 3400 }); await p.waitForTimeout(600);
    await h(p, 'tune-result').screenshot({ path: `shots/${tag}-6-Pine一個數字.png` });
    await p.setViewportSize(opt.viewport); await h(p, 'st-example-pine').nth(1).click(); await p.waitForTimeout(500); await h(p, 'tune-box').scrollIntoViewIfNeeded(); await p.screenshot({ path: `shots/${tag}-7-沒有可以試的.png` });
  } catch (e) { console.log(tag, 'FAIL', e.message.slice(0, 600)); await p.screenshot({ path: `shots/${tag}-fail.png` }); }
  await c.close();
}
await b.close(); const { readdirSync, readFileSync } = await import('node:fs'); for (const f of readdirSync('shots')) { const d = readFileSync(`shots/${f}`).toString('base64'); for (let i = 0; i < d.length; i += 8000) console.log(`IMG ${encodeURIComponent(f)} ${d.slice(i, i + 8000)}`); } process.exitCode = 0;
