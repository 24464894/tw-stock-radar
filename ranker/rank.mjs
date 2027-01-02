// 公開策略的回測排行：每次發佈網站前跑一次 (.github/workflows/pages.yml 的 ranks)，寫出 data/ranks.json。
//
//   node ranker/rank.mjs 輸出檔案            # 要先有 site/data/history.json（python3 -m fetcher.bundle）和 Docker
//
// 安全：
//   * 這裡沒有任何密碼。策略是用網站本來就公開的那把鑰匙、跟沒登入的訪客一樣讀來的，隱藏和下架的讀不到。
//   * 會員寫的策略（中文寫法和 Pine 都是）只在沒有網路的容器裡跑，一個策略一個容器，見 mailer/scan.mjs。容器開不起來就不排，不會改成直接跑。
//   * 容器只回傳每一筆買賣。價格要在那天的最高和最低之間，損益、成本、回落都在這裡用網站同一份程式 (pine/result.js) 重新算。
//   * 執行紀錄是公開的：只印數量，不印名稱、內容和編號。
// 公平：RULES 對每個策略都一樣；另外擋掉會讓數字好看得不真實的事：偷看後面的股價、借錢放大、開盤就鎖漲停還買得到、一次買超過當天成交量的 10%。
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { RULES, MIN_TRADES, MIN_USED, cleanRanks } from '../site/js/strategy/ranks.js';
import { decode } from '../site/js/strategy/data.js';
import { lockedUp, VOLUME_CAP } from '../site/js/strategy/backtest.js';
import { prepare, spanOf } from '../site/js/strategy/pine/market.js';
import { summarize } from '../site/js/strategy/pine/result.js';
import { isPine, lintPine } from '../site/js/strategy/pine/lint.js';
import { runBox } from '../mailer/scan.mjs';

const root = new URL('../', import.meta.url), SITE = process.env.SITE_URL || 'https://24464894.github.io/tw-stock-radar/';
const PAGE = 30, PAGES = 10;                          // 最多排最新公開的 300 個，跟網頁的清單一樣
const ONE = 90e3, TOTAL = 8 * 60e3, WORKERS = 3;      // 一個策略、全部加起來，最多跑多久
const MOST = 30e6, EVERY = 10, FAIL = 0.02;           // 輸出最多幾個字；每幾檔抽一檔檢查偷看；最多容許幾成股票出錯

const r2 = v => Math.round(v * 100) / 100;

/** 排行用的資料，只準備一次 */
export function arena(history) {
  const data = decode(history), { stocks } = prepare(data, RULES, 'backtest'), span = spanOf(data, RULES, 'backtest'), { from } = span, D = data.dates.length;
  // 檢查偷看要切在一週和一個月的中間，週線和月線的收盤價才會不一樣
  const mid = (from + D) >> 1, fits = i => { const d = new Date(data.dates[i]); return d.getUTCDay() === 3 && d.getUTCDate() >= 8 && d.getUTCDate() <= 20; };
  const day = Array.from({ length: D - from }, (_, i) => from + i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)).find(fits) ?? mid;
  return { data, raw: new Map(span.stocks.map(s => [s.code, s])), px: new Map(stocks.map(s => [s.code, s])), cut: { day, every: EVERY } };
}

const num = v => typeof v === 'number' && Number.isFinite(v);
/** 價格要在那一天真的成交過的範圍裡。留一點給四捨五入 */
const real = (s, i, p) => Number.isInteger(i) && i >= 0 && i < s.close.length && num(p) && p >= s.low[i] * 0.998 && p <= s.high[i] * 1.002;
const rowsOf = list => (Array.isArray(list) ? list.filter(r => r && typeof r === 'object' && typeof r.c === 'string') : []);
const legs = r => ({ t: (Array.isArray(r.t) ? r.t : []).filter(Array.isArray), o: (Array.isArray(r.o) ? r.o : []).filter(Array.isArray) });

/** 切掉後面的資料再跑，切點以前的進出場如果不一樣，就是用到了後面的股價 */
export function peeked(rows, cut, { px, cut: { day } }) {
  const full = new Map(rowsOf(rows).map(r => [r.c, r]));
  const marks = (r, s) => { const { t, o } = legs(r), seen = i => s.day[i] <= day; return [...new Set([...[...t, ...o].filter(x => seen(x[0])).map(x => `進 ${x[0]} ${x[1]}`), ...t.filter(x => seen(x[2])).map(x => `出 ${x[2]} ${x[3]}`)])].sort().join(); };
  return rowsOf(cut).some(r => { const s = px.get(r.c), f = full.get(r.c); return s && f && !f.e && !r.e && marks(r, s) !== marks(f, s); });
}

/** 一檔股票的買賣，股數縮到買得起、也買得到：手上全部加起來不超過那時候的本金，一次不超過當天成交量的一成。漲停鎖死的買不到，整筆拿掉 */
function afford(s, day, { t, o }) {
  const all = [...t.map(x => ({ x, i: x[0], ep: x[1], j: x[2], xp: x[3], q: x[4] })), ...o.map(x => ({ x, i: x[0], ep: x[1], j: Infinity, xp: 0, q: x[2] }))]
    .filter(d => num(d.q) && d.q !== 0 && s.volume[d.i] > 0 && !(d.q > 0 && lockedUp(day, d.i))).sort((a, b) => a.i - b.i), out = [];
  for (const d of all) {
    let free = RULES.capital;
    for (const e of out) free += e.j <= d.i ? (e.xp - e.ep) * e.q : -Math.abs(e.q) * e.ep;      // 賣掉的算賺賠，還在手上的佔住本金
    const q = Math.sign(d.q) * Math.min(Math.abs(d.q), s.volume[d.i] * VOLUME_CAP, Math.max(0, free) / d.ep);
    if (q) out.push({ ...d, q });
  }
  return { t: out.filter(d => d.j < Infinity).map(d => [d.i, d.ep, d.j, d.xp, d.q, 0, '', '']), o: out.filter(d => d.j === Infinity).map(d => [d.i, d.ep, d.q, 0, '']) };
}

/** 容器回傳的買賣 → { ret, dd, trades, used } 或 { bad } */
export function score(answer, field, pine) {
  const { data, raw, px } = field, got = new Map(rowsOf(answer?.rows).map(r => [r.c, r]));
  if (!got.size) return { bad: 'error' };
  let failed = 0;
  const rows = [];
  for (const [code, s] of px) {
    const r = got.get(code), day = raw.get(code);
    if (!r || r.e) { failed++; rows.push({ c: code, t: [], o: [] }); continue; }      // 出錯的股票當作沒有買賣，不能拿掉，不然可以故意讓賠錢的出錯
    const { t, o } = legs(r);
    if (t.some(x => !real(s, x[0], x[1]) || !real(s, x[2], x[3])) || o.some(x => !real(s, x[0], x[1]))) return { bad: 'error' };
    rows.push({ c: code, ...afford(s, day, { t, o }) });
  }
  if (failed > px.size * FAIL) return { bad: 'error' };
  if (pine && (!rowsOf(answer.cut).length || peeked(answer.rows, answer.cut, field))) return { bad: 'ahead' };
  const { stats: st } = summarize(data, RULES, rows, 'backtest');
  if (!st) return { bad: 'error' };
  if (st.trades < MIN_TRADES) return { bad: 'few' };
  if (st.exposure < MIN_USED) return { bad: 'idle' };
  return { ret: r2(st.totalReturn), dd: r2(st.maxDrawdown), trades: st.trades, used: r2(st.exposure) };
}

/** 都沒有買賣時的樣子：拿時段、檔數，和「每一檔都一直抱著」的報酬 */
export function frame(field) {
  const r = summarize(field.data, RULES, [...field.px.keys()].map(c => ({ c, t: [], o: [] })), 'backtest');
  return { from: r.dates[0], to: r.dates.at(-1), days: r.dates.length, stocks: r.stocks, hold: r2(r.stats.benchReturn) };
}

/**
 * list：[{ id, updated_at, source }]。before：上一次的結果，資料和程式都沒變時，同一版的策略不用重跑。
 * 每晚換一個順序，時間不夠的時候不會永遠輪不到同一批。沒輪到的不寫，網頁會說還沒算到。
 */
export async function rankAll(list, field, { before = new Map(), seed = '', until = Infinity, box = runBox, workers = WORKERS } = {}) {
  const hash = s => createHash('sha256').update(`${seed} ${s}`).digest('hex'), out = [];
  const queue = [...list].sort((a, b) => (hash(a.id) < hash(b.id) ? -1 : 1));
  const work = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const old = before.get(s.id);
      if (old?.at === s.updated_at && old.bad !== 'slow') { out.push({ id: s.id, ...old }); continue; }
      const pine = isPine(s.source);
      if (pine && lintPine(s.source).pine.kind === 'indicator') continue;      // 指標沒有買賣
      const left = Math.min(ONE, until - Date.now());
      if (left < 5000) continue;
      const from = Date.now(), answer = await box({ rank: true, source: s.source, settings: RULES, cut: field.cut }, { limit: left, most: MOST }), late = Date.now() - from >= left;
      if (!answer && late && left < ONE) continue;                               // 是總時間不夠，不是它太慢
      out.push({ id: s.id, at: s.updated_at, ...(answer?.rows ? score(answer, field, pine) : { bad: late ? 'slow' : 'error' }) });
    }
  };
  await Promise.all(Array.from({ length: workers }, work));
  return out.sort((a, b) => (b.ret ?? -Infinity) - (a.ret ?? -Infinity) || (a.id < b.id ? -1 : 1));
}

// ---------------------------------------------------------------- 從這裡開始才會連網路、讀寫檔案

async function readPublic() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = await import('../site/js/config.js');
  const rpc = async (name, args) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', signal: AbortSignal.timeout(30e3), body: JSON.stringify(args), headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`資料庫回應 ${res.status}`);
    return res.json();
  };
  const list = [];
  for (let page = 0; page < PAGES; page++) {
    const rows = await rpc('list_shared_strategies', { search: null, page });
    for (const s of rows) { const one = (await rpc('get_shared_strategy', { target: s.id }))[0]; if (one) list.push({ id: one.id, updated_at: one.updated_at, source: String(one.source ?? '') }); }
    if (rows.length < PAGE) break;
  }
  return list;
}
/** 資料或任何一個會影響結果的程式變了，這個字串就會變 */
async function basisOf() {
  const h = createHash('sha256'), dir = new URL('site/js/strategy/', root);
  const files = [...(await readdir(dir, { recursive: true })).filter(f => f.endsWith('.js')).sort().map(f => new URL(f, dir)), ...['mailer/box.mjs', 'ranker/rank.mjs', 'site/vendor/pinets/pinets.min.browser.js', 'site/data/history.json'].map(f => new URL(f, root))];
  for (const f of files) h.update(await readFile(f));
  return h.digest('hex').slice(0, 16);
}

export async function main(file) {
  const basis = await basisOf(), old = await fetch(`${SITE}data/ranks.json`, { signal: AbortSignal.timeout(30e3) }).then(r => (r.ok ? r.json() : null)).catch(() => null), clean = cleanRanks(old);
  let list;
  try { list = await readPublic(); } catch (err) {
    console.log(`讀不到公開策略（${err.message}），${clean ? '先用上一次的排行' : '這次沒有排行'}`);
    if (clean) await writeFile(file, JSON.stringify(old));
    return;
  }
  const field = arena(JSON.parse(await readFile(new URL('site/data/history.json', root), 'utf8'))), head = frame(field);
  const rows = await rankAll(list, field, { before: clean && old.basis === basis ? clean.by : new Map(), seed: head.to, until: Date.now() + TOTAL });
  await writeFile(file, JSON.stringify({ version: 1, basis, ...head, rows }));
  console.log(`${head.from} 到 ${head.to}，${head.stocks} 檔。公開的 ${list.length} 個，有名次 ${rows.filter(r => !r.bad).length} 個，不排名次 ${rows.filter(r => r.bad).length} 個`);
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv[2]);
