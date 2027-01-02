// 畫線的工具列、全部工具的選單、選到圖形時的小工具列。台股和美股的線圖共用。圖形的資料和操作在 drawings.js。
//
// 工具列只放常用的 (QUICK) 和剛從選單選過的幾個，其他在「全部工具」裡照用途分組、寫名稱和用途，工具再多也不會變長。
import { TOOLS, TOOL, GROUPS, COLORS, WRITES, keyOf, toolKey } from '../drawings.js';
import { recentTools, usedTool } from '../drawingsBook.js';
import { esc } from './html.js';
import { popover, closePopover } from './widgets.js';

const ICON = {
  cursor: 'M4 2l10 8-5 .6L12 16l-2 1-3-5.4L4 15z', trend: 'M3 15L15 3M3 15h.01M15 3h.01', ray: 'M3 15L16 4M3 15h.01M9 10h.01', extend: 'M1 17L17 1M6 12h.01M12 6h.01', arrow: 'M3 15L15 3M8 3h7v7',
  hline: 'M1 9h16M9 9h.01', vline: 'M9 1v16M9 9h.01', channel: 'M2 12L13 2M5 16L16 6', fib: 'M2 3h14M2 7h14M2 11h14M2 15h14M4 15L14 3', rect: 'M3 4h12v10H3z',
  range: 'M9 2v14M5 6l4-4 4 4M5 12l4 4 4-4', rr: 'M3 3h12v6H3zM3 9h12v6H3zM6 6h4', avwap: 'M3 5v8M2 13c4 0 5-5 14-6M3 5h.01', brush: 'M2 14c3-1 2-6 5-6s1 5 4 4 2-7 5-8', text: 'M4 4h10M9 4v11',
  hray: 'M3 6v6M3 9h14', regress: 'M2 9L16 3M2 15L16 9M4 11h.01M7 11h.01M10 7h.01M13 8h.01', tri: 'M2 3l14 6M2 15l14-6M2 3v12', pitch: 'M1 12l6-3M7 4v10M7 4l9-3M7 9l9-3M7 14l9-3',
  fibext: 'M2 15L6 8l2 4M9 13h8M9 8h8M9 3h8', fibtime: 'M2 3v12M5 3v12M9 3v12M16 3v12', wm: 'M1 4l4 10 4-7 4 7 4-10M6 7h6', hs: 'M1 14l3-5 2 3 3-9 3 9 2-3 3 5', wave5: 'M1 15l3-5 2 3 4-9 2 4 4-6', wave3: 'M2 4l4 9 4-5 5 8',
  frvp: 'M3 2v14M3 4h4M3 7h11M3 10h8M3 13h3', ellipse: 'M9 4c4.5 0 7 2.2 7 5s-2.5 5-7 5-7-2.2-7-5 2.5-5 7-5z', marker: 'M2 16h14M6 12l6-9 4 3-6 9H6z', plabel: 'M6 3h11v7H9l-6 5 3-7z', up: 'M9 3l5 6h-3v6H7V9H4z', down: 'M9 15l-5-6h3V3h4v6h3z',
  all: 'M3 3h4v4H3zM11 3h4v4h-4zM3 11h4v4H3zM13 11v4M11 13h4',
  magnet: 'M4 3v6a5 5 0 0010 0V3M4 3h3v6a2 2 0 004 0V3h3M4 6h3M11 6h3', eye: 'M1 9s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5zM9 7a2 2 0 100 4 2 2 0 000-4z', undo: 'M6 4L2 8l4 4M2 8h9a4 4 0 010 8H8', redo: 'M12 4l4 4-4 4M16 8H7a4 4 0 000 8h3', trash: 'M3 5h12M7 5V3h4v2M5 5l1 11h6l1-11',
};
const icon = k => `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="${ICON[k]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const NO_DAYS = '這種線圖不看時間，用不到';
/** 一直放在工具列上的 */
const QUICK = ['trend', 'hline', 'channel', 'fib', 'rect', 'range', 'rr', 'brush', 'text'];

export class DrawRail {
  /** draws() 每一格的 Drawings；active() 現在這一格的；can(工具) 這種線圖能不能用；name() 股票；hint(文字) 顯示說明；redraw() */
  constructor(el, { draws, active, can = () => true, name, hint, redraw }) {
    Object.assign(this, { el, draws, active, can, name, hint, redraw });
    el.onclick = e => { const b = e.target.closest('button'); if (b) this.press(b); };
    this.build();
  }
  list() { return ['cursor', ...QUICK, ...recentTools().filter(t => !QUICK.includes(t))]; }
  build() {
    const btn = (attr, k, t) => `<button type="button" ${attr} title="${t}" aria-label="${t}">${icon(k)}</button>`, tool = k => btn(`data-hook="tool-${k}" data-tool="${k}"`, k, `${TOOL[k].name}${keyOf(k) ? ` (${keyOf(k)})` : ''}`);
    this.shown = this.list();
    this.el.innerHTML = `${this.shown.map(tool).join('')}${btn('data-d="all" data-hook="draw-all" aria-haspopup="true"', 'all', `全部畫線工具（${TOOLS.length - 1} 種）`)}<hr>
      ${btn('data-hook="draw-magnet" data-d="magnet"', 'magnet', '磁鐵：自動靠近開高低收')}${btn('data-hook="draw-hide" data-d="hide"', 'eye', '隱藏 / 顯示全部圖形')}${btn('data-hook="draw-undo" data-d="undo"', 'undo', '復原 (Ctrl+Z)')}${btn('data-hook="draw-redo" data-d="redo"', 'redo', '重做 (Ctrl+Y)')}${btn('data-hook="draw-clear" data-d="clear"', 'trash', '清除這檔的全部圖形')}`;
  }
  press(b) {
    const d = this.active(), act = b.dataset.d; if (!d) return;
    if (b.dataset.tool) { this.pick(b.dataset.tool); return; }
    if (act === 'all') { this.menu(b); return; }
    if (act === 'magnet') { const m = !d.magnet; this.draws().forEach(x => { x.magnet = m; }); }
    if (act === 'hide') { const h = !d.hidden; this.draws().forEach(x => { x.hidden = h; }); }
    if (act === 'undo') d.undo();
    if (act === 'redo') d.redo();
    if (act === 'clear' && d.shapes.length && confirm(`清除 ${this.name()} 的 ${d.shapes.length} 個圖形？（鎖定的會留著，可以按復原救回來）`)) d.clear();
    this.sync(); this.redraw();
  }
  /** 拿起一個工具；已經拿著的話就放下 */
  pick(t) {
    const d = this.active(), next = d.tool === t ? 'cursor' : t;
    if (!this.can(next)) return;
    if (!this.shown.includes(next)) usedTool(next);      // 放到工具列上，下次直接按
    if (next !== 'cursor') this.draws().forEach(x => { x.hidden = false; });
    d.setTool(next); this.sync(); this.redraw();
  }
  sync() {
    const d = this.active(); if (!d) return;
    if (this.shown.join() !== this.list().join()) this.build();
    this.el.querySelectorAll('[data-tool]').forEach(b => { const on = b.dataset.tool === d.tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.disabled = !this.can(b.dataset.tool); });
    this.el.querySelector('[data-d=all]').classList.toggle('on', !this.shown.includes(d.tool));
    this.el.querySelector('[data-d=magnet]').classList.toggle('on', d.magnet);
    this.el.querySelector('[data-d=hide]').classList.toggle('on', d.hidden);
    this.hint(d.hint());
  }
  /** 鍵盤。回傳 true 代表這個按鍵用掉了 */
  key(e) {
    const t = toolKey(e);
    if (t) { closePopover(); this.pick(t); return true; }
    if (!this.active()?.key(e)) return false;
    this.sync(); this.redraw(); return true;
  }
  menu(anchor) {
    const el = popover(anchor, x => {
      x.innerHTML = `<div class="pop-scroll" data-hook="draw-menu"><div class="draw-menu">${GROUPS.map(([g, name]) => `<section><div class="pop-title">${name}</div>${TOOLS.filter(t => t[3] === g).map(([k, label, , , what]) => `<button type="button" data-pick="${k}" data-hook="pick-${k}" ${this.can(k) ? '' : `disabled title="${NO_DAYS}"`} class="${this.active().tool === k ? 'on' : ''}">${icon(k)}<span><b>${label}</b><small>${what}</small></span>${keyOf(k) ? `<kbd>${keyOf(k)}</kbd>` : ''}</button>`).join('')}</section>`).join('')}</div></div>`;
    }, 'draw-pop');
    el?.addEventListener('click', e => {
      const t = e.target.closest('[data-pick]')?.dataset.pick; if (!t) return;
      closePopover();
      if (this.active().tool === t) this.sync(); else this.pick(t);
    });
  }
}

/** 線圖下面那行「點哪裡」的說明。沒有字就收起來 */
export function showHint(el, text) {
  let h = el.querySelector('.draw-hint');
  if (!text) { h?.remove(); return; }
  if (!h) { h = document.createElement('div'); h.className = 'draw-hint'; h.dataset.hook = 'draw-hint'; el.appendChild(h); }
  h.textContent = matchMedia('(pointer: coarse)').matches ? `${text}　再按一次工具就取消` : `${text}　Esc 取消`;
}

/** 選到圖形時的小工具列。alert(價位)：有水平價位的圖形可以直接設警示 */
export function shapeBar(el, d, s, { redraw, alert }) {
  el.querySelector('.shape-bar')?.remove();
  if (!s) return;
  const price = d.level(s), bar = document.createElement('div'); bar.className = 'shape-bar'; bar.dataset.hook = 'shape-bar'; bar.dataset.tool = s.t;
  bar.innerHTML = `<b>${TOOL[s.t].name}</b>${COLORS.map(c => `<button type="button" class="sw ${c === s.c ? 'on' : ''}" data-c="${c}" style="--c:${c}" aria-label="顏色"></button>`).join('')}
    <button type="button" data-w data-hook="shape-width">粗細 ${s.w}</button>${WRITES.includes(s.t) ? `<button type="button" data-a="text" data-hook="shape-text">${s.s ? '改文字' : '加文字'}</button>` : ''}${price === null || !alert ? '' : '<button type="button" data-a="alert" data-hook="shape-alert" title="股價碰到這個價位時提醒">設警示</button>'}<button type="button" data-a="dup" data-hook="shape-dup">複製</button><button type="button" data-a="lock" data-hook="shape-lock">${s.lock ? '解除鎖定' : '鎖定'}</button>${s.lock ? '' : '<button type="button" data-hook="shape-delete" data-a="del" class="up">刪除</button>'}`;
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c) { d.color = b.dataset.c; d.update(s.id, { c: b.dataset.c }); } else if ('w' in b.dataset) { d.width = s.w % 3 + 1; d.update(s.id, { w: d.width }); } else if (b.dataset.a === 'dup') d.duplicate(); else if (b.dataset.a === 'lock') d.update(s.id, { lock: !s.lock }); else if (b.dataset.a === 'text') d.editText().then(redraw); else if (b.dataset.a === 'alert') alert(price); else d.remove(s.id);
    redraw();
  });
  el.appendChild(bar);
}
