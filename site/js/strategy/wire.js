// 把「某個指標的條件」加進策略：中文策略加在 買進 / 賣出 後面，Pine 策略放進程式並接到 strategy.entry / close 的 if。
// 回傳的都是新的整份策略文字，不會直接改到畫面上的東西。
import { ruleSpan, compile } from './lang.js';
import { split, join, plainName } from './attached.js';
import { PICKS, pick, cleanPick } from './picks.js';
import { partsOf, inline, hashOf } from '../indicator/parts.js';
import { cleanInputs } from '../indicator/key.js';
import { statements, tokenize, lintPine } from './pine/lint.js';
import { isPine } from './compileAny.js';

export const OPS = { up: '往上穿過', down: '往下穿過', '>': '大於', '<': '小於' };
const ZH = { up: (a, b) => `上穿(${a}, ${b})`, down: (a, b) => `下穿(${a}, ${b})`, '>': (a, b) => `${a} > ${b}`, '<': (a, b) => `${a} < ${b}` };
const PINE = { up: (a, b) => `ta.crossover(${a}, ${b})`, down: (a, b) => `ta.crossunder(${a}, ${b})`, '>': (a, b) => `${a} > ${b}`, '<': (a, b) => `${a} < ${b}` };

/** 自己寫的指標可以選的線，跟 picks.js 的 pick 同樣的格式。source 是指標的程式 */
export function ownPick(name, source) {
  const s = partsOf(source), lines = s.lines.map(l => ({ id: l.id, label: l.title, kind: l.kind, over: l.over })), bool = lines.find(l => l.kind === 'bool'), num = lines.find(l => l.kind === 'num');
  const no = !s.ok ? `這個指標有錯，請先改好：${s.error.message}` : !lines.length ? '裡面沒有線 (plot) 也沒有訊號，不能當條件' : '';
  return { key: `my:${name}`, label: name, lines, price: lines.some(l => l.over), first: bool ? [bool.id] : num?.over ? ['close', 'up', num.id] : [num?.id, 'up', 0], no };
}

const number = v => { const n = Number(v); if (v === '' || v === null || !Number.isFinite(n)) throw new Error('請填要比的數字'); return String(n); };
/** cond：[左邊, 比法, 右邊]。左右是線的代號、'close' 或數字。at(代號) 是那條線的寫法 */
function condition([a, op, b], lines, at, how, close) {
  const side = x => (x === 'close' ? close : lines.some(l => l.id === x) ? at(x) : number(x)), kind = lines.find(l => l.id === a)?.kind;
  if (kind === 'bool') return at(a);
  if (a === b) throw new Error('左右不能選一樣的');
  if (lines.find(l => l.id === b)?.kind === 'bool') throw new Error('訊號只能單獨當條件，不能拿來比大小');
  return how[op](side(a), side(b));
}

/**
 * what：{ key 內建指標, p } 或 { name, source, p } 自己寫的；cond 同上；side：'buy' | 'sell'；how：'and' 兩個都要、'or' 其中一個、'only' 只用這個
 * 回傳 { source, text 加進去的條件, note 要告訴使用者的事 }
 */
export function addCondition(source, { what, cond, side, how }) {
  return isPine(source) ? toPine(source, { what, cond, side, how }) : toChinese(source, { what, cond, side, how });
}

// ---------------------------------------------------------------- 中文策略

function toChinese(source, { what, cond, side, how }) {
  let { text, list } = split(source), rule;
  if (what.key) {
    const d = pick(what.key), at = PICKS[what.key].zh(cleanPick(d.params, what.p));
    rule = condition(cond, d.lines, x => at[x], ZH, '收盤');
  } else {
    // 同一個指標用不同的參數，要分成兩份
    const p = cleanInputs(what.p), same = x => x.source.trimEnd() === tidy(what.source).trimEnd() && JSON.stringify(x.p) === JSON.stringify(p);
    let name = plainName(what.name), own = list.find(x => x.name === name || x.name.startsWith(`${name} (`)) && list.find(x => (x.name === name || x.name.startsWith(`${name} (`)) && same(x));
    if (!own) { for (let i = 2; list.some(x => x.name === name); i++) name = `${plainName(what.name).slice(0, 35)} (${i})`; own = { name, source: tidy(what.source), p }; list = [...list, own]; }
    const d = ownPick(what.name, what.source); if (d.no) throw new Error(d.no);
    rule = condition(cond, d.lines, x => `指標("${own.name}", "${d.lines.find(l => l.id === x).label}")`, ZH, '收盤');
  }
  const at = ruleSpan(text, side), had = at && at.to > at.from ? text.slice(at.from, at.to) : '';
  if (!at) text = `${text.trimEnd()}${text.trim() ? '\n' : ''}${side === 'buy' ? '買進' : '賣出'}: ${rule}\n`;
  else {
    const all = !had || how === 'only' ? `${had ? '' : ' '}${rule}` : how === 'or' ? `${had}\n  或 ${rule}` : `${at.or ? `(${had})` : had}\n  而且 ${rule}`;
    text = text.slice(0, at.from) + all + text.slice(at.to);
  }
  const both = how === 'and' && ['up', 'down'].includes(cond[1]) && /上穿|下穿|黃金交叉|死亡交叉|cross_/.test(had);
  return { source: join(text, list), text: rule, note: both ? CROSS_TWICE : '' };
}
const CROSS_TWICE = '現在有兩個「穿過」要同一天發生，這種日子很少，可能整段都不會買賣。可以把其中一個改成「大於」。';
const tidy = s => `${String(s).split('\n').map(l => l.trimEnd()).join('\n').trimEnd()}\n`;

// ---------------------------------------------------------------- Pine 策略

const MARK = /^\/\/ ▼ indicator (\{.*\})\s*$/, END = '// ▲ indicator';
/** 放進 Pine 策略的指標：[{ name, hash 放進來時的內容, p, prefix, names: { 線的名稱: 變數 }, from, to }] */
export function blocks(source) {
  const out = []; let pos = 0, now = null;
  for (const l of String(source).split('\n')) {
    const m = MARK.exec(l);
    if (m) { try { const h = JSON.parse(m[1]); if (typeof h.name === 'string' && /^i\d+_$/.test(h.v)) now = { name: h.name, hash: String(h.h), p: cleanInputs(h.p), prefix: h.v, from: pos }; } catch { /* 被改壞了就不認 */ } }
    if (now && l.trimEnd() === END) { out.push({ ...now, to: pos + l.length }); now = null; }
    pos += l.length + 1;
  }
  return out;
}
const prefixFor = source => { for (let i = 1; ; i++) if (!new RegExp(`\\bi${i}_`).test(source)) return `i${i}_`; };
const overlayOf = source => { const code = tokenize(source).filter(t => t.t !== 'comment'), i = code.findIndex(t => t.v === 'overlay'); return i > 0 && code[i + 1]?.v === '=' && code[i + 2]?.v === 'true'; };
function blockOf(name, source, p, prefix, target) {
  const { code, names } = inline(source, { prefix, p, version: lintPine(target).pine.version, strategyOverlay: overlayOf(target) });
  return { text: `// ▼ indicator ${JSON.stringify({ name, v: prefix, h: hashOf(tidy(source)), ...(Object.keys(p).length && { p }) })}\n${code}\n${END}`, names };
}

function toPine(source, { what, cond, side, how }) {
  const lint = lintPine(source); if (!lint.ok) throw new Error(`策略第 ${lint.errors[0].line} 行有錯，請先改好：${lint.errors[0].message}`);
  if (lint.pine.kind !== 'strategy') throw new Error('這一份是指標 indicator()，要在策略 strategy() 裡才能加買賣條件');
  let out = source, lines, at, setup = '';
  if (what.key) {
    const d = pick(what.key, true); if (d.no) throw new Error(d.no);
    const v = prefixFor(out), p = cleanPick(d.params, what.p), got = PICKS[what.key].pine(p, v);
    lines = d.lines; at = x => (/^[\w]+$/.test(got[x]) || lines.find(l => l.id === x).kind === 'bool' ? got[x] : `(${got[x]})`);
    setup = [`// ${d.label}${d.params.length ? `（${d.params.map(k => (k.options ? k.options.find(o => o[0] === p[k.k])[1] : `${k.label} ${p[k.k]}`)).join('、')}）` : ''}`, ...got.setup].join('\n');
  } else {
    const d = ownPick(what.name, what.source); if (d.no) throw new Error(d.no);
    const p = cleanInputs(what.p), h = hashOf(tidy(what.source)), had = blocks(out).find(b => b.name === what.name && b.hash === h && JSON.stringify(b.p) === JSON.stringify(p)), v = had?.prefix ?? prefixFor(out);
    lines = d.lines; at = x => `${v}${x}`;
    if (!had) setup = blockOf(what.name, what.source, p, v, out).text;
  }
  const rule = condition(cond, lines, at, PINE, 'close');
  let n = 1; while (new RegExp(`\\b${side}${n}_ok\\b`).test(out)) n++;
  const name = `${side}${n}_ok`;
  out = put(out, `${setup ? `${setup}\n` : ''}${name} = ${rule}`);
  const wired = wire(out, side, name, how), both = how === 'and' && ['up', 'down'].includes(cond[1]) && /ta\.cross/.test(wired.had || '');
  return { source: wired.source, text: `${name} = ${rule}`, note: wired.note || (both ? CROSS_TWICE : '') };
}

/** 放在 strategy() 那一句和已經放進來的東西後面 */
function put(source, code) {
  const sts = statements(source, tokenize(source)), decl = sts.find(s => s.toks[0].v === 'strategy' && s.toks[1]?.v === '(');
  const own = sts.filter(s => s.indent === 0 && /^(buy|sell)\d+_ok$/.test(s.toks[0].v)).at(-1), last = own && own.toks[0].pos > decl.toks[0].pos ? own : decl, end = lineEnd(source, last.toks.at(-1).end);
  return `${source.slice(0, end)}\n\n${code}${source.slice(end)}`;
}
const lineEnd = (s, i) => { const j = s.indexOf('\n', i); return j < 0 ? s.length : j; };

/** 接到買賣的 if 上 */
function wire(source, side, name, how) {
  const sts = statements(source, tokenize(source)), call = (s, ...fs) => s.toks.findIndex((t, i) => t.v === 'strategy' && s.toks[i + 1]?.v === '.' && fs.includes(s.toks[i + 2]?.v) && s.toks[i + 3]?.v === '(');
  const isLong = s => !s.toks.some((t, i) => t.v === 'short' && s.toks[i - 1]?.v === '.');
  const entries = sts.filter(s => call(s, 'entry', 'order') >= 0 && isLong(s)), exits = sts.filter(s => call(s, 'close', 'close_all') >= 0), target = side === 'buy' ? entries : exits;
  const first = entries[0], idAt = first ? call(first, 'entry', 'order') : -1, id = first?.toks[idAt + 4]?.t === 'str' ? first.toks[idAt + 4].v : null;
  if (side === 'buy' && !target.length) return { source: `${source.trimEnd()}\n\nif ${name}\n    strategy.entry("買進", strategy.long)\n`, note: '' };
  if (side === 'sell' && (!target.length || how === 'or')) {
    const last = [...entries, ...exits].sort((a, b) => a.toks[0].pos - b.toks[0].pos).at(-1), end = last ? lineEnd(source, last.toks.at(-1).end) : source.length;
    return { source: `${source.slice(0, end)}\nif ${name}\n    strategy.${id ? `close(${id})` : 'close_all()'}${source.slice(end)}`, note: '' };
  }
  // 每一個下單往上找包住它的 if；沒有 if 的（每天都下單）就幫它加一個
  const edits = new Map(); let seen = '';
  for (const s of how === 'or' ? target.slice(0, 1) : target) {
    const k = sts.indexOf(s); let j = k - 1; while (j >= 0 && sts[j].indent >= s.indent) j--;
    if (s.indent === 0) { edits.set(s.toks[0].pos, { from: s.toks[0].pos, to: s.toks[0].pos, text: `if ${name}\n    ` }); continue; }
    const at = sts[j]; if (at?.toks[0].v !== 'if') return { source, note: `已經把條件算好，名稱是 ${name}。但 ${side === 'buy' ? '買進' : '賣出'}的指令不是直接寫在 if 裡，請自己把 ${name} 加到你要的地方` };
    const [a, b] = [at.toks[1].pos, at.toks.at(-1).end], had = source.slice(a, b); seen += had;
    edits.set(a, { from: a, to: b, text: how === 'only' ? name : how === 'or' ? `(${had}) or ${name}` : `(${had}) and ${name}` });
  }
  let out = source;
  for (const e of [...edits.values()].sort((x, y) => y.from - x.from)) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return { source: out, note: '', had: seen };
}

// ---------------------------------------------------------------- 已經放進來的指標

/**
 * 策略裡放了哪些自己寫的指標，跟現在的比一比：[{ name, source, state: 'same' | 'changed' | 'gone' }]
 * mine：我的指標清單 (indicator/list.js)。gone 是找不到原本的（刪掉、改名，或是別人的），策略照樣能跑。
 */
export function usedIndicators(source, mine) {
  const now = name => mine.find(m => m.name === name || plainName(m.name) === name || plainName(m.name) === name.replace(/ \(\d+\)$/, ''));
  if (isPine(source)) return blocks(source).map(b => { const m = now(b.name); return { name: b.name, prefix: b.prefix, state: !m ? 'gone' : hashOf(tidy(m.source)) === b.hash ? 'same' : 'changed' }; });
  return split(source).list.map(a => { const m = now(a.name); return { name: a.name, source: a.source, state: !m ? 'gone' : tidy(m.source).trimEnd() === a.source.trimEnd() ? 'same' : 'changed' }; });
}
/** 換成指標現在的內容。策略用到的線要還在，不然丟錯、什麼都不改 */
export function refresh(source, used, mine) {
  const m = mine.find(x => x.name === used.name || plainName(x.name) === used.name || plainName(x.name) === used.name.replace(/ \(\d+\)$/, '')); if (!m) throw new Error('找不到原本的指標');
  const parts = partsOf(m.source); if (!parts.ok) throw new Error(`「${m.name}」現在有錯，請先到線圖把它改好：${parts.error.message}`);
  if (!isPine(source)) {
    const { text, list } = split(source);
    const next = join(text, list.map(a => (a.name === used.name ? { ...a, source: tidy(m.source) } : a))), now = compile(next);
    if (!now.ok && compile(source).ok) throw new Error(`${now.errors[0].message}。策略還在用它，所以先不換`);
    return next;
  }
  const b = blocks(source).find(x => x.prefix === used.prefix), old = source.slice(b.from, b.to), rest = source.slice(0, b.from) + source.slice(b.to);
  // 線照名稱對：原本的 o2 是哪一條，新的程式裡那一條變成第幾個
  const was = new Map([...old.matchAll(new RegExp(`^${b.prefix}(o\\d+) = .*  // (.*)$`, 'gm'))].map(x => [x[1], x[2]])), used_ = [...new Set([...rest.matchAll(new RegExp(`\\b${b.prefix}(o\\d+)\\b`, 'g'))].map(x => x[1]))];
  const to = new Map(used_.map(id => { const t = parts.lines.find(l => l.title.replace(/["\\]/g, '') === was.get(id)); if (!t) throw new Error(`「${m.name}」現在沒有「${was.get(id)}」這條線，策略還在用它，所以先不換`); return [id, t.id]; }));
  const swap = s => s.replace(new RegExp(`\\b${b.prefix}(o\\d+)\\b`, 'g'), (x, id) => b.prefix + (to.get(id) ?? id));
  return swap(source.slice(0, b.from)) + blockOf(used.name, m.source, b.p, b.prefix, source).text + swap(source.slice(b.to));
}
