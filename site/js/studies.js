// 線圖上可以加的指標 (studies)。每個指標：
//   { key, label, group, pane: true 表示自己一個分窗, params: [{ k, label, def, min, max, step }], build(ctx, params) }
// build 回傳 { series, fixed, levels, legend(i) => 一段一段的文字資料 }。ctx 由 workbench.js 準備。
import { sma, ema, kd, macd, rsi, bySegment } from './indicators.js';
import * as ta from './ta.js';
import { PAL, UP, DOWN, MUTED, alpha } from './colors.js';
import { fmt, lots, signed } from './format.js';
import { term } from './i18n.js';
import { isMine, cleanMine, MAX_MINE } from './indicator/key.js';

const UP_A = alpha(UP, .55), DOWN_A = alpha(DOWN, .55);
// legend 的一段：item 有顏色的數值、word 依正負變色、muted 灰字。怎麼畫由 ui/html.js 的 legendHtml 決定
const item = (label, value, color) => ({ label, value, color });
const word = (label, v, value = signed(v)) => ({ label, value, sign: v });
const muted = text => ({ muted: text });
const N = (k, label, def, min = 1, max = 250, step = 1) => ({ k, label, def, min, max, step });
const SHORT = { 息: '息', 權: '權', 權息: '權息', 減資: '減', 分割: '分' };      // K 棒下面的記號
const line = (values, color, width = 1.4, extra = {}) => ({ type: 'line', values, color, width, ...extra });
const each = (x, fn, ...src) => bySegment(x.seg, fn, ...src);

// 日期對得起來的籌碼資料：週線、月線時，買賣超加總、餘額取期末
function sums(x, rows, idx) {
  return x.group(rows, rs => rs.reduce((s, r) => (r[idx] === null ? s : (s ?? 0) + r[idx]), null));
}
function lasts(x, rows, pick) { return x.group(rows, rs => pick(rs[rs.length - 1])); }

export const STUDIES = [
  // ---------------- 疊在 K 線上 ----------------
  { key: 'ma', label: '均線', group: '趨勢', desc: '最多 6 條，填 0 就不畫',
    params: [N('a', '第 1 條', 5, 0), N('b', '第 2 條', 20, 0), N('c', '第 3 條', 60, 0), N('d', '第 4 條', 0, 0), N('e', '第 5 條', 0, 0), N('f', '第 6 條', 0, 0),
      { k: 'type', label: '算法', def: 'SMA', options: [['SMA', '簡單 SMA'], ['EMA', '指數 EMA'], ['WMA', '加權 WMA']] }],
    build(x, p) {
      const fn = { SMA: sma, EMA: ema, WMA: ta.wma }[p.type] || sma;
      const ls = ['a', 'b', 'c', 'd', 'e', 'f'].filter(k => p[k] > 0).map(k => ({ n: p[k], c: PAL[['a', 'b', 'c', 'd', 'e', 'f'].indexOf(k)], v: each(x, c => fn(c, p[k]), x.c) }));
      return { series: ls.map(l => line(l.v, l.c, 1.3)), legend: i => ls.map(l => item(`${p.type === 'SMA' ? 'MA' : p.type}${l.n}`, fmt(l.v[i]), l.c)) };
    } },
  { key: 'boll', label: '布林通道', group: '趨勢', params: [N('n', '天數', 20, 2), N('m', '倍數', 2, 0.5, 5, 0.1)],
    build(x, p) {
      const [u, m, l] = each(x, c => ta.boll(c, p.n, p.m), x.c), c = PAL[6];
      return { series: [{ type: 'band', a: u, b: l, colorUp: alpha(PAL[6], .08) }, line(u, c, 1.1), line(m, c, 1, { dash: [4, 3] }), line(l, c, 1.1)],
        legend: i => [item('上軌', fmt(u[i]), c), item('中線', fmt(m[i]), c), item('下軌', fmt(l[i]), c)] };
    } },
  { key: 'ichimoku', label: '一目均衡表', group: '趨勢', params: [N('a', '轉換線', 9, 2), N('b', '基準線', 26, 2), N('s', '先行帶 B', 52, 2)],
    build(x, p) {
      const r = ta.ichimoku(x.h, x.l, x.c, p.a, p.b, p.s);
      return { series: [{ type: 'band', a: r.spanA, b: r.spanB, colorUp: alpha(UP, .12), colorDown: alpha(DOWN, .12) },
        line(r.spanA, alpha(UP, .6), 1), line(r.spanB, alpha(DOWN, .6), 1), line(r.conv, PAL[0]), line(r.base, PAL[1]), line(r.lag, PAL[6], 1, { dash: [2, 3] })],
        legend: i => [item('轉換', fmt(r.conv[i]), PAL[0]), item('基準', fmt(r.base[i]), PAL[1]), item('遲行', fmt(r.lag[i]), PAL[6])] };
    } },
  { key: 'supertrend', label: '超級趨勢', group: '趨勢', params: [N('n', 'ATR 天數', 10, 2), N('m', '倍數', 3, 0.5, 10, 0.1)],
    build(x, p) {
      const [b, s] = each(x, (h, l, c) => ta.supertrend(h, l, c, p.n, p.m), x.h, x.l, x.c);
      return { series: [line(b, UP, 1.8), line(s, DOWN, 1.8)], legend: i => ((b[i] ?? s[i]) === null ? [muted('—')] : [word(b[i] !== null ? '多方' : '空方', b[i] !== null ? 1 : -1, fmt(b[i] ?? s[i]))]) };
    } },
  { key: 'sar', label: 'SAR 停損點', group: '趨勢', params: [N('step', '加速', 0.02, 0.005, 0.2, 0.005), N('max', '上限', 0.2, 0.05, 1, 0.05)],
    build(x, p) {
      const v = each(x, (h, l) => ta.sar(h, l, p.step, p.max), x.h, x.l);
      return { series: [{ type: 'dots', values: v, colors: v.map((s, i) => (s !== null && s < x.c[i] ? UP : DOWN)) }], legend: i => [word('SAR', v[i] === null ? 0 : x.c[i] - v[i], fmt(v[i]))] };
    } },
  { key: 'donchian', label: '唐奇安通道', group: '趨勢', desc: 'N 天內的最高、最低價', params: [N('n', '天數', 20, 2)],
    build(x, p) {
      const [u, l, m] = each(x, (h, lo) => ta.donchian(h, lo, p.n), x.h, x.l), c = PAL[2];
      return { series: [line(u, c, 1.1), line(l, c, 1.1), line(m, c, 1, { dash: [3, 4] })], legend: i => [item('高', fmt(u[i]), c), item('低', fmt(l[i]), c)] };
    } },
  { key: 'vwma', label: '成交量加權均價', group: '量價', desc: '最近 N 天大家的平均成交成本（用日資料估算）', params: [N('n', '天數', 20, 2)],
    build(x, p) { const v = each(x, (h, l, c, q) => ta.vwma(h, l, c, q, p.n), x.h, x.l, x.c, x.v); return { series: [line(v, PAL[4], 1.6)], legend: i => [item(`均價${p.n}`, fmt(v[i]), PAL[4])] }; } },
  { key: 'vol', label: '成交量', group: '量價', params: [N('n', '均量天數', 20, 0)],
    build(x, p) {
      const avg = p.n > 0 ? sma(x.v, p.n) : null;
      return { series: [{ type: 'vol', values: x.v, ma: avg, colors: x.v.map((_, i) => ((x.chg[i] ?? x.c[i] - x.o[i]) < 0 ? DOWN_A : UP_A)) }],
        legend: avg ? i => [item(`均量${p.n}`, `${lots(avg[i])} ${x.doc.market === 'US' ? '股' : '張'}`)] : null };
    } },
  { key: 'vprofile', label: '分價量', group: '量價', desc: '畫面範圍內，每個價位大約成交多少（用日資料估算）', params: [N('rows', '格數', 36, 10, 80)],
    build(x, p) {
      let last = null;
      return { series: [{ type: 'profile', calc: (a, b) => (last = ta.volumeProfile(x.bars, a, b, p.rows)) }],
        legend: () => (last ? [item('最大量價位', fmt(last.lo + last.step * (last.poc + 0.5)), PAL[3])] : []) };
    } },
  { key: 'patterns', label: 'K 線型態', group: '訊號', desc: '自動標出吞噬、錘子、晨星、紅三兵等', params: [],
    build(x) {
      const by = x.c.map((_, i) => ta.patternsAt(x.o, x.h, x.l, x.c, i).filter(k => k !== 'doji'));
      const items = by.flatMap((ks, i) => ks.map(k => ({ i, text: ta.PATTERN[k][0], color: ta.PATTERN[k][1] > 0 ? UP : DOWN, below: ta.PATTERN[k][1] > 0 })));
      return { series: [{ type: 'marks', items }], legend: i => (by[i].length ? by[i].map(k => word('', ta.PATTERN[k][1], ta.PATTERN[k][0])) : [muted('這根沒有')]) };
    } },
  { key: 'events', label: '除權息', group: '訊號', desc: '在除息、除權、減資和分割那天做記號，移過去看差多少。問號是查不到參考價', params: [],
    build(x) {
      const list = (x.events || []).filter(e => e.ref !== null || e.sure), at = new Map(list.map(e => [e.i, e]));
      const items = list.map(e => ({ i: e.i, text: SHORT[e.kind] || '？', color: e.ref === null ? MUTED : PAL[3], below: true, unsure: e.ref === null }));
      return { series: [{ type: 'marks', items }], legend: i => {
        const e = at.get(i);
        if (!e) return [muted(list.length ? `共 ${list.length} 次` : '期間內沒有')];
        if (e.ref === null) return [muted(`${e.date}　除權息或恢復交易，查不到參考價`)];
        const what = e.share ? term(e.kind) : `除${term(e.kind)}`;
        return [item(`${e.date} ${what}`, `${fmt(e.prev)} → ${fmt(e.ref)}`, PAL[3]), muted(e.cash ? `股利 ${fmt(e.prev - e.ref)} 元` : '前一天收盤 → 參考價')];
      } };
    } },
  // ---------------- 自己一個分窗 ----------------
  { key: 'kd', label: 'KD', group: '動能', pane: true, params: [N('n', '天數', 9, 2)],
    build(x, p) {
      const [k, d] = each(x, (h, l, c) => kd(h, l, c, p.n), x.h, x.l, x.c);
      return { fixed: [0, 100], levels: [20, 80], series: [line(k, PAL[1]), line(d, PAL[0])], legend: i => [item('K', fmt(k[i]), PAL[1]), item('D', fmt(d[i]), PAL[0])] };
    } },
  { key: 'macd', label: 'MACD', group: '動能', pane: true, params: [N('f', '快線', 12, 2), N('s', '慢線', 26, 3), N('g', '訊號', 9, 2)],
    build(x, p) {
      const [f, a, o] = each(x, c => macd(c, p.f, p.s, p.g), x.c);
      return { levels: [0], series: [{ type: 'hist', values: o, colors: o.map(v => (v >= 0 ? UP_A : DOWN_A)) }, line(f, PAL[1]), line(a, PAL[0])],
        legend: i => [item('DIF', fmt(f[i], 3), PAL[1]), item('DEA', fmt(a[i], 3), PAL[0]), word('OSC', o[i], fmt(o[i], 3))] };
    } },
  { key: 'rsi', label: 'RSI', group: '動能', pane: true, params: [N('a', '短天期', 6, 2), N('b', '長天期', 14, 2)],
    build(x, p) {
      const a = each(x, c => rsi(c, p.a), x.c), b = each(x, c => rsi(c, p.b), x.c);
      return { fixed: [0, 100], levels: [30, 70], series: [line(a, PAL[1]), line(b, PAL[0])], legend: i => [item(`RSI${p.a}`, fmt(a[i]), PAL[1]), item(`RSI${p.b}`, fmt(b[i]), PAL[0])] };
    } },
  { key: 'dmi', label: 'DMI / ADX', group: '動能', desc: 'ADX 越高代表趨勢越明顯，不分漲跌', pane: true, params: [N('n', '天數', 14, 2)],
    build(x, p) {
      const [a, b, c] = each(x, (h, l, z) => ta.dmi(h, l, z, p.n), x.h, x.l, x.c);
      return { levels: [25], series: [line(a, UP), line(b, DOWN), line(c, PAL[3], 1.8)], legend: i => [item('+DI', fmt(a[i], 1), UP), item('−DI', fmt(b[i], 1), DOWN), item('ADX', fmt(c[i], 1), PAL[3])] };
    } },
  ...[
    ['cci', 'CCI', '動能', 20, (x, n) => each(x, (h, l, c) => ta.cci(h, l, c, n), x.h, x.l, x.c), { levels: [-100, 100] }],
    ['wr', '威廉 %R', '動能', 14, (x, n) => each(x, (h, l, c) => ta.williams(h, l, c, n), x.h, x.l, x.c), { fixed: [-100, 0], levels: [-80, -20] }],
    ['roc', '變動率 ROC %', '動能', 12, (x, n) => each(x, c => ta.roc(c, n), x.c), { levels: [0] }],
    ['bias', '乖離率 %', '動能', 20, (x, n) => each(x, c => ta.bias(c, n), x.c), { levels: [0] }],
    ['psy', '心理線 PSY', '動能', 12, (x, n) => each(x, c => ta.psy(c, n), x.c), { fixed: [0, 100], levels: [25, 75] }],
    ['mfi', '資金流量 MFI', '量價', 14, (x, n) => each(x, (h, l, c, v) => ta.mfi(h, l, c, v, n), x.h, x.l, x.c, x.v), { fixed: [0, 100], levels: [20, 80] }],
    ['atr', '波動 ATR', '波動', 14, (x, n) => each(x, (h, l, c) => ta.atr(h, l, c, n), x.h, x.l, x.c), {}],
  ].map(([key, label, group, def, fn, opt]) => ({ key, label, group, pane: true, params: [N('n', '天數', def, 2)],
    build(x, p) { const v = fn(x, p.n); return { ...opt, series: [line(v, PAL[0], 1.5)], legend: i => [item(`${p.n} 天`, fmt(v[i]), PAL[0])] }; } })),
  { key: 'bollbw', label: '布林帶寬 %', group: '波動', desc: '通道越窄代表波動越小', pane: true, params: [N('n', '天數', 20, 2)],
    build(x, p) {
      const [u, m, l] = each(x, c => ta.boll(c, p.n, 2), x.c), v = u.map((a, i) => (a === null || !m[i] ? null : (a - l[i]) / m[i] * 100));
      return { series: [line(v, PAL[6], 1.5)], legend: i => [item('帶寬', `${fmt(v[i])}%`, PAL[6])] };
    } },
  { key: 'obv', label: '能量潮 OBV', group: '量價', pane: true, params: [],
    build(x) { const v = each(x, (c, q) => ta.obv(c, q), x.c, x.v); return { series: [line(v, PAL[2], 1.5)], legend: i => [item('OBV', lots(v[i]), PAL[2])] }; } },
  // ---------------- 籌碼 ----------------
  { key: 'insti', label: '三大法人', group: '籌碼', desc: '上市股票要先接上 FinMind token', pane: true, params: [],
    build(x) {
      const r = x.doc.insti || [];
      if (!r.length) return { series: [{ type: 'hist', values: x.c.map(() => null) }], legend: () => [muted(x.doc.market === 'TWSE' ? '上市股票要按上方「完整歷史」接上 FinMind token 才有' : '還沒有資料')] };
      const [f, t, d, a] = [1, 2, 3, 4].map(k => sums(x, r, k));
      return { levels: [0], series: [{ type: 'hist', values: a, colors: a.map(v => (v >= 0 ? UP_A : DOWN_A)) }], legend: i => [word('外資', f[i]), word('投信', t[i]), word('自營', d[i]), word('合計', a[i])] };
    } },
  { key: 'insticum', label: '法人累計買賣超', group: '籌碼', desc: '從資料第一天開始累加，上市股票要先接上 FinMind token', pane: true, params: [],
    build(x) {
      const r = x.doc.insti || [];
      if (!r.length) return { series: [{ type: 'hist', values: x.c.map(() => null) }], legend: () => [muted('上市股票要按上方「完整歷史」接上 FinMind token 才有')] };
      const cum = k => { let s = 0; return sums(x, r, k).map(v => (s += v ?? 0)); };
      const f = cum(1), t = cum(2), d = cum(3);
      return { levels: [0], series: [line(f, PAL[0], 1.6), line(t, PAL[1], 1.6), line(d, PAL[2], 1.6)], legend: i => [item('外資', signed(f[i]), PAL[0]), item('投信', signed(t[i]), PAL[1]), item('自營', signed(d[i]), PAL[2])] };
    } },
  { key: 'margin', label: '融資餘額', group: '籌碼', pane: true, params: [],
    build(x) {
      const m = lasts(x, x.doc.margin || [], r => r[1]), diff = m.map((v, i) => (i && v !== null && m[i - 1] !== null ? v - m[i - 1] : null));
      return { series: [{ type: 'area', connect: true, values: m, color: PAL[3], width: 1.5, fill: alpha(PAL[3], .2) }], legend: i => (m[i] === null ? [muted('—')] : [item('張', lots(m[i]), PAL[3]), word('增減', diff[i])]) };
    } },
  { key: 'short', label: '融券與券資比', group: '籌碼', desc: '券資比 = 融券 ÷ 融資。線是融券張數', pane: true, params: [],
    build(x) {
      const rs = x.doc.margin || [], s = lasts(x, rs, r => r[3]), q = lasts(x, rs, r => (r[1] ? r[3] / r[1] * 100 : null));
      return { series: [{ type: 'area', connect: true, values: s, color: PAL[0], width: 1.5, fill: alpha(PAL[0], .2) }], legend: i => (s[i] === null ? [muted('—')] : [item('融券', `${lots(s[i])} 張`, PAL[0]), item('券資比', `${fmt(q[i])}%`)]) };
    } },
  { key: 'sbl', label: '借券賣出餘額', group: '籌碼', desc: '法人借股票放空的張數，只有上櫃股票', pane: true, params: [],
    build(x) {
      const v = lasts(x, x.doc.sbl || [], r => r[1]);
      return { series: [{ type: 'area', connect: true, values: v, color: PAL[4], width: 1.5, fill: alpha(PAL[4], .18) }], legend: i => (v[i] === null ? [muted((x.doc.sbl || []).length ? '這天還沒開始累積' : '只有上櫃股票有資料')] : [item('張', lots(v[i]), PAL[4])]) };
    } },
  { key: 'holders', label: '大戶持股 %', group: '籌碼', desc: '集保每週公布一次，上市、上櫃都有', pane: true, params: [],
    build(x) {
      const rs = x.doc.holders || [], a = lasts(x, rs, r => r[2]), b = lasts(x, rs, r => r[1]), step = v => { let k = null; return v.map(z => (k = z ?? k)); };
      const A = step(a), B = step(b);
      return { series: [line(A, PAL[1], 1.8), line(B, PAL[0], 1.8)], legend: i => (A[i] === null ? [muted(rs.length ? `從 ${rs[0][0]} 開始累積` : '還沒有資料')] : [item('千張以上', `${fmt(A[i])}%`, PAL[1]), item('400 張以上', `${fmt(B[i])}%`, PAL[0])]) };
    } },
];
export const STUDY = Object.fromEntries(STUDIES.map(s => [s.key, s]));
export const DEFAULT_STUDIES = ['ma', 'events', 'vol', 'kd', 'macd'].map(key => ({ key, p: {} }));

/** 補上預設值，把超出範圍或看不懂的參數改回來 */
export function cleanParams(key, p = {}) {
  const out = {};
  for (const d of STUDY[key].params) {
    const v = p?.[d.k];
    if (d.options) out[d.k] = d.options.some(o => o[0] === v) ? v : d.def;
    else { const n = Number(v); out[d.k] = v !== '' && v !== undefined && v !== null && Number.isFinite(n) ? Math.min(d.max, Math.max(d.min, d.step >= 1 ? Math.round(n) : n)) : d.def; }
  }
  return out;
}
export function cleanStudies(list) {
  if (!Array.isArray(list)) return structuredClone(DEFAULT_STUDIES);
  const seen = new Set(); let mine = 0;
  return list.filter(s => s && (STUDY[s.key] || (isMine(s.key) && cleanMine(s) && ++mine <= MAX_MINE)) && !seen.has(s.key) && seen.add(s.key)).slice(0, 16)
    .map(s => cleanMine(s) || ({ key: s.key, p: cleanParams(s.key, s.p), ...(s.h > 0 ? { h: Math.min(600, Number(s.h)) } : {}) }));
}
