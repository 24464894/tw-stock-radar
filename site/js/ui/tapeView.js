// 最上面的行情帶：自選在前，再補成交值最大的，自己慢慢往左跑。
// 同一組股票重複排幾次接成一圈。真正的是第一組，其他的只給眼睛看：讀螢幕的軟體和 Tab 鍵都會跳過。
// 用瀏覽器的動畫 (Web Animations) 跑，不用一格一格算，所以不吃電腦；分頁看不到時瀏覽器自己會停。
import { getList, tapeCodes } from '../watchlist.js';
import { stockHref } from '../stockPages.js';
import { SPEED, wants, remember, copies, wrap, anchor, rejoin, slow } from '../tape.js';
import { esc, cls } from './html.js';

/** 漲跌幅的寫法，左邊的清單也用這個 */
export const chg = s => (s.chg_pct === null || s.chg_pct === undefined ? '—' : `${s.chg_pct > 0 ? '+' : ''}${s.chg_pct.toFixed(2)}%`);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ICON = { on: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5v10M13 5v10"/></svg>', off: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.5v11l8-5.5z"/></svg>' };
const item = (s, real) => `<a href="${esc(stockHref(s.code))}" data-code="${esc(s.code)}" ${real ? 'data-hook="tape-item"' : 'tabindex="-1"'} class="${cls(s.chg_pct)}"><b>${esc(s.name)}</b><span>${s.close ?? '—'}</span><em>${chg(s)}</em></a>`;

let tape = null;
export function renderTape(el, byCode, stocks) {
  tape ||= new Tape(el);
  tape.show(tapeCodes(getList(byCode), stocks).map(c => byCode.get(c)));
}

class Tape {
  constructor(el) {
    el.innerHTML = '<div class="tape-view" data-hook="tape-view"><div class="tape-track"></div></div><button type="button" class="tape-toggle" data-hook="tape-toggle"></button>';
    Object.assign(this, { el, view: el.firstChild, track: el.firstChild.firstChild, button: el.lastChild, html: null, stocks: [], set: 0, anim: null, on: wants(calm.matches), over: false, focus: false, drag: null, dragged: false, gliding: 0 });
    this.button.addEventListener('click', () => { this.on = !this.on; remember(this.on); this.sync(); });
    calm.addEventListener('change', () => { this.on = wants(calm.matches); this.sync(); });
    this.resize = new ResizeObserver(() => this.fit());      // 視窗變寬、字型載好，寬度就不一樣了
    this.resize.observe(this.view);
    this.bindPointer(); this.bindKeys();
    this.sync();
  }

  /** 換股票。一樣的話什麼都不動，換頁時才不會從頭跑 */
  show(stocks) {
    const html = stocks.map(s => item(s, true)).join('');
    if (html === this.html) return;
    const x = this.at(), was = anchor(this.items(), x);
    this.html = html; this.stocks = stocks; this.focus = false;
    this.track.innerHTML = `<div class="tape-set">${html}</div>`;
    this.resize.observe(this.track.firstChild);
    this.fit(() => rejoin(this.items(), was, x, this.set));
  }
  items() { return [...this.track.firstChild?.children || []].map(a => [a.dataset.code, a.offsetLeft, a.offsetWidth]); }

  /** 量寬度、排夠幾組、照新的寬度跑 */
  fit(where = null) {
    const first = this.track.firstChild, set = first?.getBoundingClientRect().width || 0;
    if (!set) { this.anim?.cancel(); this.anim = null; this.set = 0; return; }
    const n = copies(this.view.clientWidth, set);
    while (this.track.children.length > n) this.track.lastChild.remove();
    if (this.track.children.length < n) this.track.insertAdjacentHTML('beforeend', `<div class="tape-set" aria-hidden="true">${this.stocks.map(s => item(s, false)).join('')}</div>`.repeat(n - this.track.children.length));
    const x = this.at();
    if (!this.anim || Math.abs(set - this.set) > 0.01) {
      this.anim?.cancel();
      this.set = set;
      this.anim = this.track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-set}px)` }], { duration: set / SPEED * 1000, iterations: Infinity });
      this.seek(x);
    }
    if (where) this.seek(where());
    this.sync();
  }
  at() { return wrap((this.anim?.currentTime || 0) / 1000 * SPEED, this.set); }
  seek(x) { if (this.anim) this.anim.currentTime = wrap(x, this.set) / SPEED * 1000; }

  /** 現在該不該動：滑鼠在上面、Tab 鍵停在上面、手正在拖，都先停 */
  sync() {
    const go = this.on && !this.over && !this.focus && !this.drag && !this.gliding, label = this.on ? '暫停捲動' : '開始捲動';
    if (go) this.anim?.play(); else this.anim?.pause();
    this.el.dataset.moving = String(go);
    if (this.button.title !== label) { this.button.innerHTML = ICON[this.on ? 'on' : 'off']; this.button.title = label; this.button.setAttribute('aria-label', label); }
  }

  bindPointer() {
    const v = this.view;
    v.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') { this.over = true; this.sync(); } });
    v.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { this.over = false; this.sync(); } });
    // 不讓瀏覽器把連結拖走、也不讓點過的股票留著焦點（會一直停住）。搜尋框的清單照樣收起來
    v.addEventListener('mousedown', e => { e.preventDefault(); if (e.button === 0) document.activeElement?.blur(); });
    v.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      this.dragged = false; cancelAnimationFrame(this.gliding); this.gliding = 0;
      this.drag = { id: e.pointerId, x: e.clientX, from: this.at(), moved: false, last: e.clientX, t: e.timeStamp, v: 0 };
      this.sync();
    });
    v.addEventListener('pointermove', e => {
      const d = this.drag;
      if (d?.id !== e.pointerId) return;
      if (!d.moved) {                                         // 手抖幾 px 還是算點一下
        if (Math.abs(e.clientX - d.x) < 6) return;
        d.moved = true; d.x = e.clientX; v.setPointerCapture(d.id); v.classList.add('dragging');
      }
      const dt = e.timeStamp - d.t;
      if (dt > 0) { d.v = d.v * 0.4 + (d.last - e.clientX) / dt * 0.6; d.last = e.clientX; d.t = e.timeStamp; }
      this.seek(d.from + d.x - e.clientX);
    });
    const end = e => {
      const d = this.drag;
      if (d?.id !== e.pointerId) return;
      this.drag = null; this.dragged = d.moved; v.classList.remove('dragging');
      if (d.moved && e.type === 'pointerup' && e.timeStamp - d.t < 80 && !calm.matches) this.glide(d.v);
      this.sync();
    };
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, end);   // 放開時手可能已經不在行情帶上
    v.addEventListener('click', e => { if (this.dragged && e.detail) { e.preventDefault(); e.stopPropagation(); } this.dragged = false; }, true);   // 拖完放開不算點
    v.addEventListener('wheel', e => {                         // 觸控板左右滑、Shift＋滾輪
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (by) { e.preventDefault(); this.seek(this.at() + by * (e.deltaMode === 1 ? 16 : 1)); }
    }, { passive: false });
  }
  /** 放開手以後再滑一小段 */
  glide(speed) {
    let last = document.timeline.currentTime;
    const step = () => {
      const now = document.timeline.currentTime, dt = Math.min(50, now - last);
      last = now; this.seek(this.at() + speed * dt); speed = slow(speed, dt);
      this.gliding = speed ? requestAnimationFrame(step) : 0;
      if (!speed) this.sync();
    };
    this.gliding = requestAnimationFrame(step);
  }

  /** Tab 鍵走到哪一檔，就停下來把那一檔移到看得到的地方 */
  bindKeys() {
    this.view.addEventListener('focusin', e => {
      const a = e.target;
      if (!a.matches(':focus-visible')) return;
      cancelAnimationFrame(this.gliding); this.gliding = 0;
      this.focus = true; this.sync(); this.view.scrollLeft = 0;
      const left = a.offsetLeft - this.at();
      if (left < 0 || left + a.offsetWidth > this.view.clientWidth) this.seek(Math.max(0, a.offsetLeft - 12));
    });
    this.view.addEventListener('focusout', () => { if (this.focus) { this.focus = false; this.sync(); } });
  }
}
