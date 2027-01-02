// 選股的計算：條件怎麼判斷、排序、存檔、匯出。畫面在 ui/screenerView.js。
import { FIELDS, FIELD, PRESETS, COLUMN_SETS, INDUSTRY, ADJ } from './fields.js';
import * as store from './store.js';
import { term, byTerm } from './i18n.js';
import { read } from './plain/read.js';
import { SAY } from './plain/say.js';

export const OPS = ['>', '>=', '<', '<=', '='];
const STORE_KEY = 'tw-stock-radar.conditions';
const COLS_KEY = 'tw-stock-radar.screener-columns';

export { INDUSTRY };

/** 把一個條件寫成人看得懂的字 */
export function condText(c) {
  if (c.field === INDUSTRY) return `產業是${term(c.value)}`;
  if (c.field === ADJ) return '用還原股價';
  const f = FIELD[c.field]; if (!f) return '';
  return f.type === 'bool' ? f.label : `${f.label} ${c.op || '>'} ${c.rhsField ? FIELD[c.rhsField]?.label : c.value}`;
}

// 判斷一檔股票是否符合一個條件。資料缺漏 (null) 一律算不符合。
export function matches(row, c) {
  if (c.field === INDUSTRY) return row.industry === c.value;
  if (c.field === ADJ) return true;      // 用哪一種股價，由 rowsFor 決定
  const f = FIELD[c.field];
  if (!f) return false;
  const lhs = row[c.field];
  if (f.type === 'bool') return lhs === true;
  if (lhs === null || lhs === undefined) return false;
  const rhs = c.rhsField ? row[c.rhsField] : Number(c.value);
  if (rhs === null || rhs === undefined || Number.isNaN(rhs)) return false;
  switch (c.op) {
    case '>': return lhs > rhs;
    case '>=': return lhs >= rhs;
    case '<': return lhs < rhs;
    case '<=': return lhs <= rhs;
    case '=': return lhs === rhs;
    default: return false;
  }
}

// 從瀏覽器或雲端讀回來的條件可能是舊版或被改過的，只留下看得懂的
export function cleanConds(conds) {
  if (!Array.isArray(conds)) return [];
  const out = [];
  for (const c of conds) {
    if (c?.field === INDUSTRY && typeof c.value === 'string') { out.push({ field: INDUSTRY, value: c.value.slice(0, 20) }); continue; }
    if (c?.field === ADJ) { if (!usesAdj(out)) out.push({ field: ADJ }); continue; }
    if (!c || typeof c !== 'object' || !FIELD[c.field]) continue;
    if (FIELD[c.field].type === 'bool') { out.push({ field: c.field }); continue; }
    const op = OPS.includes(c.op) ? c.op : '>';
    if (c.rhsField && FIELD[c.rhsField]?.type === 'num') out.push({ field: c.field, op, rhsField: c.rhsField });
    else if (Number.isFinite(Number(c.value))) out.push({ field: c.field, op, value: Number(c.value) });
  }
  return out.slice(0, 30);
}

/** 這組條件是不是用還原股價 */
export const usesAdj = conds => conds.some(c => c?.field === ADJ);
/** 把均線、KD 這些換成用還原股價算的。adj 是 data/adj.json (fetcher/adjusted.py)，日期跟 rows 不同天就不能用，回傳 null */
export function adjustRows(rows, adj) {
  if (!adj?.stocks || !rows.some(r => r.date === adj.date)) return null;
  return rows.map(r => (adj.stocks[r.code] ? { ...r, ...adj.stocks[r.code] } : r));
}
/** 這組條件要拿哪一份資料來比。用還原股價卻還沒有資料時是 null，不能拿原始股價充數 */
export const rowsFor = (conds, rows, adjRows) => (usesAdj(conds) ? adjRows : rows);

// 只留下「該市場最新交易日」的股票。停牌或當天沒成交的股票停在舊的日期，不該混進當天的排行和選股。
export function freshRows(rows) {
  const latest = {};
  for (const r of rows) if (!latest[r.market] || r.date > latest[r.market]) latest[r.market] = r.date;
  return rows.filter(r => r.date === latest[r.market]);
}

/** 選單要列哪些欄位：還沒有任何一檔算得出來的先不列（已經用在條件裡的 keep 除外） */
export function pickable(rows, keep = '') {
  return FIELDS.filter(f => !f.wait || f.key === keep || rows.some(r => r[f.key] !== undefined && r[f.key] !== null));
}

// ---------- 季報 ----------
const QUARTERS = ['第 1 季', '上半年', '前三季', '全年'];
export const quarterName = q => `${q.slice(0, 4)} 年${QUARTERS[Number(q[5]) - 1]}`;
/** 季報和月營收各涵蓋到什麼時候、有幾檔，檔數多的在前：{ fin: [[ '2026Q3', 1993 ]], rev: [[ '2026-11', 1988 ]], gm: 有毛利率的檔數 } */
export function reportPeriods(rows) {
  const count = k => { const m = new Map(); for (const r of rows) if (r[k]) m.set(r[k], (m.get(r[k]) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1)); };
  return { fin: count('fin_q'), rev: count('rev_ym'), gm: rows.filter(r => r.gm !== undefined && r.gm !== null).length };
}
/** 快速季報選股：三格都是「至少」，空白就不管 */
export const QUICK = [
  { key: 'eps_ytd', name: 'EPS', unit: '元' }, { key: 'gm', name: '毛利率', unit: '%' }, { key: 'rev_cum_yoy', name: '營收成長', unit: '%' }];
/** v: { eps_ytd: '3', gm: '', … } → 條件 */
export const quickConds = v => QUICK.filter(q => String(v[q.key] ?? '').trim() !== '' && Number.isFinite(Number(v[q.key]))).map(q => ({ field: q.key, op: '>=', value: Number(v[q.key]) }));

/** 白話選股讀完的每一段，補上資料的情況：符合幾檔，哪些股票沒有這項資料。整個市場都還沒有值的條件不設 */
export function checkParts(parts, rows) {
  const has = (list, k) => list.filter(r => r[k] !== undefined && r[k] !== null).length, by = m => rows.filter(r => r.market === m);
  for (const p of parts.filter(x => x.state === 'ok')) {
    const keys = [...new Set([...p.conds.flatMap(c => [c.field, c.rhsField]), p.sort?.key])].filter(k => FIELD[k]?.type === 'num');
    if (keys.some(k => !has(rows, k))) { Object.assign(p, { state: 'no', conds: [], sort: null, picks: [], notes: [SAY.wait] }); continue; }
    for (const k of keys) {
      const only = ['TWSE', 'TPEx'].filter(m => has(by(m), k)), n = has(rows, k);
      const note = only.length === 1 && by(only[0]).length < rows.length ? SAY.only[only[0]] : n < rows.length * 0.9 ? SAY.some(n.toLocaleString(), rows.length.toLocaleString()) : null;
      if (note && !p.notes.includes(note)) p.notes.push(note);
    }
    if (p.conds.length) p.count = rows.filter(r => p.conds.every(c => matches(r, c))).length;
  }
  return parts;
}

export function screen(rows, conds, market = 'all') {
  return rows.filter(r => (market === 'all' || r.market === market) && conds.every(c => matches(r, c)));
}

/** 這個欄位的數字是哪一種，畫面依種類決定格式：change 有正負的 %、points 有正負的百分點、percent、money 整數、flow 有正負的張數、count 張數、plain */
const KIND = Object.fromEntries([
  ['change', ['chg_pct', 'rev_yoy', 'rev_mom', 'rev_cum_yoy', 'chg5', 'chg20', 'chg60', 'margin_pct_5d', 'margin_pct_20d', 'insti_pct', 'eps_yoy']],
  ['points', ['big1000_chg', 'big400_chg', 'retail_chg']],
  ['percent', ['yield', 'big1000', 'big400', 'retail', 'margin_cap', 'short_ratio', 'atr_pct', 'from_high60', 'gm', 'om', 'nm', 'gm_q', 'roe']],
  ['money', ['mcap']], ['count', ['volume']],
  ['flow', ['insti_total', 'trust', 'foreign', 'dealer', 'margin_chg', 'margin_chg_5d', 'insti_5d', 'insti_20d', 'foreign_5d', 'trust_5d', 'short_chg', 'sbl_chg']],
].flatMap(([kind, keys]) => keys.map(k => [k, kind])));
export const kindOf = key => KIND[key] || 'plain';
export const fieldLabel = k => ({ code: '代號', name: '名稱', industry: '產業', fin_q: '季報累計到' })[k] || FIELD[k].label;
export const columnLabel = k => FIELD[k]?.short || fieldLabel(k);

const SOURCE = '資料來源：臺灣證券交易所、證券櫃檯買賣中心、臺灣集中保管結算所、金管會證期局，依政府資料開放授權條款-第1版使用';

/** 選股頁的狀態和所有動作。畫面只呼叫這裡的方法，再把 results、columns() 畫出來。 */
export class Screener {
  constructor(snapshot, meta, { watchCodes = () => [] } = {}) {
    this.date = snapshot.date; this.watchCodes = watchCodes;
    this.rows = freshRows(snapshot.stocks);
    // 大多數股票累積了幾個交易日 (取中位數)
    const n = this.rows.map(r => r.days).sort((a, b) => a - b);
    this.days = n.length ? n[Math.floor(n.length / 2)] : 0;
    this.presets = PRESETS.map(p => ({ ...p, ready: p.needs <= this.days }));
    this.industries = [...new Set(this.rows.map(r => r.industry).filter(Boolean))].sort(byTerm);
    this.twseInstiMissing = Boolean(meta?.coverage && meta.coverage.twse_insti === false);
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { /* 壞掉就用範例 */ }
    this.adj = false; this.adjRows = null; this.adjSince = null;
    this.conds = draft ? this.take(draft) : structuredClone((this.presets.find(p => p.ready) || PRESETS[0]).conds);
    this.market = 'all'; this.onlyWatch = false;
    this.sortKey = 'chg_pct'; this.sortDir = -1; this.results = [];
    const saved = localStorage.getItem(COLS_KEY);
    this.colSet = COLUMN_SETS.some(c => c.key === saved) ? saved : 'base';
  }
  /** 存起來的條件 → 目前的條件。「用還原股價」另外記，刪條件、換範例時才不會跟著不見 */
  take(conds) { const all = cleanConds(conds); this.adj = usesAdj(all); return all.filter(c => c.field !== ADJ); }
  /** 要存的條件 */
  get saving() { return this.adj ? [...this.conds, { field: ADJ }] : this.conds; }
  /** 還原股價版的欄位讀好了。回傳能不能用 */
  setAdj(data) { this.adjRows = adjustRows(this.rows, data); this.adjSince = data?.since || null; return Boolean(this.adjRows); }
  /** 現在拿來篩的那一份 */
  get live() { return this.adj && this.adjRows ? this.adjRows : this.rows; }
  /** 用還原股價時，有幾檔因為參考價不夠久，算不出某個欄位（原始股價算得出來） */
  lacking(key) { return this.adjRows ? this.adjRows.filter((r, i) => r[key] === null && this.rows[i][key] !== null && this.rows[i][key] !== undefined).length : 0; }
  run() {
    localStorage.setItem(STORE_KEY, JSON.stringify(this.saving));
    const only = this.onlyWatch ? new Set(this.watchCodes()) : null;
    this.results = screen(this.live, this.conds, this.market).filter(r => !only || only.has(r.code));
  }

  // ---------- 條件 ----------
  addCond() { this.conds.push({ field: 'rsi14', op: '<', value: 30 }); }
  removeCond(i) { this.conds.splice(i, 1); }
  /** 改第 i 個條件的一格：field | op | value | rhsField | rhsMode ('value' 或 'field') */
  editCond(i, k, v) {
    const c = this.conds[i];
    if (k === 'field') { c.field = v; if (FIELD[v].type === 'num' && !c.op) { c.op = '>'; c.value = 0; } }
    if (k === 'op') c.op = v;
    if (k === 'value') c.value = Number(v);
    if (k === 'rhsField') c.rhsField = v;
    if (k === 'rhsMode') { if (v === 'field') c.rhsField = 'ma20'; else { delete c.rhsField; c.value = c.value ?? 0; } }
  }
  get industry() { return this.conds.find(c => c.field === INDUSTRY)?.value || ''; }
  set industry(v) { this.conds = this.conds.filter(c => c.field !== INDUSTRY); if (v) this.conds.push({ field: INDUSTRY, value: v }); }
  usePreset(i) { this.conds = structuredClone(PRESETS[i].conds); }
  /** 季報三格目前的值，讓輸入框跟條件一致 */
  quick() { return Object.fromEntries(QUICK.map(q => [q.key, this.conds.find(c => c.field === q.key && c.op === '>=' && !c.rhsField)?.value ?? ''])); }
  useQuick(v) { this.conds = quickConds(v); }
  /**
   * 白話選股：用一句話換掉目前的條件。回傳 { parts, done }，done 是有沒有設好任何一段；一段都沒有時，原來的條件不動。
   * 市場和只看自選：句子有寫才改。上一句改過、這一句沒寫，就改回全部。
   */
  say(text) {
    const r = read(text, { industries: this.industries }), parts = checkParts(r.parts, this.live), good = parts.filter(p => p.state === 'ok'), sort = good.findLast(p => p.sort)?.sort;
    if (!good.length) return { parts, done: false };
    this.conds = cleanConds(r.conds.filter(c => good.some(p => p.conds.some(x => JSON.stringify(x) === JSON.stringify(c)))));
    if (r.market || this.said?.market) this.market = r.market || 'all';
    if (r.onlyWatch || this.said?.onlyWatch) this.onlyWatch = Boolean(r.onlyWatch);
    this.said = r;
    if (sort) { this.sortKey = sort.key; this.sortDir = sort.dir; }
    this.sortColumn = sort?.key || null;
    return { parts, done: true };
  }
  useSaved(item) { this.conds = this.take(item.conds); this.market = ['all', 'TWSE', 'TPEx'].includes(item.market) ? item.market : 'all'; }
  save(name) { return store.saveScreen({ name, conds: this.saving, market: this.market }); }

  // ---------- 表格 ----------
  setColumns(key) { this.colSet = key; localStorage.setItem(COLS_KEY, key); }
  /** 條件裡用到的數字欄位也要看得到 */
  columns() {
    const base = COLUMN_SETS.find(c => c.key === this.colSet).cols;
    const used = this.conds.flatMap(c => [c.field, c.rhsField]).concat(this.sortColumn || []).filter(k => FIELD[k]?.type === 'num' && !base.includes(k));
    // 每檔季報累計到哪一季不一定一樣（公布期間有快有慢），用到季報就把期別也列出來
    if (used.some(k => FIELD[k].group === '季報') && !base.includes('fin_q')) used.unshift('fin_q');
    return [...base.slice(0, 2), ...new Set(used), ...base.slice(2)];
  }
  sortBy(k) { this.sortDir = k === this.sortKey ? -this.sortDir : -1; this.sortKey = k; }
  sorted() {
    const { sortKey, sortDir } = this;
    return [...this.results].sort((a, b) => {
      const x = a[sortKey], y = b[sortKey];
      if (x === y) return 0; if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
      return (x > y ? 1 : -1) * sortDir;
    });
  }
  csv() {
    const cols = this.columns();
    return { name: `選股_${this.date}${this.adj ? '_還原' : ''}.csv`, rows: [['代號', '名稱', '市場', ...cols.map(fieldLabel)], ...this.sorted().map(r => [r.code, r.name, r.market === 'TPEx' ? '上櫃' : '上市', ...cols.map(k => r[k])]), [], [SOURCE]] };
  }
}
