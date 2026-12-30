// 交流區的計算：把「我的持股」、「模擬交易」或自己填的一筆，整理成可以公開的一張單。不碰畫面、不連線，方便測試。
// 讀寫在 communityApi.js，畫面在 ui/communityView.js。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 報酬率是價差：買進手續費算進成本，賣出再扣手續費和證交稅；不含現金股利。還持有的，用最新收盤價算。
//   * 只用本站自己的開放資料算。使用者用 FinMind token 查來的只能給他自己看，不能變成公開的數字，
//     所以以前的配股、分割可能沒算到，這種會標 rough，貼出前提醒他。
//   * 成交價和股數要作者自己勾才會送出去。沒勾的不會離開這台裝置。
import * as H from './holdings.js';
import { segmentStarts } from './indicators.js';

export const SOURCES = ['holdings', 'paper', 'manual'];
export const BODY_MAX = 500, COMMENT_MAX = 300;
const CODE = /^\d[0-9A-Z]{3,7}$/, MOST = 60;           // 只收台股；清單最多列幾筆
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
const daysOf = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));
const newest = (a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0);

/** 一張單：{ code, source, state, day 算到哪天, days 持有幾天, ret 報酬率 %, cost 每股成本, price 現價或賣價, qty, rough 可能不準 } */
const ticket = t => ({ days: null, rough: false, ...t, ret: Math.max(-100, r2(t.ret)), cost: r4(t.cost), price: r4(t.price) });

/** 這一批是從哪天開始抱的：最後一次庫存歸零之後的第一天。steps 是每個有變化的日子結束時的庫存 */
function since(steps, before = '9999') {
  let from = null;
  for (const s of steps) { if (s.d >= before) break; from = s.qty > 0 ? from ?? s.d : null; }
  return from;
}

/** 我的持股 → 可以曬的：手上的每一檔，和每一次賣出。賣得比庫存多、沒有現價的算不準，不列 */
export function fromHoldings(state, { byCode, day, exdiv = [] }) {
  const sum = H.summarize(state, { byCode, day, exdiv, long: new Map() }), rough = new Set(sum.gaps.filter(g => ['long', 'guess', 'rights'].includes(g.k)).flatMap(g => g.codes));
  const guess = (s, from, to) => s.log.some(l => l.r?.k === 'i' && l.d >= (from ?? '') && l.d <= to);      // 「已經持有」填的日期不是真的買進日
  const open = sum.held.filter(s => CODE.test(s.code) && s.price !== null && s.cost > 0 && !s.short).map(s => {
    const from = since(s.steps), at = byCode.get(s.code).date || day;
    return ticket({ code: s.code, source: 'holdings', state: 'open', day: at, days: !from || guess(s, from, at) ? null : daysOf(from, at), ret: s.floatPct, cost: s.cost / s.qty, price: s.price, qty: s.qty, rough: rough.has(s.code) });
  });
  const closed = [...sum.held, ...sum.gone].filter(s => CODE.test(s.code)).flatMap(s => s.log.filter(l => l.r?.k === 's' && l.pl !== null && l.plPct !== null && !l.short).map(l => {
    const from = since(s.steps, l.d) ?? l.d, got = l.r.qty * l.r.px - l.r.fee - l.r.tax;
    return ticket({ code: s.code, source: 'holdings', state: 'closed', day: l.d, days: guess(s, from, l.d) ? null : daysOf(from, l.d), ret: l.plPct, cost: (got - l.pl) / l.r.qty, price: l.r.px, qty: l.r.qty, rough: rough.has(s.code) });
  }));
  return [...open, ...closed.sort(newest)].slice(0, MOST);
}

/** 模擬交易（自己下單）→ 可以曬的。run 是 paperBook.run 的結果 */
export function fromPaper(run) {
  const { state, book, prices, docs } = run, open = [], closed = [], hold = new Map();
  for (const [code, p] of book.pos) {
    const px = prices.get(code), at = docs.get(code)?.bars.at(-1)[0];
    if (CODE.test(code) && px && at && p.cost > 0) open.push(ticket({ code, source: 'paper', state: 'open', day: at, days: daysOf(p.since, at), ret: (px * p.qty / p.cost - 1) * 100, cost: p.cost / p.qty, price: px, qty: p.qty }));
  }
  // 照順序重走一次，才知道每次賣出是從哪天開始抱的。同一天先除權息，再賣，最後買
  const line = [...state.divs.map(d => ({ d: d.d, o: 0, code: d.code, n: d.shares })), ...state.orders.filter(x => x.st === 'done').map(x => ({ d: x.d, o: x.side === 'sell' ? 1 : 2, code: x.code, n: x.side === 'sell' ? -x.qty : x.qty, x }))];
  for (const { d, code, n, x } of line.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.o - b.o))) {
    const h = hold.get(code) || { qty: 0, from: d };
    if (!h.qty) h.from = d;
    if (x?.side === 'sell' && CODE.test(code) && Number.isFinite(x.plPct) && !(x.note && x.id[0] === 'x')) {         // x 開頭是分割、減資時自動結算的，不是自己賣的
      const got = x.qty * x.px - x.fee - x.tax;
      closed.push(ticket({ code, source: 'paper', state: 'closed', day: d, days: daysOf(h.from, d), ret: x.plPct, cost: got / (1 + x.plPct / 100) / x.qty, price: x.px, qty: x.qty }));
    }
    h.qty = Math.max(0, h.qty + n); hold.set(code, h);
  }
  return [...open.sort((a, b) => b.qty * b.price - a.qty * a.price), ...closed.sort(newest)].slice(0, MOST);
}

/** 那天的 K 線。沒有開盤、還沒有資料就丟錯；比本站的資料還早就沒辦法檢查，回傳 null */
function barOn(bars, d, px, what) {
  if (d < bars[0][0]) return null;
  const b = bars.find(x => x[0] === d);
  if (!b) throw new Error(d > bars.at(-1)[0] ? `${what}那天的資料還沒有出來` : `${what}那天沒有交易，確認一下日期`);
  if (px > b[2] * 1.001 || px < b[3] * 0.999) throw new Error(`${what}那天的價格在 ${b[3]} 到 ${b[2]} 之間，確認一下`);
  return b;
}
/** 自己填的 → 一張單。form: { code, state, d0 買進日, px0, d1 賣出日, px1 }，doc 是個股資料。手續費用一張、6 折估 */
export function fromForm(form, doc) {
  const { code, state, d0, d1 } = form, px0 = Number(form.px0), px1 = Number(form.px1), sold = state === 'closed', bars = doc?.bars;
  if (!CODE.test(code) || !bars?.length) throw new Error('找不到這檔股票，現在只能曬台股');
  if (!H.isDay(d0) || (sold && !H.isDay(d1))) throw new Error('請填日期');
  if (!(px0 > 0) || (sold && !(px1 > 0))) throw new Error('請填成交價');
  if (sold && d1 < d0) throw new Error('賣出日不能比買進日早');
  const last = bars.at(-1), end = sold ? d1 : last[0], price = sold ? px1 : last[4];
  if (d0 > last[0]) throw new Error('買進那天的資料還沒有出來');
  barOn(bars, d0, px0, '買進'); if (sold) barOn(bars, d1, px1, '賣出');
  if (segmentStarts(bars).slice(1).some(i => bars[i][0] > d0 && bars[i][0] <= end)) throw new Error('這段期間有分割、減資或大額除權，直接用價格算會不準');
  const cost = px0 + H.costs('b', code, 1000, px0, 60, d0).fee / 1000, c = sold ? H.costs('s', code, 1000, px1, 60, d1) : { fee: 0, tax: 0 };
  return ticket({ code, source: 'manual', state, day: end, days: daysOf(d0, end), ret: ((price - (c.fee + c.tax) / 1000) / cost - 1) * 100, cost: px0, price, qty: null, rough: d0 < bars[0][0] });
}

/** 真的會公開的內容。沒勾的欄位是 null，預覽和送出都用這一份，看到什麼就送什麼 */
export const shown = (t, { price = false, qty = false, body = '' } = {}) => ({
  code: t.code, source: t.source, state: t.state, day: t.day, days: t.days, ret: t.ret,
  cost: price ? t.cost : null, price: price ? t.price : null, qty: qty ? t.qty : null, body: String(body).trim(),
});

/** 資料庫來的一列，數字再檢查一次才畫 */
const n = v => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
export const cleanPost = r => ({ ...r, code: CODE.test(r.code) ? r.code : '', source: SOURCES.includes(r.source) ? r.source : 'manual', ret: n(r.ret) ?? 0, cost: n(r.cost), price: n(r.price), qty: n(r.qty), days: n(r.days), comments: n(r.comments) ?? 0 });
