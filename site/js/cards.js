// 影片小卡：把一天的盤後重點分成幾張直式圖，每張放什麼。句子來自 recap.js，畫圖在 ui/cardsView.js。
//
// 小卡是要放進影片公開的，規則跟分享圖 (share.js) 一樣：
//   * 只放本站自己的政府開放資料，每張下面都有來源文字，keys 就是那張用到的資料。
//   * 不放 FinMind、美股的資料和公司 logo。
//   * 只說當天的數字，不說漲跌的原因，不推薦股票。漲的和跌的一起放。
import { has, lots, pct } from './format.js';
import { term } from './i18n.js';
import * as recap from './recap.js';

/** 影片的大小 1080×1920。w、h 是排版用的大小，scale 是放大幾倍存檔 */
export const SIZE = { w: 540, h: 960, scale: 2 };
/** YouTube Shorts 會用標題和按鈕蓋住上面、下面和右邊，字和來源只放在這個範圍裡（排版用的大小） */
export const SAFE = { left: 36, right: 70, top: 100, bottom: 212 };

const QUOTES = ['twse_quotes', 'tpex_quotes'], PROFILE = ['profile_twse', 'profile_tpex'], MARGIN = ['twse_margin', 'tpex_margin'], EXDIV = ['exdiv_twse', 'exdiv_tpex'], AGM = ['agm_twse', 'agm_tpex'];
const yi = v => `${lots(v)} 億`, plus = v => `${v > 0 ? '+' : ''}${lots(v)}`;
const share = v => `${v.toFixed(1)}%`;

// 每一塊 { t: 種類, … }：big 大數字、breadth 漲跌家數、tiles 幾格數字、bars 兩條比長短、line 股價線、rows 清單、text 一段話
const breadth = m => ({ t: 'breadth', up: m.up, flat: m.flat, down: m.down });
const bars = (...list) => ({ t: 'bars', list: list.map(([label, value, text, color]) => ({ label, value, text, color })) });

function market(p) {
  const m = p.market, x = m.index, blocks = [];
  if (x) blocks.push({ t: 'big', label: '加權指數', value: lots(x.close), sub: `${plus(x.chg)} 點`, sign: x.chg });
  blocks.push(breadth(m), { t: 'tiles', list: [
    { label: '漲停', value: `${m.limit_up} 檔`, sign: 1 }, { label: '跌停', value: `${m.limit_down} 檔`, sign: -1 },
    { label: '成交值約', value: yi(m.value), sign: 0 },
    x && has(x.tsmc) ? { label: '台積電影響約', value: `${plus(x.tsmc)} 點`, sign: x.tsmc } : has(m.above20) ? { label: '站上月線', value: `${m.above20.toFixed(0)}%`, sign: 0 } : null,
  ].filter(Boolean) });
  return { id: 'market', name: '大盤', title: recap.headline(p), blocks, note: x && has(x.tsmc) ? '成交值和台積電點數是估算。' : '成交值是估算。', keys: [x && 'index', ...QUOTES, x && has(x.tsmc) && PROFILE[0]] };
}

/** 三件事：每一種配一塊看得懂的圖 */
const VISUAL = {
  value(p) { const m = p.market; return { block: m.value20 ? bars(['今天', m.value, yi(m.value), '--accent'], ['前 20 個交易日平均', m.value20, yi(m.value20), '--flat']) : null, note: '成交值用收盤價乘成交量估算，含 ETF。', keys: QUOTES }; },
  sector(p, k) { const s = p.sectors.in.find(x => x.name === k.name); return { block: bars(['今天', s.share, share(s.share), '--accent'], ['前 20 個交易日平均', s.was, share(s.was), '--flat']), note: '只代表成交多寡，不代表買超。', keys: [...QUOTES, ...PROFILE] }; },
  limit(p) { const m = p.market; return { block: bars(['漲停', m.limit_up, `${m.limit_up} 檔`, '--up'], ['跌停', m.limit_down, `${m.limit_down} 檔`, '--down']), keys: QUOTES }; },
  new(p) { const m = p.market; return { block: bars(['60 日新高', m.hi, `${m.hi} 檔`, '--up'], ['60 日新低', m.lo, `${m.lo} 檔`, '--down']), keys: QUOTES }; },
  margin(p) { return { block: { t: 'big', label: '個股融資餘額', value: `${lots(p.chips.margin.total)} 張`, sub: '', sign: 0 }, keys: MARGIN }; },
  streak(p) { return { block: breadth(p.market), keys: QUOTES }; },
  diverge(p) { const m = p.market; return { block: { t: 'tiles', list: [{ label: '加權指數', value: pct(m.index.pct), sign: m.index.pct }, { label: '平均每檔', value: pct(m.avg), sign: m.avg }] }, keys: ['index', ...QUOTES] }; },
  stock(p, k) { const r = p.unusual.find(x => x.code === k.code); return { block: { t: 'line', code: r.code, sign: r.pct }, keys: [r.m === 'TPEx' ? QUOTES[1] : QUOTES[0]] }; },
};
const picks = p => recap.picks(p).map((x, i) => {
  const v = VISUAL[x.k.split('_')[0]](p, p.picks[i]);
  return { id: `pick${i + 1}`, name: `重點 ${i + 1}`, title: x.title, blocks: [v.block, x.text && { t: 'text', text: x.text }].filter(Boolean), note: v.note || '', keys: v.keys };
});

function sectors(p) {
  const row = s => ({ name: term(s.name), was: share(s.was), now: share(s.share), chg: s.chg });
  const groups = [['比重增加', p.sectors.in], ['比重減少', p.sectors.out]].filter(([, l]) => l.length).map(([name, l]) => ({ name, rows: l.slice(0, 3).map(row) }));
  if (!groups.length) return null;
  return { id: 'sectors', name: '產業', title: '成交往哪些產業移動', blocks: [{ t: 'sectors', groups }], note: '佔個股成交值的比重，前 20 個交易日平均 → 今天。只代表成交多寡，不代表買超。', keys: [...QUOTES, ...PROFILE] };
}

function movers(p) {
  const groups = [['漲最多', p.gainers], ['跌最多', p.losers]].filter(([, l]) => l.length).map(([name, l]) => ({ name, rows: l.slice(0, 4).map(r => ({ name: r.name, code: r.code, text: pct(r.pct), sign: r.pct })) }));
  if (!groups.length) return null;
  return { id: 'movers', name: '漲跌最多', title: '今天漲跌最多的股票', blocks: [{ t: 'movers', groups }], note: '只列成交值 3 億以上的普通股，照漲跌幅排，不是推薦。', keys: QUOTES };
}

const MOST_DATES = 5;
function dates(p) {
  const a = recap.ahead(p); if (!a) return null;
  const all = a.list.map((e, i) => ({ ...e, i })), due = all.filter(e => e.kind === '公布期限'), ex = all.filter(e => e.kind.startsWith('除')), agm = all.filter(e => e.code && !e.kind.startsWith('除'));
  if (!ex.length && !agm.length) return null;            // 公布期限是法規的日期，沒有資料來源可以寫，不單獨成一張
  // 位置不夠時：公布期限、一場股東會和有現金股利的先放，再照日期排回來
  const list = [...due.slice(0, 1), ...agm.slice(0, 1), ...ex.filter(e => e.text), ...agm.slice(1), ...ex.filter(e => !e.text)].slice(0, MOST_DATES).sort((x, y) => x.i - y.i);
  const rows = list.map(e => ({ day: recap.md(e.date), week: `週${recap.weekday(e.date)}`, name: e.name || e.text, kind: e.kind, text: e.name ? e.text : '' })), some = l => list.some(e => l.includes(e));
  return { id: 'dates', name: '接下來', title: '接下來一週的日期', blocks: [{ t: 'dates', rows }], note: '日期是公司和交易所公布的預告，可能再調整。', keys: [...(some(ex) ? [...EXDIV, ...QUOTES] : []), ...(some(agm) ? AGM : [])] };
}

/** 這一天可以做的小卡，照影片講的順序，跟「短影片重點」的文字同一個順序。每張 { id, name, title, blocks, note, keys } */
export const cardsOf = p => [market(p), ...picks(p), sectors(p), movers(p), dates(p)].filter(Boolean).map(c => ({ ...c, keys: [...new Set(c.keys.filter(Boolean))] }));

/** 個股那張的股價線：到那一天為止最近 60 根收盤價。以前的日子不會畫到後來的價格 */
export function closes(doc, date, n = 60) {
  const bars = doc.bars.filter(b => b[0] <= date).slice(-n);
  return bars.length > 4 && bars.at(-1)[0] === date ? { dates: bars.map(b => b[0]), values: bars.map(b => b[4]) } : null;
}
export const fileOf = (p, card, i) => `${i + 1}_${card.name.replaceAll(' ', '')}.png`;
export const oneFile = (p, card) => `盤後小卡_${p.date}_${card.name.replaceAll(' ', '')}.png`;
export const zipFile = p => `盤後小卡_${p.date}.zip`;
