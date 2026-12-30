// 回測和選股用還原股價：把每一檔的歷史換算成最新一天的基準，之後的計算照舊。換算方法是 ../adjust.js，跟線圖同一套。
//
// 參考價從哪裡來：使用者接了 FinMind token、只跑一檔時用多年的；其他都用本站每天存的 (data/refs.json)。
//   * 查不到參考價的那一天以前都拿掉，不拿不準的價格湊。
//   * 一次跑很多檔時，從本站開始存參考價的那天 (floor) 才開始買賣。不然前面的日子只剩沒有除權息的股票，結果會偏。
import { adjust, ownSource, finSource } from '../adjust.js';

const orNull = v => (Number.isNaN(v) ? null : v), gone = v => (v === null || v === undefined ? NaN : v);
const lacks = (unsaid, i) => { for (let j = 0; j < unsaid.length; j += 2) if (i >= unsaid[j] && i < unsaid[j + 1]) return true; return false; };

/** 一檔。acts 是 FinMind 查來的除權息，refs 是本站存的 */
export function adjustStock(s, dates, refs, acts = null) {
  const bars = Array.from(s.day, (d, i) => [dates[d], s.open[i], s.high[i], s.low[i], s.close[i], s.volume[i], lacks(s.unsaid || [], i) ? undefined : orNull(s.chg[i])]);
  const { doc: { bars: out } } = adjust({ bars }, [finSource(acts), ownSource(refs, s.code, s.market)]), cut = s.n - out.length;
  const kept = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, ArrayBuffer.isView(v) ? v.slice(cut) : v])), col = k => Float64Array.from(out, b => gone(b[k]));
  return { ...kept, n: out.length, open: col(1), high: col(2), low: col(3), close: col(4), volume: col(5), chg: col(6), unsaid: [] };
}

/**
 * 整份資料。acts：代號 → FinMind 查來的除權息，只有單一股票才有。
 * today：只看最新一天符不符合，沒有買賣，不用管從哪天開始。
 * 多一個 adj：{ since 從哪天開始有, one 是不是只跑一檔 }，和 floor：最早可以從第幾天開始買賣
 */
export function adjustData(data, { refs = null, acts = new Map(), one = false, today = false }) {
  const stocks = data.stocks.map(s => adjustStock(s, data.dates, refs, acts.get(s.code)));
  const since = [...new Set(stocks.map(s => s.market))].map(m => refs?.since?.[m] || '9999').sort().at(-1) || '';
  const at = data.dates.findIndex(d => d >= since), floor = one || today ? 0 : at < 0 ? data.dates.length : at;
  if (floor >= data.dates.length) throw new Error('本站還沒有除權息參考價，現在不能用還原股價。請先關掉「用還原股價」');
  return { ...data, stocks, floor, adj: { since: one || today ? null : since, one } };
}

/** 照設定換算。沒有打開、或是美股（拆股已經還原），就原樣回傳。readRefs()：讀 refs.json；getActs(代號)：查 FinMind */
export async function withAdjusted(data, settings, { readRefs, getActs = null, today = false }) {
  if (!settings?.adj || data.stocks.some(s => s.market === 'US')) return data;
  const one = settings.universe === 'single', acts = new Map();
  if (one && data.finmind && getActs) for (const s of data.stocks) { const a = await getActs(s.code).catch(() => null); if (a) acts.set(s.code, a); }
  return adjustData(data, { refs: await readRefs(), acts, one, today });
}
