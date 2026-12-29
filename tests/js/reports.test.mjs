// 季報在歷史上的哪一天才看得到，以及策略語言怎麼用。由 tests/test_strategy_js.py 呼叫。
import test from 'node:test';
import assert from 'node:assert/strict';

const load = f => import(new URL(`../../site/js/strategy/${f}`, import.meta.url));
const { reportColumns, fundReports, joinReports, finDue, revDue } = await load('reports.js');
const { compile } = await load('lang.js');
const { signals } = await load('engine.js');
const { backtest, screenLatest } = await load('backtest.js');
const { fromDailyDocs } = await load('data.js');
const { cautions } = await load('report.js');

/** 週一到週五的日期 */
function weekdays(from, to) {
  const out = [];
  for (let d = Date.parse(from); d <= Date.parse(to); d += 864e5) { const w = new Date(d).getUTCDay(); if (w && w < 6) out.push(new Date(d).toISOString().slice(0, 10)); }
  return out;
}
const doc = (days, extra = {}) => ({ code: '1111', name: '甲', market: 'TWSE', bars: days.map(d => [d, 10, 11, 9, 10, 100000, 0]), ...extra });
const col = (d, k) => { const data = fromDailyDocs([d]), s = data.stocks[0], c = reportColumns(s, data.dates)[k]; return Object.fromEntries(data.dates.map((x, i) => [x, c[i]])); };
const at = (map, ...days) => days.map(d => (Number.isNaN(map[d]) ? null : map[d]));
const FREE = { universe: 'single', code: '1111', capital: 100000, discount: 0, slippage: 0 };

test('本站存的季報：看到的那天收盤後才用得到，更正過的數字也照當時的', () => {
  const days = weekdays('2027-03-01', '2027-04-30');
  const eps = col(doc(days, { fin_log: [['2026-12-24', '2026Q3', 1e6, 9, 30, 20, 10], ['2027-03-10', '2026Q4', 1.5e6, 12, 31, 21, 11], ['2027-04-07', '2026Q4', 1.5e6, 11.5, 31, 21, 11]] }), 'eps');
  assert.deepEqual(at(eps, '2027-03-01', '2027-03-09', '2027-03-10', '2027-04-06', '2027-04-07'), [9, 9, 12, 12, 11.5]);
});

test('假日才看到的，前一個交易日收盤就能用（隔天開盤才成交）；過了交易日才看到的不行', () => {
  const days = weekdays('2027-03-01', '2027-03-19');
  const log = d => ({ fin_log: [[d, '2026Q4', 1e6, 12, 31, 21, 11]] });
  assert.deepEqual(at(col(doc(days, log('2027-03-13')), 'eps'), '2027-03-11', '2027-03-12', '2027-03-15'), [null, 12, 12]);   // 3/13 是週六
  assert.deepEqual(at(col(doc(days, log('2027-03-20')), 'eps'), '2027-03-18', '2027-03-19'), [null, 12]);
  assert.deepEqual(at(col(doc(days, log('2027-05-20')), 'eps'), '2027-03-19'), [null]);                                       // 資料停在很久以前
  const gap = [...days.slice(0, 5), ...days.slice(10)], other = { ...doc(days), code: '2222' };                             // 1111 停牌一週
  const data = fromDailyDocs([doc(gap, log('2027-03-10')), other]), c = reportColumns(data.stocks[0], data.dates).eps;
  assert.ok(Number.isNaN(c[4])); assert.equal(c[5], 12);
});

test('單季、年增、金融業、太舊的季報', () => {
  const days = weekdays('2027-11-15', '2028-06-30');
  const log = [['2026-12-24', '2026Q3', 1000e5, 6, 25, 1, 1], ['2027-08-10', '2027Q2', 600e5, 5, 28, 1, 1], ['2027-11-12', '2027Q3', 1000e5, 9, 30, 20, 10]], d = doc(days, { fin_log: log }), D = '2027-11-15';
  assert.deepEqual(['eps', 'eps_quarter', 'eps_yoy', 'gross_margin'].map(k => at(col(d, k), D)[0]), [9, 4, 50, 30]);
  assert.ok(Math.abs(col(d, 'gross_margin_quarter')[D] - 33) < 1e-9);
  assert.deepEqual(at(col(d, 'eps'), '2028-05-31', '2028-06-01'), [9, null]);
  const bank = doc(days, { fin_log: [['2027-11-12', '2027Q3', 1000e5, 7, null, null, null]] });
  assert.deepEqual([at(col(bank, 'eps'), D)[0], at(col(bank, 'gross_margin'), D)[0], at(col(bank, 'eps_quarter'), D)[0]], [7, null, null]);
});

test('月營收：新的一個月蓋掉舊的，兩個月沒更新就不算', () => {
  const m = col(doc(weekdays('2026-12-21', '2027-04-02'), { rev_log: [['2026-12-24', '2026-11', 60, 45], ['2027-01-08', '2026-12', 50, 44]] }), 'rev_cum_yoy');
  assert.deepEqual(at(m, '2026-12-23', '2026-12-24', '2027-01-07', '2027-01-08', '2027-02-26', '2027-03-01'), [null, 45, 45, 44, 44, null]);
});

test('完整歷史：用法定期限當公開日，單季加回年初累計', () => {
  assert.deepEqual([finDue('2025Q4', false), finDue('2026Q2', false), finDue('2026Q2', true), revDue('2025-12', false), revDue('2026-01', true)], ['2026-03-31', '2026-08-14', '2026-08-31', '2026-01-10', '2026-02-15']);
  const fund = { fin: [['2025Q2', 9, 3, 2, 1, 9, 1], ['2025Q3', 100, 40, 20, 10, 1, 1], ['2026Q1', 100, 40, 20, 10, 2, 12], ['2026Q2', 300, 60, 30, 15, 3, 18]], rev: [['2025-01', 100, null], ['2025-02', 100, null], ['2026-01', 150, 50], ['2026-02', 90, -10]] };
  const r = fundReports(fund, '1111', '甲');
  assert.deepEqual(r.fin.map(x => [x.q, x.at, x.eps, x.gm, x.nm]), [['2026Q1', '2026-05-15', 2, 40, 12], ['2026Q2', '2026-08-14', 5, 25, 7.5]]);   // 2025 年少了第 1 季，不算
  assert.deepEqual(r.rev.slice(2).map(x => [x.at, x.yoy, Math.round(x.cum)]), [['2026-02-10', 50, 50], ['2026-03-10', -10, 20]]);
  const d = doc(weekdays('2026-05-01', '2026-08-31'), { fund });
  assert.deepEqual(at(col(d, 'eps'), '2026-05-14', '2026-05-15', '2026-08-13', '2026-08-14'), [null, 2, 2, 5]);
  assert.equal(fundReports(fund, '2881', '富邦金').fin[1].at, '2026-08-31');
  assert.equal(backtest(compile('買進: 累計EPS > 0').prog, fromDailyDocs([d]), FREE).reports.since, '2026-05-15');
  // 期限碰到週末會順延，所以要等下一個交易日
  assert.deepEqual(at(col(doc(weekdays('2027-08-02', '2027-08-31'), { fund: { fin: [['2027Q1', 1, 1, 1, 1, 1], ['2027Q2', 1, 1, 1, 1, 1]], rev: [] } }), 'eps'), '2027-08-13', '2027-08-16'), [1, 2]);
});

test('官方和 FinMind 的營收年增對不起來的那一年，只用官方的', () => {
  const long = { fin: [], rev: [['2025-11', 3], ['2026-10', -18], ['2026-11', -20]].map(([ym, cum]) => ({ ym, cum, due: true })) };
  const ym = cum => joinReports(long, { fin: [], rev: [{ ym: '2026-11', cum, due: false }] }).rev.map(r => r.ym + (r.due ? 'F' : ''));
  assert.deepEqual(ym(3.5), ['2025-11F', '2026-11']);
  assert.deepEqual(ym(-20.5), ['2025-11F', '2026-10F', '2026-11F', '2026-11']);
});

test('單一股票：股價比季報早很多時，從有季報那天開始回測', () => {
  const days = weekdays('2025-01-01', '2026-12-31'), fund = { fin: [['2026Q1', 100, 40, 20, 10, 2, 10]], rev: [] };
  const r = backtest(compile('買進: 累計EPS > 0 或 收盤 > 0\n最長持有: 5').prog, fromDailyDocs([doc(days, { fund })]), FREE);
  assert.equal(r.dates[0], '2026-05-15'); assert.equal(r.trades[0].signal, '2026-05-15');
  assert.equal(r.equity.length, r.dates.length); assert.match(cautions(r).join(), /從這天開始算/);
});

test('砍掉後面的日子，前面每天看到的數字不變', () => {
  const days = weekdays('2024-01-01', '2026-12-31'), fin = [], log = [];
  for (let y = 2022; y <= 2026; y++) for (let q = 1; q <= 4; q++) fin.push([`${y}Q${q}`, 100 + y % 7 + q, 40 + q, 20, 10, q + y % 5]);
  for (const [i, d] of ['2024-03-02', '2024-05-10', '2024-08-13', '2024-11-16', '2025-03-30'].entries()) log.push([d, `${2023 + (i > 0) + 0}Q${i === 0 ? 4 : i}`, 1e6, i, i, i, i]);
  const full = doc(days, { fund: { fin, rev: [] }, fin_log: log });
  const whole = reportColumns(fromDailyDocs([full]).stocks[0]);
  for (const n of [40, 90, 161, 230, 400, 555]) {
    const cut = reportColumns(fromDailyDocs([{ ...full, bars: full.bars.slice(0, n), fin_log: log.filter(r => r[0] < days[n]) }]).stocks[0]);
    for (const k of Object.keys(whole)) for (let i = 0; i < n; i++) assert.ok(Object.is(whole[k][i], cut[k][i]), `${k} ${days[i]} ${whole[k][i]} ${cut[k][i]}`);
  }
});

test('策略：公開後隔天開盤才買，之前不成立；回測會說清楚從哪天才有資料', () => {
  const days = weekdays('2027-03-01', '2027-03-31'), data = fromDailyDocs([doc(days, { fin_log: [['2027-03-10', '2026Q4', 1e6, 12, 31, 21, 11]] })]);
  const c = compile('買進: 累計EPS >= 10 而且 毛利率 > 30\n最長持有: 3');
  assert.ok(c.ok); assert.match(c.warnings.join(), /2026-12-24 才開始保存/);
  const r = backtest(c.prog, data, FREE);
  assert.deepEqual([r.trades[0].signal, r.trades[0].entry], ['2027-03-10', '2027-03-11']);
  assert.equal(r.reports.since, '2027-03-10'); assert.match(cautions(r).join(), /從 2027-03-10 才有資料.*FinMind token/);
  assert.equal(screenLatest(c.prog, data, FREE).rows.length, 1);
  for (const x of ['單季EPS > 0', '不是 單季EPS > 0']) assert.equal(screenLatest(compile(`買進: ${x}`).prog, data, FREE).rows.length, 0, x);
  assert.match(compile('買進: EPS年增 > 0').warnings.join(), /要跟前一季或去年比/);
  const none = backtest(c.prog, fromDailyDocs([doc(days)]), FREE);
  assert.equal(none.reports.since, null); assert.match(cautions(none).join(), /沒有任何季報/);
  assert.equal('reports' in backtest(compile('買進: 收盤 > 1').prog, data, FREE), false);
});

test('以前的策略如果自己取了同名的變數，意思不變', () => {
  const data = fromDailyDocs([doc(weekdays('2027-03-01', '2027-03-31'))]), s = data.stocks[0];
  for (const src of ['eps = 收盤 * 2\n買進: eps > 15', '毛利率 = 收盤\n買進: 毛利率 == 10']) {
    const c = compile(src); assert.ok(c.ok, JSON.stringify(c.errors)); assert.deepEqual(c.prog.uses, []);
    assert.equal(signals(c.prog, s).buy[3], 1);
  }
  assert.equal(compile('收盤 = 3\n買進: 收盤 > 1').ok, false);
});
