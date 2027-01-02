// 讀每日資料檔（snapshot.json、market.json…），和「上次看的股票」。畫面不直接讀檔案，都從這裡拿。
import { loadStock } from './chart.js';
import { ROOT, localize } from './i18n.js';
import { setLogos } from './logos.js';

// 網址加 ?demo=1 就讀示範資料 (python -m fetcher.demo 產生)
export const BASE = ROOT + (new URLSearchParams(location.search).has('demo') ? 'demo-data/' : 'data/');
const LAST = 'tw-stock-radar.last-symbol';

// 沒有網路時，背景程式 (offline/sw.js) 拿上次存的給我們，回應上會有 X-Kept
const kept = {};
/** 現在看的是不是上次存的資料 */
export const isKept = () => Boolean(kept['meta.json']);
async function getJSON(path, only = {}) {
  const res = await fetch(BASE + path, { cache: 'no-cache', ...only });
  kept[path] = res.headers.has('X-Kept');
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return localize(await res.json());
}

// 只有用到才下載的檔案，下載一次就記著。還沒產生（剛改版、還沒跑過每日更新）時由各頁自己說明。
const lazy = {};
const once = path => (lazy[path] ||= getJSON(path).catch(err => { delete lazy[path]; throw err; }));
export const market = () => once('market.json');
export const events = () => once('events.json').catch(() => ({ exdiv: [], disposal: [], agm: [] }));
/** 每次除權息的參考價 (fetcher/refs.py) */
export const refs = () => once('refs.json').catch(() => null);
/** 用還原股價算的選股欄位 (fetcher/adjusted.py)。還沒產生時是 null */
export const adj = () => once('adj.json').catch(() => null);
export const news = () => once('news.json').catch(() => []);
export const brokers = async byCode => (await once('brokers.json')).map(s => ({ ...s, name: byCode.get(s.code)?.name || '' }));
export const us = () => once('us/daily.json');        // 美股（試用）
export const usHalfHours = () => once('us/m30.json');
/** 一檔美股的財報 (fetcher/iex/fin.py)。沒有這家的（ETF、外國公司）是 null */
export const usFin = code => once(`us/fin/${encodeURIComponent(code)}.json`).catch(err => { if (/: 404$/.test(err.message)) return null; throw err; });
/** 每檔美股的名稱和最新價格，給搜尋、自選、警示、持股用，比 daily.json 小很多。{ date, by: 代號 → { code, name, close, chg_pct }, splits: [[代號, 日期, 一股變幾股]] } */
export const usQuotes = () => (lazy.usQuotes ||= once('us/index.json').then(d => ({ date: d.date, list: d.stocks, by: new Map(d.stocks.map(s => [s.code, s])), splits: d.splits || [] }))
  .catch(() => { delete lazy.usQuotes; return { date: '', list: [], by: new Map(), splits: [] }; }));
/** 美元兌台幣匯率 (fetcher/fx.py)，用 fx.js 查 */
export const fx = () => once('fx.json').catch(() => null);
/** 這一版網站什麼時候發佈、檢查結果在哪裡看。發佈時才產生 (pages.yml)，自己電腦上沒有 */
export const release = () => once('release.json').catch(() => null);
/** 有盤後重點的日子，新的在前 */
export const recapDays = () => once('recap/index.json').catch(() => []);
export const recap = date => once(`recap/${date}.json`);
export const stock = async code => {
  try { return await loadStock(BASE, code); } catch (err) { throw isKept() || !navigator.onLine ? new Error('現在沒有網路，這一檔還沒有存過。有網路時打開看一次，之後沒有網路也看得到。') : err; }
};

/** 開網站一定要有的三個檔案 */
export async function loadCore() {
  const all = only => Promise.all([getJSON('meta.json', only), getJSON('snapshot.json', only), getJSON('stocks.json', only), getJSON('logos.json', only).catch(() => null)]);      // 沒有 logo 也要能開
  let got = await all();
  // 網路時好時壞：有的是新的、有的是上次存的，日期會對不起來，就全部用上次存的
  const from = ['meta.json', 'snapshot.json', 'stocks.json'].map(p => kept[p]);
  if (from.includes(true) && from.includes(false)) got = await all({ cache: 'only-if-cached', mode: 'same-origin' }).catch(() => got);
  const [meta, snapshot, stocks, logos] = got;
  setLogos(logos, stocks);
  return { meta, snapshot, stocks, byCode: new Map(snapshot.stocks.map(s => [s.code, s])) };
}
export const rememberSymbol = code => localStorage.setItem(LAST, code);
/** 沒指定股票時要開哪一檔：上次看的，沒有就台積電 */
export function defaultSymbol(byCode, stocks) {
  const last = localStorage.getItem(LAST);
  if (last && byCode.has(last)) return last;
  return byCode.has('2330') ? '2330' : stocks[0]?.code;
}
