// 中文策略用到自己寫的指標時：先在隔離區把每一檔的指標算好 (withMine)，再把數字交給回測引擎 (attach)。
// 隔離區送回來的東西當作不可信：股票代號、根數、每一個數字都要檢查。
import { factors } from './pine/market.js';

/**
 * 每一檔股票多一個 mine：照 prog.mine 的順序，每條線一個陣列。
 * 隔離區用的是分割、減資換算過的股價，畫在股價上的線要除回去，才能跟當天真正的收盤價比。
 */
export function attach(prog, data, results) {
  const by = new Map(results.map(r => [r.name, new Map((Array.isArray(r.rows) ? r.rows : []).filter(x => x && typeof x.c === 'string').map(x => [x.c, x]))]));
  return { ...data, stocks: data.stocks.map(s => {
    let f = null;
    const mine = prog.mine.map(m => {
      const out = new Float64Array(s.n).fill(NaN), row = by.get(m.name)?.get(s.code), k = prog.indicators.find(x => x.name === m.name).lines.indexOf(m.id), v = row?.v?.[k];
      if (!Array.isArray(v)) return out;
      if (m.over) f ??= factors(s).f;
      for (let i = 0; i < Math.min(s.n, v.length); i++) if (typeof v[i] === 'number' && Number.isFinite(v[i]) && Math.abs(v[i]) < 1e15) out[i] = m.over ? v[i] / f[i] : v[i];
      return out;
    });
    return { ...s, mine };
  }) };
}
