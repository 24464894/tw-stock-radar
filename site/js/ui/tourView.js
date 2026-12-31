// 新手導覽的畫面：框住頁面上的東西，旁邊放一張說明。頁面照樣能按，不會被擋住。走哪幾步、說什麼在 tour.js。
import { PARTS, STEPS, NEXT, firstOf, isHere, candle, invite, remember } from '../tour.js';
import { parseRoute } from '../route.js';
import { isCloud } from '../store.js';
import { esc } from './html.js';
import { toast } from './widgets.js';

const PHONE = matchMedia('(max-width: 760px)');
for (const what of ['wheel', 'touchmove']) addEventListener(what, () => { if (at) at.again = 0; }, { passive: true });      // 他自己在捲，就不要再幫他捲
let panel = null, ring = null, at = null, frame = 0, ctx = { doc: () => null };
// at：{ i 第幾步（STEPS.length 是走完那一張）, here 人在不在那一頁, seen 框的東西出現過沒, fresh 還沒做過這一步, busy 按下去在等, facts, spot 說明放哪裡 }

/** getDoc()：個股頁現在那檔股票的資料，畫 K 棒示範圖用 */
export const setupTour = getDoc => { ctx = { doc: getDoc }; };

// ---------- 首頁的邀請 ----------
/** root 是總覽頁。每次到總覽都問一次要不要放 */
export function drawInvite(root) {
  root.querySelector('[data-hook="tour-invite"]')?.remove();
  const ask = !at && invite(isCloud()); if (!ask) return;
  const box = document.createElement('section');
  box.className = 'tour-invite'; box.dataset.hook = 'tour-invite'; box.dataset.at = ask.at;
  box.innerHTML = `<div><b>${ask.again ? '導覽還沒走完' : '第一次來？跟著走一遍'}</b><p>${ask.again ? `上次停在「${esc(STEPS[ask.at].title)}」。` : `在真的頁面上走 ${STEPS.length} 步，看懂 K 線圖、選股和回測。`}</p></div>
    <span><button type="button" class="btn primary" data-hook="tour-start">${ask.again ? '接著看' : '開始導覽'}</button><button type="button" class="btn" data-hook="tour-no">不用了</button></span>`;
  box.querySelector('[data-hook="tour-start"]').onclick = () => { box.remove(); goTo(ask.at); };
  box.querySelector('[data-hook="tour-no"]').onclick = () => { box.remove(); remember('skipped'); sayWhere(); };
  const tabs = root.querySelector('.subnav');
  if (tabs) tabs.after(box); else root.prepend(box);
}
const sayWhere = () => toast(PHONE.matches ? '想看的時候，最下面那一列有「新手導覽」' : '想看的時候，左邊下面有「新手導覽」');

// ---------- 開始、換一步、結束 ----------
/** 從網址 #/tour 或 #/tour/哪一段 打開。用 replace，按「上一頁」才不會又回到導覽的網址 */
export function startTour(part = null) { goTo(firstOf(part), true); }

function goTo(i, replace = false) {
  const step = STEPS[i];
  if (!panel) build();
  at = { i, here: true, seen: false, fresh: null, busy: false, facts: '', spot: null, again: 0 };
  remember(step ? 'going' : 'done', step?.id);
  if (step && !isHere(step, parseRoute(location.hash))) { if (replace) location.replace(step.hash); else location.hash = step.hash; }
  draw(); panel.querySelector('h3')?.focus({ preventScroll: true });
  cancelAnimationFrame(frame); follow();
}
function stop(state) {
  cancelAnimationFrame(frame);
  panel?.remove(); ring?.remove(); panel = ring = at = null;
  document.documentElement.classList.remove('touring');
  if (state) remember(state);
}
function build() {
  ring = document.createElement('div'); ring.className = 'tour-ring'; ring.hidden = true; ring.dataset.hook = 'tour-ring';
  panel = document.createElement('section'); panel.className = 'tour'; panel.dataset.hook = 'tour';
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'tour-title');
  document.body.append(ring, panel); document.documentElement.classList.add('touring');
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    const act = b.dataset.t;
    if (act === 'end') { stop('skipped'); sayWhere(); }
    else if (act === 'finish') stop();
    else if (act === 'back') goTo(at.i - 1);
    else if (act === 'part') goTo(firstOf(b.dataset.part));
    else if (act === 'resume') goTo(at.i);
    else if (act === 'next') forward();
  });
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); if (STEPS[at.i]) { stop('skipped'); sayWhere(); } else stop(); } });
}
/** 下一步。要動手的那幾步，還沒做過就幫他按；找不到按鈕或已經在等，就直接往下走 */
function forward() {
  const step = STEPS[at.i], b = step.press && at.fresh && !at.busy ? find(step, step.press) : null;
  if (!b) { goTo(at.i + 1); return; }
  at.busy = true; b.click();
  if (at?.busy) draw();
}

// ---------- 說明 ----------
const factsOf = step => ({ name: step.page === 'chart' ? ctx.doc()?.name || '' : '', strategy: find(step, 'sim-strategy')?.selectedOptions?.[0]?.textContent || '' });

function draw() {
  const { i, here, busy } = at, step = STEPS[i], f = step && factsOf(step);
  panel.dataset.step = step ? step.id : 'end'; panel.dataset.here = here ? 1 : 0; panel.dataset.busy = busy ? 1 : 0;
  panel.className = `tour${step ? '' : ' end'}${here ? '' : ' away'}`;
  if (!step) { panel.innerHTML = ending(); return; }
  if (!here) {
    panel.innerHTML = `<h3 id="tour-title" tabindex="-1">導覽停在「${esc(step.title)}」</h3><div class="tour-foot"><button type="button" class="btn" data-t="end" data-hook="tour-end">結束導覽</button><button type="button" class="btn primary" data-t="resume" data-hook="tour-resume">回去接著看</button></div>`;
    return;
  }
  const list = step.list?.(f) || [], small = step.small?.(f);
  panel.innerHTML = `<header><div class="tour-parts" role="group" aria-label="跳到哪一段">${PARTS.map(p => `<button type="button" data-t="part" data-part="${p.id}" data-hook="tour-part" aria-pressed="${p.id === step.part}">${esc(p.name)}</button>`).join('')}</div>
      <button type="button" class="tour-x" data-t="end" data-hook="tour-end" aria-label="結束導覽" title="結束導覽">✕</button></header>
    <div class="tour-body"><h3 id="tour-title" tabindex="-1">${esc(step.title)}</h3>
      ${step.draw === 'candle' ? candleSvg(candle(ctx.doc())) : ''}
      ${step.text(f).map(t => `<p>${esc(t)}</p>`).join('')}
      ${list.length ? `<dl>${list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      ${small ? `<p class="tour-small">${esc(small)}</p>` : ''}</div>
    <div class="tour-foot"><span data-hook="tour-count" role="status">${busy && step.wait ? esc(step.wait) : `第 ${i + 1} 步，共 ${STEPS.length} 步`}</span>
      ${i ? '<button type="button" class="btn" data-t="back" data-hook="tour-back">上一步</button>' : ''}
      <button type="button" class="btn ${busy ? '' : 'primary'}" data-t="next" data-hook="tour-next">${busy ? '先看下一步' : step.press && at.fresh ? esc(step.go) : i === STEPS.length - 1 ? '走完了' : '下一步'}</button></div>`;
}
const ending = () => `<h3 id="tour-title" tabindex="-1">走完了，換你自己試試</h3>
  <p>接下來可以做的：</p><ul>${NEXT.map(([href, t, hook]) => `<li><a href="${href}" data-t="finish" data-hook="${hook}">${esc(t)}</a></li>`).join('')}</ul>
  <p class="tour-small">想再看一次，${PHONE.matches ? '最下面那一列' : '左邊下面'}有「新手導覽」。</p>
  <div class="tour-foot"><button type="button" class="btn" data-t="back" data-hook="tour-back">上一步</button><button type="button" class="btn primary" data-t="finish" data-hook="tour-finish">關掉</button></div>`;

/** K 棒示範圖：左邊是畫面上那檔最新一天的真數字，右邊是紅、綠各長什麼樣子 */
function candleSvg(c) {
  const fmt = v => String(+v.toFixed(2));
  const top = 20, tall = 72, y = v => top + tall * (1 - v);
  const bar = (x, up, lo, hi, w) => `<g class="${up ? 'up' : 'down'}"><path d="M${x} ${top}V${top + tall}"/><rect x="${x - w / 2}" y="${y(hi)}" width="${w}" height="${Math.max(2, y(lo) - y(hi))}"/></g>`;
  const t = (x, yy, text, where = 'middle') => `<text x="${x}" y="${yy}" text-anchor="${where}">${esc(text)}</text>`;
  const small = `${bar(232, true, 0.2, 0.8, 14)}${t(232, 108, '收盤較高')}${bar(290, false, 0.2, 0.8, 14)}${t(290, 108, '收盤較低')}`;
  if (!c) return `<svg class="tour-candle" viewBox="0 0 320 114" role="img" aria-label="紅色 K 棒是收盤較高，綠色是收盤較低">${small}</svg>`;
  const o = c.up ? c.from : c.to, z = c.up ? c.to : c.from, mid = v => Math.min(top + tall - 2, Math.max(top + 10, y(v) + 4));
  return `<svg class="tour-candle" data-hook="tour-candle" data-day="${esc(c.day)}" data-up="${c.up ? 1 : 0}" viewBox="0 0 320 114" role="img" aria-label="${esc(`${c.name} ${c.day}：開盤 ${fmt(c.open)}，最高 ${fmt(c.high)}，最低 ${fmt(c.low)}，收盤 ${fmt(c.close)}`)}">
    ${bar(92, c.up, c.from, c.to, 22)}${t(92, 13, `最高 ${fmt(c.high)}`)}${t(92, 108, `最低 ${fmt(c.low)}`)}${t(74, mid(o), `開盤 ${fmt(c.open)}`, 'end')}${t(110, mid(z), `收盤 ${fmt(c.close)}`, 'start')}<path class="cut" d="M192 12V104"/>${small}</svg>`;
}

// ---------- 找到要框的東西，跟著它走 ----------
/** 同一個 data-hook 別頁也可能有，只找這一步那一頁裡的 */
const find = (step, hook) => [...document.querySelectorAll(`[data-hook="page-${step.page}"] [data-hook="${hook}"]`)].find(el => el.getClientRects().length) || null;

function rectOf(els) {
  const box = els.map(el => el.getBoundingClientRect()), min = k => Math.min(...box.map(b => b[k])), max = k => Math.max(...box.map(b => b[k]));
  return { left: min('left'), top: min('top'), right: max('right'), bottom: max('bottom') };
}
const PAD = 5, SIDE = 12;
function follow() {
  if (!at) return;
  frame = requestAnimationFrame(follow);
  const step = STEPS[at.i];
  if (!step) { ring.hidden = true; panel.style.left = panel.style.top = ''; return; }
  const here = isHere(step, parseRoute(location.hash));
  if (here !== at.here) { at.here = here; at.seen = false; draw(); }
  if (!here) { ring.hidden = true; panel.style.left = panel.style.top = ''; return; }
  const els = step.hook.map(h => find(step, h)).filter(Boolean), f = JSON.stringify([factsOf(step), step.draw && candle(ctx.doc())?.day]);
  if (els.length && !at.seen) { at.seen = true; at.fresh = step.done ? !find(step, step.done) : false; at.spot = null; at.again = performance.now() + 800; draw(); bring(els); }
  else if (f !== at.facts) { const focus = panel.contains(document.activeElement); draw(); if (focus) panel.querySelector('h3').focus({ preventScroll: true }); }
  at.facts = f;
  if (at.again && els.length && performance.now() > at.again) { at.again = 0; bring(els); }      // 資料晚一點才讀完，位置會被推開
  if (at.fresh && step.done && find(step, step.done)) { goTo(at.i + 1); return; }
  place(els.length ? rectOf(els) : null);
}
/** 把要看的東西捲進畫面。手機的說明在下面，所以捲到最上面 */
function bring(els) {
  const view = els[0].closest('.view'), box = [view, view.parentElement].find(b => /auto|scroll/.test(getComputedStyle(b).overflowY) && b.scrollHeight > b.clientHeight);
  if (!box) return;
  const r = rectOf(els), b = box.getBoundingClientRect(), room = b.height - 2 * SIDE, tall = r.bottom - r.top;
  const up = PHONE.matches || STEPS[at.i].top;
  if (!up && r.top >= b.top + SIDE && r.bottom <= b.bottom - SIDE) return;
  const go = up || tall > room ? SIDE : (b.height - tall) / 2;
  if (Math.abs(r.top - b.top - go) > 4) box.scrollBy({ top: r.top - b.top - go, behavior: 'instant' });
}
function place(r) {
  const w = document.querySelector('.workspace').getBoundingClientRect();
  const on = r && { left: Math.max(w.left, r.left - PAD), top: Math.max(w.top, r.top - PAD), right: Math.min(w.right, r.right + PAD), bottom: Math.min(w.bottom, r.bottom + PAD) };
  ring.hidden = !on || on.right - on.left < 8 || on.bottom - on.top < 8;
  if (!ring.hidden) Object.assign(ring.style, { left: `${on.left}px`, top: `${on.top}px`, width: `${on.right - on.left}px`, height: `${on.bottom - on.top}px` });
  if (PHONE.matches) { panel.style.left = panel.style.top = ''; return; }
  // 電腦：放在框的旁邊。先算哪一邊擋到最少，之後就固定在那一邊
  const pw = panel.offsetWidth, ph = panel.offsetHeight, right = innerWidth - pw - SIDE, bottom = w.bottom - ph - SIDE;
  const q = ring.hidden ? { left: right, top: bottom, right, bottom } : on, y = v => Math.min(bottom, Math.max(SIDE, v)), x = v => Math.min(right, Math.max(SIDE, v));
  const spots = { right: [q.right + SIDE, q.top], below: [q.left, q.bottom + SIDE], above: [q.left, q.top - ph - SIDE], left: [q.left - pw - SIDE, q.top], edge: [right, q.top], corner: [right, bottom] };
  // 非擋不可的時候寧可擋右半邊：表格的代號、最重要的數字都在左邊
  const cover = k => { const l = x(spots[k][0]), t = y(spots[k][1]), n = Math.max(0, Math.min(l + pw, q.right) - Math.max(l, q.left)) * Math.max(0, Math.min(t + ph, q.bottom) - Math.max(t, q.top)); return l + pw / 2 < (q.left + q.right) / 2 ? n * 4 : n; };
  const size = `${innerWidth} ${innerHeight} ${ph} ${ring.hidden}`, pos = `${q.left} ${q.top} ${q.right} ${q.bottom}`, best = () => Object.keys(spots).reduce((a, k) => (cover(k) < cover(a) ? k : a));
  if (at.spot?.size !== size) at.spot = { size, pos, k: best(), still: 0 };
  else if (at.spot.pos !== pos) Object.assign(at.spot, { pos, still: 1 });
  else if (at.spot.still && ++at.spot.still > 10) { const k = best(); if (cover(k) * 1.5 < cover(at.spot.k)) at.spot.k = k; at.spot.still = 0; }      // 框停下來了：原來的位置擋到太多才換邊
  panel.style.left = `${Math.round(x(spots[at.spot.k][0]))}px`; panel.style.top = `${Math.round(y(spots[at.spot.k][1]))}px`;
}
