// 新手導覽：帶第一次來的人在真的頁面上走一遍，看懂 K 線圖、選股和回測。這裡寫走哪幾步、說什麼，和要不要再問他；畫面在 ui/tourView.js。
//
// 每一步指著頁面上的一個元件 (hook 就是它的 data-hook)。改版時元件拿掉或改名：
//   tests/test_feature_map.py、tests/browser/tour.spec.mjs 會失敗，網站不會發佈
//   萬一還是漏了，訪客只會少一個框，文字和「下一步」照常，不會卡住
import { EXAMPLES } from './plain/say.js';

/** 三段，可以各自打開：#/tour/screener。#/tour 是從頭 */
export const PARTS = [{ id: 'chart', name: '看線圖' }, { id: 'screener', name: '找股票' }, { id: 'backtest', name: '回測' }];

/**
 * page、hash：在哪一頁，和怎麼打開它。tab 是同一頁裡的分頁
 * hook：框起來的元件，可以好幾個一起框。top：捲到最上面，下面才放得下說明。draw：要不要畫 K 棒的圖
 * press、go、done：這一步要按哪裡、按鈕寫什麼、出現什麼就代表做到了（訪客自己按也算）
 * text、list、small：f 是畫面上現在的東西 { name 股票, strategy 策略 }，還沒讀到就是空的
 */
export const STEPS = [
  { id: 'candle', part: 'chart', page: 'chart', hash: '#/chart', hook: ['chart-cell'], draw: 'candle', title: '一根 K 棒就是一天',
    text: () => ['粗的部分從開盤價畫到收盤價，細線的兩頭是那天的最高價和最低價。', '紅色是收盤比開盤高，綠色是收盤比開盤低。很多美國網站的顏色剛好相反。'],
    small: f => (f.name ? `「${f.name}」只是拿來練習看圖，不是推薦。` : '') },
  { id: 'lines', part: 'chart', page: 'chart', hash: '#/chart', hook: ['chart-cell'], title: '彩色的線是平均價格',
    text: () => ['MA5 是最近 5 天收盤價的平均，MA20 是 20 天的。股價在線上面，就是比那段時間的平均貴。', '最下面的柱子是成交量，越高代表那天買賣越多。'],
    small: () => '這些都是已經發生的事，沒辦法告訴你明天會漲還是跌。' },
  { id: 'period', part: 'chart', page: 'chart', hash: '#/chart', hook: ['chart-tf', 'chart-cell'], title: '換成週、月，看遠一點',
    text: () => ['按「週」，一根 K 棒就變成一個星期；按「月」就是一個月。按按看，再按「日」就回來了。', '想看別檔，在最上面的搜尋框打代號或名稱。'] },
  { id: 'say', part: 'screener', page: 'screener', hash: '#/screener', hook: ['plain-box'], title: '用一句話說你要找什麼', press: 'plain-example', go: '試這個範例', done: 'plain-read',
    text: () => [`不用懂指標，把條件打成一句話就好。先試第一個範例：「${EXAMPLES[0]}」。`],
    list: () => [['本益比', '股價是公司每股一年獲利的幾倍'], ['殖利率', '一年配的現金股利，是股價的百分之幾']],
    small: () => '按下去會換掉這一頁現在的條件。' },
  { id: 'read', part: 'screener', page: 'screener', hash: '#/screener', hook: ['plain-read'], title: '先看它有沒有聽懂',
    text: () => ['每一段都會寫設成什麼條件，單獨看有幾檔符合。看不懂的會直接說，不會亂猜。', '想改數字，就改上面那句話，再按一次「幫我設條件」。'] },
  { id: 'results', part: 'screener', page: 'screener', hash: '#/screener', hook: ['screen-table'], top: true, title: '這些股票符合條件',
    text: () => ['符合條件，只代表數字剛好在你要的範圍裡，不是推薦。', '點任何一列會打開那檔的線圖。條件會留著，走完再回來點也可以。'] },
  { id: 'rule', part: 'backtest', page: 'paper', tab: 'sim', hash: '#/paper', hook: ['sim-strategy', 'sim-note'], title: '回測：拿一套規則，試過去的股價',
    text: f => [`先選一套規則，看過去照著買賣，會賺還是賠。${f.strategy ? `現在選的是「${f.strategy}」。` : ''}`, '打開「看策略內容」，就看得到什麼時候買、什麼時候賣。以後也可以自己寫。'] },
  { id: 'run', part: 'backtest', page: 'paper', tab: 'sim', hash: '#/paper', hook: ['run-backtest'], title: '跑一次看看', press: 'run-backtest', go: '開始回測', done: 'bt-result', wait: '正在算，好了會自己往下走。',
    text: () => ['會照上面選好的股票、時段和本金來算，手續費和證交稅也算進去。', '第一次要先下載股價，等一下就好。'] },
  { id: 'result', part: 'backtest', page: 'paper', tab: 'sim', hash: '#/paper', hook: ['bt-tiles'], top: true, title: '先看這三個數字',
    text: () => [],
    list: () => [['總報酬', '照規則買賣，最後賺賠多少'], ['對照', '同一段時間，買了就一直抱著會怎樣。輸給它，這套規則就沒有比較好'], ['最大回落', '中間從最高點跌下來，最多跌多少。想想自己受不受得了']],
    small: () => '過去賺錢，不代表以後也會。' },
];
/** 走完之後可以去哪裡 */
export const NEXT = [['#/today', '把常看的股票加進自選', 'tour-to-today'], ['#/strategy', '寫一套自己的規則', 'tour-to-strategy'], ['#/recap', '看今天的盤後重點', 'tour-to-recap'], ['#/about/app', '把尋牛放到手機或電腦的桌面', 'tour-to-app']];

/** 從哪一步開始：第幾段的第一步，或上次停的那一步 */
export const firstOf = part => Math.max(0, STEPS.findIndex(s => s.part === part));
/** route 是 route.js 的 parseRoute(網址) */
export const isHere = (step, route) => route.page === step.page && (!step.tab || route.tab === step.tab);

/** K 棒示範圖要的數字：最新一天的開高低收。body、wick 是 0（最低）到 1（最高）的位置 */
export function candle(doc) {
  const b = doc?.bars?.at(-1); if (!b || b.slice(1, 5).some(v => !(v > 0))) return null;
  const [day, open, high, low, close] = b, at = v => (high > low ? (v - low) / (high - low) : 0.5);
  return { name: doc.name, day, open, high, low, close, up: close >= open, from: at(Math.min(open, close)), to: at(Math.max(open, close)) };
}

// ---------- 要不要在首頁問他 ----------
const KEY = 'tw-stock-radar.tour';
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
/** state: 'going' 走到一半、'skipped' 不要了、'done' 走完了 */
export function remember(state, step = null) { try { localStorage.setItem(KEY, JSON.stringify(step ? { state, step } : { state })); } catch { /* 無痕模式：下次再問一次 */ } }

/** 已經在用的人：存過自選、條件、策略、持股這些 */
function settledIn() {
  try { return Object.keys(localStorage).some(k => ['tw-stock-radar.watchlist', 'tw-stock-radar.saved-screens', 'tw-stock-radar.strategies'].includes(k) || k.startsWith('tw-stock-radar.doc.')); } catch { return false; }
}
/** 首頁要不要放邀請：null 不用，{ at: 0 } 第一次來，{ at: 3 } 上次走到一半。跳過、走完和登入 (member) 的人不再問 */
export function invite(member = false) {
  const v = read();
  if (v.state === 'skipped' || v.state === 'done') return null;
  if (v.state === 'going') return { at: Math.max(0, STEPS.findIndex(s => s.id === v.step)), again: true };
  if (member || settledIn()) { remember('skipped'); return null; }
  return { at: 0, again: false };
}
