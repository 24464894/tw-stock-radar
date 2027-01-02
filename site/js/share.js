// 分享圖：一張圖裡放什麼、哪些資料可以公開、來源怎麼寫。畫圖和視窗在 ui/shareView.js。
//
// 分享圖是要貼到社群給大家看的，所以只能放本站自己的政府開放資料：
//   * FinMind 2026-12-27 回信：使用者用自己的 token 查到的資料「只顯示給用戶本人」。所以線圖換回本站自己的日子，回測用本站的資料重跑。
//   * IEX 規定附上固定文字「和連結」，圖片裡沒有可以按的連結，所以美股頁沒有這個按鈕。
//   * 政府資料開放授權條款第三條：沒有標示提供機關，等於沒有得到授權。所以每張圖下面都有 credit()，不能拿掉。
//   * 公司 logo 是各公司的商標，不放。
import { term } from './i18n.js';
import { num, numPct, has } from './format.js';

/** 圖的形狀：寬高是排版用的大小，scale 是放大幾倍存檔（1600×900、1080×1350、1080×1920） */
export const SIZES = [
  { id: 'wide', name: '橫式', use: '網頁、X、Facebook', w: 800, h: 450, scale: 2 },
  { id: 'tall', name: '直式', use: 'IG、Threads', w: 540, h: 675, scale: 2 },
  { id: 'story', name: '限時動態', use: 'Shorts、Reels、限時動態', w: 432, h: 768, scale: 2.5 },
];
export const sizeOf = id => SIZES.find(s => s.id === id) || SIZES[0];

// ---------------------------------------------------------------- 來源
const QUOTES = { TWSE: 'twse_quotes', TPEx: 'tpex_quotes' }, MARGIN = { TWSE: 'twse_margin', TPEx: 'tpex_margin' }, EXDIV = { TWSE: 'exdiv_twse', TPEx: 'exright_tpex' };
const OF_STUDY = { margin: MARGIN, short: MARGIN, insti: { TPEx: 'tpex_insti' }, insticum: { TPEx: 'tpex_insti' }, sbl: { TPEx: 'sbl_tpex' }, holders: { TWSE: 'holders', TPEx: 'holders' } };
const OF_RULE = { margin: ['twse_margin', 'tpex_margin'], insti: ['tpex_insti'], fin: ['ratio_twse', 'ratio_tpex', 'rev_twse', 'rev_tpex'] };
const uniq = list => [...new Set(list.filter(Boolean))];

/** 線圖用到哪些官方資料（data/meta.json 的 key）。studies：圖上的指標；exdiv：有除權息記號或還原股價；compare：[比較對象的代號, 市場] */
export const chartKeys = ({ market, studies = [], exdiv = false, compare = [] }) => uniq([
  QUOTES[market], ...studies.map(k => OF_STUDY[k]?.[market]), exdiv && EXDIV[market],
  ...compare.flatMap(([code, m]) => (code === '@TAIEX' ? ['index'] : code[0] === '@' ? Object.values(QUOTES) : [QUOTES[m], exdiv && EXDIV[m]])),
]);
/** 回測用到哪些官方資料。uses：規則用到的資料種類 (lang.js)；market：單一股票的市場，多檔就不給；adj：用還原股價 */
export const testKeys = ({ uses = [], market = null, adj = false }) => {
  const mine = k => !market || !/_?(twse|tpex)_?/.test(k) || k.includes(market.toLowerCase());
  return uniq([...(market ? [QUOTES[market]] : Object.values(QUOTES)), ...(adj ? (market ? [EXDIV[market]] : Object.values(EXDIV)) : []), ...uses.flatMap(u => OF_RULE[u] || []).filter(mine)]);
};

/** 圖下面的來源文字，照授權條款附件的「顯名聲明」寫：提供機關、年份、資料名稱，再加固定的授權文字。sources 是 meta.json 的那一份 */
export function credit(sources, keys, year) {
  const by = new Map();
  for (const k of keys) {
    const s = (sources || []).find(x => x.key === k); if (!s) throw new Error('找不到資料來源的名稱，先不做分享圖');
    const [who, what] = term(s.name).split(/\s*[｜|]\s*/);
    by.set(who, [...(by.get(who) || []), what]);
  }
  return [`資料來源：${[...by].map(([who, list]) => `${who} ${year}［${list.join('、')}］`).join('；')}。`,
    '此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。政府資料開放授權條款：https://data.gov.tw/license'];
}

// ---------------------------------------------------------------- 線圖
/** 使用者正在看哪一段 → 只有本站資料的那張圖要看哪一段（第幾根到第幾根）。整段都在本站資料以前，就看最後一段 */
export function sameView(times, first, last) {
  const from = times.findIndex(t => t >= first); let to = times.length - 1;
  while (to > 0 && times[to] > last) to--;
  return from >= 0 && to - from >= 4 ? [from, to] : [Math.max(0, times.length - 120), times.length - 1];
}
export const chartFile = ({ code, last, adj }) => `${code}_${last}${adj ? '_還原' : ''}_尋牛.png`;

// ---------------------------------------------------------------- 回測
const FEW_TRADES = 30, FEW_DAYS = 500;
/** 回測圖上的字和線。name：策略名稱；stock：單一股票的名稱；universe：股票範圍的說法。一定有時段、對照、最大回落和「不代表未來」，不能只剩報酬 */
export function testCard(r, { name, stock, universe }) {
  const s = r.stats, single = r.settings.universe === 'single', many = r.pine && !single, cap = r.settings.capital, pc = list => list.map(v => (has(v) ? (v / cap - 1) * 100 : null));
  return {
    title: name || '我的策略', sub: single ? `回測 ${r.settings.code} ${stock || ''}` : `回測 ${universe}，${r.stocks.toLocaleString()} 檔`,
    period: `${r.dates[0]} 到 ${r.dates.at(-1)}，${r.dates.length} 個交易日`,
    tiles: [
      { label: many ? '平均總報酬' : '總報酬', value: numPct(s.totalReturn, 1), sign: s.totalReturn },
      { label: r.bench?.name || '對照', value: numPct(s.benchReturn, 1), sign: s.benchReturn },
      { label: '最大回落', value: numPct(s.maxDrawdown, 1), sign: 0 },
      { label: `勝率，賣掉 ${s.trades} 筆`, value: s.winRate === null ? '—' : `${num(s.winRate, 0)}%`, sign: 0 },
    ],
    dates: r.dates,
    lines: [{ name: '這個策略', color: 'var(--bt-mine)', values: pc(r.equity) }, ...(r.bench ? [{ name: r.bench.name, color: 'var(--bt-bench)', values: pc(r.bench.equity) }] : [])],
    warn: ['過去的結果不代表未來，也不是投資建議。', s.trades < FEW_TRADES ? `只有 ${s.trades} 筆賣掉的交易，可能只是運氣。` : r.dates.length < FEW_DAYS ? `只有 ${r.dates.length} 個交易日，還看不出策略好不好。` : '', r.adj ? '用還原股價，股利算成再買進同一檔。' : '股價沒有還原，沒有算股利。'].filter(Boolean),
    file: `${single ? r.settings.code : '策略'}_回測_${r.dates.at(-1)}_尋牛.png`,
  };
}
