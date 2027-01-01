import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const srv = spawn('python3', ['-m', 'http.server', '8123', '--directory', '../../site'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const b = await chromium.launch(), B = 'http://127.0.0.1:8123/';
const out = (n, buf) => console.log(`IMG ${n} ${buf.toString('base64')}`);
try {
  for (const [n, url, vp, more] of [['zh-pc', '', { width: 1904, height: 900 }], ['en-pc', 'en/', { width: 1440, height: 900 }], ['zh-phone', '', { width: 390, height: 700 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }], ['en-phone', 'en/#/chart/2330', { width: 390, height: 700 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
    const c = await b.newContext({ viewport: vp, locale: 'zh-TW', ...more }), p = await c.newPage();
    p.on('console', m => m.type() === 'error' && console.log('ERR', n, m.text())); p.on('pageerror', e => console.log('ERR', n, e.message));
    await p.goto(B + url); await p.waitForSelector('[data-hook="tape-item"]'); await p.waitForTimeout(2500);
    out(n + '.jpg', await p.screenshot({ type: 'jpeg', quality: 75 }));
    if (n === 'zh-pc') {
      for (let i = 0; i < 90; i++) { await p.evaluate(k => { const a = document.querySelector('.tape-track').getAnimations()[0]; a.pause(); a.currentTime = 4000 + k * 1000 / 15; }, i); out(`f${String(i).padStart(3, '0')}.jpg`, await p.screenshot({ type: 'jpeg', quality: 72, clip: { x: 0, y: 0, width: 1280, height: 130 } })); }
    }
    if (n === 'en-pc') {
      const cdp = await c.newCDPSession(p); await cdp.send('Performance.enable');
      const t = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value;
      const meas = async () => { const a = await t(); await p.waitForTimeout(5000); return ((await t() - a) / 5 * 100).toFixed(1); };
      console.log('CPU moving %', await meas()); await p.click('[data-hook="tape-toggle"]'); console.log('CPU paused %', await meas());
    }
    await c.close();
  }
} finally { await b.close(); srv.kill(); }
