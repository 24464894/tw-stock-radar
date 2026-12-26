// 管理頁的「功能連動表」。內容和檢查用同一份 featureMap.js，所以這裡寫的跟發佈前檢查的不會不一樣。
import { FEATURES, COLUMNS, FEATURE, nameOf, cell, cells, missing, counts } from '../featureMap.js';
import { esc } from './html.js';

const MARK = { ok: '✓', todo: '！', no: '–', self: '' }, WORD = { ok: '已連動', todo: '還沒接', no: '不用接' };
const box = document.createElement('div');          // 管理頁搜尋會員時會整頁重畫，這一塊留著，打開的說明才不會關掉
let drawn = false;

export function renderMap(at, release) {
  at.append(box);
  if (drawn) return;
  drawn = true;
  const n = counts(), todo = missing();
  box.innerHTML = `<div class="card fm" data-hook="feature-map" data-ok="${n.ok}" data-todo="${n.todo}">
    <h3>功能連動表 <small class="muted">Feature map</small></h3>
    <p class="muted">橫的一列是一個功能，每一欄是它該考慮要不要連的功能。加新功能時沒有填滿，或打勾的地方按下去沒有真的連到，網站就不會發佈。</p>
    <div class="fm-sum"><span class="ok"><b>${n.ok}</b> ${WORD.ok}</span><span class="todo"><b>${n.todo}</b> ${WORD.todo}</span><span class="no"><b>${n.no}</b> ${WORD.no}</span></div>
    <p class="fm-check" data-hook="feature-check" data-state="loading">讀取檢查結果中…</p>
    ${todo.length ? `<h4>${WORD.todo}</h4><ul class="fm-todo">${todo.map(([f, col, why]) => `<li data-hook="feature-todo"><b>${f.name} → ${nameOf(col)}</b><span>${why}</span></li>`).join('')}</ul>` : ''}
    <h4>全部</h4>
    <div class="table-wrap fm-wrap"><table class="grid fm-table"><thead><tr><th>功能</th>${COLUMNS.map(c => `<th>${nameOf(c)}</th>`).join('')}</tr></thead>
      <tbody>${FEATURES.map(f => `<tr data-hook="feature-row" data-id="${f.id}"><th scope="row"><button type="button" data-f="${f.id}">${f.name}</button></th>${COLUMNS.map(c => { const x = cell(f, c); return `<td class="${x.state}">${x.state === 'self' ? '' : `<button type="button" data-f="${f.id}" data-c="${c}" title="${esc(x.how)}" aria-label="${f.name} → ${nameOf(c)}：${WORD[x.state]}，${esc(x.how)}">${MARK[x.state]}</button>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="fm-one" data-hook="feature-one" aria-live="polite"><p class="muted small">點功能名稱或任何一格，看怎麼連、為什麼不連。</p></div></div>`;
  box.onclick = e => { const b = e.target.closest('[data-f]'); if (b) show(b.dataset.f, b.dataset.c); };
  release().then(r => check(r));
}

/** 只有全部測試通過才會走到發佈那一步，發佈時才會寫下這個檔案，所以有它就代表這一版檢查過了 */
function check(r) {
  const el = box.querySelector('[data-hook="feature-check"]');
  el.dataset.state = r ? 'passed' : 'none';
  if (!r) { el.textContent = '這裡不是正式網站的版本，沒有檢查紀錄。'; return; }
  const at = new Date(r.at).toLocaleString('zh-TW', { hour12: false, timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const url = /^https:\/\/github\.com\/[\w./-]+$/.test(r.run) ? r.run : '';
  el.innerHTML = `<b>✓ 這一版全部檢查通過</b>，${esc(at)} 發佈，版本 ${esc(String(r.sha).slice(0, 7))}。${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">看檢查紀錄 ↗</a>　<a href="${esc(url.replace(/\/runs\/.*/, '/workflows/pages.yml'))}" target="_blank" rel="noopener">之後有沒有被擋下來的版本 ↗</a>` : ''}`;
}

function show(id, col) {
  const f = FEATURE[id], el = box.querySelector('.fm-one'), order = { todo: 0, ok: 1, no: 2 };
  box.querySelectorAll('.fm-table .on').forEach(x => x.classList.remove('on'));
  box.querySelector(col ? `td [data-f="${id}"][data-c="${col}"]` : `th [data-f="${id}"]`).classList.add('on');
  const list = cells(f).filter(([, x]) => x.state !== 'self').sort((a, b) => order[a[1].state] - order[b[1].state]);
  el.innerHTML = `<h4>${f.name}</h4><ul>${list.map(([c, x]) => `<li class="${x.state} ${c === col ? 'on' : ''}"><i>${MARK[x.state]}</i><b>${nameOf(c)}</b><span>${esc(x.how)}</span></li>`).join('')}</ul>`;
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
