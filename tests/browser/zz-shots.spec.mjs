// 暫時：截圖用，看完就刪
import { test, expect, hook, go, ADMIN } from './helpers.mjs';
const P = () => test.info().project.name;
const on = !process.env.SHOTS;
const ST = 'tw-stock-radar.strategies';
const IND = `//@version=6\nindicator("趨勢線", overlay=true)\nn = input.int(20, "天數", minval=2)\nplot(ta.ema(close, n), "趨勢")\n`;
const row = { id: 'local-a1', name: '趨勢線', source: IND, settings: {}, version: 1, updated_at: '2026-12-20T00:00:00Z', history: [] };
const shot = async (page, n, o = {}) => { await page.waitForTimeout(500); await (o.at || page).screenshot({ path: `shots/${P()}-${n}.png`, ...(o.full && { fullPage: true }), ...(o.clip && { clip: o.clip }) }); };
const seed = page => page.addInitScript(([k, r]) => { if (origin !== 'null' && !localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify([r])); }, [ST, row]);
test.beforeEach(async ({ page }) => { test.skip(on || (P().startsWith('english') && !/英文/.test(test.info().title))); test.setTimeout(90000); await page.clock.setFixedTime(new Date('2026-12-29T23:50:00+08:00')); });

async function admin(page) {
  page.cloud.addUser(ADMIN.email, ADMIN.password, { role: 'admin' });
  await page.goto('#/account'); const f = hook(page, 'form-login');
  await f.locator('[name=email]').fill(ADMIN.email); await f.locator('[name=password]').fill(ADMIN.password); await f.locator('[name=password]').press('Enter');
  await expect(hook(page, 'account-email')).toHaveText(ADMIN.email);
  await go(page, '#/admin/map'); await hook(page, 'site-map').waitFor();
}
test('地圖 @phone', async ({ page }) => {
  if (P() === 'desktop') await page.setViewportSize({ width: 1440, height: 1560 });
  await admin(page); await shot(page, '1-map'); await shot(page, '1-map-full', { at: hook(page, 'site-map') });
  await hook(page, 'map-feature', '[data-id="indicator"]').locator('> button').click();
  await page.evaluate(() => scrollTo(0, 0)); if (P() === 'desktop') await shot(page, '2-map-tall');
  await shot(page, '2-map-picked'); await shot(page, '2-map-picked-full', { at: hook(page, 'site-map') });
});
test.skip('策略 英文 @phone', async ({ page }) => {
  await seed(page); await page.goto('#/strategy');
  await hook(page, 'st-zh').locator('summary').click(); await hook(page, 'st-new').click();
  await shot(page, '3-editor');
  await hook(page, 'st-indicator').click(); await hook(page, 'pick-what').selectOption('my:local-a1');
  await hook(page, 'pick-tune').waitFor(); await hook(page, 'pick-how-only').check(); await shot(page, '4-picker'); await hook(page, 'dialog-ok').click();
  await hook(page, 'st-indicator').click(); await shot(page, '4-picker-kd'); await hook(page, 'dialog-ok').click();
  await hook(page, 'st-indicator').scrollIntoViewIfNeeded(); await shot(page, '5-added');
  await hook(page, 'set-universe').selectOption('single'); await hook(page, 'run-backtest').click();
  await hook(page, 'bt-result').waitFor({ timeout: 40000 }); await hook(page, 'bt-result').scrollIntoViewIfNeeded(); await shot(page, '6-result');
});
test.skip('線圖 @phone', async ({ page }) => {
  await seed(page); await page.goto('#/chart/2330'); await hook(page, 'chart-cell').first().waitFor(); await page.waitForTimeout(1500);
  await hook(page, 'open-studies').click(); await shot(page, '7-studies');
});
test.skip('選單提案 @phone', async ({ page }) => {
  await page.goto('#/strategy'); await hook(page, 'st-source').waitFor();
  const clip = { x: 0, y: 0, width: page.viewportSize().width, height: P() === 'phone' ? 420 : 380 };
  await shot(page, '8-menu-now', { clip });
  await page.evaluate(() => {
    const nav = document.querySelector('.tabs');
    const g = (t, on, items) => `<a class="${on ? 'active' : ''}">${t}${items ? ' ▾' : ''}</a>`;
    nav.innerHTML = g('總覽') + g('個股') + g('找股票', 0, 1) + g('策略', 1, 1) + g('追蹤', 0, 1) + g('美股');
    const a = nav.children[3].getBoundingClientRect(), el = document.createElement('div');
    el.className = 'dropdown'; el.style.cssText = `position:absolute;z-index:99;left:${Math.min(a.left, innerWidth - 250)}px;top:${a.bottom + 8}px;width:236px;padding:6px;display:block;background:var(--surface-2);border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.35)`;
    el.innerHTML = [['我的策略', '寫規則、回測、選股'], ['我的指標', '用 Pine 寫，也能放進策略'], ['模擬交易', '選一段時間試跑'], ['公開策略', '看別人的，複製成自己的']].map(([t, d], i) => `<div style="padding:9px 12px;border-radius:8px;${i ? '' : 'background:var(--bg)'}"><b>${t}</b><br><small class="muted">${d}</small></div>`).join('');
    document.body.append(el);
  });
  await shot(page, '9-menu-idea', { clip });
});
