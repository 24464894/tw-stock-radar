// 模擬交易的計算：照著每天的開高低收把委託單成交，算庫存、損益和每天的總資產。不碰畫面，方便測試。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 三種單：開盤價、收盤價、限價。都從下單之後的下一個交易時段開始，沒成交就一直等，直到成交或取消。
//     開盤價和限價單要在當天 09:00 前下，收盤價單要在 13:25 前下，不能用已經知道的價格成交。
//   * 限價買單：當天最低價碰到就成交，成交價是開盤價和限價中比較低的那個；賣單相反。
//   * 整天鎖漲停買不到、鎖跌停賣不掉，留到下一個交易日。
//   * 同一天先處理賣單再處理買單。買單輪到時現金不夠就取消。
//   * 手續費 0.1425% × 折扣，整股最低 20 元、零股最低 1 元；賣出證交稅 0.3%，ETF 0.1%。
//   * 除權息當天，前一天的庫存直接拿到現金股利和股票股利（官方有公布金額才算）。
//   * 分割、減資這類價格基準改變，用改變前最後的收盤價結算。
// 美股另外一本帳，用美元，規則不同的地方寫在 paperUs.js 的 US，這裡的 settle、clean 都可以換市場。
import { segmentStarts } from './indicators.js';

export const FEE = 0.001425, TAX = 0.003, TAX_ETF = 0.001, LOT = 1000;
export const LIMITS = { orders: 300, waiting: 50, cash: [10000, 1e9] };
export const TYPES = { open: '開盤價', close: '收盤價', limit: '限價' };
const CODE = /^[0-9A-Z]{1,8}$/, DAY = /^\d{4}-\d\d-\d\d$/;
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

/** 台股的規則。美股的在 paperUs.js，欄位一樣 */
export const TW = {
  id: 'tw', code: CODE, cash: LIMITS.cash,
  dayOf: at => new Date(at + 8 * 3600e3).toISOString().slice(0, 10),
  cutoff: (day, type) => Date.parse(`${day}T${type === 'close' ? '13:25' : '09:00'}:00+08:00`),
  costs: (side, code, qty, px, s) => costs(side, code, qty, px, s.discount),
  tick: p => Math.round(p * 100) / 100, locked, floor: Math.floor, splits: () => [],
};

export const fresh = (cash = 1000000, discount = 60, at = Date.now()) => ({ v: 1, cash, discount, at, orders: [], divs: [] });

/** 存檔可能來自雲端或舊版，只留看得懂的 */
export function clean(s, m = TW, start = fresh()) {
  if (!s || typeof s !== 'object') return start;
  const out = { ...start, cash: num(s.cash, ...m.cash) ?? start.cash, at: num(s.at, 0, 1e15) ?? Date.now(), ...(m.id === 'tw' ? { discount: num(s.discount, 0, 100) ?? 60 } : {}) };
  const seen = new Set();
  for (const o of Array.isArray(s.orders) ? s.orders.slice(-LIMITS.orders) : []) {
    const qty = Math.floor(num(o?.qty, 0, 1e9) ?? 0);
    if (!o || seen.has(o.id) || !m.code.test(o.code) || !['buy', 'sell'].includes(o.side) || !TYPES[o.type] || !(qty > 0)) continue;
    if (o.type === 'limit' && !(num(o.limit, 0, 1e6) > 0)) continue;
    const done = o.st === 'done' && DAY.test(o.d) && num(o.px, 0, 1e6) > 0;
    seen.add(o.id);
    out.orders.push({ id: String(o.id).slice(0, 24), code: o.code, side: o.side, type: o.type, qty, ...(o.type === 'limit' ? { limit: o.limit } : {}), at: num(o.at, 0, 1e15) ?? out.at,
      st: done ? 'done' : ['cancel', 'miss'].includes(o.st) ? o.st : 'wait', ...(done ? { d: o.d, px: o.px, fee: num(o.fee, 0, 1e9) ?? 0, tax: num(o.tax, 0, 1e9) ?? 0 } : {}),
      ...(o.st === 'miss' && DAY.test(o.d) ? { d: o.d } : {}), ...(typeof o.note === 'string' ? { note: o.note.slice(0, 60) } : {}), ...(DAY.test(o.split) ? { split: o.split } : {}) });
  }
  for (const d of Array.isArray(s.divs) ? s.divs.slice(-1000) : []) if (d && m.code.test(d.code) && DAY.test(d.d)) out.divs.push({ code: d.code, d: d.d, qty: num(d.qty, 0, 1e9) ?? 0, cash: num(d.cash, 0, 1e12) ?? 0, shares: Math.floor(num(d.shares, 0, 1e9) ?? 0) });
  return out;
}

export const taxRate = code => (/^0[0-2]/.test(code) ? TAX_ETF : TAX);
export function costs(side, code, qty, px, discount) {
  const amt = qty * px;
  return { fee: discount === 0 ? 0 : Math.max(qty >= LOT ? 20 : 1, Math.floor(amt * FEE * discount / 100)), tax: side === 'sell' ? Math.floor(amt * taxRate(code)) : 0 };
}

function locked(bars, i, side) {
  const b = bars[i], prev = i ? (b.length > 6 && b[6] !== null ? b[4] - b[6] : bars[i - 1][4]) : null;
  if (!prev || b[2] !== b[3]) return false;
  return side === 'buy' ? b[4] >= prev * 1.09 : b[4] <= prev * 0.91;
}
function price(o, b) {
  if (o.type === 'open') return b[1];
  if (o.type === 'close') return b[4];
  if (o.side === 'buy') return b[3] <= o.limit ? Math.min(b[1], o.limit) : null;
  return b[2] >= o.limit ? Math.max(b[1], o.limit) : null;
}

// 同一天裡的先後：價格基準改變的結算、開盤、盤中限價、收盤
const stage = o => (o.id[0] === 'x' && o.note ? -1 : ['open', 'limit', 'close'].indexOf(o.type));

/** 逐日重播已成交的單和股利。visit(day, book) 在每天結束時呼叫。book: { cash, pos: Map(code → { qty, cost, since }), realized, wins, losses } */
function applyFill(book, o) {
  const p = book.pos.get(o.code) || { qty: 0, cost: 0, since: o.d };
  if (o.side === 'buy') {
    p.qty += o.qty; p.cost += o.qty * o.px + o.fee; book.cash -= o.qty * o.px + o.fee; book.pos.set(o.code, p);
  } else {
    const part = p.cost * o.qty / p.qty, got = o.qty * o.px - o.fee - o.tax;
    book.cash += got; o.pl = Math.round(got - part); o.plPct = part ? (got / part - 1) * 100 : 0;
    book.realized += got - part; if (got >= part) book.wins++; else book.losses++;
    p.qty -= o.qty; p.cost -= part;
    if (p.qty <= 0) book.pos.delete(o.code);
  }
}
function applyDiv(book, d) {
  const p = book.pos.get(d.code); book.cash += d.cash; book.dividends += d.cash;
  if (p) p.qty += d.shares;
}

/**
 * 把到最新資料為止該成交的單成交。docs: Map(code → 個股資料)；exdiv: [{ code, date, cash, stock }]。
 * 回傳 { state, book, curve: [[日期, 總資產]], changed, prices }。state 是新的物件，沒變化時 changed = 0。
 * m：哪個市場的規則。美股的價格只有最近幾天，所以以前成交的日子也要算進去，那些日子不畫在走勢上。
 */
export function settle(input, docs, exdiv = [], m = TW) {
  const s = structuredClone(input), start = m.dayOf(s.at), cutoff = m.cutoff;
  const priced = new Set([...docs.values()].flatMap(d => d.bars.map(b => b[0]))), held = new Set(s.orders.map(o => o.code)), splits = m.splits().filter(([c, d]) => held.has(c) && d > start).sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const days = [...new Set(m.id === 'tw' ? priced : [...priced, ...s.orders.filter(o => o.st === 'done').map(o => o.d), ...(priced.size ? splits.map(x => x[1]) : [])])].sort();
  const at = new Map([...docs].map(([c, d]) => [c, new Map(d.bars.map((b, i) => [b[0], i]))]));
  const breaks = m.id === 'tw' ? new Map([...docs].map(([c, d]) => [c, new Set(segmentStarts(d.bars).slice(1).map(i => d.bars[i][0]))])) : new Map();
  const events = new Map(); for (const e of exdiv) if (docs.has(e.code)) events.set(`${e.code} ${e.date}`, e);
  const doneOn = new Map(), divOn = new Map();
  for (const o of s.orders) if (o.st === 'done') doneOn.set(o.d, [...(doneOn.get(o.d) || []), o]);
  for (const d of s.divs) divOn.set(d.d, [...(divOn.get(d.d) || []), d]);
  const last = new Map(), book = { cash: s.cash, pos: new Map(), realized: 0, wins: 0, losses: 0, dividends: 0 }, curve = [];
  let changed = 0, n = 0;
  const worth = () => { let v = book.cash; for (const [c, p] of book.pos) v += p.qty * (last.get(c) ?? p.cost / p.qty); return v; };

  for (const day of days) {
    if (day < start) { for (const [c, i] of at) if (i.has(day)) last.set(c, docs.get(c).bars[i.get(day)][4]); continue; }
    // 0) 拆股（只有美股）：庫存、還在等的委託都換成新的股數和價格
    while (splits.length && splits[0][1] <= day) {
      const [code, d, f] = splits.shift(), p = book.pos.get(code);
      if (p) p.qty = m.floor(p.qty * f);
      if (last.has(code)) last.set(code, last.get(code) / f);
      for (const o of s.orders) if (o.st === 'wait' && o.code === code && m.dayOf(o.at) < d && !(o.split >= d)) { o.qty = Math.max(1, Math.floor(o.qty * f)); if (o.limit) o.limit = m.tick(o.limit / f); o.split = d; changed++; }
    }
    // 1) 除權息、價格基準改變
    for (const d of divOn.get(day) || []) applyDiv(book, d);
    for (const [code, p] of [...book.pos]) {
      const e = events.get(`${code} ${day}`), had = (divOn.get(day) || []).some(d => d.code === code);
      if (e && !had && (e.cash || e.stock) && at.get(code)?.has(day)) {
        const d = { code, d: day, qty: p.qty, cash: Math.floor(p.qty * (e.cash || 0)), shares: Math.floor(p.qty * Math.min(e.stock || 0, 5)) };
        s.divs.push(d); applyDiv(book, d); changed++;
      } else if (!e && !had && breaks.get(code)?.has(day) && !(doneOn.get(day) || []).some(o => o.code === code && o.note)) {
        const px = last.get(code), o = { id: `x${day}${code}`.slice(0, 24), code, side: 'sell', type: 'close', qty: p.qty, at: s.at, st: 'done', d: day, px, ...m.costs('sell', code, p.qty, px, s), note: '價格基準改變，用前一天收盤結算' };
        s.orders.push(o); applyFill(book, o); changed++;
      }
    }
    // 2) 以前就成交的；3) 今天新成交的。先賣後買，同方向照下單順序
    const old = (doneOn.get(day) || []).sort((a, b) => stage(a) - stage(b) || (a.side === b.side ? a.at - b.at : a.side === 'sell' ? -1 : 1));
    for (const o of old) if (o.side === 'buy' || (book.pos.get(o.code)?.qty || 0) >= o.qty) applyFill(book, o);
    const wait = s.orders.filter(o => o.st === 'wait').sort((a, b) => (a.side === b.side ? a.at - b.at : a.side === 'sell' ? -1 : 1));
    for (const phase of ['open', 'limit', 'close']) for (const o of wait) {
      if (o.type !== phase || o.st !== 'wait' || o.at >= cutoff(day, o.type) || day < o.split) continue;      // 拆股換算過的單，不能拿去跟拆股以前的價格比
      const i = at.get(o.code)?.get(day); if (i === undefined) continue;
      const bars = docs.get(o.code).bars, px = price(o, bars[i]);
      if (px === null || !(px > 0) || m.locked(bars, i, o.side)) continue;
      if (o.side === 'sell') {
        const have = book.pos.get(o.code)?.qty || 0;
        if (have <= 0) { o.st = 'miss'; o.d = day; o.note = '沒有庫存可以賣'; changed++; continue; }
        if (have < o.qty) { o.note = `庫存只剩 ${have} 股`; o.qty = have; }
      }
      const c = m.costs(o.side, o.code, o.qty, px, s);
      if (o.side === 'buy' && o.qty * px + c.fee > book.cash + 1e-6) { o.st = 'miss'; o.d = day; o.note = '現金不夠'; changed++; continue; }
      Object.assign(o, { st: 'done', d: day, px: m.tick(px), ...c }); applyFill(book, o); changed++;
    }
    for (const [c, i] of at) if (i.has(day)) last.set(c, docs.get(c).bars[i.get(day)][4]);
    if (priced.has(day)) { curve.push([day, m.id === 'tw' ? Math.round(worth()) : m.tick(worth())]); n++; }
  }
  return { state: s, book, curve, changed, prices: last, equity: worth(), days: n };
}

/** 下單前檢查，回傳乾淨的委託單；不能下就丟錯 */
export function makeOrder(s, book, o, known) {
  const qty = Math.floor(Number(o.qty)), limit = Number(o.limit);
  if (!known.has(o.code)) throw new Error('找不到這個股票代號');
  if (!(qty > 0)) throw new Error('請填股數');
  if (qty > 1e8) throw new Error('股數太大了');
  if (o.type === 'limit' && !(limit > 0)) throw new Error('請填限價');
  if (s.orders.length >= LIMITS.orders) throw new Error(`最多記 ${LIMITS.orders} 筆，請先匯出紀錄再重新開始`);
  const wait = s.orders.filter(x => x.st === 'wait');
  if (wait.length >= LIMITS.waiting) throw new Error(`最多同時等 ${LIMITS.waiting} 筆委託`);
  if (o.side === 'sell') {
    const free = (book.pos.get(o.code)?.qty || 0) - wait.filter(x => x.code === o.code && x.side === 'sell').reduce((a, x) => a + x.qty, 0);
    if (qty > free) throw new Error(free > 0 ? `可以賣的只有 ${free.toLocaleString()} 股` : '手上沒有這檔可以賣');
  }
  const at = o.at ?? Date.now();
  return { id: `p${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, code: o.code, side: o.side === 'sell' ? 'sell' : 'buy', type: TYPES[o.type] ? o.type : 'open', qty, ...(o.type === 'limit' ? { limit } : {}), at, st: 'wait' };
}

export function drawdown(curve) {
  let top = -Infinity, dd = 0;
  for (const [, v] of curve) { top = Math.max(top, v); dd = Math.min(dd, v / top - 1); }
  return dd * 100;
}
