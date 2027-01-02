// 個股頁線圖工作台的畫面：工具列、畫線工具、選單、每一格線圖。狀態和計算在 workbench.js。
import { TF, TYPES, SCALES, GRIDS, INDEXES, toTick, makeContext, chartContext, priceSeries, buildStudies, canStudy, canDraw, canCompare, changeFrom, csvRows, SPANS, spanBars, missingDays, prices, Replay, Desk } from '../workbench.js';
import { isPriceType, priceNote, cleanPriceOpts, PRICE_DEFAULTS, UNIT } from '../priceCharts.js';
import { STUDIES, STUDY, cleanParams } from '../studies.js';
import { isMine, NEW } from '../indicator/key.js';
import { mine, saved, onMine, onDraft, drafting } from '../indicator/list.js';
import { Live } from '../indicator/live.js';
import { Drawings, TOOLS, HINT, COLORS } from '../drawings.js';
import * as userdata from '../userdata.js';
import * as longHistory from '../longHistory.js';
import { PAL, UP, DOWN, TEXT, ALERT } from '../colors.js';
import { fmt } from '../format.js';
import { esc, cls, legendHtml } from './html.js';
import { KChart } from './kchart.js';
import { renderDrawings } from './drawingsView.js';
import { popover, closePopover, dialog, askText, toast, download, downloadCSV } from './widgets.js';
import { askLong, aboutLong, openLabel, finmindCredit } from './longDialog.js';
import { mineMenu, inputsDialog, IndicatorDock } from './indicatorView.js';
import { chartKeys, chartFile, sameView } from '../share.js';
import { shareDialog, chartPicture } from './shareView.js';
import { MAX, href } from '../compare.js';

const ICON = {
  cursor: 'M4 2l10 8-5 .6L12 16l-2 1-3-5.4L4 15z', trend: 'M3 15L15 3M3 15h.01M15 3h.01', ray: 'M3 15L16 4M3 15h.01M9 10h.01', extend: 'M1 17L17 1M6 12h.01M12 6h.01', arrow: 'M3 15L15 3M8 3h7v7',
  hline: 'M1 9h16M9 9h.01', vline: 'M9 1v16M9 9h.01', channel: 'M2 12L13 2M5 16L16 6', fib: 'M2 3h14M2 7h14M2 11h14M2 15h14M4 15L14 3', rect: 'M3 4h12v10H3z',
  range: 'M9 2v14M5 6l4-4 4 4M5 12l4 4 4-4', rr: 'M3 3h12v6H3zM3 9h12v6H3zM6 6h4', avwap: 'M3 5v8M2 13c4 0 5-5 14-6M3 5h.01', brush: 'M2 14c3-1 2-6 5-6s1 5 4 4 2-7 5-8', text: 'M4 4h10M9 4v11',
  magnet: 'M4 3v6a5 5 0 0010 0V3M4 3h3v6a2 2 0 004 0V3h3M4 6h3M11 6h3', eye: 'M1 9s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5zM9 7a2 2 0 100 4 2 2 0 000-4z', undo: 'M6 4L2 8l4 4M2 8h9a4 4 0 010 8H8', redo: 'M12 4l4 4-4 4M16 8H7a4 4 0 000 8h3', trash: 'M3 5h12M7 5V3h4v2M5 5l1 11h6l1-11',
};
const icon = k => `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="${ICON[k]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export class Workbench {
  /**
   * els: { toolbar, rail, area, foot, dock }；ctx: { load(code), byCode, gaps(market), refs(), market(), alertLines(code), onActive(code, doc), onLong(code, doc), onAlert(code, price), onSignal(指標), sources() 官方資料的名稱, pickSymbol }
   */
  constructor(els, ctx) {
    Object.assign(this, els, { ctx });
    this.desk = new Desk(ctx);
    this.cells = [];
    this.buildRail(); this.buildToolbar(); this.buildFoot(); this.buildGrid();
    this.toolbar.addEventListener('click', e => this.onToolbar(e));
    this.toolbar.addEventListener('change', e => this.onToolbar(e));
    document.addEventListener('keydown', e => {
      if (!this.area.offsetParent || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
      const d = this.cells[this.active]?.draw;
      if (d?.key(e)) { e.preventDefault(); this.syncRail(); this.cells[this.active].chart.draw(); }
    });
    this.writer = new IndicatorDock(this.dock, {
      added: (key, name) => { const msg = this.desk.addMine(key, name); this.refresh(); return msg; },
      gone: key => { this.desk.removeStudy(key); this.refresh(); },
      state: key => this.cell()?.live.state(key), fields: key => this.cell()?.live.fields(key) || [], settings: key => this.studySettings(key),
      alert: item => this.ctx.onSignal(item),
    });
    onDraft(() => this.redraw());
    onMine(() => { if (this.s.studies.some(s => isMine(s.key))) { this.desk.follow(saved); this.redraw(); } });
    userdata.onChange(kind => { if (kind === 'drawings') for (const c of this.cells) c.reloadDrawings(); });
  }

  // 狀態都在 desk（workbench.js）；下面兩個只是讀起來方便
  get s() { return this.desk.s; }
  get active() { return this.desk.active; }
  cell() { return this.cells[this.active]; }

  // ---------- 外框 ----------
  buildGrid() {
    for (const c of this.cells) c.destroy();
    const n = this.desk.count;
    this.area.className = `chart-area grid-${this.s.grid}`;
    this.area.innerHTML = '';
    this.desk.active = Math.min(this.active, n - 1);
    this.cells = Array.from({ length: n }, (_, i) => new Cell(this, i));
    this.markActive();
  }
  markActive() { this.cells.forEach((c, i) => c.el.classList.toggle('active', this.cells.length > 1 && i === this.active)); }
  setActive(i, notify = true) {
    if (i === this.active) return;
    const tool = this.cell()?.draw.tool;
    this.cell()?.draw.setTool('cursor');
    this.desk.active = i; this.markActive(); this.syncToolbar(); this.syncRail(); this.syncFoot();
    if (tool && tool !== 'cursor') this.cell().draw.setTool(tool);
    const c = this.cell();
    if (notify && c.doc) this.ctx.onActive(c.code, c.doc);
  }

  /** 換股票：換目前選中的那一格；其他空的格子補上自選清單的股票 */
  async open(code, others = []) {
    const c = this.cell();
    if (this.desk.replay && c.code !== code) this.stopReplay(false);
    this.desk.assign(code, others);
    this.cells.forEach((x, i) => { if (i !== this.active && x.code !== this.s.cells[i].code) x.load(this.s.cells[i].code).catch(() => {}); });
    await c.load(code);
    return c.doc;
  }
  render(opts) { for (const c of this.cells) c.render(opts); this.syncToolbar(); }
  refresh() { this.render({ keepView: true }); }
  /** 等這一輪的事情都做完再重畫一次 */
  redraw() { this.later ??= setTimeout(() => { this.later = null; this.refresh(); }); }
  /** 線圖上要畫的指標：開著的，加上正在寫、還沒存的 */
  get studies() { return [...this.s.studies, ...drafting().filter(d => !this.desk.study(d.key))]; }
  /** 打開編輯器寫指標。key 是要改的那一個，沒給就是新的 */
  write(key = null) {
    if (this.desk.study(key)?.off) this.desk.hideStudy(key);
    this.writer.open(key ? mine().find(m => m.key === key) || null : null);
  }
  /** 從網址打開 (route.js)：'mine' 打開指標選單，'new' 寫新的，不然是編號，加到線圖上 */
  arrive(id) {
    if (id === 'new') { this.write(); return; }
    if (id === 'mine') { closePopover(); this.studyMenu(this.toolbar.querySelector('[data-act=studies]')); return; }
    const put = () => { const m = mine().find(x => x.id === id); if (!m) return false; const msg = this.desk.addMine(m.key, m.name); if (msg) toast(msg, true); else toast(`已把「${m.name}」加到線圖`); this.redraw(); return true; };
    if (!put()) { const off = onMine(() => { if (put()) off(); }); }      // 帳號裡的還沒讀完
  }

  // ---------- 上方工具列 ----------
  buildToolbar() {
    this.toolbar.innerHTML = `
      <div class="seg" data-hook="chart-tf" role="group" aria-label="週期">${TF.map(([k, t]) => `<button data-hook="tf-${k}" data-tf="${k}" title="${t}線">${t}</button>`).join('')}</div>
      <select data-hook="chart-type" data-k="type" aria-label="線圖類型">${[...new Set(TYPES.map(t => t[2]))].map(g => `<optgroup label="${g}">${TYPES.filter(t => t[2] === g).map(([k, t, , d]) => `<option value="${k}" title="${d}">${t}</option>`).join('')}</optgroup>`).join('')}</select>
      <button class="tb" data-act="price" data-hook="open-price-set">設定</button>
      <button class="tb" data-act="studies" data-hook="open-studies"><b>＋</b> 指標 <i id="study-n"></i></button>
      <button class="tb write" data-act="write" data-hook="write-indicator" title="用 Pine Script 自己寫指標，直接畫在這張圖上">寫指標</button>
      <button class="tb" data-act="compare" data-hook="open-compare" title="跟其他股票或大盤比漲跌幅">比較 <i id="cmp-n"></i></button>
      <select data-hook="chart-scale" data-k="scale" aria-label="價格座標">${SCALES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <button class="tb" data-act="adj" data-hook="toggle-adj" title="把除權息、減資和分割留下的缺口接起來。以現在的價格為準，換算以前的價格">還原股價</button>
      <button class="tb" data-act="alert" data-hook="open-alert" title="股價碰到某個價位時提醒">＋ 警示</button>
      <button class="tb" data-act="replay" data-hook="toggle-replay" title="從過去某一天開始，一根一根往後看">回放</button>
      <button class="tb" data-act="long" data-hook="toggle-long" title="用你的 FinMind token 補上多年的 K 線、三大法人和融資融券">完整歷史</button>
      <span class="spacer"></span>
      <select data-hook="chart-grid" data-k="grid" aria-label="圖表數量">${GRIDS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <button class="tb" data-act="layouts" data-hook="open-layouts">版面</button>
      <button class="tb" data-act="more" data-hook="open-export" aria-label="更多">匯出</button>`;
    this.syncToolbar();
    longHistory.isOn().then(() => this.syncToolbar());
  }
  syncToolbar() {
    const tf = this.desk.tf();
    this.toolbar.querySelectorAll('[data-tf]').forEach(b => b.classList.toggle('active', b.dataset.tf === tf));
    for (const k of ['type', 'grid']) this.toolbar.querySelector(`[data-k=${k}]`).value = this.s[k];
    const type = TYPES.find(t => t[0] === this.s.type), cmpOk = canCompare(this.s.type);
    this.toolbar.querySelector('[data-k=type]').title = `${type[1]}：${type[3]}`;
    const set = this.toolbar.querySelector('[data-act=price]');
    set.hidden = !isPriceType(this.s.type); set.title = `${type[1]}設定`;
    const cmpBtn = this.toolbar.querySelector('[data-act=compare]');
    cmpBtn.disabled = !cmpOk; cmpBtn.title = cmpOk ? '跟其他股票或大盤比漲跌幅' : `${type[1]}不看時間，不能跟別檔比較`;
    const sc = this.toolbar.querySelector('[data-k=scale]');
    const comparing = cmpOk && this.s.compare.length > 0;
    sc.value = comparing ? 'pct' : this.s.scale;
    sc.disabled = comparing; sc.title = sc.disabled ? '比較時固定用漲跌幅座標' : '';
    this.toolbar.querySelector('#study-n').textContent = this.s.studies.length || '';
    this.toolbar.querySelector('#cmp-n').textContent = (cmpOk && this.s.compare.length) || '';
    const adj = this.toolbar.querySelector('[data-act=adj]'); adj.classList.toggle('on', this.s.adj); adj.setAttribute('aria-pressed', this.s.adj);
    this.toolbar.querySelector('[data-act=replay]').classList.toggle('on', Boolean(this.desk.replay));
    longHistory.isOn().then(v => { const b = this.toolbar.querySelector('[data-act=long]'); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  }
  // ---------- 下方：看多久、歷史從哪裡來 ----------
  buildFoot() {
    this.foot.innerHTML = `<div class="seg" role="group" aria-label="看多久">${SPANS.map(([k, t, n]) => `<button data-hook="span-${k}" data-span="${n}" title="${n ? `最近${t}` : '從第一天看到現在'}">${t}</button>`).join('')}</div><button type="button" class="tb share" data-a="share" data-hook="share-chart" title="把這張圖變成帶尋牛標誌的圖片，方便貼到社群">分享圖</button><p data-hook="history-note" aria-live="polite"></p>`;
    this.foot.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.span) { for (const c of this.cells) c.showSpan(Number(b.dataset.span)); return; }
      if (b.dataset.a === 'share') this.share();
      if (b.dataset.a === 'about') aboutLong().then(changed => { if (changed) this.reloadAll(); });
      if (b.dataset.a === 'change') askLong({ change: true }).then(yes => { if (yes) this.reloadAll(); });
      if (b.dataset.a === 'open') this.toggleLong();
      if (b.dataset.a === 'retry') { longHistory.retry(); this.cell().loadLong(this.cell().code); }
    });
  }
  /** 右下角說明目前這格的資料從哪天開始、由誰提供 */
  syncFoot() {
    const c = this.cell(), el = this.foot.querySelector('p'); if (!el) return;
    if (!c?.doc?.bars.length) { el.innerHTML = ''; return; }
    const { long } = c.doc, { bars } = c.shown || c.doc, from = `${esc(bars[0][0])} 起，${bars.length.toLocaleString()} 天`, btn = (a, t) => `<button class="link-btn" data-a="${a}" data-hook="long-${a}">${t}</button>`;
    el.dataset.state = long ? 'on' : c.long;
    el.dataset.days = bars.length;
    el.innerHTML = long ? `${from}。${finmindCredit()} ${btn('about', '說明')}`
      : c.long === 'loading' ? `正在向 FinMind 查多年歷史，先看本站的 ${from}`
        : c.long === 'failed' ? `<span class="warn-text">${esc(c.longError)}</span>，先看本站的 ${from} ${btn('retry', '再試一次')} ${c.needsToken ? btn('change', '換一個 token') : btn('about', '說明')}`
          : `${from} ${btn('open', openLabel())}`;
    if (c.adj?.stop && c.long !== 'loading') el.innerHTML += `<span data-hook="adj-stop">${c.adjStop()}</span>`;
  }

  // ---------- 完整歷史 ----------
  async toggleLong() {
    if (await longHistory.isOn()) { await longHistory.setOn(false); this.reloadAll('已關掉完整歷史'); } else if (await askLong()) this.reloadAll();
  }
  /** 還原股價：有在比較的話，別檔的除權息也要先查 */
  async toggleAdj() {
    this.desk.setOption('adj', !this.s.adj); this.refresh(); this.syncFoot();
    if (this.s.adj && this.s.compare.length) { await this.loadCompare(); this.refresh(); }
  }
  async reloadAll(say) {
    if (say) toast(say);
    this.stopReplay(false); this.desk.cache.clear(); this.syncToolbar();
    await Promise.allSettled(this.cells.filter(c => c.code).map(c => c.load(c.code)));
    const c = this.cell(); if (c.doc) this.ctx.onLong(c.code, c.doc);
  }
  onToolbar(e) {
    const b = e.target.closest('button'), k = e.target.dataset?.k;
    if (e.type === 'change' && k) {
      const was = isPriceType(this.s.type);
      this.desk.setOption(k, e.target.value);
      if (k === 'type' && (was || isPriceType(this.s.type))) { this.fixTool(); this.render(); return; }   // 橫軸換了，重新對齊到最右邊
      if (k === 'grid') { this.stopReplay(false); this.buildGrid(); this.open(this.s.cells[this.active].code || this.ctx.current(), this.ctx.others()); this.syncToolbar(); } else this.refresh();
      return;
    }
    if (e.type !== 'click' || !b) return;
    if (b.dataset.tf) { this.desk.setTf(b.dataset.tf); this.cell().render(); this.syncToolbar(); return; }
    const act = b.dataset.act;
    if (act === 'studies') this.studyMenu(b);
    if (act === 'write') this.write();
    if (act === 'compare') this.compareMenu(b);
    if (act === 'price') this.priceSettings();
    if (act === 'layouts') this.layoutMenu(b);
    if (act === 'more') this.moreMenu(b);
    if (act === 'replay') { if (this.desk.replay) this.stopReplay(); else this.startReplay(); }
    if (act === 'long') this.toggleLong();
    if (act === 'adj') this.toggleAdj();
    if (act === 'alert') this.ctx.onAlert(this.cell().code, null);
  }

  // ---------- 磚形圖、圈叉圖的格子 ----------
  async priceSettings() {
    const type = this.s.type; if (!isPriceType(type)) return;
    const [, name, , desc] = TYPES.find(t => t[0] === type), p = this.s.price[type], def = PRICE_DEFAULTS[type];
    const what = type === 'kagi' ? '反向多少才轉彎' : type === 'renko' ? '每塊多大' : '每格多大', num = (k, label, step) => `<label>${label}<input type="number" name="${k}" value="${p[k]}" step="${step}"></label>`;
    const res = await dialog({ title: `${name} 設定`, extra: '<button type="button" class="btn" data-def>預設值</button>',
      body: `<p class="muted small">${desc}。只看${this.desk.tf() === 'D' ? '每天' : this.desk.tf() === 'W' ? '每週' : '每月'}的收盤價，盤中碰到不算。</p><div class="dlg-grid">${def.m ? `<label>${what}<select name="m">${[['auto', '自動'], ['pct', '固定 %'], ['fix', '固定金額']].map(([v, t]) => `<option value="${v}" ${v === p.m ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${num('pct', '固定 %', 'any')}${num('fix', '固定金額（元）', 'any')}` : ''}
        ${def.rev ? num('rev', '反向幾格換欄', 1) : ''}${def.n ? num('n', '突破前幾條才反轉', 1) : ''}</div>${def.m ? '<p class="muted small">「自動」依這檔平常的波動決定，波動大的股票，格子就大。</p>' : ''}`,
      onReady: d => {
        const f = d.querySelector('form'), sync = () => { if (def.m) for (const k of ['pct', 'fix']) f.elements[k].closest('label').hidden = f.elements.m.value !== k; };
        f.addEventListener('change', sync); sync();
        d.querySelector('[data-def]').onclick = () => { for (const k of Object.keys(def)) f.elements[k].value = def[k]; sync(); };
      },
      collect: f => cleanPriceOpts({ [type]: Object.fromEntries(Object.keys(def).map(k => [k, f.elements[k].value])) })[type] });
    if (res) { this.desk.setPrice(type, res); this.render(); }
  }
  /** 換到用不到的線圖類型時，把手上的畫線工具放下 */
  fixTool() { const d = this.cell()?.draw; if (d && !canDraw(this.s.type, d.tool)) d.setTool('cursor'); this.syncRail(); }

  // ---------- 指標 ----------
  studyMenu(anchor) {
    const draw = el => {
      const typeName = TYPES.find(t => t[0] === this.s.type)[1], on = new Set(this.s.studies.map(s => s.key)), groups = [...new Set(STUDIES.map(s => s.group))];
      const q = el.q || '';
      el.innerHTML = `<div class="pop-head"><input type="search" placeholder="找指標" value="${esc(q)}" aria-label="找指標"><button class="link-btn" data-reset>恢復預設</button></div>
        <div class="pop-scroll">${mineMenu(q, on, canStudy(this.s.type, NEW), typeName)}${groups.map(g => {
          const list = STUDIES.filter(s => s.group === g && (!q || `${s.label}${s.key}${s.desc || ''}`.toLowerCase().includes(q.toLowerCase())));
          return list.length ? `<div class="pop-title">${g}</div>${list.map(s => `<div class="study ${on.has(s.key) ? 'on' : ''}">
            <button data-hook="study-${s.key}" data-s="${s.key}" aria-pressed="${on.has(s.key)}"><span class="ck">${on.has(s.key) ? '✓' : ''}</span><span><b>${s.label}</b>${canStudy(this.s.type, s.key) ? (s.desc ? `<small>${s.desc}</small>` : '') : `<small>${typeName}用不到，換回 K 線就會出現</small>`}</span></button>
            ${on.has(s.key) && s.params.length ? `<button class="gear" data-g="${s.key}" data-hook="study-set-${s.key}" title="設定">設定</button>` : ''}</div>`).join('')}` : '';
        }).join('') || '<p class="muted">找不到</p>'}</div>`;
      const input = el.querySelector('input');
      input.oninput = () => { el.q = input.value; draw(el); const i = el.querySelector('input'); i.focus(); i.setSelectionRange(99, 99); };
    };
    const el = popover(anchor, draw, 'wide');
    if (el) { const off = onMine(() => { if (!el.isConnected) off(); else if (!el.q) draw(el); }); }      // 帳號裡的比較慢讀進來
    el?.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.g) { closePopover(); this.studySettings(b.dataset.g); return; }
      if (b.dataset.edit || 'new' in b.dataset) { closePopover(); this.write(b.dataset.edit); return; }
      if ('reset' in b.dataset) this.desk.resetStudies();
      else if (b.dataset.mine) this.toggleMine(b.dataset.mine, b.dataset.name);
      else this.toggleStudy(b.dataset.s);
      const top = el.querySelector('.pop-scroll').scrollTop;
      this.refresh(); draw(el); el.querySelector('.pop-scroll').scrollTop = top;
    });
  }
  toggleMine(key, name) {
    if (this.desk.study(key)) { this.desk.removeStudy(key); return; }
    const msg = this.desk.addMine(key, name); if (msg) toast(msg, true);
  }
  toggleStudy(key) { const msg = this.desk.toggleStudy(key); if (msg) toast(msg, true); }
  async studySettings(key) {
    if (isMine(key)) {
      const st = this.desk.study(key), fields = this.cell().live.fields(key); if (!st || !fields.length) return;
      const p = await inputsDialog(st.name, fields, st.p);
      if (p) { this.desk.setStudy(key, p); this.refresh(); }
      return;
    }
    const st = this.desk.study(key), def = STUDY[key]; if (!st || !def.params.length) return;
    const p = cleanParams(key, st.p);
    const res = await dialog({ title: `${def.label} 設定`, extra: '<button type="button" class="btn" data-def>預設值</button>',
      body: `<div class="dlg-grid">${def.params.map(d => `<label>${d.label}${d.options
        ? `<select name="${d.k}">${d.options.map(([v, t]) => `<option value="${v}" ${v === p[d.k] ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : `<input type="number" name="${d.k}" value="${p[d.k]}" min="${d.min}" max="${d.max}" step="${d.step}">`}</label>`).join('')}</div>${def.desc ? `<p class="muted small">${def.desc}</p>` : ''}`,
      onReady: d => { d.querySelector('[data-def]').onclick = () => def.params.forEach(x => { d.querySelector(`[name=${x.k}]`).value = x.def; }); },
      collect: f => Object.fromEntries(def.params.map(d => [d.k, f.elements[d.k].value])) });
    if (!res) return;
    this.desk.setStudy(key, res); this.refresh();
  }

  // ---------- 比較 ----------
  compareName(code) { return this.desk.compareName(code, this.cell().code); }
  compareMenu(anchor) {
    const draw = el => {
      el.innerHTML = `<div class="pop-head"><input data-hook="compare-find" type="search" placeholder="加一檔股票：代號或名稱" aria-label="加入比較"></div><ul class="pop-list" data-found></ul>
        <div class="pop-title">大盤與產業</div>${INDEXES.map(([k, t, d]) => `<div class="study ${this.s.compare.includes(k) ? 'on' : ''}"><button data-hook="compare-${k}" data-c="${k}"><span class="ck">${this.s.compare.includes(k) ? '✓' : ''}</span><span><b>${t}</b><small>${d}</small></span></button></div>`).join('')}
        <div class="pop-title"><a href="${href([this.cell().code, ...this.s.compare.filter(c => c[0] !== '@')].slice(0, MAX))}" data-hook="compare-page">並排看估值、財報和籌碼</a></div>
        ${this.s.compare.some(c => c[0] !== '@') ? `<div class="pop-title">已加入</div>${this.s.compare.filter(c => c[0] !== '@').map(c => `<div class="study on"><button data-hook="compare-${c}" data-c="${c}"><span class="ck">✕</span><span><b>${esc(c)}</b> ${esc(this.compareName(c))}</span></button></div>`).join('')}` : ''}`;
      const input = el.querySelector('input'), found = el.querySelector('[data-found]');
      input.oninput = () => { found.innerHTML = input.value.trim() ? this.ctx.find(input.value).slice(0, 8).map(s => `<li><button data-hook="compare-hit" data-c="${esc(s.code)}"><b>${esc(s.code)}</b> ${esc(s.name)}</button></li>`).join('') : ''; };
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); found.querySelector('button')?.click(); } };
    };
    const el = popover(anchor, draw);
    el?.addEventListener('click', async e => {
      const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
      const msg = this.desk.toggleCompare(c, this.cell().code);
      if (msg === null) return; if (msg) { toast(msg, true); return; }
      draw(el);
      await this.loadCompare(); this.refresh();
    });
  }
  async loadCompare() { for (const code of await this.desk.loadCompare()) toast(`${code} 讀不到資料`, true); }

  // ---------- 版面存檔 ----------
  layoutMenu(anchor) {
    const draw = el => {
      const names = this.desk.layoutNames();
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
          this.desk.saveLayout(name); toast(`已存版面「${name}」`); draw(el);
        } else if (b.dataset.del) { this.desk.deleteLayout(b.dataset.del); draw(el); } else if (b.dataset.load) {
          const code = this.cell().code;
          this.desk.useLayout(b.dataset.load, code); closePopover(); this.stopReplay(false); this.buildGrid(); this.buildToolbar();
          await this.loadCompare(); this.ctx.go(this.s.cells[0].code || code);
        }
      } catch (err) { toast(err.message, true); }
    });
  }
  moreMenu(anchor) {
    const el = popover(anchor, x => { x.innerHTML = `<ul class="pop-list"><li><button data-m="share" data-hook="export-share">分享圖 (PNG)</button></li>${this.cell()?.doc?.long ? '<li><button data-m="png" data-hook="export-png">存成圖片，含 FinMind 歷史，只給自己看</button></li>' : ''}<li><button data-m="csv" data-hook="export-csv">下載資料 (CSV)</button></li><li><button data-m="full">全螢幕</button></li></ul>`; });
    el?.addEventListener('click', e => {
      const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
      closePopover();
      const c = this.cell(); if (!c.x) return;
      if (m === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else this.area.closest('.chart-view').requestFullscreen?.(); return; }
      if (m === 'share') { this.share(); return; }
      const last = c.raw.times.at(-1), type = TYPES.find(t => t[0] === this.s.type), name = adj => `${c.code}_${last}${adj ? '_還原' : ''}`;
      if (m === 'png') c.chart.toImage(`${c.doc.name} ${c.code}  ${TF.find(t => t[0] === c.tf)[1]}線${c.adj ? ' 還原股價' : ''}${c.x.byPrice ? ` ${type[1]} ${priceNote(type[0], this.s.price[type[0]], c.x.box)}` : ''}  ${last}${c.doc.long ? `  ${longHistory.CREDIT}` : ''}`).toBlob(b => download(`${name(c.adj)}.png`, b));
      if (m === 'csv') {      // FinMind 不准網站提供它的原始資料下載，只匯出本站自己的日子，還原也只用本站自己存的參考價
        const own = c.doc.own || c.doc, p = prices(own, { on: Boolean(c.adj), fin: null, refs: this.ctx.refs(), upto: this.desk.upto });
        downloadCSV(`${name(p.adj)}.csv`, csvRows(p.doc, makeContext(p.doc, c.tf, this.desk.upto, p.marks), c.tf, p.adj));
        if (c.doc.own) toast('只匯出本站自己的資料，FinMind 的歷史不能下載');
      }
    });
  }

  // ---------- 分享圖 ----------
  /** 這張圖要貼到社群，只能放本站自己的官方資料：另外畫一格看不見的，不動使用者正在看的圖 */
  async share() {
    const c = this.cell(); if (!c?.x?.bars.length) return;
    const own = c.doc.own || c.doc, { upto } = this.desk, open = prices(own, { on: this.s.adj, fin: null, refs: this.ctx.refs(), upto }), raw = makeContext(open.doc, c.tf, upto, open.marks);
    if (!raw.bars.length) { toast('本站自己的資料裡沒有這段期間，不能做分享圖', true); return; }
    const notes = [], start = raw.times[0], on = k => this.s.studies.some(s => s.key === k);
    if (c.doc.long) notes.push(`FinMind 的歷史只能你自己看，所以圖裡只放本站自己的資料，從 ${start} 開始。`);
    if (c.doc.long && own.market === 'TWSE' && (on('insti') || on('insticum'))) notes.push('三大法人也是 FinMind 的，不會放進去。');
    if (open.adj?.stop && !c.doc.long) notes.push(`還原股價只到 ${start}。`);
    if (this.ctx.alertLines(c.code).length) notes.push('你的警示價位不會放進去。');
    const [a, z] = c.chart.visibleRange(), at = [c.x.times[a], c.x.times[z]];      // 跟現在看的是同一段
    await shareDialog({ file: chartFile({ code: c.code, last: raw.times.at(-1), adj: this.s.adj }), note: notes.join(''), picture: size => chartPicture(size, this.shareView(c, own, raw, at)) });
  }
  shareView(c, own, raw, [first, last]) {
    const { s } = this, type = TYPES.find(t => t[0] === s.type), comparing = canCompare(s.type) ? s.compare.filter(k => k !== c.code) : [];
    // 標題寫圖上最後那一根的收盤，使用者往回捲的話就不是今天
    const i = sameView(raw.times, first, last)[1], g = raw.chg[i], plus = g > 0 ? '+' : '';
    const stage = document.createElement('div'); stage.className = 'share-stage'; stage.dataset.hook = 'share-stage';
    let p = null; const done = () => { p?.destroy(); stage.remove(); };
    return { name: own.name, code: c.code, pills: [`${TF.find(t => t[0] === c.tf)[1]}線`, ...(s.adj ? ['還原股價'] : []), ...(s.type === 'candle' ? [] : [type[1]]), ...(this.desk.replay ? ['歷史回放'] : [])],
      close: fmt(raw.c[i]), change: g === null ? '' : `${plus}${fmt(g)}（${plus}${fmt(raw.pct(i))}%）`, sign: g > 0 ? '--up' : g < 0 ? '--down' : '--text', date: raw.times[i],
      sources: this.ctx.sources(), keys: chartKeys({ market: own.market, studies: this.studies.filter(q => !q.off).map(q => q.key), exdiv: s.adj || raw.events.length > 0, compare: comparing.map(k => [k, this.ctx.byCode.get(k)?.market]) }),
      render: async (w, h, ratio) => {
        let at;
        stage.style.width = `${w}px`; stage.style.height = `${h}px`; document.body.append(stage);
        try {
          p = new Cell(this, this.active, { area: stage, share: true, ratio });
          p.code = c.code; p.doc = own; p.draw.load(this.desk.shapes(c.code)); p.draw.hidden = c.draw.hidden;
          await p.settle();
          at = sameView(p.x.times, first, last);
          p.chart.at = at[1]; p.chart.showRange(...at); p.chart.flush();
        } catch (err) { done(); throw err; }
        const { bars, mine, adj, compare } = p.el.dataset, [from, to] = [p.x.times[at[0]], p.x.times[at[1]]];
        return { chart: p.chart, done, info: { from, to, bars, mine, adj, compare, panes: p.chart.panes.map(q => q.key).join(' '), shapes: p.draw.hidden ? 0 : p.draw.shapes.length } };
      } };
  }

  // ---------- 歷史回放 ----------
  async startReplay() {
    const c = this.cell(); if (!c.doc) return;
    const days = c.doc.bars.map(b => b[0]); if (!Replay.enough(days)) { toast('資料太少，還不能回放', true); return; }
    const r = this.desk.replay = new Replay(days);
    this.bar = document.createElement('div'); this.bar.className = 'replay-bar';
    this.bar.innerHTML = `<b>回放</b><button data-hook="replay-prev" data-r="-1" title="上一根">‹</button><button data-hook="replay-play" data-r="play" title="自動播放">▶</button><button data-hook="replay-next" data-r="1" title="下一根">›</button>
      <input type="range" min="${r.min}" max="${r.max}" value="${r.i}" aria-label="回放日期"><span data-date data-hook="replay-date"></span>
      <select data-speed aria-label="速度"><option value="900">慢</option><option value="450" selected>中</option><option value="160">快</option></select><button data-r="stop" data-hook="replay-stop">結束</button>`;
    this.area.appendChild(this.bar);
    this.bar.addEventListener('click', e => {
      const act = e.target.closest('[data-r]')?.dataset.r; if (!act) return;
      if (act === 'stop') this.stopReplay(); else if (act === 'play') this.playReplay(); else { this.pauseReplay(); this.seek(r.i + Number(act)); }
    });
    this.bar.querySelector('input').oninput = e => { this.pauseReplay(); this.seek(+e.target.value); };
    this.bar.querySelector('[data-speed]').onchange = () => { if (r.playing) { this.pauseReplay(); this.playReplay(); } };
    this.seek(r.i, true);
    this.syncToolbar();
  }
  seek(i, first) {
    const r = this.desk.replay; if (!r) return;
    r.seek(i);
    this.bar.querySelector('input').value = r.i; this.bar.querySelector('[data-date]').textContent = r.date;
    for (const c of this.cells) c.render({ keepView: !first });
    this.syncPlay();
  }
  playReplay() {
    const r = this.desk.replay;
    if (r.playing) { this.pauseReplay(); return; }
    if (r.ended) this.seek(r.min, true);
    r.play(+this.bar.querySelector('[data-speed]').value, i => this.seek(i));
    this.syncPlay();
  }
  pauseReplay() { this.desk.replay?.pause(); this.syncPlay(); }
  syncPlay() { const b = this.bar?.querySelector('[data-r=play]'); if (b) b.textContent = this.desk.replay?.playing ? '❚❚' : '▶'; }
  stopReplay(redraw = true) {
    if (!this.desk.replay) return;
    this.pauseReplay(); this.desk.replay = null; this.bar?.remove(); this.bar = null;
    if (redraw) this.render(); else this.syncToolbar();
  }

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
    this.rail.querySelectorAll('[data-tool]').forEach(b => { b.classList.toggle('on', b.dataset.tool === c.draw.tool); b.disabled = !canDraw(this.s.type, b.dataset.tool); });
    this.rail.querySelector('[data-d=magnet]').classList.toggle('on', c.draw.magnet);
    this.rail.querySelector('[data-d=hide]').classList.toggle('on', c.draw.hidden);
    c.showHint(HINT[c.draw.tool]);
  }
  hover(from, time) { for (const c of this.cells) if (c !== from && c.chart) { c.chart.syncTime = time; c.chart.draw(); } }
}

/** 磚塊、線段、X 或 O 的一格：從多少到多少、花了哪些天 */
function priceLegend(type, x, i) {
  const k = x.cols[i], q = x.pct(i), cells = type === 'pf' ? `<span>${k.up ? 'X' : 'O'} ${k.hi - k.lo + 1} 格</span>` : '';
  return `<div class="lg-ohlc ${k.up ? 'up' : 'down'}">${cells}<span><em>從</em>${fmt(k.a)}</span><span data-hook="legend-close"><em>到</em>${fmt(k.z)}</span>${q ? `<span>${q > 0 ? '+' : ''}${fmt(q)}%</span>` : ''}<span class="date">${esc(k.from === k.d ? k.d : `${k.from} ～ ${k.d}`)}</span></div>`;
}

// ---------- 一格線圖 ----------
class Cell {
  /** share：分享圖用的那一格，看不見，只用本站的資料，不放個人的東西（警示價位、還沒算好的指標） */
  constructor(wb, i, { area = wb.area, share = false, ratio } = {}) {
    this.share = share; this.wb = wb; this.i = i; this.code = null; this.doc = null; this.x = null; this.fin = null; this.adj = null;
    this.live = new Live(() => { this.again ??= setTimeout(() => { this.again = null; this.render({ keepView: true }); }); });
    this.el = document.createElement('div'); this.el.className = 'wb-cell'; this.el.dataset.hook = share ? 'share-cell' : 'chart-cell';
    this.box = document.createElement('div'); this.box.className = 'wb-chart';
    this.el.appendChild(this.box); area.appendChild(this.el);
    this.chart = new KChart(this.box, { ratio, free: !share, onHover: (_, t) => wb.hover(this, t), onView: from => { this.el.dataset.from = this.x?.times[from] ?? ''; }, onPaneResize: (key, h) => wb.desk.setStudyHeight(key, h) });
    this.draw = new Drawings({
      onChange: shapes => { try { this.saving = true; wb.desk.saveShapes(this.code, shapes); } catch (err) { toast(err.message, true); } finally { this.saving = false; } this.mark(); },
      onSelect: s => this.shapeBar(s), askText,
      onDone: msg => { if (msg) toast(msg, true); wb.syncRail(); this.chart.draw(); },
    });
    this.chart.overlay = this.draw; this.chart.drawOverlay = chart => renderDrawings(this.draw, chart);
    this.el.addEventListener('pointerdown', () => wb.setActive(this.i), true);
    this.chart.legendLayer.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.set) wb.studySettings(b.dataset.set);
      if (b.dataset.off) { if (isMine(b.dataset.off)) wb.desk.removeStudy(b.dataset.off); else wb.toggleStudy(b.dataset.off); wb.refresh(); }
      if (b.dataset.hide) { wb.desk.hideStudy(b.dataset.hide); wb.refresh(); }
      if (b.dataset.edit) wb.write(b.dataset.edit);
      if (b.dataset.again) this.live.retry(b.dataset.again);
      if (b.dataset.cmp) { wb.desk.removeCompare(b.dataset.cmp); wb.refresh(); }
    });
    this.chart.canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      const r = this.chart.canvas.getBoundingClientRect(), y = e.clientY - r.top, m = this.chart.mainPane();
      if (this.doc && m && y < m.bottom) wb.ctx.onAlert(this.code, toTick(this.chart.priceAt(y)));
    });
  }
  get tf() { return this.wb.desk.tf(this.i); }
  showSpan(months) { if (this.x?.bars.length) this.chart.showLast(Math.max(5, spanBars(this.x.times, months))); }
  /** 畫好，並等自己寫的指標算完。算不出來的就不放 */
  async settle() {
    this.render();
    const wait = () => this.wb.studies.some(q => isMine(q.key) && !q.off && this.live.state(q.key)?.status === 'loading');
    for (let n = 0; n < 100 && wait(); n++) await new Promise(r => { setTimeout(r, 100); });
    clearTimeout(this.again); this.again = null; this.render();
  }
  destroy() { clearTimeout(this.again); this.live.close(); this.chart.destroy(); this.el.remove(); }

  async load(code) {
    this.want = code;
    let doc;
    try { [doc] = await Promise.all([this.wb.ctx.load(code), this.wb.loadCompare()]); } catch (err) {
      if (this.want === code) this.note(`<b>讀取失敗</b>${esc(err.message)}`);
      throw err;
    }
    if (this.want !== code) return;       // 使用者已經切到別檔
    const fresh = this.code !== code;
    this.code = code; this.doc = doc; this.long = 'off'; this.fin = null; this.finState = 'off';
    this.reloadDrawings();
    this.render({ keepView: !fresh });
    if (this === this.wb.cell()) { this.wb.syncToolbar(); this.wb.syncRail(); }
    this.loadLong(code);
  }
  /** 先畫本站的資料，完整歷史查到了再換上去。查不到不擋畫面，說明寫在線圖下方 */
  async loadLong(code) {
    const doc = this.doc, still = () => this.want === code && this.doc === doc, state = (s, err = null) => { this.long = s; this.longError = err?.message || ''; this.needsToken = longHistory.needsToken(err); if (this === this.wb.cell()) this.wb.syncFoot(); };
    state('off');
    if (!await longHistory.isOn() || !still()) return;
    state('loading');
    // 連續切換股票時，停下來看的那一檔才查，不浪費每小時的次數
    if (!await longHistory.isCached(code)) await new Promise(r => { setTimeout(r, 400); });
    if (!still()) return;
    try {
      const long = await longHistory.extend(doc);
      if (!still()) return;
      // 開著還原股價就等除權息一起換上去，圖才不會先短後長
      if (this.wb.s.adj) await this.loadActs(code, still);
      if (!still()) return;
      this.doc = long;
      this.render({ keepView: true });
      state('on');
      if (this.finState === 'off') this.loadActs(code, () => this.want === code && this.doc === long).then(ok => { if (ok) { this.render({ keepView: true }); if (this === this.wb.cell()) this.wb.syncFoot(); } });
      if (this === this.wb.cell() && !this.wb.desk.replay) this.wb.ctx.onLong(code, long);
    } catch (err) { if (still()) state('failed', err); }
  }
  /** 這一檔每次除權息、減資、分割的參考價。查不到就用本站自己存的，線圖會寫只還原到哪一天。回傳有沒有查到 */
  async loadActs(code, still) {
    this.finState = 'loading';
    const got = await longHistory.getActs(code).catch(() => null);
    if (!still()) return false;
    this.fin = got; this.finState = got ? 'on' : 'failed';
    return true;
  }
  /** 還原股價為什麼只畫到這一天 */
  adjStop() {
    const { stop, start } = this.adj, day = esc(start);
    if (stop.early) return `。${day} 以前看不出哪天除權息，還原股價不畫`;
    const more = this.fin ? '' : this.finState === 'failed' ? '（這次沒查到 FinMind 的除權息）' : longHistory.hasToken() ? '（打開完整歷史可以看更早）' : '（接上 FinMind token 可以看更早）';
    return `。還原股價從 ${day} 開始，更早的查不到除權息參考價，先不畫${more}`;
  }
  reloadDrawings() {
    if (!this.code || this.saving) return;
    this.draw.load(this.wb.desk.shapes(this.code));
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
    const { wb } = this, { s, replay, upto } = wb.desk, from = { on: s.adj, fin: this.fin, refs: wb.ctx.refs() }, { doc, adj, marks } = prices(this.doc, { ...from, upto }), multi = wb.cells.length > 1;
    this.shown = doc; this.adj = adj; this.draw.basis = adj && { factorAt: adj.factorAt, from: adj.stop ? adj.start : '' };
    const raw = this.raw = makeContext(doc, this.tf, upto, marks), m = raw.bars.length;
    if (!m) { this.x = raw; this.chart.setData([], []); this.note('<b>這段期間沒有資料</b>'); return; }
    const type = TYPES.find(t => t[0] === s.type), x = this.x = chartContext(raw, s.type, s.price, upto ? makeContext(prices(this.doc, from).doc, this.tf).bars : raw.bars);
    const n = x.bars.length;
    this.chart.byPrice = Boolean(x.byPrice); this.chart.unit = UNIT[s.type];
    if (!n) { this.chart.setData([], []); this.mark(); this.note(`<b>還畫不出${type[1]}</b>這段期間的漲跌太小，連一${UNIT[s.type]}都不到。按上方的「設定」調小一點，或打開「完整歷史」。`); return; }
    const own = q => (q.key === NEW ? '' : `<button data-edit="${q.key}" data-hook="legend-edit" title="改程式">✎</button><button data-hide="${q.key}" data-hook="legend-hide" title="${q.off ? '顯示' : '先隱藏'}">${q.off ? '顯示' : '隱藏'}</button>`);
    const tools = q => (q.mine && (!q.tools || q.key === NEW) ? '' : `<span class="lg-tools">${q.mine ? own(q) : ''}${q.hasParams ? `<button data-set="${q.key}" title="設定">⚙</button>` : ''}<button data-off="${q.key}" title="移除">✕</button></span>`), again = q => (q.legend(0).some(t => t.again) ? `<button data-again="${q.key}" data-hook="legend-again">再試一次</button>` : ''), text = (q, i) => `<span class="lg-name">${esc(q.label)}</span>${legendHtml(q.legend(i))}${q.mine === 'error' ? again(q) : ''}${tools(q)}`
    const cmp = wb.desk.compareLines(this.code, x, this.share).map(c => ({ ...c, color: PAL[c.k] })), built = buildStudies(x, wb.studies, cmp.length > 0, s.type, this.live), { folded, unfit, paint } = built;
    const bare = q => this.share && ((q.mine && q.mine !== 'ok') || (q.series.length > 0 && q.series.every(l => l.values && !l.values.some(v => v !== null && v !== undefined))));      // 沒有東西可畫的，分享圖不放
    const overlays = built.overlays.filter(q => !bare(q)), allSubs = built.panes.filter(q => !bare(q));
    const area = this.el.clientHeight || 600, subs = !this.share && wb.writer.ed.isOpen && area < 330 ? allSubs.filter(q => q.mine) : allSubs;     // 手機上邊寫邊看，圖很矮：先收起內建的副圖，關掉編輯器就回來
    this.live.keep(wb.studies.map(q => q.key));
    const main = [priceSeries(x, s.type, paint)], rows = [];
    const auto = Math.max(64, Math.min(140, Math.round(area * (subs.length > 3 ? 0.12 : subs.length > 1 ? 0.16 : 0.2))));
    // 分享圖上沒辦法移過去看說明：不放問號，也不寫「共幾次」
    if (this.share) for (const q of overlays) if (q.key === 'events') { q.legend = null; q.series = q.series.map(l => ({ ...l, items: l.items.filter(m => !m.unsure) })); }
    for (const q of overlays) { main.push(...q.series); if (q.legend) rows.push(i => `<div class="lg-row" data-hook="legend-${q.key}">${text(q, i)}</div>`); }
    const panes = subs.map(q => ({ key: q.key, height: (!this.share && q.height) || auto, fixed: q.fixed, levels: q.levels, series: q.series, legend: i => text(q, i) }));
    // 副圖太多時，主圖至少留 45%
    const sum = panes.reduce((t, p) => t + p.height, 0), room = (area - 24) * 0.55;
    if (sum > room) panes.forEach(p => { p.height = Math.max(48, p.height * room / sum); });

    for (const c of cmp) main.push({ type: 'compare', values: c.values, color: c.color, ref: c });
    // 本站整個市場都缺檔的日子：在缺口畫虛線，不要看起來像跳空
    const lost = this.tf === 'D' && !x.byPrice ? missingDays(raw.bars, wb.ctx.gaps(doc.market)) : [], lostAt = new Map(lost.map(g => [g.i, g.days]));
    this.gapDays = lost.flatMap(g => g.days).join(' ');
    if (lost.length) main.push({ type: 'gap', items: lost.map(g => ({ i: g.i, text: `缺 ${g.days.map(d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`).join('、')}` })) });
    if (!this.share) for (const a of wb.ctx.alertLines(this.code)) main.push({ type: 'hline', value: a.value, color: ALERT, label: `警示 ${a.value}` });
    if (cmp.length) {
      rows.push(i => {
        const [from] = this.chart.visibleRange();
        const one = (name, v, color, code) => { const q = changeFrom(v, from, i); return `<span class="lg-item"><i style="background:${color}"></i>${esc(name)}<b class="${cls(q)}">${q === null ? '—' : `${q > 0 ? '+' : ''}${fmt(q)}%`}</b>${code ? `<button data-cmp="${code}" title="移除">✕</button>` : ''}</span>`; };
        return `<div class="lg-row"><span class="lg-name">從畫面左邊起</span>${one(doc.name, x.c, TEXT)}${cmp.map(c => one(wb.compareName(c.code), c.values, c.color, c.code)).join('')}</div>${folded ? `<div class="lg-row"><span class="lg-muted">比較時先收起 ${folded} 個疊圖指標</span></div>` : ''}`;
      });
    }
    if (x.byPrice) {
      const off = [...unfit, ...(s.compare.length ? ['比較'] : [])];
const note = `${priceNote(s.type, s.price[s.type], x.box)}，只看收盤價${overlays.length + subs.length ? `，指標每${UNIT[s.type]}算一次` : ''}`;
      rows.push(() => `<div class="lg-row lg-wrap"><span class="lg-muted" data-hook="price-note">${note}${x.fresh ? `。分割或減資後，還沒走出新的一${UNIT[s.type]}` : ''}</span>${off.length ? `<span class="lg-muted" data-hook="price-off">先收起：${off.join('、')}</span>` : ''}</div>`);
    }
    // 只還原到某一天：那一天進到畫面裡才說，平常寫在線圖下方
    if (adj?.stop && !this.share) rows.push(() => (this.chart.visibleRange()[0] <= 1 ? `<div class="lg-row lg-wrap"><span class="lg-muted" data-hook="adj-note">${this.adjStop().slice(1)}</span></div>` : ''));
    if (adj && cmp.some(c => c.code === '@TAIEX')) rows.push(() => '<div class="lg-row"><span class="lg-muted" data-hook="adj-taiex">加權指數沒有把股利算進去</span></div>');
    const px = v => (adj ? fmt(v) : v), tfName = TF.find(t => t[0] === this.tf)[1], market = doc.market === 'TWSE' ? '上市' : doc.market === 'TPEx' ? '上櫃' : '';
    const sign = v => (v > 0 ? '+' : '');
    panes.unshift({ key: 'main', series: main, fmt: v => fmt(v, 2), lastTag: () => ({ value: raw.c[m - 1], color: (raw.chg[m - 1] ?? 0) < 0 ? DOWN : UP }),
      legend: i => {
        const b = x.bars[i], g = x.chg[i];
        return `<div class="lg-title">${esc(doc.name)}<span>${esc(doc.code)}</span><span class="pill">${tfName}線</span>${adj ? '<span class="pill adj" data-hook="adj-pill" title="以前的價格已經換算成現在的基準，不是當天真正的成交價">還原</span>' : ''}${x.byPrice ? `<span class="pill">${type[1]}</span>` : ''}${multi ? '' : `<span class="pill">${market}</span>`}${replay ? '<span class="pill replay">回放中</span>' : ''}${doc.long ? `<span class="pill" title="本站沒有的日子由 FinMind 提供">${longHistory.CREDIT}</span>` : ''}</div>
          ${x.byPrice ? priceLegend(s.type, x, i) : `<div class="lg-ohlc ${cls(g ?? 0)}"><span><em>開</em>${px(b[1])}</span><span><em>高</em>${px(b[2])}</span><span><em>低</em>${px(b[3])}</span><span data-hook="legend-close"><em>收</em>${px(b[4])}</span>
          <span class="chg">${g === null ? '' : `${sign(g)}${fmt(g)} (${sign(g)}${fmt(x.pct(i))}%)`}</span><span><em>量</em>${b[5].toLocaleString()} 張</span><span class="date">${esc(b[0])}</span></div>`}
          ${lostAt.has(i) ? `<div class="lg-row"><span class="lg-muted" data-hook="legend-gap">前面少一天：${esc(lostAt.get(i).join('、'))} 本站沒有資料</span></div>` : ''}
          ${rows.map(r => r(i)).join('')}`;
      } });
    this.chart.scaleMode = cmp.length ? 'pct' : s.scale;
    this.chart.setData(x.bars, panes, { keepView });
    this.mark(); if (this === wb.cell()) wb.writer.sync();
    this.note(adj?.stop ? null : this.tf === 'D' && m < 20 && !replay ? `<b>資料累積中</b>從 ${esc(raw.times[0])} 開始，目前 ${m} 根 K 線。官方開放資料每天只提供當天，K 線和指標會一天天長出來。` : null);
  }

  /** 自動測試讀的狀態 */
  mark() {
    const s = this.wb.s;
    Object.assign(this.el.dataset, { code: this.code || '', tf: this.tf, bars: this.x?.bars.length ?? 0, last: this.raw?.times.at(-1) ?? '', gaps: this.gapDays || '', type: s.type, scale: this.chart.scaleMode, adj: this.adj ? this.adj.start : '', events: this.raw?.events.filter(e => e.ref !== null).length ?? 0,
      studies: s.studies.map(q => q.key).join(' '), compare: s.compare.join(' '), mine: this.wb.studies.filter(q => isMine(q.key)).map(q => (q.off ? 'off' : this.live.state(q.key)?.status ?? 'none')).join(' '), shapes: this.draw.shapes.length });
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
}
