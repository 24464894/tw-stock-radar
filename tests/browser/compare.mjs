// 暫時的：把拆開前 (4101) 和拆開後 (4102) 的網站做一樣的操作，比畫面、文字、下載的檔案。
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { Cloud, installFinMind } from './cloud.mjs';

const MODE = process.argv[2], DATA = process.argv[3], OUT = `out/${MODE}`;
const read = f => JSON.parse(readFileSync(`${DATA}/${f}`, 'utf8'));
const meta = read('meta.json'), snap = read('snapshot.json'), bars = read('daily/2330.json').bars, last = bars.at(-1)[0];
const px = snap.stocks.find(s => s.code === '2330').close, NOW = new Date(`${meta.latest_trading_date || last}T21:00:00+08:00`);
const K = 'tw-stock-radar.', h = (p, n) => p.locator(`[data-hook="${n}"]`);
const STUDIES = ['ma', 'boll', 'vol', 'kd', 'macd', 'rsi'];
const wb = o => ({ [`${K}workbench`]: { grid: '1', cells: [{ code: '2330', tf: 'D' }], type: 'candle', scale: 'linear', studies: [{ key: 'ma', p: {} }, { key: 'vol', p: {} }, { key: 'kd', p: {} }, { key: 'macd', p: {} }], compare: [], ...o } });
const at = i => bars[bars.length + i], S = (t, a, c, more = {}) => ({ id: `s${t}`, t, p: a, c, w: 2, ...more });
const RULE = '買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))\n停損: 8%\n';
const PINE = '//@version=6\nstrategy("x", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=50)\nif ta.crossover(ta.sma(close, 3), ta.sma(close, 8))\n    strategy.entry("a", strategy.long)\nif ta.crossunder(ta.sma(close, 3), ta.sma(close, 8))\n    strategy.close("a")\nplot(ta.sma(close, 5))\nplot(ta.rsi(close, 5))\n';
const paper = { [`${K}doc.paper/main`]: { v: 1, cash: 5000000, discount: 60, at: Date.parse(`${at(-30)[0]}T19:00:00+08:00`), divs: [], orders: [['2330', 1000, -30], ['2317', 3000, -25], ['2330', 1000, -10, 'sell'], ['1101', 2000, -5]].map(([code, qty, i, side = 'buy'], k) => ({ id: `p${k}`, code, side, type: 'open', qty, at: Date.parse(`${at(i)[0]}T20:00:00+08:00`), st: 'wait' })) } };
const alertsDoc = { [`${K}doc.alerts/all`]: { v: 1, read: 0, items: [{ id: 'a1', kind: 'price', code: '2330', op: 'above', value: Math.round(px * 0.9), on: true, last: at(-6)[0], hits: [], at: 1 }, { id: 'a2', kind: 'price', code: '2330', op: 'below', value: Math.round(px * 1.1), on: true, last: at(-6)[0], hits: [], at: 2 }] } };
const csv = async (page, press) => { const [d] = await Promise.all([page.waitForEvent('download'), press()]); return readFileSync(await d.path(), 'utf8'); };
const run = async (page, src, uni, hook = 'run-backtest', res = 'bt-result') => { await h(page, 'st-source').fill(src); await page.waitForTimeout(1500); await h(page, 'set-universe').selectOption(uni); await h(page, hook).click(); await h(page, res).waitFor({ timeout: 90000 }); };
const signIn = async (page, email) => { const f = h(page, 'form-login'); await f.locator('[name=email]').fill(email); await f.locator('[name=password]').fill('correct-horse-9'); await f.locator('[name=password]').press('Enter'); await h(page, 'account-email').waitFor(); };

const scenes = {
  '01-overview': ['#/'], '02-chart': ['#/chart/2330'], '03-screener': ['#/screener'], '04-chips-quad': ['#/chips'], '05-alerts': ['#/alerts', { store: alertsDoc }], '06-strategy': ['#/strategy'],
  '07-paper': ['#/paper', { store: paper }], '08-heatmap': ['#/heatmap'], '09-breadth': ['#/breadth'], '10-calendar': ['#/calendar'], '11-news': ['#/news'], '12-fund': ['#/fund/2330'], '13-about': ['#/about'], '14-account': ['#/account'], '15-admin': ['#/admin'], '16-paper-new': ['#/paper'],
  '20-chart-studies': ['#/chart/2330', { store: wb({ studies: STUDIES.map(key => ({ key, p: {} })) }) }],
  '21-chart-all': ['#/chart/2330', { store: wb({}), act: async p => { await h(p, 'open-studies').click(); const n = await p.locator('[data-hook^="study-"][aria-pressed]').count(); for (let i = 0; i < n && i < 40; i++) { const b = p.locator('[data-hook^="study-"][aria-pressed]').nth(i); if (await b.getAttribute('aria-pressed') === 'false') await b.click(); } await p.keyboard.press('Escape'); } }],
  '22-chart-week-hollow-log': ['#/chart/2330', { store: wb({ type: 'hollow', scale: 'log', cells: [{ code: '2330', tf: 'W' }] }) }], '23-chart-heikin': ['#/chart/2317', { store: wb({ type: 'heikin' }) }], '24-chart-area': ['#/chart/2330', { store: wb({ type: 'area' }) }], '25-chart-baseline': ['#/chart/2330', { store: wb({ type: 'baseline' }) }],
  '26-chart-compare': ['#/chart/2330', { store: wb({ compare: ['2317', '@EW', '@IND', '@TAIEX'] }) }], '27-chart-four': ['#/chart/2330', { store: wb({ grid: '4', cells: [{ code: '2330', tf: 'D' }, { code: '2317', tf: 'D' }, { code: '6488', tf: 'W' }, { code: '1101', tf: 'M' }] }) }],
  '28-chart-drawings': ['#/chart/2330', { store: { ...wb({}), ...alertsDoc }, act: async p => {
    const c = h(p, 'chart-canvas').first(), b = await c.boundingBox(), P = (x, y) => [b.x + b.width * x, b.y + b.height * y];
    let k = 0;
    for (const t of ['trend', 'ray', 'extend', 'arrow', 'hline', 'vline', 'channel', 'fib', 'rect', 'range', 'rr', 'avwap']) {
      await h(p, `tool-${t}`).click(); const x = 0.12 + 0.06 * k, y = 0.12 + 0.03 * k; k++;
      for (const q of [P(x, y), P(x + 0.09, y + 0.1), P(x + 0.05, y + 0.2)].slice(0, { hline: 1, vline: 1, avwap: 1, channel: 3 }[t] || 2)) { await p.mouse.move(...q); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(350); }
    }
    await p.keyboard.press('Escape'); await p.mouse.move(b.x + b.width / 2, b.y + 60); } }],
  '29-chart-csv': ['#/chart/2330', { file: async p => { await h(p, 'open-export').click(); return csv(p, () => h(p, 'export-csv').click()); } }],
  '30-chart-long': ['#/chart/2330', { act: async p => { await h(p, 'toggle-long').click(); await h(p, 'dialog-ok').click(); await p.waitForTimeout(2500); } }], '31-chart-replay': ['#/chart/2330', { act: async p => { await h(p, 'toggle-replay').click(); await h(p, 'replay-next').click(); } }],
  '40-chips-holders': ['#/chips', { act: p => h(p, 'chips-tab-holders').click() }], '41-chips-short': ['#/chips', { act: p => h(p, 'chips-tab-short').click() }], '42-chips-insti': ['#/chips', { act: p => h(p, 'chips-tab-insti').click() }], '43-chips-money': ['#/chips', { act: p => h(p, 'chips-tab-money').click() }], '44-chips-brokers': ['#/chips', { act: p => h(p, 'chips-tab-brokers').click() }],
  '50-fund-long': ['#/fund/2330', { act: async p => { await h(p, 'fund-open-long').click(); await h(p, 'dialog-ok').click(); await h(p, 'fund-table').waitFor(); await p.waitForTimeout(1000); } }],
  '60-backtest-all': ['#/strategy', { act: p => run(p, RULE, 'all'), file: p => csv(p, () => h(p, 'bt-csv').click()) }], '61-backtest-single': ['#/strategy', { act: p => run(p, RULE, 'single') }], '62-scan': ['#/strategy', { act: p => run(p, '買進: 收盤 > 均線(20)\n賣出: 收盤 < 均線(20)\n', 'all', 'run-screen', 'scan-result') }],
  '63-pine-single': ['#/strategy', { act: p => run(p, PINE, 'single'), file: p => csv(p, () => h(p, 'bt-csv').click()) }], '64-ref-zh': ['#/strategy', { act: async p => { await h(p, 'st-zh').locator('summary').click(); await h(p, 'st-new').click(); } }], '65-error': ['#/strategy', { act: async p => { await h(p, 'st-source').fill('買進: 不存在(5)\n賣出: 1 +'); await p.waitForTimeout(500); } }],
  '70-paper-csv': ['#/paper', { store: paper, file: p => csv(p, () => h(p, 'paper-csv').click()) }], '71-screener-csv': ['#/screener', { act: p => p.locator('[data-hook="screen-preset"]').first().click().catch(() => {}), file: p => csv(p, () => h(p, 'screen-csv').click()) }],
  '80-account-in': ['#/account', { act: p => signIn(p, 'member@example.com') }], '81-admin-in': ['#/account', { act: async p => { await signIn(p, 'admin@example.com'); await p.evaluate(() => { location.hash = '#/admin'; }); await h(p, 'user-row').first().waitFor(); } }], '82-alerts-in': ['#/account', { act: async p => { await signIn(p, 'member@example.com'); await p.evaluate(() => { location.hash = '#/alerts'; }); await h(p, 'mail-switch').waitFor({ state: 'attached' }); } }],
};
const CHART = /^(02|2\d|3\d|08|09)-/;
const browser = await chromium.launch();
async function shoot(port, name, [hash, { store, act, file } = {}], phone) {
  const tall = !CHART.test(name);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: tall ? 2400 : 844 } : { width: 1440, height: tall ? 2200 : 900 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.route(u => u.hostname !== '127.0.0.1' && u.protocol.startsWith('http'), r => r.abort());
  const cloud = await new Cloud().install(page); cloud.addUser('member@example.com', 'correct-horse-9'); cloud.addUser('admin@example.com', 'correct-horse-9', { role: 'admin' });
  await installFinMind(page, { snapshotClose: px });
  await page.clock.setFixedTime(NOW);
  if (store) await page.addInitScript(s => { if (sessionStorage.getItem('x')) return; sessionStorage.setItem('x', 1); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, store);
  let extra = '', fail = '';
  try {
    await page.goto(`http://127.0.0.1:${port}/${hash}`); await page.waitForFunction(() => document.querySelector('[data-hook=data-date]').textContent.length > 4); await page.waitForTimeout(1200);
    if (act) { await act(page); await page.waitForTimeout(900); }
    if (file) extra = await file(page);
    await page.waitForTimeout(400);
  } catch (e) { fail = e.message.split('\n')[0]; }
  const png = await page.screenshot({ animations: 'disabled' });
  const text = await page.evaluate(() => [...document.querySelectorAll('.view:not([hidden]), dialog, .pop')].map(e => e.innerText).join('\n---\n'));
  const vals = await page.evaluate(() => JSON.stringify([...document.querySelectorAll('.view:not([hidden]) [data-hook]')].map(e => [e.dataset, e.value ?? null])));
  const saved = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !k.startsWith('sb-')).sort()));
  await ctx.close();
  const id = t => t.replace(/00000000-0000-4000-8000-\d{12}/g, 'uuid').replace(/\\"id\\":\\"[^"\\]+\\"/g, 'id');
  return { png, text, vals: id(vals), saved: id(saved), extra, errors, fail };
}
const judge = await (await browser.newContext()).newPage();
const pixels = (a, b) => judge.evaluate(async ([a, b]) => {
  const px = async s => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
  const x = await px(a), y = await px(b); if (x.width !== y.width || x.height !== y.height) return { n: -1 };
  let n = 0, big = 0, box = [1e9, 1e9, 0, 0]; for (let i = 0; i < x.data.length; i += 4) { const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2])); if (d) { n++; if (d > 3) big++; const X = i / 4 % x.width, Y = Math.floor(i / 4 / x.width); box = [Math.min(box[0], X), Math.min(box[1], Y), Math.max(box[2], X), Math.max(box[3], Y)]; } }
  return { n, big, box };
}, [a.toString('base64'), b.toString('base64')]);

mkdirSync(OUT, { recursive: true });
const jobs = Object.entries(scenes).flatMap(([n, s]) => [[n, s, false], ...(+n.slice(0, 2) < 20 ? [[n, s, true]] : [])]), rows = [];
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) {
  const [n, s, phone] = jobs.shift(), name = phone ? `${n}-phone` : n;
  const [a, b, a2] = await Promise.all([shoot(4101, n, s, phone), shoot(4102, n, s, phone), shoot(4101, n, s, phone)]), self = await pixels(a.png, a2.png);
  writeFileSync(`${OUT}/${name}-before.png`, a.png); writeFileSync(`${OUT}/${name}-after.png`, b.png);
  const p = await pixels(a.png, b.png), same = k => a[k] === b[k];
  const r = { name, px: p.n, big: p.big, box: p.box, selfPx: self.n, selfBig: self.big, savedLen: a.saved.length, shapes: (a.saved.match(/\\"t\\":/g) || []).length, text: same('text'), vals: same('vals'), saved: same('saved'), file: same('extra'), fileLen: a.extra.length, textLen: a.text.length, err: [...a.errors.map(e => `before ${e}`), ...b.errors], fail: [a.fail, b.fail].filter(Boolean) };
  for (const k of ['text', 'vals', 'saved', 'extra']) if (!same(k)) { writeFileSync(`${OUT}/${name}-${k}-before.txt`, a[k]); writeFileSync(`${OUT}/${name}-${k}-after.txt`, b[k]); }
  rows.push(r); console.log(JSON.stringify(r));
} }));
rows.sort((x, y) => (x.name < y.name ? -1 : 1)); writeFileSync(`${OUT}/result.json`, JSON.stringify(rows, null, 1));
await browser.close();
