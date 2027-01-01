// 行情帶自己跑：接成一圈不露空白、換名單時不會跳、記得有沒有按暫停。真的動起來看 tests/browser/tape.spec.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';

const saved = {};
globalThis.localStorage = { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
const { wants, remember, copies, wrap, anchor, rejoin, slow } = await import(new URL('../../site/js/tape.js', import.meta.url));

test('不管螢幕多寬、股票多少，跑到最後面都不會露出空白', () => {
  for (const view of [320, 390, 1440, 1904, 3840, 5120]) for (const set of [110, 700, 2300]) assert.ok(copies(view, set) * set - set >= view, `${view} ${set}`);
  assert.equal(copies(1440, 0), 1); assert.equal(copies(0, 500), 1);
});
test('往前往後拖過頭都接得起來', () => {
  assert.equal(wrap(2350, 2300), 50); assert.equal(wrap(-50, 2300), 2250); assert.equal(wrap(-4650, 2300), 2250); assert.equal(wrap(10, 0), 0);
});
test('名單換了，左邊那一檔留在原地', () => {
  const was = [['A', 0, 100], ['B', 100, 100], ['C', 200, 100]], a = anchor(was, 130);
  assert.deepEqual(a, { code: 'B', by: 30 });
  const now = [['A', 0, 100], ['N', 100, 80], ['B', 180, 100], ['C', 280, 100]];
  assert.equal(rejoin(now, a, 130, 380), 210);
  assert.equal(rejoin(now.filter(x => x[0] !== 'B'), a, 130, 280), 130);      // 那一檔被移除了
  assert.equal(rejoin(now, null, 0, 380), 0);
});
test('電腦設定減少動態效果的人預設不動，按過的照他選的', () => {
  assert.equal(wants(false), true); assert.equal(wants(true), false);
  remember(true); assert.equal(wants(true), true);
  remember(false); assert.equal(wants(false), false);
});
test('放開手以後越滑越慢，會停', () => {
  let v = 3, n = 0; while (v && n < 500) { const next = slow(v, 16); assert.ok(Math.abs(next) < Math.abs(v)); v = next; n++; }
  assert.ok(n > 10 && n < 200, String(n)); assert.equal(slow(-0.02, 16), 0);
});
