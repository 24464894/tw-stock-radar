// 英文版的用詞和名稱（中文版是 site/js/i18n.js，兩份的 export 要一樣）。
// 固定用詞在 english/words/terms.json，公司英文名在 site/data/names_en.json。
import TERMS from './terms.js';

export const LANG = 'en';
export const ROOT = '../';
export const word = en => en;
export const byTerm = (a, b) => term(a).localeCompare(term(b), 'en');

// 裡面有數字或名字、沒辦法一條一條列的用詞
const DAYS = { 三: 3, 五: 5, 六: 6, 十: 10, 十二: 12, 三十: 30 };
const num = x => DAYS[x] || x;
const PATTERNS = [
  [/^庫存只剩 (.+) 股$/, n => `Only ${n} shares left`],
  [/^連續([\d三五]+)(?:個營業日|次)(及(?:當日)?沖銷標準)?$/, (n, d) => `Flagged ${num(n)} trading days in a row${d ? ', with heavy day trading' : ''}`],
  [/^最近([\d十三]+)個營業日內有([\d六十二]+)個營業日(及(?:當日)?沖銷標準)?$/, (n, m, d) => `Flagged on ${num(m)} of the last ${num(n)} trading days${d ? ', with heavy day trading' : ''}`],
  [/^這個帳號的 (.+) 已經存滿 (\d+) 份$/, (k, n) => `This account already has the maximum of ${n} saved items (${k})`],
];
/** 資料裡的中文用詞 → 英文。沒有的原樣顯示 */
export function term(s) {
  if (typeof s !== 'string') return s;
  if (Object.hasOwn(TERMS, s)) return TERMS[s];
  for (const [re, en] of PATTERNS) { const m = s.match(re); if (m) return en(...m.slice(1)); }
  return s;
}

// ---------- 公司名稱 ----------
// 跟這個檔案的位置算，背景程式（worker）裡也讀得到。demo-data 也用同一份
let names = null;
const loadNames = () => (names ||= fetch(new URL('../../data/names_en.json', import.meta.url), { cache: 'no-cache' })
  .then(r => (r.ok ? r.json() : {})).catch(() => ({})));
/** 把資料檔裡的名稱換成英文，原來的中文放在 zh（搜尋兩種都找得到）。數字的部分不用走進去 */
export async function localize(doc) {
  const en = await loadNames();
  const walk = o => {
    if (Array.isArray(o)) { if (o.length && typeof o[0] === 'object' && !Array.isArray(o[0])) o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    for (const [code, name] of [['code', 'name'], ['c', 'n']]) {
      const zh = o[name];
      if (typeof o[code] !== 'string' || typeof zh !== 'string') continue;
      const to = Object.hasOwn(en, o[code]) ? en[o[code]] : term(zh);
      if (to !== zh) { o.zh = zh; o[name] = to; }
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v);
  };
  walk(doc);
  return doc;
}

const KEY = 'tw-stock-radar.lang';
export function rememberLang(lang = LANG) { try { localStorage.setItem(KEY, lang); } catch { /* 無痕模式 */ } }
export const homeUrl = () => new URL(ROOT, location.href.split(/[?#]/)[0]).href;

// ---------- 英文句子裡的數字，english/words/ 用 {0|one|many} 和 {0:名稱} 叫用 ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const value = x => (typeof x === 'number' ? x : Number(String(x).replace(/[,\s]/g, '')));
function short(n) {
  if (!Number.isFinite(n)) return '—';
  for (const [unit, by] of [['T', 1e12], ['B', 1e9], ['M', 1e6], ['K', 1e3]]) {
    if (Math.abs(n) >= by * 0.9995) { const v = n / by; return `${v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2)}${unit}`; }
  }
  return String(Math.round(n));
}
export const en = {
  count: (n, one, many) => `${n} ${value(n) === 1 ? one : many}`,
  month: m => MONTHS[value(m) - 1] ?? String(m),
  mon: m => MONTHS[value(m) - 1]?.slice(0, 3) ?? String(m),
  yi: n => (/\d/.test(String(n)) ? short(value(n) * 1e8) : String(n)),
  wan: n => (/\d/.test(String(n)) ? short(value(n) * 1e4) : String(n)),
};
