// 公開策略的畫面：清單、單一策略、作者的「公開」面板、管理員處理檢舉。
// 名稱、說明、作者、策略內容都是別人寫的，放進網頁前一律用 esc() 處理，網址也不會變成可以點的連結。
import { esc, cls as tone } from '../html.js';
import { num, numPct as pct } from '../../format.js';
import * as account from '../../account.js';
import { highlight } from './editor.js';
import { createRunPanel } from './runPanel.js';
import { isPine } from '../../strategy/compileAny.js';
import * as api from '../../strategy/shared.js';
import { MIN_TRADES, MIN_USED, facts } from '../../strategy/ranks.js';
import { isIndicator, adopt } from '../../indicator/list.js';

const day = t => new Date(t).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
const DISCLAIMER = '公開策略是會員自己寫的規則，沒有經過審核，也不是買賣建議。過去的回測結果不保證未來。', IND_DISCLAIMER = '公開指標是會員自己寫的程式，沒有經過審核，也不是買賣建議。';

// 換頁很快時，舊的回應晚到不要蓋掉新的畫面
let turn = 0;

// ---------------------------------------------------------------- 清單

let search = '', page = 0, last = null, lastSort;
const SORT = { new: '最新', used: '最多人用', test: '回測表現' };
/** 清單的網址。沒說哪一種排法，就回到剛剛看的那一種 */
const listHref = (kind, sort = kind === last ? lastSort : '') => `${kind === 'indicator' ? '#/indicators' : '#/strategy/public'}${sort ? `?sort=${sort}` : ''}`;
// 回測排行裡沒有名次的原因
const BAD = { few: `賣掉的不到 ${MIN_TRADES} 筆，太少了`, idle: `大部分時間沒有進場（資金平均用不到 ${MIN_USED}%）`, ahead: '程式用到還沒發生的股價，數字不真實', error: '照排行的設定跑不出來', slow: '算太久，停下來了', edited: '作者剛改過，下次更新資料時重算', wait: '還沒算到，下次更新資料時會算' };
// 還沒有人公開時，說怎麼讓自己的出現在這裡
const EMPTY = {
  strategy: '還沒有人公開策略。登入後寫好自己的策略並儲存，按「公開」就會出現在這裡。<a href="#/strategy">寫策略</a>',
  indicator: '還沒有人公開指標。登入後在線圖旁邊寫好指標並儲存，按「更多」、「到策略頁」，再按「公開」，就會出現在這裡。<a href="#/chart?ind=new" data-hook="shared-write">寫指標</a>',
};

// 每一種排法右邊列哪幾欄，每一欄：[標題, 一個策略 → 內容]。第一欄就是照著排的那個數字
const users = s => `<span data-hook="shared-users">${Number(s.users ?? 0).toLocaleString()} 人</span>`, born = s => esc(day(s.published_at ?? s.updated_at));
const COLS = {
  test: () => [['平均報酬', s => `<span class="${tone(s.test.ret)}">${pct(s.test.ret)}</span>`], ['最大回落', s => pct(s.test.dd)], ['賣掉幾筆', s => num(s.test.trades, 0)], ['資金平均用了', s => `${num(s.test.used, 0)}%`]],
  used: () => [['用過的人數', users], ['發表日期', born]],
  new: () => [['發表日期', born], ...(api.counts() ? [['用過的人數', users]] : [])],
};
/** 排行榜的一列。numbered：這張表有沒有名次那一欄 */
function line(s, mode, cols, numbered) {
  const n = s.place, bad = mode === 'test' && s.test.bad;
  return `<a data-hook="shared-card" data-id="${esc(s.id)}" class="sh-row${n && n <= 3 ? ` sh-top sh-top-${n}` : ''}" href="#/strategy/public/${esc(s.id)}">
          ${numbered ? `<span class="sh-place"${n ? ' data-hook="shared-place"' : ''}>${n || ''}</span>` : ''}
          <div class="sh-what"><h3>${esc(s.name)}${s.mine ? '<span class="badge">我的</span>' : ''}</h3>
            <small><bdi>${esc(s.author)}</bdi>${mode === 'test' ? ` · ${born(s)}${s.users ? ` · <span data-hook="shared-users">${s.users.toLocaleString()} 人用過</span>` : ''}` : ''}</small>
            <p>${esc(s.description) || '<span class="muted">作者沒有寫說明</span>'}</p></div>
          ${bad ? `<div class="sh-bad" data-hook="shared-bad" data-why="${bad}">${BAD[bad]}</div>` : `<dl class="sh-nums" data-hook="shared-nums"${mode === 'test' ? ` data-ret="${s.test.ret}"` : ''}>${cols.map(([label, value]) => `<div><dt>${label}</dt><dd>${value(s)}</dd></div>`).join('')}</dl>`}</a>`;
}
/** 一張排行榜。電腦上標題在最上面一列，手機上寫在每個數字上面 */
function board(rows, mode, { ind, numbered, head = true }) {
  const cols = COLS[mode]();
  return !rows.length ? '' : `<div class="sh-board${numbered ? ' numbered' : ''}" data-cols="${cols.length}" data-hook="shared-board">${head ? `<div class="sh-head" aria-hidden="true">${numbered ? '<span>名次</span>' : ''}<span>${ind ? '指標' : '策略'}</span><div class="sh-nums">${cols.map(([label]) => `<span>${label}</span>`).join('')}</div></div>` : ''}${rows.map(s => line(s, mode, cols, numbered)).join('')}</div>`;
}
/** 這個排法怎麼算的 */
function explain(sort, { top, since, ranks }) {
  if (sort === 'used') return `<p class="muted small" data-hook="sort-note">有幾個會員複製或加到 K 線圖。一個人只算一次，作者自己和沒登入的人不算${since ? `，從 ${esc(day(since))} 開始算` : ''}。${top ? '' : search ? '找到的這些還沒有人用過。' : '<b>現在每一個都是 0 人，所以還沒有名次</b>，先照發表時間排。'}</p>`;
  if (sort !== 'test') return '';
  if (!ranks) return '<p class="muted small" data-hook="sort-note">回測還沒算好，先照發表時間排。</p>';
  const f = facts(ranks);
  return `<div class="sh-note" data-hook="sort-note"><p>從 ${f.from} 到 ${f.to}，在全部 ${f.stocks} 檔上市股票和 ETF 上各用 ${f.capital} 元照規則買賣，再平均。同一段時間，每一檔都一直抱著是 <b class="${tone(f.hold)}">${pct(f.hold)}</b>。</p>
      <details data-hook="sort-how"><summary>怎麼排的、要注意什麼</summary><ul>
        <li>這是過去的成績，不保證未來，不是推薦，也不是買賣建議。</li>
        <li>看過這段股價才寫的規則，也可能排在前面。換一段時間再跑一次，比較看得出來。</li>
        <li>時段、股票、本金、手續費和滑價，每個策略都一樣，不管作者自己怎麼設定。你自己按進去跑，設定不同，數字就會不一樣。</li>
        <li>賣掉的少於 ${MIN_TRADES} 筆，或資金平均用不到 ${MIN_USED}% 的，不排名次：幾乎沒有買賣，碰巧就會排在前面。</li>
        <li>每天更新資料後重算。用真正的成交價，股利沒有算進去。上櫃股票的歷史還不夠長，沒有放進來。</li>
        <li>開盤就鎖漲停的當作買不到，一次最多買當天成交量的 10%。Pine 程式裡寫的借錢放大、用收盤價成交，這裡不算。</li>
      </ul></details></div>`;
}

/**
 * kind：'strategy' 只列策略，'indicator' 只列指標。base 是資料夾網址。
 * want 是網址上的排法。沒寫的話，策略先看回測表現；指標有人用過就先看最多人用，都還沒有人用就先看最新
 */
export async function renderBrowse(root, kind, want, base = '') {
  const my = ++turn, ind = kind === 'indicator';
  if (kind !== last) { search = ''; page = 0; }
  if (want !== lastSort) page = 0;
  last = kind; lastSort = want;
  root.innerHTML = `<div class="note st-note">${ind ? IND_DISCLAIMER : DISCLAIMER}</div>
    <div class="sh-bar"><form class="toolbar sh-search"><input id="sh-q" data-hook="shared-find" maxlength="40" placeholder="搜尋名稱或說明" aria-label="${ind ? '搜尋公開指標' : '搜尋公開策略'}" value="${esc(search)}"><button class="btn">搜尋</button></form>
      <nav class="sh-sorts" id="sh-sorts" aria-label="排序"></nav></div>
    <div id="sh-list"><p class="muted">讀取中…</p></div>`;
  root.querySelector('form').onsubmit = e => { e.preventDefault(); search = root.querySelector('#sh-q').value.trim(); page = 0; load(); };
  let pick = want ?? (ind ? null : 'test');
  /** 現在真的照哪一種排：指標沒有回測，還沒開始算人數時沒有最多人用 */
  const real = () => (api.sortsOf(kind).includes(pick ?? 'used') ? pick ?? 'used' : 'new');
  function drawSorts() {
    const now = real();
    root.querySelector('#sh-sorts').innerHTML = api.sortsOf(kind).map(k => `<a class="chip-btn${k === now ? ' active' : ''}" data-hook="sort-${k}" href="${listHref(kind, k)}"${k === now ? ' aria-current="true"' : ''}>${SORT[k]}</a>`).join('');
  }
  async function load() {
    const box = root.querySelector('#sh-list');
    try {
      const got = await api.listKind(kind, search, page, { sort: real(), base }), { rows, more, capped } = got;
      if (my !== turn) return;
      pick ??= got.top ? 'used' : 'new';
      drawSorts();
      const sort = real(), mode = sort === 'test' && !got.ranks ? 'new' : sort, none = mode === 'test' ? s => s.test.bad : mode === 'used' && got.top ? s => !s.users : () => false;      // none：沒有名次的放在另一張表
      const first = rows.findIndex(none), split = first < 0 ? rows.length : first, numbered = rows.some(s => s.place);
      box.innerHTML = rows.length ? `${explain(sort, got)}${search && mode !== 'new' ? '<p class="muted small" data-hook="no-place">搜尋時只列出一部分，不寫名次。</p>' : ''}${board(rows.slice(0, split), mode, { ind, numbered })}
        ${split < rows.length ? `<h3 class="sh-rest" data-hook="shared-rest">${mode === 'test' ? '沒有排名次的' : '還沒有人用過的'}</h3>${board(rows.slice(split), mode, { ind, numbered, head: false })}` : ''}
        <div class="toolbar">${page > 0 ? '<button class="btn" data-go="-1">上一頁</button>' : ''}${more ? '<button class="btn" data-go="1">下一頁</button>' : ''}</div>${capped && !more ? `<p class="muted small">只列出前 ${capped} 個，要找其他的請用搜尋。</p>` : ''}`
        : `<div class="card" data-hook="shared-empty"><p class="muted">${search ? (ind ? '沒有符合的公開指標。' : '沒有符合的公開策略。') : page ? '沒有更多了。' : EMPTY[kind]}</p></div>`;
      box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { page += +b.dataset.go; load(); });
    } catch (err) {
      if (my === turn) box.innerHTML = `<div class="card"><p class="muted">${esc(api.friendly(err))}</p></div>`;
    }
  }
  drawSorts();
  await load();
}

// ---------------------------------------------------------------- 看一個公開策略

/** onKind(kind)：讀到內容，知道是策略還是指標了 */
export async function renderDetail(root, env, id, onCopy, onKind) {
  const my = ++turn;
  root.innerHTML = '<div class="card"><p class="muted">讀取中…</p></div>';
  let back = `<p><a href="${listHref('strategy')}" data-hook="shared-back">← 回公開策略</a></p>`;
  let s;
  try { s = await api.get(id); } catch (err) {
    if (my === turn) root.innerHTML = `${back}<div class="card"><p class="muted">${esc(api.friendly(err))}</p></div>`;
    return;
  }
  if (my !== turn) return;
  if (!s) { root.innerHTML = `${back}<div class="card"><h3>找不到這個策略</h3><p class="muted">作者可能已經取消公開，或被下架了。</p></div>`; return; }
  const c = s.checked, plots = c.ok && isIndicator(s.source), admin = account.isAdmin();
  if (plots) back = `<p><a href="${listHref('indicator')}" data-hook="shared-back">← 回公開指標</a></p>`;
  onKind(plots ? 'indicator' : 'strategy');
  root.innerHTML = `${back}
    <div class="card">
      <div class="st-row"><h3 class="sh-title">${esc(s.name)}${isPine(s.source) ? '<span class="badge">Pine Script</span>' : ''}${plots ? '<span class="badge">指標</span>' : ''}</h3><span class="muted small"><bdi>${esc(s.author)}</bdi> · ${esc(day(s.updated_at))}</span></div>
      ${s.status === 'removed' ? '<div class="msg err">已下架，只有管理員看得到。</div>' : ''}
      ${s.status === 'hidden' ? '<div class="msg err" data-hook="shared-hidden">作者已停用或隱藏，別人看不到這一頁，只有管理員看得到。</div>' : ''}
      ${s.description ? `<p class="sh-desc">${esc(s.description)}</p>` : ''}
      <pre data-hook="shared-code" class="sh-code" tabindex="0" aria-label="策略內容">${highlight(s.source, c.errors)}</pre>
      ${c.ok ? c.warnings.map(w => `<div class="st-warn">⚠ ${esc(w)}</div>`).join('') : `<div class="msg err">這個策略目前的語法有錯，不能執行。第 ${c.errors[0].line} 行：${esc(c.errors[0].message)}</div>`}
      <div class="note">${plots ? IND_DISCLAIMER : DISCLAIMER}</div>
      <div id="sh-panel"></div>
      <div class="toolbar">
        ${plots ? '<button class="btn primary" id="sh-chart" data-hook="shared-chart">加到 K 線圖</button>' : ''}
        <button class="btn" id="sh-copy" data-hook="shared-copy">複製到我的策略</button>
        <button class="btn" id="sh-link">複製網址</button>
        ${s.mine ? '<span class="muted small">這是你公開的策略，要修改請到「我的策略」。</span>' : s.status === 'public' ? '<button class="link-btn" id="sh-report" data-hook="shared-report">檢舉</button>' : ''}
        ${admin && s.status === 'public' ? '<button class="btn danger" id="sh-remove" data-hook="shared-remove">下架</button>' : ''}
        <span id="sh-msg" class="muted" role="status"></span>
      </div>
      <form id="sh-report-form" data-hook="shared-report-form" class="form" hidden>
        <label>檢舉原因（站長會看到原因，不會看到是誰檢舉的）<input name="reason" maxlength="300" required placeholder="例如：廣告、拉群組、冒充別人"></label>
        <button class="btn">送出檢舉</button>
      </form>
    </div>
    <div id="sh-result"></div>`;
  const $ = q => root.querySelector(q), say = t => { const el = $('#sh-msg'); if (el) el.textContent = t; };      // 等伺服器的時候可能已經換頁
  if (c.ok) { const p = createRunPanel($('#sh-panel'), $('#sh-result'), { getEnv: () => env, getSource: () => s.source, getName: () => `${s.name}（${s.author}）` }); p.setKind(Boolean(c.pine)); p.set(s.settings); }
  $('#sh-copy').onclick = () => { if (onCopy(api.copyOf(s))) api.used(s); };
  // 指標：複製一份成自己的，直接打開線圖看
  if (plots) $('#sh-chart').onclick = async () => {
    try { const id = await adopt(api.copyOf(s)); api.used(s); location.hash = `#/chart?ind=${encodeURIComponent(id)}`; } catch (err) { say(err.message); }
  };
  $('#sh-link').onclick = async () => {
    try { await navigator.clipboard.writeText(api.linkOf(s.id)); say('網址已複製'); } catch { say(`網址：${api.linkOf(s.id)}`); }
  };
  const form = $('#sh-report-form'), rep = $('#sh-report');
  if (rep) rep.onclick = () => {
    if (!account.getState().user) { say('請先登入才能檢舉'); return; }
    form.hidden = !form.hidden;
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const b = form.querySelector('button'); b.disabled = true;
    try { await api.report(s.id, form.reason.value); form.hidden = true; say('已送出檢舉，謝謝'); } catch (err) { say(api.friendly(err)); }
    b.disabled = false;
  };
  const rm = $('#sh-remove');
  if (rm) rm.onclick = () => takedown(s, () => renderDetail(root, env, id, onCopy, onKind), say);
}

async function takedown(s, done, say) {
  const reason = prompt(`下架「${s.name}」。作者會看到這個原因：`, '');
  if (reason === null) return;
  try { await api.adminRemove(s.id, true, reason); done(); } catch (err) { say(api.friendly(err)); }
}

// ---------------------------------------------------------------- 作者：公開、更新、取消

/** 編輯器裡的「公開」按鈕和面板 */
export function sharePanel(btn, box, { getRow, isDirty, isValid }) {
  let shared = new Map(), loadedFor = null, busy = false;

  async function refresh() {
    try { shared = new Map((await api.mine()).map(s => [s.strategy_id, s])); } catch { shared = new Map(); }
    sync();
  }
  function sync() {
    const user = account.getState().user?.id ?? null;
    if (user !== loadedFor) { loadedFor = user; shared = new Map(); if (user) refresh(); }
    const row = getRow(), s = row && shared.get(row.id);
    btn.textContent = !s ? '公開' : s.status === 'removed' ? '已下架' : s.version < row.version ? '公開中（有新版）' : '公開中';
    const go = box.querySelector('#pb-go');
    if (go) go.disabled = busy || isDirty() || !isValid();
    const why = box.querySelector('#pb-why');
    if (why) why.textContent = isDirty() ? '有還沒儲存的修改，請先儲存。' : !isValid() ? '語法還有錯，改好才能公開。' : '';
  }
  function draw(msg = '') {
    const row = getRow(); if (!row) { box.hidden = true; return; }
    const s = shared.get(row.id), shown = api.authorName(account.getState().profile?.display_name);
    box.hidden = false;
    box.innerHTML = `<div data-hook="share-box" data-state="${s ? s.status : 'private'}" class="st-row"><div class="label">公開這個策略</div><button class="icon-btn" data-x>關閉</button></div>
      ${s?.status === 'removed' ? `<div class="msg err">這個策略已被管理員下架${s.removed_reason ? `，原因：${esc(s.removed_reason)}` : ''}。你自己的這份還在，只是不能公開。</div>` : `
      <p class="muted">任何人（沒登入也可以）都能看到名稱、說明和完整的策略內容，也能複製一份去改。會顯示作者「<b>${esc(shown)}</b>」，不會顯示 Email 和本金。名字可以到<a href="#/account">我的帳號</a>改。</p>
      <p class="muted">公開的是現在這一版。之後的修改要再按一次更新才會公開，也可以隨時取消，但別人已經複製走的收不回來。</p>
      <label class="pb-label">說明（最多 500 字，請寫規則的想法，不要寫保證獲利或叫人買賣）<textarea id="pb-desc" data-hook="share-desc" maxlength="500" rows="3">${esc(s?.description ?? '')}</textarea></label>
      <div class="toolbar"><button class="btn primary" id="pb-go" data-hook="share-go">${s ? '更新公開內容' : '確定公開'}</button>
        ${s ? `<a class="btn" href="#/strategy/public/${esc(s.id)}">看公開頁</a><button class="btn danger" id="pb-stop" data-hook="share-stop">取消公開</button>` : ''}
        <span id="pb-why" class="muted"></span></div>`}
      <div class="muted" role="status">${esc(msg)}</div>`;
    box.querySelector('[data-x]').onclick = () => { box.hidden = true; };
    const act = async (fn, okText) => {
      busy = true; sync();
      let text = okText;
      const desc = box.querySelector('#pb-desc')?.value;
      try { await fn(); await refresh(); } catch (err) { text = api.friendly(err); }
      busy = false;
      if (getRow()?.id !== row.id || box.hidden) return;
      draw(text);
      if (text !== okText && desc !== undefined && box.querySelector('#pb-desc')) box.querySelector('#pb-desc').value = desc;
    };
    const go = box.querySelector('#pb-go'), stop = box.querySelector('#pb-stop');
    if (go) go.onclick = () => act(() => api.publish(row.id, box.querySelector('#pb-desc').value), s ? '已更新公開內容' : '已公開');
    if (stop) stop.onclick = () => { if (confirm('取消公開？別人就看不到了。')) act(() => api.unpublish(row.id), '已取消公開'); };
    sync();
  }
  btn.onclick = () => { if (box.hidden) draw(); else box.hidden = true; };
  return { sync, close: () => { box.hidden = true; } };
}

// ---------------------------------------------------------------- 管理員：處理檢舉

export async function renderReview(root) {
  const my = ++turn;
  const st = account.getState();
  if (!st.ready || !account.isAdmin()) {
    root.innerHTML = `<div class="card"><p class="muted">${st.ready ? '這一頁只有管理員能看。' : '讀取帳號狀態中…'}</p></div>`;
    if (!st.ready) { const off = account.onAuthChange(s => { if (s.ready) { off(); if (my === turn) renderReview(root); } }); }
    return;
  }
  root.innerHTML = '<div class="card"><p class="muted">讀取中…</p></div>';
  let rows;
  try { rows = await api.adminList(); } catch (err) { if (my === turn) root.innerHTML = `<div class="card"><p class="muted">${esc(api.friendly(err))}</p></div>`; return; }
  if (my !== turn) return;
  root.innerHTML = `<div class="note st-note">這裡只有「被檢舉」和「已下架」的公開策略。會員沒有公開的策略，管理員看不到。</div><div id="rv-msg" class="muted" role="status"></div>
    ${rows.map(s => `<div class="card" data-id="${esc(s.id)}">
      <div class="st-row"><h3><a href="#/strategy/public/${esc(s.id)}">${esc(s.name)}</a></h3><span class="muted small"><bdi>${esc(s.author)}</bdi>（${esc(s.author_email)}）</span></div>
      <p>${s.status === 'removed' ? `<span class="up">已下架</span>${s.removed_reason ? `：${esc(s.removed_reason)}` : ''}` : `被檢舉 ${s.report_count} 次`}</p>
      ${s.reasons?.length ? `<ul class="sh-desc">${s.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="toolbar">${s.status === 'removed' ? '<button class="btn" data-act="restore" data-hook="review-restore">恢復公開</button>' : '<button class="btn danger" data-act="remove" data-hook="review-remove">下架</button><button class="btn" data-act="dismiss" data-hook="review-dismiss">沒問題，清掉檢舉</button>'}</div>
    </div>`).join('') || '<div class="card"><p class="muted">目前沒有檢舉。</p></div>'}`;
  const say = t => { const el = root.querySelector('#rv-msg'); if (el) el.textContent = t; };
  root.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const s = rows.find(x => x.id === b.closest('[data-id]').dataset.id);
    if (b.dataset.act === 'remove') { takedown(s, () => renderReview(root), say); return; }
    try { await api.adminRemove(s.id, false); renderReview(root); } catch (err) { say(api.friendly(err)); }
  });
}
