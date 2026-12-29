// Pine Script：靜態檢查、錯誤說明、跟手算和原本回測的對照、不偷看未來、惡意內容。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { openGuest } from './pineHost.mjs';

const root = new URL('../../site/', import.meta.url);
const load = f => import(new URL(`js/strategy/${f}`, root));
const { lintPine, explain, isPine, paint } = await load('pine/lint.js');
const { compileAny } = await load('compileAny.js');
const { prepare, adjusted, tickOf, costJob } = await load('pine/market.js');
const { summarize } = await load('pine/result.js');
const { PINE_EXAMPLES, PINE_BLANK, PINE_REF } = await load('pine/examples.js');
const { EXAMPLES, BLANK } = await load('examples.js');
const { backtest, cleanSettings } = await load('backtest.js');
const { compile } = await load('lang.js');
const { decode, fromDailyDocs } = await load('data.js');
const { highlight } = await load('../ui/strategy/editor.js');

const date = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const make = (bars, code = '1101') => fromDailyDocs([{ code, name: '測試股', market: 'TWSE', insti: [], margin: [], bars: bars.map((b, i) => [date(i), ...b]) }]);
const head = (args = '') => `//@version=6\nstrategy("t", overlay=true${args})\n`;
const TW = { initial_capital: 100000, commission_value: 0, slippage: 0 };
const guest = openGuest();
async function run(data, source, settings = {}, { mode = 'backtest', override } = {}) {
  const set = { universe: 'single', code: '1101', capital: 100000, discount: 100, slippage: 0, ...settings };
  const l = lintPine(source); assert.ok(l.ok, JSON.stringify(l.errors));
  const r = await guest.run({ source, ...prepare(data, set), names: l.pine.names, plots: set.universe === 'single', override: override ?? (set.cost === 'script' ? {} : TW) });
  if (r.fail) throw Object.assign(new Error('fail'), { fail: r.fail });
  return { rows: r.rows, out: summarize(data, set, r.rows, mode) };
}

test('收進來的 PineTS 沒有被改過，授權檔也在', () => {
  const dir = new URL('vendor/pinets/', root), notice = fs.readFileSync(new URL('NOTICE.md', dir), 'utf8');
  for (const f of ['pinets.min.browser.js', 'pinets.min.browser.js.map']) assert.ok(notice.includes(createHash('sha256').update(fs.readFileSync(new URL(f, dir))).digest('hex')), f);
  assert.match(fs.readFileSync(new URL('LICENSE', dir), 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE/);
});

test('分得出兩種寫法', () => {
  for (const e of PINE_EXAMPLES) assert.ok(isPine(e.source) && compileAny(e.source).pine, e.name);
  for (const s of [...EXAMPLES.map(e => e.source), BLANK, '', '買進: 收盤 > 5']) assert.equal(isPine(s), false);
  // 舊版網頁拿到 Pine 會說語法錯誤，不會當成自己的語法算出結果
  for (const e of [...PINE_EXAMPLES.map(x => x.source), PINE_BLANK, '//@version=5\nstrategy("x")']) assert.equal(compile(e).ok, false);
});

test('範例都能通過檢查、真的跑得動', async () => {
  const bars = Array.from({ length: 90 }, (_, i) => { const c = Math.round((50 + 8 * Math.sin(i / 6)) * 100) / 100; return [c, c + 0.5, c - 0.5, c, 5000]; });
  for (const e of [...PINE_EXAMPLES, { name: 'blank', source: PINE_BLANK }]) {
    const l = lintPine(e.source);
    assert.ok(l.ok, `${e.name} ${JSON.stringify(l.errors)}`);
    const { out } = await run(make(bars), e.source, {}, { override: l.pine.kind === 'indicator' ? {} : TW });
    assert.deepEqual([out.failed, out.warnings], [[], []], e.name);
  }
  for (const [, rows] of PINE_REF) for (const [use] of rows) {   // 速查裡的每一句都要能用
    const src = `${head()}a = close\nb = open\n${/^(plot|strategy\.\w+\()/.test(use) ? use : /^(\[|var )/.test(use) ? use : `x = ${use}`}`;
    await run(make(bars), src);
  }
});

test('寫錯會指出哪一行', () => {
  const cases = [
    ['strategy("x")\nstrategy.entry("L", strategy.long)', 1, /@version/], ['//@version=4\nstrategy("x")', 1, /v5 和 v6/],
    [`${head()}if close > open\nstrategy.entry("L", strategy.long)`, 4, /往右縮/], [`${head()}x := 1`, 3, /還沒宣告/],
    [`${head()}strategy.exit("X", "L", stopp=close)`, 3, /沒有「stopp」/], [`${head()}均線 = ta.sma(close, 5)`, 3, /英文/],
    [`${head()}import TradingView/ta/7 as t`, 3, /import/], ['//@version=6\nlibrary("a")', 2, /library/], ['//@version=6\nx = 1', 1, /找不到 strategy/],
    [`${head()}x = "abc`, 3, /引號/], [`${head()}f(a) =>\nx = 1`, 4, /往右縮/], [`${head()}for i = 0 to 3\nx = 1`, 4, /往右縮/],
  ];
  cases.push([`${head()}x = (close + \nplot(x)`, 3, /少了 \)/], [`${head()}x = close[1\nplot(x)`, 3, /少了 \]/]);     // 指出是哪一個左括號
  for (const [src, line, re] of cases) { const l = lintPine(src); assert.equal(l.ok, false, src); assert.equal(l.errors[0].line, line, src); assert.match(l.errors[0].message, re); }
  assert.match(lintPine('//@version=6\n' + ' '.repeat(20001)).errors[0].message, /太長/);
});

test('正確但比較少見的寫法不會誤擋', () => {
  for (const body of [
    'x = close > open ?\n     1 :\n     0', 'if close > open and\n     close > 5\n    x = 1', 'y = if close > open\n    1\nelse\n    2',
    'm = switch\n    close > 5 => 1\n    => 0', 'f(a, b = 2) =>\n    a + b\nx = f(close)', 'type P\n    float px\nvar P p = na\np.px := 5', '[a, b, c] = ta.macd(close, 12, 26, 9)\na := 1',
    'for i = 0 to 3\n    if i > 1\n        break', 'for [i, v] in array.from(1, 2)\n    v += 1', 'method g(float this) => this * 2', 'if close > open // 註解\n\n    // 註解\n    x = 1',
    'strategy.entry("L", strategy.long,\n  comment="進場")', 'x = "if (a" + \'//不是註解\'', 'enum T\n    a\n    b', 'while false\n    x = 1', 'if (close > open)\n\tstrategy.entry("L", strategy.long)',
  ]) { const l = lintPine(head() + body); assert.ok(l.ok, `${body}\n${JSON.stringify(l.errors)}`); }
});

test('PineTS 的錯誤翻得出來，而且指到程式裡的位置', async () => {
  const bars = Array.from({ length: 30 }, (_, i) => [10 + i, 11 + i, 9 + i, 10 + i, 1000]);
  const why = async body => {
    const src = head() + body;
    try { const { out } = await run(make(bars), src); return explain(out.failed[0], src); } catch (e) { if (!e.fail) throw e; return explain(e.fail.missing ? { message: `${e.fail.missing[0]} is not a function` } : e.fail.error, src); }
  };
  for (const [body, line, re] of [
    ['x = foo(close)', 3, /不認識「foo」/], ['\nplot(abc)', 4, /不認識「abc」/], ['x = ta.nosuch(close, 3)', 3, /ta\.nosuch/], ['x = 1\nx = 2', 3, /宣告了兩次/],
    ['while true\n    x = 1', undefined, /太多圈/], ['x = request.security("TWSE:TAIEX", "D", close)', undefined, /TAIEX/],
    ['x = request.security(syminfo.tickerid, "60", close)', undefined, /日線/], ['a = array.new_float(1)\nplot(array.get(a, 5))', undefined, /只有 1 個/], ['x = close.constructor', 3, /不能使用/],
  ]) { const e = await why(body); assert.match(e.message, re, `${body} → ${e.message}`); assert.equal(e.line, line, body); }
});

test('手算：市價單隔天開盤成交，手續費和證交稅', async () => {
  // 第 1 天收盤 11 > 10 → 第 2 天開盤 11 買 1000 股；第 3 天收盤 10.4 < 10.5 → 第 4 天開盤 12 賣
  const data = make([[10, 10, 10, 10, 9000], [10, 11, 10, 11, 9000], [11, 12.5, 11, 12.5, 9000], [12, 12, 10.4, 10.4, 9000], [12, 12, 12, 12, 9000], [12, 12, 12, 12, 9000]]);
  const src = `${head(', default_qty_value=1000')}if close > 10.5 and strategy.position_size == 0\n    strategy.entry("L", strategy.long)\nif close < 10.5\n    strategy.close("L")`;
  const { out } = await run(data, src);
  const t = out.trades[0];
  assert.deepEqual([out.trades.length, t.entry, t.entryPrice, t.exit, t.exitPrice, t.shares, t.bars], [1, date(2), 11, date(4), 12, 1000, 2]);
  // 11000×0.1425%=15.7→最低 20；12000×0.1425%=17.1→20；證交稅 12000×0.3%=36
  assert.equal(t.costs, 76); assert.equal(t.pnl, 924); assert.ok(Math.abs(t.ret - 924 / 11020 * 100) < 1e-9);
  // 每天的資產：買進後扣 20 元，收盤 12.5 → +1500，收盤 10.4 → -600；第 4 天收盤又成立一次 (12>10.5)，第 5 天開盤 12 再買
  assert.deepEqual(out.equity.map(Math.round), [100000, 100000, 101480, 99380, 100924, 100904]);
  assert.equal(out.open.length, 1);
});

test('手算：停損停利在盤中成交，跳空用開盤價', async () => {
  const src = `${head(', default_qty_value=1000')}if bar_index == 0\n    strategy.entry("L", strategy.long)\nstrategy.exit("X", "L", stop=9.5, limit=11, comment_loss="停損", comment_profit="停利")`;
  const go = async bar => { const { out } = await run(make([[10, 10, 10, 10, 9000], [10, 10.2, 9.9, 10, 9000], bar, [10, 10, 10, 10, 9000]]), src); const t = out.trades[0]; return [t.exit, t.exitPrice, t.reason]; };
  assert.deepEqual(await go([9.8, 10, 9.3, 9.9, 9000]), [date(2), 9.5, '停損']);
  assert.deepEqual(await go([9.0, 9.2, 8.8, 9.1, 9000]), [date(2), 9.0, '停損']);
  assert.deepEqual(await go([10.5, 11.4, 10.4, 11.2, 9000]), [date(2), 11, '停利']);
  assert.deepEqual(await go([11.5, 11.8, 11.3, 11.4, 9000]), [date(2), 11.5, '停利']);
});

test('放空和「照程式碼的成本」', async () => {
  const bars = [[10, 10, 10, 10, 9000], [10, 10, 10, 10, 9000], [9, 9, 9, 9, 9000], [8, 8, 8, 8, 9000], [8, 8, 8, 8, 9000]];
  const src = `${head(', default_qty_value=1000, initial_capital=50000, commission_type=strategy.commission.percent, commission_value=0.1')}if bar_index == 0\n    strategy.entry("S", strategy.short)\nif bar_index == 2\n    strategy.close("S")`;
  const tw = (await run(make(bars), src)).out, sc = (await run(make(bars), src, { cost: 'script' })).out;
  assert.equal(tw.trades[0].pnl, 2000 - 20 - 30 - 20);          // 放空的證交稅在賣出（進場）時收：10000×0.3%=30
  assert.equal(tw.pine.shorts, 1);
  assert.equal(sc.settings.capital, 50000); assert.ok(Math.abs(sc.trades[0].pnl - (2000 - 10 - 8)) < 1e-9);
  assert.ok(Math.abs(sc.stats.final - 51982) < 1e-6);
});

test('分割前的價格換算成現在的基準', () => {
  const s = make([[100, 100, 100, 100, 10], [100, 104, 98, 102, 10], [51, 52, 50, 52, 20, 1], [52, 53, 51, 53, 20, 1]]).stocks[0], a = adjusted(s);
  assert.equal(a.breaks, 1); assert.deepEqual(a.close.map(v => Math.round(v * 100) / 100), [50, 51, 52, 53]); assert.deepEqual(a.volume, [20000, 20000, 20000, 20000]);
  assert.deepEqual([9.9, 49, 99, 499, 999, 1500].map(p => tickOf('2330', p)), [0.01, 0.05, 0.1, 0.5, 1, 5]); assert.deepEqual([tickOf('0050', 49), tickOf('0050', 60)], [0.01, 0.05]);
});

test('隔離區送回來的東西不可信：亂填的數字和文字進不了結果', () => {
  const data = make(Array.from({ length: 5 }, () => [10, 10, 10, 10, 9000]));
  const evil = '<img src=x onerror=alert(1)>\u202e\u0000' + 'x'.repeat(500);
  const rows = [null, 5, { c: '9999', t: [[0, 1, 1, 9e8, 1e6, 0, 'x', 'x']] }, {
    c: '1101', cap: -5, w: [evil, {}], pos: 'a', p: 'zz', plots: { list: [{ title: evil, overlay: 1, values: ['a', Infinity, 3, {}, null] }, null, { values: 'no' }], other: -1 },
    t: [[0, 10, 1, 11, 100, 0, evil, evil], [0, 10, 99, 11, 100, 0, '', ''], [3, 10, 1, 11, 100, 0], [0, -1, 1, 11, 100], [0, 'a', 1, 11, 100], [0, 10, 1, 1e300, 1], ['0', 10, 1, 11, 5], 'x', null], o: [[0, NaN, 5], { length: 5 }],
  }, { c: '1101', t: [] }];
  const r = summarize(data, { universe: 'single', code: '1101' }, rows, 'backtest');
  assert.equal(r.trades.length, 1); assert.equal(r.open.length, 0);
  assert.ok(r.trades[0].reason.length <= 60 && !/[\u0000\u202e]/.test(r.trades[0].reason));
  assert.ok(Object.values(r.stats).every(v => v === null || Number.isFinite(v))); assert.ok(r.equity.every(Number.isFinite));
  assert.deepEqual([r.pine.plots.list.length, r.pine.plots.list[0].values, r.pine.plots.other], [1, [null, null, 3, null, null], 0]);
  for (const bad of [null, 'x', {}, [{ c: '1101', e: { message: { a: 1 } } }]]) assert.equal(summarize(data, { universe: 'single', code: '1101' }, bad, 'backtest').stats, undefined);
  assert.ok(!highlight(`//@version=6\nstrategy("<img src=x onerror=1>")\n<b>`).includes('<img'));
});

test('惡意程式碰不到 JavaScript', async () => {
  for (const name of ['fetch', 'WebSocket', 'Worker', 'postMessage', 'navigator']) assert.equal(guest.ctx[name], undefined);
  guest.ctx.hacked = 0;
  const data = make(Array.from({ length: 5 }, () => [10, 10, 10, 10, 9000]));
  for (const body of ['x = close.constructor.constructor("hacked=1")()', 'hacked := 1', 'x = this', 'fetch("https://a")', 'x = eval("hacked=1")', 'x = self', 'x = globalThis.hacked', 'x = close.__proto__',
    'x = ta.context', 'Function("hacked=1")()', 'x = strategy["constructor"]', 'x = str.format("{0}", close).constructor', 'x = `${hacked}`', 'x = close\n;hacked = 1', '*/ hacked=1 /*', 'x = "\\"+(hacked=1)+\\""', 'type constructor\n    int a\nx = constructor.new(1)',
    'x = array.from("a").context.pineTS', 'method f(int this) => this.constructor\ny = f(1)', 'import x/constructor/1 as y']) {
    await guest.run({ source: head() + body, ...prepare(data, { universe: 'single', code: '1101' }) });
    assert.equal(guest.ctx.hacked, 0, body);
  }
  // 沒有版本那一行時 PineTS 會當成 JavaScript 執行，所以一定要先擋掉
  assert.equal(lintPine('hacked = 1; strategy("x")').ok, false);
  assert.equal(lintPine('/* \n//@version=6x\n*/ strategy("x"); hacked = 1').ok, false);
});

// ---------------------------------------------------------------- 真實資料

const file = process.env.BUNDLE, real = file ? decode(JSON.parse(fs.readFileSync(file))) : null;
const CROSS = `${head(', default_qty_type=strategy.percent_of_equity, default_qty_value=50')}a = ta.sma(close, 5)\nb = ta.sma(close, 20)\nif ta.crossover(a, b)\n    strategy.entry("L", strategy.long)\nif ta.crossunder(a, b)\n    strategy.close("L")`;

test('均線交叉：每一檔的進出場日期和價格都跟原本的回測一樣', { skip: !real }, async () => {
  const own = compile('買進: 上穿(均線(5), 均線(20))\n賣出: 下穿(均線(5), 均線(20))'), big = 1e9;
  const { out } = await run(real, CROSS, { universe: 'all', capital: big, discount: 0 }, { override: { ...TW, initial_capital: big } });
  const mine = new Map(); for (const t of [...out.trades, ...out.open]) mine.set(t.code, [...(mine.get(t.code) || []), `${t.entry} ${t.entryPrice} ${t.exit}`]);
  // 兩條均線剛好相等時，原本的回測會受小數誤差影響，PineTS 有做四捨五入，所以不拿來比
  const tie = s => { const c = Array.from(s.close, v => Math.round(v * 100)), sum = (i, n) => c.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0); for (let i = 19; i < s.n; i++) if (4 * sum(i, 5) === sum(i, 20)) return true; return false; };
  let same = 0, trades = 0; const diff = [];
  for (const s of real.stocks) {
    if (adjusted(s).breaks || tie(s) || s.n <= own.prog.need) continue;   // 剛上市、天數不夠算指標的跳過
    const r = backtest(own.prog, real, { universe: 'single', code: s.code, capital: 10000, discount: 0, slippage: 0 });
    if (r.skipped.noTrade || r.skipped.limitUp || r.skipped.cash || r.sellBlocked || r.settings.capital !== 10000) continue;   // 我們會擋、Pine 不擋的情況
    const a = [...r.trades, ...r.open].map(t => `${t.entry} ${t.entryPrice} ${t.exit}`).sort().join('|'), b = (mine.get(s.code) || []).sort().join('|');
    trades += r.trades.length + r.open.length;
    if (a === b) same++; else diff.push([s.code, a, b]);
  }
  assert.ok(same > 1500 && trades > 1500, `${same} 檔 ${trades} 筆`);
  assert.deepEqual(diff.slice(0, 3), [], `${diff.length} 檔不同，${same} 檔相同`);
});

test('損益跟 PineTS 自己算的一樣（照程式碼的成本）', { skip: !real }, async () => {
  const src = CROSS.replace('default_qty_value=50', 'default_qty_value=50, commission_type=strategy.commission.percent, commission_value=0.1425, slippage=1').replace('b)\n    strategy.close("L")', 'b)\n    strategy.close("L")\nif bar_index == last_bar_index\n    log.info("x")\nplot(strategy.netprofit + strategy.openprofit, "np")');
  for (const code of ['2330', '2317', '0050', '6488', '2603']) {
    const { out } = await run(real, src, { code, cost: 'script' });
    const np = out.pine.plots.list.find(p => p.title === 'np').values.findLast(v => v !== null);
    assert.ok(Math.abs(out.stats.final - out.settings.capital - np) < 0.01, `${code} ${out.stats.final - out.settings.capital} ${np}`);
  }
});

test('不偷看未來：砍掉後面的資料，前面的交易不會變', { skip: !real }, async () => {
  const cut = Math.max(...Object.values(real.trading).map(c => c.indexOf(1))) + 70, days = real.dates.slice(0, cut);
  const some = real.stocks.filter(s => ['2330', '2317', '0050', '2603', '1101', '6488'].includes(s.code));
  const short = { dates: days, trading: Object.fromEntries(Object.entries(real.trading).map(([m, c]) => [m, c.slice(0, cut)])), stocks: some.map(s => { const n = s.day.findIndex(d => d >= cut), k = n < 0 ? s.n : n, o = { ...s, n: k }; for (const [key, v] of Object.entries(s)) if (ArrayBuffer.isView(v)) o[key] = v.subarray(0, k); return o; }) };
  for (const e of [...PINE_EXAMPLES.filter(x => lintPine(x.source).pine.kind === 'strategy').map(x => x.source), CROSS]) for (const s of some) {
    const pick = o => o.trades.filter(t => t.exit < days.at(-1)).map(t => `${t.entry} ${t.entryPrice} ${t.exit} ${t.exitPrice} ${t.shares}`);
    // 升降單位照期間最低價，砍掉資料可能會變，固定成一樣才比得出來
    const a = await run({ ...real, stocks: [s] }, e, { code: s.code }), b = await run({ ...short, stocks: short.stocks.filter(x => x.code === s.code) }, e, { code: s.code });
    if (adjusted(s).tick !== adjusted(short.stocks.find(x => x.code === s.code)).tick) continue;
    assert.deepEqual(pick(a.out), pick(b.out), `${s.code}\n${e.slice(0, 60)}`);
  }
});

test('選股：列出下個交易日要買的，舊設定不受影響', async () => {
  const bars = [[10, 10, 10, 10, 9000], [10, 10, 10, 10, 9000], [10, 11, 10, 11, 9000]];
  const s1 = (await run(make(bars), `${head()}if close > 10.5\n    strategy.entry("L", strategy.long)`, {}, { mode: 'screen' })).out;
  assert.deepEqual(s1.rows.map(r => [r.code, r.now, r.order]), [['1101', true, '下個交易日開盤買']]);
  const s2 = (await run(make(bars), `${head()}if close > 10.5\n    strategy.entry("L", strategy.long, stop=12)`, {}, { mode: 'screen' })).out;
  assert.deepEqual(s2.rows.map(r => [r.now, r.order]), [[false, '漲到 12 才買']]);
  assert.equal((await run(make(bars), `${head()}if close > 99\n    strategy.entry("L", strategy.long)`, {}, { mode: 'screen' })).out.rows.length, 0);
  assert.ok(!('cost' in cleanSettings({}))); assert.equal(cleanSettings({ cost: 'script' }).cost, 'script'); assert.ok(!('cost' in cleanSettings({ cost: 'x' })));
});

test('上色不會漏字', () => { for (const e of PINE_EXAMPLES) assert.equal(highlight(e.source).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), `${e.source}\n`); assert.ok(paint(PINE_BLANK).length > 10); });

test('完整歷史（單一股票、很多年）也跑得動，除權息那天不會被當成分割', async () => {
  const bars = Array.from({ length: 3000 }, (_, i) => { const c = Math.round((80 + 20 * Math.sin(i / 40)) * 20) / 20, p = i ? Math.round((80 + 20 * Math.sin((i - 1) / 40)) * 20) / 20 : c; return [c, c + 0.5, c - 0.5, c, 5000, i % 250 === 249 ? null : c - p]; });
  const day = i => new Date(Date.UTC(2010, 0, 1 + i)).toISOString().slice(0, 10);
  const data = fromDailyDocs([{ code: '1101', name: '測試股', market: 'TWSE', insti: [], margin: [], bars: bars.map((b, i) => [day(i), ...b]) }]);
  assert.equal(adjusted(data.stocks[0]).breaks, 0);
  const { out } = await run(data, PINE_EXAMPLES[0].source);
  assert.deepEqual([out.failed, out.warnings, out.dates.length], [[], [], 3000]);
  assert.ok(out.stats.trades > 5);
});

test('用滿資金時，隔天開盤變貴的買單會被取消（TradingView 的規則），要先提醒；範例用 90% 不會漏', async () => {
  const px = [10, 10, 10, 10, 10, 11, 11, 11], bars = px.map((c, i) => [c, c + 0.1, c - 0.1, c, 5000, i ? c - px[i - 1] : 0]);
  const src = q => `${head(`, default_qty_type=strategy.percent_of_equity, default_qty_value=${q}`)}if bar_index == 4\n    strategy.entry("L", strategy.long)`;
  assert.equal((await run(make(bars), src(100))).out.open.length, 0);
  assert.equal((await run(make(bars), src(90))).out.open.length, 1);
  assert.ok(lintPine(src(100)).warnings.some(w => w.includes('90%')));
  for (const s of [src(90), PINE_BLANK, ...PINE_EXAMPLES.map(e => e.source)]) assert.ok(!lintPine(s).warnings.some(w => w.includes('90%')), s);
});

test('股價漲了很多倍之後，早年的停損停利還是照程式寫的價格成交', async () => {
  // 14 元買、停損 13.16；後來漲到 2,000 元（升降單位 5 元）
  const px = [14, 14, 14, 13, 13, 13, 40, 160, 640, 2000], bars = px.map((c, i) => [i === 3 ? 14 : c, Math.max(c, i === 3 ? 14 : c), c, c, 5000, 0.01]);
  const data = make(bars.map((b, i) => (i < 6 ? [...b.slice(0, 5), i ? px[i] - px[i - 1] : 0] : [...b.slice(0, 5), px[i] - px[i - 1]])));
  const src = `${head(', default_qty_value=1000')}if bar_index == 0\n    strategy.entry("L", strategy.long)\nstrategy.exit("X", "L", stop=strategy.position_avg_price * 0.94)`;
  const { out } = await run(data, src);
  assert.equal(out.trades.length, 1);
  assert.ok(Math.abs(out.trades[0].exitPrice - 13.16) < 0.011, String(out.trades[0].exitPrice));
});

test('交易很多次以後，Pine 以為的錢要跟結果頁的錢一致，不會越買越多', async () => {
  // 每兩天進出一次、來回 300 次，股價不動：錢只會被成本慢慢吃掉
  const data = make(Array.from({ length: 600 }, () => [50, 50.5, 49.5, 50, 90000, 0]).map((b, i) => (i ? b : b.slice(0, 5))));
  const src = `${head(', default_qty_type=strategy.percent_of_equity, default_qty_value=90')}if strategy.position_size == 0\n    strategy.entry("L", strategy.long)\nelse\n    strategy.close("L")\nplot(strategy.equity, "eq")`;
  for (const code of ['1101', '0050']) {
    const set = { universe: 'single', code, capital: 1000000, discount: 60, slippage: 0.1 };
    const d = { ...data, stocks: [{ ...data.stocks[0], code }] };
    const r = await guest.run({ source: src, ...prepare(d, set), names: [], plots: true, ...costJob(set, false) });
    const out = summarize(d, set, r.rows, 'backtest'), eq = out.pine.plots.list[0].values.findLast(v => v !== null);
    assert.ok(out.trades.length > 290 && out.stats.final > 0 && out.pine.broke === 0, `${code} ${out.stats.final}`);
    assert.ok(Math.abs(Math.log(out.stats.final / eq)) < 0.1, `${code} 結果 ${out.stats.final} Pine ${eq}`);
    assert.ok(out.stats.exposure < 100, String(out.stats.exposure));
  }
});
