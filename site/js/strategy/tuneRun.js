// 試不同數字，在背景執行緒裡做的部分：把時段切成兩段，每一組數字在兩段各回測一次。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 前面一段拿來挑（挑選段），後面一段拿來檢查（驗證段）。兩段各自從頭開始，本金一樣、手上都沒有股票。
//   * 挑選段看不到驗證段的任何資料。驗證段開始之前的資料只拿來算指標。
//   * 每一組都從同一天開始比：天數最長的那一組算得出訊號的那天。
//   * 每一段的數字，跟用同一個時段單獨回測一次完全一樣。
import { compile } from './lang.js';
import { backtest, runSettings, inPeriod } from './backtest.js';
import { prepare } from './pine/market.js';
import { summarize } from './pine/result.js';

export const MIN_DAYS = 20;            // 一段最少幾個交易日
export const SHARES = [50, 60, 70, 80];
const PINE_BARS = 1.2e6;               // Pine 比較慢，全部加起來最多跑幾根 K 線（一般電腦大約 2 分鐘）

/** 日期和比例 → 兩段 [{ start, end, days }] */
export function split(dates, share) {
  const n = dates.length, k = Math.round(n * share / 100);
  if (k < MIN_DAYS || n - k < MIN_DAYS) throw new Error(`這段時間扣掉算指標要用的，只剩 ${n} 個交易日，切成兩段太短了（一段最少 ${MIN_DAYS} 天）。請選長一點的時段，或把天數改短`);
  return [[0, k - 1], [k, n - 1]].map(([a, b]) => ({ start: dates[a], end: dates[b], days: b - a + 1 }));
}
const within = (settings, { start, end }) => ({ ...settings, period: 'custom', start, end });

/** 一次回測的結果，只留比較要用的 */
const pack = r => (r.stats ? { ret: r.stats.totalReturn, dd: r.stats.maxDrawdown, n: r.trades.length + r.open.length, win: r.stats.winRate, pf: r.stats.profitFactor } : { error: r.failed?.[0]?.message || '' });
const about = (parts, first) => ({ parts: parts.map((p, i) => ({ ...p, bench: first[i]?.stats?.benchReturn ?? null })), bench: first[1]?.bench?.name || null, settings: first[1]?.settings });
const attempt = f => { try { return f(); } catch (err) { return { error: err.message }; } };
/** 每一組都失敗：直接說原因 */
function finish(rows, parts, first, more) {
  if (rows.every(r => r.some(p => p.error !== undefined))) throw new Error(rows[0].find(p => p.error !== undefined).error || '每一組都跑不起來');
  return { rows, ...about(parts, first), ...more };
}

/** 中文寫法：全部跑完。每跑完一組叫一次 onDone(第幾組, 共幾組) */
export function sweep(sources, data, settings, share, onDone = () => {}) {
  const progs = sources.map(s => compile(s).prog), slow = progs.reduce((a, b) => (b.need > a.need ? b : a));
  const whole = backtest(slow, data, settings), parts = split(whole.dates, share), first = [];
  const rows = progs.map((prog, i) => {
    const row = parts.map((p, k) => attempt(() => { const r = backtest(prog, data, within(settings, p)); first[k] ??= r; return pack(r); }));
    onDone(i + 1, progs.length);
    return row;
  });
  return finish(rows, parts, first, { stocks: whole.stocks, late: whole.late });
}

/** Pine：準備兩段的資料，真正的計算在隔離區 */
export function pineParts(data, settings, share, count) {
  const set = runSettings(settings), p = inPeriod(data, set), parts = split(p.data.dates.slice(p.from), share);
  const jobs = parts.map(x => prepare(data, within(settings, x))), bars = jobs.reduce((n, j) => n + j.stocks.reduce((m, s) => m + s.close.length, 0), 0), most = Math.floor(PINE_BARS / bars);
  if (count > most) throw new Error(most < 2 ? 'Pine 是一檔一檔跑，這麼多檔一次試很多組會太久。請選「單一股票」，或股票少一點的自選清單' : `Pine 是一檔一檔跑，${jobs[1].stocks.length} 檔一次最多試 ${most} 組，現在有 ${count} 組。請縮小範圍，或改選「單一股票」`);
  return { parts, jobs };
}
/** sets：每一組的 [挑選段的 rows, 驗證段的 rows] */
export function pineRows(data, settings, parts, sets) {
  const first = [];
  const rows = sets.map(pair => parts.map((p, k) => attempt(() => { const r = summarize(data, within(settings, p), pair[k], 'backtest'); if (r.stats) first[k] ??= r; return pack(r); })));
  return finish(rows, parts, first, { stocks: first[1]?.stocks || 0, late: first[0]?.late || null });
}
