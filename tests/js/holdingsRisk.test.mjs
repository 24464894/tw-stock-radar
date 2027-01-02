// 持股分析：佔比、產業、跟 0050 比的波動。數字都是編的，答案用手算得出來。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../site/js/holdingsRisk.js';

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} 應該接近 ${b}`);
const day = i => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const N = 100, dates = Array.from({ length: N }, (_, i) => day(i));
// 0050 每天漲 1%、跌 1% 輪流；b 剛好兩倍；c 跟 0050 無關（兩天一換）
const wave = Array.from({ length: N - 1 }, (_, i) => (i % 2 ? -100 : 100)), other = wave.map((_, i) => (i % 4 < 2 ? 100 : -100));
const doc = { dates, stocks: { '0050': [1, wave], A: [1, wave], B: [1, wave.map(v => v * 2)], C: [1, other], NEW: [N - 20, wave.slice(0, 20)], LATE: [31, wave.slice(30)] } };
const s = (code, mv, more = {}) => ({ code, name: `名${code}`, mv, ...more });
const by = o => new Map(Object.entries(o).map(([code, industry]) => [code, { code, industry }]));

test('佔比、前三大、相當於平均分在幾檔、產業和對照的總市值', () => {
  const byCode = by({ 2330: '半導體業', 2454: '半導體業', '0050': 'ETF', '00679B': 'ETF', '00631L': 'ETF' });
  const market = R.marketShares([{ code: '2330', industry: '半導體業', mcap: 60 }, { code: '2317', industry: '其他電子業', mcap: 40 }, { code: '0050', industry: 'ETF', mcap: 999 }, { code: '1101', industry: '水泥工業' }]);
  assert.deepEqual([...market], [['半導體業', 60], ['其他電子業', 40]]);
  const a = R.spread([s('2330', 400), s('2454', 100), s('0050', 200), s('00679B', 100), s('00631L', 100), s('NVDA', 100, { usd: {} }), s('8888', null)], byCode, market);
  assert.deepEqual([a.mv, a.n, a.top.code, a.top.w, a.top3, a.usd], [1000, 6, '2330', 40, 70, 10]);
  near(a.even, 1 / (0.16 + 0.04 + 4 * 0.01));
  assert.deepEqual(a.groups.map(g => [g.key, g.w, g.market]).slice(0, 2), [['半導體業', 50, 60], ['etf', 20, null]]);
  assert.deepEqual(a.groups.slice(2).map(g => g.key).sort(), ['bond', 'geared', 'us']);
  assert.deepEqual(a.off, ['8888']);
  assert.equal(R.spread([s('1', null)], byCode).n, 0);
});

test('跟 0050 比：平均幅度、0050 動 1% 時動多少、每一檔佔多少波動', () => {
  const r = R.risk([s('A', 500), s('B', 500)], { doc });
  assert.deepEqual([r.ok, r.n, r.from, r.to, r.short, r.skipped], [true, N - 1, day(1), day(N - 1), [], 0]);
  near(r.beta, 1.5); near(r.corr, 1); near(r.me.move, 1.5); near(r.bench.move, 1);
  assert.deepEqual(r.rows.map(x => [x.code, Math.round(x.part * 1e6) / 1e6]), [['A', 33.333333], ['B', 66.666667]]);      // 各半的錢，兩倍的那檔佔三分之二
  near(r.pairs[0].corr, 1);
  const w = r.worst[0]; near(w.me, -1.5); near(w.cash, -15); near(w.bench, -1);
  const mix = R.risk([s('A', 500), s('C', 500)], { doc });
  near(mix.rows.reduce((t, x) => t + x.part, 0), 100); assert.ok(Math.abs(mix.pairs[0].corr) < 0.05);
  assert.ok(mix.me.vol < r.me.vol);
});

test('資料短的：不到 60 天的不算、從最短的開始，算得到不到一半就不說', () => {
  const r = R.risk([s('A', 800), s('NEW', 100), s('NONE', 50), s('NVDA', 50, { usd: {} })], { doc });
  assert.deepEqual([r.ok, r.cover, r.left], [true, 80, [{ code: 'NEW', why: 'new' }, { code: 'NONE', why: 'none' }, { code: 'NVDA', why: 'us' }]]);
  assert.equal(r.mv, 800);
  const late = R.risk([s('A', 800), s('LATE', 100)], { doc });
  assert.deepEqual([late.from, late.short], [day(31), ['LATE']]);
  const few = R.risk([s('A', 400), s('NEW', 600)], { doc });
  assert.deepEqual([few.ok, few.why, few.cover], [false, 'cover', 40]);
  assert.equal(R.risk([s('A', 1)], { doc: null }).ok, false);
});

test('有一檔那天不知道漲跌：用其他的平均代替；太多不知道或 0050 不知道，整天不算', () => {
  const hole = (list, i) => list.map((v, j) => (j === i ? null : v)), d = { dates, stocks: { '0050': [1, hole(wave, 5)], A: [1, wave], B: [1, hole(wave.map(v => v * 2), 9)] } };
  const big = R.risk([s('A', 500), s('B', 500)], { doc: d });
  assert.equal(big.skipped, 2);
  const small = R.risk([s('A', 900), s('B', 100)], { doc: d });
  assert.equal(small.skipped, 1); near(small.rows.reduce((t, x) => t + x.part, 0), 100);
});

test('從最高點跌最多的一次', () => {
  const d = R.drawdown([0.1, -0.5, 0.2, -0.5, 1], [1, 2, 3, 4, 5]);
  near(d.pct, -70); assert.deepEqual([d.from, d.to], [1, 4]);
  assert.equal(R.drawdown([0.1, 0.1], [1, 2]).pct, 0);
});

test('自己的 token 查來的：除權息和分割跟參考價比，停牌很久又差很多的不猜', () => {
  const m = R.longMoves({ px: [['2026-01-05', 100], ['2026-01-06', 98], ['2026-01-07', 49], ['2026-01-08', 50], ['2026-01-20', 80]], res: [['2026-01-06', 100, 96, 4, '息']], cut: [], split: [['2026-01-07', 98, 49]] });
  near(m.get('2026-01-06'), 98 / 96 - 1); near(m.get('2026-01-07'), 0); near(m.get('2026-01-08'), 50 / 49 - 1); assert.equal(m.get('2026-01-20'), null);
  // 本站有的用本站的，本站沒有的日子才補
  const px = dates.map((d, i) => [d, 100 * (i % 2 ? 1.01 : 1)]), r = R.risk([s('NEW', 1)], { doc, long: new Map([['NEW', { px, res: [], cut: [], split: [] }]]) });
  assert.deepEqual([r.ok, r.n, r.fm], [true, N - 1, true]);
});

test('美股：台灣的每一天用前一晚的收盤，乘當天匯率', () => {
  const bars = [['2026-01-05', 0, 0, 0, 100, 0, 50], ['2026-01-06', 0, 0, 0, 110, 0, 55], ['2026-01-07', 0, 0, 0, 110, 0, 55]], fx = { at: d => (d === '2026-01-08' ? 33 : 30) };
  const m = R.usMoves(bars, fx, ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-02-10']);
  assert.deepEqual([m.has('2026-01-05'), m.get('2026-01-06'), m.get('2026-02-10')], [false, null, null]);
  near(m.get('2026-01-07'), 0.1); near(m.get('2026-01-08'), 0.1);
});
