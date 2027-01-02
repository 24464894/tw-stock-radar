// 隔離區裡跑的程式：會員寫的策略或指標，今天有哪些股票符合；或公開策略在排行那一段時間的每一筆買賣。
//
// 這個檔案由 mailer/scan.mjs 放進 Docker 容器裡跑（警示寄信和 ranker/rank.mjs 都用它）：沒有網路、沒有任何密碼或環境變數、硬碟唯讀、有記憶體和時間上限。
// 從 stdin 讀 { source, settings, date }，把 { codes } 或 { codes: null } 寫到 stdout。排行讀 { rank: true, source, settings, cut }，寫 { rows, cut }。
// 外面不相信這個輸出，會再檢查一次。
// 計算用網站同一份程式 (site/js/strategy/)，所以跟打開網站時看到的一樣。
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const site = new URL('../site/', import.meta.url), text = p => readFile(new URL(p, site), 'utf8');

/** 在另一個 vm 裡跑 PineTS，跟網站的隔離區一樣用 guest.js。真正的隔離靠容器，不是靠 vm */
async function runPine(job) {
  let wake = null; const inbox = [];
  class MessagePort { postMessage(t) { inbox.push(String(t)); wake?.(); } }
  const ctx = { MessagePort, setTimeout, clearTimeout, Intl, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} }, URL: { createObjectURL() {} } };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${await text('vendor/pinets/pinets.min.browser.js')}\n;\n${await text('js/strategy/pine/guest.js')}`, ctx);
  const port = new MessagePort(), rows = [];
  ctx.onmessage({ data: { port } });
  port.onmessage({ data: { ...job, id: 1 } });
  for (;;) {
    while (inbox.length) {
      const m = JSON.parse(inbox.shift());
      if (m.id !== 1) continue;
      if (Array.isArray(m.rows)) rows.push(...m.rows);
      if (m.k === 'done') return rows;
      if (m.k === 'fail') throw new Error('pine');
    }
    await new Promise(r => { wake = r; });
  }
}

export async function today({ source, settings, date }, history) {
  const { decode } = await import('../site/js/strategy/data.js'), { screenLatest } = await import('../site/js/strategy/backtest.js');
  const { compile } = await import('../site/js/strategy/lang.js'), { isPine, lintPine } = await import('../site/js/strategy/pine/lint.js');
  const { withAdjusted } = await import('../site/js/strategy/adjusted.js');
  const data = await withAdjusted(decode(history), settings, { today: true, readRefs: async () => JSON.parse(await text('data/refs.json')) });
  let result;
  if (isPine(source)) {
    const { prepare, costJob } = await import('../site/js/strategy/pine/market.js'), { summarize } = await import('../site/js/strategy/pine/result.js');
    const check = lintPine(source), indicator = check.pine?.kind === 'indicator';
    if (!check.ok || (indicator && !check.pine.signal)) return null;
    const { days, stocks } = prepare(data, settings, 'screen');
    const rows = await runPine({ source, days, stocks, names: check.pine.names, plots: false, signal: indicator, ...costJob(settings, indicator) });
    const r = summarize(data, settings, rows, 'screen');
    if (!r.checked) return null;              // 每一檔都出錯，多半是程式寫錯
    result = { date: r.date, codes: r.rows.filter(x => x.now).map(x => x.code) };      // 掛單還沒成交，不算
  } else {
    const c = compile(source);
    if (!c.ok) return null;
    const r = screenLatest(c.prog, data, settings);
    result = { date: r.date, codes: r.rows.map(x => x.code) };
  }
  return result.date === date ? result.codes : null;
}

/** 每一檔的買賣只留數字：[進場第幾根, 價格, 出場第幾根, 價格, 股數]。格式跟 pine/guest.js 一樣，由外面的 pine/result.js 重新算損益 */
const bare = r => (r.e ? { c: r.c, e: { message: '' } } : { c: r.c, t: (r.t || []).map(t => t.slice(0, 6)), o: (r.o || []).map(t => t.slice(0, 4)) });
// 排行要大家都照同一套規則成交：不准借錢放大、不准用當天收盤價成交。
// 保證金留一成：程式用前一天收盤價算買幾股，隔天開高就會超過本金一點，寫 100 的話 PineTS 整筆不買，會少掉將近一半的交易。超過本金的部分 rank.mjs 會扣掉
const SAME = { margin_long: 90, margin_short: 90, process_orders_on_close: false, calc_on_order_fills: false };

/**
 * 排行用：每一檔股票各用同樣的本金單獨跑，回傳每一檔的買賣 { rows, cut }，不能跑是 null。
 * cut（Pine 才有）：{ day, every }，每 every 檔挑一檔，把第 day 天以後的資料拿掉再跑一次。外面拿來比對，看程式有沒有偷看後面的股價。
 */
export async function rank({ source, settings, cut }, history) {
  const { decode } = await import('../site/js/strategy/data.js'), { isPine, lintPine } = await import('../site/js/strategy/pine/lint.js');
  const data = decode(history);
  if (isPine(source)) {
    const { prepare, costJob } = await import('../site/js/strategy/pine/market.js'), check = lintPine(source);
    if (!check.ok || check.pine.kind !== 'strategy') return null;
    const { days, stocks } = prepare(data, settings, 'backtest'), cost = costJob(settings, false);
    const go = async list => (await runPine({ source, days, stocks: list, names: check.pine.names, plots: false, ...cost, override: { ...cost.override, ...SAME } })).map(bare);
    const short = s => { const n = s.day.findLastIndex(d => d <= cut.day) + 1; return { ...s, ...Object.fromEntries(['day', 'open', 'high', 'low', 'close', 'volume'].map(k => [k, s[k].slice(0, n)])) }; };
    return { rows: await go(stocks), cut: await go(stocks.filter((_, i) => i % cut.every === 0).map(short).filter(s => s.day.length)) };
  }
  const { compile } = await import('../site/js/strategy/lang.js'), { backtest, pickUniverse } = await import('../site/js/strategy/backtest.js');
  const { adjusted } = await import('../site/js/strategy/pine/market.js'), c = compile(source);
  if (!c.ok) return null;
  const rows = pickUniverse(data, settings).map(s => {
    const row = { c: s.code, t: [], o: [] };
    let r;
    try { r = backtest(c.prog, { ...data, stocks: [s] }, { ...settings, universe: 'single', code: s.code, slippage: 0 }); } catch { return row; }      // 剛上市、天數不夠：這一檔沒有買賣。滑價外面再算
    const at = new Map(Array.from(s.day, (d, i) => [data.dates[d], i])), close = adjusted(s).close;
    // 分割、減資以前的價格換成現在的基準，股數跟著換
    const leg = (day, price, shares) => { const i = at.get(day), f = close[i] / s.close[i]; return [i, price * f, shares / f]; };
    for (const t of r.trades) { const [i, ep, q] = leg(t.entry, t.entryPrice, t.shares), [j, xp] = leg(t.exit, t.exitPrice, 1); row.t.push([i, ep, j, xp, q, 0]); }
    for (const t of r.open) row.o.push([...leg(t.entry, t.entryPrice, t.shares), 0]);
    return row;
  });
  return { rows, cut: null };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  let input = ''; for await (const chunk of process.stdin) input += chunk;
  let out = { codes: null };
  try { const job = JSON.parse(input), history = JSON.parse(await text('data/history.json')); out = job.rank ? await rank(job, history) : { codes: await today(job, history) }; } catch { /* 跑不出來就是 null */ }
  process.stdout.write(JSON.stringify(out), () => process.exit(0));
}
