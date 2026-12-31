// 股利月曆：已除息、已公告、照前一年推估分開算；除息日和發放日分開排；金額跟我的持股一樣。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../site/js/holdings.js';
import * as D from '../../site/js/divcal.js';
import { toHold } from '../../site/js/longHistory.js';

const day = '2026-12-30', byCode = new Map(['2330', '2884', '0056', '1101'].map(code => [code, { code, name: code, close: 100, chg_pct: 0, date: day }]));
const row = (k, d, code, qty, px) => ({ k, d, code, qty, px, fee: 0, tax: 0 }), div = (code, date, cash, stock = null, type = '息') => ({ code, name: code, date, type, cash, stock });
const model = (rows, { exdiv = [], pays = [], long = new Map(), us = [] } = {}) => D.build({ rows, sum: H.summarize({ discount: 60, look: false, rows }, { byCode, day, exdiv, long, us }), exdiv, pays, long, day });
const short = items => items.map(i => [i.code, i.ex, i.pay, i.state, i.cash, i.shares]);
const hold = o => toHold([[], [], [], [], []].map((x, i) => o[['price', 'res', 'pay', 'cut', 'split'][i]] || x));
const pay = (ex, cash, day_ = '') => ({ CashExDividendTradingDate: ex, CashEarningsDistribution: cash, CashDividendPaymentDate: day_ });
const paid = (d, cash) => ({ date: d, before_price: 100, after_price: 100 - cash, stock_and_cache_dividend: cash, stock_or_cache_dividend: '息' });

test('已除息的跟持股頁同一個數字；還沒除息的照現在的股數；配股之後的那次股數會變多', () => {
  const rows = [row('b', '2026-12-01', '2330', 1000, 100), row('b', '2026-12-01', '2884', 1000, 30), row('s', '2026-12-29', '2330', 500, 100)];
  const exdiv = [div('2330', '2026-12-15', 5), div('2330', '2027-01-15', 6), div('2884', '2027-01-05', 1, 0.05, '權息'), div('2884', '2027-03-05', 1), div('1101', '2027-01-08', 9)];
  const m = model(rows, { exdiv, pays: [{ code: '2330', date: '2027-01-15', pay: '2027-02-11' }] });
  assert.deepEqual(short(m.items), [['2330', '2026-12-15', null, 'done', 5000, 0], ['2884', '2027-01-05', null, 'coming', 1000, 50], ['2330', '2027-01-15', '2027-02-11', 'coming', 3000, 0], ['2884', '2027-03-05', null, 'coming', 1050, 0]]);
  assert.deepEqual(m.items.map(i => i.qty), [null, 1000, 500, 1050]);
});

test('照除息日和照發放日分開排；查不到發放日的另外放，不會塞進除息的那個月', () => {
  const rows = [row('b', '2026-12-01', '2330', 1000, 100), row('b', '2026-12-01', '2884', 1000, 30)];
  const m = model(rows, { exdiv: [div('2330', '2026-12-15', 5), div('2330', '2027-01-15', 6), div('2884', '2027-01-05', 1)], pays: [{ code: '2330', date: '2026-12-15', pay: '2027-01-12' }, { code: '2330', date: '2027-01-15', pay: '2027-02-11' }] });
  const ex = D.arrange(m, { basis: 'ex', period: 'next', est: false, day }), pd = D.arrange(m, { basis: 'pay', period: 'next', est: false, day });
  const sums = a => a.months.filter(x => x.items.length).map(x => [x.ym, x.done, x.coming]);
  assert.deepEqual([ex.months.length, ex.months[0].ym, ex.months[11].ym], [12, '2026-12', '2027-11']);
  assert.deepEqual(sums(ex), [['2026-12', 5000, 0], ['2027-01', 0, 7000]]); assert.deepEqual(ex.missing.items, []);
  assert.deepEqual(sums(pd), [['2027-01', 5000, 0], ['2027-02', 0, 6000]]);
  assert.deepEqual([pd.missing.items.map(i => i.code), pd.missing.coming, pd.total], [['2884'], 1000, { done: 5000, coming: 6000, est: 0 }]);
  assert.deepEqual([ex.total, ex.max], [{ done: 5000, coming: 7000, est: 0 }, 7000]);
  assert.deepEqual(sums(D.arrange(m, { basis: 'ex', period: '2026', est: false, day })), [['2026-12', 5000, 0]]);
  assert.deepEqual(D.periods(m, day), ['next', '2026']);
});

test('前一年推估：公告了的那次不重複算，月配息的下個月還是推估，拆股先換算，而且不混進已公告', () => {
  // 每月配息：去年 1/17 到今年 12/17，加上已公告的明年 1/18
  const months = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(2025, 11 + i, 17)).toISOString().slice(0, 10));
  const long = new Map([['0056', hold({ res: months.map(d => paid(d, 1)), pay: [...months.map(d => pay(d, 1, d.replace(/17$/, '28'))), pay('2027-01-18', 1.1, '2027-02-10')], split: [{ date: '2026-06-01', before_price: 200, after_price: 100 }] })]]);
  const rows = [row('b', '2026-12-01', '0056', 1000, 100)], m = model(rows, { long });
  assert.deepEqual(short(m.items.filter(i => i.state !== 'est')), [['0056', '2026-12-17', '2026-12-28', 'done', 1000, 0], ['0056', '2027-01-18', '2027-02-10', 'coming', 1100, 0]]);
  const est = m.items.filter(i => i.state === 'est');
  assert.deepEqual(est.map(i => i.ex), Array.from({ length: 11 }, (_, i) => `2027-${String(i + 2).padStart(2, '0')}-17`));
  assert.deepEqual(est.map(i => i.cash), [500, 500, 500, 500, ...Array(7).fill(1000)]);      // 6/1 一拆二以前的，每股換成一半
  assert.deepEqual([est[0].pay, est[0].last], ['2027-02-28', '2026-02-17']);
  const off = D.arrange(m, { basis: 'ex', period: 'next', est: false, day }), on = D.arrange(m, { basis: 'ex', period: 'next', est: true, day });
  assert.deepEqual([off.total, on.total.coming, on.total.done], [{ done: 1000, coming: 1100, est: 0 }, 1100, 1000]); assert.ok(on.total.est > 0);
});

test('一年一次的：除息日差幾個星期還是同一次；今年已經配過就不再推估到一個月後', () => {
  const at = (past, now) => D.repeats([...past, ...now].map(([d, cash]) => ({ d, kind: 'div', cash, stock: 0, mult: 1, back: 0 })), day).map(e => e.ex);
  assert.deepEqual(at([['2026-01-20', 3], ['2026-07-10', 2]], []), ['2027-01-20', '2027-07-10']);
  assert.deepEqual(at([['2026-01-20', 3]], [['2027-02-25', 3]]), []);
  assert.deepEqual(at([['2026-01-20', 3]], [['2026-12-28', 3]]), ['2027-12-28']);       // 提早到 12 月底配了，1 月不會再有一次
  assert.deepEqual(D.repeats([{ d: '2026-01-20', kind: 'div', cash: 3, stock: 0, mult: 1, back: 0 }], day, ['2027-01-25']), []);      // 日期公告了、金額還沒
  assert.deepEqual(at([['2025-11-20', 3]], []), []);                                     // 超過一年沒配，不算
});

test('公告的除息日順延幾天，發放日還是查得到；發放日比除息日早的是錯的，不用', () => {
  const long = new Map([['2330', { pay: [['2026-07-24', 3, '', 0, 0, '2026-08-15'], ['2026-10-01', 1, '', 0, 0, '2026-09-01']] }]]), f = D.payDays([], long);
  assert.deepEqual([f('2330', '2026-07-26'), f('2330', '2026-10-01'), f('2330', '2026-12-01'), f('1101', '2026-07-24')], ['2026-08-15', null, null, null]);
});

test('金額還沒公布的另外列；現金增資不是股利；自己改過的照自己的；賣光的以前領過也算', () => {
  const rows = [row('b', '2026-12-01', '2330', 1000, 100), { k: 'a', d: '2026-12-15', code: '2330', qty: 0, px: 4980, fee: 0, tax: 0 }, row('b', '2026-12-01', '1101', 1000, 30), row('s', '2026-12-28', '1101', 1000, 30)];
  const m = model(rows, { exdiv: [div('2330', '2026-12-15', 5), div('2330', '2027-01-07', null), { ...div('2330', '2027-02-07', null, null, '權'), sub: 0.1 }, div('1101', '2026-12-16', 2), div('1101', '2027-01-16', 2)] });
  assert.deepEqual(m.unknown, [{ code: '2330', ex: '2027-01-07' }]);
  assert.deepEqual(m.items.map(i => [i.code, i.ex, i.cash, i.own]), [['2330', '2026-12-15', 4980, true], ['1101', '2026-12-16', 2000, false]]);
});
