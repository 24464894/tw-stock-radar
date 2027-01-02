// 股利月曆的計算：把持股的股利排進每個月。不碰畫面、不存檔、不連線。畫面在 ui/divCalView.js。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 分成三種，永遠分開加總：done 已經除息的、coming 公告了還沒除息的、est 照前一年推估的（還沒公告）。
//   * 金額和股數跟我的持股 (holdings.js) 用同一套算法：除息前一天手上有幾股就算幾股，沒有扣匯費和二代健保補充保費。
//   * 除息日和錢進來的發放日是兩回事。發放日只用公司和投信公布的，查不到就說查不到，不拿除息日去猜。
//   * 照前一年推估：過去一年配過、而且今年還沒有對應的公告，就當成明年同一天再配一樣多。中間有分割、減資的先換算。
//   * 美股沒有「還沒除息的公告」可以查，只有已經除息的，扣掉 30% 的稅、照當天匯率換成台幣。
import { replay, toEvents, ownEvents, joinEvents } from './holdings.js';
import { isUs } from './stockPages.js';

const DAY = 864e5, SAME = 45;      // 今年和去年的同一次股利，日期最多差幾天
export const YEAR_BACK = 365 + SAME + 10;
const gap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
const shift = (d, days) => new Date(Date.parse(d) + days * DAY).toISOString().slice(0, 10);
/** 明年的同一天。2/29 變成 3/1 */
const nextYear = d => new Date(Date.UTC(Number(d.slice(0, 4)) + 1, Number(d.slice(5, 7)) - 1, Number(d.slice(8)))).toISOString().slice(0, 10);
const byEx = (a, b) => (a.ex < b.ex ? -1 : a.ex > b.ex ? 1 : (b.cash ?? 0) - (a.cash ?? 0));

/** 查發放日：公司公告（events.json 的 pay）優先，再來是使用者用自己的 token 查到的 */
export function payDays(pays = [], long = new Map()) {
  const own = new Map(pays.map(p => [`${p.code} ${p.date}`, p.pay]));
  return (code, ex) => {
    const hit = own.get(`${code} ${ex}`); if (hit) return hit;
    // 颱風順延時，公告的除息日會跟實際差幾天
    const near = (long.get(code)?.pay || []).filter(r => r[1] > 0 && r[5] && r[0] && gap(r[0], ex) <= 7).sort((a, b) => gap(a[0], ex) - gap(b[0], ex))[0];
    return near && near[5] >= ex ? near[5] : null;
  };
}

/** 去年配過、今年還沒公告的：[{ ex 明年的同一天, cash 每股, last 去年哪一天, pay }]。events 要有一年多份；known：除息日公告了、金額還沒公布的日子，那次也不用再推估 */
export function repeats(events, day, known = []) {
  const divs = events.filter(e => e.kind === 'div' && e.cash > 0), from = shift(day, -365), old = divs.filter(e => e.d > shift(day, -YEAR_BACK) && e.d <= day);
  // 今年已經有的（最近除息的、公告了的），各自對到去年最接近的那一次，一次只能對一個
  const now = [...divs.filter(e => e.d > shift(day, -SAME)), ...known.map(d => ({ d }))], pairs = now.flatMap(a => old.filter(b => b !== a).map(b => ({ a, b, n: gap(nextYear(b.d), a.d) }))).filter(p => p.n <= SAME).sort((x, y) => x.n - y.n), done = new Set(), used = new Set();
  for (const { a, b } of pairs) if (!used.has(a) && !done.has(b)) { used.add(a); done.add(b); }
  return old.filter(e => !done.has(e) && e.d > from && nextYear(e.d) > day)
    .map(e => ({ ex: nextYear(e.d), last: e.d, cash: e.cash / events.filter(x => x.kind !== 'div' && x.d > e.d && x.d <= day).reduce((k, x) => k * x.mult, 1) }));
}

/**
 * rows：持股的紀錄；sum：holdings.js summarize 的結果；exdiv、pays：events.json；long：查到的歷史 Map；day：資料日期。
 * 回傳 { items, unknown 金額還沒公布的, nofx 沒有匯率所以沒算的美股, asked 有幾檔查過歷史 }。
 * 一筆：{ code, ex 除息日, pay 發放日或 null, state, cash 現金（台幣）, shares 配股, per 每股現金, qty, guess, own 自己記的, last }
 */
export function build({ rows, sum, exdiv = [], pays = [], long = new Map(), day }) {
  const payOf = payDays(pays, long), items = [], unknown = [], all = [...sum.held, ...sum.gone], nofx = all.filter(s => s.nofx && s.log.some(l => l.cash)).map(s => s.code);
  for (const s of all) if (!s.nofx) for (const l of s.log) {
    if (!(l.r ? l.r.k === 'a' : l.e.kind === 'div') || !(l.cash || l.shares)) continue;
    items.push({ code: s.code, ex: l.d, pay: payOf(s.code, l.d), state: 'done', cash: l.cash, shares: l.shares || 0, per: isUs(s.code) ? null : l.e?.cash || null, qty: null, guess: Boolean(l.e?.guess || l.e?.whole), own: Boolean(l.r) });
  }
  for (const s of sum.held) if (!isUs(s.code)) {
    const mine = rows.filter(r => r.code === s.code), events = joinEvents(long.has(s.code) ? toEvents(long.get(s.code)) : [], ownEvents(exdiv, s.code, '9999-12-31'));
    let qty = s.qty;
    for (const l of replay(mine, events).log) if (l.d > day && l.e?.kind === 'div') {
      items.push({ code: s.code, ex: l.d, pay: payOf(s.code, l.d), state: 'coming', cash: l.cash, shares: l.shares, per: l.e.cash || null, qty, guess: Boolean(l.e.guess), own: false });
      qty += l.shares;
    }
    for (const e of exdiv) if (e.code === s.code && e.date > day && !e.cash && !e.stock && e.type.includes('息') && !events.some(x => x.d > day && gap(x.d, e.date) <= 7)) unknown.push({ code: s.code, ex: e.date });
    if (long.has(s.code)) for (const e of repeats(events, day, unknown.filter(u => u.code === s.code).map(u => u.ex))) {
      const pay = payOf(s.code, e.last), cash = Math.floor(s.qty * e.cash + 1e-6);
      if (cash) items.push({ code: s.code, ex: e.ex, pay: pay && nextYear(pay), state: 'est', cash, shares: 0, per: e.cash, qty: s.qty, guess: false, own: false, last: e.last });
    }
  }
  return { items: items.sort(byEx), unknown: unknown.sort(byEx), nofx, asked: sum.held.filter(s => long.has(s.code)).length };
}

const zero = () => ({ done: 0, coming: 0, est: 0 }), add = (t, i) => { t[i.state] += i.cash || 0; };
export const BASIS = [['ex', '照除息日'], ['pay', '照發放日']];
/** 有哪些時段可以選：'next' 接下來 12 個月，和每一個有股利的年份（新的在前） */
export const periods = (model, day) => ['next', ...[...new Set([day.slice(0, 4), ...model.items.filter(i => i.state === 'done').flatMap(i => [i.ex, i.pay || i.ex]).map(d => d.slice(0, 4))])].filter(y => y <= day.slice(0, 4)).sort().reverse()];
/**
 * 排進 12 個月。basis：'ex' 除息日、'pay' 發放日；period：'next' 或年份；est：要不要放照前一年推估的。
 * 回傳 { months: [{ ym, items, done, coming, est }], total, max 最多的一個月, missing: 照發放日排時，查不到發放日的 }
 */
export function arrange(model, { basis, period, est, day }) {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)) - 1, months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(...(period === 'next' ? [y, m + i] : [Number(period), i]))).toISOString().slice(0, 7)).map(ym => ({ ym, items: [], ...zero() }));
  const by = new Map(months.map(x => [x.ym, x])), total = zero(), missing = { items: [], ...zero() };
  for (const i of model.items) {
    if (i.state === 'est' && !est) continue;
    const at = basis === 'pay' ? i.pay : i.ex;
    // 只有配股的沒有現金要發，照除權日就好
    const box = at ? by.get(at.slice(0, 7)) : i.cash && by.has(i.ex.slice(0, 7)) ? missing : null;
    if (!box) continue;
    box.items.push(i); add(box, i); if (box !== missing) add(total, i);
  }
  if (basis === 'pay') for (const x of months) x.items.sort((a, b) => (a.pay < b.pay ? -1 : a.pay > b.pay ? 1 : byEx(a, b)));
  return { months, total, missing, max: Math.max(0, ...months.map(x => x.done + x.coming + x.est)) };
}
