// 語法速查的內容：[{ title, rows: [{ use 點了放進編輯器的文字（沒有就不能點）, name, doc }] }]
import { SERIES, FUNCS, RULES } from './lang.js';
import { PINE_REF } from './pine/examples.js';

const CONNECT = { title: '連接與比較', rows: [
  { use: '而且', name: '而且  and', doc: '兩邊都要成立' }, { use: '或', name: '或  or', doc: '有一邊成立就算' }, { use: '不是', name: '不是  not', doc: '反過來' },
  { name: '> >= < <= == !=', doc: '比大小；相等是兩個等號' }, { name: '收盤[1]', doc: '昨天的收盤，[2] 是前天' }, { name: '名字 = 算式', doc: '先算好取個名字，下面就能重複用' }, { name: '# 文字', doc: '註解，不會被執行' }] };

/** 找語法。沒有符合的段落不會出現 */
export function reference(query, pine) {
  const q = query.trim().toLowerCase(), hit = words => !q || words.some(x => x.toLowerCase().includes(q));
  const some = list => list.filter(s => s.rows.length);
  if (pine) return some(PINE_REF.map(([title, rows]) => ({ title, rows: rows.filter(hit).map(([use, name, doc]) => ({ use, name, doc })) })));
  const part = (title, t, row) => ({ title, rows: Object.entries(t).filter(([k, d]) => hit([k, ...d.zh, d.doc])).map(([k, d]) => row(k, d)) });
  const both = (k, d) => (d.zh[0] ? `${d.zh[0]}  ${k}` : k);
  return some([
    part('每行開頭的規則', RULES, (k, d) => ({ use: `${d.zh[0]}: `, name: `${d.zh[0]}  ${k}`, doc: d.doc })),
    ...(q ? [] : [CONNECT]),
    part('每天的資料', SERIES, (k, d) => ({ use: d.zh[0], name: both(k, d), doc: d.doc })),
    part('指標和計算', FUNCS, (k, d) => ({ use: d.use, name: both(k, d), doc: d.doc })),
  ]);
}
