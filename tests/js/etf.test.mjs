// ETF 專區的計算：分類照官方代號、沒有的照代號字母，排序時沒有資料的排最後，配息和預告不混在一起。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX, counts, etfRows, groupOf, href, isActive, isEtf, kindOf, pick, state, versus } from '../../site/js/etf.js';

const date = '2026-12-23';
const s = (code, name, more = {}) => ({ code, name, date, close: 20, value: 1, ...more });
const snapshot = { date, stocks: [
  s('0050', '元大台灣50', { value: 90 }), s('0056', '元大高股息', { value: 50 }), s('00646', '元大S&P500'), s('00679B', '元大美債20年'), s('00631L', '元大台灣50正2'), s('00635U', '期元大S&P黃金'),
  s('00980A', '主動野村臺灣優選'), s('00999', '新來的'), s('00888', '早就下市', { date: '2026-11-02' }), s('2330', '台積電')] };
const doc = { rows: {
  '0050': { type: 'AH11', index: '臺灣50指數', nav: ['2026-12-22', 19.9, 0.5], fee: ['2026-11', 0.15, 0.02], size: ['2026-11-30', 15000], div: [['2026-07-21', '2026-08-11', 0.36]] },
  '0056': { type: 'AH11', index: '臺灣高股息指數', nav: ['2026-12-23', 20, 0], fee: ['2026-11', 0.4, 0.05], div: [] },
  '00646': { type: 'AH21', index: '標普 500 指數', nav: ['2026-12-22', 20, 0] }, '00679B': { type: 'AH22', index: null },
} };
const ex = [{ code: '0050', date: '2026-12-18', cash: 1 }, { code: '0056', date: '2026-12-29', cash: 0.9 }, { code: '0056', date: '2027-03-20', cash: null }, { code: '2330', date: '2026-12-28', cash: 6 }];
const rows = etfRows(snapshot, doc, ex), row = c => rows.find(r => r.code === c), ids = (g, r = rows) => r.filter(groupOf(g).test).map(x => x.code);

test('只收還在交易的 ETF，一般股票不算', () => {
  assert.deepEqual([isEtf('0050'), isEtf('2330'), isEtf('')], [true, false, false]);
  assert.equal(row('00888'), undefined); assert.equal(row('2330'), undefined); assert.equal(rows.length, 8);
});
test('分類：先看官方代號，再看代號的字母，都沒有就是不知道', () => {
  assert.deepEqual(['0050', '00646', '00679B', '00631L', '00635U', '00980A', '00999'].map(c => row(c).kind), ['tw', 'world', 'bond', 'lev', 'goods', null, null]);
  assert.deepEqual([isActive('00980A'), isActive('00980D'), isActive('0050'), isActive('00980A', { type: 'AH11' })], [true, true, false, false]);
  assert.equal(kindOf('00632R', { type: 'AH13' }), 'lev');
  assert.deepEqual(ids('broad'), ['0050', '00646']); assert.deepEqual(ids('income'), ['0056']); assert.deepEqual(ids('other'), ['00635U']);
  assert.equal(counts(rows).all, 8);
  const en = etfRows({ date, stocks: [s('0056', 'Yuanta Div', { zh: '元大高股息' })] }, null);      // 英文版名稱是英文，看中文原名
  assert.deepEqual(ids('income', en), ['0056']);
});
test('配息：除過的和還沒除的分開，除過的用比較新的那一份', () => {
  assert.deepEqual([row('0050').paid, row('0050').paid_date, row('0050').paid_pct], [1, '2026-12-18', 5]);
  assert.deepEqual([row('0056').paid, row('0056').next_date, row('0056').next_cash], [null, '2026-12-29', 0.9]);
});
test('排序：沒有資料的永遠排最後；找得到名稱、代號、指數', () => {
  const f = { group: 'all', q: '', sort: 'fee', dir: 1 };
  assert.deepEqual(pick(rows, f).slice(0, 2).map(r => r.code), ['0050', '0056']);
  assert.deepEqual(pick(rows, { ...f, dir: -1 }).slice(0, 2).map(r => r.code), ['0056', '0050']);
  assert.deepEqual(pick(rows, { ...f, q: '標普' }).map(r => r.code), ['00646']);
  assert.deepEqual(pick(rows, { ...f, only: new Set(['00679B', '2330']) }).map(r => r.code), ['00679B']);
});
test('還沒有官方資料時也能用，資料日期寫得出來', () => {
  const bare = etfRows(snapshot, null);
  assert.equal(state(bare, null), null); assert.deepEqual(ids('bond', bare), ['00679B']); assert.equal(bare[0].nav, null);
  assert.deepEqual(state(rows, doc), { nav: '2026-12-23', n: 3, older: 2, size: '2026-11-30', fee: '2026-11', total: 8 });
});
test('網址記得分類、看什麼和選了哪幾檔', () => {
  assert.equal(href(), '#/etf'); assert.equal(href({ group: 'bond', view: 'cost', codes: ['0050', '0056'] }), '#/etf?g=bond&v=cost&c=0050,0056');
  assert.equal(MAX, 5); assert.equal(versus(['0050']), null);
});
