// 策略語言、指標、回測規則。由 tests/test_strategy_js.py 呼叫：node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../site/', import.meta.url);
const load = f => import(new URL(`js/strategy/${f}`, root));
const { compile, tokenize, LIMITS } = await load('lang.js');
const { signals } = await load('engine.js');
const { backtest, screenLatest, cleanSettings, DEFAULTS } = await load('backtest.js');
const { decode, fromDailyDocs, makeLoader } = await load('data.js');
const { EXAMPLES, BLANK } = await load('examples.js');
const { highlight } = await load('../ui/strategy/editor.js');

const prog = src => { const c = compile(src); assert.ok(c.ok, JSON.stringify(c.errors)); return c.prog; };
const err = src => { const c = compile(src); assert.equal(c.ok, false, `應該要有錯：${src}`); return c.errors[0]; };

// bars: [開, 高, 低, 收, 量, 漲跌?]，日期從 2026-01-01 開始一天一根
const date = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const doc = (code, bars, extra = {}) => ({ code, name: `股${code}`, market: 'TWSE', insti: [], margin: [], bars: bars.map((b, i) => [date(i), ...b]), ...extra });
const flat = (closes, vol = 100000) => closes.map(c => [c, c + 1, c - 1, c, vol]);
const FREE = { universe: 'all', capital: 100000, positions: 1, discount: 0, slippage: 0 };

test('範例都能編譯，而且每個都有寫出場', () => {
  for (const e of [...EXAMPLES, { name: 'blank', source: BLANK }]) {
    const c = compile(e.source);
    assert.ok(c.ok, `${e.name} ${JSON.stringify(c.errors)}`);
    assert.ok(!c.warnings.some(w => w.includes('沒有寫怎麼賣')), e.name);
  }
});

test('中文、英文、全形寫法是同一件事', () => {
  const a = prog('買進: 上穿(均線(收盤, 5), 均線(20)) 而且 量 > 1000\n停損: 8%');
  const b = prog('BUY: cross_up(ma(close, 5), MA(20)) and volume > 1000\nstop_loss: 8');
  const c = prog('買進：上穿（均線（收盤，５），均線（２０））而且量＞１０００\n停損：８％');
  assert.deepEqual(a, b); assert.deepEqual(a, c);
});

test('錯誤訊息指得出位置和改法', () => {
  const cases = [
    ['買進: ma20 > 5', 1, 5, /ma\(20\)/], ['買進: 收盤 大於 5', 1, 8, />/], ['買進: 收盤 = 5', 1, 8, /==/],
    ['買近: 收盤 > 5', 1, 1, /買進/], ['賣出: 收盤 > 5', 1, 1, /還沒有寫「買進」/], ['買進: 收盤[-1] > 3', 1, 8, /未來/],
    ['買進: ref(收盤, -1) > 3', 1, 13, /1 到 250/], ['買進: 收盤 > 收盤[成交量]', 1, 13, /固定/], ['買進: 漲跌幅 > 5%', 1, 12, /不能寫 %/],
    ['# 註解\n買進: 收盤 > 收般', 2, 10, /是不是要寫「收盤」/], ['買進: 收盤 > 均線(20', 1, 12, /右括號/], ['買進: 收盤 > 1,000', 1, 11, /逗號/],
    ['買進: 收盤', 1, 5, /條件/], ['買進: 20 < rsi(14) < 80', 1, 18, /一次只能比較兩個/], ['買進: 收盤 > 5\n停損: -8%', 2, 5, /正數/],
  ];
  for (const [src, line, col, re] of cases) {
    const e = err(src);
    assert.match(e.message, re, src); assert.deepEqual([e.line, e.col], [line, col], `${src} → ${e.message}`);
  }
  // 名字的定義有錯時，用到它的地方不重複報錯
  assert.equal(compile('a = 收般\n買進: a > 5').errors.length, 1);
});

test('不是策略語法的東西一律擋下，也不會當成程式執行', () => {
  globalThis.hacked = false;
  for (const bad of ['globalThis.hacked = true', 'constructor', '__proto__', 'toString()', 'fetch("https://x")', 'self["close"]', '`${1}`', '(() => 1)()',
    'constructor.constructor("globalThis.hacked=true")()', 'hasOwnProperty', '<img src=x onerror=alert(1)>', 'while(1){}', '\u0000', '😀']) {
    for (const src of [bad, `買進: ${bad}`, `買進: ${bad} > 1`, `x = ${bad}\n買進: x > 1`, `${bad}: 收盤 > 1`]) assert.equal(compile(src).ok, false, src);
  }
  assert.equal(globalThis.hacked, false);
  for (const f of ['lang.js', 'engine.js', 'backtest.js', 'worker.js', 'data.js', 'reports.js']) {
    assert.doesNotMatch(fs.readFileSync(new URL(`js/strategy/${f}`, root), 'utf8').replace(/\/\/.*$/gm, ''), /\beval\b|new Function|\bFunction\(|importScripts|import\(/, f);
  }
  assert.equal(highlight('# <img src=x onerror=alert(1)>').includes('<img'), false);
  assert.equal(highlight('買進: <script>', compile('買進: <script>').errors).includes('<script'), false);
});

test('太長、太複雜、包太多層都會擋，而且很快', () => {
  const t = performance.now();
  assert.match(err('買進: 收盤 > 1' + ' '.repeat(LIMITS.source)).message, /太長/);
  assert.match(err('買進: ' + '('.repeat(2000) + '收盤' + ')'.repeat(2000) + ' > 1').message, /太多層/);
  assert.match(err('買進: ' + '-'.repeat(3000) + '收盤 > 1').message, /太多層/);
  assert.match(err('買進: ' + '不是 '.repeat(1500) + '收盤 > 1').message, /太多層/);
  assert.match(err('買進: 收盤 > ' + Array.from({ length: 600 }, (_, i) => `收盤*${i + 2}`).join('+')).message, /太複雜/);
  // 變數一層疊一層，展開會有 2^39 個步驟，但一樣的計算只存一次
  const chain = 'v0 = 收盤\n' + Array.from({ length: 39 }, (_, i) => `v${i + 1} = v${i} + v${i} * v${i}`).join('\n') + '\n買進: v39 > 1';
  assert.ok(prog(chain).nodes.length < 100);
  assert.ok(performance.now() - t < 1500);
  // 隨機亂碼不能讓它當掉
  const bits = ['買進', ':', '收盤', '均線', '(', ')', '[', ']', '20', ',', '>', '=', '而且', '或', '不是', '\n', '%', '-', '*', '名', '#', '.', '..5', '停損', ' '];
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 4000; i++) {
    const src = Array.from({ length: 1 + rnd(25) }, () => bits[rnd(bits.length)]).join('');
    const c = compile(src);
    if (!c.ok) for (const e of c.errors) assert.ok(e.message && e.line >= 1 && e.col >= 1, src);
    highlight(src, c.errors);
  }
});

test('打包檔還原後跟原始資料一模一樣', { skip: !process.env.BUNDLE }, () => {
  const data = decode(JSON.parse(fs.readFileSync(process.env.BUNDLE)));
  const dir = new URL('data/daily/', root);
  const files = fs.readdirSync(dir).filter((_, i) => i % 9 === 0);
  const docs = files.map(f => JSON.parse(fs.readFileSync(new URL(f, dir))));
  const day = new Map(data.dates.map((d, i) => [d, i]));
  const by = new Map(data.stocks.map(s => [s.code, s]));
  for (const s of fromDailyDocs(docs).stocks) {
    const p = by.get(s.code), raw = docs.find(d => d.code === s.code);
    assert.deepEqual(Array.from(p.day), raw.bars.map(b => day.get(b[0])));
    for (const k of ['open', 'high', 'low', 'close', 'volume', 'chg', 'foreign', 'trust', 'dealer', 'insti', 'margin', 'marginPrev', 'short', 'shortPrev']) {
      for (let i = 0; i < s.n; i++) assert.ok(Object.is(p[k][i], s[k][i]) || Math.abs(p[k][i] - s[k][i]) < 1e-6, `${s.code} ${k} ${i}: ${p[k][i]} ${s[k][i]}`);
    }
  }
});

test('指標跟網站選股用的 snapshot 一致', { skip: !process.env.BUNDLE }, () => {
  const data = decode(JSON.parse(fs.readFileSync(process.env.BUNDLE)));
  const by = new Map(data.stocks.map(s => [s.code, s]));
  const snap = JSON.parse(fs.readFileSync(new URL('data/snapshot.json', root))).stocks;
  const fields = { ma5: '均線(5)', ma60: '均線(60)', k: 'k(9)', d: 'd(9)', dif: 'dif()', dea: 'dea()', osc: 'osc()', rsi6: 'rsi(6)', rsi14: 'rsi(14)', bias20: '乖離率(20)',
    eps_ytd: '累計EPS', gm: '毛利率', om: '營業利益率', nm: '純益率', eps_q: '單季EPS', gm_q: '單季毛利率', eps_yoy: 'EPS年增', rev_yoy: '營收年增', rev_cum_yoy: '累計營收年增',
    vol_ratio: '量比(20)', chg_pct: '漲跌幅', high20: '近高(20)[1]', margin_chg: '融資增減', short: '融券', trust: '投信', insti_total: '法人' };
  let compared = 0;
  for (const [key, expr] of Object.entries(fields)) {
    const p = prog(`買進: 收盤 > 0\n排序: ${expr}`);
    for (const row of snap) {
      const s = by.get(row.code), v = signals(p, s).rank[s.n - 1];
      if (Number.isNaN(v) || row[key] === null || row[key] === undefined) {
        // 我們多要求暖身天數，所以可以比網站少，但不能多
        if (!Number.isNaN(v)) assert.fail(`${row.code} ${key}: 網站沒有值，這裡卻是 ${v}`);
        continue;
      }
      assert.ok(Math.abs(v - row[key]) < 0.0051, `${row.code} ${key}: ${v} vs ${row[key]}`);
      compared++;
    }
  }
  assert.ok(compared > 25000, `只比了 ${compared} 個`);
});

test('沒有偷看未來：砍掉後面的資料，前面的訊號和交易都不變', { skip: !process.env.BUNDLE }, () => {
  const bundle = JSON.parse(fs.readFileSync(process.env.BUNDLE));
  const full = decode({ ...bundle, stocks: bundle.stocks.filter((_, i) => i % 12 === 0) });
  const D = full.dates.length, cut = D - 25;
  const COLS = ['day', 'open', 'high', 'low', 'close', 'volume', 'chg', 'foreign', 'trust', 'dealer', 'insti', 'margin', 'marginPrev', 'short', 'shortPrev'];
  const part = {
    dates: full.dates.slice(0, cut), trading: Object.fromEntries(Object.entries(full.trading).map(([m, c]) => [m, c.slice(0, cut)])),
    stocks: full.stocks.map(s => { const n = s.day.filter(d => d < cut).length; return { ...s, n, ...Object.fromEntries(COLS.map(k => [k, s[k].slice(0, n)])) }; }).filter(s => s.n),
  };
  const everything = `買進: (上穿(均線(5), 均線(10)) 或 收盤 > 近高(10)[1] 或 連續(收盤 > 開盤) >= 3) 而且 atr(5) > 0 而且 布林上軌(10) > 布林下軌(10) 而且 std(5) >= 0 而且 rsi(5) > 40 而且 osc(3, 6, 3) > -99
賣出: 下穿(k(9), d(9)) 或 變化率(3) < -5\n停損: 5%\n停利: 12%\n移動停損: 9%\n最長持有: 8\n排序: 量比(10)`;
  for (const src of [...EXAMPLES.map(e => e.source), everything]) {
    const p = prog(src), a = backtest(p, full, { positions: 4 }), b = backtest(p, part, { positions: 4 });
    b.equity.forEach((v, i) => assert.ok(Math.abs(v - a.equity[i]) < 1e-6, `第 ${i} 天資產不同`));
    const before = a.trades.filter(t => t.exit < full.dates[cut]);
    assert.deepEqual(b.trades, before);
  }
});

test('帳對得起來：期末資產 = 本金 + 每筆損益', { skip: !process.env.BUNDLE }, () => {
  const data = decode(JSON.parse(fs.readFileSync(process.env.BUNDLE)));
  for (const e of EXAMPLES) {
    for (const set of [{}, { positions: 20, capital: 300000, discount: 100, slippage: 0.5 }]) {
      const r = backtest(prog(e.source), data, set), sum = a => a.reduce((s, t) => s + t.pnl, 0);
      assert.ok(Math.abs(r.equity.at(-1) - r.settings.capital - sum(r.trades) - sum(r.open)) < 0.01, e.name);
      assert.ok(r.equity.every(v => v > 0) && r.open.length <= r.settings.positions);
      for (const t of [...r.trades, ...r.open]) assert.ok(t.signal < t.entry && t.shares >= 1 && Number.isInteger(t.shares));
    }
  }
});

test('手算一筆：隔天開盤買、隔天開盤賣、手續費和稅', () => {
  // 第 3 天收盤 12 > 11 成立，第 4 天開盤 13 買；第 5 天收盤 11.5 < 12，第 6 天開盤 11 賣
  const bars = [[10, 10, 10, 10], [10, 10, 10, 10], [10, 12, 10, 12], [13, 14, 12, 13], [12, 12, 11, 11.5], [11, 11, 10, 11], [11, 11, 10, 10.5]].map(b => [...b, 100000]);
  const data = fromDailyDocs([doc('1111', bars)]);
  const p = prog('買進: 收盤 > 11\n賣出: 收盤 < 12');
  const r = backtest(p, data, { ...FREE, discount: 100 });
  assert.equal(r.trades.length, 1); assert.equal(r.open.length, 0);
  const t = r.trades[0];
  assert.deepEqual([t.signal, t.entry, t.entryPrice, t.exit, t.exitPrice, t.bars, t.reason], [date(2), date(3), 13, date(5), 11, 2, 'sell']);
  // 100000 / (13 × 1.001425) = 7681 股；買手續費 floor(99853 × 0.001425) = 142
  // 賣 84491：手續費 120、稅 floor(84491 × 0.003) = 253
  assert.equal(t.shares, 7681); assert.equal(t.cost, 99853 + 142); assert.equal(t.costs, 142 + 120 + 253);
  assert.equal(r.equity.at(-1), 100000 - 99995 + 84491 - 120 - 253);
  assert.ok(Math.abs(t.pnl - (84491 - 120 - 253 - 99995)) < 1e-9);
  // 對照組：第一天收盤 10 抱到 10.5
  assert.equal(backtest(p, data, { ...FREE, universe: 'single', code: '1111' }).stats.benchReturn.toFixed(6), '5.000000');
  // 滑價讓買貴、賣便宜；ETF 稅率 0.1%
  const s = backtest(p, data, { ...FREE, slippage: 1 }).trades[0];
  assert.ok(Math.abs(s.entryPrice - 13.13) < 1e-9 && Math.abs(s.exitPrice - 10.89) < 1e-9);
  const etf = backtest(p, fromDailyDocs([doc('0099', bars)]), FREE).trades[0];
  assert.equal(etf.costs, Math.floor(etf.shares * 11 * 0.001));
});

test('停損、停利、移動停損、最長持有', () => {
  const run = (closes, rule) => backtest(prog(`買進: 收盤 == 100.5\n${rule}`), fromDailyDocs([doc('1111', flat([100.5, 100, ...closes]))]), FREE).trades[0];
  const is = (t, day, reason) => assert.deepEqual([t.exit, t.reason], [date(day), reason]);   // 買在第 1 天開盤 100
  is(run([95, 92, 91.9, 90, 90], '停損: 8%'), 4, 'stop');       // 92 剛好 -8%，第 3 天收盤觸發、第 4 天賣
  is(run([105, 110, 111, 111], '停利: 10%'), 4, 'take');
  is(run([120, 125, 113, 112, 112], '移動停損: 10%'), 6, 'trail'); // 最高收盤 125 → 112.5
  is(run([100, 100, 100, 100], '最長持有: 3 天'), 4, 'hold');
});

test('漲停鎖住買不到、跌停鎖住隔天再賣、成交量上限', () => {
  const p = prog('買進: 收盤 == 100.5\n賣出: 收盤 < 95');
  const up = [[100, 101, 100, 100.5, 9999], [110.5, 110.5, 110.5, 110.5, 9999, 10], [100, 101, 99, 100, 9999]];
  let r = backtest(p, fromDailyDocs([doc('1111', up)]), FREE);
  assert.equal(r.trades.length + r.open.length, 0); assert.equal(r.skipped.limitUp, 1);
  const down = [[100, 101, 100, 100.5, 9999], [100, 101, 94, 94, 9999, -6.5], [84.6, 84.6, 84.6, 84.6, 50, -9.4], [80, 81, 79, 80, 9999, -4.6]];
  r = backtest(p, fromDailyDocs([doc('1111', down)]), FREE);
  assert.deepEqual([r.trades[0].exit, r.trades[0].exitPrice, r.sellBlocked], [date(3), 80, 1]);
  r = backtest(p, fromDailyDocs([doc('1111', [[100, 101, 100, 100.5, 5], [100, 101, 99, 100, 2], [100, 101, 99, 100, 2]])]), FREE);
  assert.equal(r.open[0].shares, 200);   // 當天只成交 2 張，最多買 10%
});

test('名額不夠時照排序買；減資分割用改變前的價格結算；資料不足不算成立', () => {
  const mk = (code, vol) => doc(code, flat([100, 100, 100, 100], vol));
  const data = fromDailyDocs([mk('1111', 1000), mk('2222', 3000), mk('3333', 2000)]);
  const pick = rank => backtest(prog(`買進: 收盤 > 0\n${rank}`), data, { ...FREE, positions: 2 });
  assert.deepEqual(pick('').open.map(t => t.code), ['2222', '3333']);
  assert.deepEqual(pick('排序: -成交量').open.map(t => t.code), ['1111', '3333']);
  assert.ok(pick('').skipped.slots > 0);
  // 100 元一股拆四股變 25 元：不能算成虧 75%
  const split = fromDailyDocs([doc('1111', [...flat([100, 100, 104]), ...flat([25, 26, 27])])]);
  const r = backtest(prog('買進: 收盤 == 100'), split, FREE);
  assert.deepEqual([r.trades[0].reason, r.trades[0].exitPrice], ['rebase', 104]);
  assert.equal(backtest(prog('買進: 收盤 > 0'), split, { ...FREE, universe: 'single', code: '1111' }).bench, null);
  // 沒有法人資料：條件和「不是條件」都不成立
  for (const c of ['投信 > 0', '不是 投信 > 0', '投信 > 0 而且 收盤 > 0']) assert.equal(screenLatest(prog(`買進: ${c}`), data, {}).rows.length, 0, c);
  assert.equal(screenLatest(prog('買進: 投信 > 0 或 收盤 > 0'), data, {}).rows.length, 3);
  assert.throws(() => backtest(prog('買進: 收盤 > 均線(200)'), data, FREE), /要先有 200 天/);
});

test('今天符合的股票只看最新一天有成交的', () => {
  const a = doc('1111', flat([10, 11, 12])), b = doc('2222', flat([10, 11]));   // 2222 停在前一天
  const r = screenLatest(prog('買進: 收盤 >= 11'), fromDailyDocs([a, b]), {});
  assert.deepEqual([r.rows.map(x => x.code), r.checked, r.date], [['1111'], 1, date(2)]);
});

test('設定只留合理的值', () => {
  assert.deepEqual(cleanSettings(null), DEFAULTS);
  assert.deepEqual(cleanSettings({ universe: '__proto__', code: '<x>', capital: -5, positions: 999, discount: 'abc', slippage: 99, evil: 1 }),
    { universe: 'all', code: '2330', capital: 10000, positions: 50, discount: 60, slippage: 5 });
});

test('只回測一檔時從那一檔的第一天算起；一起回測時說明哪個市場比較晚', async () => {
  const flat5 = (code, n, from, market) => ({ c: code, n: code, m: market, d: Array.from({ length: n }, (_, i) => (i ? 1 : from)), p: Array.from({ length: n }, (_, i) => (i ? 0 : 1000)), o: Array(n).fill(0), h: Array(n).fill(0), l: Array(n).fill(0), v: Array(n).fill(900), g: Array(n).fill(0) });
  const b = { version: 1, dates: Array.from({ length: 40 }, (_, i) => date(i)), stocks: [flat5('0050', 40, 0, 'TWSE'), flat5('1101', 40, 0, 'TWSE'), flat5('6488', 15, 25, 'TPEx')] };
  const load1 = makeLoader('x/', async u => (u.endsWith('history.json') ? { ok: true, json: async () => b } : { ok: false }));
  const p = prog('買進: 收盤 > 1\n賣出: 收盤 < 1'), one = await load1(['6488', '0050']);
  assert.equal(one.dates.length, 15); assert.equal(one.dates[0], date(25));
  assert.deepEqual(one.stocks.map(s => [s.code, s.n, s.day[0], s.close.length]), [['0050', 15, 0, 15], ['6488', 15, 0, 15]]);
  const r = backtest(p, one, { ...FREE, universe: 'single', code: '6488' });
  assert.equal(r.dates[0], date(25)); assert.equal(r.late, null);
  const all = await load1(null);
  assert.equal(all.dates.length, 40);
  assert.deepEqual(backtest(p, all, FREE).late, { market: 'TPEx', date: date(25) });
});

test('沒有打包檔時改讀單檔，全市場則說明原因', async () => {
  const get = async u => (u.endsWith('daily/1111.json') ? { ok: true, json: async () => doc('1111', flat([1, 2])) } : { ok: false });
  const data = await makeLoader('x/', get)(['1111', '0050']);
  assert.deepEqual(data.stocks.map(s => s.code), ['1111']);
  await assert.rejects(makeLoader('x/', get)(null), /還沒準備好/);
});

test('切字的位置對得上原文', () => {
  const src = '買進：收盤＞均線（20）而且量>5 # 好';
  for (const t of tokenize(src, { comments: true })) if (t.t === 'id') assert.equal(src.slice(t.pos, t.end), t.v);
});
