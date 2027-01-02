// 在背景執行緒 (Web Worker) 跑回測和選股，網頁不會卡住；跑太久時 runner.js 會直接關掉它。
// 收到的策略文字只會交給 lang.js 解析，不會當成程式執行。
import { compile } from './lang.js';
import { backtest, screenLatest } from './backtest.js';
import { makeLoader, fromDailyDocs } from './data.js';
import { TAIWAN_ONLY } from '../usOwn.js';
import { isUs } from '../stockPages.js';
import { getActs } from '../longHistory.js';
import { withAdjusted } from './adjusted.js';
import { lendToken } from '../finmindToken.js';
import { prepare } from './pine/market.js';
import { summarize } from './pine/result.js';
import { sweep, pineParts, pineRows } from './tuneRun.js';

const loaders = new Map();
const loader = base => { if (!loaders.has(base)) loaders.set(base, makeLoader(base)); return loaders.get(base); };

self.onmessage = async e => {
  const { id, type, source, settings, base, rows, mode, docs, siteOnly } = e.data;      // docs：使用者自己的資料（美股），直接給就不用下載。siteOnly：不用 FinMind，結果才能公開
  lendToken(e.data.token);      // 使用者自己的 FinMind token，查多年歷史用；不會交給 Pine 的隔離區
  const pine = /(^|-)pine-/.test(type);   // Pine 在 pine/sandbox.js 的隔離區執行，這裡只準備資料和算結果
  try {
    const c = pine ? null : compile(source);
    if (c && !c.ok) throw new Error(c.errors[0].message);
    const u = settings.universe;
    if (u === 'single' && isUs(settings.code) && c?.prog.uses.some(x => TAIWAN_ONLY.includes(x))) throw new Error('這個策略用到籌碼或季報，美股沒有這些資料');
    const codes = u === 'single' ? [settings.code] : u === 'watchlist' ? settings.codes : null;
    const raw = docs ? fromDailyDocs(docs) : await loader(base)(codes && (type === 'backtest' || type === 'tune') ? [...new Set([...codes, '0050'])] : codes, Boolean(c?.prog.uses.includes('fin')), siteOnly);
    const data = await withAdjusted(raw, settings, { today: type === 'screen' || mode === 'screen', getActs: siteOnly ? null : getActs, readRefs: () => fetch(`${base}refs.json`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)) });
    const from = { finmind: Boolean(data.finmind), iex: Boolean(data.iex), adj: data.adj || null };
    self.postMessage({ id, phase: 'running' });
    const { sources, share, count, parts, sets } = e.data;      // 試不同數字用的 (tuner.js)
    const tried = type === 'tune' ? sweep(sources, data, settings, share, (at, of) => self.postMessage({ id, phase: 'running', at, of }))
      : type === 'tune-pine-data' ? pineParts(data, settings, share, count) : type === 'tune-pine-result' ? { ...pineRows(data, settings, parts, sets), ...from } : null;
    if (tried) { self.postMessage({ id, ok: true, result: type === 'tune' ? { ...tried, ...from } : tried }); return; }
    if (pine) {
      self.postMessage({ id, ok: true, result: type === 'pine-data' ? prepare(data, settings, mode) : { ...summarize(data, settings, rows, mode), ...from } });
      return;
    }
    const result = type === 'screen' ? screenLatest(c.prog, data, settings) : backtest(c.prog, data, settings);
    self.postMessage({ id, ok: true, result: { ...result, ...from } });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
