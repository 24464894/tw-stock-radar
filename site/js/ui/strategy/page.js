// 「策略」頁的外框：我的策略 / 公開策略 兩個分頁，用網址切換（規則在 route.js）。公開指標也在這裡，只是換標題。
import { parseStrategyRoute } from '../../route.js';
import { take } from '../../strategy/handoff.js';
import { renderEditor, openCopy, openFrom, openSaved } from './editorView.js';
import { markNav, strategyNav } from '../navView.js';
import { renderBrowse, renderDetail, renderReview } from './sharedView.js';

let mine = null, pub = null;

export function renderStrategy(root, env) {
  if (!mine) {
    root.innerHTML = `<div class="wrap st">
      <div class="page-head" data-head="strategy"><div><h2>策略</h2><p>貼上 Pine Script 或自己寫買賣規則，用台股歷史股價回測，或拿來挑今天符合的股票。想畫在 K 線圖上，<a href="#/chart?ind=new" data-hook="st-write-indicator">自己寫指標</a>。</p></div>
        <nav class="seg-tabs" aria-label="策略分頁"><a class="seg-btn" href="#/strategy" data-sub="mine">我的策略</a><a class="seg-btn" href="#/strategy/public" data-sub="public" data-hook="st-public-tab">公開策略</a></nav></div>
      <div class="page-head" data-head="indicator" hidden><div><h2>指標</h2><p>會員用 Pine Script 寫的指標，按一下就能加到自己的 K 線圖。</p></div>
        <nav class="seg-tabs" aria-label="指標分頁"><a class="seg-btn" href="#/chart?ind=mine" data-hook="ind-mine-tab">自己寫的指標</a><a class="seg-btn active" href="#/indicators" aria-current="page">公開指標</a></nav></div>
      <div id="st-mine-page"></div><div id="st-public-page"></div></div>`;
    mine = root.querySelector('#st-mine-page'); pub = root.querySelector('#st-public-page');
  }
  const { tab, id, edit, kind, sort } = parseStrategyRoute(location.hash), isMine = tab === 'mine';
  const head = k => root.querySelectorAll('[data-head]').forEach(el => { el.hidden = el.dataset.head !== k; });
  head(kind || 'strategy');
  mine.hidden = !isMine; pub.hidden = isMine;
  root.querySelectorAll('[data-sub]').forEach(a => a.classList.toggle('active', (a.dataset.sub === 'mine') === isMine));
  if (isMine) {
    renderEditor(mine, env);
    const got = take();
    if (got) openFrom(got.item, got.note);
    if (edit) openSaved(edit);
    return;
  }
  root.scrollTop = 0;
  if (tab === 'review') return renderReview(pub);
  if (id) {
    return renderDetail(pub, env, id, item => {
      renderEditor(mine, env);
      const taken = openCopy(item);
      if (taken) location.hash = '#/strategy';
      return taken;
    }, k => { head(k); markNav(strategyNav({ tab, kind: k })); });
  }
  return renderBrowse(pub, kind, sort, env.base);
}
