// 跑中文策略。用到自己寫的 Pine 指標時多一步：在隔離區 (pine/sandbox.js) 先把指標算好，再交給背景執行緒回測或選股。
// 沒有用到就跟直接叫 runner.run 一樣。策略頁、模擬交易、警示和美股回測都走這裡。
import * as runner from './runner.js';
import { compile } from './lang.js';
import { openSandbox } from './pine/sandbox.js';
import { lintPine, explain } from './pine/lint.js';

let box = null, turn = 0;
export function cancel() { turn++; box?.stop(); box = null; }

/** type、job 跟 runner.run 一樣。onProgress(完成幾檔, 共幾檔) */
export async function run(type, job, onProgress = () => {}) {
  cancel();
  const my = turn, { prog } = compile(job.source), list = prog?.indicators;
  if (!list) return runner.run(type, job);
  const { days, stocks } = await runner.run('pine-data', { settings: job.settings, base: job.base, docs: job.docs, mode: type });
  if (my !== turn) throw new Error('已停止');
  const mine = [], failed = new Map(), all = stocks.length * list.length;
  for (const [k, ind] of list.entries()) {
    const rows = [], here = box = openSandbox();
    const bad = e => explain(e, ind.source).message;
    try {
      await here.run({ source: ind.source, inputs: ind.inputs, names: lintPine(ind.source).pine.names, values: ind.lines, override: {}, days, stocks: stocks.map(s => ({ ...s, from: 0 })) },
        (part, done) => { for (const r of part) if (rows.length < stocks.length) rows.push(r); if (done) onProgress(k * stocks.length + done, all); });
    } catch (err) {
      const miss = err.pine?.missing;
      throw err.pine ? new Error(`指標「${ind.name}」：${bad(Array.isArray(miss) ? { message: `${String(miss[0]).slice(0, 60)} is not a function` } : err.pine.error)}`) : err;
    } finally { here.stop(); if (box === here) box = null; }
    if (my !== turn) throw new Error('已停止');
    const wrong = rows.filter(r => r?.e);
    if (wrong.length && wrong.length === rows.length) throw new Error(`指標「${ind.name}」：${bad(wrong[0].e)}`);
    for (const r of wrong) failed.set(String(r.c), `指標「${ind.name}」：${bad(r.e)}`);
    mine.push({ name: ind.name, rows });
  }
  const result = await runner.run(type, { ...job, mine });
  if (my !== turn) throw new Error('已停止');
  return failed.size ? { ...result, mineFailed: [...failed].map(([code, message]) => ({ code, message })) } : result;
}
