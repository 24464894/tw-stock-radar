// 手動的價格範圍：抓著 K 線圖上下拖之後，主圖不再自己找高低點，固定看這一段。
// range = { log, a, z }：a 是主圖最下緣的價格，z 是最上緣的。對數座標存的是 ln(價格)，拖起來才會跟滑鼠一樣快。
const to = (v, log) => (log ? Math.log(Math.max(v, 1e-6)) : v);

/** 把現在看到的樣子固定下來。inv 是「y → 價格」，top、bottom 是主圖的上下緣 */
export const grab = (inv, top, bottom, log = false) => ({ log, a: to(inv(bottom), log), z: to(inv(top), log) });

/** 圖往下移 dy（往上是負的），height 是主圖多高 */
export function shift(r, dy, height) { const d = dy / height * (r.z - r.a); return { ...r, a: r.a + d, z: r.z + d }; }

/** 從中間拉高 (k < 1) 或壓扁 (k > 1)。lo、hi 是畫面上 K 棒的最低和最高，用來擋住拉到看不見 */
export function stretch(r, k, lo, hi) {
  const size = r.z - r.a, bars = Math.max(to(hi, r.log) - to(lo, r.log), size * 0.05), mid = (r.a + r.z) / 2;
  const half = Math.max(Math.min(size, bars * 0.1), Math.min(Math.max(size, bars * 20), size * k)) / 2;
  return { ...r, a: mid - half, z: mid + half };
}

/** K 棒不能整個拖出畫面：最低到最高 (lo、hi) 至少留一截看得到，不夠就把範圍推回來 */
export function keepIn(r, lo, hi) {
  const size = r.z - r.a, l = to(lo, r.log), h = to(hi, r.log), least = size * 0.12 + Math.min(size * 0.18, h - l);
  const d = r.a > h - least ? h - least - r.a : r.z < l + least ? l + least - r.z : 0;
  return d ? { ...r, a: r.a + d, z: r.z + d } : r;
}

/** 這個範圍畫在 top 到 bottom 之間：價格 → y、y → 價格 */
export function axis(r, top, bottom) {
  const k = (bottom - top) / (r.z - r.a), back = y => r.a + (bottom - y) / k;
  return { y: v => bottom - (to(v, r.log) - r.a) * k, inv: y => (r.log ? Math.exp(back(y)) : back(y)) };
}

/**
 * 手指和滑鼠左右拖的時候一定會有一點上下晃。晃多少以內不算上下拖：左右拖得越遠，放得越寬。
 * 回傳超過的部分，沒超過是 0。
 */
export function upDown(dx, dy) {
  const slack = Math.max(6, Math.min(24, Math.abs(dx) * 0.25));
  return Math.abs(dy) > slack ? dy - Math.sign(dy) * slack : 0;
}
