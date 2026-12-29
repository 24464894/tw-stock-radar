// 上方選單：展開和收合、現在在哪一頁。有哪些項目、怎麼分組寫在 index.html。
let nav = null;
const groups = () => [...nav.querySelectorAll('details')];

function close(except = null) { for (const g of groups()) if (g !== except) g.open = false; }
/** 對齊按鈕的左邊，超出畫面就往左移 */
function place(g) {
  const at = g.querySelector('summary').getBoundingClientRect(), menu = g.querySelector('.nav-menu');
  menu.style.top = `${at.bottom + 4}px`;
  menu.style.left = `${Math.max(8, Math.min(at.left, document.documentElement.clientWidth - menu.offsetWidth - 8))}px`;
}
function toggle(g, on = !g.open) { close(g); g.open = on; if (on) place(g); }

/** 亮起現在這一頁，和它所在的那一組 */
export function markNav(id) {
  for (const a of document.querySelectorAll('[data-nav]')) {
    const on = a.dataset.nav === id;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  if (!nav) return;
  for (const g of groups()) g.classList.toggle('active', Boolean(g.querySelector('.active')));
  const on = nav.querySelector(':scope > .active'); if (on) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - nav.clientWidth / 2;   // 很窄的螢幕放不下時，把現在這頁捲進來
}
/** 策略頁底下的分頁，選單要亮哪一個。r 是 parseStrategyRoute 的結果 */
export const strategyNav = r => (r.tab === 'review' ? 'admin' : r.tab === 'mine' ? 'strategy' : r.kind === 'indicator' ? 'shared-ind' : 'shared');
/** 這一項在選單的哪裡：['策略', '我的策略']，沒有分組的只有一個 */
export function menuPath(id) {
  const a = nav?.querySelector(`[data-nav="${id}"]`), text = el => (el?.firstChild?.textContent || '').trim();
  if (!a) return [];
  const g = a.closest('details');
  return g ? [text(g.querySelector('summary')), text(a.querySelector('b'))] : [text(a)];
}

export function bindNav(el) {
  if (!el) return;                    // 剛改版時瀏覽器可能還留著舊的 index.html
  nav = el;
  nav.addEventListener('click', e => {
    const s = e.target.closest('summary'), a = e.target.closest('a');
    if (s) { e.preventDefault(); toggle(s.parentElement); }
    if (a) { close(); if (a.hash === location.hash) markNav(a.dataset.nav); }     // 網址沒變就不會換頁，要自己亮起來
  });
  // 鍵盤：Enter 或空白鍵開關（瀏覽器內建），上下鍵在裡面移動，Esc 關掉
  nav.addEventListener('keydown', e => {
    const g = e.target.closest('details'); if (!g || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    if (!g.open) toggle(g, true);
    const list = [...g.querySelectorAll('.nav-menu a')], i = list.indexOf(e.target), last = list.length - 1;
    list[{ Home: 0, End: last, ArrowDown: i < 0 || i === last ? 0 : i + 1, ArrowUp: i <= 0 ? last : i - 1 }[e.key]].focus();
  });
  document.addEventListener('keydown', e => {
    const g = e.key === 'Escape' && groups().find(x => x.open); if (!g) return;
    if (g.contains(document.activeElement)) g.querySelector('summary').focus();
    close();
  });
  nav.addEventListener('focusout', e => { if (e.relatedTarget && !e.target.closest('details')?.contains(e.relatedTarget)) close(); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#main-nav details[open]')) close(); }, true);
  nav.addEventListener('scroll', () => close());
  window.addEventListener('resize', () => close());
  window.addEventListener('hashchange', () => close());
}
