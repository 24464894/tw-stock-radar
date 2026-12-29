// 自己寫指標的畫面：線圖旁邊的編輯器、「指標」選單裡的「我的指標」、調參數的視窗。
// 編輯中的內容和存檔在 indicator/editing.js，在線圖上怎麼算在 indicator/live.js。
import { IndicatorEditing } from '../indicator/editing.js';
import { INDICATOR_EXAMPLES, INDICATOR_BLANK, indicatorRef } from '../indicator/examples.js';
import { mine, loading, inCloud, onMine } from '../indicator/list.js';
import { changedInputs } from '../indicator/clean.js';
import { MAX_SOURCE } from '../strategy/compileAny.js';
import { esc } from './html.js';
import { dialog, popover, closePopover, toast } from './widgets.js';
import { createEditor } from './strategy/editor.js';

// ---------------------------------------------------------------- 「指標」選單裡的一段

/** on：線圖上開著的 key。editing：正在編輯的 key */
export function mineMenu(query, on, fits, typeName) {
  const q = query.toLowerCase(), all = mine(), list = all.filter(m => !q || m.name.toLowerCase().includes(q));
  return `<div class="pop-title">我的指標</div>
    ${list.map(m => `<div class="study ${on.has(m.key) ? 'on' : ''}"><button data-hook="mine-toggle" data-mine="${esc(m.key)}" data-name="${esc(m.name)}" aria-pressed="${on.has(m.key)}"><span class="ck">${on.has(m.key) ? '✓' : ''}</span><span><b>${esc(m.name)}</b>${fits ? '' : `<small>${typeName}用不到，換回 K 線就會出現</small>`}</span></button>
      <button class="gear" data-edit="${esc(m.key)}" data-hook="mine-edit">改程式</button></div>`).join('')}
    ${!all.length && !q ? `<p class="muted small study-tip">${loading() ? '讀取中…' : '還沒有。可以從範例開始改，或貼上 TradingView 的 Pine 指標。'}</p>` : ''}
    <div class="study-new"><button class="btn sm primary" data-new data-hook="mine-new">＋ 自己寫指標</button><a class="small" href="#/strategy/public">看別人公開的</a></div>
    <div class="study-new"><a class="small" href="#/strategy?ind=pick" data-hook="ind-to-strategy">把指標當成策略的買賣條件 →</a></div>`;
}

// ---------------------------------------------------------------- 調參數

const hex = v => (/^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7).toLowerCase() : null);
const TFS = [['', '跟線圖一樣'], ['D', '日'], ['W', '週'], ['M', '月']];
/** fields 是 indicator/clean.js 的 cleanSettings，p 是改過的。回傳改過的參數，取消是 null */
export async function inputsDialog(name, fields, p) {
  const now = f => (Object.hasOwn(p, f.k) ? p[f.k] : f.def);
  const input = (f, i) => {
    const v = now(f), n = `name="i${i}"`;
    if (f.type === 'bool') return `<input type="checkbox" ${n} ${v ? 'checked' : ''}>`;
    if (f.type === 'color') return `<input type="color" ${n} value="${hex(v) || hex(f.def) || ''}">`;
    const opts = f.options?.map(o => [o, o]) || (f.type === 'timeframe' ? (TFS.some(t => t[0] === f.def) ? TFS : [[f.def, f.def], ...TFS]) : null);
    if (opts) return `<select ${n}>${opts.map(([o, t]) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    if (f.num) return `<input type="number" ${n} value="${esc(v)}" ${f.min === undefined ? '' : `min="${f.min}"`} ${f.max === undefined ? '' : `max="${f.max}"`} step="any">`;
    return `<input ${n} maxlength="200" value="${esc(v)}">`;
  };
  const groups = [...new Set(fields.map(f => f.group))], at = new Map(fields.map((f, i) => [f, i]));
  const read = form => k => {
    const f = fields.find(x => x.k === k), el = form.elements[`i${at.get(f)}`];
    if (f.type === 'bool') return el.checked;
    if (f.type === 'color') return el.value === hex(f.def) ? f.def : `${el.value}${f.def.slice(7)}`;      // 選色的框沒有透明度，留著程式裡設的
    return f.options && f.num ? Number(el.value) : el.value;
  };
  return dialog({ title: `${name} 設定`, extra: '<button type="button" class="btn" data-def>預設值</button>',
    body: groups.map(g => `${g ? `<h4 class="dlg-group">${esc(g)}</h4>` : ''}<div class="dlg-grid">${fields.filter(f => f.group === g).map(f => `<label ${f.tip ? `title="${esc(f.tip)}"` : ''} class="${f.type === 'bool' ? 'dlg-check' : ''}">${esc(f.label)}${input(f, at.get(f))}</label>`).join('')}</div>`).join(''),
    onReady: d => { d.querySelector('[data-def]').onclick = () => fields.forEach((f, i) => { const el = d.querySelector(`[name=i${i}]`); if (f.type === 'bool') el.checked = f.def; else el.value = f.type === 'color' ? hex(f.def) : f.def; }); },
    collect: form => changedInputs(fields, read(form)) });
}

// ---------------------------------------------------------------- 線圖旁邊的編輯器

export class IndicatorDock {
  /** wb：{ added(key, name) 存好了，放進線圖；gone(key) 刪掉了；state(key) 現在算得怎麼樣；fields(key)；settings(key) 打開調參數 } */
  constructor(el, wb) {
    this.el = el; this.wb = wb; this.ed = new IndicatorEditing(); this.built = false;
    onMine(() => { if (this.ed.switchUser()) { clearTimeout(this.timer); this.hide(); return; } if (this.ed.isOpen) { this.ed.relink(); this.sync(); } });
  }
  get key() { return this.ed.key; }
  build() {
    if (this.built) return;
    this.built = true;
    this.el.innerHTML = `
      <div class="dock-head">
        <input data-hook="ind-name" maxlength="40" placeholder="幫指標取個名字" aria-label="指標名稱">
        <button class="btn sm primary" data-d="save" data-hook="ind-save">儲存</button>
        <button class="tb" data-d="set" data-hook="ind-set" hidden>設定</button>
        <button class="tb" data-d="examples" data-hook="ind-examples">範例 ▾</button>
        <button class="tb" data-d="ref" data-hook="ind-ref" aria-pressed="false">語法</button>
        <button class="tb" data-d="more" data-hook="ind-more" hidden>更多 ▾</button>
        <button class="tb" data-d="close" data-hook="ind-close" title="關閉編輯器" aria-label="關閉編輯器">✕</button>
      </div>
      <div class="dock-state" data-hook="ind-state" role="status"></div>
      <div class="dock-body"><div class="dock-ed"></div>
        <aside class="dock-ref" hidden><input type="search" placeholder="找語法，例如 均線、標記" aria-label="找語法"><div data-hook="ind-ref-list"></div>
          <p class="muted small">可以整份貼上 TradingView 的 Pine v5、v6 指標。會畫：線、柱、標記、底色、塗色、水平線、K 棒顏色。還畫不出來：文字標籤 (label)、直線和方框 (line、box)、表格 (table)。只能用這一檔的日、週、月線，沒有分鐘線、其他股票、財報。</p>
          <p class="muted small">用開源的 <a href="https://github.com/LuxAlgo/PineTS" target="_blank" rel="noopener">PineTS</a> 執行。Pine Script 和 TradingView 是 TradingView, Inc. 的商標，本站與 TradingView 沒有關係。</p></aside></div>`;
    this.$ = s => this.el.querySelector(s);
    this.editor = createEditor(this.$('.dock-ed'), { maxLength: MAX_SOURCE, label: '指標程式', onRun: () => this.check(), onSave: () => this.save(),
      onInput: v => { this.ed.edit({ source: v }); this.sync(true); clearTimeout(this.timer); this.timer = setTimeout(() => this.check(), 600); } });
    this.$('[data-hook=ind-name]').addEventListener('input', e => { this.ed.edit({ name: e.target.value }); this.sync(); });
    this.$('.dock-ref input').addEventListener('input', () => this.drawRef());
    this.$('.dock-ref').addEventListener('click', e => { const b = e.target.closest('[data-ins]'); if (b) this.editor.insert(b.dataset.ins); });
    this.$('.dock-state').addEventListener('click', e => { const b = e.target.closest('[data-line]'); if (b) this.editor.jump({ pos: Number(b.dataset.pos), len: Number(b.dataset.len) }); });
    this.$('.dock-head').addEventListener('click', e => {
      const b = e.target.closest('button'), d = b?.dataset.d; if (!d) return;
      if (d === 'save') this.save();
      if (d === 'set') this.wb.settings(this.key);
      if (d === 'close') this.close();
      if (d === 'ref') { const r = this.$('.dock-ref'); r.hidden = !r.hidden; b.setAttribute('aria-pressed', !r.hidden); b.classList.toggle('on', !r.hidden); this.drawRef(); }
      if (d === 'examples') this.examples(b);
      if (d === 'more') this.more(b);
    });
    this.drawRef();
  }
  drawRef() {
    const list = indicatorRef(this.$('.dock-ref input').value);
    this.$('[data-hook=ind-ref-list]').innerHTML = list.map(s => `<h4>${s.title}</h4><ul>${s.rows.map(r => `<li><button data-hook="ind-ref-insert" data-ins="${esc(r.use)}" title="點一下放進程式">${esc(r.name)}</button><span>${esc(r.doc)}</span></li>`).join('')}</ul>`).join('') || '<p class="muted">沒有找到</p>';
  }
  okToLeave() { return !this.ed.dirty || confirm('這個指標還沒儲存，要放棄目前的修改嗎？'); }

  /** item：indicator/list.js 的一筆、範例，沒給就是新的（或上次沒存完的） */
  open(item = null) {
    if (this.ed.isOpen && ((item && item.key === this.key) || (!item && !this.ed.row))) { this.show(); return; }
    if (this.ed.isOpen && !this.okToLeave()) return;
    this.build(); this.ed.open(item); this.show(); this.fill();
  }
  show() { const v = this.el.closest('.chart-view'); this.el.hidden = false; v?.classList.add('writing'); (v || this.el).scrollIntoView({ block: 'start', behavior: 'smooth' }); }   // 手機上圖和編輯器要一起看得到
  fill() { this.$('[data-hook=ind-name]').value = this.ed.name; this.editor.set(this.ed.source); this.sync(); }
  close() {
    if (!this.ed.isOpen || !this.okToLeave()) return;
    clearTimeout(this.timer); this.ed.edit({ name: this.ed.saved.name, source: this.ed.saved.source });      // 說了要放棄，草稿也清掉
    this.ed.close(); this.hide();
  }
  hide() { this.el.hidden = true; this.el.closest('.chart-view')?.classList.remove('writing'); }

  check() { if (!this.ed.isOpen) return; clearTimeout(this.timer); this.ed.check(); this.sync(); }
  /** 狀態列。線圖每次算完也會叫 */
  sync(typing = false) {
    if (!this.built || !this.ed.isOpen) return;
    const { ed } = this, c = ed.checked, st = this.wb.state(this.key), box = this.$('.dock-state'), signal = c?.pine?.signal;
    const name = this.$('[data-hook=ind-name]'); if (document.activeElement !== name && name.value !== ed.name) name.value = ed.name;
    const err = e => `<button class="st-err" data-line="${e.line ?? ''}" data-pos="${e.pos ?? 0}" data-len="${e.len ?? 1}">${e.line ? `<b>第 ${e.line} 行</b>` : ''}${esc(e.message)}</button>`;
    let kind = 'ok', html, bad = [];
    if (typing) { kind = 'typing'; html = '<span class="muted">輸入中…</span>'; }
    else if (!c.ok) { kind = 'error'; bad = c.errors; html = c.errors.slice(0, 3).map(err).join(''); }
    else if (st?.status === 'error') { kind = 'error'; html = err(st.error); if (st.error.line) bad = [st.error]; }
    else if (!st || st.status === 'loading') { kind = 'loading'; html = '<span class="muted">計算中…</span>'; }
    else html = `<span class="st-ok">✓ 已經畫在線圖上</span>${st.other ? `<span class="muted">有 ${st.other} 種圖形這裡還畫不出來（文字標籤、直線、方框、表格）</span>` : ''}${c.warnings.map(w => `<span class="muted">${esc(w)}</span>`).join('')}`;
    box.dataset.state = kind; if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    if (!typing) this.editor.setErrors(bad);
    const b = this.$('[data-d=save]'); b.textContent = !ed.row ? '儲存' : ed.dirty ? '儲存修改' : '已儲存'; b.disabled = Boolean(ed.row) && !ed.dirty;
    this.$('[data-d=set]').hidden = !this.wb.fields(this.key).length || !ed.row;
    this.$('[data-d=more]').hidden = !ed.row; this.$('[data-d=more]').dataset.signal = Boolean(signal);
  }

  async save() {
    const b = this.$('[data-d=save]'); if (b.disabled) return;
    const name = this.$('[data-hook=ind-name]');
    if (!this.ed.name.trim()) { name.focus(); toast('先幫指標取個名字', true); return; }
    b.disabled = true;
    try {
      const { key, name: saved } = await this.ed.save(), msg = this.wb.added(key, saved);
      toast(msg || `已存「${saved}」${inCloud() ? '到你的帳號' : '在這台裝置'}，並加到線圖`, Boolean(msg));
    } catch (err) { toast(err.message, true); }
    b.disabled = false; this.sync();
  }

  examples(anchor) {
    const el = popover(anchor, x => { x.innerHTML = `<div class="pop-scroll"><ul class="pop-list pop-doc"><li><button data-hook="ind-blank" data-x="-1"><b>空白</b><small>一條均線，從頭開始</small></button></li>${INDICATOR_EXAMPLES.map((e, i) => `<li><button data-hook="ind-example" data-x="${i}"><b>${esc(e.name)}</b><small>${esc(e.note)}</small></button></li>`).join('')}</ul></div>`; }, 'wide');
    el?.addEventListener('click', e => {
      const x = e.target.closest('[data-x]')?.dataset.x; if (x === undefined) return;
      closePopover(); if (!this.okToLeave()) return;
      this.ed.open(x < 0 ? { name: '', source: INDICATOR_BLANK } : { name: INDICATOR_EXAMPLES[x].name, source: INDICATOR_EXAMPLES[x].source });
      this.fill();
    });
  }
  more(anchor) {
    const id = this.ed.row?.id; if (!id) return;
    const el = popover(anchor, x => { x.innerHTML = `<ul class="pop-list">${anchor.dataset.signal === 'true' ? '<li><button data-m="alert" data-hook="ind-alert">設警示：出現訊號就提醒</button></li>' : ''}<li><button data-m="use" data-hook="ind-use">用在策略裡：當買賣條件</button></li><li><button data-m="page" data-hook="ind-page">到策略頁：公開、舊版本、用它選股</button></li><li><button data-m="del" data-hook="ind-delete" class="up">刪除這個指標</button></li></ul>`; });
    el?.addEventListener('click', async e => {
      const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
      closePopover();
      if (m === 'alert') this.wb.alert({ id, name: this.ed.row.name, signal: true });
      if (m === 'use') location.hash = `#/strategy?ind=${encodeURIComponent(id)}`;
      if (m === 'page') location.hash = `#/strategy?edit=${encodeURIComponent(id)}`;
      if (m === 'del') {
        const { name } = this.ed.row, key = this.key;
        if (!confirm(`刪除「${name}」和它的所有舊版本？無法復原。`)) return;
        try { await this.ed.remove(); this.wb.gone(key); this.hide(); toast(`已刪除「${name}」`); } catch (err) { toast(err.message, true); }
      }
    });
  }
}
