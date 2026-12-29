// 季報和月營收在歷史上的哪一天才看得到。回測只能用「公開之後」的數字，這個檔案負責這件事。
//
// 兩種來源，生效日的算法不同：
//   seen  本站每晚從官方開放資料存下來的 (fetcher/reports.py)。at 是第一次看到的日期，那天晚上才抓到，
//         所以從「at 當天或之前最近的交易日」收盤後可以用，最早下一個交易日開盤買。
//   due   使用者接了自己的 token 時 FinMind 的多年季報。它沒有公布日期，用法定期限當公開日，寧可晚用不要偷看。
// 每筆季報都是「年初累計到這一季」：{ at, due, q: 'YYYYQn', rev, eps, gm, om, nm }。沒有的數字是 null，不用 0 代替。

export const KEYS = ['eps', 'eps_quarter', 'eps_yoy', 'gross_margin', 'gross_margin_quarter', 'operating_margin', 'net_margin', 'rev_yoy', 'rev_cum_yoy'];
const has = v => v !== null && v !== undefined && Number.isFinite(v);
const months = (day, y, m) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - y * 12 - m;
const LONG_BREAK = 14;   // 最後一個交易日之後，最多隔這麼多天看到的還算數（過年假期）

/** 打包檔或單檔 JSON 的紀錄 → 統一格式 */
export const seenFin = log => (log || []).map(([at, q, rev, eps, gm, om, nm]) => ({ at, due: false, q, rev: has(rev) ? rev / 1e5 : null, eps, gm, om, nm }));
export const seenRev = log => (log || []).map(([at, ym, yoy, cum]) => ({ at, due: false, ym, yoy, cum }));
// 舊的單檔 JSON 還沒有紀錄日期，都是這一天第一次抓到的
const SINCE = '2026-12-24';
export const docReports = doc => ({
  fin: seenFin(doc.fin_log || doc.fin?.map(r => [SINCE, r[0], r[1], ...r.slice(4, 8)])),
  rev: seenRev(doc.rev_log || doc.rev?.map(r => [SINCE, r[0], r[3], r[4]])),
});

// ---------------------------------------------------------------- 完整歷史（FinMind，單季）

/** 金控、銀行、保險、證券、KY 股的期限比較晚；兩家控有保險公司的也是。分不清楚的就用晚的 */
const isLate = (code, name) => /^(28|58|60)/.test(code) || /KY/i.test(name || '') || ['2207', '2905'].includes(code);
export function finDue(q, late) {
  const y = Number(q.slice(0, 4)), n = Number(q[5]);
  return n === 4 ? `${y + 1}-03-31` : `${y}-${late ? ['05-30', '08-31', '11-29'][n - 1] : ['05-15', '08-14', '11-14'][n - 1]}`;
}
export function revDue(ym, late) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5)), next = m === 12 ? [y + 1, 1] : [y, m + 1];
  return `${next[0]}-${String(next[1]).padStart(2, '0')}-${late ? 15 : 10}`;
}

/** longHistory.getFund 的 { fin, rev } → 同樣的累計格式 */
export function fundReports(fund, code, name) {
  const late = isLate(code, name), single = new Map(fund.fin.map(r => [r[0], r])), fin = [];
  for (const q of single.keys()) {
    const n = Number(q[5]), parts = Array.from({ length: n }, (_, i) => single.get(`${q.slice(0, 5)}${i + 1}`));
    if (parts.some(p => !p)) continue;   // 年初到這一季少了一季，累計就不對
    const sum = k => (parts.every(p => has(p[k])) ? parts.reduce((s, p) => s + p[k], 0) : null), rev = sum(1);
    const pct = k => { const v = sum(k); return has(v) && rev > 0 ? v / rev * 100 : null; };
    const gross = pct(2);
    fin.push({ at: finDue(q, late), due: true, q, rev, eps: sum(5), gm: gross, om: gross === null ? null : pct(3), nm: gross === null ? null : pct(6) });
  }
  const by = new Map(fund.rev.map(r => [r[0], r])), rev = [];
  for (const [ym, r] of by) {
    let now = 0, ago = 0;
    for (let m = 1; m <= Number(ym.slice(5)); m++) {
      const mm = String(m).padStart(2, '0'), a = by.get(`${ym.slice(0, 4)}-${mm}`), b = by.get(`${Number(ym.slice(0, 4)) - 1}-${mm}`);
      if (!a || !b) { ago = 0; break; }
      now += a[1]; ago += b[1];
    }
    rev.push({ at: revDue(ym, late), due: true, ym, yoy: r[2], cum: ago > 0 ? (now / ago - 1) * 100 : null });
  }
  return { fin, rev };
}

/**
 * 多年的 + 本站自己存的。保險業 2026 年換了會計準則，去年的營收基準重編過，FinMind 算出來的年增會跟官方差很多；
 * 對不起來的那一年就不用 FinMind 的營收，只用官方的。
 */
export function joinReports(long, own) {
  const wrong = new Set(own.rev.filter(a => { const b = long.rev.find(r => r.ym === a.ym); return b && has(a.cum) && has(b.cum) && Math.abs(a.cum - b.cum) > 2; }).map(a => a.ym.slice(0, 4)));
  return { fin: [...long.fin, ...own.fin], rev: [...long.rev.filter(r => !wrong.has(r.ym.slice(0, 4))), ...own.rev] };
}

// ---------------------------------------------------------------- 每天看得到的數字

/** 每筆資料從第幾根 K 線開始能用；還沒生效的是 -1 */
function effective(e, dates, day) {
  const n = day.length;
  let lo = 0, hi = n;   // 第一根日期 >= at 的 K 線
  while (lo < hi) { const m = (lo + hi) >> 1; if (dates[day[m]] >= e.at) hi = m; else lo = m + 1; }
  if (e.due) return lo < n ? lo : -1;
  if (lo < n && dates[day[lo]] === e.at) return lo;
  // 假日看到的：前一個交易日收盤後就能用，因為要到下一個交易日才會成交
  const prev = lo - 1;
  if (prev < 0) return lo < n ? lo : -1;
  if (day[prev] === dates.length - 1) return (Date.parse(e.at) - Date.parse(dates[day[prev]])) / 864e5 <= LONG_BREAK ? prev : -1;
  return dates[day[prev] + 1] > e.at ? prev : lo < n ? lo : -1;
}

function finValues(by) {
  let q = ''; for (const k of by.keys()) if (k > q) q = k;
  if (!q) return null;
  const r = by.get(q), y = Number(q.slice(0, 4)), n = Number(q[5]), prev = n === 1 ? null : by.get(`${y}Q${n - 1}`), ago = by.get(`${y - 1}Q${n}`);
  const out = { q, eps: r.eps, gross_margin: r.gm, operating_margin: r.om, net_margin: r.nm };
  if (n === 1) { out.eps_quarter = r.eps; out.gross_margin_quarter = r.gm; }
  else if (prev) {
    if (has(r.eps) && has(prev.eps)) out.eps_quarter = Math.round((r.eps - prev.eps) * 100) / 100;
    if ([r.rev, prev.rev, r.gm, prev.gm].every(has) && r.rev > prev.rev) out.gross_margin_quarter = (r.rev * r.gm - prev.rev * prev.gm) / (r.rev - prev.rev);
  }
  if (ago?.eps > 0 && has(r.eps)) out.eps_yoy = (r.eps / ago.eps - 1) * 100;
  return out;
}

/**
 * 一檔股票每天看得到的季報和營收數字：{ eps: Float64Array, … }，看不到的日子是 NaN。
 * s: { n, day, reports: { fin, rev } }，dates 是全部交易日。太久沒有新季報（季底後 8 個月）就不再用舊的。
 */
export function reportColumns(s, dates = s.dates) {
  const out = Object.fromEntries(KEYS.map(k => [k, new Float64Array(s.n).fill(NaN)]));
  const { fin = [], rev = [] } = s.reports || {};
  const steps = list => list.map(e => [effective(e, dates, s.day), e]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0] || (a[1].at < b[1].at ? -1 : a[1].at > b[1].at ? 1 : 0));
  const put = (i, k, v) => { if (has(v)) out[k][i] = v; };
  const F = steps(fin), R = steps(rev), byQ = new Map();
  let f = 0, r = 0, now = null, sale = null;
  for (let i = 0; i < s.n; i++) {
    const from = f;
    while (f < F.length && F[f][0] <= i) { byQ.set(F[f][1].q, F[f][1]); f++; }
    if (f > from) now = finValues(byQ);
    while (r < R.length && R[r][0] <= i) { if (!sale || R[r][1].ym >= sale.ym) sale = R[r][1]; r++; }
    const d = dates[s.day[i]];
    if (now && months(d, Number(now.q.slice(0, 4)), Number(now.q[5]) * 3) <= 8) for (const k of KEYS) put(i, k, now[k]);
    if (sale && months(d, Number(sale.ym.slice(0, 4)), Number(sale.ym.slice(5))) <= 2) { put(i, 'rev_yoy', sale.yoy); put(i, 'rev_cum_yoy', sale.cum); }
  }
  return out;
}
