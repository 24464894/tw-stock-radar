// 策略頁的「用指標當條件」：選一個指標、比法、放在買進或賣出，幫使用者寫進策略。也畫出策略裡已經放了哪些自己寫的指標。
// 可以選哪些、怎麼寫在 strategy/picks.js，寫進策略在 strategy/wire.js。
import { picks, pick, cleanPick } from '../../strategy/picks.js';
import { OPS, ownPick, addCondition, usedIndicators, refresh } from '../../strategy/wire.js';
import { isPine } from '../../strategy/compileAny.js';
import { inputFields } from '../../strategy/pine/runner.js';
import { mine, loading } from '../../indicator/list.js';
import { chartParams } from '../../workbench.js';
import { dialog } from '../widgets.js';
import { inputsDialog } from '../indicatorView.js';
import { esc } from '../html.js';
import { highlight } from './editor.js';

const SIDES = { buy: '買進', sell: '賣出' };
const HOW = { and: '跟原本的條件都要成立（而且）', or: '跟原本的條件有一個成立就算（或）', only: '只用這個，換掉原本的條件' };

/** 打開選單。source 是現在的策略，want 是先選好的指標。按確定回傳 { source, text, note, side }，取消是 null */
export function pickIndicator(source, want = null) {
  const pine = isPine(source), own = mine(), groups = picks(pine), builtin = new Set(groups.flatMap(g => g[1].map(p => p.key)));
  const item = own.find(m => m.id === want), start = item ? item.key : builtin.has(want) ? want : 'kd';
  let what, d, p = {}, fields = [], turn = 0;      // what：選的是哪一個；d：它有哪些線和參數；p：調過的參數；fields：自己寫的指標有哪些參數可以調

  const option = (v, text, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(text)}</option>`;
  const radios = (name, list, on) => `<div class="pk-radios" role="radiogroup">${Object.entries(list).map(([k, t]) => `<label><input type="radio" name="${name}" value="${k}" data-hook="pick-${name}-${k}" ${k === on ? 'checked' : ''}>${t}</label>`).join('')}</div>`;
  return dialog({ title: '用指標當條件', ok: '加進策略',
    body: `<div class="pk">
      <label>指標<select name="what" data-hook="pick-what">
        <optgroup label="我的指標">${own.map(m => option(m.key, m.name, m.key === start)).join('') || `<option disabled>${loading() ? '讀取中…' : '還沒有。到個股線圖按「寫指標」'}</option>`}</optgroup>
        ${groups.map(([g, list]) => `<optgroup label="${g}">${list.map(x => option(x.key, `${x.label}${x.no ? '（不能用）' : ''}`, x.key === start)).join('')}</optgroup>`).join('')}</select></label>
      <div data-pk="params"></div>
      <div data-pk="cond"></div>
      <div class="pk-where"><b>放在</b>${radios('side', SIDES, 'buy')}${radios('how', HOW, 'and')}</div>
      <pre class="pk-code" data-hook="pick-code" aria-label="會加進去的內容"></pre>
      <p class="muted small" data-pk="note"></p></div>`,
    onReady: dlg => {
      const $ = s => dlg.querySelector(s), form = $('form');
      dlg.classList.add('pk-dlg');
      form.elements.what.addEventListener('change', choose);
      form.addEventListener('input', e => { if (e.target.name !== 'what') sync(e.target); });
      $('[data-pk=params]').addEventListener('click', async e => {
        if (!e.target.closest('[data-tune]')) return;
        const got = await inputsDialog(d.label, fields, p); if (got) { p = got; params(); preview(); }
      });
      choose();

      function choose() {
        const v = form.elements.what.value, m = own.find(x => x.key === v), my = ++turn;
        fields = [];
        if (m) {
          what = { name: m.name, source: m.source }; d = { ...ownPick(m.name, m.source), params: [] }; p = chartParams(m.key) || {};
          if (!d.no) inputFields(m.source).then(f => { if (my === turn) { fields = f; params(); } }, () => {});
        } else { what = { key: v }; d = pick(v, pine); p = cleanPick(d.params, chartParams(v)); }
        params(); cond(); preview();
      }
      function params() {
        $('[data-pk=params]').innerHTML = d.params.length ? `<div class="dlg-grid">${d.params.map(q => `<label>${q.label}${q.options ? `<select name="p_${q.k}">${q.options.map(([k, t]) => option(k, t, k === p[q.k])).join('')}</select>` : `<input type="number" name="p_${q.k}" value="${p[q.k]}" min="${q.min}" max="${q.max}" step="${q.step}">`}</label>`).join('')}</div>`
          : fields.length ? `<p class="small pk-own"><button type="button" class="btn sm" data-tune data-hook="pick-tune">調參數</button> <span class="muted">${fields.slice(0, 6).filter(f => f.type !== 'color').map(f => `${esc(f.label)} ${esc(p[f.k] ?? f.def)}`).join('、')}</span></p>` : '';
      }
      function cond() {
        const el = $('[data-pk=cond]'); if (d.no) { el.innerHTML = `<div class="msg err" data-hook="pick-no">${esc(d.no)}</div>`; return; }
        const [a, op, b] = d.first, nums = d.lines.filter(l => l.kind !== 'bool'), num = typeof b === 'number' ? b : 0, line = l => [l.id, l.label], close = d.price ? [['close', '收盤']] : [];
        el.innerHTML = `<div class="pk-cond"><select name="a" data-hook="pick-a" aria-label="左邊">${[...d.lines.map(line), ...close].map(([k, t]) => option(k, t, k === a)).join('')}</select>
          <select name="op" data-hook="pick-op" aria-label="怎麼比">${Object.entries(OPS).map(([k, t]) => option(k, t, k === (op || '>'))).join('')}</select>
          <select name="b" data-hook="pick-b" aria-label="右邊">${option('#', '這個數字', typeof b === 'number' || b === undefined)}${[...nums.map(line), ...close].map(([k, t]) => option(k, t, k === b)).join('')}</select>
          <input type="number" name="n" data-hook="pick-n" step="any" value="${num}" aria-label="數字"></div>`;
        shape();
      }
      /** 訊號自己就是條件，不用再比 */
      function shape() {
        const f = form.elements, bool = d.lines.find(l => l.id === f.a.value)?.kind === 'bool';
        f.op.hidden = f.b.hidden = bool; f.n.hidden = bool || f.b.value !== '#';
        dlg.dataset.bool = bool;
      }
      function sync(el) {
        if (el.name.startsWith('p_')) p = cleanPick(d.params, Object.fromEntries(d.params.map(q => [q.k, form.elements[`p_${q.k}`].value])));
        if (['a', 'b'].includes(el.name)) shape();
        preview();
      }
      function preview() {
        const code = $('.pk-code'), note = $('[data-pk=note]');
        let text = '', more = '';
        try { const r = build(form); text = r.text; more = r.note; } catch (err) { text = ''; more = d.no ? '' : err.message; }
        code.hidden = !text; code.innerHTML = highlight(text).trimEnd();
        note.textContent = [more, d.note, d.no ? '' : '策略用沒有還原除權息的股價算。線圖打開「還原股價」時，數字會不一樣。', what.name && !d.no ? '放進去的是現在這一份。之後改了指標，策略不會自己跟著變，會問你要不要換。' : ''].filter(Boolean).join(' ');
      }
    },
    collect: form => { if (d.no) throw new Error(d.no); const r = build(form); return { ...r, side: form.elements.side.value }; } });

  function build(form) {
    if (d.no) throw new Error(d.no);
    const f = form.elements, bool = d.lines.find(l => l.id === f.a.value)?.kind === 'bool';
    return addCondition(source, { what: { ...what, p }, side: f.side.value, how: f.how.value, cond: bool ? [f.a.value] : [f.a.value, f.op.value, f.b.value === '#' ? (f.n.value === '' ? '' : Number(f.n.value)) : f.b.value] });
  }
}

/** 編輯器下面：這個策略放了哪些自己寫的指標。onSwap(新的整份策略, 名稱) 換成新的內容；onError(訊息) */
export function drawUsed(el, source, { onSwap, onError }) {
  const list = usedIndicators(source, mine()); el.hidden = !list.length; if (!list.length) { el.innerHTML = ''; return; }
  const SAY = { same: '跟你存的一樣', changed: '你後來改過這個指標，策略還是用放進來時的那一份', gone: loading() ? '' : '在你的指標裡找不到（可能改名或刪掉了），不影響策略' };
  el.innerHTML = `<div class="label">放在這個策略裡的指標</div><ul>${list.map((u, i) => `<li data-hook="used-indicator" data-state="${u.state}"><b>${esc(u.name)}</b><span class="muted">${SAY[u.state]}</span>${u.state === 'changed' ? `<button class="btn sm" data-swap="${i}" data-hook="used-swap">換成新的</button>` : ''}</li>`).join('')}</ul>`;
  el.onclick = e => {
    const u = list[e.target.closest('[data-swap]')?.dataset.swap]; if (!u) return;
    try { onSwap(refresh(source, u, mine()), u.name); } catch (err) { onError(err.message); }
  };
}
/** 給別人看策略內容時，附在後面的指標程式另外列 */
export const attachedCode = list => list.map(a => `<details class="sh-ind" data-hook="shared-indicator"><summary>策略用到的指標：${esc(a.name)}</summary><pre class="sh-code" tabindex="0" aria-label="指標程式">${highlight(a.source)}</pre></details>`).join('');
