// 我的持股：成本、損益、股利、減資分割、跟 0050 比、匯入匯出、合併。公司行動的數字是官方公布過的真實例子。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../site/js/holdings.js';
import { toHold } from '../../site/js/longHistory.js';

const row = (k, d, code, qty, px, fee = 0, tax = 0) => ({ k, d, code, qty, px, fee, tax });
const near = (a, b, t = 0.01) => assert.ok(Math.abs(a - b) <= t, `${a} 應該接近 ${b}`);
const rec = o => ({ px: [], res: [], pay: [], cut: [], split: [], ...o });
const snap = (list, date = '2026-12-24') => new Map(list.map(([code, close, chg_pct = 0]) => [code, { code, name: `測${code}`, close, chg_pct, date }]));

test('平均成本、手續費、部分賣出的已實現損益', () => {
  const p = H.replay([row('b', '2026-01-05', '2330', 1000, 100, 100), row('b', '2026-02-05', '2330', 1000, 120, 120), row('s', '2026-03-05', '2330', 500, 130, 50, 195)]);
  near(p.cost, 220220 * 0.75); assert.equal(p.qty, 1500);
  near(p.realized, 65000 - 245 - 220220 / 4);
  assert.deepEqual([p.short, p.fees], [0, 465]);
});

test('同一天先買後賣；賣超過的部分不算損益', () => {
  const p = H.replay([row('s', '2026-01-05', 'A', 1500, 110), row('b', '2026-01-05', 'A', 1000, 100)]);
  near(p.realized, 10000); assert.deepEqual([p.qty, p.short, p.cost], [0, 500, 0]);
  const none = H.replay([row('s', '2026-01-05', 'A', 10, 5)]);
  assert.deepEqual([none.realized, none.short, none.log[0].pl], [0, 10, null]);
});

test('股利公告對到除權息結果：現金加配股、現金增資、只有息', () => {
  const e = H.toEvents(rec({
    res: [['2022-07-28', 29.35, 26.86, 2.480784, '權息'], ['2023-04-07', 25.45, 25.16, 0.289219, '權'], ['2026-07-01', 34.45, 33.05, 1.4, '息']],
    pay: [['2022-07-28', 0.67, '2022-07-28', 0.67392509, 0], ['', 0, '2023-04-07', 0, 4.2], ['2026-07-01', 1.4, '', 0, 0]] }));
  assert.deepEqual(e.map(x => [x.d, x.cash, Math.round(x.stock * 1e6) / 1e6, Boolean(x.rights), Boolean(x.guess)]),
    [['2022-07-28', 0.67, 0.067393, false, false], ['2023-04-07', 0, 0, true, false], ['2026-07-01', 1.4, 0, false, false]]);
  const p = H.replay([row('b', '2022-07-27', '2884', 1000, 29.35)], e);
  assert.deepEqual([p.qty, p.divs], [1067, 670 + Math.floor(1067 * 1.4)]);
  assert.equal(p.log.some(l => l.e?.rights), true);
  assert.equal(H.replay([row('b', '2022-07-28', '2884', 1000, 27)], e.slice(0, 1)).divs, 0);      // 除息日才買的沒有
});

test('颱風順延：日期以結果為準；公告有、結果沒有的：最近的照算，夾在中間的標成不確定；2005 年以前整筆當現金', () => {
  const e = H.toEvents(rec({ res: [['2024-07-26', 100, 97, 3, '息']], pay: [['2024-07-24', 3, '', 0, 0], ['2020-07-01', 2, '', 0, 0], ['2024-10-01', 1, '', 0, 0]] }));
  assert.deepEqual(e.map(x => [x.d, x.cash, Boolean(x.guess)]), [['2020-07-01', 2, false], ['2024-07-26', 3, false], ['2024-10-01', 1, false]]);
  const gap = H.toEvents(rec({ res: [['2020-07-01', 100, 98, 2, '除息'], ['2024-07-01', 100, 97, 3, '息']], pay: [['2022-07-01', 1, '', 0, 0]] }));
  assert.deepEqual(gap.map(x => [x.d, x.cash, Boolean(x.guess)]), [['2020-07-01', 2, false], ['2022-07-01', 1, true], ['2024-07-01', 3, false]]);
  assert.deepEqual(H.toEvents(rec({ res: [['2004-06-14', 50.5, 43.33, 7.1737, '權息']] })).map(x => [x.cash, x.stock, x.whole]), [[7.1737, 0, true]]);
});

test('減資和分割：長榮退 6 元減六成、友達退 2 元減兩成、旺宏補虧損、0050 一拆四', () => {
  const e = H.toEvents(rec({ cut: [['2022-09-19', 80.8, 187, true], ['2022-10-11', 14.7, 15.87, true], ['2017-08-28', 16.55, 33.64, false]], split: [['2025-06-18', 188.65, 47.16], ['2025-06-18', 188.65, 47.16]] }));
  const at = d => e.filter(x => x.d === d);
  near(at('2022-09-19')[0].mult, 0.4, 1e-9); near(at('2022-09-19')[0].back, 6, 1e-9);
  near(at('2022-10-11')[0].mult, 0.8, 1e-9); near(at('2022-10-11')[0].back, 2, 1e-9);
  near(at('2017-08-28')[0].mult, 0.492, 1e-3);
  assert.deepEqual(at('2025-06-18').map(x => x.mult), [4]);
  const p = H.replay([row('b', '2022-01-03', '2603', 1000, 100)], at('2022-09-19'));
  assert.deepEqual([p.qty, p.cost, p.divs, p.realized], [400, 94000, 0, 0]);      // 退回來的錢從成本扣，不算賺到
  assert.equal(H.replay([row('b', '2025-01-02', '0050', 1001, 190)], at('2025-06-18')).qty, 4004);
});

test('自己記的股利調整會換掉同一天自動算的', () => {
  const e = [{ d: '2026-07-01', kind: 'div', cash: 2, stock: 0, mult: 1, back: 0 }], b = row('b', '2026-01-05', 'A', 1000, 10);
  assert.equal(H.replay([b], e).divs, 2000);
  assert.deepEqual([H.replay([b, row('a', '2026-07-01', 'A', 5, 1958)], e)].map(p => [p.divs, p.qty]), [[1958, 1005]]);
  assert.equal(H.replay([b, row('a', '2026-07-01', 'A', 0, 0)], e).divs, 0);
});

test('報酬率的本金：換股不重複算，全部當沖用最大的一天', () => {
  const f = H.replay([row('b', '2026-01-05', 'A', 1000, 100), row('s', '2026-02-05', 'A', 1000, 100)]).flows, g = H.replay([row('b', '2026-02-05', 'B', 1000, 100)]).flows;
  assert.equal(H.peakCapital([...f, ...g]), 100000);
  assert.equal(H.peakCapital(H.replay([row('b', '2026-01-05', 'A', 10, 100), row('s', '2026-01-05', 'A', 10, 110)]).flows), 1000);
});

test('年化報酬率', () => {
  near(H.annual([['2024-12-24', -100, 't']], 121, '2026-12-24'), 10, 0.02);
  assert.equal(H.annual([['2026-06-24', -100, 't']], 121, '2026-12-24'), null);
  near(H.annual([['2024-12-24', -100, 't'], ['2025-12-24', 110, 't']], 0, '2026-12-24'), 10, 0.02);
  assert.equal(H.annual([['2024-12-24', -100, 't']], 0, '2026-12-24'), null);
});

test('總表：市值、今天、總損益、股利分年、接下來的除權息', () => {
  const s = { discount: 60, rows: [row('b', '2026-01-05', '2330', 1000, 2000, 100), row('b', '2026-12-24', '2317', 1000, 201), row('s', '2026-12-24', '2330', 200, 2110, 0, 0), row('b', '2026-01-05', '9999', 1, 50)] };
  const byCode = snap([['2330', 2120, 6], ['2317', 200, 0]]), exdiv = [{ code: '2330', date: '2026-12-20', cash: 5, stock: null }, { code: '2330', date: '2026-12-30', cash: 6, stock: 0.1 }, { code: '2317', date: '2026-12-30', cash: null, stock: null }];
  const r = H.summarize(s, { byCode, day: '2026-12-24', exdiv });
  assert.equal(r.mv, 800 * 2120 + 200000); assert.equal(r.divs, 5000);
  near(r.today, 800 * 120 + 200 * 110 - 1000);      // 昨天就有的看漲跌、今天賣的看賣價、今天買的看買價
  const total = 800 * 2120 + 200 * 2110 + 5000 - 2000100 - 1000; near(r.total, total); near(r.ret, total / r.base * 100);
  assert.deepEqual(r.byYear, [[2026, 5000]]);
  assert.deepEqual(r.coming.map(c => [c.code, c.cash, c.shares]), [['2330', 4800, 80], ['2317', null, null]]);
  assert.deepEqual(r.gaps.map(g => [g.k, g.codes]), [['price', ['9999']], ['long', ['2330', '9999']]]);
  assert.equal(r.versus, null);
});

test('跟 0050 比：買的就是 0050 時兩邊差不到一股；一拆四、股利、分批賣都一樣', () => {
  const days = ['2025-01-02', '2025-06-17', '2025-06-18', '2025-07-21', '2025-12-01', '2026-12-24'], price = [200, 188.65, 47.5, 51, 60, 89.25];
  const long = new Map([['0050', rec({ px: days.map((d, i) => [d, price[i]]), res: [['2025-07-21', 51.45, 51.09, 0.36, '息']], pay: [['2025-07-21', 0.36, '', 0, 0]], split: [['2025-06-18', 188.65, 47.16]] })]]);
  const buy = row('b', '2025-01-02', '0050', 10000, 200, 1710), sell = row('s', '2025-12-01', '0050', 20000, 60, 1026, 1200);
  const r = H.summarize({ discount: 60, rows: [buy, sell] }, { byCode: snap([['0050', 89.25]]), day: '2026-12-24', long });
  assert.equal(r.held[0].qty, 20000); near(r.divs, 14400);
  near(r.versus.me.pl, r.versus.bench.pl, 3); near(r.versus.me.year, r.versus.bench.year, 0.001);
  r.versus.days.forEach((d, i) => near(r.versus.mine[i], r.versus.other[i], 3));
  near(r.versus.mine.at(-1), r.versus.me.pl, 0.01); near(r.total, r.versus.me.pl, 0.01);
  assert.equal(r.gaps.length, 0);
});

test('跟 0050 比：期初庫存、多賣、沒資料、0050 還沒上市的不放進去', () => {
  const px = [['2003-07-01', 37], ['2026-12-24', 89.25]], long = new Map([['0050', rec({ px })], ...['111A', '111B', '111C', '111D'].map(c => [c, rec({ px: [['2001-01-02', 10], ['2026-12-24', 20]] })])]);
  const s = { discount: 60, rows: [row('b', '2001-01-02', '111D', 100, 10), row('i', '2026-12-01', '111A', 100, 10), row('b', '2005-01-03', '111C', 100, 10), row('s', '2026-12-01', '111B', 100, 10), row('b', '2026-12-01', '111E', 100, 10)] };
  const v = H.summarize(s, { byCode: snap([['0050', 89.25], ...['111A', '111B', '111C', '111D', '111E'].map(c => [c, 20])]), day: '2026-12-24', long }).versus;
  assert.equal(v.use, 1); assert.deepEqual(Object.fromEntries(v.left.map(l => [l.code, l.why])), { '111A': 'init', '111B': 'short', '111D': 'old', '111E': 'data' });
});

test('除息那天沒成交，走勢不會跳一下', () => {
  const px = [['2026-01-05', 100], ['2026-01-06', 100], ['2026-01-07', 100], ['2026-01-08', 100]], long = new Map([['0050', rec({ px })], ['111A', rec({ px: [px[0], px[1], ['2026-01-08', 50]], split: [['2026-01-07', 100, 50]] })]]);
  const v = H.summarize({ discount: 0, rows: [row('b', '2026-01-05', '111A', 1000, 100)] }, { byCode: snap([['0050', 100], ['111A', 50]], '2026-01-08'), day: '2026-01-08', long }).versus;
  assert.deepEqual(v.mine, [0, 0, 0, 0]);
});

test('剛買、FinMind 還沒有股價的，走勢最後一天跟總損益一樣', () => {
  const long = new Map([['0050', rec({ px: [['2026-01-05', 100], ['2026-01-06', 100]] })], ['111A', rec({ px: [] })]]);
  const v = H.summarize({ discount: 0, rows: [row('b', '2026-01-06', '111A', 1000, 100)] }, { byCode: snap([['0050', 100], ['111A', 50]], '2026-01-08'), day: '2026-01-08', long }).versus;
  assert.deepEqual([v.mine.at(-1), v.me.pl], [-50000, -50000]);
});

test('稅率：股票、ETF、債券 ETF、主動式債券 ETF、REITs', () => {
  assert.deepEqual([['2330', '2026-12-24'], ['0050', '2026-12-24'], ['00878', '2026-12-24'], ['00679B', '2030-01-02'], ['00981D', '2026-12-24'], ['00981D', '2027-01-04'], ['01004T', '2026-12-24']].map(a => H.taxRate(...a)), [0.003, 0.001, 0.001, 0, 0.001, 0, 0]);
  assert.deepEqual(H.costs('s', '2330', 1000, 100, 60, '2026-12-24'), { fee: 85, tax: 300 });
});

test('存檔：來回一樣，看不懂的丟掉', () => {
  const s = { discount: 28, look: true, rows: [row('b', '2026-01-05', '2330', 1000, 100.5, 20), row('a', '2026-02-05', '2330', -5, 10)] };
  assert.deepEqual(H.clean(JSON.parse(JSON.stringify(H.dump(s)))), s);
  assert.deepEqual(H.clean({ discount: 'x', rows: [['2026-02-30', '2330', 'b', 1, 1, 0, 0], ['2026-01-05', '<b>', 'b', 1, 1, 0, 0], ['2026-01-05', '2330', 'b', -1, 1, 0, 0], null, ['2026-01-05', '2330', 'b', 1.5, 1, 0, 0]] }), H.fresh());
  assert.ok(JSON.stringify(H.dump({ discount: 60, rows: Array(H.LIMIT_ROWS).fill(row('s', '2026-01-05', '00878B', 123000, 1234.55, 1234, 12345)) })).length < 60000);
  for (const bad of [{ d: '2027-01-01' }, { code: '' }, { qty: 0 }, { px: 0 }, { fee: -1 }, { k: 'z' }]) assert.throws(() => H.makeRow({ ...row('b', '2026-01-05', '2330', 1, 1), ...bad }, '2026-12-25'));
});

test('合併兩台裝置：一樣的不重複，同一份裡重複的留著', () => {
  const a = row('b', '2026-01-05', '2330', 1, 1), b = row('b', '2026-01-06', '2330', 1, 1);
  const u = H.union([a, a], [a, b, b]); assert.deepEqual([u.rows.length, u.added], [4, 2]);
});

test('匯出再匯入一樣；Excel 吃掉的 0 補回來；民國年、融券、缺手續費', () => {
  const s = { discount: 60, rows: [row('b', '2026-01-05', '0050', 1000, 60, 51), row('s', '2026-02-05', '0050', 500, 70, 29, 35), row('a', '2026-03-05', '0050', -3, 100)] }, byCode = snap([['0050', 80]]);
  const csv = H.csvRows(H.summarize(s, { byCode, day: '2026-12-24', exdiv: [{ code: '0050', date: '2026-12-20', cash: 1 }] }), c => byCode.get(c)?.name || '').map(r => r.map(v => v ?? '').join(',')).join('\r\n');
  const known = c => ['0050', '00878', '2330'].includes(c), opt = { known, discount: 60, today: '2026-12-25' };
  const english = 'Date,Code,Name,Action,Shares,Price,Commission,Tax,Cash,P/L\n2026-12-01,2330,TSMC,Buy,1000,100,86,0,,\n2026-12-02,2330,TSMC,Opening position,5,90,0,0,,\n2026-12-03,2330,TSMC,Dividend adjustment,0,,,,500,\n2026-12-04,2330,TSMC,Dividend (auto),,,,,1,\n2026-12-05,2330,TSMC,Sell,5,100,20,1,,3\n';
  const en = H.importRows(english, opt); assert.deepEqual([en.rows.map(r => r.k).join(''), en.bad, en.auto], ['bias', [], 1]);
  const back = H.importRows(csv, opt); assert.deepEqual([back.rows, back.bad, back.auto], [s.rows, [], 1]);
  const other = H.importRows('某某證券\n成交日期,股票代號,買賣別,成交股數,成交價\n115/1/5,50,現股買進,"1,000",60\n2026/02/05,878,現賣,100,20.5\n20260206,2330,融券賣出,1000,900\n亂,2330,買,1,1\n', opt);
  assert.deepEqual(other.rows.map(r => [r.d, r.code, r.k, r.qty, r.px, r.fee, r.tax]), [['2026-01-05', '0050', 'b', 1000, 60, 51, 0], ['2026-02-05', '00878', 's', 100, 20.5, 1, 2]]);
  assert.deepEqual(other.bad.map(b => b[0]), [5, 6]);
  assert.throws(() => H.importRows('a,b\n1,2', opt), /日期/);
});

test('FinMind 的欄位整理', () => {
  const r = toHold([[{ date: '2026-01-02', close: 5 }, { date: '2026-01-05', close: 0 }], [{ date: '2026-07-01', before_price: 34.45, after_price: 33.05, stock_and_cache_dividend: 1.4, stock_or_cache_dividend: '息' }],
    [{ CashExDividendTradingDate: '2026-07-01', CashEarningsDistribution: 1, CashStatutorySurplus: 0.4, StockExDividendTradingDate: '', CashDividendPaymentDate: '2026-07-30' }], [{ date: '2022-09-19', ClosingPriceonTheLastTradingDay: 80.8, PostReductionReferencePrice: 187, ReasonforCapitalReduction: 'Cash refund' }], []]);
  assert.deepEqual(r, { px: [['2026-01-02', 5]], res: [['2026-07-01', 34.45, 33.05, 1.4, '息']], pay: [['2026-07-01', 1.4, '', 0, 0, '2026-07-30']], cut: [['2022-09-19', 80.8, 187, true]], split: [] });
});
