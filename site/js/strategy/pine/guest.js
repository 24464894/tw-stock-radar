// SPDX-License-Identifier: AGPL-3.0-only
// 在隔離區 (sandbox) 的背景執行緒裡跑 Pine Script。這個檔案不會在網頁本身執行：
// sandbox.js 把它和 PineTS 接在一起，丟進沒有網站權限的 iframe 裡的 Worker。
//
// PineTS 會把 Pine 轉成 JavaScript 再執行，而公開策略是別人寫的，所以這裡假設程式碼是惡意的：
//   1. PineTS 自己的檢查：轉出來的程式只能用 Pine 認得的名字
//   2. 這裡先把能連網路、能存東西、能開新執行緒的功能拿掉
//   3. 外層 iframe 沒有網站的身分，內容安全政策 (CSP) 也擋掉所有連線
//   4. 結果只用一串 JSON 文字送出去，外面 (result.js) 會重新檢查每一個數字
(() => {
  'use strict';
  const Lib = self.PineTSLib;
  const post = MessagePort.prototype.postMessage;
  const stringify = JSON.stringify, now = Date.now.bind(Date);
  const GONE = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'importScripts',
    'indexedDB', 'caches', 'cookieStore', 'BroadcastChannel', 'Worker', 'SharedWorker', 'ServiceWorker', 'Notification', 'MessageChannel', 'postMessage',
    'navigator', 'location', 'FileReaderSync', 'webkitRequestFileSystem', 'webkitRequestFileSystemSync', 'webkitResolveLocalFileSystemURL', 'requestAnimationFrame', 'FontFace', 'fonts', 'close'];
  function lockdown() {
    for (const name of GONE) {
      for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
        if (!Object.prototype.hasOwnProperty.call(o, name)) continue;
        try { delete o[name]; } catch { /* 下面再蓋掉 */ }
      }
      try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }); } catch { /* 外層的 CSP 還會擋 */ }
    }
    try { delete URL.createObjectURL; } catch { /* 同上 */ }
  }

  const LOOPS = 20000;                     // 一個迴圈最多跑幾圈
  const short = (v, n) => String(v ?? '').slice(0, n);
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  /** 這一檔的基本資料，回測和線圖共用 */
  function symbolOf(s) {
    const us = s.market === 'US', id = us ? `US:${s.code}` : `${s.market === 'TPEx' ? 'TPEX' : 'TWSE'}:${s.code}`;
    const mine = t => { const x = String(t || '').split(':').pop(); return !x || x === s.code; };
    return { id, mine, async info(ticker) {
      if (!mine(ticker)) throw new Error(`NO_SYMBOL ${short(ticker, 40)}`);
      return {
        ticker: s.code, tickerid: id, main_tickerid: id, root: s.code, prefix: id.split(':')[0], description: s.name, type: !us && /^0/.test(s.code) ? 'fund' : 'stock',
        currency: us ? 'USD' : 'TWD', basecurrency: '', country: us ? 'US' : 'TW', timezone: us ? 'America/New_York' : 'Asia/Taipei', session: us ? '0930-1600' : '0900-1330', volumetype: 'base',
        mintick: s.tick, minmove: 1, pricescale: 1 / s.tick, pointvalue: 1, mincontract: 1,
      };
    } };
  }

  /** 給 PineTS 的資料來源：只有這一檔的日線，要別檔或分鐘線就說沒有 */
  function provider(s, days) {
    const { id, mine, info } = symbolOf(s);
    const bars = Array.from(s.close, (_, i) => {
      const t = days[s.day[i]];            // 當天台北時間 00:00
      return { open: s.open[i], high: s.high[i], low: s.low[i], close: s.close[i], volume: s.volume[i], openTime: t + 9 * 3600e3, closeTime: t + 13.5 * 3600e3 };
    });
    return {
      id, bars,
      source: {
        configure() {},
        async getMarketData(ticker, tf) {
          if (!mine(ticker)) throw new Error(`NO_SYMBOL ${short(ticker, 40)}`);
          const f = String(tf || 'D').toUpperCase();
          if (f === 'D' || f === '1D') return bars.slice();
          if (/^\d*[WM]$/.test(f)) return Lib.aggregateCandles(bars, f, 'D');
          throw new Error(`NO_TIMEFRAME ${short(f, 10)}`);
        },
        getSymbolInfo: info,
      },
    };
  }

  const LINE_STYLES = ['line', 'linebr', 'stepline', 'stepline_diamond', 'histogram', 'area', 'areabr', 'columns', 'circles', 'cross', 'hline'];
  function plotsOf(ctx, n) {
    const out = []; let other = 0;
    const onPrice = Boolean((ctx.strategy?.config ?? ctx.indicator)?.overlay);   // strategy(overlay=true)：線畫在股價上
    for (const [key, p] of Object.entries(ctx.plots || {})) {
      if (key.startsWith('__')) { if (Array.isArray(p?.data) && p.data.some(d => (Array.isArray(d?.value) ? d.value.length : d?.value))) other++; continue; }
      const style = String(p?.options?.style || 'line').replace(/^style_/, '');
      if (!Array.isArray(p?.data) || !LINE_STYLES.includes(style) || !p.data.some(d => typeof d?.value === 'number')) { other++; continue; }
      if (out.length >= 12) { other++; continue; }
      const values = new Array(n).fill(null);
      p.data.slice(0, n).forEach((d, i) => { values[i] = num(d?.value); });
      if (values.every(v => v === null)) continue;
      out.push({ title: short(p.title || (key.startsWith('#') ? '' : key), 40), overlay: onPrice || Boolean(p.options?.force_overlay), values });
    }
    return { list: out, other };
  }

  /** 指標放進中文策略：要的那幾條線，每一根的數字 (indicator/parts.js 的 probe 把線取名叫 tn:o1、tn:o2…) */
  function valuesOf(ctx, n, ids) {
    const by = new Map(Object.values(ctx.plots || {}).map(p => [p?.title, p]));
    return ids.map(id => { const d = by.get(`tn:${id}`)?.data; return Array.isArray(d) ? Array.from({ length: n }, (_, i) => num(d[i]?.value)) : null; });
  }

  /**
   * 選了開始日：第 from 根之前照樣執行程式（指標和變數要先累積），但下的單在成交之前就丟掉，部位一直是空的。
   * 等於在程式裡每個下單都加上「時間 >= 開始日」。_executeIterations 是 PineTS 一根一根跑的地方，換新版時測試會檢查還在不在。
   */
  function startTradingAt(pt, from) {
    const step = pt._executeIterations.bind(pt);
    pt._executeIterations = async (ctx, fn, a, b) => {
      const cut = Math.min(Math.max(a, from), b);
      if (cut > a) await step(ctx, async c => { const r = await fn(c); if (c.strategy) c.strategy.pending_orders.length = 0; return r; }, a, cut);
      if (b > cut) await step(ctx, fn, cut, b);
    };
  }

  async function runStock(ind, s, job) {
    if (job.twCost) ind.prop.commission_value = s.pct;   // 每一檔的證交稅不同
    const p = provider(s, job.days);
    const pt = new Lib.PineTS(p.source, p.id, 'D');
    pt.setMaxLoops(LOOPS);
    pt.setFillsOnTickGrid(false);          // 開放資料的價格本來就是真的成交價，不用再湊到升降單位
    if (s.from > 0) startTradingAt(pt, s.from);
    if (job.signal) pt.setAlertMode('all');
    const ctx = await pt.run(ind);
    const st = ctx.strategy, row = { c: s.code, n: p.bars.length };
    if (job.signal) row.a = signals(ctx, p.bars.length);
    if (st) {
      row.cap = num(st.initial_capital);
      row.t = st.closedtrades.slice(0, 5000).map(t => [t.entry_bar_index, num(t.entry_price), t.exit_bar_index, num(t.exit_price), num(t.size), num(t.commission) ?? 0,
        short(t.entry_comment || t.entry_id, 40), short(t.exit_comment || t.exit_id, 60)]);
      row.o = st.opentrades.slice(0, 1000).map(t => [t.entry_bar_index, num(t.entry_price), num(t.size), num(t.commission) ?? 0, short(t.entry_comment || t.entry_id, 40)]);
      row.pos = num(st.position_size);
      row.p = st.pending_orders.filter(o => o.category !== 'exit' && o.status === 'pending' && o.direction > 0).slice(0, 5)
        .map(o => [o.type, num(o.limit), num(o.stop), short(o.comment || o.id, 40)]);
    }
    if (job.values) row.v = valuesOf(ctx, p.bars.length, job.values);
    if (job.plots) row.plots = plotsOf(ctx, p.bars.length);
    if (ctx.warnings?.length) row.w = [...new Set(ctx.warnings.map(w => short(w?.message, 200)))].slice(0, 5);
    return row;
  }

  /** 最後一根 K 棒上，哪些 alertcondition() 成立 */
  const signals = (ctx, n) => [...new Set((ctx.alerts || []).filter(a => a?.type === 'alertcondition' && a.bar_index === n - 1).map(a => short(a.title || a.message, 40)))].slice(0, 5);

  // ---------------------------------------------------------------- 畫在 K 線圖上的指標 (job.chart)

  /** 線圖上的每一根 K 棒。s.tf 是線圖的週期，day 是日線（程式要拿別的週期時用） */
  function chartProvider(s) {
    const { id, mine, info } = symbolOf(s), make = d => d.t0.map((t, i) => ({ open: d.o[i], high: d.h[i], low: d.l[i], close: d.c[i], volume: d.v[i], openTime: t, closeTime: d.t1[i] }));
    const bars = make(s.bars), day = s.day ? make(s.day) : bars;
    return { id, bars, source: {
      configure() {},
      async getMarketData(ticker, tf) {
        if (!mine(ticker)) throw new Error(`NO_SYMBOL ${short(ticker, 40)}`);
        const f = String(tf || s.tf).toUpperCase().replace(/^1(?=[DWM]$)/, '');
        if (f === s.tf) return bars.slice();
        if (f === 'D') return day.slice();
        if (/^\d*[WM]$/.test(f)) return Lib.aggregateCandles(day, f, 'D');
        throw new Error(`NO_TIMEFRAME ${short(f, 10)}`);
      },
      getSymbolInfo: info,
    } };
  }

  const PALETTE = 400, SHAPES = 12, MARKS = 3000;
  const color = v => (typeof v === 'string' && v ? v.slice(0, 40) : null);
  const unseen = o => Boolean(o.display) && !/all|pane/.test(o.display);
  const list = v => (Array.isArray(v) ? v : []);
  /** 每一根的顏色：整條同色只送一個，不然送色票加編號。-1 是不畫 */
  function colorsOf(data, n, get) {
    const pal = [], at = new Map(), ci = new Array(n).fill(-1);
    for (let i = 0; i < Math.min(n, data.length); i++) {
      const c = color(get(data[i])); if (c === null) continue;
      if (!at.has(c)) { if (pal.length < PALETTE) { at.set(c, pal.length); pal.push(c); } else at.set(c, PALETTE - 1); }
      ci[i] = at.get(c);
    }
    return { pal, ci: pal.length === 1 && !ci.includes(-1) ? null : ci };
  }
  /** 程式畫的東西，換成單純的數字和文字 */
  function drawn(ctx, n) {
    const over = Boolean((ctx.strategy?.config ?? ctx.indicator)?.overlay), row = { over, plots: [], marks: [], fills: [], bgs: [], bar: null, other: 0 }, ids = new Map();
    for (const [key, p] of Object.entries(ctx.plots || {})) {
      const data = list(p?.data), o = p?.options || {}, style = String(o.style || 'line').replace(/^style_/, ''), title = short(p?.title || '', 40), on = over || Boolean(o.force_overlay);
      if (key.startsWith('__')) { if (data.some(d => (Array.isArray(d?.value) ? d.value.length : d?.value))) row.other++; continue; }
      if (unseen(o) && !(LINE_STYLES.includes(style) || style === 'steplinebr')) continue;      // 設成不顯示；線還要留著給 fill() 用
      const values = f => { const out = new Array(n).fill(null); for (let i = 0; i < Math.min(n, data.length); i++) out[i] = f(data[i]); return out; };
      const from = o.show_last > 0 ? n - o.show_last : 0;
      if (style === 'fill') {
        if (o.gradient) { row.fills.push({ a: o.plot1, b: o.plot2, ...colorsOf(data, n, d => d?.options?.top_color) }); continue; }
        row.fills.push({ a: o.plot1, b: o.plot2, ...colorsOf(data, n, d => d?.options?.color) });
      } else if (style === 'background') row.bgs.push({ over: on, off: num(o.offset) ?? 0, ...colorsOf(data, n, d => d?.options?.color) });
      else if (style === 'barcolor') row.bar = colorsOf(data, n, d => d?.options?.color);
      else if (style === 'shape' || style === 'char') {
        const items = [];
        for (let i = Math.max(0, from); i < Math.min(n, data.length); i++) {
          const d = data[i], q = d?.options, v = d?.value; if (!q) continue;
          const abs = q.location === 'Absolute';
          if (abs ? num(v) === null : !v || Number.isNaN(v)) continue;
          items.push([i + (num(q.offset) ?? 0), short(style === 'char' ? q.char || '•' : q.shape || 'shape_xcross', 24), short(q.location || 'AboveBar', 12), color(q.color), short(q.text, 24), abs ? v : null]);
        }
        if (row.marks.length < SHAPES) row.marks.push({ title, over: on, items: items.slice(-MARKS) }); else row.other++;
      } else if (LINE_STYLES.includes(style) || style === 'steplinebr') {
        const v = values(d => num(d?.value));
        if (row.plots.length >= 40) { row.other++; continue; }
        for (let i = 0; i < from; i++) v[i] = null;
        ids.set(p._plotKey ?? key, row.plots.length);
        row.plots.push({ title, style, over: on, w: num(o.linewidth) ?? 1, base: num(o.histbase) ?? 0, off: num(o.offset) ?? 0, dash: short(o.linestyle, 20), hide: unseen(o), v, ...colorsOf(data, n, d => d?.options?.color) });
      } else if (data.length) row.other++;
    }
    row.fills = row.fills.map(f => ({ ...f, a: ids.get(f.a) ?? -1, b: ids.get(f.b) ?? -1 })).filter(f => f.a >= 0 && f.b >= 0).slice(0, 12);
    return row;
  }
  const META = ['id', 'name', 'type', 'defval', 'varId', 'title', 'tooltip', 'group', 'options', 'minval', 'maxval', 'step'];
  const plain = v => (Array.isArray(v) ? v.slice(0, 60).map(plain) : ['number', 'boolean'].includes(typeof v) ? v : v === undefined || v === null ? null : short(v, 300));

  async function runChart(ind, s) {
    const p = chartProvider(s), pt = new Lib.PineTS(p.source, p.id, s.tf);
    pt.setMaxLoops(LOOPS);
    const ctx = await pt.run(ind), info = ctx.indicator || {};
    return { c: s.code, n: p.bars.length, title: short(info.shorttitle || info.title, 40), ...drawn(ctx, p.bars.length), w: [...new Set(list(ctx.warnings).map(w => short(w?.message, 200)))].slice(0, 5) };
  }

  const describe = e => ({ message: short(e?.message ?? e, 500), name: short(e?.name, 40), method: short(e?.method, 60) });

  // 程式裡寫到、但 PineTS 沒有的函式（例如 ta.nosuch），先找出來，不然要跑到那一行才會知道
  async function missingNames(names, ind, s, job) {
    if (!names?.length) return [];
    const p = job.chart ? chartProvider(s) : provider(s, job.days);
    const ctx = new Lib.PineTS(p.source, p.id, 'D');
    ctx.setMaxLoops(LOOPS);
    const probe = await ctx.run(new Lib.Indicator('//@version=6\nindicator("probe")\nplot(close)'));
    return names.filter(name => {
      let o = probe.pine;
      for (const part of String(name).split('.')) {
        if (typeof o === 'function' && !(part in o)) { try { o = o(); } catch { return false; } }
        if (o === null || o === undefined || (typeof o !== 'object' && typeof o !== 'function')) return true;
        if (!(part in o) && !(`__${part}` in o)) return true;
        o = o[part];
      }
      return false;
    }).slice(0, 5);
  }

  async function handle(port, job) {
    const send = o => post.call(port, stringify(o));
    try {
      const ind = new Lib.Indicator(String(job.source), job.inputs || {});
      let missing;
      try { missing = await missingNames(job.names, ind, job.stocks[0], job); } catch { missing = []; }
      if (missing.length) { send({ id: job.id, k: 'fail', missing }); return; }
      await ind.resolveImports(null);
      ind.prepare();
      if (job.chart) {
        const s = job.stocks[0], inputs = ind.getInputsMeta().slice(0, 60).map(m => Object.fromEntries(META.map(k => [k, plain(m[k])])));
        let row; try { row = await runChart(ind, s); } catch (e) { row = { c: s.code, e: describe(e) }; }
        send({ id: job.id, k: 'done', rows: [{ ...row, inputs }] });
        return;
      }
      for (const [k, v] of Object.entries(job.override || {})) ind.prop[k] = v;
      let batch = [], last = now();
      for (let i = 0; i < job.stocks.length; i++) {
        let row;
        try { row = await runStock(ind, job.stocks[i], job); } catch (e) { row = { c: job.stocks[i].code, e: describe(e) }; }
        batch.push(row);
        if (now() - last > 250 || batch.length >= 200) { send({ id: job.id, k: 'rows', rows: batch, at: i + 1 }); batch = []; last = now(); }
      }
      send({ id: job.id, k: 'done', rows: batch });
    } catch (e) { send({ id: job.id, k: 'fail', error: describe(e) }); }
  }

  self.onmessage = e => {
    const port = e.data?.port;
    if (!port) return;
    self.onmessage = null;
    lockdown();
    let chain = Promise.resolve();
    port.onmessage = m => { chain = chain.then(() => handle(port, m.data)); };
    post.call(port, stringify({ k: 'ready' }));
  };
})();
