// 線圖工作台的計算和狀態：週期、指標、比較、版面存檔、歷史回放、匯出。畫面在 ui/workbenchView.js。
import { segmentStarts } from './indicators.js';
import { resample, heikin } from './ta.js';
import { STUDY, cleanStudies, cleanParams, DEFAULT_STUDIES } from './studies.js';
import { has } from './format.js';
import * as userdata from './userdata.js';
import { term } from './i18n.js';
import * as longHistory from './longHistory.js';
import { isPriceType, buildPrice, cleanPriceOpts } from './priceCharts.js';
import { adjust, events, ownSource, finSource } from './adjust.js';
import { isMine, cleanInputs, NEW, MAX_MINE } from './indicator/key.js';
import { buildMine } from './indicator/build.js';

const STORE = 'tw-stock-radar.workbench';
/** 線圖上這個指標現在的參數，沒開就是 null。策略頁選同一個指標時先填好 */
export function chartParams(key) {
  try { const s = JSON.parse(localStorage.getItem(STORE) || 'null')?.studies?.find(x => x?.key === key); return s ? (isMine(key) ? cleanInputs(s.p) : cleanParams(key, s.p)) : null; } catch { return null; }
}
export const TF = [['D', '日'], ['W', '週'], ['M', '月']];
/** 線圖類型：[代號, 名稱, 分類, 適合看什麼] */
const BARS = 'K 線', LINES = '線和面積', PRICE = '只看價格，不看時間';
export const TYPES = [
  ['candle', 'K 線', BARS, '每天的開高低收'], ['hollow', '空心 K 線', BARS, '收紅的畫成空心'], ['volcandle', '量能 K 線', BARS, 'K 棒越寬，成交量越大'],
  ['heikin', '平均 K 線', BARS, '把 K 線平滑過，比較容易看出趨勢'], ['bar', '美國線', BARS, '用短橫線標開盤和收盤'], ['highlow', '高低區間', BARS, '只看每天波動多大'],
  ['line', '收盤線', LINES, '只看收盤價'], ['markers', '收盤線加圓點', LINES, '看得出每一天在哪裡'], ['step', '階梯線', LINES, '看得出哪一天換了價位'],
  ['area', '面積圖', LINES, '看大方向'], ['hlc', '高低收面積', LINES, '收盤線加上當天的高低範圍'], ['baseline', '基準線', LINES, '比畫面第一天漲或跌'], ['columns', '柱狀圖', LINES, '一根一根比高低，底部不是 0 元'],
  ['renko', '磚形圖', PRICE, '濾掉小波動，看趨勢'], ['break', '新價線', PRICE, '看有沒有創新高或新低'], ['kagi', '卡吉圖', PRICE, '看漲跌的力道有沒有換邊'], ['pf', '圈叉圖', PRICE, '看支撐、壓力和突破'],
];
export const SCALES = [['linear', '一般座標'], ['log', '對數座標'], ['pct', '漲跌幅 %']];
export const GRIDS = [['1', '單圖', 1], ['2h', '左右兩圖', 2], ['2v', '上下兩圖', 2], ['4', '四圖', 4]];
/** 大盤與產業的比較對象：[代號, 名稱, 說明] */
export const INDEXES = [['@EW', '全市場等權', '全部普通股每天漲跌幅的平均'], ['@IND', '同產業等權', '跟這檔同一個產業的平均'], ['@TAIEX', '加權指數', '2026-12-01 起']];
const MAX_STUDIES = 16, MAX_COMPARE = 5;
const CODE = /^[0-9A-Z]{1,8}$/, SPECIAL = /^@(TAIEX|EW|IND)$/;
const pick = (list, v) => (list.some(x => x[0] === v) ? v : list[0][0]);

/** 線圖下方的期間按鈕：[代號, 名稱, 幾個月]。0 = 全部 */
export const SPANS = [['3m', '3 月', 3], ['6m', '6 月', 6], ['1y', '1 年', 12], ['3y', '3 年', 36], ['5y', '5 年', 60], ['10y', '10 年', 120], ['all', '全部', 0]];
/** 最近幾個月有幾根 K 棒。times 照日期排 */
export function spanBars(times, months) {
  if (!months || !times.length) return times.length;
  const [y, m, d] = times.at(-1).split('-').map(Number), from = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate();
  from.setUTCDate(Math.min(d, last));                 // 5/31 往前三個月是 2/28
  const iso = from.toISOString().slice(0, 10), i = times.findIndex(t => t > iso);
  return times.length - Math.max(0, i);
}
/** 本站缺檔的日子落在哪兩根日 K 中間：[{ i 缺口後面那一根, days }]。gaps 是整個市場都沒有存檔的日子 */
export function missingDays(bars, gaps) {
  const by = new Map();
  for (const g of gaps) {
    const i = bars.findIndex(b => b[0] >= g);
    if (i > 0 && bars[i][0] !== g) by.set(i, [...(by.get(i) || []), g]);
  }
  return [...by].map(([i, days]) => ({ i, days }));
}

/** 靠到台股的升降單位 (tick) */
export function toTick(p) {
  const t = p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5;
  return Math.round(Math.round(p / t) * t * 100) / 100;
}

export function cleanLayout(s) {
  s = s && typeof s === 'object' ? s : {};
  const grid = pick(GRIDS, s.grid), n = GRIDS.find(g => g[0] === grid)[2];
  const cells = (Array.isArray(s.cells) ? s.cells : []).slice(0, 4).map(c => ({ code: CODE.test(c?.code) ? c.code : null, tf: pick(TF, c?.tf) }));
  while (cells.length < n) cells.push({ code: null, tf: 'D' });
  const studies = cleanStudies(s.studies);
  // 除權息的記號是後來才預設打開的 (v 2)：以前存的設定補上一次，之後自己關掉就不會再出現
  if (!(s.v >= 2) && !studies.some(q => q.key === 'events') && studies.length < MAX_STUDIES) studies.push({ key: 'events', p: {} });
  return { v: 2, grid, cells, type: pick(TYPES, s.type), price: cleanPriceOpts(s.price), scale: pick(SCALES, s.scale), adj: s.adj === true, studies,
    compare: (Array.isArray(s.compare) ? s.compare : []).filter(c => CODE.test(c) || SPECIAL.test(c)).slice(0, MAX_COMPARE) };
}

// 把日 K 整理成指標需要的樣子
// marks：除權息、減資、分割的日子 (adjust.js 的 events)
export function makeContext(doc, tf, upto = null, marks = []) {
  let day = doc.bars, sub = doc;
  if (upto) {
    const cut = k => (doc[k] || []).filter(r => r[0] <= upto);
    day = cut('bars');
    sub = { ...doc, insti: cut('insti'), margin: cut('margin'), sbl: cut('sbl'), holders: cut('holders') };
  }
  const dayseg = segmentStarts(day), bars = resample(day, tf, dayseg);
  const times = bars.map(b => b[0]), n = bars.length;
  const seg = tf === 'D' ? dayseg : [...new Set(dayseg.map(i => times.findIndex(t => t >= day[i][0])))];
  const col = k => bars.map(b => b[k]);
  // 官方漲跌；null = 除權息或恢復交易，跟前一根不能直接比；沒有這個欄位才用收盤價相減
  const chg = bars.map((b, i) => (b.length > 6 ? b[6] : i > 0 ? b[4] - bars[i - 1][4] : null));
  return {
    doc: sub, tf, bars, day, times, seg, chg, o: col(1), h: col(2), l: col(3), c: col(4), v: col(5),
    pct: i => (chg[i] !== null && bars[i][4] - chg[i] > 0 ? chg[i] / (bars[i][4] - chg[i]) * 100 : null),
    // 週線、月線：記在那一天所在的那根；還原價沒有畫的那段就不記
    events: marks.filter(e => n && e.date >= day[0][0] && e.date <= times[n - 1]).map(e => ({ ...e, i: times.findIndex(t => t >= e.date) })),
    group(rows, fn) {                       // rows 照日期排序，分到每一根 K 棒的期間
      let k = 0;
      return times.map((t, i) => {
        const from = i ? times[i - 1] : '', got = [];
        while (k < rows.length && rows[k][0] <= t) { if (rows[k][0] > from) got.push(rows[k]); k++; }
        return got.length ? fn(got) : null;
      });
    },
  };
}

/**
 * 一檔股票要畫的價格。on 是有沒有打開「還原股價」，fin 是 FinMind 查來的除權息（沒有就是 null），refs 是本站自己存的。
 * 回傳 { doc 要畫的資料, adj 還原的結果 (adjust.js)，沒打開是 null, marks 給 makeContext 的記號 }
 */
export function prices(doc, { on, fin, refs, upto = null }) {
  const sources = [finSource(fin), ownSource(refs, doc.code, doc.market)], adj = on ? adjust(doc, sources, upto) : null;
  return { doc: adj ? adj.doc : doc, adj, marks: events(doc.bars, sources) };
}

/** 線圖類型不看時間的話，把 K 棒換成磚塊、線段或 X、O 欄，其他照舊。raw 是原本的 K 棒 */
export function chartContext(raw, type, price, whole) {
  if (!isPriceType(type)) return raw;
  const p = buildPrice(raw, type, price[type], whole), { bars } = p, col = k => bars.map(b => b[k]), chg = bars.map(b => b[4] - b[1]);
  return { ...raw, ...p, raw, byPrice: true, times: col(0), o: col(1), h: col(2), l: col(3), c: col(4), v: col(5), chg, pct: i => chg[i] / bars[i][1] * 100 };
}

/** 主圖的價格線。平均 K 線要另外算一份 */
export const priceSeries = (x, type, paint = null) => ({ type: 'candle', style: type === 'heikin' ? 'candle' : type, bars: type === 'heikin' ? heikin(x.bars) : null, cols: x.cols, level: x.box?.level, colors: paint });

// 磚形圖和新價線每一格都有起點和終點，只看價格的指標還算得出來；量和籌碼分不到每一格。
// 卡吉圖、圈叉圖一格的長短差很多，套指標沒有意義，全部收起來。
const PRICE_GROUPS = ['趨勢', '動能', '波動'];
/** 這種線圖能不能用這個指標 */
export const canStudy = (type, key) => !isPriceType(type) || (!isMine(key) && ['renko', 'break'].includes(type) && PRICE_GROUPS.includes(STUDY[key].group));
/** 這種線圖能不能用這個畫線工具、能不能比較 */
export const canDraw = (type, tool) => !(isPriceType(type) && tool === 'avwap');
export const canCompare = type => !isPriceType(type);

/**
 * 開著的指標 → { overlays 疊在主圖上, panes 副圖, folded 比較時收起幾個, unfit 這種線圖用不到的, paint 每根 K 棒的顏色 }。legend(i) 回傳第 i 根的說明（見 studies.js）。
 * live：自己寫的指標在哪裡算 (indicator/live.js)
 */
export function buildStudies(x, studies, comparing, type = 'candle', live = null) {
  const overlays = [], panes = [], unfit = [];
  let folded = 0, paint = null;
  for (const st of studies) {
    if (!canStudy(type, st.key)) { unfit.push(STUDY[st.key]?.label ?? st.name); continue; }
    if (isMine(st.key)) {
      if (!live) continue;
      const m = buildMine(st.off ? { status: 'off', name: st.name } : live.get(st, x), st, x), tag = { key: st.key, label: m.label, mine: m.status, off: st.off, height: st.h, hasParams: m.hasParams };
      if (comparing && m.over.length) folded++;
      else if (m.over.length || !m.own) overlays.push({ ...tag, series: m.over, legend: m.overLegend, tools: !m.own });
      if (m.own) panes.push({ ...tag, series: m.own, legend: m.ownLegend, tools: true });
      if (!comparing) paint = m.bar || paint;
      continue;
    }
    // 比較時主圖已經有好幾條線，疊在 K 線上的指標先收起來，免得顏色混在一起
    if (comparing && !STUDY[st.key].pane && st.key !== 'vol') { folded++; continue; }
    const def = STUDY[st.key], r = def.build(x, cleanParams(st.key, st.p));
    (def.pane ? panes : overlays).push({ ...r, key: st.key, label: def.label, height: st.h, hasParams: def.params.length > 0 });
  }
  return { overlays, panes, folded, unfit, paint };
}

/** 從第 from 根（往後第一個有值的）到第 i 根漲跌幾 % */
export function changeFrom(values, from, i) {
  let base = null;
  for (let j = from; j < values.length; j++) if (has(values[j])) { base = values[j]; break; }
  return base && has(values[i]) ? (values[i] / base - 1) * 100 : null;
}

/** 下載 CSV 的內容。doc 只能是本站自己的資料（合併過多年歷史的要用 doc.own），FinMind 不准網站提供它的原始資料下載 */
// x 是線圖上的樣子：打開「還原股價」時，下載的也是還原價
export function csvRows(doc, x, tf, adj = null) {
  const last = k => { const m = new Map((doc[k] || []).map(r => [r[0], r])); return i => m.get(x.times[i]); };
  const day = tf === 'D', mg = last('margin'), ins = last('insti');
  const head = ['日期', '開盤', '最高', '最低', '收盤', '成交量(張)', '漲跌'].concat(day ? ['融資餘額(張)', '融券餘額(張)', '外資買賣超(張)', '投信買賣超(張)', '自營商買賣超(張)'] : []);
  return [head, ...x.bars.map((b, i) => [b[0], b[1], b[2], b[3], b[4], b[5], x.chg[i] === null ? null : Math.round(x.chg[i] * 100) / 100]
    .concat(day ? [mg(i)?.[1], mg(i)?.[3], ins(i)?.[1], ins(i)?.[2], ins(i)?.[3]] : [])),
  [], ...(adj ? [[`價格已還原除權息、減資和分割，以 ${x.times.at(-1)} 的價格為準。${adj.stop ? `${adj.start} 以前查不到參考價，沒有放進來。` : ''}`]] : [['價格未還原。']]),
  ['資料來源：臺灣證券交易所、證券櫃檯買賣中心，依政府資料開放授權條款-第1版使用。']];
}

/** 歷史回放：從過去某一天開始，一根一根往後看 */
export class Replay {
  static enough = days => days.length >= 10;
  constructor(days) { this.days = days; this.min = 5; this.max = days.length - 1; this.i = Math.max(5, Math.floor(days.length * 0.6)); this.timer = null; }
  get date() { return this.days[this.i]; }
  get playing() { return this.timer !== null; }
  get ended() { return this.i >= this.max; }
  seek(i) { this.i = Math.max(this.min, Math.min(this.max, i)); if (this.ended) this.pause(); }
  play(ms, onNext) { this.pause(); this.timer = setInterval(() => onNext(this.i + 1), ms); }
  pause() { clearInterval(this.timer); this.timer = null; }
}

/** 工作台的狀態。畫面只透過這裡的方法改它 */
export class Desk {
  /** ctx: { load(code), byCode, market(), refs() } */
  constructor(ctx) {
    this.ctx = ctx;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { /* 壞掉就用預設 */ }
    if (!saved) {   // 舊版只記了開哪些指標
      try {
        const old = JSON.parse(localStorage.getItem('tw-stock-radar.indicators') || 'null');
        if (Array.isArray(old)) saved = { studies: old.filter(k => STUDY[k]).map(key => ({ key, p: {} })) };
      } catch { /* 同上 */ }
    }
    this.s = cleanLayout(saved);
    this.active = 0; this.replay = null; this.cache = new Map();
  }
  save() { try { localStorage.setItem(STORE, JSON.stringify(this.s)); } catch { /* 無痕模式 */ } }
  get count() { return GRIDS.find(g => g[0] === this.s.grid)[2]; }
  tf(i = this.active) { return this.s.cells[i].tf; }
  setTf(tf) { this.s.cells[this.active].tf = tf; this.save(); }
  /** k: type 線圖類型、scale 座標、grid 圖表數量、adj 還原股價 */
  setOption(k, v) { this.s[k] = v; if (k === 'grid') this.s = cleanLayout(this.s); this.save(); }
  /** 磚形圖、圈叉圖這幾種的格子大小 */
  setPrice(type, opts) { this.s.price = cleanPriceOpts({ ...this.s.price, [type]: opts }); this.save(); }
  get upto() { return this.replay ? this.replay.date : null; }

  /** 目前這一格換股票；其他空的格子補上自選清單的股票 */
  assign(code, others = []) {
    this.s.cells[this.active].code = code;
    let k = 0;
    for (let i = 0; i < this.count; i++) {
      if (i === this.active || this.s.cells[i].code) continue;
      while (others[k] === code) k++;
      this.s.cells[i].code = others[k++] || code;
    }
    this.save();
  }

  // ---------- 指標 ----------
  study(key) { return this.s.studies.find(s => s.key === key); }
  /** 自己寫的指標：加進來（已經有就不動）。太多的話回傳要告訴使用者的話 */
  addMine(key, name) {
    const st = this.study(key); if (st) { delete st.off; this.save(); return ''; }
    if (this.s.studies.filter(s => isMine(s.key)).length >= MAX_MINE) return `自己寫的指標最多同時開 ${MAX_MINE} 個`;
    if (this.s.studies.length >= MAX_STUDIES) return `最多同時開 ${MAX_STUDIES} 個指標`;
    this.s.studies.push({ key, name, p: {} }); this.save(); return '';
  }
  removeStudy(key) { this.s.studies = this.s.studies.filter(s => s.key !== key); this.save(); }
  /** 先隱藏，或再顯示 */
  hideStudy(key) { const st = this.study(key); if (st) { if (st.off) delete st.off; else st.off = true; this.save(); } }
  /** 編號或名稱變了（登入後帶進帳號、改名）：跟著換。find 是 indicator/list.js 的 saved */
  follow(find) {
    let changed = false;
    for (const st of this.s.studies) {
      const m = isMine(st.key) && find(st); if (!m || m.key === NEW || (m.key === st.key && m.name === st.name)) continue;
      if (m.key !== st.key && this.study(m.key)) continue;
      st.key = m.key; st.name = m.name; changed = true;
    }
    if (changed) this.save();
  }
  /** 開或關一個指標。太多的話回傳要告訴使用者的話 */
  toggleStudy(key) {
    const i = this.s.studies.findIndex(s => s.key === key);
    if (i >= 0) this.s.studies.splice(i, 1);
    else if (this.s.studies.length >= MAX_STUDIES) return `最多同時開 ${MAX_STUDIES} 個指標`;
    else this.s.studies.push({ key, p: cleanParams(key) });
    this.save(); return '';
  }
  setStudy(key, params) { this.study(key).p = isMine(key) ? cleanInputs(params) : cleanParams(key, params); this.save(); }
  setStudyHeight(key, h) { const s = this.study(key); if (s) { s.h = Math.round(h); this.save(); } }
  resetStudies() { this.s.studies = structuredClone(DEFAULT_STUDIES); this.save(); }

  // ---------- 比較 ----------
  /** 加入或移除比較對象。own 是目前這檔。回傳要告訴使用者的話；null 代表什麼都沒變 */
  toggleCompare(code, own) {
    const i = this.s.compare.indexOf(code);
    if (i >= 0) this.s.compare.splice(i, 1);
    else if (code === own) return null;
    else if (this.s.compare.length >= MAX_COMPARE) return `最多比較 ${MAX_COMPARE} 個`;
    else this.s.compare.push(code);
    this.save(); return '';
  }
  removeCompare(code) { this.s.compare = this.s.compare.filter(c => c !== code); this.save(); }
  compareName(code, own) {
    if (code === '@TAIEX') return '加權指數'; if (code === '@EW') return '全市場等權';
    if (code === '@IND') return `${term(this.ctx.byCode.get(own)?.industry) || '同產業'} 等權`;
    return this.ctx.byCode.get(code)?.name || code;
  }
  /** 讀比較對象的收盤價。回傳讀不到的代號（已經從比較裡拿掉） */
  async loadCompare() {
    const failed = [];
    await Promise.all(this.s.compare.map(async code => {
      try {
        if (code[0] === '@') { this.market ||= await this.ctx.market(); return; }
        if (!this.cache.has(code)) { let d = await this.ctx.load(code); if (await longHistory.isOn()) d = await longHistory.extend(d).catch(() => d); this.cache.set(code, { doc: d, fin: undefined, lines: {} }); }
        const c = this.cache.get(code);
        if (this.s.adj && c.fin === undefined) { c.fin = c.doc.long ? await longHistory.getActs(code).catch(() => null) : null; c.lines = {}; }
      } catch { this.s.compare = this.s.compare.filter(c => c !== code); failed.push(code); }
    }));
    return failed;
  }
  /** Map(日期 → 值)，沒有就是 null */
  compareSeries(code, own) {
    if (code[0] !== '@') {      // 主圖還原的話，比較的那一檔也要還原，不然是拿含股利的跟不含股利的比
      const c = this.cache.get(code); if (!c) return null;
      return (c.lines[this.s.adj] ||= new Map(prices(c.doc, { on: this.s.adj, fin: c.fin, refs: this.ctx.refs?.() }).doc.bars.map(b => [b[0], b[4]])));
    }
    const m = this.market; if (!m) return null;
    if (code === '@TAIEX') return new Map((m.taiex || []).map(r => [r[0], r[4]]));
    if (code === '@EW') return new Map(m.days.map(r => [r[0], r[4]]));
    const line = m.industries[this.ctx.byCode.get(own)?.industry]?.line;
    return line ? new Map(m.days.map((r, i) => [r[0], line[i][0]])) : null;
  }

  /** 目前這格要畫的比較線：[{ code, k 第幾個, values }] */
  compareLines(own, x) {
    if (!canCompare(this.s.type)) return [];
    return this.s.compare.map((code, k) => ({ code, k, map: this.compareSeries(code, own) })).filter(c => c.map && c.code !== own)
      .map(({ code, k, map }) => ({ code, k, values: x.group([...map], g => g[g.length - 1][1]) }));
  }

  // ---------- 版面存檔 ----------
  layoutNames() { return userdata.keys('layout'); }
  saveLayout(name) { userdata.set('layout', name, this.s); }
  deleteLayout(name) { userdata.set('layout', name, null); }
  /** 換成存過的版面。單圖版面套用在目前這檔 */
  useLayout(name, code) {
    const next = cleanLayout(userdata.get('layout', name));
    if (next.grid === '1' && code) next.cells[0].code = code;
    this.s = next; this.active = 0; this.save();
  }

  // ---------- 畫線 ----------
  shapes(code) { return userdata.get('drawings', code)?.shapes; }
  saveShapes(code, shapes) { userdata.set('drawings', code, shapes.length ? { v: 1, shapes } : null); }
}
