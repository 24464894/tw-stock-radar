import test from 'node:test';
import assert from 'node:assert/strict';
import { toBars, toInsti, toMargin, mergeDoc } from '../../site/js/longHistory.js';

const px = (date, close, spread, extra = {}) => ({ date, open: close, max: close + 1, min: close - 1, close, spread, Trading_Volume: 12_600, ...extra });

test('股價：沒成交略過、開盤 0 用收盤補、除權息當天漲跌是 null', () => {
  const b = toBars([px('2020-01-02', 100, 1), px('2020-01-03', 0, 0), px('2020-01-06', 95, 0), px('2020-01-07', 95, 0), px('2020-01-08', 96, 1, { open: 0, min: 0 })]);
  assert.deepEqual(b.map(x => x[0]), ['2020-01-02', '2020-01-06', '2020-01-07', '2020-01-08']);
  assert.deepEqual(b[0], ['2020-01-02', 100, 101, 99, 100, 13, 1]);
  assert.deepEqual(b.map(x => x[6]), [1, null, 0, 1]);
  assert.deepEqual(b[3].slice(1, 5), [96, 97, 96, 96]);
});

test('三大法人：合併外資自營、自營避險，換算成張', () => {
  const row = (name, buy, sell) => ({ date: '2026-12-24', name, buy, sell });
  assert.deepEqual(toInsti([row('Foreign_Investor', 9000, 1000), row('Foreign_Dealer_Self', 0, 0), row('Investment_Trust', 1000, 3000), row('Dealer_self', 2000, 0), row('Dealer_Hedging', 0, 1000), row('別的', 9e9, 0)]),
    [['2026-12-24', 8, -2, 1, 7]]);
});

test('合併：同一天以本站為準、缺的日子補上、對不起來就不接', () => {
  const long = { bars: toBars([px('2020-01-02', 10, 0), px('2026-11-05', 50, 1), px('2026-11-06', 51, 1), px('2026-11-09', 52, 1)]),
    insti: [['2026-11-06', 1, 1, 1, 3]], margin: toMargin([{ date: '2026-11-05', MarginPurchaseTodayBalance: 5, MarginPurchaseYesterdayBalance: 4, ShortSaleTodayBalance: 1, ShortSaleYesterdayBalance: 0 }]) };
  const doc = { code: 'X', bars: [['2026-11-05', 50, 50, 50, 50, 99], ['2026-11-09', 52, 52, 52, 52, 98, 7]], insti: [], margin: [['2026-11-05', 5, null, 1, null], ['2026-11-09', 6, 5, 1, 1]] };
  const m = mergeDoc(doc, long);
  assert.deepEqual(m.bars.map(b => [b[0], b[5], b[6]]), [['2020-01-02', 13, 0], ['2026-11-05', 99, 1], ['2026-11-06', 13, 1], ['2026-11-09', 98, 7]]);
  assert.deepEqual(m.margin, [['2026-11-05', 5, 4, 1, 0], ['2026-11-09', 6, 5, 1, 1]]);
  assert.equal(m.insti.length, 1);
  assert.equal(m.long, true);
  assert.equal(doc.bars.length, 2);   // 不改到原本的資料
  assert.throws(() => mergeDoc({ ...doc, bars: doc.bars.map(b => [b[0], 1, 1, 1, 1, 1]) }, long), /對不上/);
});
