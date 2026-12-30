// 隔離區裡跑的程式：會員寫的策略或指標，今天有哪些股票符合。
//
// 這個檔案由 mailer/scan.mjs 放進 Docker 容器裡跑：沒有網路、沒有任何密碼或環境變數、硬碟唯讀、有記憶體和時間上限。
// 從 stdin 讀 { source, settings, date }，把 { codes } 或 { codes: null } 寫到 stdout。外面不相信這個輸出，會再檢查一次。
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

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  let input = ''; for await (const chunk of process.stdin) input += chunk;
  let codes = null;
  try { codes = await today(JSON.parse(input), JSON.parse(await text('data/history.json'))); } catch { /* 跑不出來就是 null */ }
  process.stdout.write(JSON.stringify({ codes }), () => process.exit(0));
}
