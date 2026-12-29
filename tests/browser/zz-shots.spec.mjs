// 暫時：截圖用，看完就刪
import { test, hook, go, finmind, ADMIN, USER } from './helpers.mjs';
const P = () => test.info().project.name, SIDE = process.env.SIDE || 'new';
const HD = { 'tw-stock-radar.doc.holdings/main': { v: 1, discount: 60, rows: [{ id: 'a', k: 'b', d: '2026-09-01', code: '2330', qty: 1000, px: 1200, fee: 1026 }, { id: 'b', k: 'b', d: '2026-10-05', code: '2105', qty: 3000, px: 40, fee: 102 }, { id: 'c', k: 'b', d: '2026-11-02', code: '6488', qty: 1000, px: 300, fee: 256 }] } };
const WL = { 'tw-stock-radar.watchlist': ['2330', '2317', '2105', '6488', '0050', 'NVDA', 'AAPL'] };
const store = (page, s) => page.addInitScript(x => { if (origin === 'null' || sessionStorage.getItem('sd')) return; sessionStorage.setItem('sd', '1'); for (const [k, v] of Object.entries(x)) localStorage.setItem(k, JSON.stringify(v)); }, s);
const shot = async (page, n, wait = 900) => { await page.waitForTimeout(wait); await page.screenshot({ path: `shots/${SIDE}-${P()}-${n}.png` }); };
const tall = async (page, n, h = 2600) => { const v = page.viewportSize(); await page.setViewportSize({ width: v.width, height: h }); await shot(page, `${n}-tall`); await page.setViewportSize(v); };
/** 字被切掉、對比不夠的地方，印出來看 */
const audit = (page, n) => page.evaluate(() => {
  const rgb = s => (s.match(/[\d.]+/g) || []).map(Number), out = { cut: [], dim: [], over: [] }, seen = new Set();
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const back = el => { const st = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor), a = c[3] ?? 1; if (a > 0) st.push([c, a]); if (a >= 1) break; } let b = [5, 6, 7]; for (const [c, a] of st.reverse()) b = b.map((v, i) => v * (1 - a) + c[i] * a); return b; };
  const id = e => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').join('.')}`;
  for (const e of document.querySelectorAll('body *')) {
    if (!e.checkVisibility?.() || e.closest('canvas,svg')) continue;
    const t = [...e.childNodes].filter(x => x.nodeType === 3).map(x => x.data.trim()).join(' ').trim(); if (!t) continue;
    const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (!r.width || parseFloat(s.fontSize) === 0) continue;
    const key = id(e) + '|' + s.color; 
    if (e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(s.overflowX) && e.clientWidth) { const k = 'c' + id(e) + t; if (!seen.has(k)) { seen.add(k); out.cut.push(`${id(e)}「${t.slice(0, 24)}」`); } }
    const b = back(e); if (b && !seen.has(key)) { seen.add(key); let f = rgb(s.color); const a = (f[3] ?? 1); f = f.slice(0, 3).map((v, i) => v * a + b[i] * (1 - a)); const [x, y] = [lum(f), lum(b)].sort((p, q) => q - p), k = (x + .05) / (y + .05); if (k < 4.3) out.dim.push(`${k.toFixed(1)} ${id(e)}「${t.slice(0, 14)}」`); }
  }
  for (const k in out) out[k] = out[k].slice(0, 12); return out;
}).then(o => console.log(`AUDIT ${SIDE} ${P()} ${n} ${JSON.stringify(o)}`)).catch(e => console.log('AUDIT-ERR', n, e.message.slice(0, 200)));
const step = async (n, f) => { try { await f(); } catch (e) { console.log(`STEP-FAIL ${SIDE} ${P()} ${n} ${e.message.split('\n')[0]}`); } };
const near = { timeout: 6000 };
test.beforeEach(async ({ page }) => { test.setTimeout(240000); await page.clock.setFixedTime(new Date('2026-12-29T23:59:00+08:00')); page.setDefaultTimeout(8000); });

const PAGES = [['overview', '#/'], ['recap', '#/recap'], ['heatmap', '#/heatmap'], ['breadth', '#/breadth'], ['calendar', '#/calendar'], ['news', '#/news'], ['fund', '#/fund/2330'], ['season', '#/season/2330'], ['screener', '#/screener'], ['chips', '#/chips'], ['alerts', '#/alerts'], ['strategy', '#/strategy'], ['shared', '#/strategy/public'], ['paper', '#/paper'], ['paper-manual', '#/paper/manual'], ['us', '#/us/NVDA'], ['about', '#/about'], ['account', '#/account'], ['holdings', '#/holdings'], ['mail', '#/mail-on']];
test('頁面 @phone', async ({ page }) => {
  await store(page, { ...HD, ...WL });
  await page.goto('#/'); await hook(page, 'rank-row').first().waitFor();
  for (const [n, h] of PAGES) await step(n, async () => { await go(page, h); await shot(page, n, 1300); await audit(page, n); if (!['heatmap', 'breadth'].includes(n)) await tall(page, n); });
});
test('個股 @phone', async ({ page, isMobile }) => {
  await store(page, WL);
  await page.goto('#/chart/2330'); await hook(page, 'chart-canvas').first().waitFor();
  await shot(page, 'chart', 1800); await audit(page, 'chart'); await tall(page, 'chart', 3200);
  await step('adj', async () => { await go(page, '#/chart/2105'); await page.waitForTimeout(900); await hook(page, 'toggle-adj').click(); await shot(page, 'chart-adj'); await hook(page, 'toggle-adj').click(); });
  await step('studies', async () => { await hook(page, 'open-studies').click(); await shot(page, 'chart-studies'); await audit(page, 'chart-studies'); await page.keyboard.press('Escape'); });
  await step('token', async () => { await go(page, '#/chart/2330'); await page.waitForTimeout(700); await hook(page, 'long-open').click(); await shot(page, 'token-dialog'); await audit(page, 'token-dialog'); await page.keyboard.press('Escape'); });
  await step('alert', async () => { await hook(page, 'open-alert').click(); await shot(page, 'alert-dialog'); await page.keyboard.press('Escape'); });
  await step('search', async () => { await hook(page, 'search-input').fill('23'); await shot(page, 'search', 600); await audit(page, 'search'); await hook(page, 'search-input').fill(''); await page.keyboard.press('Escape'); });
  await step('write', async () => { await go(page, '#/chart/2330?ind=new'); await shot(page, 'write', 4000); await audit(page, 'write'); if (isMobile) await tall(page, 'write', 2400); });
});
test('個股：下單和多張圖', async ({ page }) => {
  await store(page, WL);
  await page.goto('#/chart/2330'); await hook(page, 'chart-canvas').first().waitFor();
  if (SIDE === 'new') { await step('trade', async () => { await hook(page, 'quick-start').click(); await hook(page, 'quick-form').waitFor(near); await page.locator('#trade [data-part="50"]').click(); await shot(page, 'trade'); await hook(page, 'quick-type-limit').click(); await hook(page, 'quick-send').click(); await shot(page, 'trade-sent'); await audit(page, 'trade'); });
    for (const t of ['value', 'up', 'down']) await step(t, async () => { await hook(page, `list-${t}`).click(); await shot(page, `list-${t}`, 400); }); await hook(page, 'list-watch').click(); }
  for (const w of [1920, 1366, 1280, 1100, 1024, 820]) await step(`w${w}`, async () => { await page.setViewportSize({ width: w, height: w > 1500 ? 1000 : 768 }); await go(page, '#/chart/2330'); await shot(page, `chart-w${w}`); await go(page, '#/'); await shot(page, `overview-w${w}`); });
});
test('登入：管理頁 @phone', async ({ page }) => {
  await page.goto('#/account');
  page.cloud.addUser(ADMIN.email, ADMIN.password, { role: 'admin' }); page.cloud.addUser(USER.email, USER.password, {});
  const f = hook(page, 'form-login'); await f.locator('[name=email]').fill(ADMIN.email); await f.locator('[name=password]').fill(ADMIN.password); await f.locator('[name=password]').press('Enter');
  await hook(page, 'account-email').waitFor(); await shot(page, 'signed-account'); await audit(page, 'signed-account'); await tall(page, 'signed-account', 1800);
  await go(page, '#/admin'); await shot(page, 'admin', 1500); await audit(page, 'admin'); await tall(page, 'admin');
  await go(page, '#/admin/map'); await shot(page, 'admin-map', 1500); await audit(page, 'admin-map');
  await step('map', async () => { await hook(page, 'map-feature', '[data-id="watch"]').locator('button').first().click(); await shot(page, 'admin-map-picked'); await tall(page, 'admin-map-picked', 3000); });
});
test('接上 token、結果 @phone', async ({ page }) => {
  await store(page, { ...WL, ...HD }); await finmind(page, '2330');
  await page.goto('#/chart/2330'); await hook(page, 'chart-canvas').first().waitFor(); await shot(page, 'long-chart', 3500); await tall(page, 'long-chart', 3200);
  await step('fund', async () => { await go(page, '#/fund/2330'); await shot(page, 'long-fund', 2500); await tall(page, 'long-fund', 3000); });
  await step('season', async () => { await go(page, '#/season/2330'); await shot(page, 'long-season', 2500); await audit(page, 'long-season'); });
  await step('hold', async () => { await go(page, '#/holdings'); await tall(page, 'long-holdings', 2200); });
  await step('us', async () => { await go(page, '#/us/NVDA'); await tall(page, 'long-us', 2200); });
  await step('bt', async () => { await go(page, '#/strategy'); await hook(page, 'set-universe').selectOption('single'); await hook(page, 'run-backtest').click(); await hook(page, 'bt-result').waitFor({ timeout: 25000 }); await tall(page, 'bt', 3000); await audit(page, 'bt'); });
  await step('screen', async () => { await go(page, '#/screener'); await hook(page, 'quick-eps_ytd').fill('5'); await hook(page, 'quick-run').click(); await hook(page, 'screen-row').first().waitFor(near); await shot(page, 'screen-result'); await tall(page, 'screen-result', 1800); await audit(page, 'screen-result'); });
});
