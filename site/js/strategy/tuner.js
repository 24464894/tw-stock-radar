// 開始試不同數字。中文寫法整批交給背景執行緒；Pine 在隔離區一組一組跑，會員的程式碼不會離開那裡。
import { getWatchlist, DEFAULT_WATCHLIST } from '../store.js';
import * as runner from './runner.js';
import { isPine } from './compileAny.js';
import { lintPine } from './pine/lint.js';
import { openSandbox } from './pine/sandbox.js';
import { costJob } from './pine/market.js';
import { fail, cancel as cancelPine } from './pine/runner.js';

let box = null, turn = 0;
export function cancelTune() { turn++; box?.stop(); box = null; runner.cancel(); }

/**
 * sources：每一組換好數字的策略，runs：對應的數字 (tune.js 的 combine)，share：前面幾 % 拿來挑。onProgress(完成幾組, 共幾組)
 * 回傳 { rows: [{ v, at, a 挑選段, b 驗證段 }], parts: [{ start, end, days, bench }, …], bench 對照的名稱, stocks, late, settings, finmind, iex }
 */
export async function tune({ sources, runs, share, settings, base, onProgress = () => {} }) {
  cancelTune(); cancelPine();
  const my = turn, codes = settings.universe === 'watchlist' ? getWatchlist() ?? DEFAULT_WATCHLIST : undefined, job = { settings: { ...settings, codes }, base, share };
  const live = () => { if (my !== turn) throw new Error('已停止'); };
  let out;
  try {
    if (!isPine(sources[0])) out = await runner.run('tune', { ...job, source: sources[0], sources }, onProgress);
    else {
      if (!['single', 'watchlist'].includes(settings.universe)) throw new Error('Pine 是一檔一檔跑，這麼多檔一次試很多組會太久。請選「單一股票」，或股票少一點的自選清單');
      const { parts, jobs } = await runner.run('tune-pine-data', { ...job, count: sources.length });
      live();
      const mine = box = openSandbox({ most: 50000 }), sets = [], names = lintPine(sources[0]).pine.names;
      try {
        for (const source of sources) {
          const pair = [];
          for (const { days, stocks } of jobs) {
            const rows = []; pair.push(rows);
            await mine.run({ source, days, stocks, names: sets.length || pair.length > 1 ? [] : names, plots: false, ...costJob(settings, false) }, part => { for (const r of part) if (rows.length < stocks.length) rows.push(r); });
          }
          sets.push(pair);
          onProgress(sets.length, sources.length);
        }
      } catch (err) { throw fail(err, sources[sets.length] ?? sources[0]); } finally { mine.stop(); if (box === mine) box = null; }
      live();
      out = await runner.run('tune-pine-result', { ...job, parts, sets });
    }
  } catch (err) { throw /Failed to fetch|NetworkError|Load failed/i.test(err.message) ? new Error('歷史資料下載失敗，請檢查網路再試一次') : err; }
  live();
  return { ...out, rows: out.rows.map(([a, b], i) => ({ ...runs[i], a, b })) };
}
