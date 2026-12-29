// 模擬交易的帳本：讀、存、結算，和畫面要用的數字。撮合規則在 paper.js，畫面在 ui/paperView.js。
import * as P from './paper.js';
import * as userdata from './userdata.js';
import { term } from './i18n.js';

const KEY = 'main', BENCH = '0050', HOUR8 = 8 * 3600e3;
export const taipeiDay = t => new Date(t + HOUR8).toISOString().slice(0, 10);

export const load = () => { const s = userdata.get('paper', KEY); return s ? P.clean(s) : null; };
function save(s) {
  const slim = { ...s, orders: s.orders.map(({ pl, plPct, ...o }) => o) };
  userdata.set('paper', KEY, slim, { silent: true });
}

export const start = (cash, discount) => save(P.fresh(Number(cash), Number(discount)));
export function placeOrder(s, book, form, byCode) { const o = P.makeOrder(s, book, form, byCode); save({ ...s, orders: [...s.orders, o] }); return o; }
export const cancelOrder = (s, id) => save({ ...s, orders: s.orders.map(o => (o.id === id ? { ...o, st: 'cancel' } : o)) });

/** 讀需要的個股資料，把該成交的成交、存檔 */
export async function run(s, { loadStock, exdiv }) {
  const codes = [...new Set([BENCH, ...s.orders.filter(o => o.st === 'done' || o.st === 'wait').map(o => o.code)])], docs = new Map(), bad = [];
  for (let i = 0; i < codes.length; i += 8) await Promise.all(codes.slice(i, i + 8).map(async c => { try { docs.set(c, await loadStock(c)); } catch { bad.push(c); } }));
  const r = P.settle(s, docs, await exdiv());
  if (r.changed && !bad.length) save(r.state);     // 有資料讀不到時先不存，免得把沒算到的當成事實
  return { ...r, docs, bad };
}

/** 結算結果 → 畫面要用的數字 */
export function summary(r, today) {
  const { state: s, book, curve, equity } = r;
  const pos = [...book.pos].map(([c, p]) => { const px = r.prices.get(c) ?? p.cost / p.qty, mv = px * p.qty, pl = mv - p.cost; return { c, p, px, mv, pl, pct: (pl / p.cost) * 100, stale: r.docs.get(c)?.bars.at(-1)[0] < today }; }).sort((a, b) => b.mv - a.mv);
  const bench = r.docs.get(BENCH), bm = bench && new Map(bench.bars.map(b => [b[0], b[4]])), b0 = curve.length && bm ? bm.get(curve[0][0]) : null;
  const benchLine = curve.map(c => (b0 && bm.has(c[0]) ? bm.get(c[0]) / b0 * s.cash : null)), last = benchLine.at(-1), trades = book.wins + book.losses;
  return {
    pos, benchLine, benchReturn: last ? (last / s.cash - 1) * 100 : null, ret: (equity / s.cash - 1) * 100, trades, winRate: trades ? Math.round(book.wins / trades * 100) : null,
    drawdown: P.drawdown(curve), float: pos.reduce((a, x) => a + x.pl, 0), wait: s.orders.filter(o => o.st === 'wait'),
    // 成交、取消和除權息，新的在前
    hist: [...s.orders.filter(o => o.st !== 'wait').map(o => ({ d: o.d || taipeiDay(o.at), o })), ...s.divs.map(v => ({ d: v.d, v }))].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)),
  };
}

/** 下單前的試算。x 是那檔股票的快照。est 是 null 代表還不能算 */
export function estimate(s, book, form, x) {
  const have = book.pos.get(form.code)?.qty || 0, buy = form.side === 'buy';
  const px = form.type === 'limit' && Number(form.limit) > 0 ? Number(form.limit) : x?.close, qty = Math.floor(Number(form.qty));
  const max = px ? Math.floor(book.cash / (px * (1 + P.FEE * s.discount / 100))) : 0;
  const quick = (buy ? [[1000, '1 張'], [5000, '5 張'], [Math.floor(max * 0.25), '現金 1/4'], [max, '全部現金']] : [[Math.floor(have / 2), '一半'], [have, '全部']]).filter(([v]) => v > 0);
  if (!x || !(qty > 0)) return { have, max: buy ? max : have, quick: x ? quick : [], est: null };
  const c = P.costs(form.side, form.code, qty, px, s.discount), amt = qty * px, vol = x.volume * 1000;
  return { have, max: buy ? max : have, quick, est: { buy, px, fee: c.fee, tax: c.tax, total: buy ? amt + c.fee : amt - c.fee - c.tax, tooBig: Boolean(vol) && qty > vol * 0.1, short: buy && amt + c.fee > book.cash } };
}

/** 拉桿：最多能買賣的幾成是幾股。超過一張就湊整張，拉到底是全部 */
export const portion = (max, pct) => { const q = pct >= 100 ? max : Math.floor((max * pct) / 100); return pct < 100 && q >= P.LOT ? q - (q % P.LOT) : q; };

export const csvRows = (s, byCode) => [['日期', '代號', '名稱', '內容', '股數', '成交價', '手續費', '證交稅', '損益', '備註'],
  ...s.orders.map(o => [o.d || '', o.code, byCode.get(o.code)?.name || '', `${o.side === 'buy' ? '買進' : '賣出'}${{ wait: '（等待中）', cancel: '（取消）', miss: '（沒成交）' }[o.st] || ''}`, o.qty, o.px ?? null, o.fee ?? null, o.tax ?? null, o.pl ?? null, term(o.note || '')]),
  ...s.divs.map(d => [d.d, d.code, byCode.get(d.code)?.name || '', '除權息', d.shares || null, null, null, null, d.cash, ''])];
