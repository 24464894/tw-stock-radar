// 抓著 K 線圖上下拖：範圍怎麼跟著移、拉高壓扁、擋住整個拖出畫面。普通和對數座標都要一樣。
import test from 'node:test';
import assert from 'node:assert/strict';

const { grab, shift, stretch, keepIn, axis, upDown } = await import(new URL('../../site/js/priceRange.js', import.meta.url));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} ≠ ${b}`);
const TOP = 0, BOTTOM = 400;
/** 自動的座標：說明文字和成交量佔掉上下，100 到 200 元畫在 60 到 320 */
const auto = log => { const f = v => (log ? Math.log(v) : v), g = v => (log ? Math.exp(v) : v), k = 260 / (f(200) - f(100)); return { y: v => 320 - (f(v) - f(100)) * k, inv: y => g(f(100) + (320 - y) / k) }; };

for (const log of [false, true]) {
  const name = log ? '對數座標' : '普通座標', was = auto(log), r = grab(was.inv, TOP, BOTTOM, log);
  test(`${name}：剛開始拖的那一下，圖不會跳`, () => {
    const now = axis(r, TOP, BOTTOM);
    for (const v of [100, 130, 200]) near(now.y(v), was.y(v), v);
    for (const y of [60, 200, 320]) near(now.inv(y), was.inv(y), y);
  });
  test(`${name}：滑鼠移多少，K 棒就移多少，往下往上都一樣`, () => {
    for (const dy of [90, -140]) { const now = axis(shift(r, dy, BOTTOM - TOP), TOP, BOTTOM); for (const v of [100, 150, 200]) near(now.y(v), was.y(v) + dy, `${dy} ${v}`); }
  });
  test(`${name}：拖得再遠，也留一截 K 棒在畫面裡`, () => {
    for (const dy of [3000, -3000]) {
      const now = axis(keepIn(shift(r, dy, BOTTOM - TOP), 100, 200), TOP, BOTTOM), seen = Math.min(BOTTOM, now.y(100)) - Math.max(TOP, now.y(200));
      assert.ok(seen >= 100 && seen < 200, `${dy}：看得到 ${seen}`);
    }
    const flat = axis(keepIn(shift(r, 3000, BOTTOM - TOP), 150, 150), TOP, BOTTOM).y(150);      // 一直同一個價格也看得到
    assert.ok(flat > TOP && flat < BOTTOM);
  });
  test(`${name}：沒有拖太遠就不動它`, () => { const moved = shift(r, 100, BOTTOM - TOP); assert.equal(keepIn(moved, 100, 200), moved); });
  test(`${name}：拖過以後還能在價格軸拉高、壓扁，中間不動，也有上下限`, () => {
    const mid = axis(r, TOP, BOTTOM).inv(200), tall = s => { const a = axis(s, TOP, BOTTOM); return a.y(100) - a.y(200); };
    near(axis(stretch(r, 2, 100, 200), TOP, BOTTOM).y(mid), 200); near(tall(stretch(r, 2, 100, 200)), 130); near(tall(stretch(r, 0.5, 100, 200)), 520);
    near(tall(stretch(r, 1e9, 100, 200)), 20); near(tall(stretch(r, 1e-9, 100, 200)), 4000);
  });
}

test('左右拖的時候手晃到不算上下拖，真的往上往下拖才算', () => {
  assert.equal(upDown(0, 5), 0); assert.equal(upDown(200, 20), 0); assert.equal(upDown(-200, -20), 0);
  assert.equal(upDown(0, 30), 24); assert.equal(upDown(0, -30), -24);
  assert.equal(upDown(2000, 60), 36);                         // 先左右拖很遠，再往下還是拖得動
});
