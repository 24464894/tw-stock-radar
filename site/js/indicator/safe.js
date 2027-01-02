// 隔離區送回來的東西一律不可信：數字、顏色、文字先過這裡，clean.js 和 objects.js 共用。
import { PAL } from '../colors.js';

export const arr = v => (Array.isArray(v) ? v : []);
const clip = v => v.replace(/[\u202a-\u202e\u2066-\u2069]/g, '');                     // 會把後面的字倒過來的控制字元
export const text = (v, n) => (typeof v === 'string' ? clip(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');
/** 可以換行的文字：[一行, 一行…] */
export const lines = (v, n, rows) => (typeof v === 'string' && v.trim() ? clip(v).slice(0, n).split(/\r?\n/).slice(0, rows).map(t => t.replace(/[\u0000-\u001f\u007f]/g, ' ').trimEnd()) : []);
export const real = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e15;
export const clamp = (v, a, b, def) => (real(v) ? Math.min(b, Math.max(a, v)) : def);
export const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const RGB = /^rgba?\([\d.,%\s]{5,40}\)$/;
/** 沒指定顏色時 Pine 一律用同一種藍（小寫），這裡照順序換成網站的線色，才分得出來 */
const UNSET = /^#2962f{2}$/;
export const isColor = c => typeof c === 'string' && !UNSET.test(c) && (HEX.test(c) || RGB.test(c));
export const tint = (c, i) => (isColor(c) ? c : PAL[i % PAL.length]);
