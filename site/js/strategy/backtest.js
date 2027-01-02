// 回測：照著訊號一天一天模擬買賣，也負責「今天哪些股票符合」。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 收盤後才看訊號，下一個交易日用開盤價成交，不會偷看未來。
//   * 停損、停利、移動停損、最長持有也是看收盤價，隔天開盤賣。
//   * 資金平分成 N 份，一檔最多用一份；同一天太多檔成立時，排序數字大的先買。
//   * 開盤就鎖漲停買不到、鎖跌停賣不掉（賣單留到隔天再試）。
//   * 一次最多買當天成交量的 10%。
//   * 股票分割、減資等價格基準改變時，用改變前最後一個收盤價結算。
//   * 美股：本金是美元，手續費照使用者填的百分比，沒有最低收費，也沒有證交稅和漲跌停。
//   * 打開「用還原股價」時，價格先換算過才進來 (adjusted.js)，等於股利拿到就再買進同一檔。
//   * 可以只算一段時間：開始日之前的資料只拿來算指標，結束日之後的看不到（period.js）。
import { signals } from './engine.js';
import { cleanPeriod, periodDays, cutAfter, firstOn } from './period.js';
import { isUs, US_CODE } from '../stockPages.js';

export const COST = { fee: 0.001425, minFee: 20, taxStock: 0.003, taxFund: 0.001 };
export const VOLUME_CAP = 0.1;
export const DEFAULTS = { universe: 'all', code: '2330', capital: 1000000, positions: 5, discount: 60, slippage: 0.1 };
/** 美股的本金（美元）和每次買賣的手續費 %。跟台股的分開記，換來換去不會混在一起 */
export const US_DEFAULTS = { capitalUs: 10000, feeUs: 0.1 };
export const UNIVERSES = { single: '單一股票', watchlist: '我的自選清單', all: '上市＋上櫃全部', TWSE: '全部上市', TPEx: '全部上櫃' };

const clamp = (v, lo, hi, def) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Number(v))) : def);

/** 設定可能來自雲端或舊版，只留看得懂的 */
export function cleanSettings(s) {
  s = s && typeof s === 'object' ? s : {};
  const typed = String(s.code ?? '').toUpperCase(), code = /^[0-9A-Z]{1,8}$/.test(typed) || US_CODE.test(typed) ? typed : DEFAULTS.code;
  return {
    universe: Object.hasOwn(UNIVERSES, s.universe) ? s.universe : DEFAULTS.universe,
    code,
    capital: Math.round(clamp(s.capital, 10000, 1e9, DEFAULTS.capital)),
    positions: Math.round(clamp(s.positions, 1, 50, DEFAULTS.positions)),
    discount: clamp(s.discount, 0, 100, DEFAULTS.discount),
    slippage: clamp(s.slippage, 0, 5, DEFAULTS.slippage),
    ...(s.cost === 'script' && { cost: 'script' }),   // 只有 Pine 用：本金和成本照程式碼裡寫的
    ...((isUs(code) || s.capitalUs !== undefined || s.feeUs !== undefined) && { capitalUs: Math.round(clamp(s.capitalUs, 100, 1e9, US_DEFAULTS.capitalUs)), feeUs: clamp(s.feeUs, 0, 5, US_DEFAULTS.feeUs) }),
    ...(s.adj === true && { adj: true }),             // 用還原股價 (adjusted.js)。美股不用
    ...cleanPeriod(s),                                // 時段。沒選就是全部
  };
}

/** 這次跑的是不是美股。只有單一股票可以選美股 */
export const isUsRun = s => s?.universe === 'single' && isUs(s.code);
/** 真的要拿去跑的設定：美股時 capital 換成美元的本金 */
export function runSettings(settings) {
  const set = { ...cleanSettings(settings), codes: settings?.codes };
  return isUsRun(set) ? { ...set, capital: set.capitalUs } : set;
}
/** 每次成交的手續費 { rate 幾成, min 最低多少, of(金額) } */
export function feeOf(set) {
  const us = isUsRun(set), rate = us ? set.feeUs / 100 : COST.fee * set.discount / 100, min = us ? 0 : COST.minFee;
  return { rate, min, of: amount => (rate === 0 ? 0 : us ? amount * rate : Math.max(min, Math.floor(amount * rate))) };
}

// ETF、ETN、REITs 這類 0 開頭的代號證交稅算 0.1%，一般股票 0.3%。台股代號都是數字開頭，英文開頭的是美股，沒有證交稅
export const taxRate = code => (/^[A-Z]/.test(code) ? 0 : /^0[0-2]/.test(code) ? COST.taxFund : COST.taxStock);

export function pickUniverse(data, set) {
  if (set.universe === 'TWSE' || set.universe === 'TPEx') return data.stocks.filter(s => s.market === set.universe);
  if (set.universe === 'single') return data.stocks.filter(s => s.code === set.code);
  if (set.universe === 'watchlist') { const w = new Set(set.codes || []); return data.stocks.filter(s => w.has(s.code)); }
  return data.stocks;
}

/**
 * 照設定的股票範圍和時段準備資料，中文寫法和 Pine 都用這一份。
 * whole.floor：還原股價最早可以從第幾天開始買賣，沒有就不限。
 * 回傳 { data 結束日之後已經拿掉, stocks, first 這些股票從第幾天開始有資料, from 時段從第幾天開始, period }
 */
export function inPeriod(whole, set) {
  const all = pickUniverse(whole, set).filter(s => s.n > 0);
  if (!all.length) throw new Error(set.universe === 'single' ? `找不到 ${set.code} 的歷史資料` : set.universe === 'watchlist' ? '自選清單是空的，或清單裡的股票沒有歷史資料' : '沒有歷史資料');
  const edge = (list, i) => list.reduce((m, s) => (i ? Math.max(m, s.day[s.n - 1]) : Math.min(m, s.day[0])), i ? 0 : Infinity);
  const floor = whole.floor || 0, since = whole.dates[Math.max(edge(all, 0), floor)], until = whole.dates[edge(all, 1)], { start, end } = periodDays(set, whole.dates.at(-1));
  if (start && end && start > end) throw new Error('結束日期要在開始日期之後');
  const data = cutAfter(whole, end), stocks = pickUniverse(data, set).filter(s => s.n > 0);
  const first = stocks.length ? edge(stocks, 0) : 0, from = Math.max(first, floor, start ? firstOn(data.dates, start) : 0);
  if ((start || end || floor) && (!stocks.length || edge(stocks, 1) <= from)) throw new Error(`這段時間沒有足夠的資料，請換一段。可以選的是 ${since} 到 ${until}`);
  return { data, stocks, first, from, period: { start, end, since } };
}

// 這天的參考價（算漲跌停用）。除權息日用官方漲跌反推，沒有就用前一天收盤。
function refPrice(s, i) {
  return Number.isNaN(s.chg[i]) ? s.close[i - 1] : s.close[i] - s.chg[i];
}
export const lockedUp = (s, i) => s.market !== 'US' && i > 0 && s.high[i] === s.low[i] && s.open[i] >= refPrice(s, i) * 1.09;
export const lockedDown = (s, i) => s.market !== 'US' && i > 0 && s.high[i] === s.low[i] && s.open[i] <= refPrice(s, i) * 0.91;

export const REASON = { sell: '賣出條件', stop: '停損', take: '停利', trail: '移動停損', hold: '持有期滿', rebase: '價格基準改變', open: '還沒賣' };

/** 有的市場歷史比較短：回測開始之後才有資料的，回傳 { market, date }；沒有就是 null */
export function lateMarket(data, stocks, from = 0) {
  for (const m of new Set(stocks.map(s => s.market))) {
    const first = data.trading[m]?.indexOf(1) ?? -1;
    if (first > from + 5) return { market: m, date: data.dates[first] };
  }
  return null;
}

export function backtest(prog, whole, settings) {
  const set = runSettings(settings);
  const { data, stocks, first, from: begin, period: span } = inPeriod(whole, set);
  const { dates, trading } = data, D = dates.length;
  let from = Math.max(begin, first + prog.need - 1);   // 指標要先累積這麼多天才算得出來，開始日之前的資料也算
  if (from >= D - 1) {
    throw new Error(span.end ? `到 ${dates.at(-1)} 為止只有 ${D - first} 個交易日的歷史，這個策略要先有 ${prog.need} 天才算得出訊號。請選晚一點的時段，或把天數改短一點。`
      : `歷史資料目前有 ${D - first} 個交易日，這個策略要先有 ${prog.need} 天才算得出訊號。請把天數改短一點。`);
  }
  const maxPos = set.universe === 'single' ? 1 : set.positions;
  const { rate: fee, of: charge } = feeOf(set), slip = set.slippage / 100;

  // 每檔的訊號，以及每天有哪些股票可以買
  const sig = [], at = [];
  const candidates = Array.from({ length: D }, () => []);
  stocks.forEach((s, k) => {
    const g = signals(prog, s);
    sig.push(g);
    const map = new Int32Array(D).fill(-1);
    for (let i = 0; i < s.n; i++) {
      map[s.day[i]] = i;
      if (g.buy[i] && !g.sell[i] && s.day[i] >= from) candidates[s.day[i]].push({ k, rank: Number.isNaN(g.rank[i]) ? -Infinity : g.rank[i], day: s.day[i] });
    }
    at.push(map);
  });

  let reports = null;
  if (prog.uses.includes('fin')) {   // 季報和營收最早從哪一天有數字，提醒時要用
    const seen = Math.min(...stocks.map((s, k) => (sig[k].since >= 0 ? s.day[sig[k].since] : Infinity)));
    reports = { since: seen === Infinity ? null : dates[seen] };
    // 股價比季報早很多年時，從有季報那天開始算，前面不會空一大段
    if (set.universe === 'single' && seen > from && D - seen >= 60) { from = seen; for (let t = 0; t < from; t++) candidates[t].length = 0; }
  }

  let cash = set.capital, costs = 0;
  const held = new Map(), trades = [], equity = [];
  const skipped = { slots: 0, limitUp: 0, noTrade: 0, cash: 0 };
  let sellBlocked = 0, signalsTotal = 0, orders = [], lastEquity = set.capital, exposure = 0;

  const close = (k, pos, price, day, reason) => {
    const s = stocks[k], gross = price * pos.shares;
    const f = charge(gross), tax = Math.floor(gross * taxRate(s.code));
    cash += gross - f - tax;
    costs += f + tax;
    trades.push({
      code: s.code, name: s.name, signal: dates[pos.signal], entry: dates[pos.day], entryPrice: pos.price,
      exit: dates[day], exitPrice: price, shares: pos.shares, cost: pos.cost, costs: pos.fee + f + tax,
      pnl: gross - f - tax - pos.cost, ret: ((gross - f - tax) / pos.cost - 1) * 100, bars: pos.bars, reason,
    });
    held.delete(k);
  };

  for (let t = from; t < D; t++) {
    // ---- 開盤：先賣再買，都是昨天（或更早）收盤後決定的
    for (const [k, pos] of [...held]) {
      const i = at[k][t], s = stocks[k];
      if (i < 0) continue;
      if (sig[k].seg[i]) { close(k, pos, pos.last, pos.lastDay, 'rebase'); continue; }
      if (!pos.exit) continue;
      if (lockedDown(s, i)) { sellBlocked++; continue; }
      close(k, pos, s.open[i] * (1 - slip), t, pos.exit);
    }
    const later = [];
    orders.sort((a, b) => b.rank - a.rank || (stocks[a.k].code < stocks[b.k].code ? -1 : 1));
    for (const o of orders) {
      const s = stocks[o.k], i = at[o.k][t];
      if (!trading[s.market][t]) { later.push(o); continue; }   // 這個市場今天沒有資料，留到它的下一個交易日
      if (held.has(o.k)) continue;
      if (held.size >= maxPos) { skipped.slots++; continue; }
      if (i < 0 || sig[o.k].seg[i] || !(s.volume[i] > 0)) { skipped.noTrade++; continue; }
      if (lockedUp(s, i)) { skipped.limitUp++; continue; }
      const price = s.open[i] * (1 + slip);
      const budget = Math.min(cash, lastEquity / maxPos);
      let shares = Math.floor(Math.min(budget / (price * (1 + fee)), s.volume[i] * 1000 * VOLUME_CAP));
      while (shares > 0 && shares * price + charge(shares * price) > cash) shares -= Math.max(1, Math.ceil((shares * price + charge(shares * price) - cash) / price));
      if (shares < 1) { skipped.cash++; continue; }
      const f = charge(shares * price), cost = shares * price + f;
      cash -= cost; costs += f;
      held.set(o.k, { shares, price, cost, fee: f, signal: o.day, day: t, lastDay: t, last: price, peak: price, bars: 0, exit: null });
    }
    orders = later;

    // ---- 收盤：更新市值、決定明天要做什麼
    for (const [k, pos] of held) {
      const i = at[k][t];
      if (i < 0) continue;
      const c = stocks[k].close[i];
      pos.last = c; pos.lastDay = t; pos.bars++;
      pos.peak = Math.max(pos.peak, c);
      if (pos.exit) continue;
      const eps = pos.price * 1e-9;   // 100 × 1.1 在電腦裡是 110.00000000000001，留一點誤差才不會漏掉剛好碰到的
      if (prog.stop && c <= pos.price * (1 - prog.stop / 100) + eps) pos.exit = 'stop';
      else if (prog.trail && c <= pos.peak * (1 - prog.trail / 100) + eps) pos.exit = 'trail';
      else if (prog.take && c >= pos.price * (1 + prog.take / 100) - eps) pos.exit = 'take';
      else if (sig[k].sell[i]) pos.exit = 'sell';
      else if (prog.hold && pos.bars >= prog.hold) pos.exit = 'hold';
    }
    if (t < D - 1) {   // 最後一天的訊號要等結束之後才成交，不算
      for (const c of candidates[t]) if (!held.has(c.k)) { signalsTotal++; orders.push(c); }
    }
    let value = cash;
    for (const [k, pos] of held) value += pos.last * pos.shares;
    exposure += value > 0 ? (value - cash) / value : 0;
    equity.push(value);
    lastEquity = value;
  }

  // 還沒賣的部位用最後一個收盤價估，不算進勝率
  const open = [...held].map(([k, pos]) => {
    const s = stocks[k];
    return {
      code: s.code, name: s.name, signal: dates[pos.signal], entry: dates[pos.day], entryPrice: pos.price, exit: null, exitPrice: pos.last,
      shares: pos.shares, cost: pos.cost, costs: pos.fee, pnl: pos.last * pos.shares - pos.cost, ret: (pos.last * pos.shares / pos.cost - 1) * 100, bars: pos.bars, reason: 'open',
    };
  });

  const days = dates.slice(from);
  const benchStock = data.stocks.find(s => s.code === (set.universe === 'single' ? set.code : '0050'));
  const bench = benchStock ? buyAndHold(benchStock, from, D, set.capital) : null;
  const out = {
    settings: set, period: span, dates: days, equity, trades, open, skipped, sellBlocked, signals: signalsTotal, stocks: stocks.length, need: prog.need, late: lateMarket(data, stocks, from),
    bench: bench && { name: set.universe === 'single' ? `一直抱著${benchStock.name}` : '一直抱著 0050', equity: bench },
    stats: stats(trades, equity, set.capital, costs, exposure / equity.length, bench),
  };
  if (reports) out.reports = reports;
  if (set.universe === 'single') {
    const s = stocks[0];
    out.price = days.map((_, j) => { const i = at[0][from + j]; return i < 0 ? null : s.close[i]; });
  }
  return out;
}

// 對照組：第一天就買進、一直抱到最後，不計成本。中間價格基準改變過就不畫，免得誤導。
function buyAndHold(s, from, D, capital) {
  const out = new Array(D - from).fill(null);
  let base = null, last = null;
  const breaks = new Set();
  for (let i = 1; i < s.n; i++) {
    const r = (s.close[i] - (Number.isNaN(s.chg[i]) ? 0 : s.chg[i])) / s.close[i - 1];
    if (r < 0.8 || r > 1.25) breaks.add(s.day[i]);
  }
  const map = new Map(Array.from(s.day, (d, i) => [d, i]));
  for (let t = from; t < D; t++) {
    if (breaks.has(t) && base !== null) return null;
    const i = map.get(t);
    if (i !== undefined) { base ??= s.close[i]; last = s.close[i]; }
    if (base !== null) out[t - from] = capital * last / base;
  }
  return base === null ? null : out;
}

export function drawdown(equity, start) {
  let peak = start, worst = 0, series = [];
  for (const v of equity) { if (v === null) { series.push(null); continue; } peak = Math.max(peak, v); const d = (v / peak - 1) * 100; worst = Math.min(worst, d); series.push(d); }
  return { worst, series };
}

export function stats(trades, equity, capital, costs, exposure, bench) {
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const wins = trades.filter(t => t.pnl > 0), losses = trades.filter(t => t.pnl <= 0);
  const gain = sum(wins, t => t.pnl), loss = -sum(losses, t => t.pnl);
  const n = trades.length, last = bench?.findLast(v => v !== null);
  return {
    final: equity.at(-1), totalReturn: (equity.at(-1) / capital - 1) * 100,
    benchReturn: last === undefined ? null : (last / capital - 1) * 100,
    maxDrawdown: drawdown(equity, capital).worst,
    trades: n, wins: wins.length, winRate: n ? wins.length / n * 100 : null,
    avgWin: wins.length ? sum(wins, t => t.ret) / wins.length : null,
    avgLoss: losses.length ? sum(losses, t => t.ret) / losses.length : null,
    avgRet: n ? sum(trades, t => t.ret) / n : null,
    profitFactor: n && loss > 0 ? gain / loss : null,
    avgBars: n ? sum(trades, t => t.bars) / n : null,
    costs, exposure: exposure * 100,
  };
}

/** 最新交易日收盤後符合「買進」的股票，排序數字大的在前面。停牌、沒成交的不算。 */
export function screenLatest(prog, data, settings) {
  const set = { ...cleanSettings(settings), codes: settings?.codes };
  const stocks = pickUniverse(data, set);
  const latest = {};
  for (const [m, cal] of Object.entries(data.trading)) latest[m] = cal.lastIndexOf(1);
  const rows = [];
  let checked = 0, short = 0;
  for (const s of stocks) {
    const i = s.n - 1;
    if (i < 0 || s.day[i] !== latest[s.market]) continue;
    checked++;
    if (s.n < prog.need) short++;      // 歷史不夠長，指標算不出來
    const g = signals(prog, s);
    if (!g.buy[i] || g.sell[i]) continue;
    const ref = s.close[i] - s.chg[i];
    rows.push({ code: s.code, name: s.name, market: s.market, close: s.close[i], chg_pct: ref > 0 ? s.chg[i] / ref * 100 : null, volume: s.volume[i], rank: Number.isNaN(g.rank[i]) ? null : g.rank[i] });
  }
  rows.sort((a, b) => (b.rank ?? -Infinity) - (a.rank ?? -Infinity) || (a.code < b.code ? -1 : 1));
  return { rows, checked, short, date: data.dates[Math.max(...Object.values(latest))], days: data.dates.length, need: prog.need };
}
