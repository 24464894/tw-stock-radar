// 算出每位會員今天要寄哪些警示。判斷條件用網站同一份程式 (site/js/alerts.js)，寄信和網頁才不會各說各話。
// 從 stdin 讀 { date, until, members: [{ ref, items, codes, state, strategies }] }，把 [{ ref, state, alerts }] 寫到 stdout。
// strategies 是設了警示的策略。那是會員寫的程式，在隔離的容器裡跑 (scan.mjs)，不會在這裡執行。
// 不印任何其他東西：GitHub Actions 的紀錄是公開的。
import { readFile } from 'node:fs/promises';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const { cleanAlerts, evaluate, wantsAdj } = await import('../site/js/alerts.js');
const { freshRows, condText, adjustRows } = await import('../site/js/screener.js');
const { DEFAULT_WATCHLIST } = await import('../site/js/store.js');
const { isUs } = await import('../site/js/stockPages.js');
const { dayBars, CREDIT, CREDIT_LINK, TERMS } = await import('../site/js/us.js');
const { scanAll, strategyOf } = await import('./scan.mjs');

export const WIDE = 1000, SHOW = 10;   // 一個警示符合超過 WIDE 檔就是條件太寬，不寄；信裡最多列 SHOW 檔

function describe(a, name) {
  const who = a.code === '*' ? '自選清單' : `${a.code} ${name(a.code)}`.trim(), where = a.scope === 'all' ? '全部股票' : '自選清單';
  if (a.kind === 'strategy') return `${a.signal ? '指標' : '策略'}「${String(a.name).slice(0, 40)}」在${where}出現新的${a.signal ? '提醒' : '買進'}訊號`;
  if (a.kind === 'news') return `${who}有新的公告`;
  if (isUs(a.code)) return `美股 ${who} 股價${a.op === '>=' ? '漲到' : '跌到'} ${a.value} 美元`;
  if (a.kind === 'price') return `${who} 股價${a.op === '>=' ? '漲到' : '跌到'} ${a.value}`;
  if (a.kind === 'field') return `${who}：${condText(a.cond)}`;
  return `選股條件「${String(a.name).slice(0, 40)}」出現新的股票`;
}

/** 一個警示。st 是上次寄信時的進度（沒有就是第一次）。網站自己也會檢查同一個警示，所以要避開兩邊互相影響：
 *  進度分開記，會員先打開網站看過，信照樣會寄；信寄過了，網站照樣會提醒。 */
export function checkOne(a, st, { date, bars, rows, adjRows, watch, found, news }) {
  const seenBySite = a.last && a.last >= date;
  if (a.kind === 'price') {
    const h = a.hits.at(-1);
    if (!a.on) {   // 網站已經先發現、自動關掉了
      const fresh = h && h.d <= date && (st ? h.d > st.last && h.d !== st.fired : h.d === date);
      return { state: { last: date, fired: h?.d ?? st?.fired }, hits: fresh ? [h] : [] };
    }
    // 寄過、會員還沒重新打開這個警示：不要每天重複寄
    if (st?.fired && !(a.last > st.fired || a.hits.some(x => x.d >= st.fired))) return { state: { ...st, last: date }, hits: [] };
    const from = [st?.last, a.last, st || a.last ? '' : a.created].filter(Boolean).sort().at(-1);
    const next = evaluate({ ...a, last: from, hits: [] }, { date, bars: bars.filter(b => b[0] <= date), rows, watch });
    return { state: next.hits.length ? { last: date, fired: next.hits[0].d } : { last: date }, hits: next.hits };
  }
  if (!a.on) return { state: st, hits: [] };
  if (!st && seenBySite) return { state: { last: date, seen: a.seen || [] }, hits: a.hits.filter(h => h.d === date) };
  const next = evaluate({ ...a, last: st ? st.last : a.last, seen: st ? st.seen : a.seen, hits: [] }, { date, rows, adjRows, watch, found, news });
  if (next.last !== date) return { state: st, hits: [] };
  if (next.seen.length > WIDE) return { state: { last: date }, hits: [] };   // 沒有 seen：等條件變窄時重新算起
  // 上次條件太寬、沒記下名單的話，這次先記下來就好
  return { state: { last: date, seen: next.seen }, hits: st && !st.seen ? [] : next.hits };
}

export async function run({ date, members, until }, { snapshot, bars, news = null, us = null, adj = null, scan = scanAll }) {
  const names = new Map(snapshot.stocks.map(s => [s.code, s.name])), name = c => names.get(c) || '';
  const rows = freshRows(snapshot.stocks).filter(r => r.date === date), cache = new Map(), out = [], adjRows = adjustRows(rows, adj);
  const barsOf = async code => { if (!cache.has(code)) cache.set(code, names.has(code) ? await bars(code).catch(() => null) : null); return cache.get(code); };
  const watchOf = m => (Array.isArray(m.codes) ? m.codes : DEFAULT_WATCHLIST), usDate = us?.days.at(-1), usName = new Map((us?.stocks || []).map(s => [s.code, s.name]));
  // 策略要跑比較久，先一次全部跑完。今天已經查過的不用再跑
  const jobs = members.flatMap(m => cleanAlerts(m.items).filter(a => a.kind === 'strategy' && a.on && m.state?.[a.id]?.last !== date).map(a => {
    const s = strategyOf(a, Array.isArray(m.strategies) ? m.strategies : []);
    return s && typeof s.source === 'string' ? { who: m.ref, id: a.id, source: s.source, settings: s.settings, scope: a.scope, codes: watchOf(m) } : null;
  }).filter(Boolean));
  const got = jobs.length ? await scan(jobs, { date, known: names, until }) : [], found = new Map(jobs.map((j, i) => [`${j.who} ${j.id}`, got[i]]));
  for (const m of members) {
    const old = m.state && typeof m.state === 'object' ? m.state : {}, state = {}, alerts = [];
    const watch = watchOf(m);
    for (const a of cleanAlerts(m.items)) {
      const st = old[a.id], foreign = isUs(a.code);
      // 美股的日期跟台股不同，另外用美股最新的一天。IEX 只留最近幾天，讀不到就下次再看
      const b = foreign ? (us ? dayBars(us, a.code) : null) : a.kind === 'price' && a.on ? await barsOf(a.code) : (a.kind === 'news' && !news?.length) || (wantsAdj(a) && !adjRows) ? null : [];
      if (!b || (foreign && !b.length)) { if (st) state[a.id] = st; continue; }   // 今天讀不到這檔，下次再看
      const r = checkOne(a, st, { date: foreign ? usDate : date, bars: b, rows, adjRows, watch, found: found.get(`${m.ref} ${a.id}`), news });
      if (r.state) state[a.id] = r.state;
      // 美股只說碰到了沒有，不寫 IEX 的價格，附上 IEX 規定的來源文字
      if (r.hits.length) alerts.push({ text: describe(a, foreign ? c => usName.get(c) || '' : name), ...(foreign ? { credit: [CREDIT, CREDIT_LINK, TERMS] } : {}), more: Math.max(0, r.hits.length - SHOW),
        rows: r.hits.slice(0, SHOW).map(h => ({ code: h.code, name: foreign ? usName.get(h.code) || '' : name(h.code), d: h.d, v: typeof h.v === 'number' && !foreign ? h.v : null, ...(h.t ? { t: h.t } : {}) })),
        label: a.kind === 'price' && !foreign ? (a.op === '>=' ? '當天最高' : '當天最低') : '' });
    }
    out.push({ ref: m.ref, state, alerts });
  }
  return out;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  let text = ''; for await (const chunk of process.stdin) text += chunk;
  const root = new URL('../site/data/', import.meta.url), read = async p => JSON.parse(await readFile(new URL(p, root), 'utf8')), maybe = p => read(p).catch(() => null);
  const res = await run(JSON.parse(text), { snapshot: await read('snapshot.json'), news: await maybe('news.json'), us: await maybe('us/daily.json'), adj: await maybe('adj.json'), bars: async code => (await read(`daily/${code}.json`)).bars });
  process.stdout.write(JSON.stringify(res));
}
