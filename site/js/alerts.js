// 警示的計算和存檔。畫面在 ui/alertsView.js。
// 打開網站時，用最新的盤後資料檢查。每晚寄信用的也是這裡的 evaluate（見 mailer/evaluate.mjs）。
//   price  某檔股價碰到某個價位。用每天的最高 / 最低價檢查，沒開網頁的那幾天也會補查。
//   field  某檔（或自選清單的任何一檔）符合一個條件。只看最新一天。
//   screen 一組選股條件出現新的股票。只看最新一天。
//   strategy 一個存好的策略出現新的買進訊號，或自己寫的指標出現提醒訊號 (alertcondition)。只看最新一天。要跑回測引擎，所以由外面把結果傳進來（strategy/alertScan.js）。
//   news   某檔（或自選清單的任何一檔）有新的公司公告。只看最近幾天的公告檔，看過的記在 seen。
// 美股只能設 price，用網站上有的那幾天檢查。
import { FIELD } from './fields.js';
import { matches, screen, cleanConds, freshRows, condText, usesAdj, adjustRows, rowsFor } from './screener.js';
import * as store from './store.js';
import * as userdata from './userdata.js';
import { getList } from './watchlist.js';
import { isUs } from './stockPages.js';
import { dayBars } from './us.js';

const MAX = 100, KEEP_HITS = 40;
const isTw = c => /^\d[0-9A-Z]{0,7}$/.test(c);
const isCode = c => /^(?:\d[0-9A-Z]{0,7}|[A-Z][A-Z.\-+=^#*]{0,9})$/.test(c);      // 台股數字開頭；美股英文開頭，可能有 BRK.B 這種
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function cleanAlerts(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(a => a && typeof a.id === 'string' && (
    (a.kind === 'price' && isCode(a.code) && ['>=', '<='].includes(a.op) && Number.isFinite(a.value))
    || (a.kind === 'field' && (a.code === '*' || isCode(a.code)) && cleanConds([a.cond]).length)
    || (a.kind === 'news' && (a.code === '*' || isTw(a.code)))
    || (a.kind === 'screen' && a.name && Array.isArray(a.conds))
    || (a.kind === 'strategy' && typeof a.name === 'string' && a.name && ['watchlist', 'all'].includes(a.scope)))).slice(0, MAX).map(a => ({ ...a, hits: Array.isArray(a.hits) ? a.hits.slice(-KEEP_HITS) : [] }));
}
export const getAll = () => cleanAlerts(userdata.get('alerts', 'all')?.items);
export const readAt = () => userdata.get('alerts', 'all')?.read || 0;
function put(items, read = readAt()) { userdata.set('alerts', 'all', { items, read }); for (const fn of listeners) fn(); }
export const unread = () => { const r = readAt(); return getAll().reduce((n, a) => n + a.hits.filter(h => h.at > r).length, 0); };
export const markRead = () => { if (unread()) put(getAll(), Date.now()); };

export function add(a) {
  const all = getAll();
  if (all.length >= MAX) throw new Error(`最多只能設 ${MAX} 個警示`);
  put([{ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), on: true, hits: [], ...a }, ...all]);
}
export const remove = id => put(getAll().filter(a => a.id !== id));
export const setOn = (id, on, date) => put(getAll().map(a => (a.id === id ? { ...a, on, last: on ? date : a.last } : a)));
export const priceLines = code => getAll().filter(a => a.on && a.kind === 'price' && a.code === code).map(a => ({ value: a.value }));

/** 一則公告的記號。同一家公司同一分鐘可能發好幾則，所以標題也要算進去 */
export function newsId(n) { let h = 5381; for (const c of `${n.date} ${n.time} ${n.title}`) h = (h * 33 + c.codePointAt(0)) >>> 0; return `${n.code}.${h.toString(36)}`; }
const TITLE = 80;            // 觸發紀錄裡的標題最多留幾個字

/** 檢查一個警示。回傳更新後的警示（沒變化就回傳原本那個）。純函式，方便測試。found：策略警示今天符合的代號；news：公告；adjRows：用還原股價算的那一份 */
export function evaluate(a, { date, bars, rows, adjRows = null, watch, found, news, now = Date.now() }) {
  if (!a.on || (a.last && a.last >= date) || (a.kind === 'strategy' && !found) || (a.kind === 'news' && !news) || (wantsAdj(a) && !adjRows)) return a;
  const hits = [];
  if (a.kind === 'price') {
    const hit = (bars || []).find(b => b[0] > (a.last || '') && (a.op === '>=' ? b[2] >= a.value : b[3] <= a.value));
    if (hit) return { ...a, last: hit[0], on: false, hits: [...a.hits, { d: hit[0], code: a.code, v: a.op === '>=' ? hit[2] : hit[3], at: now }].slice(-KEEP_HITS) };
    return { ...a, last: date };
  }
  if (a.kind === 'news') {
    const codes = new Set(a.code === '*' ? watch : [a.code]), all = news.filter(n => codes.has(n.code)), seen = new Set(a.seen || []), since = a.last || a.created || date;
    // 剛加進自選的股票，以前的公告不算新的，所以只看上次檢查那天以後的
    const fresh = a.seen ? all.filter(n => n.date >= since && !seen.has(newsId(n))) : [];
    const got = fresh.map(n => ({ d: n.date, code: n.code, v: null, t: String(n.title).slice(0, TITLE), at: now })).reverse();
    return { ...a, last: date, seen: all.map(newsId).slice(0, 2500), hits: [...a.hits, ...got].slice(-KEEP_HITS) };
  }
  let now_ = [];
  if (a.kind === 'field') {
    const codes = a.code === '*' ? new Set(watch) : new Set([a.code]), [cond] = cleanConds([a.cond]);
    now_ = rows.filter(r => codes.has(r.code) && matches(r, cond)).map(r => [r.code, FIELD[cond.field].type === 'num' ? r[cond.field] : null]);
  } else if (a.kind === 'strategy') now_ = found.map(code => [code, null]);
  else now_ = screen(rowsFor(a.conds, rows, adjRows), cleanConds(a.conds), a.market || 'all').map(r => [r.code, null]);
  const seen = new Set(a.seen || []);
  for (const [code, v] of now_) if (!seen.has(code)) hits.push({ d: date, code, v, at: now });
  // 第一次檢查的選股條件和策略：現在就符合的先記下來，不算新出現
  const first = a.kind !== 'field' && !a.seen;
  return { ...a, last: date, seen: now_.map(x => x[0]).slice(0, 2500), hits: first ? a.hits : [...a.hits, ...hits].slice(-KEEP_HITS) };
}

const due = (a, date) => a.on && !(a.last && a.last >= date);
/** 這個警示是不是用還原股價的選股條件 */
export const wantsAdj = a => a.kind === 'screen' && usesAdj(a.conds);
/** 今天還沒查過的警示裡，有沒有公告的 */
const wantNews = (all, date) => all.some(a => a.kind === 'news' && due(a, date));
/** 有沒有還沒查過今天的策略警示 */
export const waiting = date => getAll().some(a => a.kind === 'strategy' && due(a, date));

/** us：{ date: 美股最新一天, doc(): 每天的價格 }；scan(警示) 跑策略；news()：公告。沒給就先不查那一種 */
export async function checkAll({ snapshot, byCode, loadStock, us = null, scan = null, news = null, adj = null }) {
  const all = getAll(), date = snapshot.date, rows = freshRows(snapshot.stocks), watch = getList(byCode);
  const said = news && wantNews(all, date) ? await news().catch(() => null) : null;
  const adjRows = adj && all.some(a => wantsAdj(a) && due(a, date)) ? adjustRows(rows, await adj().catch(() => null)) : null;
  let changed = 0, fired = 0;
  const out = [];
  for (const a of all) {
    let next = a;
    try {
      if (a.kind === 'price' && isUs(a.code)) {
        const bars = us?.date && due(a, us.date) ? dayBars(await us.doc(), a.code) : [];
        if (bars.length) next = evaluate(a, { date: us.date, bars });
      } else {
        const need = a.kind === 'price' && due(a, date), found = a.kind === 'strategy' && due(a, date) && scan ? await scan(a) : null;
        next = evaluate(a, { date, rows, adjRows, watch, found, news: said?.length ? said : null, bars: need && byCode.has(a.code) ? (await loadStock(a.code)).bars : [] });
      }
    } catch { /* 這檔讀不到就下次再查 */ }
    if (next !== a) changed++;
    fired += Math.max(0, next.hits.length - a.hits.length) || (next !== a && a.on && !next.on ? 1 : 0);
    out.push(next);
  }
  // 查的時候可能要等下載，這中間使用者新增、刪除、開關過的，以使用者的為準
  if (changed) { const was = new Map(all.map((a, i) => [a.id, [a, out[i]]])), same = (x, y) => x.on === y.on && x.last === y.last; put(getAll().map(a => { const w = was.get(a.id); return w && same(w[0], a) ? w[1] : a; })); }
  return fired;
}

/** 這個警示在看什麼，純文字 */
export function describe(a, byCode) {
  const who = a.code === '*' ? '自選清單任何一檔' : a.code ? `${a.code} ${byCode.get(a.code)?.name || ''}` : '';
  if (a.kind === 'price' && isUs(a.code)) return `美股 ${a.code} 股價${a.op === '>=' ? '漲到' : '跌到'} ${a.value} 美元`;
  if (a.kind === 'strategy' && a.signal) return `指標「${a.name}」在${a.scope === 'all' ? '全部股票' : '自選清單'}出現新的提醒訊號`;
  if (a.kind === 'strategy') return `策略「${a.name}」在${a.scope === 'all' ? '全部股票' : '自選清單'}出現新的買進訊號`;
  if (a.kind === 'news') return `${who}：有新的公告`;
  if (a.kind === 'price') return `${who} 股價${a.op === '>=' ? '漲到' : '跌到'} ${a.value}`;
  if (a.kind === 'field') return `${who}：${condText(a.cond)}`;
  return `選股條件「${a.name}」出現新的股票`;
}

/** 觸發紀錄，新的在前面。每筆的 a 是哪個警示 */
export const hitLog = all => all.flatMap(a => a.hits.map(h => ({ ...h, a }))).sort((x, y) => y.at - x.at || (x.d < y.d ? 1 : -1)).slice(0, 80);

/** 價位對不對；不對就丟錯 */
export function checkPrice(v, close, missing = '請填大於 0 的價位') {
  if (!(v > 0)) throw new Error(missing);
  if (v === close) throw new Error('這就是目前的收盤價，請換一個價位');
  return v;
}
/** 加一個價位警示。比現價高就是「漲到」，比現價低就是「跌到」 */
export function addPrice(code, value, note, { close, date }) {
  const op = value > close ? '>=' : '<=';
  add({ kind: 'price', code, op, value, note, created: date, last: date });
  return op;
}

const has = test => { if (getAll().some(test)) throw new Error('已經有一樣的警示了'); };
/** 選股條件出現新股票就提醒。s 是存好的條件 */
export function addScreen(s, note, date) {
  has(a => a.kind === 'screen' && a.name === s.name && a.market === s.market && JSON.stringify(a.conds) === JSON.stringify(s.conds));
  add({ kind: 'screen', note, created: date, name: s.name, conds: s.conds, market: s.market });
}
/** 策略出現新的買進訊號就提醒。s：{ id, name, signal 是不是指標 }，scope：'watchlist' 自選清單、'all' 全部股票 */
export function addStrategy(s, scope, note, date) {
  has(a => a.kind === 'strategy' && a.strategy === s.id && a.scope === scope);
  add({ kind: 'strategy', note, created: date, name: s.name, strategy: s.id, scope, ...(s.signal ? { signal: true } : {}) });
}

/** 有新的公告就提醒。code：台股代號，或 '*' 自選清單。已經有的公告 (news) 先記下來，之後只提醒新的；沒讀到就等第一次檢查時再記 */
export function addNews(code, note, date, { news, watch }) {
  has(a => a.kind === 'news' && a.code === code);
  const a = { kind: 'news', note, created: date, code, on: true, hits: [] };
  add(evaluate(a, { date, news: news?.length ? news : null, watch }));
}

/** 警示頁的表單。f: { kind, code, watch, value, field, op, num, screen, strategy, scope, note }，不對就丟錯。us：{ date, by } 美股的價格；news：公告 */
export function addFromForm(f, { byCode, date, screens, strategies = [], us = null, news = null }) {
  const base = { kind: f.kind, note: f.note.trim(), created: date }, code = f.code.trim().toUpperCase(), all = ['field', 'news'].includes(f.kind) && f.watch;
  if (f.kind === 'strategy') {
    const s = strategies.find(x => x.id === f.strategy); if (!s) throw new Error('請選一個策略');
    addStrategy(s, f.scope, base.note, date); return;
  }
  if (isUs(code) && f.kind !== 'screen' && !all) {
    if (f.kind !== 'price') throw new Error('美股只能設價位警示');
    const q = us?.by.get(code); if (!q) throw new Error('找不到這個美股代號，或 IEX 上成交太少');
    addPrice(code, checkPrice(Number(f.value), q.close, '請填價位'), base.note, { close: q.close, date: us.date }); return;
  }
  if (f.kind !== 'screen' && !all && !byCode.has(code)) throw new Error('找不到這個股票代號');
  if (f.kind === 'news') { addNews(all ? '*' : code, base.note, date, { news, watch: getList(byCode) }); return; }
  if (f.kind === 'price') {
    const { close } = byCode.get(code);
    addPrice(code, checkPrice(Number(f.value), close, '請填價位'), base.note, { close, date });
  } else if (f.kind === 'field') {
    const [cond] = cleanConds([{ field: f.field, op: f.op, value: Number(f.num) }]);
    add({ ...base, code: all ? '*' : code, cond });
  } else {
    const s = screens.find(x => x.id === f.screen); if (!s) throw new Error('請選一組條件');
    addScreen(s, base.note, date);
  }
}
