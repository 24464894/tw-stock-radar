// 警示：打開網站時，用最新的盤後資料檢查。每晚寄信用的也是這裡的 evaluate（見 mailer/evaluate.mjs）。
//   price  某檔股價碰到某個價位。用每天的最高 / 最低價檢查，沒開網頁的那幾天也會補查。
//   field  某檔（或自選清單的任何一檔）符合一個條件。只看最新一天。
//   screen 一組選股條件出現新的股票。只看最新一天。
import { FIELD } from './fields.js';
import { esc, matches, screen, cleanConds, freshRows, condText } from './screener.js';
import * as store from './store.js';
import * as userdata from './userdata.js';
import { getList } from './watchlist.js';
import { dialog, toast } from './ui.js';

const MAX = 100, KEEP_HITS = 40;
const OPS = ['>', '>=', '<', '<=', '='];
const isCode = c => /^[0-9A-Z]{1,8}$/.test(c);
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function cleanAlerts(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(a => a && typeof a.id === 'string' && (
    (a.kind === 'price' && isCode(a.code) && ['>=', '<='].includes(a.op) && Number.isFinite(a.value))
    || (a.kind === 'field' && (a.code === '*' || isCode(a.code)) && cleanConds([a.cond]).length)
    || (a.kind === 'screen' && a.name && Array.isArray(a.conds)))).slice(0, MAX).map(a => ({ ...a, hits: Array.isArray(a.hits) ? a.hits.slice(-KEEP_HITS) : [] }));
}
export const getAll = () => cleanAlerts(userdata.get('alerts', 'all')?.items);
export const readAt = () => userdata.get('alerts', 'all')?.read || 0;
function put(items, read = readAt()) { userdata.set('alerts', 'all', { items, read }); for (const fn of listeners) fn(); }
export const unread = () => { const r = readAt(); return getAll().reduce((n, a) => n + a.hits.filter(h => h.at > r).length, 0); };
export const markRead = () => { if (unread()) put(getAll(), Date.now()); };

export function add(a) {
  const all = getAll();
  if (all.length >= MAX) throw new Error(`最多只能設 ${MAX} 個警示`);
  put([{ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), on: true, hits: [], ...a }, ...all]);
}
export const remove = id => put(getAll().filter(a => a.id !== id));
export const setOn = (id, on, date) => put(getAll().map(a => (a.id === id ? { ...a, on, last: on ? date : a.last } : a)));
export const priceLines = code => getAll().filter(a => a.on && a.kind === 'price' && a.code === code).map(a => ({ value: a.value }));

/** 檢查一個警示。回傳更新後的警示（沒變化就回傳原本那個）。純函式，方便測試。 */
export function evaluate(a, { date, bars, rows, watch, now = Date.now() }) {
  if (!a.on || (a.last && a.last >= date)) return a;
  const hits = [];
  if (a.kind === 'price') {
    const hit = (bars || []).find(b => b[0] > (a.last || '') && (a.op === '>=' ? b[2] >= a.value : b[3] <= a.value));
    if (hit) return { ...a, last: hit[0], on: false, hits: [...a.hits, { d: hit[0], code: a.code, v: a.op === '>=' ? hit[2] : hit[3], at: now }].slice(-KEEP_HITS) };
    return { ...a, last: date };
  }
  let now_ = [];
  if (a.kind === 'field') {
    const codes = a.code === '*' ? new Set(watch) : new Set([a.code]), [cond] = cleanConds([a.cond]);
    now_ = rows.filter(r => codes.has(r.code) && matches(r, cond)).map(r => [r.code, FIELD[cond.field].type === 'num' ? r[cond.field] : null]);
  } else now_ = screen(rows, cleanConds(a.conds), a.market || 'all').map(r => [r.code, null]);
  const seen = new Set(a.seen || []);
  for (const [code, v] of now_) if (!seen.has(code)) hits.push({ d: date, code, v, at: now });
  // 第一次檢查的選股條件：現在就符合的先記下來，不算新出現
  const first = a.kind === 'screen' && !a.seen;
  return { ...a, last: date, seen: now_.map(x => x[0]).slice(0, 2500), hits: first ? a.hits : [...a.hits, ...hits].slice(-KEEP_HITS) };
}

export async function checkAll({ snapshot, byCode, loadStock }) {
  const all = getAll(), date = snapshot.date, rows = freshRows(snapshot.stocks), watch = getList(byCode);
  let changed = 0, fired = 0;
  const out = [];
  for (const a of all) {
    let next = a;
    try {
      const need = a.on && a.kind === 'price' && !(a.last && a.last >= date);
      next = evaluate(a, { date, rows, watch, bars: need && byCode.has(a.code) ? (await loadStock(a.code)).bars : [] });
    } catch { /* 這檔讀不到就下次再查 */ }
    if (next !== a) changed++;
    fired += Math.max(0, next.hits.length - a.hits.length) || (next !== a && a.on && !next.on ? 1 : 0);
    out.push(next);
  }
  if (changed) put(out);
  return fired;
}

const describe = (a, byCode) => {
  const who = a.code === '*' ? '自選清單任何一檔' : a.code ? `${a.code} ${byCode.get(a.code)?.name || ''}` : '';
  if (a.kind === 'price') return `${esc(who)} 股價${a.op === '>=' ? '漲到' : '跌到'} ${a.value}`;
  if (a.kind === 'field') return `${esc(who)}：${esc(condText(a.cond))}`;
  return `選股條件「${esc(a.name)}」出現新的股票`;
};

/** 價位警示對話框。price 是 null 就預填收盤價。 */
export async function priceDialog(code, price, byCode, date) {
  const s = byCode.get(code); if (!s) return;
  const res = await dialog({ title: `${s.name} ${code} 價位警示`, ok: '加入警示',
    body: `<p class="muted">目前收盤 ${s.close}。股價碰到這個價位時，下次打開網站就會看到提醒。</p><label class="dlg-row">價位 <input name="v" type="number" step="any" min="0.01" required value="${price ?? s.close}"></label><label class="dlg-row">備註 <input name="note" maxlength="60" placeholder="可以不填"></label>`,
    collect: f => { const v = Number(f.elements.v.value); if (!(v > 0)) throw new Error('請填大於 0 的價位'); if (v === s.close) throw new Error('這就是目前的收盤價，請換一個價位'); return { v, note: f.elements.note.value.trim() }; } });
  if (!res) return;
  try { add({ kind: 'price', code, op: res.v > s.close ? '>=' : '<=', value: res.v, note: res.note, created: date, last: date }); toast(`已加入：${s.name}${res.v > s.close ? '漲到' : '跌到'} ${res.v}`); } catch (err) { toast(err.message, true); }
}

export function renderAlerts(root, { byCode, snapshot, find, mailCard }) {
  const all = getAll(), read = root.dataset.read ? Number(root.dataset.read) : readAt();
  root.dataset.read = read;
  const hits = all.flatMap(a => a.hits.map(h => ({ ...h, a }))).sort((x, y) => y.at - x.at || (x.d < y.d ? 1 : -1)).slice(0, 80);
  const numFields = Object.values(FIELD).filter(f => f.type === 'num'), boolFields = Object.values(FIELD).filter(f => f.type === 'bool');
  const opts = (fs, sel) => { let g = '', h = ''; for (const f of fs) { if (f.group !== g) { h += `${g ? '</optgroup>' : ''}<optgroup label="${f.group}">`; g = f.group; } h += `<option value="${f.key}" ${f.key === sel ? 'selected' : ''}>${f.label}</option>`; } return `${h}</optgroup>`; };
  const screens = store.getScreens();
  root.innerHTML = `<div class="wrap">
    <div class="page-head"><div><h2>警示</h2><p>每次打開網站，會用 ${esc(snapshot.date)} 的盤後資料檢查一次。${userdata.syncStatus() === 'cloud' ? '警示存在你的帳號。' : '警示存在這台裝置，登入後會帶進帳號。'}</p></div></div>
    <div class="alert-grid">
      <div>
        <div class="card"><h3>觸發紀錄</h3>${hits.length ? `<ul class="hit-list">${hits.map(h => `<li data-hook="alert-hit" data-code="${esc(h.code)}" class="${h.at > read ? 'new' : ''}"><a href="#/chart/${esc(h.code)}"><b>${esc(h.code)}</b> ${esc(byCode.get(h.code)?.name || '')}</a><span>${describe(h.a, byCode)}${h.v !== null && h.v !== undefined ? `<small>當天 ${esc(h.v)}</small>` : ''}${h.a.note ? `<small>${esc(h.a.note)}</small>` : ''}</span><time>${esc(h.d)}</time></li>`).join('')}</ul>` : '<p class="muted">還沒有觸發過。</p>'}</div>
        <div class="card"><h3>我的警示 <small class="muted">${all.length} 個</small></h3>${all.length ? `<ul class="alert-list">${all.map(a => `<li data-hook="alert-item" data-kind="${esc(a.kind)}"><label class="switch"><input type="checkbox" data-hook="alert-switch" data-on="${esc(a.id)}" ${a.on ? 'checked' : ''} aria-label="開關"><i></i></label><span>${describe(a, byCode)}${a.note ? `<small>${esc(a.note)}</small>` : ''}${!a.on && a.hits.length ? '<small>已觸發，自動關閉</small>' : ''}</span><button class="x" data-hook="alert-delete" data-del="${esc(a.id)}" title="刪除">✕</button></li>`).join('')}</ul>` : '<p class="muted">在個股頁按「＋ 警示」（電腦也可以在線圖上按右鍵），或用表單新增。</p>'}</div>
      </div>
      <div><div class="card"><h3>新增警示</h3>
        <form id="al-form" data-hook="alert-form" class="form">
          <label>種類<select name="kind"><option value="price">股價碰到某個價位</option><option value="field">符合一個條件</option><option value="screen" ${screens.length ? '' : 'disabled'}>選股條件出現新股票${screens.length ? '' : '（先到選股頁存一組條件）'}</option></select></label>
          <label data-for="price field">股票<input name="code" list="al-codes" placeholder="代號，例如 2330" autocomplete="off"><datalist id="al-codes"></datalist></label>
          <label data-for="field" class="check"><input type="checkbox" name="watch"> 自選清單的每一檔都檢查</label>
          <label data-for="price">價位<input name="value" type="number" step="any" min="0"></label>
          <label data-for="field">條件<select name="field">${opts(numFields, 'chg_pct')}${opts(boolFields)}</select></label>
          <div data-for="field" class="two" id="al-op"><select name="op" aria-label="比較">${OPS.map(o => `<option>${o}</option>`).join('')}</select><input name="num" type="number" step="any" value="0" aria-label="數值"></div>
          <label data-for="screen">條件組合<select name="screen">${screens.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
          <label>備註<input name="note" maxlength="60" placeholder="可以不填"></label>
          <div class="form-msg" role="alert"></div><button class="btn primary" data-hook="alert-add">加入</button>
        </form>
        <div class="note">「價位」會補查你沒開網站的那幾天。「條件」和「選股」只看最新一天，而且只提醒新出現的。</div>
      </div><div id="al-mail" data-hook="mail-card"></div></div>
    </div></div>`;
  mailCard?.(root.querySelector('#al-mail'));
  const f = root.querySelector('#al-form'), msg = f.querySelector('.form-msg');
  const sync = () => {
    f.querySelectorAll('[data-for]').forEach(el => { el.hidden = !el.dataset.for.split(' ').includes(f.kind.value); });
    f.code.closest('label').hidden = f.kind.value === 'screen' || (f.kind.value === 'field' && f.watch.checked);
    f.querySelector('#al-op').hidden = f.kind.value !== 'field' || FIELD[f.field.value].type === 'bool';
  };
  f.onchange = sync; sync();
  f.code.oninput = () => { f.querySelector('datalist').innerHTML = find(f.code.value).slice(0, 12).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join(''); };
  f.onsubmit = e => {
    e.preventDefault(); msg.innerHTML = '';
    try {
      const kind = f.kind.value, note = f.note.value.trim(), base = { kind, note, created: snapshot.date };
      const code = f.code.value.trim().toUpperCase(), all_ = kind === 'field' && f.watch.checked;
      if (kind !== 'screen' && !all_ && !byCode.has(code)) throw new Error('找不到這個股票代號');
      if (kind === 'price') {
        const v = Number(f.value.value), close = byCode.get(code).close;
        if (!(v > 0)) throw new Error('請填價位'); if (v === close) throw new Error('這就是目前的收盤價，請換一個價位');
        add({ ...base, code, op: v > close ? '>=' : '<=', value: v, last: snapshot.date });
      } else if (kind === 'field') {
        const [cond] = cleanConds([{ field: f.field.value, op: f.op.value, value: Number(f.num.value) }]);
        add({ ...base, code: all_ ? '*' : code, cond });
      } else { const s = screens.find(x => x.id === f.screen.value); if (!s) throw new Error('請選一組條件'); add({ ...base, name: s.name, conds: s.conds, market: s.market }); }
      root.dispatchEvent(new CustomEvent('alerts-added'));
    } catch (err) { msg.innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
  };
  root.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => remove(b.dataset.del); });
  root.querySelectorAll('[data-on]').forEach(b => { b.onchange = () => setOn(b.dataset.on, b.checked, snapshot.date); });
}
