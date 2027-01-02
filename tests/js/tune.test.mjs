// 試不同數字：找得出哪些數字、換掉之後還是同一份策略、兩段互相看不到、數字跟單獨回測一樣、湊巧的會被點出來。
import test from 'node:test';
import assert from 'node:assert/strict';
import { openGuest } from './pineHost.mjs';

const load = f => import(new URL(`../../site/js/strategy/${f}`, import.meta.url));
const { knobs, suggest, valuesOf, withValues, combine, canOrder, say, MAX_RUNS, MAX_EACH } = await load('tune.js');
const { sweep, split, pineParts, pineRows, MIN_DAYS } = await load('tuneRun.js');
const { judge, findings, agree } = await load('tuneResult.js');
const { backtest } = await load('backtest.js');
const { fromDailyDocs } = await load('data.js');
const { compile } = await load('lang.js');
const { lintPine } = await load('pine/lint.js');
const { EXAMPLES, BLANK } = await load('examples.js');
const { PINE_EXAMPLES } = await load('pine/examples.js');

const date = i => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
/** 固定種子的亂數股價：沒有任何規律，所以再好看的數字都是湊巧 */
function noise(n, seed = 7) { let x = seed, c = 50; const next = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; return Array.from({ length: n }, (_, i) => { const o = c; c = Math.max(5, Math.round(c * (1 + (next() - 0.5) * 0.06) * 100) / 100); return [date(i), o, Math.max(o, c) + 0.3, Math.min(o, c) - 0.3, c, 5000]; }); }
const data = n => fromDailyDocs([{ code: '1111', name: '甲', market: 'TWSE', insti: [], margin: [], bars: noise(n) }]);
const ONE = { universe: 'single', code: '1111', capital: 100000, discount: 60, slippage: 0.1 };
const CROSS = EXAMPLES[0].source, shown = s => knobs(s).map(k => say(k, k.value));

test('找得出可以換的數字，一樣的寫法一起換', () => {
  assert.deepEqual(shown(CROSS), ['短 = 5', '長 = 20', '停損 8%', '成交量 > 500']);
  assert.deepEqual(knobs(CROSS).slice(0, 2).map(k => [k.whole, k.length, k.min, k.max]), [[true, true, 1, 250], [true, true, 1, 250]]);
  const kd = knobs('買進: 上穿(k(9), d(9)) 而且 k(9) < 30\n賣出: k(9) > 70 或 收盤 < 收盤[1]');
  assert.deepEqual(kd.map(k => [say(k, k.value), k.spans.length]), [['k(9)', 4], ['k(9) < 30', 1], ['k(9) > 70', 1]]);      // [1] 是昨天，不算
  assert.deepEqual(shown('買進: 變化率(融資, 5) < -5\n停損: 布'), ['變化率(融資, 5)', '變化率(融資, 5) < -5']);
  const two = knobs('買進: 收盤 < 布林下軌(20, 2) 或 均線(成交量, 20) > 300 # 註解 99');
  assert.deepEqual(two.map(k => [say(k, k.value), k.whole === true]), [['布林下軌(20, 2)', true], ['均線(成交量, 20)', true], ['布林下軌(20, 2)', false], ['均線(成交量, 20) > 300', false]]);
  assert.deepEqual(knobs('買進: 收盤 > 開盤'), []);
});

test('Pine 只換 input 的數字', () => {
  const src = '//@version=6\nstrategy("x")\nint a = input.int(title="甲, 乙", defval=14, minval=2, maxval=50)\nb = input(2.5, "乙")\nc = input.float(-0.5)\nd = input.int(20, "丙", options=[10, 20, 50])\ne = input.source(close, "s")\nf = input(true)\n// g = input.int(3)\nx = ta.sma(close, a)\nif ta.crossover(close, d)\n    strategy.entry("L", strategy.long)\n';
  assert.deepEqual(knobs(src).map(k => [say(k, k.value), Boolean(k.whole), Boolean(k.length), k.min, k.max, k.options]),
    [['甲, 乙 = 14', true, true, 2, 50, undefined], ['乙 = 2.5', false, false, undefined, undefined, undefined], ['c = -0.5', false, false, undefined, undefined, undefined], ['丙 = 20', true, false, undefined, undefined, [10, 20, 50]]]);
  assert.equal(withValues(src, [knobs(src)[0], knobs(src)[2]], [7, 1.5]), src.replace('defval=14', 'defval=7').replace('input.float(-0.5)', 'input.float(1.5)'));
  assert.deepEqual(valuesOf(knobs(src)[3], { from: 10, to: 30, step: 1 }), [10, 20]);
  assert.deepEqual(knobs('//@version=6\nindicator("x")\na = input.int(5)\nplot(a)'), []);      // 指標沒有買賣
});

test('每個範例的預設範圍都能直接跑，換回原本的數字就是原本的策略', () => {
  for (const e of [...EXAMPLES, { source: BLANK }, ...PINE_EXAMPLES]) for (const k of knobs(e.source)) {
    const vs = valuesOf(k, suggest(k, e.source));
    assert.ok(vs.includes(k.value) && vs.length >= 3 && vs.length <= 9, `${e.name} ${say(k, k.value)} ${vs}`);
    assert.equal(withValues(e.source, [k], [k.value]), e.source);
    for (const v of vs) { const s = withValues(e.source, [k], [v]); assert.ok(lintPine(s).ok || compile(s).ok, `${e.name} ${say(k, v)}`); }
  }
});

test('範圍填錯會說哪裡錯，組數有上限', () => {
  const [a, b, stop] = knobs(CROSS), bad = (k, r, want) => assert.throws(() => valuesOf(k, r), want);
  bad(a, { from: '', to: 9, step: 1 }, /都要填數字/); bad(a, { from: 9, to: 1, step: 1 }, /要比「從」大/); bad(a, { from: 1, to: 9, step: 0 }, /大於 0/); bad(a, { from: 1, to: 9, step: 0.5 }, /只能用整數/);
  bad(a, { from: 0, to: 9, step: 1 }, /1 到 250/); bad(b, { from: 1, to: 1000, step: 1 }, /250/); bad(stop, { from: 1, to: 60, step: 1 }, new RegExp(`最多 ${MAX_EACH}`));
  assert.deepEqual(valuesOf(stop, { from: '0.1', to: '0.5', step: '0.1' }), [0.1, 0.2, 0.3, 0.4, 0.5]);
  const many = Array.from({ length: 11 }, (_, i) => i + 1);
  assert.throws(() => combine(CROSS, [a, b], [many, many]), new RegExp(`121 組，一次最多 ${MAX_RUNS}`));
  assert.throws(() => combine(CROSS, [stop], [[50, 120]]), /停損 120% 不能用/);
  assert.throws(() => combine(CROSS, [a], [[5]]), /至少/);
  // 短天期不小於長天期的跳過
  assert.equal(canOrder([a, b], [[1, 2, 3], [5, 10]]), false);
  assert.equal(canOrder([a, stop], [[1, 9], [2, 8]]), false);
  const c = combine(CROSS, [a, b], [[5, 10, 15], [5, 10, 20]], { order: true });
  assert.deepEqual([c.runs.map(r => r.v), c.skipped], [[[5, 10], [5, 20], [10, 20], [15, 20]], 5]);
  assert.match(c.sources[1], /短 = 5\n長 = 20/);
});

test('兩段的每個數字都跟單獨回測一樣，每一組從同一天開始', () => {
  const d = data(400), [a, b] = knobs(CROSS), c = combine(CROSS, [a, b], [[3, 5], [20, 60]]), seen = [];
  const r = sweep(c.sources, d, ONE, 70, (at, of) => seen.push([at, of]));
  assert.deepEqual(seen, [[1, 4], [2, 4], [3, 4], [4, 4]]);
  assert.equal(r.parts[0].start, date(60));                                   // 60 日均線的交叉要 61 天
  assert.deepEqual([r.parts[0].days + r.parts[1].days, r.parts[1].end], [340, date(399)]);
  assert.equal(Date.parse(r.parts[1].start) - Date.parse(r.parts[0].end), 864e5);
  c.sources.forEach((s, i) => r.parts.forEach((p, k) => {
    const one = backtest(compile(s).prog, d, { ...ONE, period: 'custom', start: p.start, end: p.end }), got = r.rows[i][k];
    assert.deepEqual([got.ret, got.dd, got.n, got.win], [one.stats.totalReturn, one.stats.maxDrawdown, one.trades.length + one.open.length, one.stats.winRate]);
    assert.equal(one.dates[0], p.start); assert.equal(p.bench, one.stats.benchReturn);
  }));
  // 驗證段的股價怎麼變，挑選段都一樣
  const other = data(400), cut = other.dates.indexOf(r.parts[1].start);
  for (const key of ['open', 'high', 'low', 'close']) for (let i = cut; i < 400; i++) other.stocks[0][key][i] *= 3;
  assert.deepEqual(sweep(c.sources, other, ONE, 70).rows.map(x => x[0]), r.rows.map(x => x[0]));
});

test('時間太短就說太短；有一組跑不起來不影響其他組', () => {
  assert.throws(() => split(Array.from({ length: 50 }, (_, i) => date(i)), 70), new RegExp(`一段最少 ${MIN_DAYS} 天`));
  assert.throws(() => sweep([CROSS, CROSS], data(60), ONE, 70), /太短/);
  const j = judge([{ v: [1], at: [0], a: { ret: 1, dd: -1, n: 50 }, b: { ret: 1, dd: -1, n: 50 } }, { v: [2], at: [1], a: { error: 'x' }, b: { error: 'x' } }]);
  assert.deepEqual([j.list.length, j.failed], [1, 1]);
});

test('Pine 也一樣：兩段分開跑，跟單獨回測一樣', async () => {
  const { prepare } = await load('pine/market.js'), { summarize } = await load('pine/result.js'), guest = openGuest(), TW = { initial_capital: 100000, commission_type: 'percent', slippage: 0 };
  const d = data(260), src = PINE_EXAMPLES[0].source, [a, b] = knobs(src), c = combine(src, [a, b], [[3, 5], [10, 20]]), { parts, jobs } = pineParts(d, ONE, 60, 4), sets = [];
  assert.deepEqual(parts.map(p => p.days), [156, 104]);
  const go = async (source, job) => (await guest.run({ source, ...job, override: TW, twCost: true })).rows;
  for (const s of c.sources) { const pair = []; for (const job of jobs) pair.push(await go(s, job)); sets.push(pair); }
  const r = pineRows(d, ONE, parts, sets);
  for (const [i, s] of c.sources.entries()) for (const [k, p] of parts.entries()) {
    const set = { ...ONE, period: 'custom', start: p.start, end: p.end }, one = summarize(d, set, await go(s, prepare(d, set)), 'backtest');
    assert.deepEqual([r.rows[i][k].ret, r.rows[i][k].n], [one.stats.totalReturn, one.trades.length + one.open.length]);
  }
  assert.ok(r.rows.some(x => x[0].n > 0) && r.rows.some(x => x[1].n > 0));
  assert.throws(() => pineParts(d, ONE, 60, 1e6), /最多試/);
  assert.throws(() => pineRows(d, ONE, parts, [[[{ c: '1111', e: { message: 'boom' } }], []]]), /boom/);
});

const row = (at, a, b, more = {}) => ({ v: at.map(x => x + 1), at, a: { ret: a, dd: -10, n: 50, ...more.a }, b: { ret: b, dd: -5, n: 20, ...more.b } });
const RUN = { parts: [{ days: 700 }, { days: 300 }], settings: { universe: 'single' } }, K = [{ pre: '短 = ', post: '', title: '短' }];

test('點得出可能是湊巧的', () => {
  // 一個尖峰：旁邊都普通，換一段就賠
  const spike = [2, 3, 40, 2, 1, 3, 2, 4].map((v, i) => row([i], v, i === 2 ? -6 : 3 + i)), j = judge(spike), said = findings(K, RUN, j).join('\n');
  assert.deepEqual([j.list[0].v, j.list[0].rank, j.list[0].flags], [[3], [1, 8], ['loss', 'lonely']]);
  assert.match(said, /短 = 3，報酬 \+40\.00%。到了驗證段是 -6\.00%，8 組裡排第 8。.*湊巧/); assert.match(said, /改一點點成績就變樣/); assert.match(said, /一共試了 8 組/);
  // 一片都好、後面也還在前面：不說湊巧，但也不說會賺
  const hill = [1, 8, 12, 14, 13, 9, 2, 1].map((v, i) => row([i], v, v / 2)), g = judge(hill), calm = findings(K, RUN, g).join('\n');
  assert.deepEqual([g.list[0].flags, Math.round(g.agree * 100)], [[], 100]); assert.doesNotMatch(calm, /湊巧|隨便選/); assert.match(calm, /不代表以後也會/); assert.match(calm, /不保證未來/);
  // 兩段名次反過來
  const flip = judge([1, 2, 3, 4, 5, 6, 7, 8].map((v, i) => row([i], v, 9 - v)));
  assert.equal(flip.agree, -1); assert.ok(flip.list[0].flags.includes('drop')); assert.match(findings(K, RUN, flip).join('\n'), /幾乎沒有關係/);
  // 交易太少、時間太短、全部賠、結果都一樣、沒有交易
  const few = judge([1, 2, 3].map((v, i) => row([i], v, v, { b: { n: 3 } }))), short = findings(K, { ...RUN, parts: [{ days: 100 }, { days: 50 }] }, few).join('\n');
  assert.match(short, /每一組的交易都太少/); assert.match(short, /只有 50 個交易日.*FinMind/);
  assert.match(findings(K, RUN, judge([row([0], -3, 2), row([1], -5, 1)]))[0], /問題不在數字/);
  assert.match(findings(K, RUN, judge([row([0], 5, 2), row([1], 5, 2)]))[0], /結果都一樣/);
  assert.match(findings(K, RUN, judge([0, 1].map(i => row([i], 0, 0, { a: { n: 0 }, b: { n: 0 } }))))[0], /沒有任何交易/);
  assert.equal(agree([1, 2, 3], [1, 2, 3]), null);
});

test('換一種排法：報酬一樣高時，跌得少的排前面', () => {
  const rows = [row([0], 20, 5, { a: { dd: -40 } }), row([1], 18, 4, { a: { dd: -6 } })];
  assert.deepEqual([judge(rows, 'ret').list[0].v, judge(rows, 'ratio').list[0].v], [[1], [2]]);
});

test('沒有規律的股價：挑出來的第 1 名，提醒一定會出現', () => {
  const [a, b] = knobs(CROSS);
  for (const seed of [7, 11, 23]) {
    const d = fromDailyDocs([{ code: '1111', name: '甲', market: 'TWSE', insti: [], margin: [], bars: noise(900, seed) }]), c = combine(CROSS, [a, b], [[3, 5, 7, 9], [10, 20, 30, 40]]), r = sweep(c.sources, d, ONE, 70);
    const j = judge(r.rows.map(([x, y], i) => ({ ...c.runs[i], a: x, b: y }))), said = findings([a, b], r, j);
    assert.ok(j.list[0].flags.length > 0 || j.list[0].a.ret <= 0, String(seed)); assert.ok(said.length >= 3);
  }
});
