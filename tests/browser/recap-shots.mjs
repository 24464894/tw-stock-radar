import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const out = new URL('../../shots/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const srv = spawn('python3', ['-m', 'http.server', '8123', '--directory', new URL('../../site', import.meta.url).pathname], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const b = await chromium.launch();
for (const [name, vp, hash] of [
  ['pc-1224', { width: 1280, height: 2500 }, '#/recap'], ['pc-1211', { width: 1280, height: 2100 }, '#/recap/2026-12-11'], ['pc-top', { width: 1280, height: 860 }, '#/recap'],
  ['ph-1224', { width: 390, height: 4600 }, '#/recap'], ['ph-top', { width: 390, height: 844 }, '#/recap'], ['ph-1120', { width: 390, height: 1700 }, '#/recap/2026-11-20'],
  ['pc-home', { width: 1280, height: 700 }, '#/'], ['ph-home', { width: 390, height: 844 }, '#/'], ['pc-1024', { width: 1024, height: 1400 }, '#/recap/2026-12-16']]) {
  const phone = vp.width < 500, c = await b.newContext({ viewport: vp, deviceScaleFactor: phone ? 2 : 1.25, isMobile: phone, hasTouch: phone, locale: 'zh-TW' }), p = await c.newPage();
  p.on('pageerror', e => console.log(name, 'ERR', e.message));
  await p.goto(`http://127.0.0.1:8123/${hash}`); await p.waitForTimeout(1500);
  const s = await p.evaluate(() => { const v = [...document.querySelectorAll('.view')].find(x => !x.hidden); return [v.scrollHeight, v.clientHeight, document.documentElement.scrollWidth - innerWidth, v.scrollWidth - v.clientWidth]; });
  console.log(name, s);
  await p.screenshot({ path: `${out}${name}.png` }); await c.close();
}
await b.close(); srv.kill();
// 2
