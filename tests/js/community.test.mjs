// 交流區的計算：從持股、模擬交易、自己填的變成一張單，和「只送出勾了的」。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../site/js/community.js';
import * as P from '../../site/js/paper.js';
import { parseRoute } from '../../site/js/route.js';

const DAY = '2026-12-24', row = (k, d, code, qty, px, fee = 0, tax = 0) => ({ k, d, code, qty, px, fee, tax });
const snap = list => new Map(list.map(([code, close]) => [code, { code, name: `測${code}`, close, chg_pct: 0, date: DAY }]));
const mine = (rows, by, more = {}) => C.fromHoldings({ discount: 60, look: false, rows }, { byCode: snap(by), day: DAY, exdiv: [{ code: 'x', date: '2020-01-01' }], ...more });

test('持股：手上的用現價，賣掉的用賣價，天數從這一批開始算', () => {
  const list = mine([row('b', '2026-12-01', '2330', 1000, 100, 100), row('s', '2026-12-04', '2330', 1000, 120, 100, 360), row('b', '2026-12-14', '2330', 500, 110, 55)], [['2330', 121]]);
  assert.equal(list.length, 2);
  const [open, closed] = list;
  assert.deepEqual([open.state, open.day, open.days, open.qty, open.price], ['open', DAY, 10, 500, 121]);
  assert.equal(open.cost, 110.11); assert.equal(open.ret, 9.89);
  assert.deepEqual([closed.state, closed.day, closed.days, closed.qty, closed.price, closed.cost], ['closed', '2026-12-04', 3, 1000, 120, 100.1]);
  assert.equal(closed.ret, Math.round((119540 / 100100 - 1) * 1e4) / 100);
});
test('持股：「已經持有」不寫天數；賣超過、沒有現價的不列；美股不列；股利不算進報酬率', () => {
  assert.equal(mine([row('i', '2026-12-01', '2330', 1000, 100)], [['2330', 110]])[0].days, null);
  assert.deepEqual(mine([row('b', '2026-12-01', '2330', 100, 100), row('s', '2026-12-02', '2330', 200, 100)], [['2330', 110]]), []);
  assert.deepEqual(mine([row('b', '2026-12-01', '9999', 100, 100)], [['2330', 110]]), []);
  assert.deepEqual(mine([row('b', '2026-12-01', 'NVDA', 100, 100)], [['NVDA', 110]]), []);
  const div = [{ code: '2330', date: '2026-12-10', cash: 5 }];
  assert.equal(mine([row('b', '2026-12-15', '2330', 1000, 100)], [['2330', 110]], { exdiv: div })[0].ret, 10);
  assert.equal(mine([row('b', '2026-12-01', '2330', 1000, 100)], [['2330', 110]], { exdiv: div })[0].ret, 10);
});
test('持股：本站的除權息資料開始以前就買的，標成可能不準', () => {
  const exdiv = [{ code: '2317', date: '2026-07-01', cash: 1 }];
  assert.deepEqual(mine([row('b', '2020-01-02', '2330', 1000, 100), row('b', '2026-12-01', '2317', 1000, 100)], [['2330', 110], ['2317', 100]], { exdiv }).map(t => [t.code, t.rough]), [['2330', true], ['2317', false]]);
});

const bars = (...px) => px.map((p, i) => [`2026-12-${String(14 + i).padStart(2, '0')}`, p, p + 1, p - 1, p, 1000, i ? p - px[i - 1] : 0]);
test('模擬交易：庫存和每一次賣出，自動結算的不列', () => {
  const doc = { bars: bars(100, 102, 104, 106, 108) }, at = d => Date.parse(`${d}T20:00:00+08:00`), o = (id, side, d, qty) => ({ id, code: '2330', side, type: 'open', qty, at: at(d), st: 'wait' });
  const run = { ...P.settle({ ...P.fresh(1e6, 60, at('2026-12-13')), orders: [o('p1', 'buy', '2026-12-13', 2000), o('p2', 'sell', '2026-12-16', 1000)] }, new Map([['2330', doc]])), docs: new Map([['2330', doc]]) };
  const [open, closed] = C.fromPaper(run);
  assert.deepEqual([open.source, open.state, open.day, open.days, open.qty, open.price], ['paper', 'open', '2026-12-18', 4, 1000, 108]);
  assert.deepEqual([closed.state, closed.day, closed.days, closed.qty, closed.price], ['closed', '2026-12-17', 3, 1000, 106]);
  const sold = run.state.orders.find(x => x.side === 'sell');
  assert.equal(closed.ret, Math.round(sold.plPct * 100) / 100);
  assert.ok(Math.abs(closed.cost - 100.0855) < 0.01, String(closed.cost));
  sold.id = 'x20261217'; sold.note = '價格基準改變，用前一天收盤結算';
  assert.equal(C.fromPaper(run).length, 1);
  assert.deepEqual(C.fromPaper({ ...run, state: { orders: [], divs: [] }, book: { pos: new Map() } }), []);
});

test('自己填：報酬率扣掉手續費和稅；價格、日期不對就說', () => {
  const doc = { bars: bars(100, 102, 104, 106, 108) }, f = o => C.fromForm({ code: '2330', state: 'closed', d0: '2026-12-14', px0: '100', d1: '2026-12-16', px1: '104', ...o }, doc);
  const t = f();
  assert.deepEqual([t.day, t.days, t.cost, t.price, t.qty, t.source], ['2026-12-16', 2, 100, 104, null, 'manual']);
  assert.equal(t.ret, Math.round(((104000 - 88 - 312) / 100085 - 1) * 1e4) / 100);
  const open = f({ state: 'open' }); assert.deepEqual([open.day, open.price], ['2026-12-18', 108]);
  assert.equal(f({ d0: '2026-11-02', px0: '5' }).rough, true);             // 比本站的資料早，沒辦法檢查
  for (const [o, why] of [[{ px0: '150' }, /99 到 101/], [{ d1: '2026-12-13' }, /不能比買進日早/], [{ d1: '2026-12-25' }, /還沒有出來/], [{ d0: '' }, /日期/], [{ px0: '0' }, /成交價/], [{ code: 'NVDA' }, /台股/], [{ code: '<b>' }, /台股/]]) assert.throws(() => f(o), why);
  assert.throws(() => C.fromForm({ code: '2330', state: 'open', d0: '2026-12-14', px0: '100' }, { bars: [...bars(100, 102), ['2026-12-16', 25, 26, 24, 25, 1, 0]] }), /分割/);
});

test('只送出勾了的：成本、價格、股數預設是空的，也不會帶 rough', () => {
  const t = mine([row('b', '2026-12-14', '2330', 1000, 100)], [['2330', 110]])[0];
  assert.deepEqual(C.shown(t, { body: ' 看好 ' }), { code: '2330', source: 'holdings', state: 'open', day: DAY, days: 10, ret: 10, cost: null, price: null, qty: null, body: '看好' });
  assert.deepEqual((({ cost, price, qty }) => [cost, price, qty])(C.shown(t, { price: true, qty: true })), [100, 110, 1000]);
});
test('資料庫來的一列：看不懂的數字和代號不畫', () => {
  const p = C.cleanPost({ code: '"><img>', source: 'verified', ret: 'abc', cost: null, price: 'x', qty: '1000', days: undefined, comments: null });
  assert.deepEqual([p.code, p.source, p.ret, p.cost, p.price, p.qty, p.days, p.comments], ['', 'manual', 0, null, null, 1000, null, 0]);
});

test('網址', () => {
  const id = '00000000-0000-4000-8000-000000000001', r = h => { const { page, ...x } = parseRoute(h); assert.equal(page, 'community'); return x; };
  assert.deepEqual(r('#/community'), { tab: 'all', code: null });
  assert.deepEqual(r('#/community?code=2330'), { tab: 'all', code: '2330' });
  assert.deepEqual(r('#/community?code=NVDA'), { tab: 'all', code: null });
  assert.deepEqual(r(`#/community/post/${id}`), { tab: 'post', id });
  assert.deepEqual(r('#/community/post/<x>'), { tab: 'all', code: null });
  assert.deepEqual(r('#/community/new?from=holdings&code=00679b'), { tab: 'new', code: '00679B', from: 'holdings' });
  assert.deepEqual(r('#/community/new?from=evil'), { tab: 'new', code: null, from: null });
  assert.deepEqual([r('#/community/mine'), r('#/community/review')], [{ tab: 'mine' }, { tab: 'review' }]);
});
