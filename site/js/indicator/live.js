// 在線圖上跑自己寫的指標。每個指標一個隔離區 (strategy/pine/sandbox.js)，在背景算，算好才畫，線圖不用等。
// 算太久的會被關掉，而且不會自己再跑，要改過程式或按「再試一次」。
import { openSandbox } from '../strategy/pine/sandbox.js';
import { lintPine, explain } from '../strategy/pine/lint.js';
import { tickOf } from '../strategy/pine/market.js';
import { segmentStarts } from '../indicators.js';
import { cleanChart, cleanSettings } from './clean.js';
import { lookup, loading } from './list.js';

const LIMIT = 10000, IDLE = 60000;           // 一次最多算幾毫秒；多久沒用就把隔離區關掉

// ---------------------------------------------------------------- 每個指標一條隊伍，一次算一件
class Line {
  constructor(key) { this.key = key; this.box = null; this.wait = new Map(); this.busy = false; this.idle = 0; this.known = null; }
  /** 同一格線圖後來的工作會取代還沒開始的那一件 */
  add(who, source, job) {
    return new Promise((resolve, reject) => { this.wait.get(who)?.reject(SKIPPED); this.wait.set(who, { source, job, resolve, reject }); this.next(); });
  }
  async next() {
    if (this.busy) return;
    clearTimeout(this.idle);
    const [who, w] = this.wait.entries().next().value ?? [];
    if (!w) { this.idle = setTimeout(() => { this.box?.stop(); this.box = null; lines.delete(this.key); }, IDLE); return; }
    this.wait.delete(who); this.busy = true;
    if (!this.box || this.box.dead) this.box = openSandbox({ limit: LIMIT, most: Infinity });
    const rows = [], box = this.box;
    try {
      const names = this.known === w.source ? [] : lintPine(w.source).pine.names;      // 有沒有用到不存在的函式，同一份程式查一次就好
      await box.run({ ...w.job, source: w.source, names, chart: true }, part => rows.push(...part));
      this.known = w.source;
      w.resolve(rows[0]);
    } catch (err) { w.reject(Object.assign(err, { stuck: box.stuck })); }
    this.busy = false; this.next();
  }
}
const SKIPPED = Object.assign(new Error('skipped'), { skipped: true }), lines = new Map();
const lineOf = key => { if (!lines.has(key)) lines.set(key, new Line(key)); return lines.get(key); };

// ---------------------------------------------------------------- 線圖的 K 棒 → 給程式的資料
/**
 * 分割、減資之前的價格先換成現在的基準再給程式算，不然它會以為一天漲跌好幾成。
 * factor 是線圖每一根的倍數，畫回股價上時要除掉；都沒有就是 null。day 是日線，bars 是線圖上的（日、週、月）。
 */
export function chartJob(doc, tf, bars, day) {
  const n = day.length, f = new Float64Array(n).fill(1), breaks = new Set(segmentStarts(day).slice(1)); let k = 1;
  for (let i = n - 1; i > 0; i--) { f[i] = k; if (breaks.has(i)) k *= (day[i][4] - (day[i][6] ?? 0)) / day[i - 1][4]; }
  if (n) f[0] = k;
  const us = doc.market === 'US', unit = us ? 1 : 1000, open = us ? 'T14:30:00Z' : 'T09:00:00+08:00', shut = us ? 'T21:00:00Z' : 'T13:30:00+08:00', stamp = (d, t) => Date.parse(d + t);
  const px = v => Math.round(v * 1e4) / 1e4;
  const pack = (rows, fac, first) => ({
    t0: rows.map((b, i) => stamp(first ? first[i] : b[0], open)), t1: rows.map(b => stamp(b[0], shut)),
    ...Object.fromEntries(['o', 'h', 'l', 'c'].map((key, j) => [key, rows.map((b, i) => (fac[i] === 1 ? b[j + 1] : px(b[j + 1] * fac[i])))])),
    v: rows.map((b, i) => Math.round((b[5] || 0) * unit / fac[i])),
  });
  const s = { code: doc.code, name: doc.name, market: doc.market, tf, tick: us ? 0.01 : tickOf(doc.code, bars.at(-1)?.[4] ?? 100) };
  if (tf === 'D') return { job: { stocks: [{ ...s, bars: pack(day, f) }] }, factor: k === 1 ? null : f };
  // 週線、月線的一根：第一天到最後一天
  const first = [], fac = new Float64Array(bars.length); let d = 0;
  bars.forEach((b, i) => { first.push(day[d]?.[0] ?? b[0]); while (d < n && day[d][0] <= b[0]) d++; fac[i] = f[d - 1] ?? 1; });
  return { job: { stocks: [{ ...s, bars: pack(bars, fac, first), day: pack(day, f) }] }, factor: k === 1 ? null : fac };
}

let cells = 0;
/** 一格線圖上自己寫的指標。onChange()：有新的結果，該重畫了 */
export class Live {
  constructor(onChange) { this.id = ++cells; this.onChange = onChange; this.map = new Map(); this.open = true; }
  close() { this.open = false; this.map.clear(); }
  /** 再跑一次（算太久被停掉的） */
  retry(key) { this.map.delete(key); this.onChange(); }

  /**
   * 這個指標現在的樣子：{ status: 'ok' | 'loading' | 'error' | 'missing', name, out, times, fields, error }
   * out 可能是上一次的結果（資料多了一天、剛改過參數），times 是它那時候的日期，照日期對回去就好。
   * x 是 workbench.js 的 makeContext。
   */
  get(st, x) {
    const src = lookup(st);
    if (!src) { this.map.delete(st.key); return { status: loading() ? 'loading' : 'missing', name: st.name }; }
    const b = x.bars, base = `${x.doc.code} ${x.tf}${x.doc.adj ? ' adj' : ''}`, inputs = JSON.stringify(st.p || {});
    const sig = [base, b.length, b[0].join(), b.at(-1).join(), Boolean(x.doc.long), inputs, src.source].join('\n');
    const old = this.map.get(st.key);
    if (old?.sig === sig) return { ...old, name: src.name };
    const now = { sig, base, status: 'loading', ...(old?.base === base && old.out ? { out: old.out, times: old.times } : {}), fields: old?.fields || [] };
    this.map.set(st.key, now);
    const { job, factor } = chartJob(x.doc, x.tf, b, x.day);
    lineOf(st.key).add(this.id, src.source, { ...job, inputs: st.p || {} }).then(row => {
      if (row?.e) throw Object.assign(new Error('pine'), { pine: { error: row.e }, fields: cleanSettings(row.inputs) });
      return { status: 'ok', out: cleanChart(row, b.length, factor), times: x.times, fields: cleanSettings(row?.inputs), error: null };
    }).catch(err => {
      if (err.skipped) return null;
      const list = Array.isArray(err.pine?.missing) ? err.pine.missing : null;
      const e = err.pine ? explain(list ? { message: `${String(list[0]).slice(0, 60)} is not a function` } : err.pine.error, src.source) : { message: err.message };
      return { status: 'error', error: { ...e, stuck: Boolean(err.stuck) }, ...(err.fields ? { fields: err.fields } : {}) };
    }).then(got => {
      const cur = this.map.get(st.key);
      if (!got || !this.open || !cur) return;
      if (cur === now) Object.assign(now, got);
      else if (cur.base === base && cur.status === 'loading' && got.out) Object.assign(cur, { out: got.out, times: got.times });   // 回放時資料一直在變：先畫剛算好的，不要等到最後
      else return;
      this.onChange();
    });
    return { ...now, name: src.name };
  }
  /** 這個指標可以調的參數 (clean.js 的 cleanSettings) */
  fields(key) { return this.map.get(key)?.fields || []; }
  /** 給編輯器看的：現在算得怎麼樣、有幾個圖形畫不出來 */
  state(key) { const s = this.map.get(key); return s ? { status: s.status, error: s.error || null, other: s.out?.other || 0, less: s.out?.less || [], warnings: s.out?.warnings || [] } : null; }
  /** 從線圖拿掉的就不用留著 */
  keep(keys) { for (const k of this.map.keys()) if (!keys.includes(k)) this.map.delete(k); }
}
