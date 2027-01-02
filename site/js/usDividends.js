// 美股的股利：FinMind 沒有美股的配息資料，但日 K 裡有兩種收盤價：Close 只還原拆股，Adj_Close 連股利也還原。
// 每次除息，除息日以前的 Adj_Close 都會乘上「1 − 股利 ÷ 前一天收盤」，所以比兩者的比值在哪天變了、變多少，就能反推除息日和每股股利。
// 用可口可樂 2026 年 9 月和 12 月各配 0.53 美元、蘋果 1987 年第一次配息核對過。
//
// 限制：
//   * 收盤價只有兩位小數。每次股利不到股價萬分之一左右的（例如輝達）看不出來，會漏掉。
//   * 分拆出子公司也會反映在還原價裡，看起來就像一次很大的股利。
//   * 金額是拆股還原後的每股美元，還沒扣稅。

/** 美國公司發股利給台灣人，會先扣 30% 的稅。台美避免雙重課稅的法案 2026 年 12 月還在美國國會，生效的話要改這裡。ADR 照公司所在國家的稅率，不是 30% */
export const WITHHOLD = 0.3;

const digits = v => { const s = String(v), i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
/** 四捨五入最多差多少（相對值）。至少當作兩位小數：94.7 是 94.70 */
const blur = v => 0.5 * 10 ** -Math.max(2, digits(v)) / v;

/**
 * bars：longHistory.toUs 的格式，照日期排。回傳 { ok, list: [[除息日, 每股股利（稅前）]] }。
 * ok = false：還原價有缺，或跟收盤價對不起來，反推不出來，不要用。
 */
export function usDividends(bars) {
  if (bars.length < 2 || bars.some(b => !(b[6] > 0))) return { ok: false, list: [] };
  const f = bars.map(b => b[6] / b[4]), e = bars.map(b => blur(b[6]) + blur(b[4])), cuts = [];
  for (let i = 1; i < bars.length; i++) {
    const step = f[i] / f[i - 1] - 1, noise = (e[i] + e[i - 1]) * 1.05;
    if (step < -noise) return { ok: false, list: [] };      // 比值只會越來越接近 1，變小就是資料有問題
    if (step > noise) cuts.push(i);
  }
  // 兩次除息中間的比值應該都一樣，取平均把四捨五入的誤差磨掉
  const edge = [0, ...cuts, bars.length], mean = edge.slice(0, -1).map((a, k) => { let s = 0; for (let i = a; i < edge[k + 1]; i++) s += f[i]; return s / (edge[k + 1] - a); });
  if (mean.at(-1) > 1.001) return { ok: false, list: [] };
  return { ok: true, list: cuts.map((i, k) => [bars[i][0], Math.round(bars[i - 1][4] * (1 - mean[k] / mean[k + 1]) * 1e4) / 1e4]).filter(x => x[1] > 0) };
}
