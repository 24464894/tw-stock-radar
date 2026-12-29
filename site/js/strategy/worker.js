// 在背景執行緒 (Web Worker) 跑回測和選股，網頁不會卡住；跑太久時 runner.js 會直接關掉它。
// 收到的策略文字只會交給 lang.js 解析，不會當成程式執行。
import { compile } from './lang.js';
import { backtest, screenLatest } from './backtest.js';
import { makeLoader, fromDailyDocs } from './data.js';
import { lendToken } from '../finmindToken.js';
import { prepare } from './pine/market.js';
import { summarize } from './pine/result.js';
import { attach } from './mine.js';

const loaders = new Map();
const loader = base => { if (!loaders.has(base)) loaders.set(base, makeLoader(base)); return loaders.get(base); };

self.onmessage = async e => {
  const { id, type, source, settings, base, rows, mode, docs, mine } = e.data;      // docs：使用者自己的資料（美股），直接給就不用下載
  lendToken(e.data.token);      // 使用者自己的 FinMind token，查多年歷史用；不會交給 Pine 的隔離區
  const pine = type === 'pine-data' || type === 'pine-result';   // Pine 在 pine/sandbox.js 的隔離區執行，這裡只準備資料和算結果
  try {
    const c = pine ? null : compile(source);
    if (c && !c.ok) throw new Error(c.errors[0].message);
    const u = settings.universe;
    const codes = u === 'single' ? [settings.code] : u === 'watchlist' ? settings.codes : null;
    let data = docs ? fromDailyDocs(docs) : await loader(base)(codes && type === 'backtest' ? [...new Set([...codes, '0050'])] : codes, Boolean(c?.prog.uses.includes('fin')));
    self.postMessage({ id, phase: 'running' });
    if (pine) {
      self.postMessage({ id, ok: true, result: type === 'pine-data' ? prepare(data, settings, mode) : { ...summarize(data, settings, rows, mode), finmind: Boolean(data.finmind) } });
      return;
    }
    if (mine) data = attach(c.prog, data, mine);      // 自己寫的指標：隔離區算好的數字
    const result = type === 'screen' ? screenLatest(c.prog, data, settings) : backtest(c.prog, data, settings);
    self.postMessage({ id, ok: true, result: { ...result, finmind: Boolean(data.finmind) } });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
