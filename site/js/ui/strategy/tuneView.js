// 試不同數字：選哪幾個數字、從多少試到多少，和試完之後的結果。策略頁和模擬交易共用 (runPanel.js)。
// 找數字、組合在 strategy/tune.js，怎麼算在 strategy/tuneRun.js，名次和提醒在 strategy/tuneResult.js。
import { knobs, suggest, valuesOf, combine, canOrder, say, sayAll, MAX_RUNS } from '../../strategy/tune.js';
import { SHARES, MIN_DAYS } from '../../strategy/tuneRun.js';
import { judge, findings, BY, FLAG, FEW } from '../../strategy/tuneResult.js';
import { isPine } from '../../strategy/compileAny.js';
import { heatColor } from '../../market.js';
import { num, numPct as pct } from '../../format.js';
import { esc, cls as tone } from '../html.js';
import { token, rgb } from '../theme.js';

const SHOW = { ret: '報酬', dd: '最大回落', n: '交易筆數' };
const ROWS = 10;      // 表格列出挑選段的前幾名
const HOW_PINE = '這份程式沒有可以試的數字。把想試的數字改成 input，例如 <code>input.int(14, "天數")</code>，就會出現在這裡。';

/**
 * 設定的那一塊。getSource() 是現在的策略文字（有錯是 null），start({ knobs, source, runs, sources, values, share }) 開始跑。
 * 回傳 { toggle(), sync() 策略改過了，重新找一次數字 }
 */
export function tuneForm(box, button, { getSource, start }) {
  let source = null, list = [], pick = [0, null], range = [], order = null, share = 70;
  box.hidden = true;
  box.className = 'tn'; box.dataset.hook = 'tune-box';

  const twin = k => list.some(x => x !== k && say(x, x.value) === say(k, k.value));      // 布林上軌(20, 2) 有兩個數字可以換，要說是哪一個
  const option = (k, i, on) => `<option value="${i}" ${on ? 'selected' : ''}>${esc(say(k, k.value))}${twin(k) ? `，換 ${k.value}` : ''}${k.spans.length > 1 ? `（${k.spans.length} 個地方一起換）` : ''}</option>`;
  function row(slot) {
    const k = list[pick[slot]], r = range[pick[slot]];
    const field = (key, label) => `<label>${label}<input type="number" step="any" data-slot="${slot}" data-k="${key}" data-hook="tune-${key}" value="${r[key]}"></label>`;
    return `<div class="tn-row"><label class="tn-what">${slot ? '第二個數字' : '換哪個數字'}<select data-slot="${slot}" data-hook="tune-pick">${slot ? `<option value="">只換一個</option>` : ''}${list.map((x, i) => (slot && i === pick[0] ? '' : option(x, i, i === pick[slot]))).join('')}</select></label>
      ${k ? `<div class="tn-range">${field('from', '從')}${field('to', '到')}${k.options ? '' : field('step', '每次加')}</div>` : ''}</div>`;
  }
  /** 現在填的 → { values, runs, sources, skipped } 或 { error } */
  function plan() {
    try {
      const used = pick.filter(i => i !== null).map(i => list[i]), values = used.map(k => valuesOf(k, range[list.indexOf(k)])), can = canOrder(used, values);
      return { knobs: used, values, can, ...combine(source, used, values, { order: can && order !== false }) };
    } catch (err) { return { error: err.message }; }
  }
  function draw() {
    if (!list.length) { box.innerHTML = `<p class="muted" data-hook="tune-none">${isPine(source) ? HOW_PINE : '這個策略裡沒有可以試的數字。'}</p>`; return; }
    box.innerHTML = `<p class="muted">同一套規則換不同的數字各跑一次。前面一段時間拿來挑，後面一段拿來檢查，看挑出來的是真的有用，還是剛好。</p>
      ${row(0)}${list.length > 1 ? row(1) : ''}
      <div class="tn-row"><label>怎麼切<select data-hook="tune-share">${SHARES.map(s => `<option value="${s}" ${s === share ? 'selected' : ''}>前 ${s}% 挑，後 ${100 - s}% 驗證</option>`).join('')}</select></label>
        <label class="check" data-box="order" hidden><input type="checkbox" data-hook="tune-order"> <span></span></label></div>
      <div class="toolbar"><button type="button" class="btn primary" data-hook="tune-run">開始試</button><span class="muted" data-hook="tune-count" role="status"></span></div>`;
    count();
  }
  function count() {
    const p = plan(), say = box.querySelector('[data-hook=tune-count]'), tick = box.querySelector('[data-box=order]');
    box.querySelector('[data-hook=tune-run]').disabled = Boolean(p.error);
    say.textContent = p.error || `一共 ${p.runs.length} 組${p.skipped ? `，跳過 ${p.skipped} 組` : ''}。最多 ${MAX_RUNS} 組`;
    say.classList.toggle('warn-text', Boolean(p.error)); say.dataset.n = p.error ? '' : p.runs.length;
    const used = pick.filter(i => i !== null).map(i => list[i]);
    if (!p.error) tick.hidden = !p.can;
    if (tick.hidden) return;
    const [a, b] = used[0].value < used[1].value ? used : [used[1], used[0]];
    tick.querySelector('span').textContent = `跳過「${a.title}」沒有比「${b.title}」小的組合`;
    tick.querySelector('input').checked = order !== false;
  }
  /** 重新找數字。還是那幾個數字的話，留著填好的範圍 */
  function read(src) {
    const next = knobs(src), same = next.length === list.length && next.every((k, i) => k.pre === list[i].pre || k.title === list[i].title);
    range = next.map((k, i) => (same ? range[i] : suggest(k, src)));
    if (!same) { pick = [0, next.length > 1 && next[1].length && next[0].length ? 1 : null]; order = null; }
    list = next; source = src;
    draw();
  }
  box.addEventListener('change', e => {
    const { slot, k } = e.target.dataset, h = e.target.dataset.hook;
    if (h === 'tune-share') share = Number(e.target.value);
    if (h === 'tune-order') order = e.target.checked;
    if (h === 'tune-pick') { pick[slot] = e.target.value === '' ? null : Number(e.target.value); if (pick[1] === pick[0]) pick[1] = null; draw(); box.querySelector(`select[data-slot="${slot}"]`).focus(); return; }
    if (k) range[pick[slot]] = { ...range[pick[slot]], [k]: e.target.value };
    count();
  });
  box.addEventListener('input', e => { const { slot, k } = e.target.dataset; if (k) { range[pick[slot]] = { ...range[pick[slot]], [k]: e.target.value }; count(); } });
  box.addEventListener('click', e => {
    if (!e.target.closest('[data-hook=tune-run]')) return;
    const now = getSource(); if (now === null) return;
    if (now !== source) read(now);
    const p = plan(); if (!p.error) start({ ...p, source, share });
  });
  const open = on => { box.hidden = !on; button.setAttribute('aria-expanded', on); };
  open(false);
  return {
    toggle() { if (!box.hidden) { open(false); return; } const now = getSource(); if (now === null) return; if (now !== source) read(now); open(true); },
    sync(now) { if (!box.hidden && now !== source) read(now); },
  };
}

/** 結果。job 是 start() 收到的那一包，r 是 tuner.js 的結果。title 是股票範圍，use(source, 這一組的寫法) 放進策略，credit 是來源文字 */
export function drawTune(out, job, r, { title, use, credit }) {
  const { knobs: ks, values } = job, two = ks.length === 2, unit = i => (i ? '驗證段' : '挑選段'), part = (row, i) => (i ? row.b : row.a);
  const isNow = row => row.v.every((v, i) => v === ks[i].value);
  let by = 'ret', show = 'ret', j = judge(r.rows, by), chosen = j.list[0];
  const color = { up: rgb(token('--heat-up')), mid: rgb(token('--heat-mid')), down: rgb(token('--heat-down')), none: rgb(token('--heat-none')) }, deep = { ...color, up: rgb(token('--accent-tag')) };
  const read = (p, k = show) => (k === 'n' ? num(p.n, 0) : pct(p[k])), brief = p => (show === 'n' ? num(p.n, 0) : `${p[show] > 0 ? '+' : ''}${Math.abs(p[show]) >= 10 ? p[show].toFixed(0) : p[show].toFixed(1)}`);
  const find = at => j.list.findIndex(x => x.at.every((k, d) => k === at[d]));

  out.innerHTML = `<div class="card st-res tn-res" data-hook="tune-result" data-n="${j.list.length}" data-from="${r.parts[0].start}" data-split="${r.parts[1].start}" data-to="${r.parts[1].end}">
    <h3>試不同數字 <span class="muted small">${title}，${j.list.length} 組</span></h3>
    <div class="tn-parts">${r.parts.map((p, i) => `<div class="stat"><span>${i ? '② 驗證段，拿來檢查' : '① 挑選段，拿來挑'}</span><b>${p.days} 個交易日</b><small>${p.start} 到 ${p.end}${p.bench === null ? '' : `。${esc(r.bench)} ${pct(p.bench)}`}</small></div>`).join('')}</div>
    <div class="note st-caution"><b>先看這裡</b><ul data-hook="tune-findings"></ul></div>
    <div class="tn-bar"><div class="tn-show" role="group" aria-label="格子裡放什麼">${Object.entries(SHOW).map(([k, v]) => `<button type="button" class="chip-btn" data-show="${k}" data-hook="tune-show">${v}</button>`).join('')}</div>
      <label>挑選段照什麼排<select data-hook="tune-by">${Object.entries(BY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div>
    <div class="tn-maps ${two ? '' : 'one'}"></div>
    <p class="muted small" data-hook="tune-legend"></p>
    <div class="tn-pick" data-hook="tune-chosen" aria-live="polite"></div>
    <div class="label st-gap">挑選段的前 ${ROWS} 名，到了驗證段怎麼樣</div>
    <div class="table-wrap"><table class="grid tn-list"><thead><tr><th>挑選段名次</th><th>數字</th><th>① 報酬</th><th>② 報酬</th><th>① 最大回落</th><th>② 最大回落</th><th>① 筆數</th><th>② 筆數</th><th>驗證段名次</th><th>要注意</th></tr></thead><tbody></tbody></table></div>
    <details class="st-how"><summary>這是怎麼試的、有什麼限制</summary><ul>
      <li><b>切成兩段：</b>每一組在兩段各自從頭開始，本金一樣、手上沒有股票。挑選段完全看不到後面的資料，驗證段開始以前的股價只拿來算指標。</li>
      <li><b>從同一天開始比：</b>${isPine(job.source) ? 'Pine 沒辦法事先知道指標要累積幾天，天數長的那幾組，一開始會有一段沒有交易。' : '從天數最長的那一組算得出訊號的那天開始，每一組都一樣。'}</li>
      <li><b>跟單獨回測一樣：</b>買賣規則、手續費、稅、滑價都跟「開始回測」相同。把一組數字放進策略，選同一段日期回測，會得到一樣的結果。</li>
      <li><b>四種提醒：</b>「${FLAG.loss}」是挑選段賺、驗證段賠。「${FLAG.drop}」是名次從前半掉到後半。「${FLAG.lonely}」是比旁邊幾組的中間值高很多。「${FLAG.few}」是挑選段不到 ${FEW[0]} 筆，或驗證段不到 ${FEW[1]} 筆。沒有提醒也不代表會賺。</li>
      <li><b>為什麼最多兩個數字、${MAX_RUNS} 組：</b>一起試的數字越多，越容易湊出剛好符合過去的組合，跑起來也會很久。每一段最少要 ${MIN_DAYS} 個交易日。</li>
    </ul></details>
    ${credit}</div>`;
  const $ = s => out.querySelector(s);

  /** 一段的格子怎麼畫。顏色的深淺只跟同一段比 */
  function cellOf(i) {
    const all = j.list.map(x => part(x, i)[show]), max = Math.max(1, ...all.map(Math.abs)), paint = v => (show === 'ret' ? heatColor(v, max, color) : heatColor(Math.abs(v), max, deep));
    return at => {
      const n = find(at), x = j.list[n];
      if (!x) return '<td class="off"></td>';
      const p = part(x, i);
      return `<td><button type="button" data-run="${n}" data-hook="tune-cell" data-part="${i}" data-v="${p[show]}" ${i ? 'tabindex="-1"' : ''} class="${isNow(x) ? 'now' : ''} ${n === 0 ? 'top' : ''} ${x === chosen ? 'on' : ''}" style="background:${paint(p[show])}" aria-label="${esc(sayAll(ks, x.v))}，${unit(i)}${SHOW[show]} ${read(p)}">${brief(p)}</button></td>`;
    };
  }
  function maps() {
    const heads = vs => vs.map(v => `<th scope="col">${v}</th>`).join(''), box = [0, 1].map(cellOf);
    const table = (cap, corner, head, rows) => `<div class="tn-map"><div class="label">${cap}</div><div class="tn-scroll"><table><thead><tr><th class="tn-corner">${corner}</th>${head}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
    $('.tn-maps').innerHTML = two
      ? [0, 1].map(i => table(`${i ? '②' : '①'} ${unit(i)}的${SHOW[show]}`, `${esc(ks[0].title)} ↓<br>${esc(ks[1].title)} →`, heads(values[1]), values[0].map((v, a) => `<tr><th scope="row">${v}</th>${values[1].map((_, b) => box[i]([a, b])).join('')}</tr>`).join(''))).join('')
      : table(SHOW[show], esc(ks[0].title), heads(values[0]), [0, 1].map(i => `<tr><th scope="row">${i ? '②' : '①'} ${unit(i)}</th>${values[0].map((_, a) => box[i]([a])).join('')}</tr>`).join(''));
    $('[data-hook=tune-legend]').textContent = `${show === 'ret' ? '格子裡是報酬 %，紅的賺、綠的賠。兩段長短不同，顏色深淺各看各的。' : show === 'dd' ? '格子裡是從最高點跌下來最多幾 %，越藍跌越深。' : '格子裡是買了幾次，越藍越多次。'}★ 是挑選段第 1 名，虛線框是策略現在的數字。點一格看細節。`;
    out.querySelectorAll('[data-show]').forEach(b => { const on = b.dataset.show === show; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
  }
  function detail() {
    const x = chosen, line = (name, f, good) => `<tr><th scope="row">${name}</th>${[0, 1].map(i => { const v = f(part(x, i), i); return `<td class="${good ? tone(part(x, i).ret) : ''}">${v}</td>`; }).join('')}</tr>`;
    $('.tn-pick').innerHTML = `<div><b data-hook="tune-name">${esc(sayAll(ks, x.v))}</b>${isNow(x) ? '<span class="tag">現在的數字</span>' : ''}${x.flags.map(f => `<span class="tag tn-flag" data-hook="tune-flag" data-flag="${f}">${FLAG[f]}</span>`).join('')}</div>
      <table><thead><tr><th></th><th scope="col">① 挑選段</th><th scope="col">② 驗證段</th></tr></thead><tbody>
      ${line('報酬', p => pct(p.ret), true)}${line('最大回落', p => pct(p.dd))}${line('交易筆數', p => num(p.n, 0))}${line('勝率', p => (p.win === null ? '—' : `${num(p.win, 0)}%`))}${line('獲利因子', p => num(p.pf))}${line('名次', (_, i) => `${x.rank[i]} / ${j.list.length}`)}</tbody></table>
      ${x.near === null ? '' : `<p class="muted small">旁邊幾組在挑選段的中間值是 ${pct(x.near)}。</p>`}
      ${isNow(x) ? '' : '<button type="button" class="btn" data-hook="tune-use">把這組放進策略</button>'}`;
    out.querySelectorAll('[data-run]').forEach(b => b.classList.toggle('on', j.list[+b.dataset.run] === x));
  }
  function list() {
    const top = j.list.slice(0, ROWS), now = j.list.find(isNow), rows = now && !top.includes(now) ? [...top, now] : top;
    $('.tn-list tbody').innerHTML = rows.map(x => `<tr data-run="${j.list.indexOf(x)}" data-hook="tune-row" data-a="${x.a.ret}" data-b="${x.b.ret}"><td>${x.rank[0]}</td><td>${esc(sayAll(ks, x.v))}${isNow(x) ? '<span class="tag">現在的數字</span>' : ''}</td>
      <td class="${tone(x.a.ret)}">${pct(x.a.ret)}</td><td class="${tone(x.b.ret)}">${pct(x.b.ret)}</td><td>${pct(x.a.dd)}</td><td>${pct(x.b.dd)}</td><td>${num(x.a.n, 0)}</td><td>${num(x.b.n, 0)}</td><td>${x.rank[1]}</td><td>${x.flags.map(f => FLAG[f]).join('、') || '—'}</td></tr>`).join('');
  }
  const said = () => { $('[data-hook=tune-findings]').innerHTML = findings(ks, r, j).map(t => `<li>${esc(t)}</li>`).join(''); };
  function draw() { maps(); detail(); list(); said(); }
  draw();

  const card = out.firstElementChild;
  card.addEventListener('click', e => {
    const s = e.target.closest('[data-show]'), c = e.target.closest('[data-run]');
    if (s) { show = s.dataset.show; maps(); } else if (c) { chosen = j.list[+c.dataset.run]; detail(); } else if (e.target.closest('[data-hook=tune-use]')) use(job.sources[job.runs.findIndex(x => x.v.every((v, i) => v === chosen.v[i]))], sayAll(ks, chosen.v));
  });
  $('[data-hook=tune-by]').onchange = e => { by = e.target.value; j = judge(r.rows, by); chosen = j.list[0]; draw(); };
}
