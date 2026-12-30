// 白話選股：把一句話讀成選股條件。只照字面讀，不連網路，也不用 AI；看不懂、有好幾種意思、本站沒有資料的都會說出來，不會自己猜。
// 認得哪些字在 words.js，要說的話在 say.js，畫面在 ui/plainView.js。
//
//   read('本益比低於 15、殖利率大於 5%', { industries }) →
//     { conds, market, onlyWatch, sort, parts }
//   parts 照句子的順序，每一段一個：{ state, text, from, to, conds, notes, picks }
//     state  ok 已經設成條件 | ask 少了數字或有好幾種意思 | no 本站沒有或做不到 | unused 看不懂的字
//     picks  可以換成的寫法，[要顯示的字, 換掉 from～to 之後的整句]
import { FIELD, INDUSTRY } from '../fields.js';
import { term } from '../i18n.js';
import { WORDS, INDUSTRY_WORDS } from './words.js';
import { PICKS, VAGUE, NOPE, SAY, UNIT } from './say.js';

export const MAX_TEXT = 200;

// ---------- 欄位的單位 ----------
const DIM = {};
const dim = (d, keys) => { for (const k of keys.split(' ')) DIM[k] = d; };
dim('pct', 'chg_pct chg5 chg20 chg60 amplitude gap from_high60 from_low60 bias5 bias20 bias60 boll_pos boll_bw atr_pct insti_pct margin_pct_5d margin_pct_20d margin_cap short_ratio big1000 big400 retail big1000_chg big400_chg retail_chg holders_chg yield roe rev_yoy rev_mom rev_cum_yoy gm om nm gm_q eps_yoy');
dim('yi', 'mcap value rev'); dim('x', 'pe pb vol_ratio'); dim('people', 'holders_n'); dim('day', 'up_streak foreign_streak trust_streak insti_streak exdiv_in');
dim('lot', 'volume vol_ma20 foreign trust dealer insti_total foreign_5d trust_5d insti_5d insti_20d margin margin_chg margin_chg_5d short short_chg sbl sbl_chg');
dim('yuan', 'close ma5 ma10 ma20 ma60 high20 high60 low60 boll_up boll_low eps_ytd eps_ttm eps_q');
export const dimOf = key => DIM[key] || 'plain';
/** 可以互相比大小的欄位：同一組裡面的才行 */
const SAME = ['close ma5 ma10 ma20 ma60 high20 high60 low60 boll_up boll_low', 'k d', 'dif dea', 'pdi mdi', 'rsi6 rsi14', 'volume vol_ma20'].map(s => s.split(' '));
const comparable = (a, b) => a !== b && SAME.some(g => g.includes(a) && g.includes(b));
const MA = { ma5: ['ma5'], ma10: ['ma10'], ma20: ['ma20'], ma60: ['ma60'], maAll: ['ma5', 'ma10', 'ma20', 'ma60'] };
const TREND = ['rev_growth', 'rev_yoy', 'rev_mom', 'rev_cum_yoy', 'eps_yoy'];         // 名稱本身就是成長
const FLIP = { '>': '<', '>=': '<=', '<': '>', '<=': '>=', '=': '=' };
const tidy = v => Number(v.toFixed(6));

// ---------- 把字換成一致的寫法，並記得每個字原來在哪裡 ----------
const CJK = /[\u3000-\u9fff]/;
function normal(text) {
  let s = ''; const at = [];
  for (let i = 0; i < text.length; i++) for (const c of text[i].normalize('NFKC')) { s += c === '−' ? '-' : c === '〜' ? '~' : c === '周' ? '週' : c === '臺' ? '台' : c; at.push(i); }
  // 中文字旁邊的空白不影響意思，拿掉才比得到「20 日均線」
  let out = ''; const pos = [];
  for (let i = 0; i < s.length; i++) {
    if (/\s/.test(s[i])) { const l = out.at(-1) || '', r = s.slice(i).match(/\S/)?.[0] || ''; if (!l || !r || CJK.test(l) || CJK.test(r)) continue; }
    out += s[i]; pos.push(at[i]);
  }
  return { s: out, pos };
}

// ---------- 數字 ----------
const ONE = Object.fromEntries([.../〇零一二兩三四五六七八九/.source].map((c, i) => [c, [0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9][i]]));
const TEN = Object.fromEntries([.../十百千/.source].map((c, i) => [c, 10 ** (i + 1)]));
const BIG = Object.fromEntries([.../萬億兆/.source].map((c, i) => [c, 10 ** (4 + 4 * i)]));
/** 「三千五百」「十五」「1億5千萬」→ 數字。回傳 [數字, 有沒有寫萬億兆] */
function amount(str) {
  let total = 0, part = 0, n = null, big = false;
  for (const t of str.match(/[\d.]+|./g)) {
    if (/\d/.test(t)) n = Number(t);
    else if (t in ONE) n = ONE[t];
    else if (t in TEN) { part += (n ?? 1) * TEN[t]; n = null; }
    else if (t in BIG) { total += (part + (n ?? (part ? 0 : 1))) * BIG[t]; part = 0; n = null; big = true; }
  }
  return [total + part + (n ?? 0), big];
}
const NUM = /([+-]?)(?:NT\$|NTD ?|TWD ?|US\$|\$)?((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)?(?:\.\d+)?(?:[零〇一二兩三四五六七八九十百千萬億兆]|\d(?=[十百千萬億兆\d]))*)/y;
const UNITS = [
  ['pct', /%|趴|個?百分點|percent(?:age points?)?\b|pct\b/iy], ['ten', /成(?![長交])/y], ['x', /倍|x\b|times\b/iy], ['lot', /張|lots?\b/iy], ['share', /股(?![價東票本利息權數])|shares?\b/iy], ['yuan', /元|塊錢?|dollars?\b|NTD\b|TWD\b/iy], ['people', /人|people\b/iy], ['plain', /分(?![點析])|points?\b/iy],
  ['d1', /個?(?:交易|營業)?[日天](?!均|線)|-?(?:trading )?days?\b/iy], ['d5', /個?(?:週|星期|禮拜)|-?weeks?\b/iy], ['d20', /個月|-?months?\b/iy], ['d60', /季(?!線|報)/y],
];
const SCALE = /([\s-]?)(billions?|bn|millions?|mn|trillions?|b|m|k)(?![a-z])/iy;
const EN = { b: 1e9, m: 1e6, t: 1e12, k: 1e3 };
const stick = (re, s, i) => { re.lastIndex = i; return re.exec(s); };
/** 從第 i 個字開始是不是數字：{ len, kind: 'num' | 'days', v, big, unit } */
function numberAt(s, i, afterNumber) {
  const half = stick(/(?:一)?半(?!導|年|數以)(?:以上|數)?/y, s, i);
  if (half) return { len: half[0].length, kind: 'num', v: 50, unit: 'pct', half: true };
  const of100 = stick(/百分之/y, s, i), start = of100 ? i + of100[0].length : i, m = stick(NUM, s, start);
  if (!m || !m[2] || (m[1] && afterNumber)) return null;
  let [v, big] = amount(m[2].replace(/,/g, '')), end = start + m[0].length;
  if (m[1] === '-' || (/負/.test(s[i - 1] || ''))) v = -v;
  const sc = stick(SCALE, s, end);
  if (sc) { v *= EN[sc[2][0].toLowerCase()]; big ||= sc[2][0].toLowerCase() !== 'k'; end += sc[0].length; }
  if (of100) return { len: end - i, kind: 'num', v, unit: 'pct' };
  while (s[end] === ' ' && UNITS.some(([, re]) => stick(re, s, end + 1))) end++;
  const u = UNITS.map(([k, re]) => [k, stick(re, s, end)]).filter(x => x[1]).sort((a, b) => b[1][0].length - a[1][0].length)[0];
  if (!u) return { len: end - i, kind: 'num', v, big, unit: /\$|NTD|TWD/i.test(m[0]) || (sc && big) ? 'yuan' : null };
  end += u[1][0].length;
  if (/^d\d/.test(u[0])) return { len: end - i, kind: 'days', n: v * Number(u[0].slice(1)), plain: u[0] === 'd1' };
  if (u[0] === 'ten') return { len: end - i, kind: 'num', v: v * 10, unit: 'pct' };
  if (u[0] === 'share') return { len: end - i, kind: 'num', v: v / 1000, unit: 'lot' };
  return { len: end - i, kind: 'num', v, big, unit: u[0] };
}

// ---------- 切成一個一個的詞 ----------
const LATIN = /[A-Za-z]/;
function tokens(s, industries) {
  const out = [], names = industries.flatMap(x => [...new Set([x, term(x)])].map(n => [n.toLowerCase(), x])), low = s.toLowerCase();
  for (let i = 0; i < s.length;) {
    let best = null; const take = t => { if (t.len > (best?.len || 0)) best = t; };
    const whole = n => !(LATIN.test(s[i + n - 1]) && LATIN.test(s[i + n] || ''));        // 英文字不能只對到一半
    const last = out.findLast(t => t.kind !== 'skip');
    const num = numberAt(s, i, last?.kind === 'num' || last?.kind === 'days'); if (num) take(num);
    for (const [kind, x, re] of WORDS) { const m = stick(re, s, i); if (m && m[0] && whole(m[0].length)) take({ kind, ...(x && typeof x === 'object' ? x : { x }), len: m[0].length }); }
    for (const [re, name, broad] of INDUSTRY_WORDS) { const m = stick(re, s, i), hit = m && whole(m[0].length) && industries.find(n => name.test(n)); if (hit) take({ kind: 'industry', name: hit, broad, len: m[0].length }); }
    for (const [n, name] of names) if (n.length > 1 && low.startsWith(n, i) && whole(n.length)) take({ kind: 'industry', name, len: n.length });
    if (!best) best = { kind: 'what', len: LATIN.test(s[i]) ? s.slice(i).match(/^[A-Za-z'-]+/)[0].length : 1 };
    out.push({ ...best, from: i, to: i + best.len });
    i += best.len;
  }
  return out;
}

// ---------- 一個欄位名稱 + 前後的修飾 → 真正的欄位 ----------
const no = (why, picks, state = 'no') => ({ no: why, picks, state });
const DAY_WORDS = [1, 5, 20, 60];
/** g：{ dir, streak, days, flat }，unit：數字的單位。回傳 { keys, sign, notes } 或 { no } */
function resolve(id, g, unit) {
  const days = g.days ?? 1, ok = (key, notes = [], sign = 1) => ({ keys: [key].flat(), notes, sign }), flip = g.dir < 0 ? -1 : 1;
  const span = (list, make) => (list.includes(days) ? make() : no(SAY.onlyDays(list.join('、'))));
  if (id === 'close' && (g.dir || g.flat)) id = 'move';
  if (id === 'move') {
    if (g.streak) return ok('up_streak', [], flip);
    if (unit === 'yuan') return no(SAY.unit(FIELD.chg_pct.label, UNIT.pct));
    return span(DAY_WORDS, () => ok(days === 1 ? 'chg_pct' : `chg${days}`, [], flip));
  }
  if (['foreign', 'trust', 'dealer', 'insti'].includes(id)) {
    if (unit === 'yuan') return no(SAY.noMoney);
    if (g.streak) { if (id === 'dealer') return no(SAY.noDealerStreak); return flip < 0 && id !== 'insti' ? no(SAY.noSellStreak) : ok(`${id}_streak`, [], flip); }
    if (unit === 'pct') return id === 'insti' && days === 1 ? ok('insti_pct', [], flip) : no(SAY.unit(FIELD[id === 'insti' ? 'insti_total' : id].label, UNIT.lot));
    if (id === 'dealer') return span([1], () => ok('dealer', [], flip));
    return span(id === 'insti' ? [1, 5, 20] : [1, 5], () => ok(days > 1 ? `${id}_${days}d` : id === 'insti' ? 'insti_total' : id, [], flip));
  }
  if (g.streak) return no(NOPE.years[0]);
  if (id === 'margin' && (g.dir || g.flat)) return span([1, 5, 20], () => {
    if (days === 20) return unit === 'lot' ? no(SAY.noLot20) : ok('margin_pct_20d', [], flip);
    if (days === 5) return ok(unit === 'pct' ? 'margin_pct_5d' : 'margin_chg_5d', [], flip);
    return unit === 'pct' ? no(SAY.noPctToday) : ok('margin_chg', [], flip);
  });
  if (id === 'margin' && unit === 'pct') return ok('margin_cap');
  if (['short', 'sbl'].includes(id) && (g.dir || g.flat)) return unit === 'pct' ? no(SAY.unit(FIELD[`${id}_chg`].label, UNIT.lot)) : span([1], () => ok(`${id}_chg`, [], flip));
  if (['big1000', 'big400', 'retail'].includes(id) && g.dir && days === 5) g = { ...g, days: null };          // 集保每週公布一次
  if (g.days && id !== 'exdiv') return no(NOPE.years[0]);
  if (['big1000', 'big400', 'retail'].includes(id)) return ok(g.dir || g.flat ? `${id}_chg` : id, id === 'big1000' && !g.exact ? [SAY.big1000] : id === 'retail' && !g.exact ? [SAY.retail] : [], g.dir ? flip : 1);
  if (id === 'holders_n' && (g.dir || g.flat)) return ok('holders_chg', [], flip);
  if (id === 'volume' && (g.dir > 0 || unit === 'x')) return ok('vol_ratio', g.dir && !unit ? [SAY.volUp] : []);
  if (id === 'volume' && unit === 'yuan') return ok('value', [SAY.moneyVolume]);
  if (id === 'rev_growth') return ok('rev_cum_yoy', [SAY.revCum], g.dir < 0 ? -1 : 1);
  if (id === 'rev') { if (g.dir || g.flat) return ok('rev_cum_yoy', [SAY.revCum], flip); if (unit === 'pct') return no(SAY.unit(FIELD.rev.label, UNIT.yi), PICKS.rev); return ok('rev'); }
  if (id === 'eps' && g.dir) return ok('eps_yoy', [], flip);
  if (id === 'eps') return ok('eps_ytd', [SAY.epsYtd]);
  if (['rev_yoy', 'rev_mom', 'rev_cum_yoy', 'eps_yoy'].includes(id) && g.dir) return ok(id, [], flip);
  if (id === 'fromhigh') return ok('from_high60', [SAY.from60], -1);
  if (id === 'fromlow') return ok('from_low60', [SAY.from60]);
  if (id === 'gap' && g.dir) return ok('gap', [], flip);
  if (g.dir || g.flat) return no(MA[id] ? NOPE.maSlope[0] : SAY.noTrend, MA[id] && NOPE.maSlope[1]);
  if (id === 'kd') return ok(['k', 'd'], [SAY.kdBoth]);
  if (id === 'macd') return no(SAY.macd, PICKS.macd, 'ask');
  if (id === 'rsi') return ok('rsi14', [SAY.rsi14]);
  if (id === 'bias20') return ok('bias20', g.exact ? [] : [SAY.bias20]);
  if (id === 'rs60') return ok('rs60', g.exact ? [] : [SAY.rs60]);
  if (id === 'exdiv') return ok('exdiv_in');
  if (MA[id]) return ok(MA[id], id === 'maAll' ? [SAY.maAll] : []);
  return FIELD[id] ? ok(id) : no(SAY.needNumberFree);
}
/** 寫的數字 → 欄位用的單位。回傳 { v, note } 或 { no } */
function convert(key, b) {
  const d = dimOf(key), u = b.unit, bad = { no: SAY.unit(FIELD[key].label, UNIT[d]) };
  if (d === 'pct') return !u || u === 'pct' ? { v: b.v } : u === 'x' ? { v: b.v * 100, note: SAY.times } : bad;
  if (d === 'yi') {
    if (u && u !== 'yuan') return bad;
    if (b.big || b.v >= 1e6) return { v: b.v / 1e8 };
    return u ? bad : { v: b.v, note: SAY.asYi };
  }
  if (d === 'lot') return u === 'yuan' ? { no: SAY.noMoney } : u && u !== 'lot' ? bad : { v: b.v, note: u ? null : SAY.asLot };
  if (d === 'day') return !u ? { v: b.v } : bad;
  if (d === 'plain') return !u || u === 'plain' || u === 'pct' ? { v: b.v } : bad;
  return !u || u === d ? { v: b.v } : bad;
}

// ---------- 說得出名字的訊號 ----------
const is = field => ({ field }), num = (field, op, value) => ({ field, op, value }), than = (field, op, rhsField) => ({ field, op, rhsField });
const SIGNAL = {
  bullMa: () => [[than('ma5', '>', 'ma20'), than('ma20', '>', 'ma60'), is('above_ma20')]], bearMa: () => [[than('ma5', '<', 'ma20'), than('ma20', '<', 'ma60'), than('close', '<', 'ma20')]],
  maCross: () => [[is('ma5_cross_ma20')]], kdLow: () => [[num('k', '<', 30)], SAY.kdLow], kdHigh: () => [[num('k', '>', 70)], SAY.kdHigh], kdLowGold: () => [[is('kd_golden'), num('k', '<', 30)], SAY.kdLow],
  rsiLow: () => [[num('rsi14', '<', 30)], SAY.rsiLow], rsiHigh: () => [[num('rsi14', '>', 70)], SAY.rsiHigh], squeeze: () => [[num('boll_bw', '<', 6)], SAY.squeeze],
  break20: () => [[is('break_high20')]], high60: () => [[is('new_high60')]], low60: () => [[is('new_low60')]], high: () => [[is('new_high60')], SAY.high60], low: () => [[is('new_low60')], SAY.high60],
  spike: () => [[num('vol_ratio', '>', 1.5)], SAY.spike], upMargin: () => [[num('chg_pct', '>', 0), num('margin_chg', '<', 0)]], marginSwap: () => [[num('margin_chg', '<', 0), num('short_chg', '>', 0)]],
  gapUp: () => [[num('gap', '>', 0)]], gapDown: () => [[num('gap', '<', 0)]], underBook: () => [[num('pb', '<', 1)]], profit: () => [[num('eps_ytd', '>', 0)], SAY.profit], loss: () => [[num('eps_ytd', '<', 0)], SAY.loss],
};
const HIGHS = ['break20', 'high60', 'low60', 'high', 'low'];
const signal = id => (SIGNAL[id] ? SIGNAL[id]() : [[is(id)]]);
const CROSS = { kd: ['kd_golden', 'kd_death'], k: ['kd_golden', 'kd_death'], macd: ['macd_golden', 'macd_death'], dif: ['macd_golden', 'macd_death'] };

/** 一句話 → 條件。industries 是資料裡有的產業名稱 */
export function read(text, { industries = [] } = {}) {
  const src = String(text || '').slice(0, MAX_TEXT), { s, pos } = normal(src), toks = tokens(s, industries);
  const parts = [], out = { market: null, onlyWatch: null, sort: null };
  let left = [], industry = null, prev = null;              // prev：上一個設好的條件用了哪些欄位，「大於 5，小於 15」的後半句要用
  const place = (from, to) => ({ from: pos[from], to: pos[to - 1] + 1, text: src.slice(pos[from], pos[to - 1] + 1) });
  const add = (state, from, to, more = {}) => { const p = { state, ...place(from, to), conds: [], notes: [], picks: [], ...more }; p.notes = [...new Set(p.notes.filter(Boolean))]; parts.push(p); return p; };
  const range = list => [Math.min(...list.map(t => t.from)), Math.max(...list.map(t => t.to))];

  // ---------- 切段。「或」兩邊的要一起看 ----------
  const segments = [[]];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'skip') continue;
    if (t.kind === 'sep') { if (toks.slice(i + 1).find(x => x.kind !== 'skip')?.kind !== 'or' && segments.at(-1).at(-1)?.kind !== 'or') segments.push([]); continue; }
    segments.at(-1).push(t);
  }
  const segs = segments.filter(x => x.length);

  for (let n = 0; n < segs.length; n++) {
    const seg = segs[n];
    if (seg.some(t => t.kind === 'or')) { add('no', ...range(seg), { notes: [SAY.or] }); prev = null; continue; }
    const mod = seg.find(t => t.kind === 'nope' && t.mod);
    if (mod) { add('no', ...range(seg), { notes: [NOPE[mod.id][0]], picks: NOPE[mod.id][1] }); prev = null; continue; }
    // 「金融股不要」「處置股以外」：不要的是前面整段
    if (seg.length > 1 && seg.at(-1).kind === 'not') {
      const etf = seg.length === 2 && /^ETF$/.test(seg[0].name || '');
      add(etf ? 'ok' : 'no', ...range(seg), etf ? { conds: [num('mcap', '>', 0)], notes: [SAY.noEtf] } : { notes: [SAY.not] }); prev = null; continue;
    }
    // 「外資、投信都買超」：前一段只有名稱，跟後面同一類的合在一起
    const next = segs[n + 1];
    if (next && seg.every(t => ['sub', 'join', 'all'].includes(t.kind)) && !joinsBack(seg) && together(seg, next)) { next.unshift(...seg, { kind: 'join', from: seg.at(-1).to, to: seg.at(-1).to }); continue; }
    segment(seg);
  }

  function joinsBack(seg) { return prev?.rhs && seg.every(t => t.kind !== 'sub' || MA[t.id]); }
  function together(seg, next) {
    const subs = next.filter(t => t.kind === 'sub'); if (!subs.length || next[0].kind !== 'sub') return false;
    const team = ['foreign', 'trust', 'dealer', 'insti'], mine = seg.filter(t => t.kind === 'sub');
    return next.some(t => t.kind === 'all') || (team.includes(subs[0].id) && mine.every(t => team.includes(t.id)));
  }

  function segment(seg) {
    let g = fresh();
    left = [];
    const flush = () => { if (g.all.some(t => !['to', 'between'].includes(t.kind))) group(g); g = fresh(); }, closed = () => full(g);
    for (let i = 0; i < seg.length; i++) {
      const t = seg[i], after = seg[i + 1], put = () => g.all.push(t);
      switch (t.kind) {
        case 'what': if (closed()) flush(); left.push(t); (g.odd ||= []).push(t); break;
        case 'join': case 'all': if (g.all.length) g.joined = true; break;
        case 'market': add('ok', t.from, t.to, { market: t.x }); out.market = out.market && out.market !== t.x ? 'all' : t.x; break;
        case 'watch': add('ok', t.from, t.to, { watch: true }); out.onlyWatch = true; break;
        case 'industry': pickIndustry(t); break;
        case 'advice': if (closed()) flush(); add('no', t.from, t.to, { notes: [SAY.advice], advice: true }); break;
        case 'vague': if (closed()) flush(); if (g.all.length && t.id === 'ma') { g.vagueMa = true; put(); break; } add('ask', t.from, t.to, { notes: [VAGUE[t.id][0]], picks: VAGUE[t.id][1] }); break;
        case 'not': {
          if (closed()) flush();
          const rest = seg.slice(i), etf = rest.find(x => x.kind === 'industry');
          if (etf && /^ETF$/.test(etf.name || '') && rest.length === 2) add('ok', ...range(rest), { conds: [num('mcap', '>', 0)], notes: [SAY.noEtf] });
          else add('no', ...range(rest), { notes: [SAY.not] });
          i = seg.length; break;
        }
        case 'nope': {
          if (closed()) flush();
          const rest = [...g.all, ...seg.slice(i)], cut = rest.findIndex((x, k) => k > g.all.length && x.kind === 'sub'), use = cut > 0 ? rest.slice(0, cut) : rest;
          add('no', ...range(use), { notes: [NOPE[t.id][0]], picks: NOPE[t.id][1] });
          g = fresh(); i = i + (cut > 0 ? cut - (rest.length - (seg.length - i)) : seg.length) - 1; prev = null; break;
        }
        case 'sig': {
          // 「營收創新高」說的不是股價。沒有隔開又分不出來時，要先問
          if (HIGHS.includes(t.id) && g.sub.length && g.sub.some(x => x.id !== 'close')) { const all = closed() ? [t] : [...g.all, t]; if (closed()) flush(); g = fresh(); add('ask', ...range(all), { notes: [SAY.whoseHigh], picks: [t.id.startsWith('low') ? SAY.priceLow : SAY.priceHigh] }); prev = null; break; }
          if (g.sub.length === 1 && ['close', 'volume'].includes(g.sub[0].id) && g.all.length === 1) { const s0 = g.sub[0]; g = fresh(); sign([s0, t], t); } else { flush(); sign([t], t); }
          break;
        }
        case 'sub': {
          const lastCmp = g.items.at(-1);
          if (g.sub.length || g.items.length) {
            const wants = lastCmp?.kind === 'cmp' && !lastCmp.post && !g.rhs.length;
            const priced = !g.sub.length && g.items.some(x => x.kind === 'num' && x.unit === 'yuan' && !x.big) && !wants;
            if (wants && (g.sub.length || lastCmp.on || MA[t.id])) { g.rhs.push(t); put(); break; }
            if (g.rhs.length && MA[t.id] && MA[g.rhs.at(-1).id] && after?.kind !== 'cmp') { g.rhs.push(t); put(); break; }
            if (g.cross && Math.abs(g.cross) === 2 && MA[t.id]) { g.rhs.push(t); put(); break; }
            if (t.id === 'vol_ma20' && g.sub.at(-1)?.id === 'volume' && lastCmp?.unit === 'x') { put(); break; }         // 2x average volume
            if (closed() || priced) flush();
          }
          t.joined = g.joined; g.sub.push(t); put(); break;
        }
        case 'cmp': {
          if (g.rhs.length && after?.kind === 'sub') { const r = g.rhs.at(-1); flush(); g.sub.push(r); g.all.push(r); }       // MA5 > MA20 > MA60
          else if (t.on && !t.post && g.sub.length && closed()) flush();
          g.items.push(t); put(); break;
        }
        case 'num': case 'days': case 'between': case 'to': case 'about': {
          const far = seg[i + 2], day = far?.kind === 'days', pairs = ['num', 'days'].includes(t.kind) && (far?.kind === 'num' || day) && (t.kind === 'num' ? !day || !t.unit : day);
          if (pairs && ['to', 'join'].includes(after?.kind) && (after.kind === 'to' || g.items.some(x => x.kind === 'between'))) {
            const asNum = x => (x.kind === 'days' ? { ...x, kind: 'num', v: x.n, unit: null } : x), hi = asNum(far), first = asNum(t), lo = day ? first : t.unit ? t : { ...t, unit: hi.unit, v: hi.big && !t.big ? t.v * scaleOf(hi) : t.v, big: t.big || hi.big };
            if (closed() && !(day && g.streak && !g.items.length)) flush();
            const r = { kind: 'range', lo, hi, day, from: t.from, to: hi.to }; g.items.push(r); g.all.push(r); i += 2; break;
          }
          if (t.kind === 'days' && !g.streak && g.dirTok?.how === 'trade' && !g.items.some(x => x.kind === 'num') && g.sub.length) { if (!g.items.length && after?.kind !== 'cont') g.loose = t; }
          else if (t.kind === 'days' && closed() && !g.streak && !(after?.kind === 'cont')) flush();
          if (t.kind === 'days' && g.streak && g.items.some(x => x.kind === 'days')) flush();
          g.items.push(t); put(); break;
        }
        case 'bi': g.bi = true; put(); break;
        case 'hilo': {
          if (g.bi) { g.items.push({ kind: 'cmp', op: t.x > 0 ? '>' : '<', post: true, on: g.sub.length > 1 }); g.bi = false; put(); break; }
          if (closed()) flush();
          g.hilo = t.x; put(); break;
        }
        case 'super': g.super = t.x; put(); break;
        case 'sort': if (closed() && !g.super) { if (after?.kind === 'super') { g.super = after.x; put(); g.all.push(after); i++; break; } flush(); } g.sort = true; put(); break;
        case 'count': g.count = true; if (g.all.length) put(); else g.lone = t; break;
        case 'cont': if (closed() && (!g.dir || g.items.some(x => x.kind === 'num')) && !(g.items.at(-1)?.kind === 'num' && !g.items.at(-1).unit)) flush(); g.streak = true; put(); break;
        case 'dir': if (t.x_up && g.items.at(-1)?.kind === 'num' && g.sub.length && !g.items.some(x => x.kind === 'cmp')) { g.items.push({ kind: 'cmp', op: '>=', post: true }); put(); break; }          // ROE 15 up
          if (g.dir ? g.dirTok.how !== t.how : g.sub.length && !g.streak && g.items.some(x => x.kind === 'num')) flush(); if (g.dir) { put(); break; } g.dir = t.v; g.dirTok = t; put(); break;
        case 'flat': g.flat = true; put(); break;
        case 'double': if (closed()) flush(); g.dir = 1; g.dirTok = t; g.items.push({ ...t, kind: 'num', v: 100, unit: 'pct' }); put(); break;
        case 'cross': g.cross = t.x; put(); break;
        default: left.push(t);
      }
    }
    flush();
    // 看不懂的字：黏在一起的合成一段
    for (let i = 0; i < left.length; i++) { let j = i; while (left[j + 1] && left[j + 1].from <= left[j].to + 1) j++; add('unused', left[i].from, left[j].to, { notes: [parts.some(p => p.state !== 'unused' && overlaps(p, seg)) ? SAY.leftover : SAY.unknown] }); i = j; }
  }
  function overlaps(p, seg) { const [a, b] = range(seg); return p.from >= pos[a] && p.to <= pos[b - 1] + 1; }
  function scaleOf(t) { const m = s.slice(t.from, t.to).match(/[萬億兆]/); return m ? BIG[m[0]] : /b/i.test(s.slice(t.from, t.to)) ? 1e9 : /m/i.test(s.slice(t.from, t.to)) ? 1e6 : 1; }
  /** 這一組已經完整了，再來的名稱是下一組 */
  function full(g) { return Boolean(g.sub.length && (g.items.some(t => t.kind === 'num' || t.kind === 'range') || g.rhs.length || g.dir || g.hilo || g.super || g.cross)); }
  function fresh() { return { sub: [], items: [], rhs: [], all: [], dir: 0, streak: false }; }
  function sign(at, t) { const [conds, ...notes] = signal(t.id); add('ok', ...range(at), { conds, notes }); prev = null; }
  function pickIndustry(t) {
    if (!t.name) { add('ask', t.from, t.to, { notes: [t.x === 'electronics' ? SAY.electronics : SAY.traditional], picks: industries.filter(x => (t.x === 'electronics' ? /半導體|電子|電腦|光電|通信|資訊/ : /水泥|食品|塑膠|紡織|電機|電器|玻璃|造紙|鋼鐵|橡膠|汽車|化學|航運|建材/).test(x)).map(term) }); return; }
    if (industry && industry !== t.name) { add('no', t.from, t.to, { notes: [SAY.oneIndustry] }); return; }
    const first = !industry; industry = t.name;
    add('ok', t.from, t.to, { conds: first ? [{ field: INDUSTRY, value: t.name }] : [], notes: [t.broad && SAY.broad(term(t.name))] });
  }

  /** 一組：欄位 + 修飾 + 比較 + 數字 */
  function group(g) {
    const [from, to] = range(g.all), notes = [], here = src.slice(pos[from], pos[to - 1] + 1);
    // 名稱旁邊黏著看不懂的字，可能是另一項資料（每股營收、融資使用率），不能當成認得的那一項
    if (g.odd?.length) {
      const at = g.sub[0]?.from, near = g.sub.length ? g.odd.filter(t => t.to >= at - 1) : g.odd;
      if (near.length) {
        const a = Math.min(from, near[0].from), z = Math.max(to, near.at(-1).to), odd = near.map(t => place(t.from, t.to).text).join(''), rest = near.reduceRight((str, t) => (t.from >= from ? str.slice(0, pos[t.from] - pos[from]) + str.slice(pos[t.to - 1] + 1 - pos[from]) : str), here);
        for (const t of near) left.splice(left.indexOf(t), 1);
        add(g.sub.length && full(g) ? 'ask' : 'unused', a, g.sub.length && full(g) ? to : z, { notes: [g.sub.length && full(g) ? SAY.compound(odd, rest) : SAY.unknown], picks: g.sub.length && full(g) ? [[SAY.onlyThis(rest), rest]] : [] });
        prev = null; return null;
      }
    }
    let subs = g.sub, items = g.items.filter(t => t.kind !== 'between');
    const fail = (state, note, picks = []) => { add(state, from, to, { notes: [note], picks }); prev = null; };
    // 天數：連買幾天、幾天內除息是數字，其他是「看幾天」
    const count = g.streak || subs.some(t => t.id === 'exdiv');
    if (count) items = items.map(t => (t.kind === 'days' ? { ...t, kind: 'num', v: t.n, unit: null } : t));
    else {
      const d = items.filter(t => t.kind === 'days'); items = items.filter(t => t.kind !== 'days');
      if (d.length > 1 || items.some(t => t.day)) return fail('no', SAY.unclear);
      if (d.length) { g.days = d[0].n; if (!d[0].plain) notes.push(SAY.days(place(d[0].from, d[0].to).text, d[0].n)); }
    }
    items = items.filter(t => t.kind !== 'to');
    const about = items.some(t => t.kind === 'about'); items = items.filter(t => t.kind !== 'about');
    const on = items.find(t => t.kind === 'cmp' && t.on);

    // 沒寫欄位：看單位、漲跌，或接著上一個條件
    let carried = false;
    if (!subs.length) {
      const unit = items.find(t => t.kind === 'num')?.unit, price = g.dirTok && (g.dirTok.how === 'price' || (g.dirTok.how === 'inc' && !prev));
      if (g.rhs.length || (on && items.some(t => t.kind === 'num'))) subs = [{ id: 'close' }];
      else if (price) subs = [{ id: 'move' }];
      else if (unit === 'yuan' && !items.some(t => t.big) && prev?.unit !== 'yuan') { subs = [{ id: 'close' }]; notes.push(SAY.asPrice); }
      else if (prev?.subs && (items.length || g.dir || g.streak)) { subs = prev.subs; carried = true; if (!g.dir && !g.streak) { g.dir = prev.dir; g.flat = prev.flat; g.days ??= prev.days; } }
      else if (g.cross) return fail('ask', VAGUE.cross[0], VAGUE.cross[1]);
      else return fail('unused', items.some(t => t.kind === 'cmp') ? SAY.noField : SAY.unknown);
    }
    // 「股價本益比低於 15」：中間沒有「和」，前面那個不是要比的
    if (subs.length > 1 && !on && !g.rhs.length && !g.cross) {
      const ratio = subs.length === 2 && subs[0].id === 'volume' && subs[1].id === 'vol_ma20';
      if (ratio) { const n = items.find(t => t.kind === 'num'); if (n?.unit === 'x') subs = [{ ...subs[0], id: 'vol_ratio' }]; else if (items.length === 1 && items[0].kind === 'cmp') { g.rhs = [subs[1]]; subs = [subs[0]]; } }
      else {
        const same = (a, b) => dimOf(resolve(a.id, {}, null).keys?.[0]) === dimOf(resolve(b.id, {}, null).keys?.[0]), keep = subs.filter((t, i) => i === subs.length - 1 || subs[i + 1].joined || same(t, subs[i + 1]));
        for (const t of subs) if (!keep.includes(t) && t.id !== 'close') add('unused', t.from, t.to, { notes: [SAY.leftover] });
        subs = keep;
      }
    }
    const exact = t => /\d|[一二三四五六七八九十千百]|季線|月線/.test(t.from === undefined ? '' : s.slice(t.from, t.to)), first = subs[0], picksOf = PICKS[first.id] || [];

    // 交叉
    if (g.cross) {
      const up = g.cross > 0;
      if (Math.abs(g.cross) === 1 && subs.every(t => CROSS[t.id])) { add('ok', from, to, { conds: [...new Set(subs.map(t => CROSS[t.id][up ? 0 : 1]))].map(is) }); prev = null; return null; }
      const pair = [...subs, ...g.rhs].map(t => t.id);
      if (up && pair[0] === 'ma5' && pair[1] === 'ma20') { add('ok', from, to, { conds: [is('ma5_cross_ma20')] }); prev = null; return null; }
      if (pair[0] === 'close' && MA[pair[1]]) { g.rhs = g.rhs.length ? g.rhs : subs.slice(1); subs = [first]; items = [{ kind: 'cmp', op: up ? '>' : '<', cross: true }]; }
      else if (pair[0] === 'k' && pair[1] === 'd') { add('ok', from, to, { conds: [is(up ? 'kd_golden' : 'kd_death')] }); prev = null; return null; }
      else return fail('ask', VAGUE.cross[0], VAGUE.cross[1]);
    }
    if (g.vagueMa) return fail('ask', VAGUE.ma[0], VAGUE.ma[1]);

    if (g.count && !items.length && !g.super) g.super = 1;          // ROE 前 10 名

    // 排序
    if (g.super || (g.sort && !items.some(t => t.kind === 'num'))) {
      const r = resolve(first.id, { ...g, exact: exact(first) }, null); if (r.no) return fail(r.state, r.no, r.picks || []);
      const key = r.keys[0]; if (FIELD[key]?.type !== 'num') return fail('no', SAY.unclear);
      out.sort = { key, dir: -(g.super || 1) * r.sign };
      add('ok', from, to, { sort: out.sort, notes: [...r.notes, SAY.sort] }); prev = null; return null;
    }

    // 欄位比欄位：股價在月線之上、月線大於季線
    if (on && on.post && !g.rhs.length && !items.some(t => t.kind === 'num')) { if (subs.length > 1) { g.rhs = subs.slice(1); subs = [first]; } else if (first.id !== 'close') { g.rhs = subs; subs = [{ id: 'close' }]; } }
    if (!on && !g.rhs.length && subs.length === 1 && MA[first.id] && items.length === 1 && items[0].kind === 'cmp' && items[0].post) { g.rhs = subs; subs = [{ id: 'close' }]; }          // 月線以上
    if (!items.length && !g.dir && !g.hilo && prev?.rhs && subs.every(t => MA[t.id])) { g.rhs = subs; subs = prev.subs; items = [prev.cmp]; }              // 站上月線、季線
    if (g.rhs.length) {
      const c = items.find(t => t.kind === 'cmp'), conds = [];
      if (!c || items.length > 1) return fail('no', SAY.unclear);
      for (const a of subs.flatMap(t => resolve(t.id, { exact: true }, null).keys || [null])) for (const r of g.rhs) {
        const b = resolve({ fromhigh: 'high60', fromlow: 'low60' }[r.id] || r.id, { exact: true }, null); if (!a || b.no) return fail('no', b.no || SAY.cantCompare);
        notes.push(...b.notes);
        for (const k of b.keys) { if (!comparable(a, k)) return fail('no', SAY.cantCompare); conds.push(a === 'close' && c.op === '>' && ['ma20', 'ma60'].includes(k) ? is(`above_${k}`) : than(a, c.op, k)); }
      }
      add('ok', from, to, { conds, notes: [...notes, c.cross ? SAY.crossDay : null] });
      prev = { subs, rhs: true, cmp: c }; return null;
    }

    if (g.streak && !g.dir) return fail('ask', SAY.needBuy, picksOf);
    if (g.loose && !items.length && first.from !== undefined) { const who = place(first.from, first.to).text, n = g.loose.n; return fail('ask', SAY.daysOrSum, g.dir > 0 ? [SAY.streakOf(who, n), ...(n === 5 ? [SAY.sumOf(who, n)] : [])] : []); }

    // 數字和比較配成對
    const bounds = []; let pend = null;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (t.kind === 'cmp') { if (t.post || pend) return fail('no', SAY.unclear); pend = t; continue; }
      if (t.kind === 'range') { const [a, b] = t.lo.v <= t.hi.v ? [t.lo, t.hi] : [t.hi, t.lo]; bounds.push({ ...a, op: '>=' }, { ...b, op: '<=' }); pend = null; continue; }
      const tail = items[i + 1]?.kind === 'cmp' && items[i + 1].post ? items[++i] : null;
      let op = pend?.op || tail?.op || null;
      if (pend && tail) { if (pend.op[0] !== tail.op[0]) return fail('no', SAY.unclear); if (tail.op.length > 1) op = tail.op; }
      bounds.push({ ...t, op, cross: (pend || tail)?.cross }); pend = null;
    }
    if (bounds.length > 1 && bounds.some(b => !b.op)) return fail('no', SAY.unclear);
    if (pend) return fail('ask', picksOf.length ? SAY.needNumber : SAY.needNumberFree, picksOf);
    for (const b of bounds) if (!b.unit && b.v >= 1e8 && dimOf(resolve(first.id, g, null).keys?.[0]) !== 'yi') b.unit = 'yuan';          // 「成交量大於 5 億」寫的是錢
    const unit = bounds[0]?.unit || null;
    if (about) {
      const b = bounds[0], sub0 = first.from === undefined ? '' : place(first.from, first.to).text, tail = b && s.slice(b.from, b.to).replace(/^[^\d]*[\d.,]+/, '');
      return fail('ask', SAY.about, b && Number.isFinite(b.v) && /\d/.test(s.slice(b.from, b.to)) ? [SAY.between(sub0, ...[0.9, 1.1].map((x, k) => { const v = tidy(parseFloat(s.slice(b.from, b.to).replace(/,/g, '')) * x); return `${Number(v.toFixed(Math.abs(v) < 20 ? 1 : 0))}${k ? tail : ''}`; }))] : picksOf);
    }

    const conds = [], used = [];
    for (const t of subs) {
      const r = resolve(t.id, { ...g, exact: exact(t) }, unit);
      if (r.no) return fail(r.state, r.no, r.picks || []);
      if (r.keys.some(k => FIELD[k].type !== 'num')) return fail('no', SAY.unclear);
      used.push(...r.keys);
      if (!bounds.length) {
        // 只說買超、增加、上漲：大於 0
        if (t.id === 'volume' && g.dir > 0) { conds.push(num('vol_ratio', '>', 1)); notes.push(...r.notes); continue; }
        if (g.streak) return fail('ask', SAY.needNumber, picksOf);
        if (g.dir || (TREND.includes(t.id) && !g.hilo)) { for (const k of r.keys) conds.push(num(k, r.sign > 0 ? '>' : '<', 0)); notes.push(...r.notes); continue; }
        if (g.hilo && t.id === 'exdiv') return fail('ask', SAY.needNumber, picksOf);
        const buy = ['foreign', 'trust', 'dealer', 'insti'].includes(t.id);
        return fail('ask', buy ? SAY.needBuy : picksOf.length ? SAY.needNumber : SAY.needNumberFree, picksOf);
      }
      for (const b of bounds) {
        let op = b.op;
        if (!op) {
          if (t.id === 'exdiv') op = '<=';
          else if (b.half || g.dir || TREND.includes(t.id) || g.streak || unit === 'x' && r.keys[0] === 'vol_ratio') { op = '>='; if (!g.streak && !b.half) notes.push(SAY.asMore); }
          else return fail('ask', SAY.needSide, [SAY.above(here), SAY.below(here)]);
        }
        for (const k of r.keys) {
          const c = convert(k, b); if (c.no) return fail('no', c.no, picksOf);
          const signed = (g.dir || g.streak || t.id === 'fromhigh') && r.sign < 0 && c.v >= 0;
          conds.push(num(k, signed ? FLIP[op] : op, tidy(signed ? -c.v : c.v))); if (c.note) notes.push(c.note);
        }
        // 「跌幅小於 5%」是有跌、但沒跌那麼多
        if ((g.dir || g.streak) && op[0] === '<' && bounds.length === 1 && b.v > 0) for (const k of r.keys) if (k !== 'vol_ratio') conds.push(num(k, r.sign > 0 ? '>' : '<', 0));
        if (b.cross) notes.push(SAY.crossDay);
      }
      notes.push(...r.notes);
    }
    const alt = first.id === 'eps' && used[0] === 'eps_ytd' ? SAY.altEps : ['rev', 'rev_growth'].includes(first.id) && used[0] === 'rev_cum_yoy' ? SAY.altRev : null;
    const picks = alt && !carried && first.from !== undefined ? [[SAY.instead(alt), src.slice(pos[from], pos[first.from]) + alt + src.slice(pos[(first.id === 'rev' && g.dirTok?.from >= first.to ? g.dirTok : first).to - 1] + 1, pos[to - 1] + 1)]] : [];
    add('ok', from, to, { conds, notes, picks });
    prev = { subs, dir: g.dir, flat: g.flat, days: g.days, unit };
    return null;
  }

  // 建議的寫法 → 換掉那一段之後的整句
  const swap = p => t => { const [show, put] = Array.isArray(t) ? t : [t, t]; return [show, src.slice(0, p.from) + put + src.slice(p.to)]; };
  parts.sort((a, b) => a.from - b.from);
  for (const p of parts) p.picks = p.picks.map(swap(p));
  const conds = [];
  for (const c of parts.flatMap(p => p.conds)) if (!conds.some(x => JSON.stringify(x) === JSON.stringify(c))) conds.push(c);
  return { text: src, conds, ...out, parts };
}

/** 上方搜尋框打的字像不像選股條件：讀得出至少一個條件才算 */
export const sayable = text => read(text).conds.length > 0;
