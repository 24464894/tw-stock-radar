// 算出每位會員今天的自選日報。用網站「我的今天」同一份程式 (site/js/today.js)，信和網頁的數字才會一樣。
// 從 stdin 讀 { date, members: [{ ref, codes, state }] }，把 [{ ref, ... }] 寫到 stdout。信怎麼排版在 daily.py。
// 只用本站每晚更新的台股開放資料。不放 FinMind 的資料（只能給使用者自己在瀏覽器看）、美股的價格，也拿不到持股。
// 不印任何其他東西：GitHub Actions 的紀錄是公開的。
import { readFile } from 'node:fs/promises';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const { build } = await import('../site/js/today.js');
const { isUs } = await import('../site/js/stockPages.js');

export const ROWS = 50, NEWS = 10, DATES = 8, AHEAD = 14;   // 信裡最多列幾檔、幾則公告、幾個日子，日子最遠看幾天
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const stamp = n => `${n.date} ${n.time || ''}`.trim();
const FACT = { limitUp: () => '漲停', limitDown: () => '跌停', high: () => '60 日新高', low: () => '60 日新低', stopTo: d => `處置到 ${md(d)}`, stopFrom: d => `${md(d)} 起處置` };
const say = e => (e.kind === 'agm' ? e.type : [`除${e.type}`, e.per ? `每股 ${+e.per.toFixed(4)} 元` : '', e.rate ? `配股率 ${+e.rate.toFixed(4)}` : ''].filter(Boolean).join('，'));

/** 一位會員的日報。自選沒有台股就是 null，不寄 */
export function report({ codes, state }, { snapshot, byCode, events, news }) {
  const list = Array.isArray(codes) ? codes.filter(c => typeof c === 'string') : [], watch = list.filter(c => !isUs(c)), us = list.length - watch.length;
  if (!watch.length) return null;      // 只放美股也不寄：美股的價格不放進信裡，寄了只有一句話
  const m = build({ snapshot, byCode, watch, ev: events, news }), name = c => byCode.get(c)?.name || '';
  const moved = m.rows.filter(r => r.chg !== null).sort((a, b) => b.chg - a.chg), top = moved[0], bottom = moved.at(-1);
  // 上一封之後才出來的公告，週末和深夜的才不會漏掉。第一封從資料當天算起，最多往前看 7 天
  const mine = new Set(watch), since = typeof state?.news === 'string' ? state.news : '', floor = addDays(m.day, -7);
  const fresh = news.filter(n => mine.has(n.code) && n.date >= floor && (since ? stamp(n) > since : n.date >= m.day)), until = news.map(stamp).sort().at(-1) || '';
  const dates = m.dates.filter(d => d.d <= addDays(m.day, AHEAD));
  const pick = r => (r ? { code: r.code, name: r.name, chg: r.chg } : null);
  return {
    n: watch.length, up: m.up, down: m.down, flat: m.flat, quiet: m.quiet, market: { up: m.market.up, down: m.market.down }, us,
    top: top?.chg > 0 ? pick(top) : null, bottom: bottom?.chg < 0 ? pick(bottom) : null,
    rows: m.rows.slice(0, ROWS).map(r => ({ code: r.code, name: r.name, close: r.close, chg: r.chg, stale: r.stale, tags: r.facts.map(([k, d]) => FACT[k](d)) })), more: Math.max(0, m.rows.length - ROWS),
    news: fresh.slice(0, NEWS).map(n => ({ code: n.code, name: name(n.code), d: n.date, t: String(n.title).replace(/\s+/g, ' ').trim().slice(0, 90) })), moreNews: Math.max(0, fresh.length - NEWS),
    dates: dates.slice(0, DATES).map(e => ({ code: e.code, name: name(e.code), d: e.d, t: say(e) })), moreDates: Math.max(0, dates.length - DATES),
    state: until > since ? { news: until } : { news: since },
  };
}

export function run({ date, members }, { snapshot, events, news }) {
  if (snapshot.date !== date) throw new Error('snapshot date');
  const byCode = new Map(snapshot.stocks.map(s => [s.code, s]));
  return members.map(m => ({ ref: m.ref, report: report(m, { snapshot, byCode, events, news }) }));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  let text = ''; for await (const chunk of process.stdin) text += chunk;
  const root = new URL('../site/data/', import.meta.url), read = async p => JSON.parse(await readFile(new URL(p, root), 'utf8'));
  const res = run(JSON.parse(text), { snapshot: await read('snapshot.json'), events: await read('events.json').catch(() => ({ exdiv: [], agm: [], disposal: [] })), news: await read('news.json').catch(() => []) });
  process.stdout.write(JSON.stringify(res));
}
