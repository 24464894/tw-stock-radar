// 策略編輯器：透明的 textarea 疊在上色過的文字上，加上行號和錯誤底線。
import { esc } from '../html.js';
import { tokenize, SERIES, FUNCS, RULES } from '../../strategy/lang.js';
import { isPine, paint as paintPine } from '../../strategy/pine/lint.js';

const names = t => new Set(Object.entries(t).flatMap(([k, d]) => [k, ...d.zh.map(z => z.toLowerCase())]));
const RULE = names(RULES), DATA = names(SERIES), FN = names(FUNCS);

const classOf = t => {
  if (t.t === 'comment') return 'c';
  if (t.t === 'num') return 'n';
  if (t.t === 'str') return 's';
  if (t.t === 'kw') return 'k';
  if (t.t === 'bad') return 'bad';
  if (t.t !== 'id') return '';
  const v = t.v.toLowerCase();
  return RULE.has(v) ? 'r' : FN.has(v) ? 'f' : DATA.has(v) ? 'd' : 'v';
};

export function highlight(source, errors = []) {
  // 先把每個字的顏色和錯誤底線記下來，再合併成一段一段的 span
  const cls = new Array(source.length).fill('');
  const words = isPine(source) ? paintPine(source) : tokenize(source, { comments: true });
  for (const t of words) {
    const c = t.cls ?? classOf(t);
    if (c) for (let i = t.pos; i < Math.min(t.end, source.length); i++) cls[i] = c;
  }
  let atEnd = false;
  for (const e of errors) {
    let any = false;
    for (let i = e.pos; i < Math.min(e.pos + e.len, source.length); i++) if (source[i] !== '\n') { cls[i] += ' err'; any = true; }
    if (!any) { if (e.pos > 0 && source[e.pos - 1] !== '\n') cls[e.pos - 1] += ' err'; else atEnd = true; }
  }
  let html = '', i = 0;
  while (i < source.length) {
    let j = i; while (j < source.length && cls[j] === cls[i]) j++;
    const text = esc(source.slice(i, j));
    html += cls[i] ? `<span class="${cls[i].split(' ').filter(Boolean).map(c => `t-${c}`).join(' ')}">${text}</span>` : text;
    i = j;
  }
  return html + (atEnd ? '<span class="t-err"> </span>' : '') + '\n';
}

export function createEditor(root, { onInput, onRun, onSave, maxLength, label = '策略內容' }) {
  root.innerHTML = `<div class="ed"><div class="ed-lines" aria-hidden="true"></div><div class="ed-body"><pre class="ed-hl" aria-hidden="true"></pre>
    <textarea class="ed-ta" data-hook="st-source" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" maxlength="${maxLength}" aria-label="${label}"></textarea></div></div>`;
  const ta = root.querySelector('textarea'), hl = root.querySelector('.ed-hl'), ln = root.querySelector('.ed-lines');
  let errors = [];
  const sync = () => { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; ln.scrollTop = ta.scrollTop; };
  function paint() {
    hl.innerHTML = highlight(ta.value, errors);
    const bad = new Set(errors.map(e => e.line)), n = ta.value.split('\n').length;
    ln.innerHTML = Array.from({ length: n }, (_, i) => `<span class="${bad.has(i + 1) ? 'bad' : ''}">${i + 1}</span>`).join('');
    sync();
  }
  ta.addEventListener('scroll', sync);
  ta.addEventListener('input', () => { errors = []; paint(); onInput(ta.value); });
  ta.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'Enter') { e.preventDefault(); onRun(); }
    if (e.key.toLowerCase() === 's') { e.preventDefault(); onSave(); }
  });
  return {
    get value() { return ta.value; },
    set(v) { ta.value = v; errors = []; paint(); ta.scrollTop = 0; },
    /** 整份換掉，但還可以復原 (Ctrl+Z) */
    replace(text) {
      ta.focus(); ta.select();
      if (!document.execCommand?.('insertText', false, text)) ta.value = text;
      errors = []; paint(); ta.setSelectionRange(0, 0); ta.scrollTop = 0; sync();
    },
    setErrors(list) { errors = list; paint(); },
    jump(e) { ta.focus(); ta.setSelectionRange(e.pos, e.pos + e.len); },
    /** 在游標的位置插入文字（保留復原 Ctrl+Z） */
    insert(text) {
      ta.focus();
      const before = ta.value.slice(0, ta.selectionStart);
      const pad = before && !/[\s(\[]$/.test(before) ? ' ' : '';
      if (!document.execCommand?.('insertText', false, pad + text)) {
        ta.setRangeText(pad + text, ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    },
  };
}
