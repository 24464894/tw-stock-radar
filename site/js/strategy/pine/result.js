// 把隔離區送回來的買賣紀錄，重新檢查後算成跟原本回測一樣的結果。
//
// 送回來的東西當作不可信：每個數字都要是合理的數字、日期要在範圍內，文字截短，股票代號要在清單裡。
// 進出場的價格和股數由 PineTS 決定（規則跟 TradingView 一樣）；損益、手續費、稅、資產曲線都在這裡自己算。
import { COST, VOLUME_CAP, cleanSettings, stats, taxRate, lockedUp, lockedDown, lateMarket } from '../backtest.js';
import { firstOn } from '../period.js';
import { adjusted, spanOf } from './market.js';

const MAX_TRADES = 200000;
const pos = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9;
const int = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, n) : '');
const money = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e12 ? v : 0);

/** from：第幾根之後才算時段內，更早的買賣一律不收 */
function cleanTrades(row, n, from = 0) {
  const closed = [], open = [];
  for (const t of Array.isArray(row.t) ? row.t : []) {
    if (!Array.isArray(t)) continue;
    const [i, ep, j, xp, q, fee, id, why] = t;
    if (int(i, n) && int(j, n) && i >= from && i <= j && pos(ep) && pos(xp) && pos(Math.abs(q))) closed.push({ i, ep, j, xp, q: Math.abs(q), side: q > 0 ? 1 : -1, fee: money(fee), id: text(id, 40), why: text(why, 60) });
  }
  for (const t of Array.isArray(row.o) ? row.o : []) {
    if (!Array.isArray(t)) continue;
    const [i, ep, q, fee, id] = t;
    if (int(i, n) && i >= from && pos(ep) && pos(Math.abs(q))) open.push({ i, ep, q: Math.abs(q), side: q > 0 ? 1 : -1, fee: money(fee), id: text(id, 40) });
  }
  return { closed, open };
}

/** 平倉原因：Pine 會自動產生英文說明，常見的翻成中文 */
function reason(why) {
  if (/^Close entry\(s\) order/.test(why)) return '賣出條件';
  if (/^Close position order/.test(why)) return '全部平倉';
  if (/^Margin call/i.test(why)) return '資金不足減碼';
  return why || '賣出條件';
}

export function summarize(whole, settings, rows, mode) {
  const set = { ...cleanSettings(settings), codes: settings?.codes };
  const { data, stocks, from, period } = spanOf(whole, set, mode);
  const dates = data.dates.slice(from), D = dates.length;                 // 時段內的日子。第 d 天在 data.dates 裡是 from + d
  const dayOf = (s, i) => data.dates[s.day[i]];
  const byCode = new Map(stocks.map(s => [s.code, s]));
  const script = set.cost === 'script';
  const fee = COST.fee * set.discount / 100, slip = script ? 0 : set.slippage / 100;
  const charge = amount => (script || fee === 0 ? 0 : Math.max(COST.minFee, Math.floor(amount * fee)));
  if (mode === 'screen') return screen(data, byCode, rows);

  const seen = new Set(), trades = [], open = [], perStock = [], failed = [], warnings = new Set();
  const sum = new Float64Array(D), hold = new Float64Array(D);
  let used = 0, holdUsed = 0, costs = 0, exposure = 0, limitUp = 0, limitDown = 0, tooBig = 0, shorts = 0, breaks = 0, broke = 0, capital = set.capital, plots = null, price = null;

  for (const row of Array.isArray(rows) ? rows : []) {
    const s = row && byCode.get(row.c);
    if (!s || seen.has(s.code)) continue;
    seen.add(s.code);
    if (row.e) { failed.push({ code: s.code, message: text(row.e.message, 500) }); continue; }
    for (const w of Array.isArray(row.w) ? row.w : []) if (warnings.size < 5) warnings.add(text(w, 200));
    const start = firstOn(s.day, from);
    if (start >= s.n) continue;                  // 這檔在這段時間沒有交易過
    const a = adjusted(s), cap = script && pos(row.cap) ? row.cap : set.capital;
    if (script) capital = cap;
    breaks += a.breakAt > start ? 1 : 0;
    const { closed, open: held } = cleanTrades(row, s.n, start);
    const cash = new Float64Array(s.n), value = new Float64Array(s.n), gross = new Float64Array(s.n);
    let realized = 0, wins = 0;

    const entry = t => {
      const ep = t.ep * (1 + t.side * slip), amount = ep * t.q;
      if (t.side < 0) shorts++;
      if (t.i > 0 && t.side > 0 && lockedUp(s, t.i)) limitUp++;
      if (t.q > s.volume[t.i] * 1000 * VOLUME_CAP) tooBig++;
      return { ep, amount, f: script ? 0 : charge(amount) + (t.side < 0 ? Math.floor(amount * taxRate(s.code)) : 0) };
    };
    // 這筆部位從第 i 天到第 j 天（不含）留在手上，每天照收盤價估
    const carry = (t, e, i, j) => { for (let d = i; d < j; d++) { value[d] += t.side * (a.close[d] - e.ep) * t.q; gross[d] += a.close[d] * t.q; } };
    const base = (t, e) => ({ code: s.code, name: s.name, side: t.side, signal: '', entry: dayOf(s, t.i), entryPrice: e.ep, shares: t.q, cost: e.amount + (t.side > 0 ? e.f : 0), tag: t.id });

    for (const t of closed) {
      const e = entry(t), xp = t.xp * (1 - t.side * slip), out = xp * t.q;
      if (t.side > 0 && lockedDown(s, t.j)) limitDown++;
      const total = script ? t.fee : e.f + charge(out) + (t.side > 0 ? Math.floor(out * taxRate(s.code)) : 0);
      const pnl = t.side * (out - e.amount) - total;
      cash[t.i] -= script ? 0 : e.f; cash[t.j] += pnl + (script ? 0 : e.f);
      carry(t, e, t.i, t.j);
      realized += pnl; costs += total; if (pnl > 0) wins++;
      if (trades.length < MAX_TRADES) trades.push({ ...base(t, e), exit: dayOf(s, t.j), exitPrice: xp, costs: total, pnl, ret: pnl / (e.amount + (script || t.side < 0 ? 0 : e.f)) * 100, bars: t.j - t.i, reason: reason(t.why) });
    }
    for (const t of held) {
      const e = entry(t), f = script ? t.fee : e.f;
      cash[t.i] -= f; costs += f;
      carry(t, e, t.i, s.n);
      const last = a.close[s.n - 1], pnl = t.side * (last - e.ep) * t.q - f;
      realized += pnl;
      if (open.length < MAX_TRADES) open.push({ ...base(t, e), exit: null, exitPrice: last, costs: f, pnl, ret: pnl / (e.amount + (script || t.side < 0 ? 0 : e.f)) * 100, bars: s.n - t.i, reason: '還沒賣' });
    }

    // 換成「每天剩幾成」再平均：每一檔都用同樣的本金各自跑
    let run = 0, i = start, eq = 1, h = 1, low = 1;
    for (let d = 0; d < D; d++) {
      if (i < s.n && s.day[i] === from + d) { run += cash[i]; eq = (cap + run + value[i]) / cap; h = a.close[i] / a.close[start]; exposure += eq > 0 ? gross[i] / (eq * cap) : 0; low = Math.min(low, eq); i++; }
      sum[d] += eq; hold[d] += h;
    }
    used++; holdUsed++; if (low <= 0) broke++;
    perStock.push({ code: s.code, name: s.name, ret: (eq - 1) * 100, hold: (h - 1) * 100, trades: closed.length, open: held.length, wins });
    if (set.universe === 'single') {
      price = dates.map(() => null); s.day.forEach((d, k) => { if (d >= from) price[d - from] = a.close[k]; });
      plots = cleanPlots(row.plots, s, from, D);
    }
  }
  if (!used) return { failed, warnings: [...warnings] };

  const equity = Array.from(sum, v => v / used * capital), bench = Array.from(hold, v => v / holdUsed * capital);
  trades.sort((x, y) => (x.exit < y.exit ? -1 : x.exit > y.exit ? 1 : 0));
  const st = stats(trades, equity, capital, costs, exposure / used / D, bench);
  const single = set.universe === 'single', name = stocks[0].name;
  return {
    settings: { ...set, capital }, period, dates, equity, trades, open, stocks: used, late: lateMarket(data, stocks, from), price, stats: st,
    skipped: { slots: 0, limitUp, noTrade: 0, cash: 0 }, sellBlocked: limitDown,
    bench: { name: single ? `一直抱著${name}` : '一直抱著這些股票（平均）', equity: bench },
    failed, warnings: [...warnings],
    pine: { plots, perStock: perStock.sort((x, y) => y.ret - x.ret || (x.code < y.code ? -1 : 1)), tooBig, shorts, breaks, broke, script },
  };
}

function cleanPlots(p, s, from, D) {
  const list = [];
  for (const x of Array.isArray(p?.list) ? p.list.slice(0, 12) : []) {
    if (!Array.isArray(x?.values)) continue;
    const values = new Array(D).fill(null);
    s.day.forEach((d, i) => { const v = x.values[i]; if (d >= from && typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e15) values[d - from] = v; });
    if (values.some(v => v !== null)) list.push({ title: text(x.title, 40), overlay: x.overlay === true, values });
  }
  return { list, other: int(p?.other, 1e6) ? p.other : 0 };
}

/** 最新交易日收盤後，程式會在下一個交易日買進（或今天收盤已經買進）的股票 */
function screen(data, byCode, rows) {
  const latest = {}, out = [], failed = [], seen = new Set();
  for (const [m, cal] of Object.entries(data.trading)) latest[m] = cal.lastIndexOf(1);
  let checked = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const s = row && byCode.get(row.c), i = s ? s.n - 1 : -1;
    if (!s || seen.has(s.code)) continue;
    seen.add(s.code);
    if (row.e) { failed.push({ code: s.code, message: text(row.e.message, 500) }); continue; }
    if (s.day[i] !== latest[s.market]) continue;
    checked++;
    const ref = s.close[i] - s.chg[i], quote = { code: s.code, name: s.name, market: s.market, close: s.close[i], chg_pct: ref > 0 ? s.chg[i] / ref * 100 : null, volume: s.volume[i], rank: s.close[i] * s.volume[i] / 10 };
    if (Array.isArray(row.a)) {                  // 指標：今天哪些 alertcondition() 成立
      const names = row.a.slice(0, 5).map(a => text(a, 40)).filter(Boolean);
      if (row.a.length) out.push({ ...quote, now: true, order: names.join('、') || '條件成立' });
      continue;
    }
    const flat = !(typeof row.pos === 'number' && row.pos > 0);
    const wait = flat ? (Array.isArray(row.p) ? row.p : []).find(Array.isArray) : null;
    const today = cleanTrades(row, s.n).open.find(t => t.side > 0 && t.i === i);
    if (!wait && !today) continue;
    const at = v => (pos(v) ? Math.round(v * 100) / 100 : null), limit = at(wait?.[1]), stop = at(wait?.[2]);
    out.push({
      ...quote,
      now: !wait || (limit === null && stop === null),
      order: !wait ? '今天成交' : limit === null && stop === null ? '下個交易日開盤買' : [stop !== null ? `漲到 ${stop} 才買` : '', limit !== null ? `${limit} 以下才買` : ''].filter(Boolean).join('，'),
    });
  }
  out.sort((a, b) => b.now - a.now || b.rank - a.rank || (a.code < b.code ? -1 : 1));
  return { rows: out, now: out.filter(r => r.now).length, checked, failed, date: data.dates[Math.max(...Object.values(latest))], days: data.dates.length, pine: true };
}
