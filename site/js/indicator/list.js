// 我的指標：存在策略清單裡、內容是 indicator() 的那幾份 (strategy/store.js)，所以同步、版本、公開都跟策略共用。
import * as store from '../strategy/store.js';
import { isPine, lintPine } from '../strategy/pine/lint.js';
import { NEW, idOf } from './key.js';

const kinds = new Map();
/** 'indicator'、'strategy'，或 null（不是 Pine） */
export function kindOf(source) {
  if (!isPine(source)) return null;
  if (!kinds.has(source)) { if (kinds.size > 200) kinds.clear(); kinds.set(source, lintPine(source).pine.kind); }
  return kinds.get(source);
}
export const isIndicator = source => kindOf(source) === 'indicator';

/** 我的指標：[{ id, key, name, source, row }] */
export function mine() {
  store.start();
  return store.getState().list.filter(s => isIndicator(s.source)).map(row => ({ id: row.id, key: `my:${row.id}`, name: row.name, source: row.source, row }));
}
/** 別人公開的指標：複製一份成自己的，回傳編號。已經有一模一樣的就用那一份 */
export async function adopt({ name, source, settings }) {
  await store.settled();
  const have = mine().find(m => m.source === source); if (have) return have.id;
  const row = await store.save(null, { name: store.uniqueName(name, new Set(store.getState().list.map(s => s.name))), source, settings });
  return row.id;
}
export const loading = () => { store.start(); return store.getState().loading; };
export const inCloud = () => store.getState().mode === 'cloud';
export const onMine = store.onChange;

// 正在編輯的內容先畫在線圖上，還沒存也看得到
const drafts = new Map(), listeners = new Set();
export function setDraft(key, item) { if (item) drafts.set(key, item); else drafts.delete(key); for (const fn of listeners) fn(key); }
export function onDraft(fn) { listeners.add(fn); return () => listeners.delete(fn); }
/** 正在編輯的，就算還沒加到線圖上也要畫 */
export const drafting = () => [...drafts].map(([key, d]) => ({ key, name: d.name, p: {} }));

/** 線圖上的一筆是存好的哪一個。登入後編號會換，所以也用名稱找。找不到是 null */
export function saved(st) {
  if (st.key === NEW) return null;
  const all = mine();
  return all.find(m => m.id === idOf(st.key)) || all.find(m => m.name === st.name) || null;
}
/** 線圖上的一筆現在的內容 { key, name, source }：正在編輯的話用編輯中的 */
export const lookup = st => (drafts.has(st.key) ? { key: st.key, ...drafts.get(st.key) } : saved(st));
