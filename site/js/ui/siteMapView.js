// 管理頁的「網站地圖」：功能分成哪幾群、每個功能在哪裡、跟哪些功能有關。內容跟功能連動表是同一份 featureMap.js，
// 所以網站加了功能，這裡就會跟著有；忘了分群，測試會失敗、不會發佈。
import { tree, related, groupLinks, FEATURE, PLACE, GROUPS } from '../featureMap.js';
import { esc } from './html.js';
import { menuPath } from './navView.js';

const box = document.createElement('div');          // 換分頁再回來，選到的功能還在
const NAME = Object.fromEntries(GROUPS.map(g => [g.id, g.name]));
let drawn = false, picked = null;

/** 上方選單顯示的字，直接看現在的選單，改了選單這裡就跟著變 */
const OUTSIDE = { account: '右上角的帳號', about: '左邊最下面的「資料說明」，手機在右上角' };
const menuName = id => (id ? OUTSIDE[id] || `上方選單「${menuPath(id).map(esc).join(' › ')}」` : '');
const whereOf = f => [menuName(f.menu), f.path].filter(Boolean).join(' › ');

const feature = f => `<li data-hook="map-feature" data-id="${f.id}"><button type="button" class="sm-f" data-f="${f.id}" aria-pressed="false"><b>${f.name}</b><small>${esc(whereOf(f))}</small><span>${esc(f.what)}</span></button>${f.kids?.length ? `<ul>${f.kids.map(feature).join('')}</ul>` : ''}</li>`;

export function renderSiteMap(at) {
  at.append(box);
  if (drawn) return;
  drawn = true;
  box.innerHTML = `<div class="card sm" data-hook="site-map">
    <h3>網站地圖 <small class="muted">Site map</small></h3>
    <p class="muted">功能分成 ${GROUPS.length} 群，照平常使用的順序排。點一個功能，跟它有關的會亮起來，也看得到怎麼連。</p>
    <div class="sm-body"><ol class="sm-groups">${tree().map((g, i) => `<li class="sm-g" data-hook="map-group" data-id="${g.id}">
      <div class="sm-head"><i>${i + 1}</i><div><b>${g.name}</b><small>${g.what}</small></div></div>
      <ul>${g.features.map(feature).join('')}</ul>
      <div class="sm-links"><span>連到</span>${groupLinks(g.id).map(x => `<span class="${x.todo ? 'todo' : ''}" title="${x.todo ? `還有 ${x.todo} 組沒接` : ''}">${NAME[x.id]} <b>${x.ok}</b>${x.todo ? `<em>！${x.todo}</em>` : ''}</span>`).join('')}</div></li>`).join('')}</ol>
    <aside class="sm-one" data-hook="map-one" aria-live="polite"></aside></div></div>`;
  box.onclick = e => {
    if (e.target.closest('[data-x]')) { select(null); return; }
    const id = e.target.closest('[data-f]')?.dataset.f; if (id) select(id === picked ? null : id);
  };
  select(picked);
}

function select(id) {
  picked = id;
  const rel = id ? new Map(related(id).map(r => [r.id, r])) : new Map();
  box.querySelector('.sm').classList.toggle('picking', Boolean(id));
  for (const b of box.querySelectorAll('.sm-f')) {
    const f = b.dataset.f, r = rel.get(f);
    b.classList.toggle('on', f === id); b.classList.toggle('rel', Boolean(r)); b.classList.toggle('todo', r?.state === 'todo'); b.setAttribute('aria-pressed', f === id);
  }
  const el = box.querySelector('.sm-one'); el.dataset.id = id || '';
  if (!id) { el.innerHTML = '<p class="muted">點左邊任何一個功能，看它跟誰有關。</p>'; return; }
  const f = FEATURE[id], list = [...rel.values()], groups = GROUPS.map(g => [g, list.filter(r => PLACE[r.id].group === g.id)]).filter(([, l]) => l.length);
  // 「從…」是寫在對方那一列的：從對方那邊連過來
  el.innerHTML = `<div class="sm-title"><h4>${f.name}</h4><button type="button" class="icon-btn" data-x aria-label="關閉">✕</button></div>
    <p>${esc(PLACE[id].what)}</p><p class="muted small">${esc(whereOf(PLACE[id]))}</p>
    <p><a class="btn sm" href="${f.open}" data-hook="map-open">打開這一頁</a></p>
    <p class="small">跟 ${list.length} 個功能有關${list.some(r => r.state === 'todo') ? `，其中 ${list.filter(r => r.state === 'todo').length} 個還沒接` : ''}</p>
    ${groups.map(([g, l]) => `<h5>${g.name}</h5><ul>${l.map(r => `<li class="${r.state}" data-hook="map-related" data-id="${r.id}"><button type="button" data-f="${r.id}">${FEATURE[r.id].name}</button><span>${r.state === 'todo' ? '還沒接：' : ''}${r.from === id || r.state === 'todo' ? '' : `從${FEATURE[r.id].name}：`}${esc(r.how)}</span></li>`).join('')}</ul>`).join('')}`;
  el.scrollTop = 0;
}
