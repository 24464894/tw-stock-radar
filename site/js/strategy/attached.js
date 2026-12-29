// 中文策略可以附上自己寫的 Pine 指標。程式接在策略文字後面，每一行前面加 #|（在策略語言裡是註解），所以整份策略還是一段文字：
//
//   買進: 上穿(指標("RSI 變色", "RSI"), 30)
//
//   #@ indicator {"name":"RSI 變色","p":{"n":14}}
//   #| //@version=6
//   #| indicator("RSI 變色")
//
// 放進來的是當時的內容，不是連結。之後改或刪原本的指標，策略不會跟著變；存版本、公開、複製、設警示、模擬交易也都不用另外處理。
import { cleanInputs } from '../indicator/key.js';

const HEAD = /^#@ indicator (\{.*\})\s*$/, LINE = '#| ';

/** 整份策略 → { text 使用者寫的部分, list: [{ name, source, p 調過的參數 }] } */
export function split(source) {
  const lines = String(source ?? '').split('\n'), text = [], list = []; let now = null;
  for (const l of lines) {
    const m = HEAD.exec(l);
    if (m) {
      let h = null; try { h = JSON.parse(m[1]); } catch { /* 看不懂就當成普通註解 */ }
      if (h && typeof h.name === 'string' && h.name.trim()) { now = { name: h.name.trim().slice(0, 40), rows: [], p: cleanInputs(h.p) }; if (!list.some(x => x.name === now.name)) list.push(now); continue; }
    }
    if (now && l.startsWith('#|')) { now.rows.push(l.slice(l.startsWith(LINE) ? 3 : 2)); continue; }
    if (now && !l.trim()) continue;
    now = null; text.push(l);
  }
  if (!list.length) return { text: String(source ?? ''), list };
  return { text: `${text.join('\n').trimEnd()}\n`, list: list.map(({ rows, ...x }) => ({ ...x, source: `${rows.join('\n').trimEnd()}\n` })) };
}
export function join(text, list) {
  if (!list.length) return text;
  return `${text.trimEnd()}\n${list.map(a => `\n#@ indicator ${JSON.stringify({ name: a.name, ...(Object.keys(a.p || {}).length && { p: a.p }) })}\n${a.source.trimEnd().split('\n').map(l => (LINE + l.replace(/\r$/, '')).trimEnd()).join('\n')}\n`).join('')}`;
}
/** 名稱要寫進引號裡，也不能換行 */
export const plainName = name => String(name).replace(/["'“”「」\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'indicator';
/** 策略的文字裡有沒有用到這個指標 */
export const mentions = (text, name) => ['"', "'", '“', '「'].some(q => text.includes(q + name));
