// 英文版的語法速查。跟 site/js/strategy/reference.js 一樣，只是關鍵字列英文的（中文的一樣能用）。
import { SERIES, FUNCS, RULES } from './lang.js';
import { PINE_REF } from './pine/examples.js';

const CONNECT = { title: 'Combine and compare', rows: [
  { use: 'and', name: 'and', doc: 'Both sides must be true' }, { use: 'or', name: 'or', doc: 'At least one side is true' }, { use: 'not', name: 'not', doc: 'The opposite' },
  { name: '> >= < <= == !=', doc: 'Compare numbers. Equal is two equals signs' }, { name: 'close[1]', doc: "Yesterday's close. [2] is the day before" }, { name: 'name = formula', doc: 'Work something out once, give it a name, then reuse it below' }, { name: '# text', doc: 'A comment. It is not run' }] };

/** 找語法。沒有符合的段落不會出現 */
export function reference(query, pine) {
  const q = query.trim().toLowerCase(), hit = words => !q || words.some(x => x.toLowerCase().includes(q));
  const some = list => list.filter(s => s.rows.length);
  if (pine) return some(PINE_REF.map(([title, rows]) => ({ title, rows: rows.filter(hit).map(([use, name, doc]) => ({ use, name, doc })) })));
  const part = (title, t, row) => ({ title, rows: Object.entries(t).filter(([k, d]) => hit([k, ...d.zh, d.doc])).map(([k, d]) => row(k, d)) });
  return some([
    part('Rules (start of a line)', RULES, (k, d) => ({ use: `${k}: `, name: k, doc: d.doc })),
    ...(q ? [] : [CONNECT]),
    part('Daily data', SERIES, (k, d) => ({ use: k, name: k, doc: d.doc })),
    part('Indicators and formulas', FUNCS, (k, d) => ({ use: d.use, name: k, doc: d.doc })),
  ]);
}
