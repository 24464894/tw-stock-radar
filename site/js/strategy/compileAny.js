// 策略有兩種寫法：我們自己的中英文語法 (lang.js) 和 Pine Script (pine/lint.js)。這裡看內容決定用哪一種檢查。
import { compile, LIMITS } from './lang.js';
import { isPine, lintPine, PINE_LIMIT } from './pine/lint.js';

export { isPine };
export const MAX_SOURCE = Math.max(LIMITS.source, PINE_LIMIT);
/** 回傳 { ok, errors, warnings, prog }；Pine 的會多一個 pine */
export const compileAny = source => (isPine(String(source ?? '')) ? lintPine(source) : compile(source));
