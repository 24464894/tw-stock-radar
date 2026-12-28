// 線圖上「自己寫的指標」怎麼存：{ key: 'my:編號', name, p: 改過的參數, off: 先隱藏 }，跟內建指標放在同一份清單 (workbench.js)。
// 編號是策略清單裡的編號。登入後編號會換掉，所以也記名稱。
export const NEW = 'my:new';                       // 正在寫、還沒存的那一個
export const MAX_MINE = 6;                         // 每一個都要開一個隔離區，太多會吃記憶體
export const isMine = key => typeof key === 'string' && key.startsWith('my:');
export const idOf = key => key.slice(3);
const text = (v, n) => String(v ?? '').slice(0, n);

/** 使用者改過的參數：只留數字、開關和短文字 */
export function cleanInputs(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  return Object.fromEntries(Object.entries(p).slice(0, 60)
    .filter(([k, v]) => k.length <= 80 && k !== '__proto__' && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 200))));
}
/** 存檔讀進來的一筆；看不懂就是 null */
export function cleanMine(s) {
  if (!/^my:[\w-]{1,64}$/.test(s?.key) || s.key === NEW) return null;
  return { key: s.key, name: text(s.name, 40), p: cleanInputs(s.p), ...(s.off === true ? { off: true } : {}), ...(s.h > 0 ? { h: Math.min(600, Number(s.h)) } : {}) };
}
