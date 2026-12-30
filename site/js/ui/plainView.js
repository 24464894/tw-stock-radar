// 選股頁最上面的「用一句話選股」：輸入框、範例，和每一段怎麼解讀。怎麼讀在 plain/，設條件在 screener.js 的 say()。
import { condText } from '../screener.js';
import { EXAMPLES } from '../plain/say.js';
import { MAX_TEXT } from '../plain/read.js';
import { esc } from './html.js';

/** 一段的結果：設好的條件，或為什麼沒有用到 */
function result(p) {
  if (p.state !== 'ok') return '';
  const set = p.conds.map(c => `<b>${esc(condText(c))}</b>`);
  if (p.market) set.push(`<b>${{ all: '上市＋上櫃', TWSE: '只看上市', TPEx: '只看上櫃' }[p.market]}</b>`);
  if (p.watch) set.push('<b>只看自選</b>');
  if (p.sort) set.push(`<b>${p.sort.dir < 0 ? '由大到小排序' : '由小到大排序'}</b>`);
  return `<span class="pl-set">${set.join(' ')}${p.count === undefined ? '' : `<small>${p.count.toLocaleString()} 檔</small>`}</span>`;
}
const row = (p, i) => `<li data-hook="plain-part" data-state="${p.state}" class="${p.state}">
  <span class="pl-say"><i aria-hidden="true">${p.state === 'ok' ? '✓' : p.state === 'ask' ? '?' : '✕'}</i>「${esc(p.text)}」</span>
  <div>${result(p)}${p.notes.length ? `<small data-hook="plain-note">${p.notes.map(esc).join('。')}。</small>` : ''}
  ${p.picks.length ? `<span class="chips tight">${p.picks.map(([show], k) => `<button type="button" class="chip-btn" data-hook="plain-pick" data-p="${i}" data-k="${k}">${esc(show)}</button>`).join('')}</span>` : ''}</div></li>`;

/** 最上面那一行：先說設好了幾個，再說漏了幾段 */
function headline(parts, done) {
  const left = parts.filter(p => p.state !== 'ok').length;
  if (!parts.length) return '還沒有寫條件。';
  if (!done) return '沒有設好任何條件，下面還是原來的結果。';
  return left ? `還有 ${left} 段沒有用到，所以結果會比你說的多。` : '每一段都設好了，可以在下面再改。';
}

/** el：放在哪裡。screener：選股頁的 Screener。onSet：條件設好之後要做的事，回傳符合幾檔。onSee：捲到結果。回傳 { say(句子), clear() } */
export function plainBox(el, screener, onSet, onSee) {
  let parts = [];
  el.innerHTML = `
    <div class="label">用一句話選股</div>
    <form class="pl-form" data-hook="plain">
      <input name="say" data-hook="plain-text" type="text" maxlength="${MAX_TEXT}" autocomplete="off" enterkeyhint="search" aria-label="用一句話寫條件" placeholder="例如：${esc(EXAMPLES[0])}">
      <button class="btn primary" data-hook="plain-run">幫我設條件</button>
    </form>
    <div class="chips tight pl-try"><span class="muted small">試試看</span>${EXAMPLES.map((x, i) => `<button type="button" class="chip-btn" data-hook="plain-example" data-x="${i}">${esc(x)}</button>`).join('')}</div>
    <div class="pl-read" data-hook="plain-read" role="status" hidden></div>`;
  const form = el.querySelector('form'), out = el.querySelector('.pl-read');
  function clear() { parts = []; out.hidden = true; out.innerHTML = ''; }
  function say(text) {
    form.elements.say.value = text;
    const r = screener.say(text); parts = r.parts;
    out.hidden = false; out.dataset.done = r.done; out.dataset.left = parts.filter(p => p.state !== 'ok').length;
    const n = r.done ? onSet(text) : null;
    out.innerHTML = `<p><b>${headline(parts, r.done)}</b>${n === null ? '' : `<button type="button" class="btn" data-hook="plain-see" data-n="${n}">看符合的 ${n.toLocaleString()} 檔 ↓</button>`}</p><ul>${parts.map(row).join('')}</ul>`;
  }
  form.onsubmit = e => { e.preventDefault(); say(form.elements.say.value.trim()); };
  el.addEventListener('click', e => {
    const x = e.target.closest('[data-x]'), pick = e.target.closest('[data-k]');
    if (e.target.closest('[data-hook="plain-see"]')) onSee();
    if (x) say(EXAMPLES[+x.dataset.x]);
    if (pick) say(parts[+pick.dataset.p].picks[+pick.dataset.k][1]);
  });
  return { say, clear };
}
