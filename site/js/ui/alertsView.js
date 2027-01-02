// 警示頁和價位對話框的畫面。檢查、存檔在 alerts.js。
import { FIELD } from '../fields.js';
import { OPS, pickable } from '../screener.js';
import * as alerts from '../alerts.js';
import { mailsScripts } from '../alertMail.js';
import * as store from '../store.js';
import * as userdata from '../userdata.js';
import { stockHref, isUs } from '../stockPages.js';
import { esc } from './html.js';
import { logo } from './logo.js';
import { iexCredit } from './stockNav.js';
import { dialog, toast } from './widgets.js';

/** 價位警示對話框。price 是 null 就預填收盤價。美股的話 byCode、date 給美股的 */
export async function priceDialog(code, price, byCode, date) {
  const s = byCode.get(code); if (!s) return;
  const res = await dialog({ title: `${s.name} ${code} 價位警示`.trim(), ok: '加入警示',
    body: `<p class="muted">目前收盤 ${s.close}。股價碰到這個價位時，下次打開網站就會看到提醒。</p><label class="dlg-row">價位 <input name="v" type="number" step="any" min="0.01" required value="${price ?? s.close}"></label><label class="dlg-row">備註 <input name="note" maxlength="60" placeholder="可以不填"></label>`,
    collect: f => ({ v: alerts.checkPrice(Number(f.elements.v.value), s.close), note: f.elements.note.value.trim() }) });
  if (!res) return;
  try { const op = alerts.addPrice(code, res.v, res.note, { close: s.close, date }); toast(`已加入：${s.name || code}${op === '>=' ? '漲到' : '跌到'} ${res.v}`); } catch (err) { toast(err.message, true); }
}

/** 策略或指標出現訊號就提醒。row：{ id, name, signal 是不是指標 }，date 是資料到哪一天 */
export async function strategyDialog(row, date) {
  const v = await dialog({ title: row.signal ? `「${row.name}」出現提醒訊號就通知我` : `「${row.name}」出現買進訊號就提醒我`, ok: '加入警示',
    body: `<p class="muted">每次打開網站，用最新的盤後資料檢查一次，只提醒新出現的。第一次檢查只先記下現在有哪些。${mailsScripts() ? '打開「每晚寄信給我」的話，信裡也會有。' : ''}</p><label class="dlg-row">檢查 <select name="scope" data-hook="st-alert-scope"><option value="watchlist">自選清單</option><option value="all">上市＋上櫃全部</option></select></label>`,
    collect: f => { alerts.addStrategy(row, f.elements.scope.value, '', date); return true; } });
  if (v) toast('已加入，在「警示」頁可以關掉');
}

/** strategies()：可以設警示的策略；onStrategies(fn)：清單變了叫 fn；us()：美股的價格；news()：公告 */
export function renderAlerts(root, { byCode, snapshot, find, mailCard, dailyCard, strategies, onStrategies, us, news }) {
  const all = alerts.getAll(), read = root.dataset.read ? Number(root.dataset.read) : alerts.readAt();
  root.dataset.read = read;
  const hits = alerts.hitLog(all);
  const listed = pickable(snapshot.stocks), numFields = listed.filter(f => f.type === 'num'), boolFields = listed.filter(f => f.type === 'bool');
  const opts = (fs, sel) => { let g = '', h = ''; for (const f of fs) { if (f.group !== g) { h += `${g ? '</optgroup>' : ''}<optgroup label="${f.group}">`; g = f.group; } h += `<option value="${f.key}" ${f.key === sel ? 'selected' : ''}>${f.label}</option>`; } return `${h}</optgroup>`; };
  const screens = store.getScreens();
  // 警示查完、登入狀態變了都會整頁重畫。填到一半的表單和游標要留著，剛加完的才清空
  const old = root.querySelector('#al-form'), named = f => [...f.elements].filter(e => e.name);
  const draft = old && !old.dataset.added ? new Map(named(old).map(e => [e.name, e.type === 'checkbox' ? e.checked : e.value])) : null, focus = draft && old.contains(document.activeElement) ? document.activeElement.name : '';
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div><h2>警示</h2><p>每次打開網站，會用 ${esc(snapshot.date)} 的盤後資料檢查一次。${userdata.syncStatus() === 'cloud' ? '警示存在你的帳號。' : '警示存在這台裝置，登入後會帶進帳號。'}</p></div></div>
    <div class="alert-grid">
      <div>
        <div class="card"><h3>觸發紀錄</h3>${hits.length ? `<ul class="hit-list">${hits.map(h => `<li data-hook="alert-hit" data-code="${esc(h.code)}" class="${h.at > read ? 'new' : ''}"><a href="${esc(stockHref(h.code))}">${logo(h.code, byCode.get(h.code)?.name, 'sm')}<b>${esc(h.code)}</b> ${esc(byCode.get(h.code)?.name || '')}</a><span>${esc(alerts.describe(h.a, byCode))}${h.v !== null && h.v !== undefined ? `<small>當天 ${esc(h.v)}</small>` : ''}${h.t ? `<small lang="zh-Hant" data-hook="alert-title">${esc(h.t)}</small>` : ''}${h.a.note ? `<small>${esc(h.a.note)}</small>` : ''}</span><time>${esc(h.d)}</time></li>`).join('')}</ul>` : '<p class="muted">還沒有觸發過。</p>'}${hits.some(h => isUs(h.code)) ? iexCredit() : ''}</div>
        <div class="card"><h3>我的警示 <small class="muted">${all.length} 個</small></h3>${all.length ? `<ul class="alert-list">${all.map(a => `<li data-hook="alert-item" data-kind="${esc(a.kind)}"><label class="switch"><input type="checkbox" data-hook="alert-switch" data-on="${esc(a.id)}" ${a.on ? 'checked' : ''} aria-label="開關"><i></i></label><span>${esc(alerts.describe(a, byCode))}${a.note ? `<small>${esc(a.note)}</small>` : ''}${!a.on && a.hits.length ? '<small>已觸發，自動關閉</small>' : ''}</span><button class="x" data-hook="alert-delete" data-del="${esc(a.id)}" title="刪除">✕</button></li>`).join('')}</ul>` : '<p class="muted">在個股頁按「＋ 警示」（電腦也可以在線圖上按右鍵），或用表單新增。</p>'}</div>
      </div>
      <div><div class="card"><h3>新增警示</h3>
        <form id="al-form" data-hook="alert-form" class="form">
          <label>種類<select name="kind" data-hook="alert-kind"><option value="price">股價碰到某個價位</option><option value="field">符合一個條件</option><option value="screen" ${screens.length ? '' : 'disabled'}>選股條件出現新股票${screens.length ? '' : '（先到選股頁存一組條件）'}</option><option value="news">公司有新的公告</option><option value="strategy">策略或指標出現訊號</option></select></label>
          <label data-for="price field news">股票<input name="code" list="al-codes" placeholder="代號，例如 2330 或 NVDA" autocomplete="off"><datalist id="al-codes"></datalist></label>
          <label data-for="field news" class="check"><input type="checkbox" name="watch" data-hook="alert-watch"> 自選清單的每一檔都檢查</label>
          <label data-for="price">價位<input name="value" type="number" step="any" min="0"></label>
          <label data-for="field">條件<select name="field" data-hook="alert-field">${opts(numFields, 'chg_pct')}${opts(boolFields)}</select></label>
          <div data-for="field" class="two" id="al-op"><select name="op" aria-label="比較">${OPS.map(o => `<option>${o}</option>`).join('')}</select><input name="num" type="number" step="any" value="0" aria-label="數值"></div>
          <label data-for="screen">條件組合<select name="screen">${screens.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
          <label data-for="strategy">策略或指標<select name="strategy" data-hook="alert-strategy"></select></label>
          <label data-for="strategy">檢查哪些股票<select name="scope"><option value="watchlist">自選清單</option><option value="all">上市＋上櫃全部</option></select></label>
          <label>備註<input name="note" maxlength="60" placeholder="可以不填"></label>
          <div class="form-msg" role="alert"></div><button class="btn primary" data-hook="alert-add">加入</button>
        </form>
        <div class="note">「價位」會補查你沒開網站的那幾天。「條件」、「選股」和「策略」只看最新一天，而且只提醒新出現的。「公告」只提醒加入以後才有的。自己寫的指標要有 alertcondition() 才選得到。美股只有 IEX 一家交易所的價格，也只補查最近幾天。</div>
      </div><div id="al-mail" data-hook="mail-card"></div><div data-daily-card data-hook="daily-card"></div></div>
    </div></div>`;
  mailCard?.(root.querySelector('#al-mail')); dailyCard?.(root.querySelector('[data-daily-card]'));
  const f = root.querySelector('#al-form'), msg = f.querySelector('.form-msg');
  const sync = () => {
    f.querySelectorAll('[data-for]').forEach(el => { el.hidden = !el.dataset.for.split(' ').includes(f.kind.value); });
    f.code.closest('label').hidden = ['screen', 'strategy'].includes(f.kind.value) || (['field', 'news'].includes(f.kind.value) && f.watch.checked);
    f.querySelector('#al-op').hidden = f.kind.value !== 'field' || FIELD[f.field.value].type === 'bool';
  };
  // 策略清單登入後才讀得到，讀好只換這一格，填到一半的表單不要動
  let mine = [];
  const fill = () => {
    if (!f.isConnected) { stop(); return; }
    const was = f.strategy.value; mine = strategies();
    f.strategy.innerHTML = mine.map(s => `<option value="${esc(s.id)}">${s.signal ? '指標：' : ''}${esc(s.name)}</option>`).join('') || '<option value="">先到策略頁存一個策略</option>';
    if (mine.some(s => s.id === was)) f.strategy.value = was;
  };
  const stop = onStrategies(fill); fill();
  if (draft) for (const e of named(f)) { const v = draft.get(e.name); if (e.type === 'checkbox') e.checked = v; else if (e.tagName !== 'SELECT' || [...e.options].some(o => o.value === v && !o.disabled)) e.value = v; }
  if (focus) f[focus].focus();
  f.onchange = sync; sync();
  f.code.oninput = () => { f.querySelector('datalist').innerHTML = find(f.code.value).slice(0, 12).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join(''); };
  f.onsubmit = async e => {
    e.preventDefault(); msg.innerHTML = '';
    try {
      const quotes = isUs(f.code.value.trim().toUpperCase()) ? await us() : null;
      const said = f.kind.value === 'news' ? await news().catch(() => null) : null;
      f.dataset.added = '1';
      alerts.addFromForm({ kind: f.kind.value, code: f.code.value, watch: f.watch.checked, value: f.value.value, field: f.field.value, op: f.op.value, num: f.num.value, screen: f.screen.value, strategy: f.strategy.value, scope: f.scope.value, note: f.note.value },
        { byCode, date: snapshot.date, screens, strategies: mine, us: quotes, news: said });
      root.dispatchEvent(new CustomEvent('alerts-added'));
    } catch (err) { delete f.dataset.added; msg.innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
  };
  root.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => alerts.remove(b.dataset.del); });
  root.querySelectorAll('[data-on]').forEach(b => { b.onchange = () => alerts.setOn(b.dataset.on, b.checked, snapshot.date); });
}
