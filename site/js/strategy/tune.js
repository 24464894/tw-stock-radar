// 試不同數字：找出策略裡有哪些數字可以換、每個要試哪幾個、換好之後的策略長什麼樣子。
//
// 換數字就是把策略文字裡的那個數字換掉，所以試的、存的、回測的是同一份東西。
//   * 中文寫法：自己取名的數字（短 = 5）、函式裡的天數、停損停利、比較的門檻。一樣的寫法（三個 k(9)）一起換。
//   * Pine：input.int()、input.float()、input() 的預設值。
import { compile, tokenize, FUNCS, RULES, LIMITS } from './lang.js';
import { isPine, lintPine, tokenize as pineTokens } from './pine/lint.js';

export const MAX_RUNS = 100;      // 一次最多試幾組
export const MAX_EACH = 25;       // 一個數字最多試幾個

const neat = v => Number(v.toFixed(6));
const text = v => String(neat(v));
const index = table => new Map(Object.entries(table).flatMap(([k, d]) => [k, ...(d.zh || [])].map(n => [n.toLowerCase(), k])));
const FN = index(FUNCS), RULE = index(RULES);
/** 同一個指標的不同線，天數要一起換才有意義 */
const FAMILY = { k: 'kd', d: 'kd', dif: 'macd', dea: 'macd', osc: 'macd', boll_up: 'boll', boll_low: 'boll' };
const squash = s => s.replace(/\s+/g, ' ').trim();

/**
 * 可以換的數字：[{ value 現在的值, pre, post 前後的字（pre + 值 + post 就是給人看的寫法）, title 座標軸上的名字,
 *   spans: [{ pos, end }] 要換掉的地方, whole 一定要整數, length 是天數, min, max, options 只能選這幾個 }]
 */
export function knobs(source) {
  return isPine(source) ? pineKnobs(source) : ownKnobs(source);
}

// ---------------------------------------------------------------- 中文寫法

function ownKnobs(source) {
  const toks = tokenize(source), found = new Map();
  const back = (i, stop) => { let d = 0; for (let k = i; k >= 0; k--) { const t = toks[k].t; if (d === 0 && stop(toks[k], k)) return k; if (t === ')' || t === ']') d++; if (t === '(' || t === '[') { if (d === 0) return k; d--; } } return -1; };
  const ahead = (i, stop) => { let d = 0; for (let k = i; k < toks.length; k++) { const t = toks[k].t; if (d === 0 && stop(toks[k], k)) return k; if (t === '(' || t === '[') d++; if (t === ')' || t === ']') { if (d === 0) return k; d--; } } return toks.length - 1; };
  const put = (key, knob, span) => { const have = found.get(key); if (have) have.spans.push(span); else found.set(key, { ...knob, spans: [span] }); };
  const words = (a, b) => toks.slice(a, b).map(t => t.v).join(' ');

  toks.forEach((t, j) => {
    if (t.t !== 'num') return;
    // 前面的負號算在數字裡：變化 < -5 是 -5，不是 5
    const minus = toks[j - 1]?.t === '-' && !['num', 'id', ')', ']', '%'].includes(toks[j - 2]?.t), i = minus ? j - 1 : j;
    const prev = toks[i - 1], name = toks[i - 2], next = toks[j + 1], value = minus ? -t.v : t.v, span = { pos: toks[i].pos, end: t.end };
    const around = (a, b) => ({ pre: source.slice(a, span.pos).replace(/^\s+/, '').replace(/\s+/g, ' '), post: source.slice(span.end, b).replace(/\s+$/, '').replace(/\s+/g, ' ') });
    if (prev?.t === '[') return;                                            // 收盤[1] 是「昨天」，不是可以調的數字
    if (prev?.t === '=' && name?.t === 'id' && ['nl', 'eof'].includes(next.t)) { put(`= ${name.v}`, { rank: 0, value, pre: `${name.v} = `, post: '', title: name.v }, span); return; }
    const rule = prev?.t === ':' && name?.t === 'id' ? RULE.get(name.v.toLowerCase()) : null;
    if (rule && (RULES[rule].pct || RULES[rule].days)) {
      put(`: ${rule}`, { rank: 2, value, pre: `${name.v} `, post: RULES[rule].pct ? '%' : '', title: name.v, ...(RULES[rule].days && { whole: true, length: true, min: 1, max: LIMITS.period }) }, span);
      return;
    }
    const open = back(i - 1, () => false), fn = toks[open]?.t === '(' && toks[open - 1]?.t === 'id' ? FN.get(toks[open - 1].v.toLowerCase()) : null;
    if (fn && ['(', ','].includes(prev.t) && [',', ')'].includes(next.t)) {
      const shut = ahead(j + 1, () => false), ps = FUNCS[fn].params;
      let n = 0, d = 0; for (let k = open + 1; k < i; k++) { if (toks[k].t === '(') d++; if (toks[k].t === ')') d--; if (toks[k].t === ',' && d === 0) n++; }
      let many = 1; d = 0; for (let k = open + 1; k < shut; k++) { if (toks[k].t === '(') d++; if (toks[k].t === ')') d--; if (toks[k].t === ',' && d === 0) many++; }
      if (ps[0].kind === 'num' && ps[0].def && many < ps.length && toks[open + 1].t === 'num') n++;      // 均線(20) = 均線(收盤, 20)
      const p = ps[n], days = p?.kind === 'period', shown = around(toks[open - 1].pos, toks[shut].end);
      const key = FAMILY[fn] ? `${FAMILY[fn]} ${n} ${value}` : `${fn} ${words(open, shut)} ${n}`;
      put(key, { rank: days ? 1 : 3, value, ...shown, title: squash(`${shown.pre}…${shown.post}`), ...(days ? { whole: true, length: true, min: 1, max: LIMITS.period } : p?.kind === 'const' ? { fine: true } : {}) }, span);
      return;
    }
    // 其他：成交量 > 500、收盤 > 前高 * 1.02。用同一個條件裡的字當名字
    const edge = x => ['kw', ':', '=', ',', 'nl', 'eof'].includes(x.t), a = back(i - 1, edge), b = ahead(j + 1, x => edge(x) || x.t === '%'), shown = around(toks[a + 1].pos, toks[b - 1].end);
    put(`~ ${words(a + 1, i)} # ${words(j + 1, b)} ${value}`, { rank: 3, value, ...shown, title: squash(`${shown.pre}…${shown.post}`) }, span);
  });
  const ok = (k, v) => compile(withValues(source, [k], [v])).ok;
  return [...found.values()].map((k, n) => ({ ...k, n })).sort((a, b) => a.rank - b.rank || a.n - b.n).map(({ rank, n, ...k }) => {
    // 自己取名的數字拿去當天數用的話，改成小數就會說要整數
    if (rank === 0 && Number.isInteger(k.value) && ok(k, k.value) && !ok(k, k.value + 0.5)) return { ...k, whole: true, length: true, min: 1, max: LIMITS.period };
    return k;
  });
}

// ---------------------------------------------------------------- Pine

const KINDS = { int: true, float: false, price: false };
/** 字串常數的內容 */
const str = t => (t?.t === 'str' ? t.v.slice(1, -1) : null);

function pineKnobs(source) {
  if (lintPine(source).pine.kind !== 'strategy') return [];
  const toks = pineTokens(source).filter(t => t.t !== 'comment' && t.t !== 'nl'), out = [];
  const number = list => { const neg = list[0]?.v === '-', t = list[neg ? 1 : 0]; return list.length === (neg ? 2 : 1) && t?.t === 'num' && t.v[0] !== '#' ? { value: (neg ? -1 : 1) * Number(t.v), pos: list[0].pos, end: t.end } : null; };
  toks.forEach((t, i) => {
    if (t.v !== 'input' || t.t !== 'id' || toks[i - 1]?.v === '.') return;
    const dot = toks[i + 1]?.v === '.', kind = dot ? toks[i + 2]?.v : 'any', open = i + (dot ? 3 : 1);
    if (toks[open]?.v !== '(' || (dot && !Object.hasOwn(KINDS, kind))) return;
    // 拆成一個一個參數：{ 名字或第幾個: [tokens] }
    const args = {}; let depth = 0, cur = [], n = 0;
    const flush = () => { if (!cur.length) return; if (cur[0].t === 'id' && cur[1]?.v === '=') args[cur[0].v] = cur.slice(2); else args[n++] = cur; cur = []; };
    for (let k = open + 1; k < toks.length; k++) {
      const v = toks[k].t === 'op' ? toks[k].v : '';
      if (depth === 0 && v === ')') { flush(); break; }
      if (depth === 0 && v === ',') { flush(); continue; }
      if (v === '(' || v === '[') depth++; if (v === ')' || v === ']') depth--;
      cur.push(toks[k]);
    }
    const def = number(args.defval || args[0] || []);
    if (!def) return;                                                        // 預設值不是單純的數字
    const name = toks[i - 1]?.v === '=' && toks[i - 2]?.t === 'id' ? toks[i - 2].v : '', title = str((args.title || args[1] || [])[0]) || name || t.v;
    const get = k => number(args[k] || [])?.value, min = get('minval'), max = get('maxval');
    const options = args.options ? args.options.slice(1, -1).reduce((a, x) => { if (x.v === ',') a.push([]); else a.at(-1).push(x); return a; }, [[]]).map(x => number(x)?.value).filter(v => v !== undefined) : null;
    const whole = kind === 'int' || (kind === 'any' && Number.isInteger(def.value) && !/[.e]/i.test(source.slice(def.pos, def.end)));
    out.push({ value: def.value, pre: `${title} = `, post: '', title, spans: [{ pos: def.pos, end: def.end }], ...(whole && { whole }), ...(whole && name && isLength(toks, name) && { length: true }),
      ...(min !== undefined && { min }), ...(max !== undefined && { max }), ...(options?.length && { options }) });
  });
  return out;
}
/** 這個變數有沒有拿去當天數：ta.sma(close, 變數) */
function isLength(toks, name) {
  return toks.some((t, i) => {
    if (t.v !== name || toks[i + 1]?.v !== ')' || ![',', '('].includes(toks[i - 1]?.v)) return false;
    let d = 0, k = i - 1; for (; k >= 0; k--) { if (toks[k].v === ')') d++; if (toks[k].v === '(' && d-- === 0) break; }
    return toks[k - 2]?.v === '.' && toks[k - 3]?.v === 'ta' && !/^cross/.test(toks[k - 1].v);
  });
}

// ---------------------------------------------------------------- 要試哪幾個

/** 把數字換掉之後的策略文字 */
export function withValues(source, list, values) {
  const cuts = list.flatMap((k, i) => k.spans.map(s => ({ ...s, v: text(values[i]) }))).sort((a, b) => b.pos - a.pos);
  return cuts.reduce((s, c) => s.slice(0, c.pos) + c.v + s.slice(c.end), source);
}
/** 給人看的寫法：短 = 5、均線(20) */
export const say = (knob, v) => `${knob.pre}${text(v)}${knob.post}`;
export const sayAll = (list, values) => list.map((k, i) => say(k, values[i])).join('、');

/** 預設試哪一段：現在的值前後各 4 個，間隔取好唸的數字。{ from, to, step } */
export function suggest(knob, source) {
  const { value: v, whole, min = -Infinity, max = Infinity, options } = knob;
  if (options) return { from: Math.min(...options), to: Math.max(...options), step: whole ? 1 : 0.1 };
  if (v === 0) return { from: 0, to: Math.min(max, 5), step: 1 };
  const raw = Math.abs(v) / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(whole || (Number.isInteger(v) && !knob.fine) ? 1 : 0, neat([5, 2.5, 2, 1].map(k => k * mag).find(s => s <= raw * 1.001 && (!Number.isInteger(v) || Number.isInteger(neat(s)) || s < 1)) ?? mag));
  const good = x => x >= min && x <= max && x * v > 0 && (!source || isPine(source) || compile(withValues(source, [knob], [x])).ok);
  let from = v, to = v;
  for (let k = 0; k < 4 && good(neat(from - step)); k++) from = neat(from - step);
  for (let k = 0; k < 4 && good(neat(to + step)); k++) to = neat(to + step);
  return { from, to, step };
}

/** 使用者填的範圍 → 要試的數字。填得不對就丟出說明 */
export function valuesOf(knob, { from, to, step }) {
  const name = knob.title;
  if (![from, to, step].every(v => v !== '' && v !== null && Number.isFinite(Number(v)))) throw new Error(`「${name}」的從、到、每次加多少都要填數字`);
  [from, to, step] = [from, to, step].map(Number);
  if (to < from) throw new Error(`「${name}」的「到」要比「從」大`);
  if (knob.options) return knob.options.filter(v => v >= from && v <= to).sort((a, b) => a - b);
  if (!(step > 0)) throw new Error(`「${name}」每次加多少要大於 0`);
  if (knob.whole && ![from, step].every(Number.isInteger)) throw new Error(`「${name}」只能用整數`);
  if (from < (knob.min ?? -Infinity) || to > (knob.max ?? Infinity)) throw new Error(knob.max === undefined ? `「${name}」最小是 ${knob.min}` : knob.min === undefined ? `「${name}」最大是 ${knob.max}` : `「${name}」要在 ${knob.min} 到 ${knob.max} 之間`);
  const n = Math.floor((to - from) / step + 1e-9) + 1;
  if (n > MAX_EACH) throw new Error(`「${name}」有 ${n.toLocaleString()} 個數字，一次最多 ${MAX_EACH} 個。請縮小範圍，或每次加多一點`);
  return Array.from({ length: n }, (_, i) => neat(from + i * step));
}

/** 兩個都是天數，而且範圍有重疊：短天期比長天期還長的組合通常沒有意義，可以跳過 */
export const canOrder = (list, values) => list.length === 2 && list.every(k => k.length) && list[0].value !== list[1].value
  && values[0][0] <= values[1].at(-1) && values[1][0] <= values[0].at(-1);

/**
 * 全部的組合：{ runs: [{ v 每個數字的值, at 第幾個 }], sources, skipped 跳過幾組 }。order：照現在的大小順序，順序反過來或一樣大的跳過。
 * 有一組語法不對就丟出說明，不會跑到一半才發現。
 */
export function combine(source, list, values, { order = false } = {}) {
  const all = list.length === 1 ? values[0].map((a, i) => ({ v: [a], at: [i] })) : values[0].flatMap((a, i) => values[1].map((b, j) => ({ v: [a, b], at: [i, j] })));
  const up = list.length === 2 && list[0].value < list[1].value;
  const runs = order ? all.filter(({ v: [a, b] }) => (up ? a < b : a > b)) : all;
  if (runs.length < 2) throw new Error('至少要有 2 組數字才能比較');
  if (runs.length > MAX_RUNS) throw new Error(`這樣有 ${runs.length} 組，一次最多 ${MAX_RUNS} 組。請縮小範圍，或每次加多一點`);
  const sources = runs.map(r => withValues(source, list, r.v));
  if (!isPine(source)) sources.forEach((s, i) => { const c = compile(s); if (!c.ok) throw new Error(`${sayAll(list, runs[i].v)} 不能用：${c.errors[0].message}`); });
  return { runs, sources, skipped: all.length - runs.length };
}
