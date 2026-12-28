// 美股頁下半部的畫面：用自己的 FinMind token 看多年歷史、匯入自己的股價檔、用自己的資料回測。規矩和計算在 usOwn.js、usTest.js。
import { KEY_CONNECTOR, PROVIDERS, COLUMNS, FILE_MAX, keyState, setKey, removeKey, fetchOwn, openFile, readFile, keepFile, removeOwn, saveRows } from '../usOwn.js';
import { strategies, onStrategies, test } from '../usTest.js';
import { retry } from '../longHistory.js';
import { esc, cls } from './html.js';
import { num, numPct } from '../format.js';
import { dialog, toast, downloadCSV } from './widgets.js';
import { miniChart } from './miniChart.js';
import { askLong, aboutLong, openLabel, finmindCredit } from './longDialog.js';

const ID = 'massive', P = PROVIDERS[ID];
const span = own => `${own.bars[0][0]} 到 ${own.bars.at(-1)[0]}，${own.bars.length.toLocaleString()} 天`;
let years = P.plans[0][0], pick = null, money = 10000, slip = 0.1, stopList = null;

/** FinMind 那一塊。fm：{ state: 'off' 沒接 | 'loading' | 'on' | 'failed', error, needsToken } */
function finmindBox(code, fm, got) {
  const btn = (a, t, main) => `<button type="button" class="btn ${main ? 'primary' : 'small'}" data-a="${a}" data-hook="us-${a}">${t}</button>`;
  return `<section data-hook="us-finmind" data-state="${fm.state}"><h4>用你的 FinMind token</h4>${{
    off: () => `<p class="muted small">接上後，你的瀏覽器會直接查 ${esc(code)} 的多年日 K。台股的多年歷史用同一個 token。</p><div class="us-own-row">${btn('fm-open', openLabel(), true)}</div>`,
    loading: () => `<p class="muted">正在向 FinMind 查 ${esc(code)} 的多年歷史…</p>`,
    failed: () => `<p class="warn-text" role="alert">${esc(fm.error)}</p><div class="us-own-row">${btn('fm-retry', '再試一次')}${fm.needsToken ? btn('fm-change', '換一個 token') : ''}${btn('fm-about', '說明')}</div>`,
    on: () => `<p data-hook="us-fm-got" data-n="${got.bars.length}">${span(got)}</p><div class="us-own-row">${btn('fm-about', '說明')}</div><p class="muted small">${finmindCredit()}</p>`,
  }[fm.state]()}</section>`;
}

/** own：{ finmind, key, file }；fm 見 finmindBox；reload(show) 重新查 FinMind，show 是查到就切過去看；changed(kind) 有新資料或移除之後叫上層重畫，kind 是要切到哪個來源 */
export function renderOwn(box, { code, name, own, fm, src, changed, reload }) {
  const has = KEY_CONNECTOR && keyState(ID), got = KEY_CONNECTOR ? own.key : null, file = own.file, used = { finmind: own.finmind, key: got, file }[src] || own.finmind || got || file;
  box.innerHTML = `<div class="card us-own" data-hook="us-own">
    <h3>看更早的歷史</h3>
    <p class="muted">下面都是你自己的資料，直接進你的瀏覽器。尋牛收不到，也不會存。</p>
    <div class="us-own-two">
      ${finmindBox(code, fm, own.finmind)}
      ${KEY_CONNECTOR ? `<section data-hook="own-key-box"><h4>接自己的 API 金鑰</h4>
        <p class="muted small" data-hook="own-key-untested">這個功能還沒用真的金鑰測過，可能會查不到。</p>
        ${has ? `<p data-hook="own-key-state">${P.name} 金鑰${has === 'device' ? '記在這個瀏覽器裡' : '只用到關掉這個分頁'} <button type="button" class="btn small" data-a="unkey" data-hook="own-unkey">移除金鑰</button></p>
        <div class="us-own-row"><select data-a="years" data-hook="own-years" aria-label="要看幾年">${P.plans.map(([y, t]) => `<option value="${y}" ${y === years ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <button type="button" class="btn primary" data-a="get" data-hook="own-get">查 ${esc(code)} 的歷史</button></div>
        ${got ? `<p class="small" data-hook="own-got" data-n="${got.bars.length}">查到 ${span(got)}。重新整理網頁就會清掉。</p><div class="us-own-row"><button type="button" class="btn small" data-a="save" data-hook="own-save">存成 CSV</button><button type="button" class="btn small" data-a="drop" data-hook="own-drop">清掉</button></div>` : ''}`
    : `<form data-hook="own-key-form"><input type="password" name="key" data-hook="own-key" autocomplete="off" spellcheck="false" placeholder="貼上 ${P.name} 的 API Key" aria-label="${P.name} 的 API Key">
          <label class="check"><input type="checkbox" name="keep" data-hook="own-keep"> 記在這個瀏覽器（共用電腦請不要勾）</label>
          <button class="btn primary" data-hook="own-key-ok">使用這把金鑰</button></form>`}
        <p class="warn-text" role="alert" data-hook="own-key-msg"></p>
        <details class="small"><summary>金鑰放在哪裡、有什麼限制</summary><ul>
          <li>到 <a href="${P.site}" target="_blank" rel="noopener noreferrer">${P.name}</a>（${P.before}）開帳號，就能拿到自己的 API Key。</li>
          <li>金鑰只放在你的瀏覽器，只會送給 ${P.name}。不會進你的尋牛帳號、匯出檔或分享的策略。</li>
          <li>用自己信得過的電腦。同一個瀏覽器的外掛可能讀得到網頁裡的東西。</li>
          <li>${P.limit}</li>
          <li>你用資料的方式要照 <a href="${P.terms}" target="_blank" rel="noopener noreferrer">${P.name} 的條款</a>。${P.use}</li></ul></details>
      </section>` : ''}
      <section><h4>匯入自己的股價檔</h4>
        ${file ? `<p data-hook="own-file-state" data-n="${file.bars.length}">${esc(file.label)}：${span(file)}${file.skipped ? `，跳過 ${file.skipped} 列` : ''}</p>` : ''}
        <div class="us-own-row"><label class="btn ${file ? 'small' : 'primary'}">${file ? '換一個檔案' : '選 CSV 檔'}<input type="file" accept=".csv,.txt,.tsv,text/csv" data-a="file" data-hook="own-file" hidden></label>
          ${file ? '<button type="button" class="btn small" data-a="unfile" data-hook="own-unfile">移除檔案</button>' : ''}</div>
        <p class="warn-text" role="alert" data-hook="own-file-msg"></p>
        <p class="muted small">會當成 ${esc(code)} 的日 K。要有日期和收盤價，有開高低和成交量更好。檔案只留在這個瀏覽器。</p>
      </section>
    </div></div>
    ${used ? `<div class="card us-own" data-hook="us-test"><h3>用這份資料回測 <small class="muted">${esc(code)}，${{ finmind: 'FinMind', key: P.name, file: '匯入的檔案' }[used.kind]}</small></h3>
      <form class="us-own-row" data-hook="ut-form"><select name="s" data-hook="ut-strategy" aria-label="策略"></select>
        <label>本金 <input name="money" type="number" min="10000" step="1000" value="${money}" data-hook="ut-money"> 美元</label><label>滑價 <input name="slip" type="number" min="0" max="5" step="0.05" value="${slip}" data-hook="ut-slip"> %</label>
        <button class="btn primary" data-hook="ut-run">回測</button></form>
      <p class="muted small">隔天開盤價成交，不算手續費和稅。策略裡的「成交量」單位是千股。過去的結果不代表未來。</p>
      <div data-hook="ut-out"></div>${used.kind === 'finmind' ? `<p class="muted small">${finmindCredit()}</p>` : ''}</div>` : ''}`;
  const $ = h => box.querySelector(`[data-hook="${h}"]`), say = (h, err) => { const el = $(h); if (el) el.textContent = err ? err.message : ''; };

  const form = $('own-key-form');
  if (form) form.onsubmit = e => {
    e.preventDefault();
    try { setKey(ID, form.key.value, form.keep.checked); form.reset(); changed(null); } catch (err) { say('own-key-msg', err); }
  };
  box.onclick = async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'unkey') { removeKey(ID); await removeOwn(code, 'key'); toast('金鑰移除了'); changed('iex'); }
    if (a === 'drop') { await removeOwn(code, 'key'); changed('iex'); }
    if (a === 'unfile') { await removeOwn(code, 'file'); toast('檔案移除了'); changed('iex'); }
    if (a === 'fm-open' && await askLong()) reload(true);
    if (a === 'fm-change' && await askLong({ change: true })) reload(true);
    if (a === 'fm-about' && await aboutLong()) reload();
    if (a === 'fm-retry') { retry(); reload(); }
    if (a === 'save') downloadCSV(`${code}.csv`, saveRows(got));
    if (a === 'get') {
      b.disabled = true; b.textContent = '查詢中…'; say('own-key-msg');
      try { await fetchOwn(ID, code, years); changed('key'); } catch (err) { b.disabled = false; b.textContent = `查 ${code} 的歷史`; say('own-key-msg', err); }
    }
  };
  box.onchange = async e => {
    if (e.target.dataset.a === 'years') years = Number(e.target.value);
    if (e.target.dataset.a !== 'file' || !e.target.files[0]) return;
    const f = e.target.files[0]; e.target.value = '';
    try { if (await importFile(f, code)) changed('file'); } catch (err) { say('own-file-msg', err); }
  };
  bindTest(box, { own: used, name });
}

/** 讀檔。欄位或日期寫法不確定時才問。有跳過的列就講清楚 */
async function importFile(f, code) {
  if (f.size > FILE_MAX) throw new Error('檔案太大了，最多 20 MB');
  const file = openFile(await f.text());
  let columns = file.columns, dayFirst = Boolean(file.dayFirst);
  if (!file.sure) {
    const options = i => `<option value="-1">沒有</option>${file.names.map((n, k) => `<option value="${k}" ${k === i ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
    const got = await dialog({ title: '對一下欄位', ok: '匯入',
      body: `<p class="muted">有些欄位我不確定，請幫我選。</p><div class="us-map">${COLUMNS.map(([k, t]) => `<label>${t}<select name="${k}" data-hook="map-${k}">${options(columns[k])}</select></label>`).join('')}
        ${file.slashDates ? `<label>日期寫法<select name="order" data-hook="map-order"><option value="m">月/日/年</option><option value="d" ${dayFirst ? 'selected' : ''}>日/月/年</option></select></label>` : ''}</div>
        <div class="table-wrap"><table class="grid"><thead><tr>${file.names.slice(0, 8).map(n => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${file.body.slice(0, 3).map(r => `<tr>${r.slice(0, 8).map(c => `<td>${esc(String(c).slice(0, 30))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
      collect: d => { const c = Object.fromEntries(COLUMNS.map(([k]) => [k, Number(d[k].value)])), day = d.order?.value === 'd'; readFile(file, c, day); return { c, day }; } });
    if (!got) return false;
    columns = got.c; dayFirst = got.day;
  }
  const { bars, skipped } = readFile(file, columns, dayFirst), kept = await keepFile(code, f.name, bars, skipped);
  if (skipped.length) {
    await dialog({ title: `匯入了 ${bars.length.toLocaleString()} 天，跳過 ${skipped.length.toLocaleString()} 列`, ok: '知道了',
      body: `<ul class="us-skip" data-hook="own-skipped" data-n="${skipped.length}">${skipped.slice(0, 50).map(s => `<li>第 ${s.line} 列：${esc(s.why)}</li>`).join('')}</ul>${skipped.length > 50 ? '<p class="muted">只列出前 50 列。</p>' : ''}` });
  } else toast(`匯入了 ${bars.length.toLocaleString()} 天`);
  if (!kept) toast('瀏覽器存不下這個檔案，關掉網頁就要重新匯入', true);
  return true;
}

function bindTest(box, { own, name }) {
  const form = box.querySelector('[data-hook="ut-form"]'); stopList?.(); stopList = null;
  if (!form) return;
  let list = [];
  const fill = () => {
    if (!form.isConnected) { stopList?.(); return; }
    list = strategies();
    const row = s => { const i = list.indexOf(s); return `<option value="${i}" ${s.no ? 'disabled' : ''} ${s.name === pick ? 'selected' : ''}>${esc(s.name)}${s.no ? `（${esc(s.no)}）` : ''}</option>`; };
    const mine = list.filter(s => s.mine);
    form.s.innerHTML = `${mine.length ? `<optgroup label="我的策略">${mine.map(row).join('')}</optgroup>` : ''}<optgroup label="範例">${list.filter(s => !s.mine).map(row).join('')}</optgroup>`;
  };
  fill(); stopList = onStrategies(fill);
  const out = box.querySelector('[data-hook="ut-out"]');
  form.onsubmit = async e => {
    e.preventDefault();
    const s = list[Number(form.s.value)], b = form.querySelector('button'); if (!s) return;
    pick = s.name; money = Number(form.money.value) || money; slip = Number(form.slip.value);
    b.disabled = true; out.textContent = '計算中…';
    try { drawResult(out, await test(own, name, s.source, { capital: money, slippage: slip })); } catch (err) { out.innerHTML = `<p class="warn-text" data-hook="ut-error">${esc(err.message)}</p>`; }
    b.disabled = false;
  };
}

function drawResult(out, r) {
  const t = r.stats, tile = (k, v, c = '', h = '') => `<div><span>${k}</span><b class="${c}" ${h ? `data-hook="${h}"` : ''}>${v}</b></div>`;
  out.innerHTML = `<div class="kv">${tile('總報酬', numPct(t.totalReturn), cls(t.totalReturn), 'ut-return')}${tile('一直抱著', numPct(t.benchReturn), cls(t.benchReturn))}${tile('最大回落', numPct(t.maxDrawdown), 'down')}${tile('完成交易', `<i data-hook="ut-trades" data-n="${t.trades}">${t.trades} 次</i>`)}${tile('勝率', t.winRate === null ? '—' : `${num(t.winRate, 0)}%`)}${tile('最後剩下', `${num(t.final, 0)} 美元`)}</div><div class="us-equity"></div>
    ${r.trades.length || r.open.length ? `<details><summary>每一筆交易</summary><div class="table-wrap"><table class="grid"><thead><tr><th>買進</th><th>價格</th><th>賣出</th><th>價格</th><th>報酬</th></tr></thead><tbody>${[...r.trades, ...r.open].slice(-200).reverse().map(x => `<tr><td>${x.entry}</td><td>${num(x.entryPrice)}</td><td>${x.exit || '還沒賣'}</td><td>${num(x.exitPrice)}</td><td class="${cls(x.ret)}">${numPct(x.ret)}</td></tr>`).join('')}</tbody></table></div></details>` : '<p class="muted">這段時間沒有買賣訊號。</p>'}`;
  const step = Math.max(1, Math.ceil(r.dates.length / 240)), at = r.dates.map((_, i) => i).filter(i => i % step === 0 || i === r.dates.length - 1), take = a => at.map(i => a[i]);
  miniChart(out.querySelector('.us-equity'), { title: '資產變化', sub: '美元', type: 'line', height: 200, labels: take(r.dates).map(d => d.slice(2, 7)), fmt: v => Math.round(v).toLocaleString(),
    series: [{ name: '這個策略', values: take(r.equity), color: 'var(--accent)' }, ...(r.bench ? [{ name: r.bench.name, values: take(r.bench.equity), color: 'var(--muted)' }] : [])] });
}
