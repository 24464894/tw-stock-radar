// 回測的時段：使用者選的開始日、結束日。只管日期，不管策略。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 結束日之後的資料整個拿掉，策略不可能看到。
//   * 開始日之前的資料只拿來算指標（例如 60 日均線），不會有買賣。
//   * 「近 1 年」這種是從資料的最後一天往回算，所以每天都會跟著往前走。

export const PERIODS = { all: '全部', '3m': '近 3 個月', '6m': '近半年', '1y': '近 1 年', '3y': '近 3 年', '5y': '近 5 年', custom: '自己選日期' };
const MONTHS = { '3m': 3, '6m': 6, '1y': 12, '3y': 36, '5y': 60 };

/** 真的有這一天才算（2026-02-30 不算） */
const isDay = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0, 10) === v;

/** 設定裡的時段，只留看得懂的。選「全部」時什麼都不留，跟以前存的設定一樣 */
export function cleanPeriod(s) {
  if (Object.hasOwn(MONTHS, s.period)) return { period: s.period };
  if (s.period !== 'custom') return {};
  const start = isDay(s.start) ? s.start : '', end = isDay(s.end) ? s.end : '';
  return start || end ? { period: 'custom', ...(start && { start }), ...(end && { end }) } : {};
}

/** 往回幾個月。5/31 往回 3 個月是 2 月底 */
export function monthsBefore(day, n) {
  const [y, m, d] = day.split('-').map(Number), k = y * 12 + m - 1 - n, last = new Date(Date.UTC(Math.floor(k / 12), k % 12 + 1, 0)).getUTCDate();
  return `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** 設定 → { start, end }，空字串代表不限。last 是資料的最後一天 */
export function periodDays(s, last) {
  if (MONTHS[s.period] && last) return { start: monthsBefore(last, MONTHS[s.period]), end: '' };
  return s.period === 'custom' ? { start: s.start || '', end: s.end || '' } : { start: '', end: '' };
}

/** 第一個日期 >= day 的位置 */
export function firstOn(dates, day) {
  let lo = 0, hi = dates.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] >= day) hi = m; else lo = m + 1; }
  return lo;
}

/** 拿掉 end 之後的全部資料。end 是空的，或資料本來就沒有那麼後面，就原樣回傳 */
export function cutAfter(data, end) {
  const k = end ? data.dates.findLastIndex(d => d <= end) + 1 : data.dates.length;
  if (k === data.dates.length) return data;
  const dates = data.dates.slice(0, k), next = data.dates[k];
  const known = list => (list || []).filter(e => e.at < next);   // 下一個交易日或之後才公開的季報、營收，那時還沒有人看得到
  const stocks = data.stocks.map(s => {
    const n = firstOn(s.day, k);
    const cut = Object.fromEntries(Object.entries(s).map(([key, v]) => [key, ArrayBuffer.isView(v) ? v.subarray(0, n) : v]));
    return { ...cut, n, dates, ...(s.reports && { reports: { fin: known(s.reports.fin), rev: known(s.reports.rev) } }) };
  }).filter(s => s.n);
  return { ...data, dates, stocks, trading: Object.fromEntries(Object.entries(data.trading).map(([m, cal]) => [m, cal.subarray(0, k)])) };
}
