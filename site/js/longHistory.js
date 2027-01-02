// 完整歷史：使用者接上自己的 FinMind token 之後，瀏覽器直接向 FinMind 查「正在看的這一檔」，補上多年的日 K、三大法人、融資融券，和美股日 K。
// 沒有 token 就完全不查，只看本站的資料。FinMind 2026-12-27 回信：可以讓用戶在自己的瀏覽器用自己的 token 查，資料只給他本人看；
// 要標示 Data provided by FinMind，不能提供原始資料下載，也不能由本站代抓、存放或轉給別人。
// 資料只在使用者的瀏覽器裡（IndexedDB 暫存）。不要在這裡內建任何人的 token。
// 不能加自訂標頭（對方只接受簡單的跨網域 GET），所以 token 放在網址參數。查詢網址不能出現在錯誤訊息裡。
// 策略回測的背景執行緒也會用這個檔案，所以不能碰 document 和 localStorage（token 由 finmindToken.js 管）。
import { getToken, cleanToken, isAddress, saveToken, dropToken } from './finmindToken.js';

const API = 'https://api.finmindtrade.com/api/v4/data';
const SETS = { price: 'TaiwanStockPrice', insti: 'TaiwanStockInstitutionalInvestorsBuySell', margin: 'TaiwanStockMarginPurchaseShortSale' };
const FUND = { per: 'TaiwanStockPER', fin: 'TaiwanStockFinancialStatements', rev: 'TaiwanStockMonthRevenue', div: 'TaiwanStockDividend' };
const ACTS = { div: 'TaiwanStockDividendResult', cut: 'TaiwanStockCapitalReductionReferencePrice', split: 'TaiwanStockSplitPrice' };
const US = 'USStockPrice', US_START = '1960-01-01';
const START = '1990-01-01', FUND_START = '2013-01-01', STALE = 6 * 3600e3, KEEP = 60, TIMEOUT = 25000, REST = 30 * 60e3, PAUSE = 60e3;
export const TERMS = 'https://finmind.github.io/Disclaimer/', SIGN_UP = 'https://finmindtrade.com/analysis/#/account/register', MY_TOKEN = 'https://finmindtrade.com/analysis/#/account/user';
/** FinMind 要求的來源標示。用到它的資料的每一頁都要放，文字不能改 */
export const CREDIT = 'Data provided by FinMind';

// ---------- 整理成本站的格式 ----------
const lots = v => Math.round(v / 1000);

export function toBars(rows) {
  const out = [];
  for (const r of rows) {
    const c = r.close;
    if (!(c > 0)) continue;                       // 當天沒成交
    const o = r.open > 0 ? r.open : c;
    const prev = out.length ? out[out.length - 1][4] : null;
    // 漲跌 0 但收盤價不同 = 除權息或恢復交易，跟前一天不能直接比
    const chg = r.spread === 0 && prev !== null && prev !== c ? null : r.spread ?? null;
    out.push([r.date, o, Math.max(o, c, r.max || 0), Math.min(o, c, r.min > 0 ? r.min : Infinity), c, lots(r.Trading_Volume), chg]);
  }
  return out;
}

const WHO = { Foreign_Investor: 1, Foreign_Dealer_Self: 1, Investment_Trust: 2, Dealer: 3, Dealer_self: 3, Dealer_Hedging: 3 };
export function toInsti(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = WHO[r.name]; if (!k) continue;
    if (!by.has(r.date)) by.set(r.date, [0, 0, 0, 0]);
    const net = r.buy - r.sell, a = by.get(r.date);
    a[k] += net; a[0] += net;
  }
  return [...by].map(([d, a]) => [d, lots(a[1]), lots(a[2]), lots(a[3]), lots(a[0])]);
}

export const toMargin = rows => rows.map(r => [r.date, r.MarginPurchaseTodayBalance, r.MarginPurchaseYesterdayBalance, r.ShortSaleTodayBalance, r.ShortSaleYesterdayBalance]);

// ---------- 基本面 ----------
/** 每天的 [日期, 本益比, 股價淨值比, 殖利率 %]。虧損時沒有本益比，記 null */
export const toPer = rows => rows.map(r => [r.date, r.PER > 0 ? r.PER : null, r.PBR > 0 ? r.PBR : null, r.dividend_yield ?? null]);

/** 單季損益 [季, 營收, 毛利, 營業利益, 歸屬母公司淨利, 每股盈餘, 稅後淨利（含少數股東，官方算純益率用這個）]，金額是億元 */
export function toFin(rows) {
  const by = new Map(), yi = v => (v === undefined ? null : Math.round(v / 1e4) / 1e4);
  for (const r of rows) { if (!by.has(r.date)) by.set(r.date, {}); by.get(r.date)[r.type] = r.value; }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).filter(([, v]) => v.EPS !== undefined || v.Revenue !== undefined).map(([d, v]) => [
    `${d.slice(0, 4)}Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`, yi(v.Revenue), yi(v.GrossProfit), yi(v.OperatingIncome),
    yi(v.EquityAttributableToOwnersOfParent ?? v.IncomeAfterTaxes ?? v.IncomeAfterTax), v.EPS ?? null, yi(v.IncomeAfterTaxes ?? v.IncomeAfterTax)]);
}

/** 月營收 [YYYY-MM, 億元, 年增 %] */
export function toRev(rows) {
  const m = new Map(rows.map(r => [`${r.revenue_year}-${String(r.revenue_month).padStart(2, '0')}`, r.revenue]));
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => {
    const y = m.get(`${Number(k.slice(0, 4)) - 1}${k.slice(4)}`);
    return [k, Math.round(v / 1e4) / 1e4, y > 0 ? Math.round((v / y - 1) * 10000) / 100 : null];
  });
}

/** 依股利所屬年度加總 [西元年, 現金股利 (元/股), 股票股利 (元/股), 配發次數] */
export function toDiv(rows) {
  const by = new Map();
  for (const r of rows) {
    const y = Number(String(r.year).match(/^\d+/)?.[0]) + 1911; if (!(y > 1950)) continue;
    const a = by.get(y) || [y, 0, 0, 0], c = (r.CashEarningsDistribution || 0) + (r.CashStatutorySurplus || 0), s = (r.StockEarningsDistribution || 0) + (r.StockStatutorySurplus || 0);
    if (!c && !s) continue;
    a[1] = Math.round((a[1] + c) * 1e4) / 1e4; a[2] = Math.round((a[2] + s) * 1e4) / 1e4; a[3]++; by.set(y, a);
  }
  return [...by.values()].sort((a, b) => a[0] - b[0]);
}

// ---------- 除權息、減資、分割當天的參考價 ----------
/** 三種資料統一成 [日期, 前一天收盤, 參考價]。div 是除權息（第四格是「息」「權」「權息」）；share 是減資、分割、變更面額 */
export function toActs(div, cut, split) {
  const pick = (rows, before, after) => rows.map(r => [r.date, Number(r[before]), Number(r[after])]).filter(r => r[1] > 0 && r[2] > 0);
  const kind = new Map(div.map(r => [r.date, r.stock_or_cache_dividend]));
  return { div: pick(div, 'before_price', 'after_price').map(r => (kind.get(r[0]) ? [...r, kind.get(r[0])] : r)),
    share: [...pick(cut, 'ClosingPriceonTheLastTradingDay', 'PostReductionReferencePrice'), ...pick(split, 'before_price', 'after_price')].sort(byDate) };
}

const byDate = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
/** 後面的蓋掉前面同一天的 */
const union = (...lists) => [...new Map(lists.flat().map(r => [r[0], r])).values()].sort(byDate);

/** 本站的一檔股票 + FinMind 的歷史。own 是合併前的本站資料，匯出檔案只能用這一份。同一天以本站的官方資料為準；對不起來就丟錯，不硬接。 */
export function mergeDoc(doc, long) {
  const ref = new Map(long.bars.map(b => [b[0], b]));
  let same = 0, diff = 0;
  const own = doc.bars.map(b => {
    const r = ref.get(b[0]);
    if (!r) return b;
    const ok = Math.abs(r[4] / b[4] - 1) < 0.001;
    if (ok) same++; else diff++;
    return ok && b.length === 6 ? [...b, r[6]] : b;
  });
  if (diff > Math.max(1, (same + diff) * 0.02)) throw new Error('兩邊的收盤價對不上，先不顯示');
  const margin = new Map(long.margin.map(r => [r[0], r]));
  return {
    ...doc, long: true, own: doc, bars: union(long.bars, own), insti: union(long.insti, doc.insti || []),
    margin: union(long.margin, (doc.margin || []).filter(r => r[2] !== null || !margin.has(r[0]))),
  };
}

/** 美股日 K [日期, 開, 高, 低, 收, 股數, 連股利也還原的收盤]。前面的價格已還原拆股，沒有還原股利；股利從最後一格反推 (usDividends.js) */
export const toUs = rows => rows.filter(r => r.Close > 0).map(r => [r.date, r.Open, r.High, r.Low, r.Close, r.Volume, r.Adj_Close > 0 ? r.Adj_Close : null]);

// ---------- 瀏覽器暫存 ----------
let dbp = null;
function db() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('tw-stock-radar-history', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('stock', { keyPath: 'code' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }).catch(err => { dbp = null; throw err; });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error);
  });
}

let on = null, swept = false;   // on：開關，null = 還沒讀過
const clearAll = () => tx('stock', 'readwrite', s => s.clear());
export const hasToken = () => Boolean(getToken());
/** 現在能不能看多年歷史：要接了 token，而且沒有把「完整歷史」關掉 */
export async function isOn(fresh = false) {
  if (!hasToken()) {
    // 改成要接 token 之前，每個人的瀏覽器都暫存過 FinMind 的資料。沒有 token 就不再顯示，也清掉
    if (!swept) { swept = true; try { await clearAll(); } catch { /* 無痕模式：本來就沒有 */ } }
    return false;
  }
  if (on === null || fresh) { try { on = await tx('meta', 'readonly', s => s.get('on')) ?? true; } catch { on ??= true; } }
  return on;
}
export async function setOn(v) {
  on = v;
  try {
    await tx('meta', 'readwrite', s => s.put(v, 'on'));
    if (!v) await clearAll();
  } catch { /* 無痕模式：這次開著網頁時有效 */ }
}
/** 接上 token：先拿它查一次，FinMind 接受了才存。remember：關掉分頁後還要不要記得 */
export async function connect(text, remember) {
  if (isAddress(text)) throw new TokenError('你貼的是網址，不是 token。請到 FinMind 的使用者資訊頁，複製「api token 金鑰」那一欄');
  const token = cleanToken(text);
  if (!token) throw new TokenError('這看起來不像 FinMind 的 token，請重新複製再貼一次');
  restUntil = 0;
  try { await query(SETS.price, '2330', new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), token); } catch (err) {
    if (err.refused || err instanceof TokenError) restUntil = 0;      // 錯的是剛貼的這個，不要擋住原本的
    if (needsToken(err)) throw new TokenError('FinMind 沒有接受這個 token。請到 FinMind 重新複製再貼一次；也可能是網路不通，或被擋廣告的外掛擋住');
    if (!(err instanceof LimitError)) throw err;           // 次數用完代表 token 是對的，先存起來
  }
  saveToken(token, remember);
  await setOn(true);
}
/** 移除 token，連同暫存的歷史一起清掉 */
export async function disconnect() {
  dropToken(); restUntil = 0;
  try { await clearAll(); } catch { /* 無痕模式 */ }
}
async function remember(rec) {
  if (!hasToken()) return;      // 查到一半移除了 token
  try {
    await tx('stock', 'readwrite', s => s.put(rec));
    const all = await tx('stock', 'readonly', s => s.getAll());
    if (all.length > KEEP) for (const r of all.sort((a, b) => a.at - b.at).slice(0, all.length - KEEP)) await tx('stock', 'readwrite', s => s.delete(r.code));
  } catch { /* 空間滿了或無痕模式就不存 */ }
}

// ---------- 查詢 ----------
export class LimitError extends Error {}
export class TokenError extends Error {}
// 被拒絕還一直查，FinMind 會把這個網路位址封鎖 30 分鐘。被擋一次就先停，讓線圖用本站的資料。
let restUntil = 0, restWhy = '';
const rest = (err, ms) => { restUntil = Date.now() + ms; restWhy = err; return err; };
const USED_UP = '你的 FinMind 查詢次數用完了，半小時後會再試';
/** token 有問題，畫面要給「換一個 token」 */
export const needsToken = err => err instanceof TokenError || Boolean(err?.refused);
async function query(dataset, code, from, token = getToken()) {
  if (!token) throw new TokenError('還沒接上 FinMind token');
  if (Date.now() < restUntil) throw restWhy;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(`${API}?${new URLSearchParams({ dataset, data_id: code, start_date: from, token })}`, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (r.status === 402 || r.status === 429) throw rest(new LimitError(USED_UP), REST);
    if (r.status === 403) throw rest(new LimitError('FinMind 暫時不讓這個網路查詢，半小時後會再試'), REST);
    const j = await r.json().catch(() => null), status = j?.status ?? r.status;
    if (status === 402) throw rest(new LimitError(USED_UP), REST);
    if (status === 400 && /token/i.test(j?.msg)) throw rest(new TokenError('FinMind 說這個 token 不對，可能已經換過了'), REST);
    if (!r.ok) throw new Error(`FinMind 沒有回應（${Number(r.status)}）`);
    if (!Array.isArray(j?.data)) throw new Error('FinMind 回傳的格式不對');
    return j.data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('FinMind 太久沒回應');
    // FinMind 拒絕時（token 不對、次數用完）不讓瀏覽器看原因，看起來跟斷線一樣，只能把可能的原因都說出來
    if (err instanceof TypeError) throw rest(Object.assign(new LimitError('FinMind 沒有回答。可能是 token 換過了、這小時的次數用完了，或網路不通'), { refused: true }), PAUSE);
    throw err;
  } finally { clearTimeout(timer); }
}

const pending = new Map();
/** 這一檔是不是已經暫存、不用連線就能看 */
export async function isCached(code) {
  try { return Boolean(await tx('stock', 'readonly', s => s.get(code))); } catch { return false; }
}
/** 使用者按「再試一次」：不等了 */
export function retry() { restUntil = 0; }
/** 一檔股票的完整歷史 { bars, insti, margin }。暫存過的只查最後一天之後的新資料。 */
export function getLong(code) {
  if (!pending.has(code)) pending.set(code, load(code).finally(() => pending.delete(code)));
  return pending.get(code);
}
async function load(code) {
  let old = null;
  try { old = await tx('stock', 'readonly', s => s.get(code)); } catch { /* 沒有暫存 */ }
  if (old && Date.now() - old.at < STALE) return old;
  const from = rows => rows?.at(-1)?.[0] ?? START;
  try {
    const [price, insti, margin] = await Promise.all([
      query(SETS.price, code, from(old?.bars)),
      // 法人、融資券查不到不影響股價
      query(SETS.insti, code, from(old?.insti)).catch(() => null),
      query(SETS.margin, code, from(old?.margin)).catch(() => null),
    ]);
    const bars = toBars(price);
    // 接續查詢的第一天重複，而且算不出跟前一天的關係，保留原本那筆
    const rec = { code, at: insti && margin ? Date.now() : 0, bars: old ? union(bars, old.bars) : bars,
      insti: union(old?.insti || [], toInsti(insti || [])), margin: union(old?.margin || [], toMargin(margin || [])) };
    if (!rec.bars.length) throw new Error('FinMind 沒有這檔的歷史');
    remember(rec);
    return rec;
  } catch (err) {
    if (old) return old;      // 查不到新的就先用上次的
    throw err;
  }
}
/** 美股一檔的多年日 K。symbol 是 FinMind 的代號 (BRK-B)。回傳 toUs 的格式 */
export const getUs = symbol => usOnce(symbol, `${symbol}#us`, US_START);
/** 「我的持股」用：從 from 起。跟上面分開存，因為暫存的代號看得出持有過什麼，登出時要清掉 (forgetHolds) */
export const getUsHold = (symbol, from) => usOnce(symbol, `${symbol}#us#hold`, from);
function usOnce(symbol, key, start) {
  if (!pending.has(key)) pending.set(key, loadUs(symbol, key, start).finally(() => pending.delete(key)));
  return pending.get(key);
}
async function loadUs(symbol, key, start) {
  let old = null;
  try { old = await tx('stock', 'readonly', s => s.get(key)); } catch { /* 沒有暫存 */ }
  if (old && ((old.from ?? US_START) > start || old.bars[0]?.length < 7)) old = null;      // 後來要看更早的，或是還沒存還原價的舊格式
  if (old && Date.now() - old.at < STALE) return old.bars;
  try {
    const last = old?.bars.at(-1), from = old?.from ?? start;
    let bars = toUs(await query(US, symbol, last?.[0] ?? from));
    if (last) {      // 接續的那一天價格或還原價不一樣，代表中間拆股或配息、以前的都重算過了，整份重抓
      const again = bars.find(b => b[0] === last[0]), same = k => again[k] === last[k] || Math.abs(again[k] / last[k] - 1) < 0.00002;
      bars = again && same(4) && same(6) ? union(old.bars, bars) : toUs(await query(US, symbol, from));
    }
    if (!bars.length) throw new Error('FinMind 沒有這檔的歷史');
    remember({ code: key, at: Date.now(), from, bars });
    return bars;
  } catch (err) {
    if (old) return old.bars;
    throw err;
  }
}
/** 一檔股票的基本面歷史 { per, fin, rev, div }。跟 K 線一樣只留在這個瀏覽器。 */
export function getFund(code) {
  const key = `${code}#fund`;
  if (!pending.has(key)) pending.set(key, loadFund(code, key).finally(() => pending.delete(key)));
  return pending.get(key);
}
async function loadFund(code, key) {
  let old = null;
  try { old = await tx('stock', 'readonly', s => s.get(key)); } catch { /* 沒有暫存 */ }
  if (old && Date.now() - old.at < STALE) return old;
  const miss = err => { if (err instanceof LimitError) throw err; return null; };
  try {
    const [per, fin, rev, div] = await Promise.all([
      query(FUND.per, code, old?.per?.at(-1)?.[0] ?? FUND_START).catch(miss), query(FUND.fin, code, FUND_START).catch(miss),
      query(FUND.rev, code, FUND_START).catch(miss), query(FUND.div, code, FUND_START).catch(miss)]);
    if (![per, fin, rev, div].some(Boolean)) throw new Error('FinMind 沒有回應');
    const rec = { code: key, at: per && fin && rev && div ? Date.now() : 0, per: union(old?.per || [], toPer(per || [])),
      fin: fin ? toFin(fin) : old?.fin || [], rev: rev ? toRev(rev) : old?.rev || [], div: div ? toDiv(div) : old?.div || [] };
    remember(rec);
    return rec;
  } catch (err) {
    if (old) return old;
    throw err;
  }
}
/** 一檔股票的除權息、減資、分割 { div, share }，算還原報酬用。三種都要查到才算數，少一種會算錯。 */
export function getActs(code) {
  const key = `${code}#act`;
  if (!pending.has(key)) pending.set(key, loadActs(code, key).finally(() => pending.delete(key)));
  return pending.get(key);
}
async function loadActs(code, key) {
  let old = null;
  try { old = await tx('stock', 'readonly', s => s.get(key)); } catch { /* 沒有暫存 */ }
  if (old && Date.now() - old.at < STALE) return old;
  try {
    const rec = { code: key, at: Date.now(), ...toActs(...await Promise.all([ACTS.div, ACTS.cut, ACTS.split].map(set => query(set, code, START)))) };
    remember(rec);
    return rec;
  } catch (err) {
    if (old) return old;
    throw err;
  }
}
/**
 * 「我的持股」用：從買進那天起的收盤價，和每次除權息、減資、分割的登記。算成股利和股數在 holdings.js。
 * { from, px: [[日期, 收盤]], res: [[除權息日, 前一天收盤, 參考價, 權值加息值, 權｜息｜權息]],
 *   pay: [[除息日, 每股現金, 除權日, 股票股利（元）, 現金增資認股率, 現金股利發放日]], cut: [[日期, 前一天收盤, 參考價, 是不是退還現金]], split: [[日期, 前一天收盤, 參考價]] }
 */
export function getHold(code, from) {
  const key = `${code}#hold`;
  if (!pending.has(key)) pending.set(key, loadHold(code, key, from).finally(() => pending.delete(key)));
  return pending.get(key);
}
export const toHold = ([price, res, pay, cut, split]) => ({
  px: price.filter(r => r.close > 0).map(r => [r.date, r.close]),
  res: res.filter(r => r.before_price > 0 && r.after_price > 0).map(r => [r.date, r.before_price, r.after_price, r.stock_and_cache_dividend, r.stock_or_cache_dividend]).sort(byDate),
  pay: pay.map(r => [r.CashExDividendTradingDate || '', (r.CashEarningsDistribution || 0) + (r.CashStatutorySurplus || 0), r.StockExDividendTradingDate || '', (r.StockEarningsDistribution || 0) + (r.StockStatutorySurplus || 0), r.CashIncreaseSubscriptionRate || 0, r.CashDividendPaymentDate || '']),
  cut: cut.filter(r => r.ClosingPriceonTheLastTradingDay > 0 && r.PostReductionReferencePrice > 0).map(r => [r.date, r.ClosingPriceonTheLastTradingDay, r.PostReductionReferencePrice, /cash|現金|退還/i.test(r.ReasonforCapitalReduction)]),
  split: split.filter(r => r.before_price > 0 && r.after_price > 0).map(r => [r.date, r.before_price, r.after_price]) });
async function loadHold(code, key, from) {
  let old = null;
  try { old = await tx('stock', 'readonly', s => s.get(key)); } catch { /* 沒有暫存 */ }
  if (old && old.from > from) old = null;                  // 後來記了更早的買進，要重查
  if (old && Date.now() - old.at < STALE) return old;
  try {
    const rec = { code: key, from, at: Date.now(), ...toHold(await Promise.all([SETS.price, ACTS.div, FUND.div, ACTS.cut, ACTS.split].map(set => query(set, code, from)))) };
    remember(rec);
    return rec;
  } catch (err) {
    if (old) return old;
    throw err;
  }
}
/** 清掉持股用的暫存。暫存的代號看得出持有過什麼，登出、全部刪除時不留在這台裝置 */
export async function forgetHolds() {
  try { for (const k of await tx('stock', 'readonly', s => s.getAllKeys())) if (k.endsWith('#hold')) await tx('stock', 'readwrite', s => s.delete(k)); } catch { /* 沒有暫存 */ }
}
export const extend = async doc => mergeDoc(doc, await getLong(doc.code));

// ---------- 「我的今天」：好幾檔在同一天的三大法人 ----------
const DAY = 'today#hold';           // 存成一筆。名稱用 #hold 結尾，登出時 forgetHolds 會跟持股的暫存一起清掉
const asked = new Map();            // 查過但還沒有那天資料的，過一陣子再問
/**
 * codes 在 day 那天的買賣超（張）：{ by: Map(代號 → [外資, 投信, 自營, 合計]), why: 停下來的原因 }。一檔查一次，查到的同一天不用再查。
 * FinMind 會看到查了哪些代號，所以要使用者在那一頁同意過才能叫 (today.js)。
 */
export async function getDay(codes, day, onStep = () => {}) {
  let rec = null, why = null, n = 0;
  try { rec = await tx('stock', 'readonly', s => s.get(DAY)); } catch { /* 沒有暫存 */ }
  const by = rec?.day === day ? { ...rec.by } : {}, list = codes.filter(c => !by[c] && !(Date.now() - asked.get(`${c} ${day}`) < REST)), of = list.length;
  const work = async () => {
    for (let c = list.shift(); c && !why; c = list.shift()) {
      try { const r = toInsti(await query(SETS.insti, c, day)).find(x => x[0] === day); if (r) by[c] = r.slice(1); else asked.set(`${c} ${day}`, Date.now()); } catch (err) { why ??= err; }
      onStep(++n, of);
    }
  };
  if (of) { await Promise.all([work(), work(), work()]); await remember({ code: DAY, at: Date.now(), day, by }); }
  return { by: new Map(codes.filter(c => by[c]).map(c => [c, by[c]])), why };
}
export async function forgetDay() { asked.clear(); try { await tx('stock', 'readwrite', s => s.delete(DAY)); } catch { /* 沒有暫存 */ } }
