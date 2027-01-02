// 跑回測或選股，和結果要給人看的部分：提醒、規則說明、交易明細、買賣點。畫面在 ui/strategy/runPanel.js。
import { getWatchlist, DEFAULT_WATCHLIST } from '../store.js';
import { cleanSettings, isUsRun, REASON } from './backtest.js';
import { num } from '../format.js';
import * as runner from './runner.js';
import { isPine } from './compileAny.js';
import * as pineRunner from './pine/runner.js';
import { cancelTune } from './tuner.js';

/** 改一個設定。k 是設定名稱，v 是輸入框裡的文字 */
export const changeSetting = (settings, k, v) => cleanSettings({ ...settings, [k]: k === 'code' ? v.trim().toUpperCase() : v });

/** type: 'backtest' 回測、'screen' 選股。onProgress(第幾檔, 共幾檔) 只有 Pine 會叫 */
// siteOnly：接了 FinMind token 也只用本站的資料，做分享圖用
export async function runStrategy(type, { source, settings, base, siteOnly = false, onProgress }) {
  cancelTune();
  const codes = settings.universe === 'watchlist' ? getWatchlist() ?? DEFAULT_WATCHLIST : undefined, job = { source, settings: { ...settings, codes }, base, siteOnly };
  try { return isPine(source) ? await pineRunner.run(type, { ...job, onProgress }) : await runner.run(type, job); } catch (err) {
    throw /Failed to fetch|NetworkError|Load failed/i.test(err.message) ? new Error('歷史資料下載失敗，請檢查網路再試一次') : err;
  }
}
/**
 * 美股的結果換成台幣：一開始把本金換成美元、最後換回來。fx 是 fx.js 的 rates()。
 * 回傳 { ret 換成台幣的總報酬 %, from, to 頭尾的匯率 }，查不到匯率就是 null
 */
export function inTwd(r, fx) {
  const from = fx?.at(r.dates[0]), to = fx?.at(r.dates.at(-1));
  return isUsRun(r.settings) && from && to ? { ret: ((1 + r.stats.totalReturn / 100) * to / from - 1) * 100, from, to } : null;
}
export const cancelRun = () => { cancelTune(); pineRunner.cancel(); runner.cancel(); };

export const why = t => (Object.hasOwn(REASON, t.reason) ? REASON[t.reason] : t.reason);   // Pine 的原因是程式裡寫的文字，放進網頁要 esc()
/** 全部交易（含還沒賣的），新的在前 */
export const allTrades = r => [...r.trades, ...r.open].sort((a, b) => (a.entry < b.entry ? 1 : a.entry > b.entry ? -1 : 0));

/** 「先看這裡」要提醒的事 */
export function cautions(r) {
  const s = r.stats, single = r.settings.universe === 'single', chosen = r.period?.start || r.period?.end;
  return [
    r.reports ? reportCaution(r, single) : '',
    adjCaution(r, single),
    ...(chosen ? [
      late(r),
      r.dates.length < 500 ? `這段時間只有 ${r.dates.length} 個交易日，不夠判斷一個策略好不好。換幾段不同的時間再跑，漲的和跌的都試試。` : '',
    ] : [r.dates.length < 500 ? `歷史只有 ${r.dates[0]} 到 ${r.dates.at(-1)} 共 ${r.dates.length} 個交易日，遠遠不夠判斷一個策略好不好。${single && !r.finmind ? '接上你的 FinMind token，就能用多年資料回測這一檔。' : ''}` : '']),
    r.late ? `${r.late.market === 'TPEx' ? '上櫃' : '上市'}股票的歷史從 ${r.late.date} 才開始，之前的日子只有${r.late.market === 'TPEx' ? '上市' : '上櫃'}股票。` : '',
    s.trades < 30 ? `只有 ${s.trades} 筆賣掉的交易，太少了，結果很可能是運氣。` : '',
    r.skipped.slots ? `有 ${r.skipped.slots.toLocaleString()} 次訊號因為名額滿了沒買到。改「排序」或持有檔數，結果可能差很多。` : '',
    ...(r.pine ? pineCautions(r) : []),
  ].filter(Boolean);
}
/** 還原股價能算到多久以前 */
function adjCaution(r, single) {
  if (!r.adj) return '';
  if (!single) return `還原股價要有除權息參考價才算得準，本站從 ${r.adj.since} 開始每天存，所以從那天之後才開始買賣。資料會一天一天變長。`;
  return r.finmind ? '' : `這一檔的還原股價從 ${r.period?.since || r.dates[0]} 開始，更早的除權息本站沒有參考價。`;
}
/** 選的開始日比實際開始的早：資料還沒開始，或指標要先累積 */
function late(r) {
  const { start, since } = r.period, real = r.dates[0];
  if (!start || Date.parse(real) - Date.parse(start) <= 12 * 864e5) return '';      // 差幾天是假日，最長是過年
  if (r.reports) return '';                                                         // 從有季報那天算起，另外有說明
  return since > start ? `你選從 ${start} 開始，但資料從 ${since} 才有，所以從 ${real} 開始算。` : `你選從 ${start} 開始，但指標要先有 ${r.need} 天的資料，所以從 ${real} 開始算。`;
}
function reportCaution(r, single) {
  const { since } = r.reports, how = '回測季報條件要選單一股票，並接上你的 FinMind token。';
  if (!since) return `這段期間沒有任何季報或營收資料，用到它們的條件一律不成立。${single ? '' : how}`;
  const left = r.dates.filter(d => d >= since).length;
  if (left < 60) return `季報和營收從 ${since} 才有資料，這次回測只有最後 ${left} 天用得到，之前的日子都當作不成立，結果不能當真。${how}`;
  return `季報和營收從 ${since} 開始有資料，所以從這天開始算。FinMind 沒有提供公布日期，所以用法定公布期限當公開日；公司後來更正過的數字，看不出當時是多少。`;
}
function pineCautions(r) {
  const p = r.pine, s = r.skipped, out = [];
  if (r.failed.length) out.push(`有 ${r.failed.length} 檔執行失敗，沒有算進來。例如 ${r.failed[0].code}：${r.failed[0].message}`);
  if (s.limitUp || r.sellBlocked) out.push(`有 ${[s.limitUp && `${s.limitUp} 筆買在整天鎖漲停`, r.sellBlocked && `${r.sellBlocked} 筆賣在整天鎖跌停`].filter(Boolean).join('、')}的日子，實際上很可能成交不了，但 Pine 的規則會當作成交。`);
  if (p.tooBig) out.push(`有 ${p.tooBig.toLocaleString()} 筆超過當天成交量的 10%，實際上很難用這個價格買到。`);
  if (p.broke) out.push(`${r.settings.universe === 'single' ? '這個策略' : `有 ${p.broke} 檔`}中途賠到超過本金，實際上早就不能再買了，後面的數字不能當真。`);
  if (p.shorts) out.push(`有 ${p.shorts} 筆放空。沒有算融券的保證金、利息和能不能借到券。`);
  if (p.breaks) out.push(`${r.settings.universe === 'single' ? '這檔' : `有 ${p.breaks} 檔`}期間有分割或減資，之前的價格已經換算成現在的基準，買賣價會跟當時看到的不同。`);
  for (const w of r.warnings) out.push(`Pine 引擎：${w}`);
  return out;
}

const ADJ = '除權息、減資以前的價格都換算成最新一天的基準，等於拿到股利就馬上再買進同一檔，沒有扣股利的稅。所以買賣價會跟當時看到的不一樣，寫死價格的條件（例如收盤 > 100）也是拿換算後的價格來比。查不到參考價的日子不算。';
const span = r => (r.period?.start || r.period?.end ? [['選的時段', `${r.pine ? '開始日之前程式照樣執行，讓指標和變數先累積，但不會下單。' : '開始日之前的資料只拿來算指標，不會有買賣。'}結束日之後的資料完全沒有用到，結束時還沒賣的用當天收盤價估。`]] : []);
/** 這個回測怎麼算、有什麼限制：[標題, 說明] */
export function rules(r) {
  const one = r.settings.universe === 'single', us = isUsRun(r.settings);
  const usCost = `手續費 ${r.settings.feeUs}%，每次買賣都收，沒有算最低收費；再加上滑價。沒有證交稅。賣出時美國證管會和 FINRA 收的零頭、台灣的海外所得稅都沒有算。`;
  if (!r.pine) return [
    ...(r.reports ? [['季報和營收', '公開之後的第一個交易日收盤才看得到，不會拿季底那天就用。累計數字每年第 1 季重新算起。']] : []),
    ['不偷看未來', '收盤後才看訊號，下一個交易日用開盤價成交。停損停利也是看收盤價、隔天開盤賣，所以實際虧損可能比設定的多。'],
    us ? ['股價', '拆股已經還原，股利沒有，所以報酬會比真的低一點，除息當天的下跌也可能觸發停損。'] : r.adj ? ['用還原股價', ADJ] : ['股價沒有還原', '除權息當天的下跌會被當成虧損，也沒有算進股利，所以報酬偏低，停損也可能被除息觸發。分割、減資時用改變前最後的收盤價結算。打開上面的「用還原股價」就會把這些算進去。'],
    ...span(r),
    ['成本', us ? usCost : '手續費 0.1425% × 折扣，每筆最低 20 元；賣出證交稅股票 0.3%、0 開頭的 ETF 等 0.1%；再加上滑價。'],
    us ? ['成交限制', '以 1 股為單位，一次最多買當天成交量的 10%。美股沒有漲跌停。'] : ['成交限制', `資金平分成 ${one ? 1 : r.settings.positions} 份，以 1 股為單位。開盤就鎖漲停買不到（這次 ${r.skipped.limitUp} 次）、鎖跌停賣不掉（${r.sellBlocked} 次），一次最多買當天成交量的 10%。`],
    ['停牌或下市', '抱到停牌的股票會停在最後一個收盤價，恢復交易才賣得掉；如果下市了，真正的損失可能更大。'],
    ['改到好看為止', '同一段歷史上反覆調整參數，或只挑好看的時段，很容易只是剛好符合過去。'],
  ];
  const script = r.pine.script;
  return [
    ['照 Pine 的規則成交', '市價單在下一個交易日開盤成交；停損、停利和掛單在盤中碰到價格就成交，不用等收盤。這跟「中文寫法」的回測不同，那邊停損停利是看收盤、隔天開盤才賣。'],
    ['錢不夠就不買', '買幾股是用訊號那天的收盤價算的。隔天開盤變貴、錢不夠時，Pine 會取消整筆買單，明細裡看不到。用超過 90% 的資金買時很常發生。'],
    ...span(r),
    ['只有日線', '同一天又碰到停損又碰到停利時，Pine 用開高低收猜哪個先到，不一定跟當天真的走勢一樣。'],
    one ? ['股數', '照程式裡的設定，最小單位是 1 股。'] : ['每檔分開跑', `每一檔都各用 ${short(r.settings.capital)} 元自己跑一次，再把結果平均，不是一筆錢同時買很多檔。「對照」也是把同一批股票都抱著的平均。`],
    us && !script ? ['成本', `不用程式裡寫的手續費和滑價，改用上面的設定：${usCost}`] : script ? ['成本', '照程式裡 strategy() 寫的本金、手續費和滑價，沒有算證交稅。適合拿來跟 TradingView 比對。']
      : ['成本', '不用程式裡寫的手續費和滑價，改用上面的設定：手續費 0.1425% × 折扣，每筆最低 20 元；賣出證交稅股票 0.3%、ETF 0.1%；再加滑價。算下一次買幾股時會先扣掉已經付的成本（用平均費率估）。'],
    us ? ['成交量', 'Pine 不管成交量，一律當作買得到、賣得掉。'] : ['鎖漲跌停、成交量', 'Pine 不管這些，一律當作買得到、賣得掉。上面會列出有幾筆可能成交不了。'],
    us ? ['股價', '拆股已經還原，股利沒有，所以報酬會比真的低一點。跟 TradingView 的還原設定不同時，結果會不一樣。'] : r.adj ? ['用還原股價', ADJ] : ['股價', '分割、減資有換算，除權息沒有，也沒有算進股利，所以報酬偏低。跟 TradingView 的還原設定不同時，結果會不一樣。'],
    ['改到好看為止', '同一段歷史上反覆調整參數，或只挑好看的時段，很容易只是剛好符合過去。'],
  ];
}

/** 每檔成績（多檔時）。shown 太長時只留頭尾，中間用 null 隔開 */
export function perStock(r) {
  const list = r.pine.perStock;
  return { total: list.length, traded: list.filter(s => s.trades + s.open).length, win: list.filter(s => s.ret > 0).length, shown: list.length > 40 ? [...list.slice(0, 20), null, ...list.slice(-20)] : list };
}
/** plot() 畫的線。overlay 跟股價畫在一起，own 另外一格，other 是沒畫的圖形種類數 */
export function plotLines(r) {
  const all = r.pine?.plots?.list || [], named = l => l.map((p, i) => ({ name: p.title || `線 ${i + 1}`, values: p.values }));
  return { overlay: named(all.filter(p => p.overlay)), own: named(all.filter(p => !p.overlay)), other: r.pine?.plots?.other || 0 };
}
export const short = v => v.toLocaleString('zh-TW', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : Math.abs(v) < 1000 ? 1 : 0 });

/** 買賣點：[{ i 第幾天, v 價格, kind: 'buy' | 'sell', text }] */
export function tradeMarks(r, trades) {
  const at = new Map(r.dates.map((d, i) => [d, i])), marks = [];
  for (const t of trades) {
    const a = at.get(t.entry), b = at.get(t.exit);
    const sold = t.side < 0;
    if (a !== undefined) marks.push({ i: a, v: t.entryPrice, kind: sold ? 'sell' : 'buy', text: `${sold ? '▼ 放空' : '▲ 買進'} ${num(t.entryPrice)}` });
    if (b !== undefined) marks.push({ i: b, v: t.exitPrice, kind: sold ? 'buy' : 'sell', text: `${sold ? '▲' : '▼'} ${why(t)} ${num(t.exitPrice)}` });
  }
  return marks;
}

/** 下載用的 CSV。="2330" 是為了讓 Excel 不要把代號變成數字 */
export function tradesCSV(trades) {
  const head = ['代號', '名稱', '訊號日', '買進日', '買進價', '賣出日', '賣出價', '股數', '成本', '損益', '報酬%', '持有天數', '原因'];
  const rows = trades.map(t => [`="${t.code}"`, t.name, t.signal, t.entry, t.entryPrice.toFixed(2), t.exit || '', t.exitPrice.toFixed(2), t.shares, Math.round(t.cost), Math.round(t.pnl), t.ret.toFixed(2), t.bars, `${t.side < 0 ? '放空 ' : ''}${why(t)}`.replace(/^[=+\-@\t]/, "'$&")]);   // 開頭是 = 的文字，Excel 會當公式執行
  return '\ufeff' + [head, ...rows].map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
}
