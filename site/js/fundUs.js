// 美股財報的計算。資料是美國證管會 (SEC) 公開的申報數字，fetcher/iex/fin.py 整理，一檔一個小檔。畫面在 ui/fundUsView.js。
// 每一列：[季底或年底, 營收, 毛利, 營業利益, 淨利, 每股盈餘, 股東權益, 這一季是不是推算的]，單位是美元。
import { isNum as has } from './fundamentals.js';

const DAY = 864e5, gap = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;
/** 大約一年前的那一列：會計年度的結帳日每年會差幾天 */
const yearAgo = (rows, i) => rows.find(r => { const d = gap(r[0], rows[i][0]); return d > 350 && d < 380; });

/** 表格和圖要的數字，新的在後面。k 是 'q' 單季或 'y' 全年，n 是最近幾期 */
export function table(doc, k, n) {
  const all = doc?.[k] || [], from = Math.max(0, all.length - n);
  return all.slice(from).map((r, j) => {
    const [end, rev, gross, op, net, eps, equity, est] = r, p = yearAgo(all, from + j), rate = v => (has(v) && rev > 0 ? v / rev * 100 : null);
    return { end, rev, op, net, eps, equity, est: Boolean(est), gm: rate(gross), om: rate(op), nm: rate(net), yoy: p && p[1] > 0 && has(rev) ? (rev / p[1] - 1) * 100 : null };
  });
}

/**
 * 最近四季合起來的數字。少一季就不算，不拿別的湊。close：現在的股價（美元）。
 * pe 是 null 時，why 說為什麼：loss 虧損、many 同公司有好幾種股票、split 之後拆過股、short 不到四季
 */
export function trailing(doc, close) {
  const q = (doc?.q || []).slice(-4), whole = q.length === 4 && gap(q[0][0], q[3][0]) < 290, sum = i => (whole && q.every(r => has(r[i])) ? q.reduce((a, r) => a + r[i], 0) : null);
  const eps = sum(5), net = sum(4), eq = [...(doc?.q || [])].reverse().find(r => has(r[6]))?.[6] ?? null;
  const why = doc?.many ? 'many' : doc?.split ? 'split' : eps === null ? 'short' : eps <= 0 ? 'loss' : null;
  return { rev: sum(1), net, eps, pe: why || !(close > 0) ? null : close / eps, why, roe: net !== null && eq > 0 ? net / eq * 100 : null, end: q.at(-1)?.[0] ?? null };
}
/** 申報紀錄的網址 (SEC EDGAR) */
export const filings = doc => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${String(Number(doc.cik)).padStart(10, '0')}&type=10-&dateb=&owner=include&count=40`;
