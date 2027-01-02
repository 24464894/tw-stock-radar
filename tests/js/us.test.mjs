// 美股：從還原價反推股利、匯率、拆股換算、美元和台幣兩本帳、季節性、模擬交易的費用。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../site/js/holdings.js';
import { usStock, splitOf } from '../../site/js/holdingsUs.js';
import { usDividends } from '../../site/js/usDividends.js';
import { rates } from '../../site/js/fx.js';
import { monthlyUs } from '../../site/js/seasonality.js';
import { cleanSettings, runSettings, feeOf, isUsRun, backtest, lockedUp, DEFAULTS } from '../../site/js/strategy/backtest.js';
import { fromDailyDocs, makeLoader } from '../../site/js/strategy/data.js';
import { prepare, tickOf, costJob } from '../../site/js/strategy/pine/market.js';
import { inTwd, rules } from '../../site/js/strategy/report.js';
import { compile } from '../../site/js/strategy/lang.js';
import { pagesOf, US_CODE } from '../../site/js/stockPages.js';

const near = (a, b, t = 0.01) => assert.ok(Math.abs(a - b) <= t, `${a} 應該接近 ${b}`);
const row = (k, d, code, qty, px, fee = 0, more = {}) => ({ k, d, code, qty, px, fee, tax: 0, ...more });
// 可口可樂真的資料（FinMind USStockPrice，2026-12-29 查）：[日期, 收盤, 連股利也還原的收盤]。9/15 和 12/1 除息，公司公布每股 0.53 美元
const KO = [['2026-09-08', 88.36, 87.35], ['2026-09-09', 87.55, 86.55], ['2026-09-10', 87.83, 86.83], ['2026-09-11', 88.29, 87.28], ['2026-09-14', 89.35, 88.33], ['2026-09-15', 88.71, 88.22], ['2026-09-16', 87.87, 87.38], ['2026-09-17', 88.06, 87.57],
  ['2026-10-01', 86.1, 85.62], ['2026-10-15', 92, 91.49], ['2026-11-02', 95.83, 95.3], ['2026-11-13', 99.25, 98.7], ['2026-11-24', 97.62, 97.08], ['2026-11-30', 95.94, 95.41], ['2026-12-01', 93.98, 93.98], ['2026-12-02', 94.58, 94.58], ['2026-12-28', 94.86, 94.86], ['2026-12-29', 94.7, 94.7]];
const bars = list => list.map(([d, c, a = c]) => [d, c, c * 1.01, c * 0.99, c, 1000, a]);
const FX = rates({ rows: [['2026-09-01', 31], ['2026-09-14', 31.5], ['2026-09-15', 31.6], ['2026-12-01', 32.8], ['2026-12-29', 33]] });

test('股利：從兩種收盤價反推除息日和每股金額', () => {
  const { ok, list } = usDividends(bars(KO));
  assert.equal(ok, true); assert.deepEqual(list.map(x => x[0]), ['2026-09-15', '2026-12-01']);
  for (const [, v] of list) near(v, 0.53, 0.004);
  // 蘋果 1987-05-11 第一次配息 0.12 美元，之後拆成 224 股
  const aapl = usDividends(bars([['1987-05-06', 0.357143, 0.27283], ['1987-05-07', 0.358259, 0.273682], ['1987-05-08', 0.352679, 0.269419], ['1987-05-11', 0.34375, 0.262998], ['1987-05-12', 0.337054, 0.257875]]));
  assert.equal(aapl.list.length, 1); assert.equal(aapl.list[0][0], '1987-05-11'); near(aapl.list[0][1], 0.12 / 224, 0.00005);
  assert.deepEqual(usDividends(bars([['2026-01-05', 100], ['2026-01-06', 101]])), { ok: true, list: [] });
});

test('拆股：FinMind 還沒更新、本站已經知道的，歷史和現價用同一個基準', () => {
  const one = [row('b', '2026-09-14', 'KO', 10, 89)], ctx = { bars: bars(KO).slice(0, -1), quote: { name: '', close: 9.5, chg_pct: 0 }, date: '2026-12-29', fx: FX };
  const s = usStock('KO', one, { ...ctx, splits: [['KO', '2026-12-29', 10]] }), was = usStock('KO', one, { ...ctx, quote: { name: '', close: 95, chg_pct: 0 }, splits: [] });
  assert.equal(s.usd.qty, 100); assert.equal(s.split, true); near(s.usd.total, was.usd.total); near(s.usd.divs, was.usd.divs); near(s.px[0][1] * 10, was.px[0][1]);
});

test('股利：還原價有缺或方向不對，就說算不出來，不硬猜', () => {
  const holey = bars(KO); holey[3] = [...holey[3].slice(0, 6), null];
  assert.equal(usDividends(holey).ok, false);
  assert.equal(usDividends(bars([['2026-01-05', 100, 100], ['2026-01-06', 100, 95]])).ok, false);
  assert.equal(usDividends([]).ok, false);
});

test('匯率：那天沒有就用之前最近一天，隔太久或太早就說沒有', () => {
  assert.deepEqual([FX.at('2026-09-14'), FX.at('2026-09-13'), FX.at('2026-08-31'), FX.at('2026-11-01')], [31.5, 31, null, null]);
  assert.deepEqual(FX.now, ['2026-12-29', 33]); assert.equal(rates(null).at('2026-12-29'), null); assert.equal(rates(null).now, null);
});

test('拆股：用成交價跟那天還原價的倍數推算；對不上就說對不上', () => {
  const b = bars([['2020-08-27', 125], ['2020-08-28', 124.8], ['2020-08-31', 129]]);
  assert.deepEqual(splitOf(499.2, '2020-08-28', b), { k: 4, off: false });
  assert.deepEqual(splitOf(125, '2020-08-29', b), { k: 1, off: false });            // 台灣過了半夜才成交
  assert.deepEqual(splitOf(126.5, '2020-08-28', b), { k: 1, off: false });
  assert.deepEqual(splitOf(12.48, '2020-08-28', b), { k: 0.1, off: false });         // 後來 10 股併成 1 股
  assert.deepEqual(splitOf(124.8 * 40, '2020-08-28', b), { k: 40, off: false });     // 先 1 拆 4 再 1 拆 10
  assert.deepEqual(splitOf(160, '2020-08-28', b), { k: 1, off: true });
  assert.deepEqual(splitOf(499, '2019-01-02', b), { k: 1, off: false });             // 那天沒有股價，不猜
});

test('一檔美股：美元和台幣各算一次，匯率賺賠拆得出來', () => {
  const s = usStock('KO', [row('b', '2026-09-14', 'KO', 10, 89, 1)], { bars: bars(KO), quote: { name: '可口可樂', close: 90, chg_pct: 1 }, date: '2026-12-28', fx: FX });
  assert.equal(s.usd.price, 94.7);                                                   // 比較新的那個
  near(s.usd.cost, 891); near(s.usd.divs, 2 * 5.3 * 0.7, 0.05); near(s.usd.total, 947 - 891 + 7.42, 0.05);
  near(s.cost, 891 * 31.5); near(s.mv, 947 * 33); near(s.divs, 3.71 * 31.6 + 3.71 * 32.8, 1.5);
  near(s.total, s.mv - s.cost + s.divs); near(s.move, s.total - s.usd.total * 33); assert.ok(s.move > 0);     // 美元變貴，匯率也賺
  near(s.usd.today, 10 * (94.7 - 94.86)); assert.deepEqual([s.checked, s.divOk, s.split, s.off, s.nofx], [true, true, false, false, false]);
  assert.deepEqual(s.usd.log.map(l => [l.d, l.e ? 'e' : l.r.k]), [['2026-09-14', 'b'], ['2026-09-15', 'e'], ['2026-12-01', 'e']]);
});

test('零股、拆股前買的、自己填的匯率、自己記的股利', () => {
  const s = usStock('KO', [row('b', '2026-09-14', 'KO', 1.5, 178.7, 0, { fx: 30 }), row('a', '2026-09-15', 'KO', 0, 2), row('s', '2026-10-15', 'KO', 0.3, 92), row('s', '2026-11-13', 'KO', 2.7, 99.25)], { bars: bars(KO), quote: null, date: '', fx: rates({ rows: [...Array(120)].map((_, i) => [new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), 32]) }) });
  assert.equal(s.split, true); assert.equal(s.qty, 0); assert.equal(s.short, 0); assert.equal(s.usd.log[0].k, 2);
  assert.equal(s.usd.log[0].r.qty, 1.5);                                             // 紀錄照使用者記的
  near(s.usd.divs, 2); near(s.usd.realized, 0.3 * 92 + 2.7 * 99.25 - 268.05); near(s.realized, (0.3 * 92 + 2.7 * 99.25) * 32 - 268.05 * 30);
});

test('沒接 token：用本站的價格和本站記的拆股；沒有匯率就只算美元', () => {
  const quote = { name: '測', close: 20, chg_pct: 0 }, one = [row('b', '2026-12-10', 'ABC', 10, 200)];
  const s = usStock('ABC', one, { bars: null, quote, date: '2026-12-28', fx: FX, splits: [['ABC', '2026-12-21', 10], ['ABC', '2026-12-29', 2], ['XYZ', '2026-12-21', 5]] });
  assert.equal(s.qty, 100); near(s.usd.float, 0); assert.equal(s.checked, false);
  const none = usStock('ABC', one, { bars: null, quote, date: '2026-12-28', fx: rates(null) });
  assert.deepEqual([none.nofx, none.total, none.mv, none.qty], [true, null, null, 10]); near(none.usd.total, -1800);
  assert.equal(usStock('ABC', one, { bars: null, quote: null, date: '', fx: FX }).usd.mv, null);
});

test('總表：台股、美股加在一起，也放進跟 0050 的比較；沒有美股時跟以前一樣', () => {
  const byCode = new Map([['2330', { name: '台', close: 110, chg_pct: 10, date: '2026-12-29' }], ['0050', { name: 'E', close: 60, chg_pct: 0, date: '2026-12-29' }]]), base = { byCode, day: '2026-12-29' };
  const tw = row('b', '2026-12-01', '2330', 1000, 100), us = usStock('KO', [row('b', '2026-12-01', 'KO', 10, 94)], { bars: bars(KO), quote: null, date: '', fx: FX });
  const rec = px => ({ px, res: [], pay: [], cut: [], split: [] }), long = new Map([['2330', rec([['2026-12-01', 100], ['2026-12-29', 110]])], ['0050', rec([['2026-12-01', 50], ['2026-12-29', 60]])], ['KO', { us: bars(KO) }]]);
  const both = H.summarize({ discount: 0, rows: [tw, row('b', '2026-12-01', 'KO', 10, 94)] }, { ...base, long, us: [us] }), only = H.summarize({ discount: 0, rows: [tw] }, { ...base, long });
  near(both.mv, only.mv + 947 * 33); near(both.total, 10000 + us.total); assert.deepEqual(both.held.map(s => s.code), ['2330', 'KO']); near(both.held[0].weight + both.held[1].weight, 100);
  assert.equal(both.versus.use, 2); near(both.versus.me.pl, both.total); near(both.versus.mine.at(-1), both.total, 1); near(both.versus.bench.pl, (100000 + 940 * 32.8) * 0.2, 60);
  assert.equal(both.today, only.today);                                              // 當天漲跌只算台股，美股的日子不一樣
  assert.deepEqual(both.log.map(l => l.code).sort(), ['2330', 'KO']);
});

test('存檔：美股另外放，台股的格式跟以前一樣；舊的檔案照樣讀得到', () => {
  const s = H.clean({ v: 1, discount: 28, look: true, rows: [['2026-01-05', '2330', 'b', 1000, 100, 20, 0]], us: [['2026-01-06', 'BRK.B', 'b', 0.123456, 480.5, 1, 0], ['2026-01-07', 'KO', 's', 1, 90, 0, 0, 31.25], ['2026-01-07', 'K O', 'b', 1, 90, 0, 0]] });
  assert.equal(s.rows.length, 3); assert.equal(s.rows[2].fx, 31.25);
  assert.deepEqual(H.dump(s), { v: 1, discount: 28, look: true, rows: [['2026-01-05', '2330', 'b', 1000, 100, 20, 0]], us: [['2026-01-06', 'BRK.B', 'b', 0.123456, 480.5, 1, 0], ['2026-01-07', 'KO', 's', 1, 90, 0, 0, 31.25]] });
  assert.ok(!('us' in H.dump({ ...s, rows: s.rows.slice(0, 1) })));
  assert.throws(() => H.makeRow({ k: 'b', d: '2026-01-05', code: '2330', qty: 0.5, px: 100 }), /整數/); assert.throws(() => H.makeRow({ k: 'b', d: '2026-01-05', code: 'KO', qty: 1, px: 90, fx: 3 }), /匯率/);
  assert.deepEqual(H.costs('b', 'KO', 100, 90, 60, '2026-01-05'), { fee: 0, tax: 0 });
});

test('匯出再匯入：小數股數和匯率都還在；從 FinMind 反推的股利不放進檔案', () => {
  const rows = [row('b', '2026-09-14', 'KO', 1.25, 89, 1.5, { fx: 31.2 }), row('b', '2026-09-15', '2330', 1000, 100, 20)], us = usStock('KO', [{ ...rows[0], i: 0 }], { bars: bars(KO), quote: null, date: '', fx: FX });
  const sum = H.summarize({ discount: 60, rows }, { byCode: new Map(), day: '2026-12-29', us: [us] }), out = H.csvRows(sum, c => c);
  assert.equal(H.leftOut(sum), 2); assert.equal(out.length, 3); assert.deepEqual(out[0].slice(-2), ['幣別', '匯率']);
  const back = H.importRows(out.map(r => r.map(v => v ?? '').join(',')).join('\n'), { known: () => true, discount: 60, today: '2026-12-29' });
  assert.deepEqual(back.bad, []); assert.deepEqual(back.rows, rows);
  assert.equal(H.csvRows(H.summarize({ discount: 60, rows: [rows[1]] }, { byCode: new Map(), day: '2026-12-29' }), c => c)[0].length, 10);
});

test('季節性：月底比月底，含股利用還原價；頭尾兩個月和斷掉的月份不算', () => {
  const m = monthlyUs(bars([['2024-01-31', 100, 90], ['2024-02-01', 50, 45], ['2024-02-29', 110, 100], ['2024-03-28', 99, 91], ['2024-05-31', 120, 120], ['2024-06-28', 120, 120], ['2024-07-01', 1, 1]]));
  assert.deepEqual(m.map(x => x.ym), ['2024-02', '2024-03', '2024-05', '2024-06']);
  near(m[0].adj, 100 / 90 * 100 - 100, 1e-6); near(m[0].raw, 10, 1e-6); near(m[1].raw, -10, 1e-6); assert.deepEqual([m[2].adj, m[2].raw], [null, null]); assert.equal(m[3].adj, 0);
  assert.deepEqual(monthlyUs([]), []); assert.equal(monthlyUs(bars([['2024-01-31', 1], ['2024-02-29', 1], ['2024-03-01', 1]]).map(b => b.slice(0, 6)))[0].adj, null);
});

test('模擬交易的設定：美股的本金和手續費另外記，台股的設定沒變', () => {
  assert.deepEqual(cleanSettings({}), DEFAULTS);
  const s = cleanSettings({ universe: 'single', code: 'brk.b', capital: 500000 });
  assert.deepEqual([s.code, s.capital, s.capitalUs, s.feeUs, isUsRun(s), runSettings(s).capital], ['BRK.B', 500000, 10000, 0.1, true, 10000]);
  assert.equal(isUsRun({ ...s, universe: 'all' }), false); assert.equal(runSettings({ ...s, universe: 'all' }).capital, 500000);
  assert.deepEqual([feeOf(runSettings(s)).of(5000), feeOf(runSettings({ ...s, feeUs: 0 })).of(5000), feeOf(cleanSettings({ discount: 100 })).of(100)], [5, 0, 20]);
  assert.equal(cleanSettings({ code: 'A.B.C' }).code, '2330'); assert.deepEqual(costJob({ ...s, capitalUs: 3000 }, false).override.initial_capital, 3000);
});

const flat = n => Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10), c = 100 + (i % 10); return [d, c, c + 1, c - 1, c, 1000, i ? c - (100 + (i - 1) % 10) : null]; });
test('回測：美元、只收手續費、沒有證交稅和漲跌停；換成台幣', () => {
  const data = fromDailyDocs([{ code: 'KO', name: 'KO', market: 'US', bars: flat(120) }]), prog = compile('買進: 收盤 > 0\n最長持有: 5').prog;
  const r = backtest(prog, data, { universe: 'single', code: 'KO', slippage: 0, feeUs: 0.1, capitalUs: 10000 });
  assert.equal(r.settings.capital, 10000); assert.ok(r.trades.length > 10);
  for (const t of r.trades) near(t.costs, (t.entryPrice + t.exitPrice) * t.shares * 0.001, 1e-6);
  near(r.stats.final, 10000 + [...r.trades, ...r.open].reduce((a, t) => a + t.pnl, 0), 1e-6);
  const fx = rates({ rows: [[r.dates[0], 30], [r.dates.at(-1), 33]] }), t = inTwd(r, fx);
  near(1 + t.ret / 100, (1 + r.stats.totalReturn / 100) * 1.1, 1e-9); assert.equal(inTwd(r, rates(null)), null); assert.equal(inTwd({ ...r, settings: DEFAULTS }, fx), null);
  assert.ok(rules(r).every(([a, b]) => !/0\.1425|證交稅股票|漲停/.test(a + b)));
  assert.equal(lockedUp({ market: 'US', high: [1, 9], low: [1, 9], open: [1, 9], close: [1, 9], chg: [NaN, 8] }, 1), false);
  const p = prepare(data, { universe: 'single', code: 'KO' }, 'backtest');
  assert.equal(new Date(p.days[0] + 9 * 3600e3).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), '2025-01-01'); assert.deepEqual([p.stocks[0].tick, tickOf('KO', 0.5), tickOf('2330', 1200)], [0.01, 0.0001, 5]);
  assert.equal(p.stocks[0].volume[0], 1e6);
});

test('沒接 token 時，模擬交易讀本站 IEX 的檔案', async () => {
  const doc = { days: ['2026-12-28', '2026-12-29'], stocks: [{ code: 'BRK.B', name: 'B', bars: [[1, 2, 1, 2, 5000], [2, 3, 2, 3, 6000]] }] };
  const load = makeLoader('x/', async u => ({ ok: u === 'x/us/daily.json', json: async () => doc }));
  const d = await load(['BRK.B', '0050']);
  assert.deepEqual([d.iex, d.stocks.length, d.stocks[0].code, d.stocks[0].market, d.stocks[0].volume[1], d.stocks[0].chg[1]], [true, 1, 'BRK.B', 'US', 6, 1]);
  await assert.rejects(load(['ZZZ']), /ZZZ/);
});

test('個股按鈕：台股、美股各有自己的頁', () => {
  assert.deepEqual(pagesOf('NVDA').map(p => p.id), ['us', 'fund', 'season', 'dca', 'simulate', 'holdings', 'paper']);
  assert.deepEqual(pagesOf('2330').map(p => p.id), ['chart', 'fund', 'season', 'dca', 'simulate', 'holdings', 'paper', 'community']);
  assert.ok(US_CODE.test('BRK.B') && !US_CODE.test('2330') && !US_CODE.test('A<B'));
});
