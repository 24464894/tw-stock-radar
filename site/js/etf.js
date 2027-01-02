// ETF 專區的計算：分類、排序、並排比較要列哪些。畫面在 ui/etfView.js。
// 資料：snapshot.json（價格、成交值、股東人數，所有股票都有）加上 etf.json（官方分類、淨值、規模、費用、配息，fetcher/etf.py）。
import { freshRows } from './screener.js';
import { STOCK_PAGES } from './stockPages.js';

/** ETF：代號 00 開頭。0050 這種 4 碼的也是 */
export const isEtf = code => /^00/.test(code || '');
export const MAX = 5;          // 一次最多並排幾檔，跟「比一比」一樣

// 投信投顧公會的類型代號。AH 是照指數的，AL 是主動式；第三碼 1 投資國內、2 跨國
const TYPES = { AH11: 'tw', AL11: 'tw', AH21: 'world', AL21: 'world', AH12: 'bond', AL12: 'bond', AH22: 'bond', AL22: 'bond', AH13: 'lev', AH23: 'lev', AH24: 'lev', AH25: 'reit', AH26: 'mix', FUT: 'goods' };
// 還沒有官方分類時看代號最後的英文字母。L 正向、R 反向、B 和 C 債券、D 主動式債券、T 股債平衡、U 期貨；A 是主動式股票，看不出投資哪裡
const TAIL = { L: 'lev', R: 'lev', B: 'bond', C: 'bond', D: 'bond', T: 'mix', U: 'goods' };
export const KIND = { tw: '台股', world: '海外股票', bond: '債券', lev: '槓桿反向', goods: '原物料和匯率', reit: '不動產', mix: '股債平衡' };
/** 投資什麼。不知道就是 null，不猜 */
export function kindOf(code, x) {
  const tail = code.slice(-1);
  return tail === 'L' || tail === 'R' ? 'lev' : TYPES[x?.type] || TAIL[tail] || null;
}
export const isActive = (code, x) => (x?.type && x.type !== 'FUT' ? x.type.startsWith('AL') : /[AD]$/.test(code));

// 大盤型：追蹤的指數是大家用來看整個市場的那幾個。名單是本站挑的，寫法照官方檔案（台、証這些字先統一）
const BROAD = ['臺灣50指數', '臺灣中型100指數', '臺灣證券交易所發行量加權股價指數', 'MSCI臺灣指數', '標普500指數', 'NASDAQ-100指數', '美國納斯達克100指數', '道瓊斯工業平均指數',
  '東證股價指數', '東證股價總報酬指數', '日經平均股價指數', '日經225指數', '歐洲STOXX50指數', '富時發展歐洲指數', '標普TIP世界股票指數',
  '滬深300指數', '上證180指數', '上證50指數', '深證100指數', '富時中國A50指數', 'MSCI中國指數', '恆生指數', '恆生H股指數', '恆生中國企業指數', 'NIFTY指數', 'KOSPI200指數', 'KOSPI50指數', '富時越南30指數'];
const same = s => s.normalize('NFKC').replace(/台/g, '臺').replace(/証/g, '證').replace(/恒/g, '恆').replace(/[\s®]/g, '');
const broad = new Set(BROAD.map(same));
const stockLike = r => r.kind === 'tw' || r.kind === 'world' || (!r.kind && !r.type);
export const GROUPS = [
  { id: 'all', name: '全部', test: () => true },
  { id: 'broad', name: '大盤型', test: r => (r.kind === 'tw' || r.kind === 'world') && Boolean(r.index) && broad.has(same(r.index)), note: '追蹤的是大家用來看整個市場的指數，像臺灣 50、加權、MSCI 臺灣、標普 500、NASDAQ-100、日經、東證。名單是本站挑的，不是官方分類。上櫃的 ETF 沒有官方的指數名稱，不會列在這裡。' },
  // 英文版的名稱是英文，所以看中文原名 (zh)
  { id: 'income', name: '高股息', test: r => stockLike(r) && /息|股利|收益/.test(`${r.zh || r.name} ${r.full || ''}`), note: '照名稱分的：股票型 ETF 的名稱裡有「息」「股利」或「收益」。不是官方分類，也不代表配息一定比較高。' },
  { id: 'tw', name: '台股', test: r => r.kind === 'tw' },
  { id: 'world', name: '海外股票', test: r => r.kind === 'world' },
  { id: 'bond', name: '債券', test: r => r.kind === 'bond' },
  { id: 'lev', name: '槓桿反向', test: r => r.kind === 'lev', note: '正 2 追的是指數「每一天」漲跌的兩倍，反 1 是每一天的相反。放久了，結果會跟指數漲跌的兩倍或相反差很多。' },
  { id: 'active', name: '主動式', test: r => r.active, note: '由經理人挑，不是照指數買。' },
  { id: 'other', name: '其他', test: r => ['goods', 'reit', 'mix'].includes(r.kind), note: '原物料和匯率（用期貨）、不動產，和股債一起放的平衡型。' },
];
export const groupOf = id => GROUPS.find(g => g.id === id) || GROUPS[0];

const last = a => (a?.length ? a[0] : null);
/**
 * 每一檔 ETF 一列。doc 是 etf.json（還沒有就是 null）；exdiv 是除權息預告，最近的配息可能比 etf.json 新；day 是資料日期。
 * 沒有的欄位是 null，畫面寫「—」。
 */
export function etfRows(snapshot, doc, exdiv = [], day = snapshot.date) {
  const paid = new Map();
  for (const e of exdiv) if (isEtf(e.code) && e.cash && e.date <= day && !(paid.get(e.code)?.date > e.date)) paid.set(e.code, e);
  const next = new Map();
  for (const e of [...exdiv].reverse()) if (isEtf(e.code) && e.date > day) next.set(e.code, e);      // 照日期排，倒著放，最後留下最近的
  return freshRows(snapshot.stocks).filter(r => isEtf(r.code)).map(r => {
    const x = doc?.rows[r.code] || {}, a = last(x.div), b = paid.get(r.code), pay = b && (!a || b.date >= a[0]) ? [b.date, b.cash] : a ? [a[0], a[2]] : null, n = next.get(r.code);
    return { ...r, type: x.type || null, full: x.full || null, co: x.co || null, index: x.index || null, start: x.start || null, cur: x.cur || null, kind: kindOf(r.code, x), active: isActive(r.code, x),
      nav: x.nav?.[1] ?? null, nav_date: x.nav?.[0] || null, prem: x.nav?.[2] ?? null, size: x.size?.[1] ?? null, size_date: x.size?.[0] || null,
      fee: x.fee?.[1] ?? null, fee_all: x.fee?.[2] ?? null, fee_month: x.fee?.[0] || null, often: x.pay || null,
      paid: pay?.[1] ?? null, paid_date: pay?.[0] || null, paid_pct: pay && !x.cur && r.close ? pay[1] / r.close * 100 : null, next_date: n?.date || null, next_cash: n?.cash ?? null };
  });
}

/** 表格看什麼。第一欄永遠是名稱，最後是成交值（一開始照它排） */
export const VIEWS = [
  { id: 'price', name: '行情', cols: ['close', 'chg_pct', 'chg5', 'chg20', 'chg60', 'value'] },
  { id: 'cost', name: '淨值和費用', cols: ['nav', 'prem', 'size', 'fee', 'value'] },
  { id: 'pay', name: '配息', cols: ['often', 'paid_date', 'paid', 'paid_pct', 'next_date', 'value'] },
  { id: 'people', name: '持有人', cols: ['holders_n', 'holders_chg', 'retail', 'big1000', 'value'] },
];
export const viewOf = id => VIEWS.find(v => v.id === id) || VIEWS[0];
const TEXT = new Set(['code', 'name', 'often', 'paid_date', 'next_date']);
/** 第一次按某一欄：日期看最近的，折溢價、費用先看低的，其他先看高的 */
export const firstDir = k => (['code', 'name', 'often', 'next_date', 'fee', 'prem'].includes(k) ? 1 : -1);
/** 沒有資料的永遠排最後。f: { group, q 名稱或代號, only 只留這些代號 (Set), sort, dir } */
export function pick(rows, f) {
  const q = (f.q || '').trim().toLowerCase(), g = groupOf(f.group), k = f.sort, d = f.dir;
  const text = r => `${r.code} ${r.name} ${r.zh || ''} ${r.full || ''} ${r.index || ''} ${r.co || ''}`.toLowerCase();
  return rows.filter(r => g.test(r) && (!f.only || f.only.has(r.code)) && (!q || q.split(/\s+/).every(w => text(r).includes(w))))
    .sort((a, b) => {
      const x = a[k] ?? null, y = b[k] ?? null;
      if (x === null || y === null) return (x === null) - (y === null) || (a.code < b.code ? -1 : 1);
      return (TEXT.has(k) ? (x < y ? -1 : x > y ? 1 : 0) : x - y) * d || (a.code < b.code ? -1 : 1);
    });
}
export const counts = rows => Object.fromEntries(GROUPS.map(g => [g.id, rows.filter(g.test).length]));
/** 官方資料到哪一天、有幾檔對得到。還沒抓過是 null */
export function state(rows, doc) {
  if (!doc) return null;
  const days = rows.map(r => r.nav_date).filter(Boolean).sort(), top = days.at(-1) || null;
  return { nav: top, n: days.length, older: days.filter(d => d !== top).length, size: rows.map(r => r.size_date).filter(Boolean).sort().at(-1) || null, fee: rows.map(r => r.fee_month).filter(Boolean).sort().at(-1) || null, total: rows.length };
}

/** 網址：#/etf?g=bond&v=cost&c=0050,0056 */
export function href({ group = 'all', view = 'price', codes = [] } = {}) {
  const q = [group !== 'all' && `g=${group}`, view !== 'price' && `v=${view}`, codes.length && `c=${codes.join(',')}`].filter(Boolean).join('&');
  return `#/etf${q ? `?${q}` : ''}`;
}
/** 「比一比」頁（走勢畫在一起）。那一頁的那一行 (versus) 進了 stockPages.js，這裡的按鈕就會自己出現 */
export const versus = codes => (STOCK_PAGES.some(p => p.id === 'versus') && codes.length > 1 ? `#/compare/${codes.map(encodeURIComponent).join(',')}` : null);
