// 交流區的畫面：貼文清單、一篇貼文和留言、曬單的對話框、站長處理檢舉。計算在 community.js，讀寫在 communityApi.js。
// 名字、想法、留言都是別人寫的，放進網頁前一律用 esc()，網址也不會變成可以點的連結。
import * as C from '../community.js';
import * as api from '../communityApi.js';
import * as account from '../account.js';
import { isDay, isWeekend } from '../holdings.js';
import { today } from '../holdingsBook.js';
import { stockHref } from '../stockPages.js';
import { term } from '../i18n.js';
import { fmt, has, pct } from '../format.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { stockLinks, starButton, alertButton } from './stockNav.js';
import { dialog, toast } from './widgets.js';

const FROM = { holdings: '從作者記的持股帶入，沒有核對', paper: '模擬交易，不是真的買賣', manual: '作者自己填的，沒有核對' };
const RULES = ['分享自己的買賣和想法，不要叫別人買賣，也不能收費報股票。', '不能放網址、LINE、電話、Email 和群組。', '不能保證獲利，不能編造或轉貼沒查證的消息。散布假消息影響股價有刑責。', '不罵人，不公開別人的個人資料。', '一個人一天最多 5 篇、30 則留言。註冊滿一天才能發言。', '三個會員檢舉會先隱藏，站長看過再決定。違規的會下架，嚴重的不能再發言。'];
const REASONS = ['拉群組、加 LINE、詐騙', '收費報股票或保證獲利', '假消息', '廣告', '罵人、洩漏個資', '其他'];
const when = t => new Date(t).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const shares = q => (q % 1000 === 0 ? `${(q / 1000).toLocaleString()} 張` : `${q.toLocaleString()} 股`);
const signedIn = () => Boolean(account.getState().profile && !account.getState().profile.disabled);
const LOGIN = '<a class="btn primary" href="#/account" data-hook="cm-login">登入或註冊</a>';

let turn = 0, box = null, now = null, who = null;      // 換頁很快時，舊的回應晚到不要蓋掉新的畫面
const whoami = () => `${account.getState().ready} ${account.getState().user?.id || ''} ${signedIn()} ${account.isAdmin()}`;
/** 登入狀態真的變了才重畫，免得留言打到一半被清掉 */
export function refreshCommunity() { if (box && !box.hidden && now && whoami() !== who) renderCommunity(box, now); }

export function renderCommunity(root, ctx) {
  const { ask } = ctx, tab = ask.tab === 'new' ? 'all' : ask.tab;
  const my = ++turn; box = root; now = ctx; who = whoami();
  const seg = (id, href, label) => `<a class="seg-btn ${tab === id ? 'active' : ''}" href="${href}" data-hook="cm-tab-${id}">${label}</a>`;
  root.innerHTML = `<div class="wrap cm" data-hook="community" data-tab="${tab}">
    <div class="page-head"><div><h2>交流區</h2><p>會員貼出自己的買賣和想法，不是投資建議。</p></div><button class="btn primary" data-a="new" data-hook="cm-new">曬單</button></div>
    <p class="note cm-scam" data-hook="cm-scam"><b>有人要你加 LINE、進群組、匯款，多半是詐騙。</b>站長不會私下找你，也不收費報股票。懷疑被騙請打 165。</p>
    <nav class="seg-tabs cm-tabs" aria-label="交流區分頁">${seg('all', '#/community', '全部')}${seg('mine', '#/community/mine', '我的')}${account.isAdmin() ? seg('review', '#/community/review', '處理檢舉') : ''}</nav>
    <div class="cm-grid"><div class="cm-main" id="cm-main" data-hook="cm-main"><p class="muted">讀取中…</p></div>
      <aside><details class="card cm-rules" data-hook="cm-rules"><summary><b>版規</b></summary><ol>${RULES.map(r => `<li>${r}</li>`).join('')}</ol><p class="muted small">本站沒有辦法核對買賣是不是真的。要檢舉或申訴，也可以寫信到 <a href="mailto:dagudong4@gmail.com">dagudong4@gmail.com</a>。</p></details></aside></div></div>`;
  if (matchMedia('(min-width: 1000px)').matches) root.querySelector('.cm-rules').open = true;
  const main = root.querySelector('#cm-main'), alive = () => my === turn && !root.hidden, x = { ...ctx, root, main, alive, again: () => { if (alive()) renderCommunity(root, { ...ctx, ask: { ...ask, tab } }); } };
  root.querySelector('[data-a="new"]').onclick = () => compose(x, { code: ask.code });
  main.onclick = e => act(e, x);
  const draw = { all: drawFeed, mine: drawMine, post: drawPost, review: drawReview }[tab];
  draw(x).catch(err => { if (alive()) main.innerHTML = `<div class="card" data-hook="cm-error" data-missing="${api.isMissing(err) ? 1 : 0}"><p class="muted">${esc(api.friendly(err))}</p></div>`; });
  if (ask.tab === 'new') {                               // 網址只用來打開對話框，股票代號不留在網址
    history.replaceState(null, '', '#/community');
    compose(x, { code: ask.code, from: ask.from });
  }
}

// ---------------------------------------------------------------- 一張單

const STATE = { open: '持有中', closed: '已賣出' };
/** 貼文卡片。preview 是貼出前的樣子，跟貼出後一模一樣，只是沒有按鈕 */
function card(p, byCode, { preview = false, full = false } = {}) {
  const name = byCode.get(p.code)?.name || '', sold = p.state === 'closed', facts = [has(p.days) ? `抱了 ${p.days} 天` : '', sold ? `${p.day} 賣出` : `算到 ${p.day} 收盤`].filter(Boolean).join('，');
  const money = [has(p.cost) ? `成本 ${fmt(p.cost)}，${sold ? '賣' : '現價'} ${fmt(p.price)}` : '', has(p.qty) ? shares(p.qty) : ''].filter(Boolean).join('，');
  const gone = { hidden: '檢舉的人比較多，先隱藏起來等站長看。別人現在看不到。', author: '作者被停用、隱藏或禁止發言，別人現在看不到。', removed: `已經下架，別人看不到。${p.removed_reason ? `原因：${esc(p.removed_reason)}` : ''}` }[p.status];
  return `<article class="card cm-post" data-hook="${preview ? 'cm-preview' : 'cm-post'}" data-kind="post" data-id="${esc(p.id || '')}" data-code="${esc(p.code)}" data-ret="${p.ret}" data-source="${p.source}">
    ${gone ? `<div class="msg err" data-hook="cm-gone" data-status="${esc(p.status)}">${gone}</div>` : ''}
    <header>${logo(p.code, name)}<a class="cm-stock" href="${esc(stockHref(p.code))}" data-hook="cm-stock"><b>${esc(name || p.code)}</b> <span>${esc(p.code)}</span></a><span class="tag">${STATE[p.state] || ''}</span><b class="cm-ret ${cls(p.ret)}" data-hook="cm-ret">${pct(p.ret)}</b></header>
    <p class="cm-facts">${facts}${money ? `<br><span data-hook="cm-money">${money}</span>` : ''}</p>
    ${p.body ? `<p class="cm-body" data-hook="cm-body">${esc(p.body)}</p>` : ''}
    <p class="cm-from ${p.source === 'paper' ? 'paper' : ''}" data-hook="cm-from">${FROM[p.source]}</p>
    ${foot(p, preview ? '' : `${full ? '' : `<a href="#/community/post/${esc(p.id)}" class="link-btn" data-hook="cm-open">留言 ${p.comments}</a>`}${buttons(p)}`)}</article>`;
}
const foot = (p, actions) => `<footer><span><b>${esc(term(p.author))}</b>${p.staff ? '<span class="badge">站長</span>' : ''} <small>#${esc(p.tag)}</small>${p.created_at ? ` · <time>${esc(when(p.created_at))}</time>` : ''}</span>${actions ? `<span class="cm-acts">${actions}</span>` : ''}</footer>`;
const b = (a, label) => `<button type="button" class="link-btn" data-a="${a}" data-hook="cm-${a}">${label}</button>`;
function buttons(p) {
  if (p.mine) return b('delete', '刪除');
  if (!signedIn()) return '';
  return account.isAdmin() ? `${b('remove', '下架')}${b('ban', '禁止發言')}` : `${b('report', '檢舉')}${b('block', '封鎖')}`;
}

/** 卡片和留言上的按鈕 */
async function act(e, x) {
  const btn = e.target.closest('[data-a]'), el = btn?.closest('[data-id]'); if (!btn || !el) return;
  const { kind, id } = el.dataset, a = btn.dataset.a, back = kind === 'post' && x.ask.tab === 'post';
  const done = text => { toast(text); if (back) location.hash = '#/community'; else x.again(); };
  try {
    if (a === 'delete' && await dialog({ title: '刪除', ok: '刪除', body: `<p>${kind === 'post' ? '這篇貼文和底下的留言都會刪掉，不能復原。' : '這則留言會刪掉，不能復原。'}</p>` })) { await api.remove(kind, id); done('刪掉了'); }
    if (a === 'report') {
      const why = await dialog({ title: '檢舉', ok: '送出檢舉', body: `<label class="cm-field">原因<select name="r">${REASONS.map(r => `<option>${r}</option>`).join('')}</select></label><label class="cm-field">補充（可以不寫）<textarea name="t" rows="3" maxlength="250"></textarea></label><p class="muted small">站長看得到原因，看不到是誰檢舉的。</p>`, collect: f => [f.r.value, f.t.value.trim()].filter(Boolean).join('：') });
      if (why) { await api.report(kind, id, why); toast('已送出檢舉，謝謝'); x.again(); }
    }
    if (a === 'block' && await dialog({ title: '封鎖這個人', ok: '封鎖', body: '<p>你不會再看到他的貼文和留言，他也不能在你的貼文留言。他不會收到通知。要解除，到「我的」最下面。</p>' })) { await api.block(kind, id); done('封鎖了'); }
    if (a === 'remove' || a === 'ban') {
      const ban = a === 'ban', why = await dialog({ title: ban ? '禁止這個人發言' : '下架', ok: ban ? '禁止發言' : '下架', body: `<p>${ban ? '他的貼文和留言會全部藏起來，也不能再發言。帳號的其他功能照常。' : '別人會看不到，作者看得到原因。'}</p><label class="cm-field">原因（作者會看到）<input name="t" maxlength="200"></label>`, collect: f => ({ t: f.t.value.trim() }) });
      if (why) { await (ban ? api.admin.ban(kind, id, why.t) : api.admin.set(kind, id, true, why.t)); if (x.ask.tab === 'review') x.again(); else done(ban ? '他不能再發言了' : '下架了'); }
    }
    if (a === 'restore') { await api.admin.set(kind, id, false); x.again(); }
    if (a === 'unban') { await api.admin.unban(id); x.again(); }
    if (a === 'unblock') { await api.unblock(id); x.again(); }
  } catch (err) { toast(api.friendly(err), true); }
}

// ---------------------------------------------------------------- 清單

/** 一頁一頁接下去。load(第幾頁) 回傳貼文 */
async function feed(x, at, load, empty) {
  let page = 0;
  const more = async () => {
    const rows = await load(page); if (!x.alive()) return;
    at.querySelector('[data-more]')?.remove();
    if (!rows.length && !page) { at.innerHTML = empty; return; }
    at.insertAdjacentHTML('beforeend', rows.map(p => card(p, x.byCode)).join('') + (rows.length === api.PAGE ? '<button type="button" class="btn cm-more" data-more data-hook="cm-more">看更早的</button>' : ''));
    page++;
    const btn = at.querySelector('[data-more]'); if (btn) btn.onclick = async () => { btn.disabled = true; try { await more(); } catch (err) { btn.disabled = false; toast(api.friendly(err), true); } };
  };
  await more();
}

async function drawFeed(x) {
  const { main, byCode, ask } = x, code = ask.code && byCode.has(ask.code) ? ask.code : null, name = code && byCode.get(code).name;
  main.innerHTML = `${code ? `<div class="card cm-one" data-hook="cm-one" data-code="${esc(code)}"><div class="with-logo">${logo(code, name)}<div><b>${esc(name)}</b> <span class="muted">${esc(code)}</span></div><a href="#/community" class="link-btn" data-hook="cm-all">看全部股票</a></div><div class="toolbar">${stockLinks(code, 'community', 'btn sm')}${starButton(byCode, code)}${alertButton(code)}</div></div>` : ''}<div id="cm-list" data-hook="cm-list"><p class="muted">讀取中…</p></div>`;
  const at = main.querySelector('#cm-list'), first = await api.list({ code, page: 0 }); if (!x.alive()) return;
  at.innerHTML = '';
  await feed(x, at, p => (p ? api.list({ code, page: p }) : first), `<div class="card center" data-hook="cm-empty"><h3>${code ? `還沒有人曬 ${esc(name)}` : '還沒有人曬單'}</h3><p class="muted">從你記的持股或模擬交易選一筆，或自己填。預設只公開報酬率，不會公開金額。</p></div>`);
}

async function drawMine(x) {
  const { main } = x;
  if (!signedIn()) { main.innerHTML = `<div class="card center"><h3>登入後才看得到</h3><p class="muted">你貼過的文會在這裡。</p>${account.getState().ready ? LOGIN : ''}</div>`; return; }
  const [first, blocked] = await Promise.all([api.list({ mine: true }), api.blocked()]); if (!x.alive()) return;
  main.innerHTML = `<div id="cm-list" data-hook="cm-list"></div>${blocked.length ? `<div class="card" data-hook="cm-blocked"><h3>封鎖的人</h3><ul class="cm-people">${blocked.map(k => `<li data-id="${esc(k.id)}"><span>${esc(term(k.name))} <small>#${esc(k.tag)}</small></span>${b('unblock', '解除')}</li>`).join('')}</ul></div>` : ''}`;
  await feed(x, main.querySelector('#cm-list'), p => (p ? api.list({ mine: true, page: p }) : first), '<div class="card center" data-hook="cm-empty"><h3>你還沒有貼過</h3><p class="muted">按上面的「曬單」就可以貼。</p></div>');
}

// ---------------------------------------------------------------- 一篇貼文

const BACK = '<p><a href="#/community" data-hook="cm-back">← 回交流區</a></p>';
const WHY = { banned: r => `你目前不能在交流區發言。${r ? `原因：${esc(r)}。` : ''}有疑問請寫信給站長。`, new: () => '註冊滿一天才能發言，這是為了擋詐騙帳號。' };
async function drawPost(x) {
  const { main, ask, byCode } = x, p = await api.get(ask.id); if (!x.alive()) return;
  if (!p) { main.innerHTML = `${BACK}<div class="card" data-hook="cm-nopost"><h3>找不到這篇貼文</h3><p class="muted">作者可能刪掉了，或被隱藏、下架了。</p></div>`; return; }
  const [rows, me] = await Promise.all([api.thread(p.id), signedIn() ? api.me() : null]); if (!x.alive()) return;
  const may = p.status === 'public';
  main.innerHTML = `${BACK}${card(p, byCode, { full: true })}
    <div class="card cm-talk" data-hook="cm-talk"><h3>留言 <small class="muted">${rows.filter(r => r.status === 'public').length} 則</small></h3>
      ${rows.map(r => `<div class="cm-comment" data-hook="cm-comment" data-kind="comment" data-id="${esc(r.id)}">${r.status !== 'public' ? `<p class="warn-text">${r.status === 'removed' ? `已經下架${r.removed_reason ? `：${esc(r.removed_reason)}` : ''}` : r.status === 'author' ? '作者被停用、隱藏或禁止發言，別人現在看不到' : '檢舉的人比較多，先隱藏起來等站長看'}</p>` : ''}<p class="cm-body">${esc(r.body)}</p>${foot(r, buttons(r))}</div>`).join('') || '<p class="muted">還沒有人留言。</p>'}
      ${!may ? '' : !signedIn() ? `<p class="muted">登入後才能留言。</p>${LOGIN}` : WHY[me?.why] ? `<p class="muted" data-hook="cm-cannot">${WHY[me.why](me.reason)}</p>`
        : `<form class="cm-form" data-hook="cm-form"><label class="cm-field">用「${esc(term(me?.name))} #${esc(me?.tag)}」留言<textarea name="t" rows="3" maxlength="${C.COMMENT_MAX}" required></textarea></label><div class="form-msg" role="alert"></div><button class="btn primary" data-hook="cm-send">留言</button></form>`}</div>`;
  const f = main.querySelector('.cm-form'); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault(); const send = f.querySelector('button'), msg = f.querySelector('.form-msg'); send.disabled = true; msg.innerHTML = '';
    try { await api.comment(p.id, f.t.value); if (x.alive()) await drawPost(x); } catch (err) { msg.innerHTML = `<div class="msg err" data-hook="cm-refused">${esc(api.friendly(err))}</div>`; send.disabled = false; }
  };
}

// ---------------------------------------------------------------- 曬單

const TABS = [['holdings', '我的持股'], ['paper', '模擬交易'], ['manual', '自己填']];
const NONE = { holdings: '「我的持股」裡沒有可以曬的。先去<a href="#/holdings">記一筆</a>，或選「自己填」。', paper: '「模擬交易」裡還沒有成交的單。先去<a href="#/paper/manual">自己下單</a>，或選別的。' };
async function compose(x, { code = null, from = null } = {}) {
  if (!account.getState().ready) await new Promise(ok => { const off = account.onAuthChange(st => { if (st.ready) { off(); ok(); } }); });
  if (!x.alive()) return;
  if (!signedIn()) { toast('登入後才能曬單', true); x.root.querySelector('.cm-scam').insertAdjacentHTML('afterend', x.root.querySelector('[data-hook="cm-need"]') ? '' : `<div class="card center" data-hook="cm-need"><p>登入後才能曬單和留言。</p>${LOGIN}</div>`); return; }
  let me; try { me = await api.me(); } catch (err) { toast(api.friendly(err), true); return; }
  if (!x.alive()) return;
  if (WHY[me?.why]) { await dialog({ title: '現在不能曬單', ok: '知道了', body: `<p data-hook="cm-cannot">${WHY[me.why](me.reason)}</p>` }); return; }
  if (!me?.posts_left) { toast('今天已經貼了 5 篇，明天再來', true); return; }
  let src = from || 'holdings', choices = {}, pick = null, doc = null, docCode = '', state = 'open', error = '', turn2 = 0;
  const id = await dialog({
    title: '曬單', ok: '貼出',
    body: `<div class="cm-compose" data-hook="cm-compose"><div class="seg wide">${TABS.map(([k, t]) => `<button type="button" data-src="${k}" data-hook="cm-src-${k}">${t}</button>`).join('')}</div>
      <div data-pick></div>
      <div data-manual hidden><div class="seg wide"><button type="button" data-state="open" data-hook="cm-state-open">還持有</button><button type="button" data-state="closed" data-hook="cm-state-closed">已賣出</button></div>
        <div class="dlg-grid"><label>股票代號<input name="code" list="cm-codes" autocomplete="off" placeholder="例如 2330" value="${esc(code || '')}"><datalist id="cm-codes"></datalist></label><span class="cm-name" data-name></span>
        <label>買進日<input name="d0" type="date" min="1990-01-01" max="${today()}"></label><label>買進價<input name="px0" type="number" step="any" min="0"></label>
        <label data-sold>賣出日<input name="d1" type="date" min="1990-01-01" max="${today()}"></label><label data-sold>賣出價<input name="px1" type="number" step="any" min="0"></label></div></div>
      <label class="cm-field">想法（可以不寫）<textarea name="body" rows="3" maxlength="${C.BODY_MAX}" placeholder="為什麼買、為什麼賣" data-hook="cm-text"></textarea></label>
      <label class="cm-check"><input type="checkbox" name="price" data-hook="cm-show-price"> 公開成本和價格</label><label class="cm-check" data-qty><input type="checkbox" name="qty" data-hook="cm-show-qty"> 公開股數</label>
      <div data-warn></div><p class="muted small">任何人都看得到這些，沒登入也可以：</p><div data-see data-hook="cm-see"></div>
      <p class="muted small">名字可以到<a href="#/account">我的帳號</a>改。貼出後不能改，可以刪除。今天還能貼 ${me.posts_left} 篇。按「貼出」表示你同意版規。</p></div>`,
    collect: async f => {
      const t = current(f); if (!t) throw new Error(error || '先選一筆');
      try { return await api.post(t, opts(f)); } catch (err) { throw new Error(api.friendly(err)); }
    },
    onReady(d, done) {
      const f = d.querySelector('form'), q = s => d.querySelector(s);
      const sync = () => {
        d.querySelectorAll('[data-src]').forEach(el => { el.classList.toggle('active', el.dataset.src === src); el.setAttribute('aria-pressed', el.dataset.src === src); });
        d.querySelectorAll('[data-state]').forEach(el => { el.classList.toggle('active', el.dataset.state === state); el.setAttribute('aria-pressed', el.dataset.state === state); });
        q('[data-manual]').hidden = src !== 'manual'; q('[data-pick]').hidden = src === 'manual'; q('[data-qty]').hidden = src === 'manual';
        d.querySelectorAll('[data-sold]').forEach(el => { el.hidden = state !== 'closed'; });
        q('[data-name]').textContent = src === 'manual' ? x.byCode.get(f.code.value.trim().toUpperCase())?.name || '' : '';
        const t = current(f);
        q('[data-warn]').innerHTML = error && src === 'manual' ? `<p class="warn-text" data-hook="cm-bad">${esc(error)}</p>` : t?.rough ? '<p class="warn-text" data-hook="cm-rough">以前的配股、分割或減資可能沒算到，報酬率不一定準，貼之前看一下。</p>' : '';
        q('[data-see]').innerHTML = t ? card({ ...C.shown(t, opts(f)), author: me.name, tag: me.tag, staff: account.isAdmin() }, x.byCode, { preview: true }) : `<p class="muted cm-wait">${src === 'manual' ? '填好日期和價格，這裡會出現貼出來的樣子。' : '選好以後，這裡會出現貼出來的樣子。'}</p>`;
      };
      const load = async () => {
        const mine = ++turn2; pick = null; sync();
        if (src === 'manual') return;
        if (!choices[src]) {
          q('[data-pick]').innerHTML = '<p class="muted">讀取中…</p>';
          try { choices[src] = await api.mineToShare(src, x); } catch (err) { q('[data-pick]').innerHTML = `<p class="warn-text">${esc(api.friendly(err))}</p>`; return; }
          if (mine !== turn2) return;
        }
        const list = choices[src], first = code ? list.findIndex(t => t.code === code) : -1;
        q('[data-pick]').innerHTML = list.length ? `<label class="cm-field">選一筆<select name="pick" data-hook="cm-pick"><option value="">請選擇</option>${list.map((t, i) => `<option value="${i}" ${i === first ? 'selected' : ''}>${esc(t.code)} ${esc(x.byCode.get(t.code)?.name || '')} ${STATE[t.state]} ${pct(t.ret)}${t.state === 'closed' ? ` ${esc(t.day)}` : ''}</option>`).join('')}</select></label>` : `<p class="muted" data-hook="cm-none">${NONE[src]}</p>`;
        if (first >= 0) pick = list[first];
        sync();
      };
      const readDoc = async () => {
        const c = f.code.value.trim().toUpperCase(); if (c === docCode) return;
        docCode = c; doc = null; if (!x.byCode.has(c)) return;
        try { const got = await x.loadStock(c); if (docCode === c) doc = got; } catch { /* 讀不到就當成找不到 */ }
        sync();
      };
      f.addEventListener('input', e => {
        if (e.target.name === 'pick') pick = f.pick.value === '' ? null : choices[src][Number(f.pick.value)];
        if (e.target === f.code) { q('#cm-codes').innerHTML = x.find(f.code.value).slice(0, 12).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join(''); readDoc(); }
        sync();
      });
      f.addEventListener('click', e => {
        const s = e.target.closest('[data-src]'), st = e.target.closest('[data-state]');
        if (s) { src = s.dataset.src; load(); if (src === 'manual') readDoc(); }
        if (st) { state = st.dataset.state; sync(); }
        if (e.target.closest('a')) done(null);           // 連到別頁時先關掉對話框
      });
      load(); if (src === 'manual') readDoc();
    },
  });
  if (!id) return;
  toast('貼出去了'); if (location.hash === '#/community') x.again(); else location.hash = '#/community';

  function opts(f) { return { price: f.price.checked, qty: f.qty.checked && src !== 'manual', body: f.body.value }; }
  /** 現在選的那一張單。還不能貼的話是 null，原因放在 error */
  function current(f) {
    error = '';
    if (src !== 'manual') return pick;
    const v = { code: f.code.value.trim().toUpperCase(), state, d0: f.d0.value, px0: f.px0.value, d1: f.d1.value, px1: f.px1.value };
    const ready = v.code.length >= 4 && isDay(v.d0) && v.px0 && (state === 'open' || (isDay(v.d1) && v.px1)); if (!ready) { error = ''; return null; }
    if (isWeekend(v.d0) || (state === 'closed' && isWeekend(v.d1))) { error = '那天是週末，確認一下日期。'; return null; }
    if (x.byCode.has(v.code) && !doc) return null;       // 還在讀
    try { return C.fromForm(v, doc); } catch (err) { error = err.message; return null; }
  }
}

// ---------------------------------------------------------------- 站長：處理檢舉

async function drawReview(x) {
  const { main, byCode } = x;
  if (!account.isAdmin()) { main.innerHTML = `<div class="card"><p class="muted">${account.getState().ready ? '這一頁只有管理員能看。' : '讀取帳號狀態中…'}</p></div>`; return; }
  const [rows, banned] = await Promise.all([api.admin.list(), api.admin.banned()]); if (!x.alive()) return;
  main.innerHTML = `${rows.map(r => `<div class="card cm-case" data-hook="cm-case" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}" data-status="${esc(r.status)}">
      <div class="st-row"><h3>${r.kind === 'post' ? '貼文' : '留言'}：${esc(byCode.get(r.code)?.name || r.code)} <a class="small" href="#/community/post/${esc(r.post_id)}" data-hook="cm-case-open">看整篇</a></h3><span class="muted small">${esc(when(r.created_at))}</span></div>
      <p class="cm-body">${esc(r.body) || '<span class="muted">沒有寫想法</span>'}</p>
      <p class="muted small">${esc(term(r.author))} #${esc(r.tag)}（${esc(r.author_email)}）${r.banned ? '，已經禁止發言' : ''}</p>
      <p>${{ removed: `<span class="up">已下架</span>${r.removed_reason ? `：${esc(r.removed_reason)}` : ''}`, hidden: `<span class="up">自動隱藏了，等你看</span>，${r.report_count} 個人檢舉` }[r.status] || `${r.report_count} 個人檢舉`}</p>
      ${r.reasons?.length ? `<ul class="cm-why">${r.reasons.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="toolbar">${r.status === 'removed' ? '' : '<button class="btn danger" data-a="remove" data-hook="cm-case-remove">下架</button>'}<button class="btn" data-a="restore" data-hook="cm-case-restore">${r.status === 'public' ? '沒問題，清掉檢舉' : '沒問題，恢復'}</button>${r.banned ? '' : '<button class="btn" data-a="ban" data-hook="cm-case-ban">禁止發言</button>'}</div></div>`).join('') || '<div class="card" data-hook="cm-clean"><p class="muted">目前沒有檢舉。</p></div>'}
    ${banned.length ? `<div class="card" data-hook="cm-banned"><h3>禁止發言的人</h3><ul class="cm-people">${banned.map(k => `<li data-id="${esc(k.id)}"><span>${esc(term(k.name))} <small>#${esc(k.tag)}（${esc(k.email)}）${k.reason ? `：${esc(k.reason)}` : ''}</small></span>${b('unban', '恢復發言')}</li>`).join('')}</ul></div>` : ''}`;
}
