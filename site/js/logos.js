// 每檔股票的公司 logo 是哪個檔案。圖在 img/logos/，由 fetcher/logos 從各公司官網做好。畫面在 ui/logo.js。
// data/logos.json：{ own: [有自己一張的代號], same: { 代號: 用哪一張 }, etf: { 發行公司: 用哪一張 }, before: [ETF 簡稱前面可以拿掉的字] }
import { ROOT } from './i18n.js';

let files = new Map();

/** ETF 的簡稱開頭是發行公司：主動國泰動能高息 → 國泰。新掛牌的 ETF 也會自動有 logo */
function issuer(name, doc) {
  const head = doc.before.find(b => name.startsWith(b)) || '', rest = name.slice(head.length);
  return doc.etf[Object.keys(doc.etf).filter(k => rest.startsWith(k)).sort((a, b) => b.length - a.length)[0]];
}
/** doc 讀不到就全部用文字圓圈。stocks 是全部台股，英文版的中文簡稱在 zh */
export function setLogos(doc, stocks = []) {
  files = new Map();
  if (!doc) return;
  for (const s of stocks) if (s.code.startsWith('00')) { const f = issuer(s.zh || s.name, doc); if (f) files.set(s.code, f); }
  for (const c of doc.own) files.set(c, c);
  for (const [c, f] of Object.entries(doc.same)) files.set(c, f);
}
/** 沒有 logo 就是 null。美股代號是英文字母、台股是數字，不會撞在一起 */
export const logoUrl = code => (files.has(code) ? `${ROOT}img/logos/${files.get(code)}.webp` : null);
