// 暫時：查 adjust.spec 為什麼時好時壞
import { test, expect, hook, open, daily } from './helpers.mjs';
const CODE = '2317';
test('flaky', async ({ page }) => {
  const K = 100, d = daily(CODE), day = d.bars[K][0], prev = d.bars[K - 1][4], cut = v => Math.round(v * 0.9 * 100) / 100, ref = cut(prev), log = [];
  page.on('request', r => { if (/daily\/2317|market\.json|stocks\.json|strategy\/|refs\.json|history\.json/.test(r.url())) log.push(`req ${r.url().split('/').at(-1)}`); });
  page.on('response', r => { if (/daily\/2317|market\.json|stocks\.json|strategy\/|refs\.json|history\.json/.test(r.url())) log.push(`res ${r.url().split('/').at(-1)} ${r.status()}`); });
  await page.route(`**/data/daily/${CODE}.json`, async r => { log.push('route daily'); const x = await r.fetch(), j = await x.json(); j.bars = j.bars.map((b, i) => (i < K ? b : [b[0], ...b.slice(1, 5).map(cut), b[5], i === K ? null : Math.round((cut(b[4]) - cut(j.bars[i - 1][4])) * 100) / 100])); await r.fulfill({ response: x, json: j }); });
  await page.route('**/data/refs.json', r => { log.push('route refs'); return r.fulfill({ json: { since: { TWSE: d.bars[0][0], TPEx: d.bars[0][0] }, rows: { [CODE]: [[day, prev, ref, '息']] } } }); });
  await page.route('**/data/history.json', r => { log.push('route history'); return r.fulfill({ status: 404 }); });
  await open(page, '#/strategy');
  await hook(page, 'st-source').fill('買進: 收盤 > 0\n'); await expect(hook(page, 'st-check')).toHaveAttribute('data-ok', 'true');
  await hook(page, 'set-universe').selectOption('single'); await hook(page, 'set-code').fill(CODE); await hook(page, 'set-code').blur();
  const res = hook(page, 'bt-result'), out = [];
  const run = async () => { log.push('RUN'); if (await res.count()) await res.evaluate(e => { e.dataset.old = '1'; }); await hook(page, 'run-backtest').click(); await expect(page.locator('[data-hook="bt-result"]:not([data-old])')).toBeVisible({ timeout: 20000 }); out.push([await res.getAttribute('data-return'), await res.getAttribute('data-from'), await hook(page, 'set-adj').isChecked(), await hook(page, 'set-code').inputValue(), await hook(page, 'st-source').inputValue().catch(() => '?'), JSON.stringify(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => /strat|draft|set/i.test(k)).map(([k, v]) => [k, (v.match(/"adj":\w+/) || [''])[0]]))))]); };
  await run(); await hook(page, 'set-adj').check(); await run();
  const x = (1 + out[1][0] / 100) / (1 + out[0][0] / 100);
  console.log(`DIAG ${Math.abs(x - prev / ref) < 0.005 ? 'ok' : 'BAD'} ${JSON.stringify(out)} ${Math.abs(x - 1) < 0.005 ? log.join(' | ') : ''}`);
});
