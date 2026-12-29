// 回測的時段：日期怎麼算、指標先暖身、時段外沒有買賣、不偷看結束日之後。中文寫法和 Pine 都要一樣。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openGuest } from './pineHost.mjs';

const load = f => import(new URL(`../../site/js/strategy/${f}`, import.meta.url));
const { cleanPeriod, monthsBefore, periodDays, firstOn, cutAfter } = await load('period.js');
const { backtest, screenLatest, cleanSettings, DEFAULTS } = await load('backtest.js');
const { fromDailyDocs, decode } = await load('data.js');
const { compile } = await load('lang.js');
const { prepare } = await load('pine/market.js');
const { summarize } = await load('pine/result.js');
const { cautions, rules } = await load('report.js');

const date = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const wave = (n, k = 0) => Array.from({ length: n }, (_, i) => { const c = Math.round((50 + 8 * Math.sin((i + k) / 6) + i * 0.02) * 100) / 100; return [c - 0.1, c + 0.5, c - 0.5, c, 5000]; });
const doc = (code, bars, from = 0, extra = {}) => ({ code, name: `股${code}`, market: 'TWSE', insti: [], margin: [], bars: bars.map((b, i) => [date(from + i), ...b]), ...extra });
const FREE = { universe: 'all', capital: 100000, positions: 3, discount: 0, slippage: 0 }, ONE = { ...FREE, universe: 'single', code: '1111' };
const CROSS = compile('買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))').prog;
const span = (start, end) => ({ period: 'custom', start, end });
const real = process.env.BUNDLE ? decode(JSON.parse(fs.readFileSync(process.env.BUNDLE))) : null;

test('設定：只留看得懂的；沒選時段時跟以前存的設定一模一樣', () => {
  assert.deepEqual(cleanSettings({}), DEFAULTS);
  assert.deepEqual(cleanSettings({ period: 'all', start: '2026-01-01' }), DEFAULTS);
  assert.deepEqual(cleanPeriod({ period: '1y', start: '2020-01-01' }), { period: '1y' });
  assert.deepEqual(cleanPeriod({ period: 'custom', start: '2026-02-30', end: '2026-03-01' }), { period: 'custom', end: '2026-03-01' });
  for (const bad of ['constructor', '__proto__', 5, null, 'custom']) assert.deepEqual(cleanPeriod({ period: bad, start: '<b>', end: {} }), {});
});

test('往回幾個月、找日期', () => {
  assert.equal(monthsBefore('2026-05-31', 3), '2026-02-28');
  assert.equal(monthsBefore('2026-01-15', 1), '2025-12-15');
  assert.equal(monthsBefore('2026-12-24', 12), '2025-12-24');
  assert.equal(monthsBefore('2024-12-31', 6), '2024-06-30');
  assert.deepEqual(periodDays({ period: '3m' }, '2026-12-24'), { start: '2026-09-24', end: '' });
  assert.deepEqual(['2025-01-01', '2026-01-02', '2026-01-04', '2027-01-01'].map(d => firstOn(['2026-01-02', '2026-01-05'], d)), [0, 0, 1, 2]);
});

test('指標先用開始日之前的資料暖身，時段外沒有買賣', () => {
  const data = fromDailyDocs([doc('1111', wave(200))]), whole = backtest(CROSS, data, ONE);
  const r = backtest(CROSS, data, { ...ONE, ...span(date(60), date(140)) });
  assert.deepEqual([r.dates[0], r.dates.at(-1), r.dates.length, r.equity.length, r.price.length, r.bench.equity.length], [date(60), date(140), 81, 81, 81, 81]);
  assert.equal(r.equity[0], 100000);
  const all = [...r.trades, ...r.open];
  assert.ok(all.length >= 2);
  // 訊號在時段內、隔天成交；每一筆都跟跑全部歷史時的同一筆一樣
  for (const t of all) assert.ok(t.signal >= date(60) && t.entry > date(60) && t.entry <= date(140) && (t.exit ?? '') <= date(140), JSON.stringify(t));
  const same = whole.trades.filter(t => t.signal >= date(60) && t.exit <= date(140)).map(t => [t.entry, t.entryPrice, t.exit, t.exitPrice, t.reason]);
  assert.deepEqual(r.trades.map(t => [t.entry, t.entryPrice, t.exit, t.exitPrice, t.reason]), same);
  // 對照組從時段第一天的收盤價算起
  assert.ok(Math.abs(r.stats.benchReturn - (data.stocks[0].close[140] / data.stocks[0].close[60] - 1) * 100) < 1e-9);
});

test('結束日之後的股價怎麼變，結果都一樣；最後一天的訊號不成交', () => {
  const a = wave(200), b = a.map((x, i) => (i > 100 ? x.map(v => v * 3) : x)), set = { ...ONE, ...span(date(30), date(100)) };
  const [x, y] = [a, b].map(bars => backtest(CROSS, fromDailyDocs([doc('1111', bars)]), set));
  assert.deepEqual([x.trades, x.open, x.equity], [y.trades, y.open, y.equity]);
  const last = backtest(compile('買進: 收盤 > 0').prog, fromDailyDocs([doc('1111', a)]), { ...ONE, ...span(date(50), date(51)) });
  assert.deepEqual(last.open.map(t => [t.signal, t.entry]), [[date(50), date(51)]]);
});

test('開始日太早：從有資料、指標算得出來的那天開始，而且說清楚', () => {
  const data = fromDailyDocs([doc('1111', wave(100)), doc('2222', wave(40), 60)]);
  const early = backtest(CROSS, data, { ...ONE, ...span('2025-01-01', '') });
  assert.equal(early.dates[0], date(20));
  assert.match(cautions(early)[0], new RegExp(`2025-01-01.*資料從 ${date(0)} 才有.*從 ${date(20)} 開始算`));
  const warm = backtest(compile('買進: 收盤 > 均線(60)').prog, data, { ...ONE, ...span(date(10), '') });
  assert.equal(warm.dates[0], date(59));
  assert.match(cautions(warm)[0], /指標要先有 60 天/);
  assert.ok(rules(warm).some(([t]) => t === '選的時段') && !rules(backtest(CROSS, data, ONE)).some(([t]) => t === '選的時段'));
  // 只看比較晚上市的那一檔時，從它自己的第一天算起
  assert.equal(backtest(compile('買進: 收盤 > 0').prog, data, { ...ONE, code: '2222' }).dates[0], date(60));
});

test('選不到資料的時段會說可以選哪一段', () => {
  const data = fromDailyDocs([doc('1111', wave(100))]), go = (a, b) => () => backtest(CROSS, data, { ...ONE, ...span(a, b) });
  assert.throws(go('2024-01-01', '2024-12-31'), new RegExp(`${date(0)} 到 ${date(99)}`));
  assert.throws(go('2027-01-01', ''), /請換一段/);
  assert.throws(go(date(50), date(50)), /請換一段/);
  assert.throws(go(date(50), date(40)), /結束日期要在開始日期之後/);
  assert.throws(go('', date(10)), /到 .* 為止只有 11 個交易日.*要先有 21 天/);
});

test('結束日之後才公開的季報看不到', () => {
  const log = [[date(30), '2026Q1', 1000, 5, 30, 20, 10]], data = fromDailyDocs([doc('1111', wave(60), 0, { fin_log: log })]);
  const p = compile('買進: 累計EPS > 0').prog, run = end => backtest(p, data, { ...ONE, ...span(date(1), end) });
  assert.equal(run(date(29)).reports.since, null);       // 隔天就公開，但結束那天還不知道
  assert.equal(run(date(40)).reports.since, date(30));
  assert.equal(cutAfter(data, date(29)).stocks[0].reports.fin.length, 0);
  assert.equal(cutAfter(data, ''), data);
});

test('選今天符合的股票不受時段影響', () => {
  const data = fromDailyDocs([doc('1111', wave(100))]), p = compile('買進: 收盤 > 0').prog;
  assert.deepEqual(screenLatest(p, data, { ...FREE, ...span('', date(20)) }), screenLatest(p, data, FREE));
  assert.equal(prepare(data, { ...FREE, ...span(date(5), date(20)) }, 'screen').stocks[0].day.length, 100);
});

// ---------------------------------------------------------------- Pine

const guest = openGuest(), TW = { initial_capital: 100000, commission_value: 0, slippage: 0 };
const pine = (body, args = '') => `//@version=6\nstrategy("t", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=50${args})\n${body}`;
async function run(data, source, set) {
  const job = prepare(data, set), r = await guest.run({ source, ...job, plots: set.universe === 'single', override: TW });
  assert.ok(!r.fail, JSON.stringify(r.fail));
  return summarize(data, set, r.rows, 'backtest');
}
const brief = r => [...r.trades, ...r.open].map(t => [t.code, t.entry, t.entryPrice, t.exit, t.exitPrice, t.shares]);
const PCROSS = 'if ta.crossover(ta.sma(close, 5), ta.sma(close, 20))\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.sma(close, 5), ta.sma(close, 20))\n    strategy.close("L")\nplot(ta.sma(close, 20), "m")\n';

test('Pine：結果跟在程式裡自己加上「時間 >= 開始日」一樣', async () => {
  const data = fromDailyDocs([doc('1111', wave(200))]), cut = fromDailyDocs([doc('1111', wave(141))]);
  const gate = `on = time >= timestamp("Asia/Taipei", 2026, ${Number(date(60).slice(5, 7))}, ${Number(date(60).slice(8))}, 0, 0)\n`;
  const bodies = {
    market: [PCROSS, `${gate}if on and ta.crossover(ta.sma(close, 5), ta.sma(close, 20))\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.sma(close, 5), ta.sma(close, 20))\n    strategy.close("L")\n`],
    pending: ['if bar_index % 7 == 0\n    strategy.entry("L", strategy.long, limit=close * 0.985)\nstrategy.exit("X", "L", limit=close * 1.02, stop=close * 0.98)\n',
      `${gate}if on and bar_index % 7 == 0\n    strategy.entry("L", strategy.long, limit=close * 0.985)\nif on\n    strategy.exit("X", "L", limit=close * 1.02, stop=close * 0.98)\n`],
  };
  for (const args of ['', ', process_orders_on_close=true', ', calc_on_order_fills=true']) for (const [name, [plain, gated]] of Object.entries(bodies)) {
    const r = await run(data, pine(plain, args), { ...ONE, ...span(date(60), date(140)) }), g = await run(cut, pine(gated, args), ONE);
    assert.ok(brief(r).length >= 2, name + args);
    assert.deepEqual(brief(r), brief(g), name + args);
    assert.ok(Math.abs(r.equity.at(-1) - g.equity.at(-1)) < 1e-6);
  }
});

test('Pine：時段外沒有買賣，指標已經暖身，線和對照組也只有時段內的', async () => {
  const data = fromDailyDocs([doc('1111', wave(200)), doc('2222', wave(30), 0), doc('3333', wave(120, 9), 80)]), days = span(date(60), date(140));
  const r = await run(data, pine(PCROSS), { ...ONE, ...days });
  assert.deepEqual([r.dates[0], r.dates.at(-1), r.equity.length, r.price.length], [date(60), date(140), 81, 81]);
  for (const [, entry, , exit] of brief(r)) assert.ok(entry >= date(60) && entry <= date(140) && (exit ?? '') <= date(140));
  assert.equal(r.equity[0], 100000);
  assert.ok(r.pine.plots.list[0].values.every(v => v !== null));
  assert.ok(Math.abs(r.stats.benchReturn - (data.stocks[0].close[140] / data.stocks[0].close[60] - 1) * 100) < 1e-9);
  const all = await run(data, pine(PCROSS), { ...FREE, ...days });
  assert.deepEqual(all.pine.perStock.map(s => s.code).sort(), ['1111', '3333']);    // 2222 在開始日之前就沒有交易了
});

test('Pine：不相信隔離區，時段之前的買賣一律不收', () => {
  const data = fromDailyDocs([doc('1111', wave(100))]), set = { ...ONE, ...span(date(50), '') };
  const r = summarize(data, set, [{ c: '1111', n: 100, t: [[10, 50, 60, 55, 100, 0, 'a', 'b'], [55, 50, 60, 55, 100, 0, 'a', 'b']], o: [[20, 50, 10, 0, 'a']] }], 'backtest');
  assert.deepEqual([r.trades.map(t => t.entry), r.open.length], [[date(55)], 0]);
});

test('真的資料：全市場選一段，兩種寫法都不越界，帳也對得起來', { skip: !real }, async () => {
  const D = real.dates.length, a = real.dates[Math.floor(D * 0.5)], b = real.dates[Math.floor(D * 0.8)], days = span(a, b);
  const r = backtest(CROSS, real, { ...FREE, positions: 20, capital: 1e6, discount: 60, ...days });
  assert.ok(r.dates[0] >= a && r.dates.at(-1) === b && r.trades.length > 5);
  for (const t of [...r.trades, ...r.open]) assert.ok(t.signal >= a && (t.exit ?? '') <= b);
  assert.ok(Math.abs(r.stats.final - 1e6 - [...r.trades, ...r.open].reduce((s, t) => s + t.pnl, 0)) < 1);
  const some = { ...real, stocks: real.stocks.filter((_, i) => i % 60 === 0) }, p = await run(some, pine(PCROSS), { ...FREE, ...days });
  assert.ok(p.stocks > 10 && p.dates[0] >= a && p.dates.at(-1) === b);
  for (const t of [...p.trades, ...p.open]) assert.ok(t.entry >= a && (t.exit ?? '') <= b);
});
