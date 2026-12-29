// 市場各頁的計算：熱力圖、市場寬度、公告、行事曆。畫面在 ui/marketView.js。
import { freshRows } from './screener.js';
import { has } from './format.js';
import { byTerm } from './i18n.js';

/** 普通股：4 碼、不是 ETF */
export const common = r => /^\d{4}$/.test(r.code) && !r.code.startsWith('00');

// ---------- 熱力圖 ----------
/** squarified treemap：items 要由大到小，回傳 [{ item, x, y, w, h }] */
export function treemap(items, size, x, y, w, h) {
  const total = items.reduce((s, i) => s + size(i), 0), out = [];
  if (!(total > 0) || w <= 0 || h <= 0) return out;
  const k = w * h / total;
  let i = 0;
  while (i < items.length && w > 0.5 && h > 0.5) {
    const side = Math.min(w, h);
    let row = [], sum = 0, worst = Infinity;
    while (i < items.length) {
      const a = size(items[i]) * k, s = sum + a, t = s / side;
      const min = Math.min(a, ...row.map(r => r.a)), max = Math.max(a, ...row.map(r => r.a));
      const ratio = Math.max(t * t / min, max / (t * t));
      if (row.length && ratio > worst) break;
      row.push({ item: items[i], a }); sum = s; worst = ratio; i++;
    }
    const thick = sum / side;
    let p = 0;
    for (const r of row) {
      const len = r.a / thick;
      out.push(w >= h ? { item: r.item, x, y: y + p, w: thick, h: len } : { item: r.item, x: x + p, y, w: len, h: thick });
      p += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
  return out;
}
/** 漲跌 → 顏色。tone: { up, mid, down, none }，都是 [r, g, b] */
export function heatColor(v, max, tone) {
  if (v === null || v === undefined) return `rgb(${tone.none.join(',')})`;
  const t = Math.min(1, Math.abs(v) / max) ** 0.8, to = v >= 0 ? tone.up : tone.down;
  return `rgb(${tone.mid.map((m, i) => Math.round(m + (to[i] - m) * t)).join(',')})`;
}

export const SIZE = [['mcap', '市值'], ['value', '成交值']];
export const COLOR = [['chg_pct', '今日漲跌', 5], ['chg5', '5 日漲跌', 12], ['chg20', '20 日漲跌', 25], ['chg60', '60 日漲跌', 40], ['margin_pct_5d', '融資 5 日增減', 15], ['insti_pct', '法人買賣超佔量（上櫃）', 20], ['rev_yoy', '營收年增', 60], ['from_high60', '離 60 日高點', 40]];
export const heatRows = snapshot => freshRows(snapshot.stocks).filter(r => common(r) && r.industry);
export const industriesOf = rows => [...new Set(rows.map(r => r.industry).filter(Boolean))].sort(byTerm);
/** 依產業分組，大的在前。opt: { size, market, ind } */
export function heatGroups(rows, opt) {
  const size = r => r[opt.size] || 0, by = new Map();
  for (const r of rows) {
    if (!(size(r) > 0) || (opt.market !== 'all' && r.market !== opt.market) || (opt.ind && r.industry !== opt.ind)) continue;
    if (!by.has(r.industry)) by.set(r.industry, []);
    by.get(r.industry).push(r);
  }
  return [...by].map(([name, list]) => { list.sort((a, b) => size(b) - size(a)); return { name, list: list.slice(0, opt.ind ? 200 : 40), sum: list.reduce((s, r) => s + size(r), 0) }; }).sort((a, b) => b.sum - a.sum);
}

// ---------- 市場寬度 ----------
/** market.json → 每條線的數列。up、down 是每天的家數 */
export function breadthSeries(m) {
  const K = Object.fromEntries(m.columns.map((c, i) => [c, i])), col = k => m.days.map(d => d[K[k]]);
  const up = col('up'), down = col('down'), high = col('high60'), low = col('low60'), ew = col('ew'), dates = m.days.map(d => d[0]);
  return { dates, ew, bars: dates.map((d, i) => [d, ew[i], ew[i], ew[i], ew[i], 0]), value: col('value'), up, down, net: up.map((v, i) => v - down[i]),
    above20: col('above20'), above60: col('above60'), high, low, highLow: high.map((v, i) => (v === null ? null : v - low[i])), margin: col('margin') };
}

// ---------- 公告 ----------
/** f: { q 關鍵字, watch 只看自選 } */
export function filterNews(all, f, byCode, watchCodes) {
  const q = f.q.trim().toLowerCase(), w = new Set(watchCodes);
  return all.filter(n => (!f.watch || w.has(n.code)) && (!q || `${n.code} ${byCode.get(n.code).name} ${byCode.get(n.code).zh || ''} ${n.title}`.toLowerCase().includes(q)));
}

// ---------- 行事曆 ----------
/** 法定公告期限。季報、年報依證交所公布的 2026 年期限；遇週末順延（國定假日沒有算） */
export function deadlines(today, days = 130) {
  const y = Number(today.slice(0, 4)), out = [];
  const add = (date, what, who) => {
    const d = new Date(`${date}T00:00:00Z`), w = d.getUTCDay(); if (w === 6 || w === 0) d.setUTCDate(d.getUTCDate() + (w === 6 ? 2 : 1));
    const iso = d.toISOString().slice(0, 10), left = Math.round((d - new Date(`${today}T00:00:00Z`)) / 864e5);
    if (left >= 0 && left <= days) out.push({ date: iso, what, who, left });
  };
  for (const k of [y, y + 1]) {
    for (let m = 1; m <= 12; m++) add(`${k}-${String(m).padStart(2, '0')}-10`, `${m === 1 ? 12 : m - 1} 月營收`, '全部公司');
    add(`${k}-03-16`, `${k - 1} 年報`, '股本 100 億以上、金融保險業'); add(`${k}-03-31`, `${k - 1} 年報`, '其他公司');
    add(`${k}-05-15`, '第 1 季財報', '金控以外'); add(`${k}-05-30`, '第 1 季財報', '金控');
    add(`${k}-08-14`, '第 2 季財報', '一般公司'); add(`${k}-08-31`, '第 2 季財報', '金融保險業、KY 股');
    add(`${k}-11-14`, '第 3 季財報', '金控以外'); add(`${k}-11-29`, '第 3 季財報', '金控');
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** 最新月營收年增、年減最多的公司。只算今年和去年同月都有 1 億以上的 */
export function revenueRank(snapshot, n = 10) {
  const rows = freshRows(snapshot.stocks).filter(r => common(r) && has(r.rev_yoy) && r.rev >= 1 && r.rev / (1 + r.rev_yoy / 100) >= 1);
  const ym = rows.reduce((m, r) => (r.rev_ym > m ? r.rev_ym : m), '');
  const top = dir => rows.filter(r => r.rev_ym === ym).sort((a, b) => (b.rev_yoy - a.rev_yoy) * dir).slice(0, n);
  return { ym, best: top(1), worst: top(-1) };
}
const byDate = list => { const by = {}; for (const e of list) (by[e.date] ||= []).push(e); return Object.keys(by).sort().map(date => ({ date, list: by[date] })); };
/** 今天以後的除權息、股東會、處置股。only 給代號的話只留那些 */
export function calendar(ev, today, only = null) {
  const w = only && new Set(only), ok = e => !w || w.has(e.code);
  const agm = (ev.agm || []).filter(e => e.date >= today && ok(e)), exdiv = ev.exdiv.filter(e => e.date >= today && ok(e));
  return { exdiv: { n: exdiv.length, days: byDate(exdiv) }, agm: { n: agm.length, days: byDate(agm) }, disposal: ev.disposal.filter(e => e.to >= today && ok(e)) };
}
