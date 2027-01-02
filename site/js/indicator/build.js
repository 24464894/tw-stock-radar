// 算好的結果 (live.js) → 線圖要畫的東西和左上角的說明。
import { compact } from '../format.js';
import { isObjects, moveObjects, tableHeight } from './objects.js';

/** 照日期對回現在的 K 棒：結果是上一次的（多了一天、正在回放）也能先畫 */
function realign(out, times, now) {
  const at = new Map(times.map((t, i) => [t, i])), idx = now.map(t => at.get(t)), move = v => (v ? idx.map(i => (i === undefined ? null : v[i] ?? null)) : v);
  const back = new Map(idx.map((i, k) => [i, k]));
  // 圖形物件可以畫在 K 棒外面：最後一根之後的，跟著那時候的最後一根搬
  const end = times.length - 1, same = back.has(end), to = i => { const k = i > end ? end : Math.max(0, i), j = back.get(k); return j === undefined ? undefined : j + i - k; };
  const fix = s => (isObjects(s) ? moveObjects(s, to, same) : { ...s, ...(s.values ? { values: move(s.values) } : {}), ...(s.a ? { a: move(s.a), b: move(s.b) } : {}), ...(s.colors ? { colors: move(s.colors) } : {}), ...(s.items ? { items: s.items.flatMap(m => (back.has(m.i) ? [{ ...m, i: back.get(m.i) }] : [])) } : {}) });
  return { ...out, over: out.over.map(fix), own: out.own.map(fix), bar: move(out.bar), items: out.items.map(fix) };
}

const SHOWN = 6;
/** got：Live.get() 的結果；st：線圖上的那一筆；x：makeContext。own 是 null 代表沒有自己的分窗 */
export function buildMine(got, st, x) {
  const label = got.name || st.name || '我的指標', base = { label, status: st.off ? 'off' : got.status, hasParams: Boolean(got.fields?.length), over: [], own: null, bar: null };
  const say = (text, warn = false) => () => [warn ? { warn: text } : { muted: text }];
  if (st.off) return { ...base, overLegend: say('已隱藏') };
  if (got.status === 'missing') return { ...base, overLegend: say('找不到，可能刪除了，或要先登入', true) };
  const bad = got.status === 'error' ? got.error : null, note = bad ? { warn: `${bad.line ? `第 ${bad.line} 行：` : ''}${bad.message}`, again: bad.stuck } : null;
  if (!got.out) return { ...base, overLegend: note ? () => [note] : say('計算中…') };
  const out = got.times === x.times || (got.times.length === x.times.length && got.times.at(-1) === x.times.at(-1) && got.times[0] === x.times[0]) ? got.out : realign(got.out, got.times, x.times);
  if (!note && !out.over.length && !out.own.length && !out.bar) return { ...base, overLegend: say('這段資料裡沒有東西可以畫') };
  const legend = over => i => {
    const mine = out.items.filter(p => p.over === over), list = mine.slice(0, SHOWN).map(p => ({ label: p.title, value: compact(p.values[i]), color: p.colors?.[i] || p.color }));
    return [...(note && over === !out.own.length ? [note] : []), ...list, ...(mine.length > SHOWN ? [{ muted: `還有 ${mine.length - SHOWN} 條` }] : [])];
  };
  const own = out.own.length ? out.own : null;
  return { ...base, over: out.over, own, need: own ? tableHeight(own) : 0, bar: out.bar, overLegend: legend(true), ownLegend: legend(false) };
}
