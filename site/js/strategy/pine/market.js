// 把台股資料整理成 Pine 看得懂的樣子（在我們自己的背景執行緒跑，不是隔離區）。
import { taxRate, isUsRun, runSettings, feeOf, inPeriod } from '../backtest.js';
import { isUs } from '../../stockPages.js';
import { firstOn } from '../period.js';

/** 升降單位：股票看價位，ETF 等 0 開頭的只有兩級；美股是 1 美分，1 美元以下更細 */
export function tickOf(code, price) {
  if (isUs(code)) return price < 1 ? 0.0001 : 0.01;
  if (/^0/.test(code)) return price < 50 ? 0.01 : 0.05;
  return price < 10 ? 0.01 : price < 50 ? 0.05 : price < 100 ? 0.1 : price < 500 ? 0.5 : price < 1000 ? 1 : 5;
}

/**
 * 分割、減資之前的價格換算成現在的基準（TradingView 的預設圖也是這樣），不然 Pine 會以為一天漲跌好幾成。
 * 除權息不調整。判斷方法跟 engine.js 的 segments 一樣。成交量從張換成股。
 */
export function adjusted(s) {
  const f = new Float64Array(s.n).fill(1);
  let k = 1, breaks = 0, breakAt = 0;
  for (let i = s.n - 1; i > 0; i--) {
    f[i] = k;
    const r = (s.close[i] - (Number.isNaN(s.chg[i]) ? 0 : s.chg[i])) / s.close[i - 1];
    if (r < 0.8 || r > 1.25) { k *= r; breaks++; breakAt ||= i; }
  }
  if (s.n) f[0] = k;
  const px = a => Array.from(a, (v, i) => (f[i] === 1 ? v : Math.round(v * f[i] * 1e4) / 1e4));
  return {
    code: s.code, name: s.name, market: s.market, day: Array.from(s.day), breaks, breakAt,   // 分割、減資幾次，最後一次是第幾根
    open: px(s.open), high: px(s.high), low: px(s.low), close: px(s.close),
    volume: Array.from(s.volume, (v, i) => (Number.isNaN(v) ? 0 : Math.round(v * 1000 / f[i]))),
    // Pine 整段歷史只有一個升降單位，而且會把停損停利價湊上去。用這段期間最低價的單位：如果用現在的（台積電是 5 元），二十年前 14 元買、13.2 元停損會變成 10 元才賣
    tick: tickOf(s.code, s.close.reduce((m, v, i) => Math.min(m, v * f[i]), Infinity)),
  };
}

/**
 * 把手續費、證交稅、滑價換成 Pine 的「每次成交收百分之幾」，讓程式算下一次買幾股時知道錢已經變少。
 * 不這樣做的話，交易幾百次以後 Pine 以為的錢會比真的多很多倍。結果頁的成本另外照實算，不用這個數字。
 */
export function costPct(code, set) {
  const { rate, min } = feeOf(set);
  return ((rate ? Math.max(rate, min / set.capital) : 0) + set.slippage / 100 + taxRate(code) / 2) * 100;
}

/** 蓋掉程式裡 strategy() 寫的本金和成本。twCost：每一檔改用 costPct */
export const costJob = (settings, indicator) => (indicator || settings.cost === 'script' ? { override: {} }
  : { override: { initial_capital: runSettings(settings).capital, slippage: 0, commission_type: 'percent' }, twCost: true });

/** 選股只看今天，不管時段 */
export const spanOf = (data, set, mode) => inPeriod(data, mode === 'screen' ? { ...set, period: 'all' } : set);

/** 給隔離區的資料。每檔的 from 是第幾根 K 線之後才准下單，之前的只拿來算指標 */
export function prepare(whole, settings, mode) {
  const set = runSettings(settings), { data, stocks, from } = spanOf(whole, set, mode);
  // 隔離區會把這個時間加 9 小時當開盤。美股用紐約時區，要落在當天的盤中，日期才不會少一天
  const zero = isUsRun(set) ? 'T05:30:00Z' : 'T00:00:00+08:00';
  return { days: data.dates.map(d => Date.parse(d + zero)), stocks: stocks.map(s => ({ ...adjusted(s), from: firstOn(s.day, from), pct: costPct(s.code, set) })) };
}
