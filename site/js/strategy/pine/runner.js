// 跑 Pine 策略：準備資料（我們的背景執行緒）→ 執行（隔離區）→ 檢查並算結果（我們的背景執行緒）。
import * as runner from '../runner.js';
import { openSandbox } from './sandbox.js';
import { lintPine, explain } from './lint.js';
import { costJob } from './market.js';
import { cleanSettings } from '../../indicator/clean.js';

let box = null, turn = 0;
export function cancel() { turn++; box?.stop(); box = null; }

function fail(err, source) {
  if (!err.pine) return err;
  const { missing, error } = err.pine;
  const names = Array.isArray(missing) ? missing.filter(n => typeof n === 'string').map(n => n.slice(0, 60)) : [];
  const e = names.length ? explain({ message: `${names[0]} is not a function` }, source) : explain(error, source);
  return Object.assign(new Error(e.line ? `第 ${e.line} 行：${e.message}` : e.message), { detail: e });
}

/** type = 'backtest' 或 'screen'。onProgress(完成幾檔, 共幾檔) */
export async function run(type, { source, settings, base, onProgress = () => {} }) {
  cancel();
  const my = turn, check = lintPine(source);
  if (!check.ok) throw new Error(`第 ${check.errors[0].line} 行：${check.errors[0].message}`);
  const indicator = check.pine.kind === 'indicator';
  if (indicator && type === 'screen' && !check.pine.signal) throw new Error('這是指標 indicator()，沒有買賣指令。要用它選股，請加一行 alertcondition(條件, "名稱")');
  if (indicator && type !== 'screen' && settings.universe !== 'single') throw new Error('這是指標 indicator()，沒有買賣指令。只能選「單一股票」按開始，看它畫的線');

  const { days, stocks } = await runner.run('pine-data', { settings, base, mode: type });
  if (my !== turn) throw new Error('已停止');
  const mine = box = openSandbox(), rows = [];
  try {
    await mine.run({
      source, days, stocks, names: check.pine.names, plots: settings.universe === 'single' && type === 'backtest',
      signal: indicator && type === 'screen', ...costJob(settings, indicator),
    }, (part, done) => { for (const r of part) if (rows.length < stocks.length) rows.push(r); if (done) onProgress(done, stocks.length); });
  } catch (err) { throw fail(err, source); } finally { mine.stop(); if (box === mine) box = null; }
  if (my !== turn) throw new Error('已停止');

  const result = await runner.run('pine-result', { settings, base, rows, mode: type });
  // 每一檔都出錯，多半是程式的問題，直接說原因
  if (result.failed.length && (type === 'screen' ? !result.checked : !result.stats)) throw fail({ pine: { error: result.failed[0] } }, source);
  result.failed = result.failed.map(f => ({ code: f.code, message: explain(f, source).message }));
  result.kind = check.pine.kind;
  return result;
}

// ---------------------------------------------------------------- 邊寫邊檢查：在另一個隔離區試編譯，跑一小段假資料

let checker = null, checking = 0;
const SAMPLE = (() => {
  const n = 80, c = Array.from({ length: n }, (_, i) => Math.round((50 + 8 * Math.sin(i / 7) + i * 0.05) * 100) / 100);
  const s = { code: '0000', name: '測試', market: 'TWSE', day: c.map((_, i) => i), tick: 0.05, open: c.map((v, i) => c[i - 1] ?? v), close: c, volume: c.map((_, i) => 1e6 + i * 1e4) };
  s.high = c.map((v, i) => Math.max(v, s.open[i]) + 0.5); s.low = c.map((v, i) => Math.min(v, s.open[i]) - 0.5);
  const days = []; for (let d = Date.UTC(2026, 0, 5) - 8 * 3600e3; days.length < n; d += 864e5) if (![0, 6].includes(new Date(d + 8 * 3600e3).getUTCDay())) days.push(d);
  return { days, stocks: [s] };
})();

/** 回傳錯誤 { message, line, pos, len } 或 null。舊的檢查會被新的取代（回傳 undefined）。 */
export async function tryCompile(source) {
  const my = ++checking, lint = lintPine(source);
  if (!lint.ok) return null;
  if (!checker || checker.dead) checker = openSandbox();
  const rows = [];
  try { await checker.run({ ...SAMPLE, source, names: lint.pine.names, override: {} }, r => rows.push(...r)); } catch (err) {
    if (my !== checking) return undefined;
    if (!err.pine) { checker.stop(); checker = null; }
    return fail(err, source).detail ?? { message: err.message };
  }
  if (my !== checking) return undefined;
  const bad = rows[0]?.e;
  // 假資料只有 80 天，跟資料長短有關的錯誤 (runtime.error、array 範圍) 留到真的跑的時候再說
  return bad && /Undeclared|not a function|already been declared|reserved property|transpile|import/i.test(String(bad.message)) ? explain(bad, source) : null;
}

/** 自己寫的指標有哪些參數可以調（程式裡的 input），格式見 indicator/clean.js 的 cleanSettings */
export async function inputFields(source) {
  const [s] = SAMPLE.stocks, box = openSandbox(), rows = [], bars = { t0: SAMPLE.days.map(d => d + 9 * 3600e3), t1: SAMPLE.days.map(d => d + 13.5 * 3600e3), o: s.open, h: s.high, l: s.low, c: s.close, v: s.volume };
  try { await box.run({ source, names: [], chart: true, stocks: [{ code: s.code, name: s.name, market: s.market, tf: 'D', tick: s.tick, bars }] }, r => rows.push(...r)); } finally { box.stop(); }
  return cleanSettings(rows[0]?.inputs);
}
