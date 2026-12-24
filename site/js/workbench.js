// 個股頁的線圖工作台：週期、線圖類型、指標、比較、畫線、多圖、歷史回放、版面存檔、匯出。
import { segmentStarts } from './indicators.js';
import { resample, heikin } from './ta.js';
import { KChart } from './kchart.js';
import { Drawings, TOOLS, HINT, COLORS } from './drawings.js';
import { STUDIES, STUDY, PAL, UP, DOWN, fmt, cls, cleanStudies, cleanParams, DEFAULT_STUDIES } from './studies.js';
import { esc } from './screener.js';
import { popover, closePopover, dialog, askText, toast, download, downloadCSV } from './ui.js';
import * as userdata from './userdata.js';
import * as longHistory from './longHistory.js';
import { askLong } from './longDialog.js';

const STORE = 'tw-stock-radar.workbench';
const TF = [['D', '日'], ['W', '週'], ['M', '月']];
const TYPES = [['candle', 'K 線'], ['hollow', '空心 K 線'], ['heikin', '平均 K 線'], ['bar', '美國線'], ['line', '收盤線'], ['area', '面積圖'], ['baseline', '基準線']];
const SCALES = [['linear', '一般座標'], ['log', '對數座標'], ['pct', '漲跌幅 %']];
const GRIDS = [['1', '單圖', 1], ['2h', '左右兩圖', 2], ['2v', '上下兩圖', 2], ['4', '四圖', 4]];
const CODE = /^[0-9A-Z]{1,8}$/, SPECIAL = /^@(TAIEX|EW|IND)$/;
const pick = (list, v) => (list.some(x => x[0] === v) ? v : list[0][0]);
const has = v => v !== null && v !== undefined;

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
  return { grid, cells, type: pick(TYPES, s.type), scale: pick(SCALES, s.scale), studies: cleanStudies(s.studies),
    compare: (Array.isArray(s.compare) ? s.compare : []).filter(c => CODE.test(c) || SPECIAL.test(c)).slice(0, 5) };
}

// 把日 K 整理成指標需要的樣子
export function makeContext(doc, tf, upto = null, exdiv = []) {
  let day = doc.bars, sub = doc;
  if (upto) {
    const cut = k => (doc[k] || []).filter(r => r[0] <= upto);
    day = cut('bars');
    sub = { ...doc, insti: cut('insti'), margin: cut('margin'), sbl: cut('sbl'), holders: cut('holders') };
  }
  const dayseg = segmentStarts(day), bars = resample(day, tf, dayseg);
  const times = bars.map(b => b[0]);
  const seg = tf === 'D' ? dayseg : [...new Set(dayseg.map(i => times.findIndex(t => t >= day[i][0])))];
  const col = k => bars.map(b => b[k]);
  // 官方漲跌；null = 除權息或恢復交易，跟前一根不能直接比；沒有這個欄位才用收盤價相減
  const chg = bars.map((b, i) => (b.length > 6 ? b[6] : i > 0 ? b[4] - bars[i - 1][4] : null));
  return {
    doc: sub, tf, bars, times, seg, chg, exdiv, o: col(1), h: col(2), l: col(3), c: col(4), v: col(5),
    pct: i => (chg[i] !== null && bars[i][4] - chg[i] > 0 ? chg[i] / (bars[i][4] - chg[i]) * 100 : null),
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

const ICON = {
  cursor: 'M4 2l10 8-5 .6L12 16l-2 1-3-5.4L4 15z', trend: 'M3 15L15 3M3 15h.01M15 3h.01', ray: 'M3 15L16 4M3 15h.01M9 10h.01', extend: 'M1 17L17 1M6 12h.01M12 6h.01', arrow: 'M3 15L15 3M8 3h7v7',
  hline: 'M1 9h16M9 9h.01', vline: 'M9 1v16M9 9h.01', channel: 'M2 12L13 2M5 16L16 6', fib: 'M2 3h14M2 7h14M2 11h14M2 15h14M4 15L14 3', rect: 'M3 4h12v10H3z',
  range: 'M9 2v14M5 6l4-4 4 4M5 12l4 4 4-4', rr: 'M3 3h12v6H3zM3 9h12v6H3zM6 6h4', avwap: 'M3 5v8M2 13c4 0 5-5 14-6M3 5h.01', brush: 'M2 14c3-1 2-6 5-6s1 5 4 4 2-7 5-8', text: 'M4 4h10M9 4v11',
  magnet: 'M4 3v6a5 5 0 0010 0V3M4 3h3v6a2 2 0 004 0V3h3M4 6h3M11 6h3', eye: 'M1 9s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5zM9 7a2 2 0 100 4 2 2 0 000-4z', undo: 'M6 4L2 8l4 4M2 8h9a4 4 0 010 8H8', redo: 'M12 4l4 4-4 4M16 8H7a4 4 0 000 8h3', trash: 'M3 5h12M7 5V3h4v2M5 5l1 11h6l1-11',
};
const icon = k => `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="${ICON[k]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export class Workbench {
  /**
   * els: { toolbar, rail, area }；ctx: { load(code), byCode, exdiv(code), market(), alertLines(code), onActive(code, doc), onAlert(code, price), pickSymbol }
   */
  constructor(els, ctx) {
    Object.assign(this, els, { ctx });
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { /* 壞掉就用預設 */ }
    if (!saved) {   // 舊版只記了開哪些指標
      try {
        const old = JSON.parse(localStorage.getItem('tw-stock-radar.indicators') || 'null');
        if (Array.isArray(old)) saved = { studies: old.filter(k => STUDY[k]).map(key => ({ key, p: {} })) };
      } catch { /* 同上 */ }
    }
    this.s = cleanLayout(saved);
    this.active = 0; this.cells = []; this.replay = null; this.cache = new Map();
    this.buildRail(); this.buildToolbar(); this.buildGrid();
    this.toolbar.addEventListener('click', e => this.onToolbar(e));
    this.toolbar.addEventListener('change', e => this.onToolbar(e));
    document.addEventListener('keydown', e => {
      if (!this.area.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
      const d = this.cells[this.active]?.draw;
      if (d?.key(e)) { e.preventDefault(); this.syncRail(); this.cells[this.active].chart.draw(); }
    });
    userdata.onChange(kind => { if (kind === 'drawings') for (const c of this.cells) c.reloadDrawings(); });
  }

  save() { try { localStorage.setItem(STORE, JSON.stringify(this.s)); } catch { /* 無痕模式 */ } }
  cell() { return this.cells[this.active]; }

  // ---------- 外框 ----------
  buildGrid() {
    for (const c of this.cells) c.destroy();
    const n = GRIDS.find(g => g[0] === this.s.grid)[2];
    this.area.className = `chart-area grid-${this.s.grid}`;
    this.area.innerHTML = '';
    this.active = Math.min(this.active, n - 1);
    this.cells = Array.from({ length: n }, (_, i) => new Cell(this, i));
    this.markActive();
  }
  markActive() { this.cells.forEach((c, i) => c.el.classList.toggle('active', this.cells.length > 1 && i === this.active)); }
  setActive(i, notify = true) {
    if (i === this.active) return;
    const tool = this.cell()?.draw.tool;
    this.cell()?.draw.setTool('cursor');
    this.active = i; this.markActive(); this.syncToolbar(); this.syncRail();
    if (tool && tool !== 'cursor') this.cell().draw.setTool(tool);
    const c = this.cell();
    if (notify && c.doc) this.ctx.onActive(c.code, c.doc);
  }

  /** 換股票：換目前選中的那一格；其他空的格子補上自選清單的股票 */
  async open(code, others = []) {
    const c = this.cell();
    if (this.replay && c.code !== code) this.stopReplay(false);
    this.s.cells[this.active].code = code;
    let k = 0;
    this.cells.forEach((x, i) => {
      if (i === this.active || this.s.cells[i].code) return;
      while (others[k] === code) k++;
      this.s.cells[i].code = others[k++] || code;
    });
    this.save();
    this.cells.forEach((x, i) => { if (i !== this.active && x.code !== this.s.cells[i].code) x.load(this.s.cells[i].code).catch(() => {}); });
    await c.load(code);
    return c.doc;
  }
  render(opts) { for (const c of this.cells) c.render(opts); this.syncToolbar(); }
  refresh() { this.render({ keepView: true }); }

  // ---------- 上方工具列 ----------
  buildToolbar() {
    this.toolbar.innerHTML = `
      <div class="seg" role="group" aria-label="週期">${TF.map(([k, t]) => `<button data-hook="tf-${k}" data-tf="${k}" title="${t}線">${t}</button>`).join('')}</div>
      <select data-hook="chart-type" data-k="type" aria-label="線圖類型">${TYPES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <button class="tb" data-act="studies" data-hook="open-studies"><b>＋</b> 指標 <i id="study-n"></i></button>
      <button class="tb" data-act="compare" data-hook="open-compare" title="跟其他股票或大盤比漲跌幅">比較 <i id="cmp-n"></i></button>
      <select data-hook="chart-scale" data-k="scale" aria-label="價格座標">${SCALES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <button class="tb" data-act="alert" data-hook="open-alert" title="股價碰到某個價位時提醒">＋ 警示</button>
      <button class="tb" data-act="replay" data-hook="toggle-replay" title="從過去某一天開始，一根一根往後看">回放</button>
      <button class="tb" data-act="long" data-hook="toggle-long" title="補上多年的 K 線、三大法人和融資融券">完整歷史</button>
      <span class="spacer"></span>
      <select data-hook="chart-grid" data-k="grid" aria-label="圖表數量">${GRIDS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <button class="tb" data-act="layouts" data-hook="open-layouts">版面</button>
      <button class="tb" data-act="more" data-hook="open-export" aria-label="更多">匯出</button>`;
    this.syncToolbar();
    longHistory.isOn().then(() => this.syncToolbar());
  }
  syncToolbar() {
    const tf = this.s.cells[this.active].tf;
    this.toolbar.querySelectorAll('[data-tf]').forEach(b => b.classList.toggle('active', b.dataset.tf === tf));
    for (const k of ['type', 'grid']) this.toolbar.querySelector(`[data-k=${k}]`).value = this.s[k];
    const sc = this.toolbar.querySelector('[data-k=scale]');
    sc.value = this.s.compare.length ? 'pct' : this.s.scale;
    sc.disabled = this.s.compare.length > 0; sc.title = sc.disabled ? '比較時固定用漲跌幅座標' : '';
    this.toolbar.querySelector('#study-n').textContent = this.s.studies.length || '';
    this.toolbar.querySelector('#cmp-n').textContent = this.s.compare.length || '';
    this.toolbar.querySelector('[data-act=replay]').classList.toggle('on', Boolean(this.replay));
    longHistory.isOn().then(v => { const b = this.toolbar.querySelector('[data-act=long]'); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  }
  // ---------- 完整歷史 ----------
  async toggleLong() {
    if (await longHistory.isOn()) { await longHistory.setOn(false); toast('已關閉完整歷史'); } else {
      if (!await askLong()) return;
    }
    this.stopReplay(false); this.cache.clear(); this.syncToolbar();
    await Promise.allSettled(this.cells.filter(c => c.code).map(c => c.load(c.code)));
    const c = this.cell(); if (c.doc) this.ctx.onActive(c.code, c.doc);
  }
  onToolbar(e) {
    const b = e.target.closest('button'), k = e.target.dataset?.k;
    if (e.type === 'change' && k) {
      this.s[k] = e.target.value; this.save();
      if (k === 'grid') { this.s = cleanLayout(this.s); this.save(); this.stopReplay(false); this.buildGrid(); this.open(this.s.cells[this.active].code || this.ctx.current(), this.ctx.others()); this.syncToolbar(); } else this.refresh();
      return;
    }
    if (e.type !== 'click' || !b) return;
    if (b.dataset.tf) { this.s.cells[this.active].tf = b.dataset.tf; this.save(); this.cell().render(); this.syncToolbar(); return; }
    const act = b.dataset.act;
    if (act === 'studies') this.studyMenu(b);
    if (act === 'compare') this.compareMenu(b);
    if (act === 'layouts') this.layoutMenu(b);
    if (act === 'more') this.moreMenu(b);
    if (act === 'replay') { if (this.replay) this.stopReplay(); else this.startReplay(); }
    if (act === 'long') this.toggleLong();
    if (act === 'alert') this.ctx.onAlert(this.cell().code, null);
  }

  // ---------- 指標 ----------
  studyMenu(anchor) {
    const draw = el => {
      const on = new Set(this.s.studies.map(s => s.key)), groups = [...new Set(STUDIES.map(s => s.group))];
      const q = el.q || '';
      el.innerHTML = `<div class="pop-head"><input type="search" placeholder="找指標" value="${esc(q)}" aria-label="找指標"><button class="link-btn" data-reset>恢復預設</button></div>
        <div class="pop-scroll">${groups.map(g => {
          const list = STUDIES.filter(s => s.group === g && (!q || `${s.label}${s.key}${s.desc || ''}`.toLowerCase().includes(q.toLowerCase())));
          return list.length ? `<div class="pop-title">${g}</div>${list.map(s => `<div class="study ${on.has(s.key) ? 'on' : ''}">
            <button data-hook="study-${s.key}" data-s="${s.key}" aria-pressed="${on.has(s.key)}"><span class="ck">${on.has(s.key) ? '✓' : ''}</span><span><b>${s.label}</b>${s.desc ? `<small>${s.desc}</small>` : ''}</span></button>
            ${on.has(s.key) && s.params.length ? `<button class="gear" data-g="${s.key}" data-hook="study-set-${s.key}" title="設定">設定</button>` : ''}</div>`).join('')}` : '';
        }).join('') || '<p class="muted">找不到</p>'}</div>`;
      const input = el.querySelector('input');
      input.oninput = () => { el.q = input.value; draw(el); const i = el.querySelector('input'); i.focus(); i.setSelectionRange(99, 99); };
    };
    const el = popover(anchor, draw, 'wide');
    el?.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.g) { closePopover(); this.studySettings(b.dataset.g); return; }
      if ('reset' in b.dataset) this.s.studies = structuredClone(DEFAULT_STUDIES);
      else this.toggleStudy(b.dataset.s);
      const top = el.querySelector('.pop-scroll').scrollTop;
      this.save(); this.refresh(); draw(el); el.querySelector('.pop-scroll').scrollTop = top;
    });
  }
  toggleStudy(key) {
    const i = this.s.studies.findIndex(s => s.key === key);
    if (i >= 0) this.s.studies.splice(i, 1);
    else if (this.s.studies.length >= 16) toast('最多同時開 16 個指標', true);
    else this.s.studies.push({ key, p: cleanParams(key) });
  }
  async studySettings(key) {
    const st = this.s.studies.find(s => s.key === key), def = STUDY[key]; if (!st || !def.params.length) return;
    const p = cleanParams(key, st.p);
    const res = await dialog({ title: `${def.label} 設定`, extra: '<button type="button" class="btn" data-def>預設值</button>',
      body: `<div class="dlg-grid">${def.params.map(d => `<label>${d.label}${d.options
        ? `<select name="${d.k}">${d.options.map(([v, t]) => `<option value="${v}" ${v === p[d.k] ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : `<input type="number" name="${d.k}" value="${p[d.k]}" min="${d.min}" max="${d.max}" step="${d.step}">`}</label>`).join('')}</div>${def.desc ? `<p class="muted small">${def.desc}</p>` : ''}`,
      onReady: d => { d.querySelector('[data-def]').onclick = () => def.params.forEach(x => { d.querySelector(`[name=${x.k}]`).value = x.def; }); },
      collect: f => Object.fromEntries(def.params.map(d => [d.k, f.elements[d.k].value])) });
    if (!res) return;
    st.p = cleanParams(key, res); this.save(); this.refresh();
  }

  // ---------- 比較 ----------
  compareName(code) {
    if (code === '@TAIEX') return '加權指數'; if (code === '@EW') return '全市場等權';
    if (code === '@IND') return `${this.ctx.byCode.get(this.cell().code)?.industry || '同產業'} 等權`;
    return this.ctx.byCode.get(code)?.name || code;
  }
  compareMenu(anchor) {
    const draw = el => {
      el.innerHTML = `<div class="pop-head"><input data-hook="compare-find" type="search" placeholder="加一檔股票：代號或名稱" aria-label="加入比較"></div><ul class="pop-list" data-found></ul>
        <div class="pop-title">大盤與產業</div>${[['@EW', '全市場等權', '全部普通股每天漲跌幅的平均'], ['@IND', '同產業等權', '跟這檔同一個產業的平均'], ['@TAIEX', '加權指數', '2026-12-01 起']].map(([k, t, d]) => `<div class="study ${this.s.compare.includes(k) ? 'on' : ''}"><button data-hook="compare-${k}" data-c="${k}"><span class="ck">${this.s.compare.includes(k) ? '✓' : ''}</span><span><b>${t}</b><small>${d}</small></span></button></div>`).join('')}
        ${this.s.compare.some(c => c[0] !== '@') ? `<div class="pop-title">已加入</div>${this.s.compare.filter(c => c[0] !== '@').map(c => `<div class="study on"><button data-hook="compare-${c}" data-c="${c}"><span class="ck">✕</span><span><b>${esc(c)}</b> ${esc(this.compareName(c))}</span></button></div>`).join('')}` : ''}`;
      const input = el.querySelector('input'), found = el.querySelector('[data-found]');
      input.oninput = () => { found.innerHTML = input.value.trim() ? this.ctx.find(input.value).slice(0, 8).map(s => `<li><button data-hook="compare-hit" data-c="${esc(s.code)}"><b>${esc(s.code)}</b> ${esc(s.name)}</button></li>`).join('') : ''; };
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); found.querySelector('button')?.click(); } };
    };
    const el = popover(anchor, draw);
    el?.addEventListener('click', async e => {
      const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
      const i = this.s.compare.indexOf(c);
      if (i >= 0) this.s.compare.splice(i, 1);
      else if (c === this.cell().code) return;
      else if (this.s.compare.length >= 5) { toast('最多比較 5 個', true); return; } else this.s.compare.push(c);
      this.save(); draw(el);
      await this.loadCompare(); this.refresh();
    });
  }
  /** 比較對象的收盤價：Map(日期 → 值) */
  async loadCompare() {
    await Promise.all(this.s.compare.map(async code => {
      try {
        if (code[0] === '@') { this.market ||= await this.ctx.market(); return; }
        if (!this.cache.has(code)) { let d = await this.ctx.load(code); if (await longHistory.isOn()) d = await longHistory.extend(d).catch(() => d); this.cache.set(code, new Map(d.bars.map(b => [b[0], b[4]]))); }
      } catch { this.s.compare = this.s.compare.filter(c => c !== code); toast(`${code} 讀不到資料`, true); }
    }));
  }
  compareSeries(code, own) {
    if (code[0] !== '@') return this.cache.get(code);
    const m = this.market; if (!m) return null;
    if (code === '@TAIEX') return new Map((m.taiex || []).map(r => [r[0], r[4]]));
    if (code === '@EW') return new Map(m.days.map(r => [r[0], r[4]]));
    const line = m.industries[this.ctx.byCode.get(own)?.industry]?.line;
    return line ? new Map(m.days.map((r, i) => [r[0], line[i][0]])) : null;
  }

  // ---------- 版面存檔 ----------
  layoutMenu(anchor) {
    const draw = el => {
      const names = userdata.keys('layout');
      el.innerHTML = `<div class="pop-head"><input data-hook="layout-name" maxlength="30" placeholder="幫目前的版面取名字" aria-label="版面名稱"><button class="btn sm primary" data-save data-hook="layout-save">儲存</button></div>
        <p class="muted small">會記住指標與參數、線圖類型、座標、圖表數量和比較對象。${userdata.syncStatus() === 'cloud' ? '存在你的帳號。' : '存在這台裝置。'}</p>
        <ul class="pop-list">${names.map(n => `<li><button data-hook="layout-load" data-load="${esc(n)}">${esc(n)}</button><button class="x" data-del="${esc(n)}" title="刪除">✕</button></li>`).join('') || '<li class="muted small">還沒有存過</li>'}</ul>`;
      el.querySelector('input').onkeydown = e => { if (e.key === 'Enter') el.querySelector('[data-save]').click(); };
    };
    const el = popover(anchor, draw);
    el?.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if ('save' in b.dataset) {
          const name = el.querySelector('input').value.trim(); if (!name) { el.querySelector('input').focus(); return; }
          userdata.set('layout', name, this.s); toast(`已存版面「${name}」`); draw(el);
        } else if (b.dataset.del) { userdata.set('layout', b.dataset.del, null); draw(el); } else if (b.dataset.load) {
          const code = this.cell().code, next = cleanLayout(userdata.get('layout', b.dataset.load));
          if (next.grid === '1' && code) next.cells[0].code = code;       // 單圖版面套用在目前這檔
          this.s = next; this.active = 0; closePopover(); this.stopReplay(false); this.save(); this.buildGrid(); this.buildToolbar();
          await this.loadCompare(); this.ctx.go(this.s.cells[0].code || code);
        }
      } catch (err) { toast(err.message, true); }
    });
  }
  moreMenu(anchor) {
    const el = popover(anchor, x => { x.innerHTML = `<ul class="pop-list"><li><button data-m="png" data-hook="export-png">存成圖片 (PNG)</button></li><li><button data-m="csv" data-hook="export-csv">下載資料 (CSV)</button></li><li><button data-m="full">全螢幕</button></li></ul>`; });
    el?.addEventListener('click', e => {
      const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
      closePopover();
      const c = this.cell(); if (!c.x) return;
      if (m === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else this.area.closest('.chart-view').requestFullscreen?.(); return; }
      const name = `${c.code}_${c.x.times[c.x.times.length - 1]}`;
      if (m === 'png') c.chart.toImage(`${c.doc.name} ${c.code}  ${TF.find(t => t[0] === c.tf)[1]}線  ${c.x.times[c.x.times.length - 1]}`).toBlob(b => download(`${name}.png`, b));
      if (m === 'csv') downloadCSV(`${name}.csv`, c.csv());
    });
  }

  // ---------- 歷史回放 ----------
  async startReplay() {
    const c = this.cell(); if (!c.doc) return;
    const days = c.doc.bars.map(b => b[0]); if (days.length < 10) { toast('資料太少，還不能回放', true); return; }
    this.replay = { i: Math.max(5, Math.floor(days.length * 0.6)), days, timer: null };
    this.bar = document.createElement('div'); this.bar.className = 'replay-bar';
    this.bar.innerHTML = `<b>回放</b><button data-hook="replay-prev" data-r="-1" title="上一根">‹</button><button data-hook="replay-play" data-r="play" title="自動播放">▶</button><button data-hook="replay-next" data-r="1" title="下一根">›</button>
      <input type="range" min="5" max="${days.length - 1}" value="${this.replay.i}" aria-label="回放日期"><span data-date data-hook="replay-date"></span>
      <select data-speed aria-label="速度"><option value="900">慢</option><option value="450" selected>中</option><option value="160">快</option></select><button data-r="stop" data-hook="replay-stop">結束</button>`;
    this.area.appendChild(this.bar);
    this.bar.addEventListener('click', e => {
      const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return;
      if (r === 'stop') this.stopReplay(); else if (r === 'play') this.playReplay(); else { this.pauseReplay(); this.seek(this.replay.i + Number(r)); }
    });
    this.bar.querySelector('input').oninput = e => { this.pauseReplay(); this.seek(+e.target.value); };
    this.bar.querySelector('[data-speed]').onchange = () => { if (this.replay.timer) { this.pauseReplay(); this.playReplay(); } };
    this.seek(this.replay.i, true);
    this.syncToolbar();
  }
  seek(i, first) {
    const r = this.replay; if (!r) return;
    r.i = Math.max(5, Math.min(r.days.length - 1, i));
    this.bar.querySelector('input').value = r.i; this.bar.querySelector('[data-date]').textContent = r.days[r.i];
    for (const c of this.cells) c.render({ keepView: !first });
    if (r.i >= r.days.length - 1) this.pauseReplay();
  }
  playReplay() {
    if (this.replay.timer) { this.pauseReplay(); return; }
    if (this.replay.i >= this.replay.days.length - 1) this.seek(5, true);
    this.replay.timer = setInterval(() => this.seek(this.replay.i + 1), +this.bar.querySelector('[data-speed]').value);
    this.bar.querySelector('[data-r=play]').textContent = '❚❚';
  }
  pauseReplay() { clearInterval(this.replay?.timer); if (this.replay) this.replay.timer = null; const b = this.bar?.querySelector('[data-r=play]'); if (b) b.textContent = '▶'; }
  stopReplay(redraw = true) {
    if (!this.replay) return;
    this.pauseReplay(); this.replay = null; this.bar?.remove(); this.bar = null;
    if (redraw) this.render(); else this.syncToolbar();
  }
  upto() { return this.replay ? this.replay.days[this.replay.i] : null; }

  // ---------- 左側畫線工具 ----------
  buildRail() {
    const btn = (attr, k, t) => `<button ${attr} title="${t}" aria-label="${t}">${icon(k)}</button>`;
    this.rail.innerHTML = `${TOOLS.map(([k, t]) => btn(`data-hook="tool-${k}" data-tool="${k}"`, k, t)).join('')}<hr>
      ${btn('data-hook="draw-magnet" data-d="magnet"', 'magnet', '磁鐵：自動靠近開高低收')}${btn('data-hook="draw-hide" data-d="hide"', 'eye', '隱藏 / 顯示全部圖形')}${btn('data-hook="draw-undo" data-d="undo"', 'undo', '復原 (Ctrl+Z)')}${btn('data-hook="draw-redo" data-d="redo"', 'redo', '重做 (Ctrl+Y)')}${btn('data-hook="draw-clear" data-d="clear"', 'trash', '清除這檔的全部圖形')}`;
    this.rail.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = this.cell().draw;
      if (b.dataset.tool) {
        const t = d.tool === b.dataset.tool ? 'cursor' : b.dataset.tool;
        if (t !== 'cursor') this.cells.forEach(c => { c.draw.hidden = false; });
        d.setTool(t);
      }
      if (b.dataset.d === 'magnet') { const m = !d.magnet; this.cells.forEach(c => { c.draw.magnet = m; }); }
      if (b.dataset.d === 'hide') { const h = !d.hidden; this.cells.forEach(c => { c.draw.hidden = h; }); }
      if (b.dataset.d === 'undo') d.undo();
      if (b.dataset.d === 'redo') d.redo();
      if (b.dataset.d === 'clear' && d.shapes.length && confirm(`清除 ${this.cell().code} 的 ${d.shapes.length} 個圖形？（鎖定的會留著，可以按復原救回來）`)) d.clear();
      this.syncRail(); this.cells.forEach(c => c.chart?.draw());
    });
  }
  syncRail() {
    const c = this.cell(); if (!c) return;
    this.rail.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === c.draw.tool));
    this.rail.querySelector('[data-d=magnet]').classList.toggle('on', c.draw.magnet);
    this.rail.querySelector('[data-d=hide]').classList.toggle('on', c.draw.hidden);
    c.showHint(HINT[c.draw.tool]);
  }
  hover(from, time) { for (const c of this.cells) if (c !== from && c.chart) { c.chart.syncTime = time; c.chart.draw(); } }
}

// ---------- 一格線圖 ----------
class Cell {
  constructor(wb, i) {
    this.wb = wb; this.i = i; this.code = null; this.doc = null; this.x = null;
    this.el = document.createElement('div'); this.el.className = 'wb-cell'; this.el.dataset.hook = 'chart-cell';
    this.box = document.createElement('div'); this.box.className = 'wb-chart';
    this.el.appendChild(this.box); wb.area.appendChild(this.el);
    this.chart = new KChart(this.box, { onHover: (_, t) => wb.hover(this, t), onPaneResize: (key, h) => { const s = wb.s.studies.find(q => q.key === key); if (s) { s.h = Math.round(h); wb.save(); } } });
    this.draw = new Drawings({
      onChange: shapes => { try { this.saving = true; userdata.set('drawings', this.code, shapes.length ? { v: 1, shapes } : null); } catch (err) { toast(err.message, true); } finally { this.saving = false; } this.mark(); },
      onSelect: s => this.shapeBar(s), askText,
      onDone: msg => { if (msg) toast(msg, true); wb.syncRail(); this.chart.draw(); },
    });
    this.chart.overlay = this.draw;
    this.el.addEventListener('pointerdown', () => wb.setActive(this.i), true);
    this.chart.legendLayer.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.set) wb.studySettings(b.dataset.set);
      if (b.dataset.off) { wb.toggleStudy(b.dataset.off); wb.save(); wb.refresh(); }
      if (b.dataset.cmp) { wb.s.compare = wb.s.compare.filter(c => c !== b.dataset.cmp); wb.save(); wb.refresh(); }
    });
    this.chart.canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      const r = this.chart.canvas.getBoundingClientRect(), y = e.clientY - r.top, m = this.chart.mainPane();
      if (this.doc && m && y < m.bottom) wb.ctx.onAlert(this.code, toTick(this.chart.priceAt(y)));
    });
  }
  get tf() { return this.wb.s.cells[this.i].tf; }
  destroy() { this.chart.destroy(); this.el.remove(); }

  async load(code) {
    this.want = code;
    let doc;
    try { [doc] = await Promise.all([this.wb.ctx.load(code), this.wb.loadCompare()]); } catch (err) {
      if (this.want === code) this.note(`<b>讀取失敗</b>${esc(err.message)}`);
      throw err;
    }
    if (this.want !== code) return;       // 使用者已經切到別檔
    const fresh = this.code !== code;
    this.code = code; this.doc = doc;
    this.reloadDrawings();
    this.render({ keepView: !fresh });
    if (this === this.wb.cell()) { this.wb.syncToolbar(); this.wb.syncRail(); }
    this.loadLong(code);
  }
  /** 先畫本站的資料，完整歷史查到了再換上去 */
  async loadLong(code) {
    this.el.querySelector('.long-hint')?.remove();
    if (!await longHistory.isOn()) return;
    const doc = this.doc, hint = document.createElement('div');
    hint.className = 'draw-hint long-hint'; hint.dataset.hook = 'long-loading'; hint.textContent = '載入完整歷史…';
    this.el.appendChild(hint);
    try {
      const long = await longHistory.extend(doc);
      if (this.want !== code || this.doc !== doc) return;
      this.doc = long;
      this.render({ keepView: true });
      if (this === this.wb.cell() && !this.wb.replay) this.wb.ctx.onActive(code, long);
    } catch (err) {
      if (this.want === code) toast(`完整歷史沒載入：${err.message}。先顯示本站的資料`, true);
    } finally { hint.remove(); }
  }
  reloadDrawings() {
    if (!this.code || this.saving) return;
    this.draw.load(userdata.get('drawings', this.code)?.shapes);
    this.mark();
    this.chart.draw();
  }
  note(html) {
    this.el.querySelector('.chart-note')?.remove();
    if (html) { const d = document.createElement('div'); d.className = 'chart-note'; d.innerHTML = html; this.el.appendChild(d); }
  }
  showHint(text) {
    let h = this.el.querySelector('.draw-hint');
    if (!text) { h?.remove(); return; }
    if (!h) { h = document.createElement('div'); h.className = 'draw-hint'; this.el.appendChild(h); }
    h.textContent = `${text}　Esc 取消`;
  }

  render({ keepView = false } = {}) {
    if (!this.doc) return;
    const { wb, doc } = this, s = wb.s, multi = wb.cells.length > 1;
    const x = this.x = makeContext(doc, this.tf, wb.upto(), wb.ctx.exdiv(this.code));
    const n = x.bars.length;
    if (!n) { this.chart.setData([], []); this.note('<b>這段期間沒有資料</b>'); return; }
    const tools = k => `<span class="lg-tools">${STUDY[k].params.length ? `<button data-set="${k}" title="設定">⚙</button>` : ''}<button data-off="${k}" title="移除">✕</button></span>`;
    const main = [{ type: 'candle', style: s.type === 'heikin' ? 'candle' : s.type, bars: s.type === 'heikin' ? heikin(x.bars) : null }];
    const rows = [], panes = [], area = this.el.clientHeight || 600;
    const subs = s.studies.filter(q => STUDY[q.key].pane);
    const auto = Math.max(64, Math.min(140, Math.round(area * (subs.length > 3 ? 0.12 : subs.length > 1 ? 0.16 : 0.2))));
    const cmp = s.compare.map((code, k) => ({ code, color: PAL[k], map: wb.compareSeries(code, this.code) })).filter(c => c.map && c.code !== this.code)
      .map(c => ({ ...c, values: x.group([...c.map], g => g[g.length - 1][1]) }));
    let folded = 0;
    for (const st of s.studies) {
      // 比較時主圖已經有好幾條線，疊在 K 線上的指標先收起來，免得顏色混在一起
      if (cmp.length && !STUDY[st.key].pane && st.key !== 'vol') { folded++; continue; }
      const def = STUDY[st.key], r = def.build(x, cleanParams(st.key, st.p));
      if (!def.pane) { main.push(...r.series); if (r.legend) rows.push(i => `<div class="lg-row"><span class="lg-name">${def.label}</span>${r.legend(i)}${tools(st.key)}</div>`); continue; }
      panes.push({ key: st.key, height: st.h || auto, fixed: r.fixed, levels: r.levels, series: r.series, legend: i => `<span class="lg-name">${def.label}</span>${r.legend(i)}${tools(st.key)}` });
    }
    // 副圖太多時，主圖至少留 45%
    const sum = panes.reduce((t, p) => t + p.height, 0), room = (area - 24) * 0.55;
    if (sum > room) panes.forEach(p => { p.height = Math.max(48, p.height * room / sum); });

    for (const c of cmp) main.push({ type: 'compare', values: c.values, color: c.color, ref: c });
    for (const a of wb.ctx.alertLines(this.code)) main.push({ type: 'hline', value: a.value, color: '#d28e05', label: `警示 ${a.value}` });
    if (cmp.length) {
      rows.push(i => {
        const [from] = this.chart.visibleRange();
        const base = v => { for (let j = from; j < v.length; j++) if (has(v[j])) return v[j]; return null; };
        const p = v => { const b = base(v); return b && has(v[i]) ? (v[i] / b - 1) * 100 : null; };
        const one = (name, v, color, code) => { const q = p(v); return `<span class="lg-item"><i style="background:${color}"></i>${esc(name)}<b class="${cls(q)}">${q === null ? '—' : `${q > 0 ? '+' : ''}${fmt(q)}%`}</b>${code ? `<button data-cmp="${code}" title="移除">✕</button>` : ''}</span>`; };
        return `<div class="lg-row"><span class="lg-name">從畫面左邊起</span>${one(doc.name, x.c, '#e8edf7')}${cmp.map(c => one(wb.compareName(c.code), c.values, c.color, c.code)).join('')}</div>${folded ? `<div class="lg-row"><span class="lg-muted">比較時先收起 ${folded} 個疊圖指標</span></div>` : ''}`;
      });
    }
    const tfName = TF.find(t => t[0] === this.tf)[1], market = doc.market === 'TWSE' ? '上市' : doc.market === 'TPEx' ? '上櫃' : '';
    const sign = v => (v > 0 ? '+' : '');
    panes.unshift({ key: 'main', series: main, fmt: v => fmt(v, 2), lastTag: () => ({ value: x.c[n - 1], color: (x.chg[n - 1] ?? 0) < 0 ? DOWN : UP }),
      legend: i => {
        const b = x.bars[i], g = x.chg[i];
        return `<div class="lg-title">${esc(doc.name)}<span>${esc(doc.code)}</span><span class="pill">${tfName}線</span>${multi ? '' : `<span class="pill">${market}</span>`}${wb.replay ? '<span class="pill replay">回放中</span>' : ''}${doc.long ? '<span class="pill" title="本站沒有的日子由 FinMind 提供">資料來源 FinMind</span>' : ''}</div>
          <div class="lg-ohlc ${cls(g ?? 0)}"><span><em>開</em>${b[1]}</span><span><em>高</em>${b[2]}</span><span><em>低</em>${b[3]}</span><span data-hook="legend-close"><em>收</em>${b[4]}</span>
          <span>${g === null ? '' : `${sign(g)}${fmt(g)} (${sign(g)}${fmt(x.pct(i))}%)`}</span><span><em>量</em>${b[5].toLocaleString()} 張</span><span class="date">${esc(b[0])}</span></div>
          ${rows.map(r => r(i)).join('')}`;
      } });
    this.chart.scaleMode = cmp.length ? 'pct' : s.scale;
    this.chart.setData(x.bars, panes, { keepView });
    this.mark();
    this.note(this.tf === 'D' && n < 20 && !wb.replay ? `<b>資料累積中</b>從 ${esc(x.times[0])} 開始，目前 ${n} 根 K 線。官方開放資料每天只提供當天，K 線和指標會一天天長出來。` : null);
  }

  /** 自動測試讀的狀態 */
  mark() {
    const s = this.wb.s;
    Object.assign(this.el.dataset, { code: this.code || '', tf: this.tf, bars: this.x?.bars.length ?? 0, last: this.x?.times.at(-1) ?? '', type: s.type, scale: this.chart.scaleMode,
      studies: s.studies.map(q => q.key).join(' '), compare: s.compare.join(' '), shapes: this.draw.shapes.length });
  }

  // 選到圖形時的小工具列
  shapeBar(s) {
    this.el.querySelector('.shape-bar')?.remove();
    if (!s) return;
    const bar = document.createElement('div'); bar.className = 'shape-bar'; bar.dataset.hook = 'shape-bar';
    bar.innerHTML = `${COLORS.map(c => `<button class="sw ${c === s.c ? 'on' : ''}" data-c="${c}" style="--c:${c}" aria-label="顏色"></button>`).join('')}
      <button data-w>粗細 ${s.w}</button>${s.t === 'text' ? '<button data-a="text">改文字</button>' : ''}<button data-a="dup" data-hook="shape-dup">複製</button><button data-a="lock" data-hook="shape-lock">${s.lock ? '解除鎖定' : '鎖定'}</button>${s.lock ? '' : '<button data-hook="shape-delete" data-a="del" class="up">刪除</button>'}`;
    bar.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = this.draw;
      if (b.dataset.c) { d.color = b.dataset.c; d.update(s.id, { c: b.dataset.c }); } else if ('w' in b.dataset) { d.width = s.w % 3 + 1; d.update(s.id, { w: d.width }); } else if (b.dataset.a === 'dup') d.duplicate(); else if (b.dataset.a === 'lock') d.update(s.id, { lock: !s.lock }); else if (b.dataset.a === 'text') d.editText(); else d.remove(s.id);
      this.chart.draw();
    });
    this.el.appendChild(bar);
  }

  csv() {
    const x = this.x, last = k => { const m = new Map((this.doc[k] || []).map(r => [r[0], r])); return i => m.get(x.times[i]); };
    const day = this.tf === 'D', mg = last('margin'), ins = last('insti');
    const head = ['日期', '開盤', '最高', '最低', '收盤', '成交量(張)', '漲跌'].concat(day ? ['融資餘額(張)', '融券餘額(張)', '外資買賣超(張)', '投信買賣超(張)', '自營商買賣超(張)'] : []);
    return [head, ...x.bars.map((b, i) => [b[0], b[1], b[2], b[3], b[4], b[5], x.chg[i] === null ? null : Math.round(x.chg[i] * 100) / 100]
      .concat(day ? [mg(i)?.[1], mg(i)?.[3], ins(i)?.[1], ins(i)?.[2], ins(i)?.[3]] : [])),
    [], [this.doc.long ? '資料來源：FinMind（原始資料來自臺灣證券交易所、證券櫃檯買賣中心），限個人非商業使用。價格未還原。' : '資料來源：臺灣證券交易所、證券櫃檯買賣中心，依政府資料開放授權條款-第1版使用。價格未還原。']];
  }
}
