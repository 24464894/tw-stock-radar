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
    const over = Boolean((ctx.strategy?.config ?? ctx.indicator)?.overlay), row = { over, plots: [], marks: [], fills: [], bgs: [], bar: null, other: 0, less: [] }, ids = new Map();
    for (const [key, p] of Object.entries(ctx.plots || {})) {
      const data = list(p?.data), o = p?.options || {}, style = String(o.style || 'line').replace(/^style_/, ''), title = short(p?.title || '', 40), on = over || Boolean(o.force_overlay);
      if (key.startsWith('__')) { if (!OBJECTS.test(key) && data.some(d => (Array.isArray(d?.value) ? d.value.length : d?.value))) row.other++; continue; }      // 標籤、線、框、表格在 objectsOf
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
      } else if (data.length) { row.other++; if (style === 'candle' || style === 'bar') row.less.push(`plot${style}`); }
    }
    row.fills = row.fills.map(f => ({ ...f, a: ids.get(f.a) ?? -1, b: ids.get(f.b) ?? -1 })).filter(f => f.a >= 0 && f.b >= 0).slice(0, 12);
    return row;
  }

  // 標籤、線、兩線塗色、框、折線、表格 (label、line、linefill、box、polyline、table)：PineTS 全部算完才放在 __labels__ 這些名字下面。
  // 上限跟 TradingView 一樣，外面 (indicator/objects.js) 會再檢查一次
  const OBJECTS = /^__(labels|lines|linefills|boxes|polylines|tables)(_overlay)?__$/;
  const WORDS = 600, CELLS = 600, POINTS = 4000;
  const one = v => (v && typeof v === 'object' && Array.isArray(v.data) && typeof v.get === 'function' ? v.get(0) : v);
  const val = v => num(one(v)), hue = v => { const c = one(v); return typeof c === 'string' ? c.slice(0, 40) : null; }, word = (v, n = 24) => { const t = one(v); return t === null || t === undefined || Number.isNaN(t) ? '' : short(t, n); };
  const size = v => { const t = one(v); return typeof t === 'number' ? num(t) : word(t); };
  /** 時間 (xloc.bar_time) → 第幾根 K 棒。還沒到的日子：日線算平日，週線、月線算隔幾週、幾個月 */
  function barsAt(bars, tf) {
    const t = bars.map(b => b.openTime), n = t.length, last = t[n - 1], day = 864e5, apart = n > 1 ? (last - t[0]) / (n - 1) : day;
    return v => {
      if (v === null) return null;
      if (v < t[0]) return -Math.ceil((t[0] - v) / apart);
      if (v >= last) {
        if (tf === 'W') return n - 1 + Math.floor((v - last) / day / 7);
        const a = new Date(last), z = new Date(Math.min(v, last + 3000 * day));
        if (tf === 'M') return n - 1 + (z.getUTCFullYear() - a.getUTCFullYear()) * 12 + z.getUTCMonth() - a.getUTCMonth();
        let k = n - 1; for (let q = last + day; q <= z.getTime(); q += day) if (new Date(q).getUTCDay() % 6) k++;
        return k;
      }
      let a = 0, z = n - 1; while (z - a > 1) { const m = (a + z) >> 1; if (t[m] <= v) a = m; else z = m; }
      return a;
    };
  }
  function objectsOf(ctx, bars, tf) {
    const over = Boolean(ctx.indicator?.overlay), when = barsAt(bars, tf), get = (k, most) => [`__${k}__`, `__${k}_overlay__`].flatMap(key => list(list(ctx.plots?.[key]?.data)[0]?.value)).slice(-most);
    const on = o => over || one(o.force_overlay) === true, x = (o, v) => (word(o.xloc) === 'bt' ? when(val(v)) : val(v));
    const ends = o => ({ x1: x(o, o.x1), y1: val(o.y1), x2: x(o, o.x2), y2: val(o.y2), ext: word(o.extend) });
    const face = (o, q) => ({ text: word(o[q.text || 'text'], WORDS), size: size(o[q.size]), fmt: word(o.text_formatting), mono: word(o.text_font_family) === 'monospace' });
    let points = POINTS, cells = CELLS;
    return {
      labels: get('labels', 500).map(o => ({ over: on(o), x: x(o, o.x), y: val(o.y), yloc: word(o.yloc), style: word(o.style, 40), color: hue(o.color), tc: hue(o.textcolor), h: word(o.textalign), tip: word(o.tooltip, 300), ...face(o, { size: 'size' }) })),
      lines: get('lines', 500).map(o => ({ over: on(o), ...ends(o), color: hue(o.color), style: word(o.style, 40), w: val(o.width) })),
      fills: get('linefills', 500).filter(o => o.line1 && o.line2).map(o => ({ over: on(o), a: ends(o.line1), b: ends(o.line2), color: hue(o.color) })),
      boxes: get('boxes', 500).map(o => ({ over: on(o), l: x(o, o.left), r: x(o, o.right), top: val(o.top), bot: val(o.bottom), ext: word(o.extend), bc: hue(o.border_color), bw: val(o.border_width), style: word(o.border_style, 40), bg: hue(o.bgcolor),
        color: hue(o.text_color), h: word(o.text_halign), v: word(o.text_valign), wrap: word(o.text_wrap) === 'auto', ...face(o, { size: 'text_size' }) })),
      polys: get('polylines', 100).reverse().map(o => {
        const pts = list(o.points).slice(0, points).map(p => [word(o.xloc) === 'bt' ? when(val(p.time)) : val(p.index), val(p.price)]); points -= pts.length;
        return { over: on(o), pts, curved: one(o.curved) === true, closed: one(o.closed) === true, color: hue(o.line_color), fill: hue(o.fill_color), style: word(o.line_style, 40), w: val(o.line_width) };
      }).reverse(),
      tables: get('tables', 9).map(t => ({ over: on(t), pos: word(t.position), cols: val(t.columns), rows: val(t.rows), bg: hue(t.bgcolor), fc: hue(t.frame_color), fw: val(t.frame_width), bc: hue(t.border_color), bw: val(t.border_width),
        merges: list(t.merges).slice(0, 100).map(m => [m.startCol, m.startRow, m.endCol, m.endRow]),
        cells: list(t.cells).flatMap((row, r) => list(row).flatMap((q, c) => (!q || q._merged || cells-- <= 0 ? [] : [{ c, r, color: hue(q.text_color), bg: hue(q.bgcolor), h: word(q.text_halign), v: word(q.text_valign), w: val(q.width), tall: val(q.height), tip: word(q.tooltip, 300), ...face(q, { size: 'text_size' }) }]))) })),
    };
  }
  const META = ['id', 'name', 'type', 'defval', 'varId', 'title', 'tooltip', 'group', 'options', 'minval', 'maxval', 'step'];
  const plain = v => (Array.isArray(v) ? v.slice(0, 60).map(plain) : ['number', 'boolean'].includes(typeof v) ? v : v === undefined || v === null ? null : short(v, 300));

  async function runChart(ind, s) {
    const p = chartProvider(s), pt = new Lib.PineTS(p.source, p.id, s.tf);
    pt.setMaxLoops(LOOPS);
    const ctx = await pt.run(ind), info = ctx.indicator || {};
    return { c: s.code, n: p.bars.length, title: short(info.shorttitle || info.title, 40), ...drawn(ctx, p.bars.length), draw: objectsOf(ctx, p.bars, s.tf), w: [...new Set(list(ctx.warnings).map(w => short(w?.message, 200)))].slice(0, 5) };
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
