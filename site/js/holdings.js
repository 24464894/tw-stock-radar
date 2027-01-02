// 我的持股的計算：把自己記的買賣，加上除權息、減資、分割，算出成本、損益、股利、報酬率，和同樣的錢買 0050 比。
// 不碰畫面、不存檔、不連線，方便測試。存檔和查資料在 holdingsBook.js，畫面在 ui/holdingsView.js。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 成本用平均成本法，買進手續費算進成本，賣出時扣手續費和證交稅。
//   * 同一天先算除權息，再算買進，最後算賣出。除權息當天才買的沒有股利。
//   * 現金股利在除息日就算進來，沒有扣匯費和二代健保補充保費；股票股利不增加成本，不滿一股的捨去。
//   * 退還現金的減資，退回來的錢從成本扣掉，不算賺到。
//   * 使用者在同一天自己記了「股利調整」，就用使用者的，不用查到的。
//   * 賣出的股數比算得到的庫存多，多的部分不算損益，並且提醒。
//   * 報酬率 = 總損益 ÷ 投入本金最多的時候（買進的錢減掉賣出收回的錢，每天收盤後看一次，取最高）。
//   * 美股用美元記，另外照買賣和除息當天的匯率換成台幣，跟台股加在一起。算法在 holdingsUs.js。
//   * 跟 0050 比：每買一筆，就假裝同一天用同樣的錢買 0050；賣掉幾成，0050 也賣掉幾成。兩邊都算費用、稅和股利。
import { costs as paperCosts, FEE, TAX, TAX_ETF } from './paper.js';
import { isUs, US_CODE } from './stockPages.js';
import { refPrice } from './overview.js';

export const BENCH = '0050';
export const KINDS = { b: '買進', s: '賣出', i: '期初庫存', a: '股利調整' };
export const LIMIT_ROWS = 1000;
export const DIV_SINCE = '2003-05-01', CUT_SINCE = '2011-01-01';      // FinMind 的除權息、減資各從這天起才有
const CODE = /^[0-9A-Z]{4,8}$/, DAY = /^(19|20)\d\d-\d\d-\d\d$/;
const EPS = 1e-6, r2 = v => Math.round(v * 100) / 100;
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export const isDay = d => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export const isWeekend = d => new Date(`${d}T00:00:00Z`).getUTCDay() % 6 === 0;
const byDay = (a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0);

// ---------- 紀錄 ----------
// 記憶體裡的一筆：{ d 日期, code, k 類別, qty 股數, px 成交價, fee, tax }。美股的金額是美元，股數可以有小數，使用者自己填匯率時多一個 fx。
// 股利調整的 qty 是增減的股數，px 是總共收到的現金。存檔時壓成陣列，1000 筆才放得進一份文件。
// 存檔時台股放 rows、美股放 us：台股的格式從來沒變過，以前存的照樣讀得到。
// look：使用者同意用持股的代號去查股利和歷史股價。
export const fresh = () => ({ discount: 60, look: false, rows: [] });
const pack = r => [r.d, r.code, r.k, r.qty, r.px, r.fee, r.tax, ...(r.fx ? [r.fx] : [])];
export function dump(s) {
  const us = s.rows.filter(r => isUs(r.code));
  return { v: 1, discount: s.discount, look: s.look, rows: s.rows.filter(r => !isUs(r.code)).map(pack), ...(us.length && { us: us.map(pack) }) };
}

/** 檢查一筆，回傳乾淨的；有問題就丟錯。today 之後的不收 */
export function makeRow(x, today = '9999-12-31') {
  const k = x.k, code = String(x.code ?? '').trim().toUpperCase(), d = String(x.d ?? ''), n = v => (v === '' || v === null || v === undefined ? 0 : Number(v));
  if (!KINDS[k]) throw new Error('請選買進或賣出');
  if (!isDay(d)) throw new Error('請填日期');
  if (d > today) throw new Error('日期不能是以後');
  const us = isUs(code);
  if (!(us ? US_CODE : CODE).test(code)) throw new Error('請填股票代號');
  const qty = us ? Math.round(n(x.qty) * 1e6) / 1e6 : n(x.qty), px = n(x.px), fee = n(x.fee), tax = n(x.tax);
  if (!us && !Number.isInteger(qty)) throw new Error('股數要是整數');
  const fx = us && x.fx !== '' && x.fx !== null && x.fx !== undefined ? num(Number(x.fx), 10, 100) : undefined;
  if (fx === null) throw new Error('匯率是 1 美元換多少台幣，請再看一次');
  const more = fx ? { fx: Math.round(fx * 1e4) / 1e4 } : {};
  if (k === 'a') {
    if (num(qty, -1e9, 1e9) === null || num(px, 0, 1e12) === null) throw new Error('數字太大，或不是數字');
    return { d, code, k, qty, px: r2(px), fee: 0, tax: 0, ...more };
  }
  if (!(qty > 0)) throw new Error('請填股數');
  if (!(px > 0) && k !== 'i') throw new Error('請填成交價');
  if (num(qty, us ? 1e-6 : 1, 1e9) === null || num(px, 0, 1e6) === null) throw new Error('數字太大，或不是數字');
  if (num(fee, 0, 1e9) === null || num(tax, 0, 1e9) === null) throw new Error('手續費和稅不能是負的');
  return { d, code, k, qty, px: Math.round(px * 1e4) / 1e4, fee: r2(fee), tax: k === 's' ? r2(tax) : 0, ...more };
}
/** 存檔可能來自雲端、舊版或別人給的檔案，只留看得懂的，照日期排 */
export function clean(s) {
  const out = fresh();
  if (!s || typeof s !== 'object') return out;
  out.discount = num(s.discount, 0, 100) ?? 60; out.look = s.look === true;
  for (const r of [s.rows, s.us].flatMap(l => (Array.isArray(l) ? l : []))) {
    if (!Array.isArray(r) || out.rows.length >= LIMIT_ROWS) continue;
    const [d, code, k, qty, px, fee, tax, fx] = r;
    try { out.rows.push(makeRow({ d, code, k, qty, px, fee, tax, fx })); } catch { /* 看不懂的不要 */ }
  }
  out.rows.sort(byDay);
  return out;
}
export const same = (a, b) => JSON.stringify(pack(a)) === JSON.stringify(pack(b));
/** 兩份紀錄合在一起。完全一樣的只留一份；同一份裡本來就有兩筆一樣的，就留兩筆。回傳 { rows, added } */
export function union(a, b) {
  const have = new Map(), rows = [...a]; let added = 0;
  for (const r of a) { const k = JSON.stringify(pack(r)); have.set(k, (have.get(k) || 0) + 1); }
  for (const r of b) { const k = JSON.stringify(pack(r)), n = have.get(k) || 0; if (n > 0) have.set(k, n - 1); else { rows.push(r); added++; } }
  return { rows: rows.sort(byDay), added };
}

// ---------- 費用 ----------
/** 賣出的證交稅率。債券 ETF 停徵到 2036 年底，主動式債券 ETF 從 2027 年起；不動產投資信託免徵 */
export function taxRate(code, day) {
  if (/^01\d{3}T$/.test(code) || /^00\d+B$/.test(code) || (/^00\d+D$/.test(code) && day >= '2027-01-01')) return 0;
  return /^0[0-2]/.test(code) ? TAX_ETF : TAX;
}
export function costs(k, code, qty, px, discount, day) {
  if (isUs(code)) return { fee: 0, tax: 0 };      // 每家券商差很多，沒辦法幫忙估
  return { fee: k === 'b' || k === 's' ? paperCosts('buy', code, qty, px, discount).fee : 0, tax: k === 's' ? Math.floor(qty * px * taxRate(code, day) + EPS) : 0 };
}

// ---------- 除權息、減資、分割 ----------
const near = (a, b, tol) => Math.abs(a / b - 1) <= tol;
const daysBetween = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
/**
 * FinMind 的原始紀錄 (longHistory.getHold) → [{ d, kind, cash 每股現金, stock 每股配幾股, mult 股數變幾倍, back 每股退回現金, guess }]。
 * 日期以「除權息結果」為準（颱風順延會改），金額以股利公告為準；公告查不到才用參考價反推，guess = true。
 */
export function toEvents(rec) {
  const out = [];
  const pays = rec.pay.flatMap(([cashDay, cash, stockDay, stock, rights]) => [cash > 0 && cashDay ? { d: cashDay, cash } : null, stock > 0 && stockDay ? { d: stockDay, stock } : null, rights > 0 && (stockDay || cashDay) ? { d: stockDay || cashDay, rights } : null].filter(Boolean));
  const used = new Set();
  const seen = new Set();
  for (const [d, before, after, value, kind] of rec.res) {
    if (seen.has(d)) continue; seen.add(d);
    const what = kind.replace('除', '');                      // 上市寫「權息」，上櫃寫「除權息」
    // 同一天的優先，沒有才找前後 7 天（順延）
    const match = key => { const l = pays.filter(p => p[key] && !used.has(p) && daysBetween(p.d, d) <= 7), exact = l.filter(p => p.d === d); const got = exact.length ? exact : l.slice(0, 1); got.forEach(p => used.add(p)); return got.reduce((a, p) => a + p[key], 0); };
    const cash = what.includes('息') ? match('cash') : 0, stock = what.includes('權') ? match('stock') : 0, rights = what.includes('權') ? match('rights') : 0;
    const ev = { d, kind: 'div', cash, stock: stock / 10, mult: 1, back: 0 };
    if (rights) ev.rights = true;
    if (what === '息' && !cash) { ev.cash = value; }                                      // 只有息，參考價差就是股利
    else if (what === '權' && !stock && !rights) { ev.stock = before / after - 1; ev.guess = true; }
    else if (what === '權息' && !cash && !stock) { ev.cash = value; ev.whole = true; }    // 公告從 2005 年才有，更早的分不出現金和股票，先整筆當現金
    else if (stock && !rights && d >= '2010-01-01') {                                     // 面額不是 10 元的公司，用參考價換算
      const real = (before - cash) / after - 1;
      if (Math.abs(real - ev.stock) > 0.03 && real > 0) { ev.stock = real; ev.guess = true; }
    }
    if (ev.cash || ev.stock || ev.rights) out.push(ev);
  }
  // 有公告、沒有登記結果的：剛除息還沒登記，或上櫃在 2008 年以前沒有登記，照公告算；夾在中間的也照公告算，但標成不確定
  const first = rec.res[0]?.[0] ?? '9999', last = rec.res.at(-1)?.[0] ?? '', extra = new Map();
  for (const p of pays) if (!used.has(p) && !p.rights) {
    const e = extra.get(p.d) || { d: p.d, kind: 'div', cash: 0, stock: 0, mult: 1, back: 0, ...(p.d > last || p.d < first ? {} : { guess: true }) };
    e.cash += p.cash || 0; e.stock += (p.stock || 0) / 10; extra.set(p.d, e);
  }
  out.push(...extra.values());
  for (const [d, before, after, refund] of rec.cut) {
    if (refund && Math.abs(after - 10) > 0.15 && (after - before) / (after - 10) > 0 && (after - before) / (after - 10) < 1) {      // 參考價 = (收盤 − 10x) ÷ (1 − x)，面額 10 元，解出減資比例 x
      const at = a => (a - before) / (a - 10), lo = Math.min(at(after - 0.005), at(after + 0.005)), hi = Math.max(at(after - 0.005), at(after + 0.005)), round = Math.round(at(after) * 100) / 100;
      const x = round >= lo && round <= hi ? round : at(after);
      out.push({ d, kind: 'cut', cash: 0, stock: 0, mult: 1 - x, back: 10 * x, guess: true });
    } else if (before / after < 1) out.push({ d, kind: 'cut', cash: 0, stock: 0, mult: before / after, back: 0, guess: true });
  }
  for (const [d, before, after] of rec.split) {
    if (out.some(e => e.kind === 'split' && e.d === d)) continue;     // 分割和變更面額會登記兩次
    const m = before / after, whole = m >= 1 ? Math.round(m) : 1 / Math.round(1 / m);
    out.push({ d, kind: 'split', cash: 0, stock: 0, mult: near(m, whole, 0.01) ? whole : m, back: 0, ...(near(m, whole, 0.01) ? {} : { guess: true }) });
  }
  return out.sort(byDay);
}
/** 本站自己的除權息預告（到 upto 為止的才算發生）→ 同樣的格式 */
export const ownEvents = (exdiv, code, upto) => exdiv.filter(e => e.code === code && e.date <= upto && (e.cash || e.stock)).map(e => ({ d: e.date, kind: 'div', cash: e.cash || 0, stock: e.stock || 0, mult: 1, back: 0, own: true })).sort(byDay);
/** 兩邊合起來。own：本站自己的政府開放資料也有，可以匯出。前後 7 天內查到的已經有除權息，就是同一次 */
export const joinEvents = (long, own) => [...long.map(e => (e.kind === 'div' && own.some(o => daysBetween(e.d, o.d) <= 7) ? { ...e, own: true } : e)), ...own.filter(o => !long.some(e => e.kind === 'div' && daysBetween(e.d, o.d) <= 7))].sort(byDay);

// ---------- 重播一檔 ----------
const ORDER = { a: 0, i: 1, b: 1, s: 2 };
const DUST = 1e-7;      // 美股可以買 0.1 股，加加減減會剩下很小的誤差
/**
 * rows: 這一檔的紀錄，每筆多帶 i（在整份裡的位置）；events: 除權息等。exact：金額和股數都不捨去小數（美股）。
 * 回傳 { qty, cost, realized, divs, fees, first, short, init, log, steps }。
 * steps 是每個有變化的日子結束時的狀態，畫走勢用；flows 是現金流（付出去是負的）。
 */
export function replay(rows, events = [], { exact = false } = {}) {
  const floor = exact ? v => v : v => Math.floor(v + EPS);
  const mine = new Set(rows.filter(r => r.k === 'a').map(r => r.d));
  const line = [...rows.map(r => ({ d: r.d, o: ORDER[r.k], r })), ...events.filter(e => !mine.has(e.d)).map(e => ({ d: e.d, o: 0, e }))].sort((a, b) => byDay(a, b) || a.o - b.o);
  const p = { qty: 0, cost: 0, realized: 0, divs: 0, fees: 0, first: rows[0]?.d ?? null, short: 0, init: rows.some(r => r.k === 'i'), log: [], steps: [], flows: [], sells: [], open: new Map() };
  const mark = d => { const s = { d, qty: p.qty, cost: p.cost, gain: p.realized + p.divs }; if (p.steps.at(-1)?.d === d) p.steps[p.steps.length - 1] = s; else p.steps.push(s); };
  for (const { d, r, e } of line) {
    if (e) {
      if (p.qty <= 0) continue;
      const cash = floor(p.qty * e.cash), back = floor(p.qty * e.back), next = floor(p.qty * e.mult * (1 + e.stock)), shares = next - p.qty;
      if (!cash && !back && !shares && !e.rights) continue;
      const cut = Math.min(back, p.cost);
      p.cost -= cut; p.realized += back - cut; p.divs += cash; p.qty = next;
      if (cash + back) p.flows.push([d, cash + back, 'e']);
      p.log.push({ d, e, cash, back, shares });
    } else if (r.k === 'a') {
      const shares = Math.max(-p.qty, r.qty);
      p.divs += r.px; p.qty += shares; if (r.px) p.flows.push([d, r.px, 'e']);
      p.log.push({ d, r, cash: r.px, back: 0, shares });
    } else if (r.k === 's') {
      const have = Math.abs(p.qty - r.qty) < DUST ? r.qty : Math.min(p.qty, r.qty), share = have / r.qty, part = p.qty ? p.cost * Math.min(1, have / p.qty) : 0, got = (r.qty * r.px - r.fee - r.tax) * share, pl = got - part;
      const l = { d, r, pl: have ? pl : null, plPct: have && part ? (got / part - 1) * 100 : null, short: r.qty - have };
      p.short += r.qty - have; p.fees += (r.fee + r.tax) * share;
      if (have) { p.sells.push({ d, part: Math.min(1, have / p.qty) }); p.flows.push([d, got, 't']); p.realized += pl; p.qty -= have; if (Math.abs(p.qty) < DUST) p.qty = 0; p.cost = p.qty ? p.cost - part : 0; }
      p.log.push(l);
    } else {
      const paid = r.qty * r.px + r.fee;
      p.qty += r.qty; p.cost += paid; p.fees += r.fee; p.flows.push([d, -paid, 't']); p.log.push({ d, r });
    }
    mark(d);
  }
  return p;
}

// ---------- 報酬率 ----------
/** 投入本金最多的時候。flows: [日期, 金額, 't' 買賣 | 'e' 股利]，只看買賣 */
export function peakCapital(flows) {
  const day = new Map(), buy = new Map();
  for (const [d, v, t] of flows) if (t === 't') { day.set(d, (day.get(d) || 0) - v); if (v < 0) buy.set(d, (buy.get(d) || 0) - v); }
  let net = 0, top = 0;
  for (const d of [...day.keys()].sort()) { net += day.get(d); top = Math.max(top, net); }
  return top > 1 ? top : Math.max(0, ...buy.values());        // 全部都是當沖，每天收盤都沒有庫存
}
/** 年化報酬率 %（內部報酬率）。不到一年、或算不出來是 null */
export function annual(flows, value, end) {
  if (!flows.length) return null;
  const t0 = flows.reduce((a, f) => (f[0] < a ? f[0] : a), end), yr = d => (Date.parse(d) - Date.parse(t0)) / 864e5 / 365;
  if (yr(end) < 1) return null;
  const all = [...flows.map(([d, v]) => [yr(d), v]), [yr(end), value]], f = r => all.reduce((a, [t, v]) => a + v / (1 + r) ** t, 0);
  let lo = -0.99, hi = 1; while (f(hi) > 0 && hi < 1e4) hi *= 2;
  if (!(f(lo) > 0) || !(f(hi) < 0)) return null;
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; }
  return ((lo + hi) / 2) * 100;
}

/** 收盤價數列 [[日期, 收盤]] → 查「那天或之前最近一天」的收盤 */
export function priceAt(px) {
  return d => { let lo = 0, hi = px.length - 1, at = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (px[m][0] <= d) { at = m; lo = m + 1; } else hi = m - 1; } return at < 0 ? null : px[at][1]; };
}
/** 同樣的錢買 0050：照這一檔每次買賣的日子和金額，換成 0050 的股數（可以有小數）。買的時候還沒有 0050 就回傳 null */
export function shadow(p, close, events, discount) {
  const fee = FEE * discount / 100, sells = [...p.sells];
  const line = [...events.map(e => ({ d: e.d, o: 0, e })), ...p.flows.filter(f => f[2] === 't').map(([d, v]) => ({ d, o: v < 0 ? 1 : 2, v }))].sort((a, b) => byDay(a, b) || a.o - b.o);
  let b = 0, cash = 0; const flows = [], steps = [];
  for (const { d, e, v } of line) {
    if (e) { if (!b) continue; const got = b * (e.cash + e.back); b *= e.mult * (1 + e.stock); cash += got; if (got) flows.push([d, got, 'e']); }
    else {
      const px = close(d); if (!px) return null;
      if (v < 0) { b += -v / (px * (1 + fee)); cash += v; flows.push([d, v, 't']); }
      else { const out = b * sells.shift().part, got = out * px * (1 - fee - TAX_ETF); b -= out; cash += got; flows.push([d, got, 't']); }
    }
    if (steps.at(-1)?.d === d) steps.pop();
    steps.push({ d, b, cash });
  }
  return { b, cash, flows, steps };
}

// ---------- 全部合起來 ----------
/**
 * state: 紀錄；byCode: 快照 (Map)；day: 快照的日期；exdiv: 本站的除權息預告；
 * long: Map(代號 → getHold 的結果)，沒打開完整歷史就是空的；us: 美股每一檔算好的結果 (holdingsUs.js)，金額已經換成台幣。
 */
export function summarize(state, { byCode, day, exdiv = [], long = new Map(), us = [] }) {
  const by = new Map(), upto = day;
  state.rows.forEach((r, i) => isUs(r.code) || by.set(r.code, [...(by.get(r.code) || []), { ...r, i }]));
  const evOf = code => joinEvents(long.has(code) ? toEvents(long.get(code)).filter(e => e.d <= upto) : [], ownEvents(exdiv, code, upto));
  const stocks = [...by].map(([code, rows]) => {
    const p = replay(rows, evOf(code)), x = byCode.get(code), price = x?.close ?? null, mv = p.qty ? (price === null ? null : p.qty * price) : 0;
    const float = p.qty ? (mv === null ? null : mv - p.cost) : 0;
    return { ...p, code, name: x?.name ?? '', price, mv, float, floatPct: float !== null && p.cost > 0 ? float / p.cost * 100 : null, total: float === null ? null : float + p.realized + p.divs, stale: Boolean(x && x.date < day), today: todayPl(p, x, day) };
  }).concat(us);
  const held = stocks.filter(s => s.qty > 0).sort((a, b) => (b.mv ?? -1) - (a.mv ?? -1)), gone = stocks.filter(s => s.qty <= 0);
  const sum = (l, k) => l.reduce((a, s) => a + (s[k] ?? 0), 0), priced = held.filter(s => s.mv !== null), known = stocks.filter(s => s.total !== null);
  const mv = sum(priced, 'mv'), cost = sum(priced, 'cost'), total = sum(known, 'total'), base = peakCapital(known.flatMap(s => s.flows)), prev = priced.reduce((a, s) => a + (s.today === null ? 0 : s.mv - s.today), 0), move = sum(priced, 'today');
  for (const s of held) s.weight = s.mv !== null && mv ? s.mv / mv * 100 : null;
  return {
    held, gone: gone.sort((a, b) => (a.log.at(-1)?.d < b.log.at(-1)?.d ? 1 : -1)), mv, cost, float: mv - cost, floatPct: cost > 0 ? (mv - cost) / cost * 100 : null,
    realized: sum(known, 'realized'), divs: sum(known, 'divs'), fees: sum(stocks, 'fees'), total, base, ret: base ? total / base * 100 : null, today: priced.some(s => s.today !== null) ? move : null, todayPct: prev > 0 ? move / prev * 100 : null,
    log: stocks.flatMap(s => (s.usd ?? s).log.map(l => ({ ...l, code: s.code }))).sort((a, b) => byDay(b, a) || (b.r?.i ?? -1) - (a.r?.i ?? -1)),
    byYear: divYears(stocks), coming: coming(held, exdiv, day), gaps: gaps(stocks, { exdiv, long, day }), versus: long.size ? versus(state, stocks, { byCode, day, long, evOf }) : null,
  };
}

/** 某一檔的當天賺賠。x: { date, close, chg_pct }。昨天就有的看漲跌，今天才買賣的看成交價。before：昨天的價格怎麼算，台股要照升降單位，美股不用。那天沒交易或官方沒有漲跌就是 null */
export function todayPl(p, x, day, before = refPrice) {
  if (!x || x.date !== day || !p.qty || x.chg_pct === null || x.chg_pct === undefined) return null;
  const prev = before(x); let start = p.qty, flow = 0;
  for (const l of p.log) if (l.d === day && l.r && l.r.k !== 'a') { const sell = l.r.k === 's', q = sell ? l.r.qty - l.short : l.r.qty; start += sell ? q : -q; flow += (sell ? 1 : -1) * q * l.r.px; }
  return p.qty * x.close - start * prev + flow;
}
function divYears(stocks) {
  const m = new Map();
  for (const s of stocks) for (const l of s.log) if (l.cash) m.set(l.d.slice(0, 4), (m.get(l.d.slice(0, 4)) || 0) + l.cash);
  const ys = [...m.keys()].map(Number); if (!ys.length) return [];
  const lo = Math.min(...ys), hi = Math.max(...ys);
  return Array.from({ length: hi - lo + 1 }, (_, i) => [lo + i, m.get(String(lo + i)) || 0]);
}
/** 手上的股票接下來的除權息 */
const coming = (held, exdiv, day) => held.flatMap(s => exdiv.filter(e => e.code === s.code && e.date > day).map(e => ({ code: s.code, d: e.date, per: e.cash, stock: e.stock, cash: e.cash ? Math.floor(s.qty * e.cash + EPS) : null, shares: e.stock ? Math.floor(s.qty * e.stock + EPS) : null }))).sort(byDay);

/** 沒算到、或不確定的地方。每一項：{ k 種類, codes, since } */
function gaps(all, { exdiv, long, day }) {
  const stocks = all.filter(s => !s.usd), us = all.filter(s => s.usd);
  const own = exdiv.reduce((a, e) => (e.date < a ? e.date : a), day), out = [], add = (k, l, more = {}) => { if (l.length) out.push({ k, codes: l.map(s => s.code), ...more }); };
  add('short', all.filter(s => s.short > 0));
  add('price', all.filter(s => (s.usd ?? s).mv === null));
  add('fx', us.filter(s => s.nofx));
  add('usLong', us.filter(s => !s.checked && s.first < (s.usd.date ?? '')));
  add('usDiv', us.filter(s => s.checked && !s.divOk));
  add('usSplit', us.filter(s => s.split));
  add('usOff', us.filter(s => s.off));
  add('long', stocks.filter(s => !long.has(s.code) && s.first < own), { since: own });
  add('div', stocks.filter(s => long.has(s.code) && s.first < DIV_SINCE));
  add('cut', stocks.filter(s => long.has(s.code) && s.first >= DIV_SINCE && s.first < CUT_SINCE));
  add('whole', stocks.filter(s => s.log.some(l => l.e?.whole)));
  add('guess', stocks.filter(s => s.log.some(l => l.e?.guess)));
  add('rights', stocks.filter(s => s.log.some(l => l.e?.rights)));
  return out;
}

/** 跟同樣的錢買 0050 比。只放得進比較的：不是期初庫存、沒有多賣、查得到完整歷史和現價 */
function versus(state, stocks, { byCode, day, long, evOf }) {
  const bench = long.get(BENCH), now = byCode.get(BENCH); if (!bench?.px.length || !now) return null;
  const withNow = (px, x) => (x && x.date === day && !(px.at(-1)?.[0] >= day) ? [...px, [day, x.close]] : px);
  const bpx = withNow(bench.px, now), close = priceAt(bpx), bev = evOf(BENCH), use = [], left = [];
  for (const s of stocks) {
    const why = s.init ? 'init' : s.short ? 'short' : s.total === null || !long.has(s.code) ? 'data' : !s.flows.some(f => f[2] === 't') ? 'none' : null;
    if (why) { if (why !== 'none') left.push({ code: s.code, why }); continue; }
    const b = shadow(s, close, bev, state.discount); if (!b) { left.push({ code: s.code, why: 'old' }); continue; }
    use.push({ s, b });
  }
  if (!use.length) return { use: 0, left };
  const flows = use.flatMap(u => u.s.flows), bflows = use.flatMap(u => u.b.flows), base = peakCapital(flows), end = bpx.at(-1)[0];
  const pl = use.reduce((a, u) => a + u.s.total, 0), value = use.reduce((a, u) => a + u.s.mv, 0), bvalue = use.reduce((a, u) => a + u.b.b * now.close, 0), bpl = bvalue + use.reduce((a, u) => a + u.b.cash, 0);
  const from = flows.reduce((a, f) => (f[0] < a ? f[0] : a), day), days = bpx.map(r => r[0]).filter(d => d >= from);
  const mine = days.map(() => 0), other = days.map(() => 0);
  for (const { s, b } of use) {
    const px = s.usd ? s.px : withNow(long.get(s.code).px, byCode.get(s.code)), ev = new Map(s.usd ? [] : evOf(s.code).map(e => [e.d, e]));
    walk(days, s.steps, px, ev, (i, st, c) => { mine[i] += (st.qty ? st.qty * (c ?? st.cost / st.qty) : 0) - st.cost + st.gain; });
    walk(days, b.steps, bpx, new Map(), (i, st, c) => { other[i] += st.b * c + st.cash; });
  }
  return { use: use.length, left, from, end, base, days, mine, other,
    me: { pl, ret: pl / base * 100, year: annual(flows, value, end) }, bench: { pl: bpl, ret: bpl / base * 100, year: annual(bflows, bvalue, end) } };
}
/** 每一天叫一次 fn(第幾天, 當天結束的狀態, 收盤)。那天沒成交用前一次的收盤，遇到除權息先換算 */
function walk(days, steps, px, ev, fn) {
  let i = 0, j = 0, st = null, c = null;
  days.forEach((d, n) => {
    while (j < steps.length && steps[j].d <= d) st = steps[j++];
    let hit = false; while (i < px.length && px[i][0] <= d) { c = px[i][1]; hit = px[i][0] === d; i++; }
    const e = ev.get(d); if (e && !hit && c !== null) c = (c - e.cash - e.back) / (e.mult * (1 + e.stock));
    if (st) fn(n, st, c);
  });
}

// ---------- 匯出、匯入 ----------
const HEAD = ['日期', '代號', '名稱', '內容', '股數', '成交價', '手續費', '交易稅', '現金', '損益'], HEAD_US = ['幣別', '匯率'];
const EV_NAME = { div: '除權息（自動）', cut: '減資（自動）', split: '分割（自動）' };
/** 只有從 FinMind 查來的除權息不放進檔案：FinMind 不准提供資料下載 */
const mayExport = l => !l.e || l.e.own;
export const leftOut = sum => sum.log.filter(l => !mayExport(l)).length;
/** names: 代號 → 名稱。有美股才多「幣別」和「匯率」兩欄 */
export function csvRows(sum, names) {
  const list = sum.log.filter(mayExport).reverse(), us = list.some(l => isUs(l.code));
  return [[...HEAD, ...(us ? HEAD_US : [])], ...list.map(l => {
    const name = names(l.code), tail = us ? [isUs(l.code) ? 'USD' : 'TWD', l.r?.fx ?? null] : [], pl = v => (isUs(l.code) ? r2(v) : Math.round(v));
    if (l.e) return [l.d, l.code, name, EV_NAME[l.e.kind], l.shares || null, null, null, null, l.cash + l.back || null, null, ...tail];
    if (l.r.k === 'a') return [l.d, l.code, name, KINDS.a, l.r.qty, null, null, null, l.r.px, null, ...tail];
    return [l.d, l.code, name, KINDS[l.r.k], l.r.qty, l.r.px, l.r.fee, l.r.tax, null, l.pl === null || l.pl === undefined ? null : pl(l.pl), ...tail];
  })];
}

export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^\ufeff/, '');
  const tab = !text.split('\n', 1)[0].includes(',') && text.includes('\t');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === (tab ? '\t' : ',')) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim().replace(/^'/, ''))).filter(r => r.some(Boolean));
}
// 中文版和英文版匯出的檔案，兩邊都能匯入
const COLS = { d: /^((成交|交易|買賣)?日期?|(trade|transaction)?date)$/i, code: /^((股票|證券|商品)?(代號|代碼)|(stock)?code|symbol|ticker)$/i, k: /^(內容|買賣|買賣別|類別|交易類別|交易別|action|side|type)$/i, qty: /^((成交|交易)?(股數|數量)|shares|quantity|qty)$/i, px: /^((成交|交易)?(價|價格|單價|均價)|(fill)?price)$/i, fee: /^(手續費|commission|fees?)$/i, tax: /^(證?交易?稅|證券交易稅|稅|(transaction)?tax)$/i, cash: /^(現金|cash)$/i, fx: /^(匯率|(exchange|fx)rate)$/i };
function readDay(s) {
  const m = s.match(/^(\d{2,4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?/) || s.match(/^(\d{4}|\d{3})(\d\d)(\d\d)$/); if (!m) return null;
  const y = Number(m[1]), d = `${y < 1911 ? y + 1911 : y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;     // 民國年
  return isDay(d) ? d : null;
}
function readKind(s) {
  if (/自動|\(auto\)/i.test(s)) return 'auto';
  if (/券|借/.test(s)) return null;                    // 融券、借券賣出不是賣掉庫存
  if (/^(期初庫存|opening position)$/i.test(s)) return 'i';
  if (/^(股利調整|dividend adjustment)$/i.test(s)) return 'a';
  return /買|^b/i.test(s) ? 'b' : /賣|^s/i.test(s) ? 's' : null;
}
/** 看得懂的變成紀錄。Excel 會把 0050 變成 50，用已知的代號補回來。回傳 { rows, bad: [[第幾行, 原因]], auto } */
export function importRows(text, { known, discount, today }) {
  const table = parseCSV(text), at = table.slice(0, 20).findIndex(r => r.some(c => COLS.d.test(c)) && r.some(c => COLS.code.test(c)));
  if (at < 0) throw new Error('找不到「日期」和「代號」這兩個欄位的標題');
  const col = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, table[at].findIndex(c => re.test(c.replace(/\s|（.*|\(.*/g, '')))]));
  const need = [['k', '買賣'], ['qty', '股數'], ['px', '成交價']].filter(([k]) => col[k] < 0); if (need.length) throw new Error(`少了這些欄位：${need.map(x => x[1]).join('、')}`);
  const out = { rows: [], bad: [], auto: 0 };
  table.slice(at + 1).forEach((r, n) => {
    const get = k => (col[k] < 0 ? '' : r[col[k]] ?? ''), val = k => { const s = get(k).replace(/[,$\s元股]/g, ''); return s === '' ? null : Number(s); };
    const k = readKind(get('k')), d = readDay(get('d')); let code = get('code').toUpperCase().replace(/\s.*$/, '');
    if (k === 'auto') { out.auto++; return; }
    if (/^\d{2,4}[A-Z]?$/.test(code) && !known(code)) code = [4, 5, 6].map(w => code.padStart(w, '0')).find(known) ?? code.padStart(4, '0');
    try {
      if (!k) throw new Error(`看不懂「${get('k').slice(0, 10)}」`);
      if (!d) throw new Error('日期看不懂');
      const qty = val('qty') ?? 0, px = k === 'a' ? val('cash') ?? 0 : val('px'), auto = costs(k, code, Math.abs(qty), px, discount, d);
      out.rows.push(makeRow({ d, code, k, qty: k === 'a' ? qty : Math.abs(qty), px, fee: val('fee') ?? auto.fee, tax: val('tax') ?? auto.tax, fx: val('fx') ?? undefined }, today));
    } catch (err) { out.bad.push([at + n + 2, err.message]); }
  });
  return out;
}
