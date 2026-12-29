// 把一份 indicator() 拆開看：有哪些線和訊號可以當策略的條件，再換成策略用得到的樣子。只看文字，不執行。
//   partsOf   列出每條線 (plot) 和每個訊號 (plotshape、plotchar、alertcondition)
//   probe     給中文策略用：留下原本的程式，只把每條線改名成 tn:o1、tn:o2…，隔離區算完照名字拿數字
//   inline    給 Pine 策略用：把整份指標改寫成可以貼進 strategy() 裡的一段，名稱都加上前綴，不會跟策略自己的撞在一起
import { lintPine, tokenize, statements } from '../strategy/pine/lint.js';

const LINES = { plot: ['series', 'title'], plotshape: ['series', 'title', 'style', 'location'], plotchar: ['series', 'title', 'char', 'location'], alertcondition: ['condition', 'title', 'message'] };
const DRAWN = new Set(['hline', 'fill', 'bgcolor', 'barcolor', 'plotbar', 'plotcandle', 'plotarrow']);      // 只有畫面，策略用不到
const SPACES = new Set('ta math str strategy request color input label line box table array matrix map linefill polyline syminfo timeframe barstate shape location size plot hline format display extend xloc yloc text position alert session chart ticker barmerge order log runtime dayofweek currency scale adjustment earnings dividends splits'.split(' '));
const BLOCKS = new Set(['if', 'else', 'for', 'while', 'switch', 'type', 'enum', 'export', 'method', 'import']);
export const MAX_LINES = 24;

const plain = s => (s ? s.replace(/["'“”「」\r\n]/g, ' ').replace(/\s+/g, ' ').trim() : '');      // 要放進策略的引號裡
const str = t => (t?.t === 'str' ? t.v.slice(1, -1).replace(/\\(.)/g, '$1').trim().slice(0, 40) : null);
/** 從左括號開始，把參數一個一個拆出來：{ list: [{ key 有寫名稱的話, toks }], end 右括號是第幾個 } */
function argsAt(toks, open) {
  const list = []; let depth = 0, cur = [];
  for (let i = open; i < toks.length; i++) {
    const v = toks[i].t === 'op' ? toks[i].v : '';
    if (v === '(' || v === '[') { if (depth++) cur.push(toks[i]); continue; }
    if (v === ')' || v === ']') { if (--depth === 0) { if (cur.length) list.push(cur); return { list: list.map(split), end: i }; } cur.push(toks[i]); continue; }
    if (v === ',' && depth === 1) { list.push(cur); cur = []; continue; }
    cur.push(toks[i]);
  }
  return { list: list.map(split), end: toks.length - 1 };
}
const split = toks => (toks.length > 2 && toks[0].t === 'id' && toks[1].v === '=' ? { key: toks[0].v, toks: toks.slice(2) } : { key: null, toks });
const arg = (list, names, name) => (list.find(a => a.key === name) ?? (a => (a && !a.key ? a : null))(list[names.indexOf(name)]))?.toks ?? null;

/** 一段程式的文字，換行和中間的註解都拿掉（放進括號裡用） */
function textOf(src, toks) {
  return toks.map((t, i) => { const gap = i ? src.slice(toks[i - 1].end, t.pos) : ''; return `${!gap ? '' : /\S|\n/.test(gap) ? ' ' : gap}${t.v}`; }).join('');
}

const ONE_LINE = name => `這個指標把 ${name}() 跟別的東西寫在同一行或放在縮排裡，沒辦法自動放進 Pine 策略。可以改用中文寫的策略`;
/** 用最外層的逗號分開：a = 1, b = 2 是兩句 */
function pieces(toks) {
  const out = [[]]; let depth = 0;
  for (const t of toks) { if (t.t === 'op') { if ('(['.includes(t.v)) depth++; else if (')]'.includes(t.v)) depth--; } if (t.v === ',' && depth === 0) out.push([]); else out.at(-1).push(t); }
  return out.filter(p => p.length);
}
/** 最外層的每一句，和它呼叫的是哪個畫圖函式：{ st, name, open 左括號的位置, target 指定給哪個變數, shared 跟別句寫在同一行 } */
function calls(src) {
  const toks = tokenize(src).filter(t => t.t !== 'comment');
  return statements(src, toks).filter(s => s.indent === 0).flatMap(s => { const list = pieces(s.toks); return list.map(p => ({ toks: p, shared: list.length > 1 })); }).map(st => {
    const eq = st.toks.findIndex((t, i) => t.v === '=' && depthAt(st.toks, i) === 0), k = eq > 0 ? eq + 1 : 0;
    const name = st.toks[k]?.t === 'id' && st.toks[k + 1]?.v === '(' ? st.toks[k].v : null;
    return { st, name, open: k + 1, target: eq > 0 ? st.toks[eq - 1].v : null, shared: st.shared };
  });
}
function depthAt(toks, i) { let d = 0; for (let k = 0; k < i; k++) if (toks[k].t === 'op') { if ('(['.includes(toks[k].v)) d++; else if (')]'.includes(toks[k].v)) d--; } return d; }

const seen = new Map();
/**
 * 回傳 { ok, error, overlay, version, lines: [{ id: 'o1', title, kind: 'num' | 'bool', over 跟股價同一個座標 }], volume 有用到成交量, warnings }
 * kind 是 bool 的可以直接當條件，num 的要再跟別的數字比。
 */
export function partsOf(source) {
  if (seen.has(source)) return seen.get(source);
  if (seen.size > 100) seen.clear();
  const got = read(source); seen.set(source, got);
  return got;
}
function read(source) {
  const lint = lintPine(source, { chart: true }), none = { ok: false, overlay: false, version: lint.pine.version, lines: [], volume: false, warnings: [] };
  if (!lint.ok) return { ...none, error: lint.errors[0] };
  const list = calls(source), decl = list.find(c => c.name === 'indicator'), opts = decl ? argsAt(decl.st.toks, decl.open).list : [];
  const flag = (l, name) => l.some(a => a.key === name && a.toks[0].v === 'true'), overlay = flag(opts, 'overlay');
  const tf = opts.find(a => a.key === 'timeframe')?.toks[0];
  if (tf && str(tf)) return { ...none, error: { message: `這個指標設定用「${str(tf)}」週期算 (timeframe)，策略只能用日線`, line: tf.line, pos: tf.pos, len: tf.end - tf.pos } };
  const lines = [], names = new Map();
  for (const c of list) {
    const sig = LINES[c.name]; if (!sig || lines.length >= MAX_LINES) continue;
    const { list: a } = argsAt(c.st.toks, c.open), value = arg(a, sig, sig[0]); if (!value) continue;
    const at = arg(a, sig, 'location'), level = Boolean(at?.some(t => t.v === 'absolute')), bool = c.name !== 'plot' && !level;
    let title = plain(str(arg(a, sig, 'title')?.[0]) || (c.name === 'alertcondition' ? str(arg(a, sig, 'message')?.[0]) : null)) || `#${lines.length + 1}`;      // 沒取名字的：中文版和英文版都要認得，所以用號碼
    const n = names.get(title) ?? 0; names.set(title, n + 1); if (n) title = `${title} (${n + 1})`;
    lines.push({ id: `o${lines.length + 1}`, title, kind: bool ? 'bool' : 'num', over: !bool && (overlay || flag(a, 'force_overlay')) });
  }
  const code = tokenize(source);
  return { ok: true, error: null, overlay, version: lint.pine.version, lines, volume: code.some((t, i) => t.t === 'id' && t.v === 'volume' && code[i - 1]?.v !== '.'), warnings: lint.warnings };
}

const cut = (src, edits) => { let out = '', at = 0; for (const e of edits.sort((x, y) => x.from - y.from)) { out += src.slice(at, e.from) + e.text; at = e.to; } return out + src.slice(at); };
/** 照 partsOf 的順序走過每一條線：fn(線, 句子, 算式的文字) */
function eachLine(source, fn) {
  let n = 0;
  for (const c of calls(source)) {
    const sig = LINES[c.name]; if (!sig || n >= MAX_LINES) continue;
    const value = arg(argsAt(c.st.toks, c.open).list, sig, sig[0]); if (!value) continue;
    fn(`o${++n}`, c, textOf(source, value), partsOf(source).lines[n - 1]);
  }
}

const TAG = 'tn:';      // guest.js 的 valuesOf 也認這個，原本的程式不太可能有這種標題
/** 同一份指標，每條線改成 plot(算式, "tn:o1")。訊號換成 1 和 0 */
export function probe(source) {
  const edits = [];
  eachLine(source, (id, c, text, line) => edits.push({ from: c.st.toks[c.open - 1].pos, to: c.st.toks[argsAt(c.st.toks, c.open).end].end, text: line.kind === 'bool' ? `plot((${text}) ? 1 : 0, "${TAG}${id}")` : `plot(${text}, "${TAG}${id}")` }));
  return cut(source, edits);
}

// ---------------------------------------------------------------- 放進 Pine 策略

const literal = v => (typeof v === 'string' ? (/^#[0-9a-f]{6,8}$/i.test(v) ? v : `"${v.replace(/["\\]/g, '\\$&').replace(/[\r\n]/g, ' ')}"`) : String(v));
const SOURCES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'];
/** 把使用者調過的參數寫進 input.*() 的預設值。p 的鍵是變數名稱或標題 (clean.js 的 cleanSettings) */
export function withInputs(source, p) {
  const edits = [];
  if (p && Object.keys(p).length) for (const c of calls(source)) {
    const { toks } = c.st, k = toks.findIndex((t, i) => t.v === 'input' && toks[i - 1]?.v !== '.'); if (k < 0) continue;
    const dot = toks[k + 1]?.v === '.', open = k + (dot ? 3 : 1), type = dot ? toks[k + 2].v : ''; if (toks[open]?.v !== '(') continue;
    const { list } = argsAt(toks, open), def = list.find(a => a.key === 'defval') ?? (list[0]?.key ? null : list[0]), title = str(arg(list, ['defval', 'title'], 'title')?.[0]);
    const key = [c.target, title].find(x => x && Object.hasOwn(p, x)); if (!def || !key) continue;
    const v = p[key];
    if (type === 'source' && !SOURCES.includes(v)) continue;
    edits.push({ from: def.toks[0].pos, to: def.toks.at(-1).end, text: type === 'source' ? v : literal(v) });
  }
  return cut(source, edits);
}

/** 程式自己取的名稱（變數、函式、參數、迴圈變數、型別）。別的名稱都是 Pine 內建的，不能動 */
function declared(src) {
  const names = new Set(), funcs = new Set(), fields = new Set(), sts = statements(src, tokenize(src).filter(t => t.t !== 'comment')); let block = -1;
  const id = t => { if (t?.t === 'id' && !BLOCKS.has(t.v)) names.add(t.v); };
  for (const { toks, indent } of sts) {
    if (block >= 0 && indent > block) { const eq = toks.findIndex(t => t.v === '='); fields.add((eq > 0 ? toks[eq - 1] : toks.at(-1)).pos); continue; }      // 型別裡的欄位：用 .名稱 存取，不能改名
    block = -1;
    const head = toks[0].v === 'export' ? 1 : 0;
    if (['type', 'enum'].includes(toks[head].v) && toks[head + 1]?.t === 'id') { id(toks[head + 1]); block = indent; continue; }
    const arrow = toks.findIndex((t, i) => t.v === '=>' && depthAt(toks, i) === 0), open = toks.findIndex(t => t.v === '(');
    if (arrow > 0 && open > 0 && open < arrow && toks[open - 1].t === 'id' && !['if', 'switch'].includes(toks[0].v)) {
      id(toks[open - 1]); funcs.add(toks[open - 1].v);
      for (const a of paramsOf(toks, open)) id(a);
      continue;
    }
    // 一行可以寫好幾個宣告：a = 1, b = 2
    let from = 0;
    for (let i = 0; i <= toks.length; i++) {
      if (i < toks.length && !(toks[i].v === ',' && depthAt(toks, i) === 0)) continue;
      const part = toks.slice(from, i), eq = part.findIndex((t, k) => t.v === '=' && depthAt(part, k) === 0); from = i + 1;
      if (eq > 0) { if (part.slice(0, eq).some(t => t.v === '[') && part[eq - 1].v === ']') part.slice(0, eq).forEach(id); else id(part[eq - 1]); }
    }
    const f = toks.findIndex(t => t.v === 'for');
    if (f >= 0) for (let i = f + 1; i < toks.length && toks[i].v !== 'in' && toks[i].v !== '='; i++) id(toks[i]);
  }
  for (const n of [...names]) if (/^(int|float|bool|string|color|var|varip|const|simple|series)$/.test(n)) names.delete(n);
  return { names, funcs, fields };
}
/** 函式定義的參數名稱：每一段最後面（或 = 前面）那個字 */
function paramsOf(toks, open) {
  const out = []; let depth = 0, last = null, done = false;
  for (let i = open; i < toks.length; i++) {
    const v = toks[i].v;
    if ('([<'.includes(v) && toks[i].t === 'op') { depth++; continue; }
    if (')]>'.includes(v) && toks[i].t === 'op') { if (--depth === 0) { if (last) out.push(last); break; } continue; }
    if (depth !== 1) continue;
    if (v === ',') { if (last) out.push(last); last = null; done = false; } else if (v === '=') done = true; else if (!done && toks[i].t === 'id') last = toks[i];
  }
  return out;
}

/** 自己取的名稱都加上前綴 */
function rename(src, prefix) {
  const { names, funcs, fields } = declared(src), toks = tokenize(src), edits = [], stack = [], code = toks.filter(t => t.t !== 'comment' && t.t !== 'nl');
  code.forEach((t, i) => {
    const prev = code[i - 1], next = code[i + 1];
    if (t.t === 'op' && '(['.includes(t.v)) stack.push(t.v === '(' && prev?.t === 'id' ? { name: prev.v, own: funcs.has(prev.v) } : null);
    if (t.t === 'op' && ')]'.includes(t.v)) stack.pop();
    if (t.t !== 'id' || !names.has(t.v) || prev?.v === '.' || fields.has(t.pos)) return;
    if (next?.v === '.' && SPACES.has(t.v)) return;
    if (next?.v === '=' && stack.length && stack.at(-1) && !stack.at(-1).own && ['(', ','].includes(prev?.v)) return;      // color=… 這種是內建函式的參數名稱
    edits.push({ from: t.pos, to: t.end, text: prefix + t.v });
  });
  return cut(src, edits);
}

/** 內容的指紋：知道放進策略之後，原本的指標有沒有改過 */
export function hashOf(text) { let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 ^ text.charCodeAt(i)) >>> 0; return h.toString(36); }

/**
 * 整份指標 → 可以放進 strategy() 的一段。回傳 { code, names: { o1: 'i1_o1', … } }，不能放就丟錯。
 * plots：要不要順便把線畫出來（回測單一股票時看得到）。strategyOverlay：策略的線是不是畫在股價上。
 */
export function inline(source, { prefix, p = {}, version, strategyOverlay = true }) {
  const parts = partsOf(source);
  if (!parts.ok) throw new Error(`這個指標有錯，請先改好：${parts.error.message}`);
  if (!parts.lines.length) throw new Error('這個指標沒有線 (plot) 也沒有訊號，不能當條件');
  if (parts.version !== version) throw new Error(`這個指標是 Pine v${parts.version}，策略是 v${version}，兩版的算法有些不同，不能混在一起。請先把其中一個改成一樣的版本，或改用中文寫的策略`);
  const src = rename(withInputs(source, p), prefix), edits = [], names = {};
  for (const c of calls(src)) if (c.shared && (LINES[c.name] || DRAWN.has(c.name))) throw new Error(ONE_LINE(c.name));
  for (const c of calls(src)) if (c.name === 'indicator' || DRAWN.has(c.name)) edits.push({ from: c.st.toks[0].pos, to: c.st.toks.at(-1).end, text: '' });
  const labels = parts.lines.map(l => l.title.replace(/["\\]/g, ''));
  let n = 0;
  for (const c of calls(src)) {
    const sig = LINES[c.name]; if (!sig || n >= MAX_LINES) continue;
    const value = arg(argsAt(c.st.toks, c.open).list, sig, sig[0]); if (!value) continue;
    const line = parts.lines[n], name = names[line.id] = `${prefix}${line.id}`, title = labels[n++];
    const draw = line.kind === 'num' && (line.over || !strategyOverlay) ? `\nplot(${name}, "${title}"${line.over && !strategyOverlay ? ', force_overlay=true' : ''})` : '';
    edits.push({ from: c.st.toks[0].pos, to: c.st.toks.at(-1).end, text: `${name} = (${textOf(src, value)})  // ${title}${draw}` });
  }
  const code = cut(src, edits).split('\n').filter(l => l.trim() && !/^\s*\/\/\s*@version/.test(l)).join('\n');
  const left = tokenize(code).find((t, i, a) => t.t === 'id' && (LINES[t.v] || DRAWN.has(t.v)) && a[i + 1]?.v === '(' && a[i - 1]?.v !== '.' && !(t.v === 'plot' && new RegExp(`^plot\\(${prefix}o\\d+, `).test(code.slice(t.pos))));
  if (left) throw new Error(ONE_LINE(left.v));
  return { code, names };
}
