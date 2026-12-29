// 自己寫的指標：算得對不對、週線月線、分割還原、參數、不可信的內容、存檔格式。
import test from 'node:test';
import assert from 'node:assert/strict';
import { openGuest } from './pineHost.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const root = new URL('../../site/js/', import.meta.url), load = f => import(new URL(f, root));
const { chartJob } = await load('indicator/live.js');
const { cleanChart, cleanSettings, changedInputs } = await load('indicator/clean.js');
const { cleanMine, cleanInputs, isMine } = await load('indicator/key.js');
const { buildMine } = await load('indicator/build.js');
const { INDICATOR_EXAMPLES, INDICATOR_BLANK, INDICATOR_REF } = await load('indicator/examples.js');
const { lintPine } = await load('strategy/pine/lint.js');
const { summarize } = await load('strategy/pine/result.js');
const { prepare } = await load('strategy/pine/market.js');
const { fromDailyDocs } = await load('strategy/data.js');
const { cleanStudies } = await load('studies.js');
const { makeContext, buildStudies, cleanLayout } = await load('workbench.js');

const guest = openGuest(), date = i => new Date(Date.UTC(2026, 0, 5 + i + 2 * Math.floor(i / 5))).toISOString().slice(0, 10);     // 只有平日
const wave = (n, f = 1) => Array.from({ length: n }, (_, i) => { const c = Math.round((100 + 10 * Math.sin(i / 6)) * f * 100) / 100; return [date(i), c - 1, c + 2, c - 2, c, 1000 + i]; });
const docOf = (bars, more = {}) => ({ code: '1101', name: '測試', market: 'TWSE', bars: bars.map((b, i) => [...b, b[6] ?? (i ? Math.round((b[4] - bars[i - 1][4]) * 100) / 100 : 0)]), ...more });
const head = (more = '') => `//@version=6\nindicator("t"${more})\n`;
async function draw(doc, source, { tf = 'D', inputs = {} } = {}) {
  const x = makeContext(doc, tf), { job, factor } = chartJob(doc, tf, x.bars, x.day), r = await guest.run({ ...job, source, inputs, chart: true, names: lintPine(source, { chart: true }).pine.names });
  const row = r.rows?.[0];
  return { x, r, row, factor, out: row && !row.e ? cleanChart(row, x.bars.length, factor) : null, fields: cleanSettings(row?.inputs) };
}
const sma = (v, n) => v.map((_, i) => (i < n - 1 ? null : v.slice(i - n + 1, i + 1).reduce((s, q) => s + q, 0) / n));
const near = (a, b, say) => a.forEach((v, i) => (b[i] === null ? assert.equal(v, null, `${say} ${i}`) : assert.ok(Math.abs(v - b[i]) < 1e-6, `${say} ${i}：${v} 應該是 ${b[i]}`)));

test('範例、空白和語法速查全部跑得動', async () => {
  const doc = docOf(wave(120).map((b, i) => (i === 100 ? [...b.slice(0, 5), 9000] : b)));     // 有一天爆量
  for (const e of [...INDICATOR_EXAMPLES, { name: '空白', source: INDICATOR_BLANK }]) {
    assert.ok(lintPine(e.source, { chart: true }).ok, e.name);
    for (const tf of ['D', 'W']) { const { row, out } = await draw(doc, e.source, { tf }); assert.equal(row.e, undefined, `${e.name} ${tf}：${row.e?.message}`); assert.equal(out.other, 0, e.name); }
    const { out } = await draw(doc, e.source); assert.ok(out.over.length + out.own.length > 0 || out.bar?.some(Boolean), `${e.name} 沒有畫東西`);
  }
  for (const [use] of INDICATOR_REF.flatMap(([, rows]) => rows)) {
    const src = `${head()}a = close\nb = open\n${/^(plot|hline|bgcolor|barcolor|alertcondition|\[|\w+ = )/.test(use) ? use : `zz = ${use}`}\nplot(close)\n`;
    const { r, row } = await draw(doc, src); assert.equal(r.fail, undefined, use); assert.equal(row.e, undefined, `${use}：${row.e?.message}`);
  }
});

test('日、週、月線：跟手算的均線一樣，週期拿得到，分鐘線和別檔拿不到', async () => {
  const doc = docOf(wave(200));
  for (const tf of ['D', 'W', 'M']) {
    const { x, out } = await draw(doc, `${head(', overlay=true')}plot(ta.sma(close, 3), "均")\n`, { tf });
    assert.equal(out.own.length, 0); near(out.items[0].values, sma(x.c, 3), tf);
  }
  const week = await draw(doc, `${head()}plot(request.security(syminfo.tickerid, "W", close), "週收")\n`), W = makeContext(doc, 'W');
  assert.ok(W.c.some(c => Math.abs(c - week.out.items[0].values.at(-1)) < 1e-6));
  assert.match((await draw(doc, `${head()}plot(request.security(syminfo.tickerid, "5", close))\n`)).row.e.message, /NO_TIMEFRAME/);
  assert.match((await draw(doc, `${head()}plot(request.security("TWSE:2330", "D", close))\n`)).row.e.message, /NO_SYMBOL/);
  const vol = await draw(doc, `${head()}plot(volume)\n`); assert.equal(vol.out.items[0].values[5], 1005 * 1000, '成交量用股');
  const us = await draw(docOf(wave(30), { market: 'US' }), `${head()}plot(volume)\n`); assert.equal(us.out.items[0].values[5], 1005, '美股本來就是股');
});

test('分割：算的時候接得起來，畫回沒還原的 K 線上', async () => {
  const flat = wave(60).map(b => [b[0], 100, 101, 99, 100, 1000]), split = flat.map((b, i) => (i < 30 ? b : [b[0], 25, 25.25, 24.75, 25, 4000, i === 30 ? 0 : undefined]));
  const { x, out, factor } = await draw(docOf(split), `${head(', overlay=true')}plot(ta.sma(close, 10), "均")\nplotshape(true, "點", shape.circle, location.absolute)\n`);
  assert.equal(x.seg.length, 2); assert.equal(factor[0], 0.25);
  assert.equal(out.items[0].values[29], 100); assert.equal(out.items[0].values[35], 25, '分割後不會被之前的價格拉高');
  const own = await draw(docOf(split), `${head()}plot(close, "收")\n`);
  assert.equal(own.out.items[0].values[0], 25, '自己分窗的用現在的基準');
  const week = await draw(docOf(split), `${head(', overlay=true')}plot(close, "收")\n`, { tf: 'W' });
  near(week.out.items[0].values, week.x.c, '週線');
});

test('參數：列得出來，改了有用，超出範圍改回來', async () => {
  const src = `${head(', overlay=true')}n = input.int(5, "天數", minval=2, maxval=50, group="均線")\nt = input.string("SMA", "算法", options=["SMA", "EMA"])\nc = input.color(color.new(color.red, 20), "顏色")\nshow = input.bool(true, "顯示")\ns = input.source(close, "價格")\nplot(show ? (t == "SMA" ? ta.sma(s, n) : ta.ema(s, n)) : na, "線", color=c)\n`;
  const doc = docOf(wave(80)), { fields, x, out } = await draw(doc, src);
  assert.deepEqual(fields.map(f => [f.k, f.label, f.type, f.def]), [['n', '天數', 'int', 5], ['t', '算法', 'string', 'SMA'], ['c', '顏色', 'color', '#F23645CC'], ['show', '顯示', 'bool', true], ['s', '價格', 'source', 'close']]);
  near(out.items[0].values, sma(x.c, 5), '預設');
  const more = await draw(doc, src, { inputs: { n: 10, s: 'high' } }); near(more.out.items[0].values, sma(x.h, 10), '改過');
  assert.equal((await draw(doc, src, { inputs: { show: false } })).out.items.length, 0);
  const v = { n: '999', t: '別的', c: '#F23645CC', show: true, s: 'low' };
  assert.deepEqual(changedInputs(fields, k => v[k]), { n: 50, s: 'low' });
});

test('圖形種類：標記、底色、塗色、K 棒顏色、位移', async () => {
  const doc = docOf(wave(60)), src = `${head(', overlay=true')}p1 = plot(high, "高", color=color.red, offset=3)\np2 = plot(low, "低", style=plot.style_stepline)\nfill(p1, p2, color=close > open ? color.new(color.red, 90) : na)\nbgcolor(bar_index % 2 == 0 ? color.new(color.blue, 90) : na)\nbarcolor(bar_index == 5 ? color.yellow : na)\nplotshape(bar_index == 7, "買", shape.triangleup, location.belowbar, color.red, text="買")\nplotchar(bar_index == 8, "字", "★", location.top)\nhline(100, "百")\nplot(volume, "藏", display=display.none)\nif barstate.islast\n    label.new(bar_index, high, "x")\n`;
  const { x, out } = await draw(doc, src), kind = t => out.over.filter(s => s.type === t);
  assert.equal(out.items.length, 2); assert.equal(out.items[0].values.length, 63); assert.equal(out.items[0].values[3], x.h[0]);
  assert.equal(kind('line').find(s => s.step).values[4], x.l[4]);
  assert.equal(kind('bg')[0].colors[0], '#2962FF1A'); assert.equal(kind('bg')[0].colors[1], null);
  assert.equal(out.bar[5], '#FDD835'); assert.equal(out.bar[4], null);
  const marks = kind('marks').flatMap(s => s.items);
  assert.deepEqual(marks.map(m => [m.i, m.text, m.label, m.at]), [[7, '▲', '買', 'below'], [8, '★', '', 'top']]);
  assert.equal(kind('hline')[0].value, 100); assert.equal(out.other, 1, '文字標籤還畫不出來，要說');
  const own = await draw(doc, `${head()}plotshape(bar_index == 7, "買", location=location.belowbar)\n`);
  assert.equal(own.out.own[0].items[0].at, 'bottom', '自己分窗沒有 K 棒，標在底部');
});

test('送回來的東西不可信：怪數字、怪顏色、太長的字、超出範圍都不收', () => {
  const evil = '<img src=x onerror=alert(1)>', row = {
    title: evil.repeat(9), w: [evil], other: 5000, bar: { pal: ['url(x)'], ci: [0, 99] },
    plots: [{ title: `a\u202e${evil}`, style: 'line', over: true, w: 1e9, off: 1e9, v: [1, 'x', Infinity, { a: 1 }, 1e300], pal: ['red;}', '#ff0000'], ci: [0, 1, -1, 7, 'x'] }, null, 'x', { v: 'no' }],
    fills: [{ a: 0, b: 99, pal: ['#fff'] }, { a: '__proto__', b: 0 }], bgs: 'x', marks: [{ over: true, items: [[1, evil, 'AboveBar', evil, evil, null], [99, 'x'], [-1, 'x'], ['a'], null] }] };
  const out = cleanChart(row, 5, null), line = out.over.find(s => s.type === 'line');
  assert.deepEqual(line.values.slice(500), [1, null, null, null, null]); assert.ok(line.width < 6);
  assert.ok(out.title.length <= 40 && !line.values.includes(undefined));
  for (const c of [line.color, ...line.colors, ...out.bar].filter(Boolean)) assert.match(c, /^(#[0-9a-f]{6,8}|var\(--c\d\))$/i);
  const marks = out.over.filter(s => s.type === 'marks').flatMap(s => s.items);
  assert.equal(marks.length, 1); assert.ok(marks[0].text.length <= 4 && marks[0].label.length <= 24); assert.match(marks[0].color, /^var/);
  assert.ok(!out.over.some(s => s.type === 'band')); assert.equal(out.other, 999);
  for (const junk of [null, undefined, 5, 'x', [], { plots: {} }]) assert.equal(cleanChart(junk, 3, null).items.length, 0);
  assert.deepEqual(cleanSettings([null, { id: 'in_0', type: 'symbol' }, { id: 'in_1', type: 'int', defval: 'x', varId: '__proto__' }]).map(f => [f.k, f.def]), [['in_1', 0]]);
});

test('存檔：看得懂的留下，看不懂的丟掉，內建指標不受影響', () => {
  assert.equal(isMine('ma'), false); assert.equal(cleanMine({ key: 'my:new', name: 'x' }), null); assert.equal(cleanMine({ key: 'my:"><b>' }), null);
  assert.deepEqual(cleanInputs({ n: 5, on: true, s: 'x', bad: { a: 1 }, nan: NaN, long: 'x'.repeat(300) }), { n: 5, on: true, s: 'x' });
  const list = cleanStudies([{ key: 'ma', p: { a: 7 } }, { key: 'my:abc', name: '我的', p: { n: 3 }, off: true, h: 90 }, { key: 'my:abc', name: '重複' }, { key: 'nope' }, ...Array.from({ length: 9 }, (_, i) => ({ key: `my:${i}`, name: `${i}` }))]);
  assert.deepEqual(list[1], { key: 'my:abc', name: '我的', p: { n: 3 }, off: true, h: 90 });
  assert.equal(list.filter(s => isMine(s.key)).length <= 6, true); assert.equal(list[0].p.a, 7);
  assert.deepEqual(cleanLayout({ v: 2, studies: [{ key: 'my:abc', name: '我的' }] }).studies, [{ key: 'my:abc', name: '我的', p: {} }]);
});

test('線圖上：上一次的結果照日期對回去，磚形圖和比較時先收起來', async () => {
  const doc = docOf(wave(60)), { x, out } = await draw(doc, `${head(', overlay=true')}plot(close, "收")\n`), st = { key: 'my:a', name: '我的', p: {} };
  const earlier = makeContext(doc, 'D', x.times[40]), m = buildMine({ status: 'loading', name: '我的', out, times: x.times }, st, earlier);
  assert.equal(m.over[0].values.length, 41); assert.equal(m.over[0].values[40], x.c[40]);
  const later = buildMine({ status: 'loading', name: '我的', out: cleanChart({ over: true, plots: [{ style: 'line', over: true, v: x.c.slice(0, 41) }] }, 41, null), times: earlier.times }, st, x);
  assert.equal(later.over[0].values[41], null, '還沒算到的日子不能亂畫');
  const live = { get: () => ({ status: 'ok', name: '我的', out, times: x.times, fields: [] }) };
  assert.equal(buildStudies(x, [st], false, 'candle', live).overlays.length, 1);
  assert.equal(buildStudies(x, [st], true, 'candle', live).folded, 1);
  assert.deepEqual(buildStudies(x, [st], false, 'renko', live).unfit, ['我的']);
  assert.match(buildMine({ status: 'error', name: '我的', error: { line: 3, message: '錯了' } }, st, x).overLegend(0)[0].warn, /3.*錯了/);
});

test('alertcondition：選股挑出最後一天成立的，沒寫的說明怎麼加', async () => {
  const up = wave(40).map((b, i) => [b[0], 100 + i, 102 + i, 99 + i, 101 + i, 1000]), data = fromDailyDocs([{ ...docOf(up), insti: [], margin: [] }, { ...docOf(up.map(b => [b[0], 100, 101, 99, 100, 1000])), code: '1102', insti: [], margin: [] }]);
  const src = `${head()}alertcondition(close > close[1], "漲")\nplot(close)\n`, set = { universe: 'all' };
  assert.equal(lintPine(src).pine.signal, true); assert.equal(lintPine(`${head()}plot(close)\n`).pine.signal, false);
  const { days, stocks } = prepare(data, set, 'screen'), { rows } = await guest.run({ source: src, days, stocks, signal: true });
  const r = summarize(data, set, rows, 'screen');
  assert.deepEqual(r.rows.map(s => [s.code, s.now, s.order]), [['1101', true, '漲']]); assert.equal(r.checked, 2);
});

test('寫法檢查：只收 indicator()，策略要說明去哪裡', () => {
  assert.match(lintPine('//@version=6\nstrategy("x")\n', { chart: true }).errors[0].message, /strategy/);
  assert.match(lintPine('//@version=6\nplot(close)\n', { chart: true }).errors[0].message, /indicator/);
  assert.equal(lintPine('//@version=6\nstrategy("x")\n').ok, true);
  assert.deepEqual(lintPine(`${head()}x = 1\nplot(ta.sma(close, 5)\n`, { chart: true }).errors.map(e => [e.line, e.pos]), [[4, 38]], '指出是哪一個左括號');
});
