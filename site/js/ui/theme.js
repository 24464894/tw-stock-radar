// 把 css/theme.css 的顏色變數換成 canvas 看得懂的色碼。
const cache = new Map();
const read = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** 'var(--up)' → '#ff4d5e'；'var(--up)/.55' → 'rgba(255,77,94,.55)'。其他寫法原樣回傳 */
export function paint(color) {
  if (typeof color !== 'string' || !color.startsWith('var(')) return color;
  let v = cache.get(color);
  if (!v) {
    const [, name, a] = color.match(/^var\((--[\w-]+)\)(?:\/([\d.]+))?$/);
    v = read(name);
    if (a) v = `rgba(${rgb(v).join(',')},${a})`;
    if (v) cache.set(color, v);
  }
  return v;
}
/** '#rrggbb' 或 'rgb(r, g, b)' → [r, g, b] */
export const rgb = v => (v[0] === '#' ? [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)) : v.match(/[\d.]+/g).slice(0, 3).map(Number));
export const token = name => paint(`var(${name})`);
