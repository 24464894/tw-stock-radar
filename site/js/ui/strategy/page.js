// 「策略」頁的外框：我寫的 / 公開策略 兩個分頁，用網址切換（規則在 route.js）。
import { parseStrategyRoute } from '../../route.js';
import { take } from '../../strategy/handoff.js';
import { renderEditor, openCopy, openFrom, openSaved, openIndicator } from './editorView.js';
import { renderBrowse, renderDetail, renderReview } from './sharedView.js';

let mine = null, pub = null;

export function renderStrategy(root, env) {
  if (!mine) {
    root.innerHTML = `<div class="wrap st">
      <div class="page-head"><div><h2>策略</h2><p>貼上 Pine Script 或自己寫買賣規則，用台股歷史股價回測，或拿來挑今天符合的股票。想畫在 K 線圖上，<a href="#/chart?ind=new" data-hook="st-write-indicator">自己寫指標</a>。</p></div>
        <nav class="seg-tabs" aria-label="策略分頁"><a class="seg-btn" href="#/strategy" data-sub="mine">我寫的</a><a class="seg-btn" href="#/strategy/public" data-sub="public" data-hook="st-public-tab">公開策略</a></nav></div>
      <div id="st-mine-page"></div><div id="st-public-page"></div></div>`;
    mine = root.querySelector('#st-mine-page'); pub = root.querySelector('#st-public-page');
  }
  const { tab, id, edit, ind } = parseStrategyRoute(location.hash), isMine = tab === 'mine';
  mine.hidden = !isMine; pub.hidden = isMine;
  root.querySelectorAll('[data-sub]').forEach(a => a.classList.toggle('active', (a.dataset.sub === 'mine') === isMine));
  if (isMine) {
    renderEditor(mine, env);
    const got = take();
    if (got) openFrom(got.item, got.note);
    if (edit) openSaved(edit);
    if (ind) { history.replaceState(null, '', '#/strategy'); openIndicator(ind); }      // 只打開一次，之後重畫不會再跳出來
    return;
  }
  root.scrollTop = 0;
  if (tab === 'review') return renderReview(pub);
  if (id) {
    return renderDetail(pub, env, id, item => {
      renderEditor(mine, env);
      if (openCopy(item)) location.hash = '#/strategy';
    });
  }
  return renderBrowse(pub);
}
