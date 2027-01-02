// 裝成 App、沒有網路也能看 (offline/sw.js)。重點是不能害人卡在舊版：每次發佈都換得到新的、新舊檔案不混、出事能全部關掉。
// 每個測試自己開一個小伺服器，才能在測試中間「發佈新版」和「斷線」。
import { test, expect, hook, go, isEnglish, FM_TOKEN, USER } from './helpers.mjs';
import { chinese } from './chinese.mjs';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SITE = fileURLToPath(new URL('../../site/', import.meta.url)), DATA = fileURLToPath(new URL('./.data/', import.meta.url)), OFFJS = fileURLToPath(new URL('../../offline/off.js', import.meta.url));
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const home = () => (isEnglish() ? 'en/' : ''), read = p => readFileSync(p.startsWith('data/') ? path.join(DATA, p.slice(5)) : path.join(SITE, p));
const print = b => createHash('sha256').update(b).digest('hex').slice(0, 32);

/** 一個可以發佈新版、可以斷線的網站 */
class Site {
  down = false; changed = new Map(); asked = [];
  async start() {
    this.server = http.createServer(async (req, res) => {
      if (this.down) { req.socket.destroy(); return; }
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1); if (!p || p.endsWith('/')) p += 'index.html';
      this.asked.push(p);
      try {
        const body = this.changed.get(p) ?? await promisify(readFile)(p.startsWith('data/') ? path.join(DATA, p.slice(5)) : path.join(SITE, p));
        res.writeHead(200, { 'Content-Type': TYPE[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); res.end(body);      // GitHub Pages 也是 600 秒
      } catch { res.writeHead(404); res.end(); }
    });
    await new Promise(ok => { this.server.listen(0, '127.0.0.1', ok); });
    this.url = `http://127.0.0.1:${this.server.address().port}/${home()}`;
    this.v = JSON.parse(read('version.json')).v;
    return this;
  }
  /** 發佈新版：edits 是 { 檔名: 新內容 }。lie：名單寫的是新的，檔案卻還是舊的（剛發佈那幾秒） */
  publish(v, edits = {}, { lie = false } = {}) {
    const at = Math.max(Math.floor(Date.now() / 1000), (this.at || 0)) + 10, src = String(read(`${home()}sw.js`)), line = src.match(/^const BUILD = (.*);$/m), b = JSON.parse(line[1]);
    for (const [p, text] of Object.entries(edits)) {
      if (!lie) this.changed.set(p, Buffer.from(text));
      for (const f of [...b.shell, ...b.data]) if (f[0] === p) { f[1] = print(text); f[2] = Buffer.byteLength(text); }
    }
    Object.assign(b, { v, at }); this.v = v; this.at = at;
    this.changed.set(`${home()}sw.js`, src.replace(line[0], () => `const BUILD = ${JSON.stringify(b)};`));
    this.changed.set('version.json', JSON.stringify({ v, at, on: true }));
  }
  off() {
    this.changed.set(`${home()}sw.js`, readFileSync(OFFJS, 'utf8').replace('const BUILD = null;', `const BUILD = ${JSON.stringify({ lang: isEnglish() ? 'en' : 'zh' })};`));
    this.changed.set('version.json', JSON.stringify({ v: 'off', at: 9e9, on: false }));
  }
  stop() { this.server.closeAllConnections(); this.server.close(); }
}
let site;
test.beforeEach(async () => { site = await new Site().start(); });
test.afterEach(() => site.stop());

const bar = page => hook(page, 'net-bar'), dated = page => expect(hook(page, 'data-date')).toContainText('2026-12-23');
const visit = async (page, hash = '#/') => { await page.goto('about:blank'); await page.goto(site.url + hash); await dated(page); };
/** 這一頁的程式是哪裡來的：存著的哪一版，或 'net' */
const from = page => page.evaluate(() => document.querySelector('script[type=module]').getAttribute('src').match(/^_v\/([^/]+)\//)?.[1] || 'net');
/** 等背景程式把 v 這一版存好、開始工作 */
const saved = (page, v) => expect.poll(() => page.evaluate(async () => {
  const to = (await navigator.serviceWorker.getRegistration('./'))?.active; if (!to) return null;
  return new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = e => ok(e.data.ready && e.data.v); setTimeout(() => ok(null), 2000); to.postMessage({ ask: 'status' }, [c.port2]); });
}), { timeout: 20000 }).toBe(v);
const about = mark => String(read(`${home()}js/ui/aboutView.js`)).replace("root.innerHTML = `", `root.dataset.mark = '${mark}'; root.innerHTML = \``);
const mark = page => page.evaluate(() => document.getElementById('view-about').dataset.mark);

test('沒有網路：打得開，寫明是哪一天，看過的線圖和選股都在 @phone', async ({ page }) => {
  test.setTimeout(60000);
  await visit(page); await saved(page, site.v);
  await expect(bar(page)).toBeHidden();
  await visit(page, '#/chart/1103');
  expect(await from(page), '第二次打開就用存好的').toBe(site.v);
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '1103');
  await visit(page, '#/about/app');
  await expect(hook(page, 'app-kept')).toHaveAttribute('data-state', 'ready');
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(2);
  await expect.poll(() => page.evaluate(async lang => (await (await caches.open(`tradeniu-${lang}-seen`)).keys()).filter(r => /\/(2330|1103)\.json$/.test(r.url)).length, isEnglish() ? 'en' : 'zh'), '自選的先存好').toBe(2);

  await page.evaluate(() => localStorage.setItem('tw-stock-radar.conditions', '[{"field":"chg_pct","op":">","value":0}]'));

  site.down = true;
  await visit(page, '#/screener');
  await expect(bar(page)).toHaveAttribute('data-state', 'offline');
  await expect(hook(page, 'net-date')).toHaveText('2026-12-23');
  expect(Number(await hook(page, 'screen-count').getAttribute('data-n'))).toBeGreaterThan(0);
  if (isEnglish()) expect(await chinese(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), '整頁不能左右捲動').toBeLessThanOrEqual(page.viewportSize().width);
  for (const code of ['1103', '2330']) { await go(page, `#/chart/${code}`); await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', code); }
  await go(page, '#/chart/1105');                          // 沒看過的：說清楚，不是壞掉
  await expect(hook(page, 'chart-cell')).toContainText(isEnglish() ? 'no connection' : '沒有網路');
  await go(page, '#/recap'); await expect(hook(page, 'recap-unusual').first()).toBeVisible();
  await go(page, '#/today'); await expect(hook(page, 'today-row').first()).toBeVisible();
  await go(page, '#/paper'); await hook(page, 'page-paper').locator('[data-hook="run-backtest"]').click();       // 回測要下載全部歷史：說清楚，不要一直轉
  await expect(hook(page, 'page-paper')).toContainText(isEnglish() ? 'Check your connection' : '請檢查網路');

  site.down = false;
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(bar(page)).toHaveAttribute('data-state', 'back');
  await hook(page, 'net-reload').click();
  await expect(bar(page)).toBeHidden(); await dated(page);
});

test('存起來的只有網站自己的檔案，登入和 token 都不在裡面', async ({ page }) => {
  page.cloud.addUser(USER.email, USER.password);
  await page.addInitScript(t => { if (origin !== 'null') localStorage.setItem('private.finmind-token', t); }, FM_TOKEN);
  await visit(page, '#/account');
  const f = hook(page, 'form-login');
  await f.locator('[name=email]').fill(USER.email); await f.locator('[name=password]').fill(USER.password); await f.locator('[name=password]').press('Enter');
  await expect(hook(page, 'account-email')).toHaveText(USER.email);
  await saved(page, site.v);
  await page.goto(`${site.url}?ref=secret-in-url#/chart/2330`); await dated(page);
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  const all = await page.evaluate(async () => {
    const out = [], session = Object.keys(localStorage).filter(k => /^sb-|supabase/.test(k)).map(k => localStorage.getItem(k));
    for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) out.push([r.url, await (await c.match(r)).text()]); }
    return { out, tokens: session.map(s => { try { return JSON.parse(s).access_token; } catch { return s; } }).filter(Boolean) };
  });
  expect(all.out.length).toBeGreaterThan(100); expect(all.tokens.length).toBeGreaterThan(0);
  for (const [url] of all.out) expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/(en\/)?(_files\/[0-9a-f]{32}|_versions\/\w+|data\/(daily|us|recap)\/[\w./-]+\.json)$/);
  for (const secret of [FM_TOKEN, USER.email, USER.password, 'secret-in-url', ...all.tokens]) expect(all.out.filter(([u, t]) => u.includes(secret) || t.includes(secret)).map(x => x[0]), secret.slice(0, 12)).toEqual([]);
  // 會員沒有網路時：說帳號裡的東西看不到
  site.down = true; await page.route('**/auth/v1/**', r => r.abort()); await page.route('**/rest/v1/**', r => r.abort());
  await visit(page, '#/today');
  await expect(hook(page, 'net-member')).toBeVisible();
});

test('發佈新版：下一次打開就是新的，開著的舊分頁不會混到新檔案', async ({ page, context }) => {
  test.setTimeout(60000);
  const first = site.v, file = `${home()}js/ui/aboutView.js`;
  await visit(page); await saved(page, first); await visit(page);
  expect(await from(page)).toBe(first);
  const tab = await context.newPage(); await tab.route(u => u.hostname !== '127.0.0.1', r => r.abort());
  await tab.goto(site.url); await dated(tab);

  site.publish('second', { [file]: about('second') });
  await visit(page, '#/about');
  expect(await mark(page), '有網路時第一次打開就要是新版').toBe('second');
  await saved(page, 'second');
  await visit(page, '#/about');
  expect([await from(page), await mark(page)]).toEqual(['second', 'second']);

  site.asked = [];
  await go(tab, '#/strategy'); await expect(hook(tab, 'page-strategy').locator('[data-hook]').first()).toBeVisible();      // 舊分頁到這時才要下載策略頁
  expect(await from(tab)).toBe(first); expect(site.asked.filter(p => /js\/.*\.js$/.test(p)), '用的是存著的那一版，不是網站上的新檔案').toEqual([]);

  // 剛發佈那幾秒：名單是新的、檔案還是舊的。不能存成一版，網站照樣從網路開
  site.publish('third', { [file]: about('third') }, { lie: true });
  await visit(page, '#/about'); expect(await from(page)).toBe('net');
  await page.waitForTimeout(1000); await saved(page, 'second');
  site.publish('third', { [file]: about('third') });
  await visit(page, '#/about'); expect(await mark(page)).toBe('third'); await saved(page, 'third');

  // 裝成 App 的人常常不會關掉，切回來時說有新的
  await visit(page);
  site.publish('fourth');
  await page.clock.setFixedTime(new Date('2026-12-23T21:00:00+08:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(bar(page)).toHaveAttribute('data-state', 'fresh');
});

test('存著的版本壞了：自己改從網路打開，不會空白', async ({ page }) => {
  await visit(page); await saved(page, site.v);
  const bad = print(read(`${home()}js/recap.js`));
  await page.evaluate(async ([lang, sha]) => { const c = await caches.open(`tradeniu-${lang}-files`); await c.put(new URL(`_files/${sha}`, document.baseURI).href, new Response('', { status: 500 })); }, [isEnglish() ? 'en' : 'zh', bad]);
  await visit(page, '#/chart/2330');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  expect(await from(page)).toBe('net');
  await expect(hook(page, 'boot-note')).toBeHidden();
});

test('全部關掉：下一次打開就清乾淨，網站照常；自己關掉也可以', async ({ page }) => {
  const left = () => page.evaluate(async () => [(await navigator.serviceWorker.getRegistrations()).length, (await caches.keys()).length]);
  await visit(page); await saved(page, site.v);
  await visit(page, '#/about/app');
  await hook(page, 'app-off').click();
  await expect(hook(page, 'app-kept')).toHaveAttribute('data-state', 'off');
  expect((await left())[1]).toBe(0);
  await hook(page, 'app-on').click();                      // 馬上反悔也可以
  await expect(hook(page, 'app-kept')).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  await hook(page, 'app-off').click();
  await expect(hook(page, 'app-kept')).toHaveAttribute('data-state', 'off');
  await expect.poll(async () => (await left())[1]).toBe(0);
  await visit(page); await page.waitForTimeout(800); expect(await left(), '關掉就不會自己再存').toEqual([0, 0]);
  await visit(page, '#/about/app'); await hook(page, 'app-on').click();
  await expect(hook(page, 'app-kept')).toHaveAttribute('data-state', 'ready', { timeout: 20000 });

  site.off();
  await visit(page); await expect.poll(left).toEqual([0, 0]);
  site.asked = [];
  await visit(page, '#/chart/2330');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '2330');
  await page.waitForTimeout(800);
  expect(site.asked.filter(p => p.endsWith('index.html')), '不能一直重新打開').toHaveLength(1);
  expect(await left()).toEqual([0, 0]);
});

test('安裝：不會自己跳出來，說明先寫這台裝置的', async ({ page }) => {
  await visit(page, '#/about/app');
  await expect(hook(page, 'app-steps')).toHaveAttribute('data-device', 'computer');
  const stopped = await page.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.asked = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); dispatchEvent(e); return e.defaultPrevented; });
  expect(stopped).toBe(true);
  await hook(page, 'app-install').click();
  expect(await page.evaluate(() => window.asked)).toBe(true);
  const m = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]').href, d = await (await fetch(l)).json(); return { start: new URL(d.start_url, l).href, icons: await Promise.all(d.icons.map(async i => (await fetch(new URL(i.src, l))).status)) }; });
  expect(m.start).toBe(`${site.url}#/today`); expect(m.icons).toEqual([200, 200, 200]);
});
