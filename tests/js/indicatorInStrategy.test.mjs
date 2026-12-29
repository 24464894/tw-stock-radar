// 指標當策略的條件：內建的每一個都有答案、中文和 Pine 算出來一樣、自己寫的附進策略後數字對、改過或刪掉原本的不影響策略。
import test from 'node:test';
import assert from 'node:assert/strict';
import { openGuest } from './pineHost.mjs';

const root = new URL('../../site/js/', import.meta.url), load = f => import(new URL(f, root));
const { compile } = await load('strategy/lang.js'), { compileAny } = await load('strategy/compileAny.js');
const { split, join } = await load('strategy/attached.js'), { attach } = await load('strategy/mine.js');
const { PICKS, pick, picks, cleanPick } = await load('strategy/picks.js'), { STUDIES, STUDY } = await load('studies.js');
const W = await load('strategy/wire.js'), P = await load('indicator/parts.js');
const { INDICATOR_EXAMPLES, INDICATOR_BLANK } = await load('indicator/examples.js'), { PINE_EXAMPLES, PINE_BLANK } = await load('strategy/pine/examples.js');
const { fromDailyDocs } = await load('strategy/data.js'), { prepare } = await load('strategy/pine/market.js'), { signals } = await load('strategy/engine.js');
const { backtest, screenLatest } = await load('strategy/backtest.js'), { makeContext } = await load('workbench.js'), { lintPine } = await load('strategy/pine/lint.js');
const { EXAMPLES, BLANK } = await load('strategy/examples.js');

const guest = openGuest(), date = i => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
// 固定的假資料：有趨勢、有震盪，每天都不一樣
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const BARS = (() => { let c = 60; return Array.from({ length: 320 }, (_, i) => { const o = c + (rnd() - .5), n = Math.max(20, c + Math.sin(i / 11) * .9 + (rnd() - .5) * 2.4), r = v => Math.round(v * 100) / 100; c = n; return [date(i), r(o), r(Math.max(o, n) + rnd()), r(Math.min(o, n) - rnd()), r(n), Math.round(800 + rnd() * 4000)]; }); })();
const doc = (bars = BARS, code = '1101') => ({ code, name: '測試股', market: 'TWSE', insti: [], margin: [], bars });
const data = fromDailyDocs([doc()]), SET = { universe: 'single', code: '1101', capital: 1000000, discount: 100, slippage: 0 };

/** 一個中文算式每天的數字：借用「排序」那一格拿出來 */
const values = (expr, d = data, more = '') => { const c = compile(`買進: 收盤 > 0\n最長持有: 5\n排序: ${expr}\n${more}`); assert.ok(c.ok, `${expr} ${JSON.stringify(c.errors)}`); return signals(c.prog, d.stocks[0]).rank; };
const truth = (expr, d = data) => { const c = compile(`買進: ${expr}\n最長持有: 5`); assert.ok(c.ok, `${expr} ${JSON.stringify(c.errors)}`); return signals(c.prog, d.stocks[0]).buy; };
/** 跟網站一樣的路：編譯 → 隔離區算指標 → 接上數字 */
async function withOwn(source, d = data, set = SET, mode = 'backtest') {
  const c = compile(source); assert.ok(c.ok, JSON.stringify(c.errors));
  const { days, stocks } = prepare(d, set, mode), out = [];
  for (const i of c.prog.indicators) { const r = await guest.run({ source: i.source, inputs: i.inputs, values: i.lines, names: lintPine(i.source).pine.names, days, stocks }); assert.ok(r.rows && !r.rows[0].e, JSON.stringify(r).slice(0, 400)); out.push({ name: i.name, rows: r.rows }); }
  return { prog: c.prog, data: attach(c.prog, d, out), c };
}
async function pineValues(source, titles) {
  const { days, stocks } = prepare(data, SET, 'backtest'), r = await guest.run({ source, days, stocks, plots: true, names: lintPine(source).pine?.names });
  assert.ok(r.rows && !r.rows[0].e, `${JSON.stringify(r.fail ?? r.rows[0].e)}\n${source}`);
  return titles.map(t => r.rows[0].plots.list.find(p => p.title === t)?.values);
}
const near = (a, b, tol, say) => { let worst = 0; for (let i = a.length - 60; i < a.length; i++) { const x = a[i], y = b[i], none = v => v === null || v === undefined || Number.isNaN(v); if (none(x) && none(y)) continue; worst = Math.max(worst, Math.abs(x - y) / Math.max(1, Math.abs(x))); assert.ok(Math.abs(x - y) / Math.max(1, Math.abs(x)) <= tol, `${say} 第 ${i} 根：${x} / ${y}`); } return worst; };

test('線圖上的每一個內建指標，都要說在策略裡怎麼用，或為什麼不能用', () => {
  assert.deepEqual(Object.keys(PICKS).sort(), STUDIES.map(s => s.key).sort(), '線圖加了新指標，請在 strategy/picks.js 加一列');
  for (const { key } of STUDIES) {
    const d = pick(key); if (d.no) { assert.ok(d.no.length > 5 && !PICKS[key].zh, key); continue; }
    const p = cleanPick(d.params), zh = PICKS[key].zh(p); assert.deepEqual(Object.keys(zh).sort(), d.lines.map(l => l.id).sort(), key);
    for (const how of ['and', 'or', 'only']) for (const side of ['buy', 'sell']) {
      const r = W.addCondition(BLANK, { what: { key }, cond: d.first, side, how }); assert.ok(compile(r.source).ok, `${key} ${r.source} ${JSON.stringify(compile(r.source).errors)}`);
      if (pick(key, true).no) assert.throws(() => W.addCondition(PINE_BLANK, { what: { key }, cond: d.first, side, how }), /中文/);
      else { const q = W.addCondition(PINE_BLANK, { what: { key }, cond: d.first, side, how }); assert.ok(compileAny(q.source).ok, `${key} ${q.source}`); }
    }
  }
  for (const { key } of STUDIES) assert.doesNotThrow(() => cleanPick(pick(key).params, null), '線圖上沒有開這個指標時');
  assert.equal(picks(false).flatMap(g => g[1]).length, STUDIES.length);
});

test('中文寫法算出來的，跟線圖上畫的一樣', () => {
  const x = makeContext(doc(), 'D');
  // 每條線在 studies.js 的 series 裡是第幾個
  const AT = { ma: { a: 0, b: 1 }, boll: { u: 1, m: 2, l: 3 }, kd: { k: 0, d: 1 }, macd: { o: 0, f: 1, a: 2 }, dmi: { p: 0, m: 1, x: 2 }, sar: { v: 0 }, vwma: { v: 0 }, ichimoku: { a: 1, b: 2, conv: 3, base: 4 }, cci: { v: 0 }, wr: { v: 0 }, roc: { v: 0 }, bias: { v: 0 }, psy: { v: 0 }, mfi: { v: 0 }, atr: { v: 0 }, bollbw: { v: 0 }, obv: { v: 0 } };
  for (const [key, at] of Object.entries(AT)) {
    const d = pick(key), p = cleanPick(d.params), draw = STUDY[key].build(x, key === 'ma' ? { a: 5, b: 20, c: 0, d: 0, e: 0, f: 0, type: 'SMA' } : Object.fromEntries(STUDY[key].params.map(q => [q.k, q.def]))).series, zh = PICKS[key].zh(p);
    for (const [id, k] of Object.entries(at)) near(values(zh[id]), draw[k].values, key === 'atr' ? 1e-4 : 1e-9, `${key} ${id}`);
  }
  const st = STUDY.supertrend.build(x, { n: 10, m: 3 }).series; near(values('超級趨勢(10, 3)'), st[0].values.map((v, i) => v ?? st[1].values[i]), 1e-9, '超級趨勢');
  const marks = STUDY.patterns.build(x).series[0].items; let n = 0;
  for (const [k, name] of PICKS.patterns.params[0].options) { const days = marks.filter(m => m.text === name).map(m => m.i), got = truth(PICKS.patterns.zh({ kind: k }).v); assert.deepEqual([...got].flatMap((v, i) => (v ? [i] : [])), days, name); n += days.length; }
  assert.ok(n > 10, '假資料裡要真的有型態');
});

test('Pine 寫法跟中文寫法算出來一樣', async () => {
  for (const { key } of STUDIES) {
    const d = pick(key, true); if (d.no || key === 'patterns') continue;
    const p = cleanPick(d.params), zh = PICKS[key].zh(p), pine = PICKS[key].pine(p, 'i1_');
    const src = `//@version=6\nindicator("t")\n${pine.setup.join('\n')}\n${d.lines.map(l => `plot(${pine[l.id]}, "x_${l.id}")`).join('\n')}\n`, got = await pineValues(src, d.lines.map(l => `x_${l.id}`));
    // OBV：Pine 用股、我們用張，而且起點不同，比每天的變化
    // SAR：碰到線的那幾天，TradingView 的規則跟線圖差一點（選單裡有說），只要求在多方還是空方幾乎都一樣
    if (key === 'sar') { const a = values(zh.v), c = BARS.map(b => b[4]), bad = c.filter((v, i) => i > 20 && (v > a[i]) !== (v > got[0][i])).length; assert.ok(bad < 10, `SAR 有 ${bad} 天方向不一樣`); assert.ok(d.note); continue; }
    d.lines.forEach((l, k) => { const v = key === 'obv' ? got[k].map((a, i) => (i ? (a - got[k][i - 1]) / 1000 : 0)) : got[k]; near(key === 'obv' ? values(`變化(${zh[l.id]})`) : values(zh[l.id]), v, 1e-3, `${key} ${l.id}`); });
  }
  const kinds = PICKS.patterns.params[0].options.map(o => o[0]), got = await pineValues(`//@version=6\nindicator("t")\n${kinds.map(k => `plot((${PICKS.patterns.pine({ kind: k }).v}) ? 1 : 0, "x_${k}")`).join('\n')}\n`, kinds.map(k => `x_${k}`));
  // 剛好等於兩倍這種邊界，兩邊的小數誤差處理不同，最多差一天
  kinds.forEach((k, i) => { const z = truth(PICKS.patterns.zh({ kind: k }).v), bad = got[i].filter((v, j) => j > 5 && v !== z[j]).length; assert.ok(bad <= 1, `${k} 有 ${bad} 天不一樣`); });
});

test('自己寫的指標附進中文策略：數字跟內建的一樣，調過的參數也算進去', async () => {
  const RSI = INDICATOR_EXAMPLES.find(e => e.name === 'RSI 變色').source;
  const r = W.addCondition('停損: 8%\n最長持有: 9\n', { what: { name: 'RSI 變色', source: RSI, p: { n: 6 } }, cond: ['o1', '<', 40], side: 'buy', how: 'and' });
  assert.equal(compileAny(r.source).pine, undefined, '附上 Pine 指標之後還是中文策略');
  const a = await withOwn(r.source), b = compile('買進: rsi(6) < 40\n停損: 8%\n最長持有: 9').prog;
  assert.deepEqual(signals(a.prog, a.data.stocks[0]).buy, signals(b, data.stocks[0]).buy);
  assert.deepEqual(backtest(a.prog, a.data, SET).trades, backtest(b, data, SET).trades);
  assert.ok(backtest(b, data, SET).trades.length > 2);
  assert.deepEqual(screenLatest(a.prog, a.data, { ...SET, universe: 'all' }).rows.map(x => x.code), screenLatest(b, data, { ...SET, universe: 'all' }).rows.map(x => x.code));
  assert.throws(() => backtest(a.prog, data, SET), /還沒有算好/);
  // 只算一段時間：結束日之後的資料沒有交給指標，結果也要一樣
  const cut = { ...SET, period: 'custom', start: date(100), end: date(200) }, c = await withOwn(r.source, data, cut);
  assert.deepEqual(backtest(c.prog, c.data, cut).trades, backtest(b, data, cut).trades);
});

test('訊號可以直接當條件，跟自己算的同一天', async () => {
  const e = INDICATOR_EXAMPLES.find(x => x.name === 'KD 交叉標記'), a = await withOwn(join('買進: 指標("KD 交叉標記", "黃金交叉")\n賣出: 指標(「KD 交叉標記」, “死亡交叉”)\n', [{ name: 'KD 交叉標記', source: e.source, p: {} }]));
  const g = signals(a.prog, a.data.stocks[0]), k = truth('上穿(k(9), d(9)) 而且 k(9) < 30');
  assert.ok(g.buy.reduce((s, v) => s + v, 0) > 1); assert.deepEqual([...g.buy].slice(80), [...k].slice(80));
});

test('有分割的股票：畫在股價上的線換回當天的價格', async () => {
  const bars = BARS.map((b, i) => (i < 200 ? [b[0], ...b.slice(1, 5).map(v => Math.round(v * 400) / 100), b[5]] : b)), d = fromDailyDocs([doc(bars)]);
  const src = '//@version=6\nindicator("均線", overlay=true)\nplot(ta.sma(close, 5), "五日")\n', a = await withOwn(join('買進: 收盤 > 指標("均線")\n排序: 指標("均線")\n最長持有: 3', [{ name: '均線', source: src }]), d);
  const g = signals(a.prog, a.data.stocks[0]).rank, own = values('均線(5)', d);
  for (const i of [50, 150, 199, 210, 300]) assert.ok(Math.abs(g[i] - own[i]) < .02, `${i} ${g[i]} ${own[i]}`);
});

test('放進 Pine 策略：每個範例都放得進去，每條線跟指標自己跑出來的一樣', async () => {
  for (const e of [...INDICATOR_EXAMPLES, { name: '空白', source: INDICATOR_BLANK }]) {
    const parts = P.partsOf(e.source); assert.ok(parts.ok && parts.lines.length, e.name);
    const { code, names } = P.inline(e.source, { prefix: 'i1_', version: 6 }), { days, stocks } = prepare(data, SET, 'backtest');
    const own = await guest.run({ source: P.probe(e.source), values: parts.lines.map(l => l.id), days, stocks }); assert.ok(!own.rows[0].e, e.name);
    const mixed = `//@version=6\nstrategy("t")\n// 策略自己也有一樣的名稱\nshortMa = 1.0\nr = 2.0\nn = 3\nk = 4.0\n${code}\n${parts.lines.map(l => `plot(${l.kind === 'bool' ? `${names[l.id]} ? 1 : 0` : names[l.id]}, "tn:${l.id}")`).join('\n')}\n`;
    const got = await guest.run({ source: mixed, values: parts.lines.map(l => l.id), days, stocks }); assert.ok(got.rows && !got.rows[0].e, `${e.name} ${JSON.stringify(got.fail ?? got.rows[0].e)}\n${mixed}`);
    assert.deepEqual(got.rows[0].v, own.rows[0].v, e.name);
  }
});

test('改名不會改錯：函式、參數名稱、型別欄位、同名的內建參數、一行好幾句', async () => {
  const src = `//@version=6
indicator("難的", overlay=true, max_bars_back=100)
type Box2
    float top = 0
    int age
// 這裡的 color、title 是參數名稱，也是變數名稱
color c1 = color.red
title = 5
len = input.int(defval=10, title="天數"), mult = input.float(2.0, "倍數")
avg(src, int len = 5) =>
    s = 0.0
    for i = 0 to len - 1
        s += src[i]
    s / len
band(x, y) =>
    hi = x + y
    lo = x - y
    [hi, lo]
var float last = na
var Box2 b = Box2.new(top = 1, age = 2)
[hi, lo] = band(avg(close, len = len), ta.atr(len) * mult)
if close > hi
    last := close
    b.top := high
top = b.top
lab = "len, hi"
p1 = plot(hi, title="上", color=c1)
p2 = plot(lo, color=c1,
     title = "下") // 換行
fill(p1, p2, color=color.new(c1, 90), title="中間")
plot(top + title, "頂")
plotshape(close > hi and
     close > open, title="突破", style=shape.circle, text="len")
plotchar(low, "低", "•", location.absolute)
`;
  const parts = P.partsOf(src); assert.deepEqual(parts.lines.map(l => [l.title, l.kind, l.over]), [['上', 'num', true], ['下', 'num', true], ['頂', 'num', true], ['突破', 'bool', false], ['低', 'num', true]]);
  const { days, stocks } = prepare(data, SET, 'backtest'), ids = parts.lines.map(l => l.id), p = { len: 7, 倍數: 1.5 };
  const own = await guest.run({ source: P.probe(src), inputs: p, values: ids, days, stocks }); assert.ok(!own.rows[0].e, JSON.stringify(own.rows[0].e));
  const { code, names } = P.inline(src, { prefix: 'i3_', p, version: 6 });
  const got = await guest.run({ source: `//@version=6\nstrategy("t", overlay=true)\nlen = 99\nhi = 0.0\nc1 = 5\n${code}\n${parts.lines.map(l => `plot(${l.kind === 'bool' ? `${names[l.id]} ? 1 : 0` : names[l.id]}, "tn:${l.id}")`).join('\n')}\n`, values: ids, days, stocks });
  assert.ok(got.rows && !got.rows[0].e, `${JSON.stringify(got.fail ?? got.rows[0].e)}\n${code}`);
  assert.deepEqual(got.rows[0].v, own.rows[0].v);
  assert.match(code, /\btop = 1, age = 2/); assert.match(code, /i3_len = input\.int\(defval=7, title="天數"\)/); assert.doesNotMatch(code, /fill\(|plotshape\(|indicator\("/);
});

test('接到 Pine 的買賣上：而且、或、只用這個；沒有 if 的、沒有賣出的、放空的', async () => {
  const go = (source, side, how) => W.addCondition(source, { what: { key: 'kd' }, cond: ['k', 'up', 'd'], side, how }), ok = r => { const c = compileAny(r.source); assert.ok(c.ok, `${r.source}\n${JSON.stringify(c.errors)}`); return r.source; };
  for (const e of PINE_EXAMPLES.filter(x => lintPine(x.source).pine.kind === 'strategy')) for (const side of ['buy', 'sell']) for (const how of ['and', 'or', 'only']) {
    const r = go(e.source, side, how), { days, stocks } = prepare(data, SET, 'backtest'), run = await guest.run({ source: ok(r), days, stocks }); assert.ok(run.rows && !run.rows[0].e, `${e.name} ${side} ${how}\n${r.source}`);
  }
  assert.match(ok(go(PINE_EXAMPLES[0].source, 'buy', 'and')), /if \(ta\.crossover\(shortMa, longMa\)\) and buy1_ok\n/);
  assert.match(ok(go(PINE_EXAMPLES[0].source, 'buy', 'or')), /if \(ta\.crossover\(shortMa, longMa\)\) or buy1_ok\n/);
  assert.match(ok(go(PINE_EXAMPLES[0].source, 'sell', 'only')), /if sell1_ok\n {4}strategy\.close\("多單", comment="死亡交叉"\)/);
  const bare = '//@version=6\nstrategy("x")\nstrategy.entry("a", strategy.long)\n';
  assert.match(ok(go(bare, 'buy', 'and')), /if buy1_ok\n {4}strategy\.entry\("a", strategy\.long\)/);
  assert.match(ok(go(bare, 'sell', 'and')), /if sell1_ok\n {4}strategy\.close\("a"\)/);
  const short = '//@version=6\nstrategy("x")\nif close > open\n    strategy.entry("s", strategy.short)\n';
  assert.match(ok(go(short, 'buy', 'and')), /if close > open\n {4}strategy\.entry\("s", strategy\.short\)\n\nif buy1_ok\n {4}strategy\.entry\("買進", strategy\.long\)/);
  const odd = '//@version=6\nstrategy("x")\nif close > open\n    x = 1\nelse\n    strategy.entry("a", strategy.long)\n';
  assert.match(go(odd, 'buy', 'and').note, /buy1_ok/); ok(go(odd, 'buy', 'and'));
  const two = go(go(PINE_EXAMPLES[0].source, 'buy', 'and').source, 'buy', 'and'); assert.match(ok(two), /buy2_ok/); assert.ok(two.note, '兩個穿過要同一天，要提醒');
  assert.throws(() => W.addCondition('//@version=5\nstrategy("x")\n', { what: { name: 'a', source: INDICATOR_BLANK }, cond: ['o1', '>', 1], side: 'buy', how: 'and' }), /v6.*v5|v5.*v6/);
  assert.throws(() => W.addCondition(INDICATOR_BLANK, { what: { key: 'kd' }, cond: ['k', 'up', 'd'], side: 'buy', how: 'and' }), /strategy/);
});

test('加進中文策略：原本有「或」要先包起來，註解和其他行不動', () => {
  const add = (source, side, how) => W.addCondition(source, { what: { key: 'rsi' }, cond: ['v', '<', 30], side, how }).source;
  assert.equal(add('買進: 收盤 > 5 或 開盤 > 5  # 說明\n停損: 8%\n', 'buy', 'and'), '買進: (收盤 > 5 或 開盤 > 5)\n  而且 rsi(14) < 30  # 說明\n停損: 8%\n');
  assert.equal(add('買進: 收盤 > 5\n', 'buy', 'or'), '買進: 收盤 > 5\n  或 rsi(14) < 30\n');
  assert.equal(add('買進: 收盤 > 5\n', 'sell', 'and'), '買進: 收盤 > 5\n賣出: rsi(14) < 30\n');
  assert.equal(add('買進: 收盤 > 5\n', 'buy', 'only'), '買進: rsi(14) < 30\n');
  assert.equal(add('buy: close > 5 or open > 5\n', 'buy', 'and'), 'buy: (close > 5 or open > 5)\n  而且 rsi(14) < 30\n');
  for (const e of EXAMPLES) for (const side of ['buy', 'sell']) for (const how of ['and', 'or', 'only']) assert.ok(compile(add(e.source, side, how)).ok, `${e.name} ${add(e.source, side, how)}`);
  assert.throws(() => W.addCondition(BLANK, { what: { key: 'rsi' }, cond: ['v', '<', ''], side: 'buy', how: 'and' }), /數字/);
  assert.throws(() => W.addCondition(BLANK, { what: { key: 'kd' }, cond: ['k', 'up', 'k'], side: 'buy', how: 'and' }), /一樣/);
});

test('放進去的是一份複本：原本的改了會說，換成新的要線還在；刪掉了照樣能跑', async () => {
  const src = INDICATOR_EXAMPLES[2].source, name = 'RSI 變色', mine = s => [{ name, source: s }], more = src.replace('plot(r, "RSI"', 'plot(close, "價")\nplot(r, "RSI"'), gone = src.replace('"RSI", color', '"別的", color');
  for (const base of [BLANK, PINE_BLANK]) {
    const s = W.addCondition(base, { what: { name, source: src }, cond: ['o1', 'up', 30], side: 'buy', how: 'only' }).source, used = l => W.usedIndicators(s, l);
    assert.deepEqual(used(mine(src)).map(x => x.state), ['same']); assert.deepEqual(used(mine(`${src}\n\n`)).map(x => x.state), ['same']);
    assert.deepEqual(used(mine(more)).map(x => x.state), ['changed']); assert.deepEqual(used([]).map(x => x.state), ['gone']);
    const now = W.refresh(s, used(mine(more))[0], mine(more)); assert.ok(compileAny(now).ok); assert.deepEqual(W.usedIndicators(now, mine(more)).map(x => x.state), ['same']);
    if (base === PINE_BLANK) { assert.match(now, /ta\.crossover\(i1_o2, 30\)/, '線的順序變了，條件還是指到 RSI'); } assert.throws(() => W.refresh(s, used([])[0], mine(gone)), /沒有「RSI」/);
    // 同一個指標再放一次：不會重複放
    const twice = W.addCondition(s, { what: { name, source: src }, cond: ['o1', 'down', 70], side: 'sell', how: 'only' }).source; assert.equal(W.usedIndicators(twice, []).length, 1);
    const other = W.addCondition(twice, { what: { name, source: src, p: { n: 5 } }, cond: ['o1', '<', 20], side: 'buy', how: 'and' }).source; assert.equal(W.usedIndicators(other, mine(src)).length, 2); assert.ok(compileAny(other).ok, other); assert.deepEqual(W.usedIndicators(other, mine(src)).map(x => x.state), ['same', 'same']);
  }
});

test('附在後面的指標：拆開再合起來一樣，壞掉的內容不會出事', () => {
  const list = [{ name: 'a', source: INDICATOR_EXAMPLES[0].source, p: { shortLen: 3 } }, { name: 'b', source: INDICATOR_EXAMPLES[1].source, p: {} }], s = join(BLANK, list), back = split(s);
  assert.equal(back.text, BLANK); assert.equal(join(back.text, back.list), s); assert.deepEqual(back.list.map(x => [x.name, x.p, P.partsOf(x.source).ok]), [['a', { shortLen: 3 }, true], ['b', {}, true]]);
  assert.deepEqual(split(BLANK), { text: BLANK, list: [] });
  for (const bad of ['#@ indicator {"name":5}\n#| x', '#@ indicator {oops\n#| x', '#@ indicator {"name":"__proto__","p":{"__proto__":1}}\n#| //@version=6']) assert.ok(compile(`${BLANK}\n${bad}`).ok, bad);
  assert.match(compile(join('買進: 指標("a", "x") > 1', list)).errors[0].message, /短均線/);
  assert.match(compile(join('買進: 指標("a", "短均線")', list)).errors[0].message, /條件/);
  assert.match(compile(join('買進: 指標("壞") > 1', [{ name: '壞', source: '//@version=6\nindicator("x")\nplot(close' }])).errors[0].message, /壞/);
  assert.match(compile(join('買進: 指標("週") > 1', [{ name: '週', source: '//@version=6\nindicator("x", timeframe="W")\nplot(close)' }])).errors[0].message, /日線/);
  const many = Array.from({ length: 5 }, (_, i) => ({ name: `m${i}`, source: '//@version=6\nindicator("x")\nplot(close)' }));
  assert.match(compile(join(`買進: ${many.map(m => `指標("${m.name}") > 1`).join(' 而且 ')}`, many)).errors[0].message, /最多用 4 個/);
  assert.ok(compile(join('買進: 指標("m1") > 1', many)).ok, '沒用到的不算');
  assert.match(compile(join('買進: 指標("量") > 1', [{ name: '量', source: '//@version=6\nindicator("x")\nplot(volume)' }])).warnings.join(), /1000/);
  // 隔離區送回奇怪的東西
  const c = compile(join('買進: 指標("m1") > 1', many)).prog, one = v => attach(c, data, [{ name: 'm1', rows: v }]).stocks[0].mine[0];
  for (const v of [null, 'x', [null], [{ c: 5 }], [{ c: '1101', v: 'x' }], [{ c: '1101', v: [['a', {}, null, 1e30, '5']] }], [{ c: '9999', v: [[1]] }]]) assert.ok(one(v).every(Number.isNaN));
});

test('以前的策略照舊：自己取的名字跟新的語法撞在一起也沒關係', () => {
  for (const name of ['指標', '型態', '基準線', 'base', 'adx', '超級趨勢']) assert.ok(compile(`${name} = 均線(20)\n買進: 收盤 > ${name}\n停損: 5%`).ok, name);
  for (const e of [...EXAMPLES, { source: BLANK }]) assert.ok(compile(e.source).ok);
});
