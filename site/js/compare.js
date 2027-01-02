// 股票比一比的計算：幾檔台股或 ETF 並排看。畫面在 ui/compareView.js。
//
// 每個數字都跟原本那一頁用同一份來源和算法，兩邊才不會不一樣：
//   漲跌、籌碼   選股和籌碼頁的 snapshot.json（還原的用 adj.json）      估值、季報、營收   財報頁
//   走勢         線圖的「比較」(workbench.js)：選好期間，從第一天的收盤價算起
// 只標出哪個數字最大、最小，不打分數，也不說哪一檔比較好。
import { prices, SPANS as CHART_SPANS, spanBars, changeFrom } from './workbench.js';
import { segmentStarts } from './indicators.js';
import { adjustRows, quarterName } from './screener.js';
import { common, calendar } from './market.js';
import { isUs } from './stockPages.js';
import { has, fmt, pct, signed, lots } from './format.js';

export const MAX = 5;
export const SPANS = [['1m', '1 月', 1], ...CHART_SPANS], DEFAULT_SPAN = '3m';
/** 本站自己的股價不到一年。更長的期間要接 token 才列出來 */
export const spansFor = long => SPANS.filter(([, , n]) => long || n <= 6);
const CODE = /^[0-9A-Z.-]{1,8}$/;
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const isEtf = s => s.industry === 'ETF' || /^00/.test(s.code);

// ---------- 網址 ----------
/** 網址裡的代號 → { codes 可以比的, us 美股, unknown 找不到的, over 超過幾檔 } */
export function pick(list, byCode) {
  const all = [...new Set(list.filter(c => CODE.test(c)))], known = all.filter(c => byCode.has(c)), us = all.filter(c => !byCode.has(c) && isUs(c));
  return { codes: known.slice(0, MAX), us, unknown: all.filter(c => !byCode.has(c) && !isUs(c)), over: Math.max(0, known.length - MAX) };
}
/** 分享出去，別人打開看到的是同一張 */
export function href(codes, { span = DEFAULT_SPAN, adj = false } = {}) {
  const q = [span !== DEFAULT_SPAN && `p=${span}`, adj && 'adj=1'].filter(Boolean).join('&');
  return `#/compare/${codes.map(encodeURIComponent).join(',')}${q ? `?${q}` : ''}`;
}
/** 每一檔用第幾個顏色。拿掉一檔，其他的顏色不變。prev 是上一次的 Map(代號 → 第幾個) */
export function slots(prev, codes) {
  const out = new Map(codes.filter(c => prev.has(c)).map(c => [c, prev.get(c)])), used = new Set(out.values());
  for (const c of codes) if (!out.has(c)) { let k = 0; while (used.has(k)) k++; out.set(c, k); used.add(k); }
  return out;
}

/** 還可以加哪些：跟第一檔同產業、市值大的（ETF 是成交值大的 ETF），再來是自選 */
export function suggest(codes, { byCode, rows, watch }, n = 4) {
  const first = byCode.get(codes[0]), free = s => !codes.includes(s.code), etf = first && isEtf(first);
  const peers = !first ? [] : rows.filter(s => free(s) && (etf ? isEtf(s) : common(s) && s.industry && s.industry === first.industry)).sort((a, b) => (etf ? (b.value || 0) - (a.value || 0) : (b.mcap || 0) - (a.mcap || 0))).slice(0, n).map(s => s.code);
  return { industry: etf ? 'ETF' : first?.industry || '', peers, watch: watch.filter(c => byCode.has(c) && !codes.includes(c) && !peers.includes(c)).slice(0, n) };
}

// ---------- 走勢 ----------
/**
 * list: [{ code, doc 個股檔（接了 token 就是多年的）, fin 除權息參考價 }]。adj：用還原股價。span 是 SPANS 的代號。
 * 大家都從同一天的收盤價算起。有人那天還沒有能用的股價，就一起往後延，並說是誰、為什麼 (late)。
 * 回傳 { dates, from, to, series: [{ code, values 漲跌 %, last }], late: [{ code, date, why }], ex: 沒還原時，這段期間裡除權息的 [{ code, date, kind }] }
 *   why：data 從那天才有股價，ref 更早的除權息查不到參考價，base 那天分割、減資或大額除權，前後價格不能比
 */
export function trend(list, { span, adj, refs }) {
  const rows = list.map(({ code, doc, fin = null }) => {
    const p = prices(doc, { on: adj, fin, refs }), all = p.doc.bars, cut = adj ? 0 : segmentStarts(all).at(-1), bars = all.slice(cut);
    return { code, bars, marks: p.marks, first: bars[0]?.[0], why: cut ? 'base' : p.adj?.stop ? 'ref' : 'data', map: new Map(bars.map(b => [b[0], b[4]])) };
  }).filter(r => r.bars.length);
  if (!rows.length) return null;
  const days = [...new Set(rows.flatMap(r => r.bars.map(b => b[0])))].sort(), months = SPANS.find(s => s[0] === span)[2];
  const want = days[days.length - spanBars(days, months)] ?? days[0], ready = rows.reduce((m, r) => (r.first > m ? r.first : m), ''), from = ready > want ? ready : want;
  const dates = days.filter(d => d >= from);
  return { dates, from, to: dates.at(-1),
    series: rows.map(r => { const v = dates.map(d => r.map.get(d) ?? null), values = v.map((_, i) => changeFrom(v, 0, i)); return { code: r.code, values, last: values.findLast(has) ?? null }; }),
    late: ready > want ? rows.filter(r => r.first === ready).map(r => ({ code: r.code, date: r.first, why: r.why })) : [],
    ex: adj ? [] : rows.flatMap(r => r.marks.filter(m => m.date > from && (m.ref !== null || m.sure)).map(m => ({ code: r.code, date: m.date, kind: m.kind }))) };
}

// ---------- 表格 ----------
// 一格：{ v 拿來比大小的數字（不能比就是 null）, text 顯示的字, sub 下面的小字, sign 有漲跌顏色, why 沒有數字的原因, fm 來自 FinMind }
const none = why => ({ v: null, text: '', why });
const cell = (v, text, more) => ({ v, text, ...more });
const change = v => cell(v, pct(v), { sign: v }), percent = v => cell(v, `${fmt(v)}%`), flow = v => cell(v, `${signed(v)} 張`, { sign: v });
const big = v => `${Math.round(v).toLocaleString()} 億`, yi = v => `${(v / 1e5).toLocaleString(undefined, { maximumFractionDigits: 2 })} 億`;

/** 標出最大和最小的。只有兩檔有數字時只標最大的；都一樣就不標 */
function rank(cells) {
  const v = cells.map(c => c.v).filter(has); if (v.length < 2) return;
  const hi = Math.max(...v), lo = Math.min(...v); if (hi === lo) return;
  for (const c of cells) if (c.v === hi) c.top = 'hi'; else if (c.v === lo && v.length > 2) c.top = 'lo';
}
const same = list => new Set(list.filter(Boolean)).size < 2;

/** 最近 n 個交易日的法人買賣超加總。k：1 外資、2 投信、4 合計。少一天就不算 */
function instiSum(doc, k, n) {
  const by = new Map((doc?.insti || []).map(r => [r[0], r[k]])), days = (doc?.bars || []).slice(-n).map(b => b[0]);
  return days.length === n && days.every(d => by.has(d)) ? days.reduce((a, d) => a + by.get(d), 0) : null;
}
/** 最近 n 天的漲跌，從線圖那份還原股價算。adj.json 只有本站自己的參考價，接了 token 才補得起來 */
const fromBars = (bars, n) => (bars.length > n ? Math.round((bars.at(-1)[4] / bars.at(-1 - n)[4] - 1) * 1e4) / 100 : null);

/**
 * 並排的表：[{ id, rows: [{ id, name, tip, cells }] }]，cells 跟 list 同一個順序。
 * list: [{ code, doc 本站的個股檔, long 接了 token 合併過的, fin, fund 基本面歷史 }]；row 從 snapshot 來。
 * adj：用還原股價；adjData 是 adj.json；ev 是 events.json；linked：有沒有接 token
 */
export function table(list, { byCode, day, adj = false, adjData = null, ev, refs, linked = false }) {
  const raw = list.map(x => byCode.get(x.code)), use = adj ? adjustRows(raw, adjData) : raw, etf = raw.map(isEtf), fresh = raw.map(s => s.date === day);
  const doc = list.map(x => x.doc), names = [...list.keys()];
  const row = (id, name, make, { tip = '', compare = true } = {}) => { const cells = names.map(make); if (compare) rank(cells); return { id, name, tip, cells }; };
  /** 快照裡的一個欄位。lack：沒有的時候怎麼說 */
  const field = (id, name, key, show, lack, opt) => row(id, name, i => (has(raw[i][key]) ? show(raw[i][key]) : none(lack(i))), opt);
  const noFin = i => (etf[i] ? 'ETF 沒有' : '沒有資料'), loss = i => (etf[i] ? 'ETF 沒有' : '虧損或沒有資料'), noMargin = i => (etf[i] ? 'ETF 沒有' : raw[i].industry === '金融保險業' ? '金融業沒有這項' : '沒有資料'), plain = () => '沒有資料';
  const moved = (id, name, key, n) => row(id, name, i => {
    if (!fresh[i]) return none('當天沒有成交');
    if (!use) return none('還原股價還沒準備好');
    const v = use[i][key]; if (has(v)) return change(v);
    if (!adj) return none(key === 'chg_pct' ? '不能跟前一天比' : '交易日不夠');
    const more = list[i].long && n ? fromBars(prices(list[i].long, { on: true, fin: list[i].fin, refs }).doc.bars, n) : null;
    return has(more) ? { ...change(more), fm: true } : none('除權息查不到參考價');
  });
  const insti = (id, name, key, k, n) => row(id, name, i => {
    if (has(raw[i][key])) return flow(raw[i][key]);
    const v = raw[i].has_insti ? null : instiSum(list[i].long, k, n);
    return has(v) ? { ...flow(v), fm: true } : none(raw[i].market === 'TPEx' ? '沒有資料' : linked ? '還查不到' : '上市沒有免費資料');
  }, { compare: false });
  const finSame = { compare: same(raw.map(s => s.fin_q)) }, revSame = { compare: same(raw.map(s => s.rev_ym)) };
  const next = names.map(i => calendar(ev, day, [raw[i].code]).exdiv.days[0]?.list[0]), past = names.map(i => (refs?.rows?.[raw[i].code] || []).filter(r => r[0] <= day).at(-1));
  const years = [...new Set(list.flatMap(x => (x.fund?.div || []).map(r => r[0])))].sort((a, b) => b - a).slice(0, 3);
  return [
    { id: 'price', rows: [
      row('close', '收盤價', i => cell(null, String(raw[i].close), fresh[i] ? {} : { sub: `${md(raw[i].date)} 的價格` }), { compare: false }),
      moved('chg', '當天漲跌', 'chg_pct', 0), moved('chg5', '5 日漲跌', 'chg5', 5), moved('chg20', '20 日漲跌', 'chg20', 20), moved('chg60', '60 日漲跌', 'chg60', 60)] },
    { id: 'value', rows: [
      field('mcap', '市值', 'mcap', v => cell(v, big(v)), noFin), field('pe', '本益比', 'pe', v => cell(v, `${fmt(v)} 倍`), loss, { tip: '股價是近四季每股盈餘的幾倍' }),
      field('pb', '股價淨值比', 'pb', v => cell(v, `${fmt(v)} 倍`), noFin, { tip: '股價是每股淨值的幾倍' }), field('roe', '近四季 ROE', 'roe', percent, loss, { tip: '股東的錢一年賺多少，用淨值比 ÷ 本益比算' })] },
    { id: 'fin', mixed: !finSame.compare, rows: [
      row('fin_q', '累計到', i => (raw[i].fin_q ? cell(null, quarterName(raw[i].fin_q)) : none(noFin(i))), { compare: false }),
      row('sales', '營收', i => { const f = doc[i].fin?.at(-1); return f && has(f[1]) ? cell(f[1], yi(f[1])) : none(noFin(i)); }, finSame),
      field('eps', '每股盈餘', 'eps_ytd', v => cell(v, `${fmt(v)} 元`), noFin, finSame), field('gm', '毛利率', 'gm', percent, noMargin, finSame), field('om', '營業利益率', 'om', percent, noMargin, { tip: '本業賺錢的能力', ...finSame }), field('nm', '稅後純益率', 'nm', percent, noMargin, finSame)] },
    { id: 'rev', mixed: !revSame.compare, rows: [
      row('rev_ym', '哪個月', i => (raw[i].rev_ym ? cell(null, `${raw[i].rev_ym.slice(0, 4)}/${raw[i].rev_ym.slice(5)}`) : none(noFin(i))), { compare: false }),
      field('rev', '營收', 'rev', v => cell(v, `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} 億`), noFin, revSame), field('rev_mom', '比上個月', 'rev_mom', change, noFin, revSame), field('rev_yoy', '比去年同月', 'rev_yoy', change, noFin, revSame), field('rev_cum', '今年累計年增', 'rev_cum_yoy', change, noFin, revSame)] },
    { id: 'chips', rows: [
      insti('foreign5', '外資 5 日', 'foreign_5d', 1, 5), insti('trust5', '投信 5 日', 'trust_5d', 2, 5), insti('insti5', '三大法人 5 日', 'insti_5d', 4, 5), insti('insti20', '三大法人 20 日', 'insti_20d', 4, 20),
      field('margin', '融資餘額', 'margin', v => cell(null, `${lots(v)} 張`), plain, { compare: false }), field('margin5', '融資 5 日增減', 'margin_pct_5d', change, plain), field('margin_cap', '融資佔股本', 'margin_cap', percent, i => (etf[i] ? 'ETF 沒有' : '沒有資料')), field('short', '券資比', 'short_ratio', percent, plain),
      field('big', '千張大戶持股', 'big1000', percent, plain), field('big_chg', '大戶比上週', 'big1000_chg', v => cell(v, `${v > 0 ? '+' : ''}${fmt(v)}`, { sign: v }), plain, { tip: '差幾個百分點' })] },
    { id: 'div', rows: [
      field('yield', '殖利率', 'yield', percent, i => (etf[i] ? '沒有官方數字' : '沒有資料')),
      row('next', '下次除權息', i => { const e = next[i]; return e ? cell(null, md(e.date), { sub: [e.cash ? `現金 ${+e.cash.toFixed(4)} 元` : '', e.stock ? '有配股' : ''].filter(Boolean).join('、') || '金額還沒公布' }) : none('還沒公告'); }, { compare: false }),
      // 公告的金額最準；沒有留著公告時，純除息的前一天收盤減參考價差不多就是配多少。配股或現金增資混在一起，只說有
      row('past', '最近一次', i => { const r = past[i], told = r && ev.exdiv.find(e => e.code === raw[i].code && e.date === r[0])?.cash; return r ? cell(null, md(r[0]), { sub: told ? `現金 ${+told.toFixed(4)} 元` : r[3] === '息' ? `現金約 ${+(r[1] - r[2]).toFixed(4)} 元` : '除權或除權息' }) : none(`${md(refs?.since?.[raw[i].market] || day)} 起沒有`); }, { compare: false }),
      ...years.map(y => row(`div${y}`, `${y} 年度股利`, i => { const r = list[i].fund?.div.find(d => d[0] === y); return r ? cell(r[1], `${+r[1].toFixed(4)} 元`, { fm: true, ...(r[2] ? { sub: `配股 ${+r[2].toFixed(4)} 元` } : {}) }) : none(list[i].fund ? '沒有查到' : '還查不到'); }, { tip: '現金股利，按獲利年度加總，最近一年可能還沒發完' }))] },
  ];
}
