// 財報頁的計算：同產業排名、本益比區間、季報年增。畫面在 ui/fundView.js。
import { freshRows } from './screener.js';
import { common } from './market.js';

export const isNum = v => v !== null && v !== undefined && Number.isFinite(v);
const QS = [0.1, 0.3, 0.5, 0.7, 0.9];

export const quantile = (sorted, q) => {
  if (!sorted.length) return null;
  const p = (sorted.length - 1) * q, i = Math.floor(p);
  return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (p - i);
};

/** 區間圖的數字。per: [日期, 本益比, 淨值比]，closes: Map(日期 → 收盤)。每條線 = 固定倍數 × 當天的每股盈餘（或淨值） */
export function bands(per, closes, key = 'pe', from = '') {
  const k = key === 'pb' ? 2 : 1, rows = per.filter(r => r[0] >= from && closes.has(r[0]));
  const got = rows.filter(r => isNum(r[k])).map(r => r[k]).sort((a, b) => a - b);
  if (got.length < 60) return null;
  const mult = QS.map(q => quantile(got, q)), now = rows.at(-1)?.[k] ?? null;
  const base = rows.map(r => (isNum(r[k]) ? closes.get(r[0]) / r[k] : null));
  return { dates: rows.map(r => r[0]), close: rows.map(r => closes.get(r[0])), base, mult, now, lines: mult.map(m => base.map(b => (b === null ? null : b * m))),
    below: now === null ? null : Math.round(got.filter(v => v < now).length / got.length * 100), days: got.length };
}

// 數值 → 橫條上的位置 (0~100)。兩端各 5% 的極端值擠在邊上，其他公司才分得開
function spot(sorted) {
  const a = quantile(sorted, 0.05), b = quantile(sorted, 0.95);
  return v => (b > a ? Math.max(0, Math.min(100, (v - a) / (b - a) * 100)) : 50);
}

/** 在同產業裡的位置：由低到高排第幾、共幾家、中位數 */
export function rankIn(rows, key, code) {
  const l = rows.filter(r => isNum(r[key])).sort((a, b) => a[key] - b[key]), i = l.findIndex(r => r.code === code);
  return i < 0 || l.length < 3 ? null : { rank: i + 1, n: l.length, mid: quantile(l.map(r => r[key]), 0.5), list: l, at: spot(l.map(r => r[key])) };
}

/** 同產業比較的項目：[欄位, 名稱, 單位, 說明] */
export const PEER = [['pe', '本益比', '倍', '越低代表股價相對獲利越便宜'], ['pb', '股價淨值比', '倍', ''], ['yield', '殖利率', '%', ''], ['roe', '近四季 ROE', '%', '股東的錢一年賺多少，用淨值比 ÷ 本益比算'], ['gm', '毛利率', '%', ''], ['om', '營業利益率', '%', '本業賺錢的能力'], ['nm', '稅後純益率', '%', ''], ['rev_cum_yoy', '今年累計營收年增', '%', '']];
export const peerRows = (snapshot, industry) => freshRows(snapshot.stocks).filter(r => common(r) && r.industry === industry);

/** 某檔股票過去 years 年的本益比 (pe) 或淨值比 (pb) 區間。per 來自 FinMind，bars 是日 K */
export function river(per, bars, key, years) {
  const end = per.at(-1)?.[0] || '', from = end ? `${Number(end.slice(0, 4)) - years}${end.slice(4)}` : '';
  return bands(per, new Map(bars.map(b => [b[0], b[4]])), key, from);
}

/** 單季財報最近 n 季。fin 每列：[季, 營收, 毛利, 營業利益, 淨利, EPS]，金額單位是億 */
export function quarters(fin, n) {
  const rows = fin.slice(-n), base = fin.length - rows.length;
  const ratio = i => rows.map(r => (isNum(r[i]) && r[1] ? r[i] / r[1] * 100 : null));
  // 跟去年同一季比
  const yoy = (i, k) => { const now = fin[base + i], p = fin.find(r => r[0] === `${Number(now[0].slice(0, 4)) - 1}${now[0].slice(4)}`); return p && p[k] > 0 && isNum(now[k]) ? (now[k] / p[k] - 1) * 100 : null; };
  return { rows, yoy, gross: ratio(2), operating: ratio(3), net: ratio(4) };
}
