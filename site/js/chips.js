// 籌碼雷達的計算：把集保大戶、融資融券、法人、借券、券商進出放在一起看。畫面在 ui/chipsView.js。
import { pct, lots, signed } from './format.js';
import { freshRows } from './screener.js';
import { common, industriesOf } from './market.js';

export const QUADS = [
  { key: 'upless', name: '價漲資減', sub: '股價漲，融資在退', test: (p, m) => p > 0 && m < 0 },
  { key: 'upmore', name: '價漲資增', sub: '股價漲，融資也追進', test: (p, m) => p > 0 && m > 0 },
  { key: 'dnmore', name: '價跌資增', sub: '股價跌，融資還在接', test: (p, m) => p < 0 && m > 0 },
  { key: 'dnless', name: '價跌資減', sub: '股價跌，融資在砍', test: (p, m) => p < 0 && m < 0 },
];

/** 融資融券晚上才公布：還在用前一天的數字時，回傳要標在畫面上的說明；都是最新的就回傳空字串 */
export function marginNote(rows, date) {
  const day = mk => rows.filter(r => r.market === mk && r.margin !== null && r.margin !== undefined).reduce((m, r) => { const d = r.margin_date || date; return d > m ? d : m; }, '');
  const a = day('TWSE'), b = day('TPEx'), md = d => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '沒有資料');
  if ((!a || a === date) && (!b || b === date)) return '';
  return a === b || !a || !b ? `融資融券用 ${md(a || b)} 的，當天的晚上才公布` : `融資融券：上市 ${md(a)}、上櫃 ${md(b)}，當天的晚上才公布`;
}

/** 個股籌碼健檢：每一項都列出實際數字和判斷標準。good: 1 偏多、−1 偏空、0 中性、null 沒資料 */
export function chipCheck(s) {
  const has = k => s[k] !== undefined && s[k] !== null, out = [];
  const add = (name, ok, good, text, rule) => out.push({ name, good: ok ? good() : null, text: ok ? text() : '沒有資料', rule });
  add('大戶', has('big1000_chg'), () => Math.sign(Math.abs(s.big1000_chg) >= 0.1 ? s.big1000_chg : 0), () => `千張大戶 ${s.big1000.toFixed(2)}%，比上週 ${s.big1000_chg > 0 ? '+' : ''}${s.big1000_chg.toFixed(2)}`, '千張大戶持股比上週多 0.1 個百分點以上');
  if (out[0].good === null && has('big1000')) Object.assign(out[0], { text: `千張大戶 ${s.big1000.toFixed(2)}%，下週起可比較增減` });
  add('散戶', has('retail_chg'), () => -Math.sign(Math.abs(s.retail_chg) >= 0.1 ? s.retail_chg : 0), () => `10 張以下 ${s.retail.toFixed(2)}%，比上週 ${s.retail_chg > 0 ? '+' : ''}${s.retail_chg.toFixed(2)}`, '10 張以下持股比上週少 0.1 個百分點以上');
  if (out[1].good === null && has('retail')) Object.assign(out[1], { text: `10 張以下 ${s.retail.toFixed(2)}%，下週起可比較增減` });
  add('融資', has('margin_pct_5d'), () => (s.margin_pct_5d <= -3 ? 1 : s.margin_pct_5d >= 5 ? -1 : 0), () => `${s.margin_date ? `到 ${+s.margin_date.slice(5, 7)}/${+s.margin_date.slice(8, 10)}，` : ''}5 日 ${pct(s.margin_pct_5d)}${has('margin_cap') ? `，佔股本 ${s.margin_cap.toFixed(2)}%` : ''}`, '5 日減少 3% 以上算偏多，增加 5% 以上算偏空');
  add('券資比', has('short_ratio'), () => 0, () => `${s.short_ratio.toFixed(2)}%${s.short_ratio >= 30 ? '，偏高' : ''}`, '只提示高低，不計分');
  add('法人', has('insti_5d') && s.volume > 0, () => { const q = s.insti_5d / (s.vol_ma20 || s.volume) / 5 * 100; return q >= 5 ? 1 : q <= -5 ? -1 : 0; }, () => `5 日合計 ${signed(s.insti_5d)} 張${s.insti_streak ? `，連${s.insti_streak > 0 ? '買' : '賣'} ${Math.abs(s.insti_streak)} 天` : ''}`, '5 日買賣超佔均量 5% 以上');
  if (s.market === 'TPEx') add('借券賣出', has('sbl_chg') && s.volume > 0, () => { const q = s.sbl_chg / s.volume * 100; return q >= 3 ? -1 : q <= -3 ? 1 : 0; }, () => `${lots(s.sbl)} 張，當天 ${signed(s.sbl_chg)}`, '當天增減佔成交量 3% 以上');
  return out;
}

/** 可以選的股票和產業 */
export function chipUniverse(snapshot) { const rows = freshRows(snapshot.stocks).filter(common); return { rows, industries: industriesOf(rows) }; }
/** f: { ind 產業, min 成交值下限（億） } */
/** f: { ind 產業, min 成交值至少幾億, only 只留這些代號 (Set) } */
export const chipPool = (rows, f) => rows.filter(r => (!f.ind || r.industry === f.ind) && (r.value || 0) >= f.min && (!f.only || f.only.has(r.code)));
export const topBy = (rows, k, dir = -1, n = 30) => rows.filter(r => r[k] !== undefined && r[k] !== null).sort((a, b) => (a[k] - b[k]) * dir).slice(0, n);

/** 價資四象限。span: 5 或 20 天 */
export function quadrants(pool, span) {
  const px = span === 5 ? 'chg5' : 'chg20', mg = span === 5 ? 'margin_pct_5d' : 'margin_pct_20d', rows = pool.filter(r => r[px] !== undefined && r[mg] !== undefined);
  return { px, mg, rows, groups: QUADS.map(q => {
    const l = rows.filter(r => q.test(r[px], r[mg]));
    return { ...q, count: l.length, top: l.sort((a, b) => Math.abs(b[px]) + Math.abs(b[mg]) - Math.abs(a[px]) - Math.abs(a[mg])).slice(0, 8) };
  }) };
}
/** 散佈圖的軸要畫到多大：蓋住 p 比例的股票，極端值擠在邊上 */
export function axisMax(rows, k, p) { const v = rows.map(r => Math.abs(r[k])).sort((a, b) => a - b); return Math.max(3, v[Math.floor(v.length * p)] || 3) * 1.05; }

/** 產業資金：最近 5 天佔全市場成交值的比重，跟再之前 20 天比。m 是 market.json */
export function moneyFlow(m) {
  const N = m.days.length, tot = i => Object.values(m.industries).reduce((s, x) => s + x.line[i][1], 0);
  const share = (x, a, b) => { let s = 0, t = 0; for (let i = Math.max(0, a); i <= b; i++) { s += x.line[i][1]; t += tot(i); } return t ? s / t * 100 : 0; };
  return Object.entries(m.industries).map(([name, x]) => { const c = k => (N > k ? (x.line[N - 1][0] / x.line[N - 1 - k][0] - 1) * 100 : null), now = share(x, N - 5, N - 1), was = share(x, N - 25, N - 6); return { name, n: x.n, d1: c(1), d5: c(5), d20: c(20), now, chg: now - was, line: x.line.slice(-60).map(q => q[0]) }; }).sort((a, b) => b.chg - a.chg);
}

/** 券商進出：每檔的券商照買賣超由多到少，附上最大值給畫面定比例 */
export const brokerFlows = (list, ind, byCode) => list.filter(s => !ind || byCode.get(s.code)?.industry === ind).map(s => ({
  code: s.code, name: s.name, date: s.date, max: Math.max(...s.rows.map(r => Math.abs(r[1] - r[2])), 1),
  rows: s.rows.map(r => ({ name: r[0], buy: r[1], sell: r[2], net: r[1] - r[2] })).sort((a, b) => b.net - a.net) }));
