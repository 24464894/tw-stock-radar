// 「策略」頁的外框：我寫的 / 公開策略 兩個分頁，用網址切換。
//   #/strategy               我寫的
//   #/strategy/public        公開策略清單
//   #/strategy/public/<編號>  看一個公開策略
//   #/strategy/review        管理員處理檢舉
import { renderEditor, openCopy } from './view.js';
import { renderBrowse, renderDetail, renderReview } from './sharedView.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
let mine = null, pub = null;

export function renderStrategy(root, env) {
  if (!mine) {
    root.innerHTML = `<div class="wrap st">
      <div class="page-head"><div><h2>策略</h2><p>貼上 Pine Script 或自己寫買賣規則，用台股歷史股價回測，或拿來挑今天符合的股票。</p></div>
        <nav class="seg-tabs" aria-label="策略分頁"><a class="seg-btn" href="#/strategy" data-sub="mine">我寫的</a><a class="seg-btn" href="#/strategy/public" data-sub="public">公開策略</a></nav></div>
      <div id="st-mine-page"></div><div id="st-public-page"></div></div>`;
    mine = root.querySelector('#st-mine-page'); pub = root.querySelector('#st-public-page');
  }
  const [, , sub, id] = location.hash.split('/');
  const isMine = !['public', 'review'].includes(sub);
  mine.hidden = !isMine; pub.hidden = isMine;
  root.querySelectorAll('[data-sub]').forEach(a => a.classList.toggle('active', (a.dataset.sub === 'mine') === isMine));
  if (isMine) return renderEditor(mine, env);
  root.scrollTop = 0;
  if (sub === 'review') return renderReview(pub);
  if (id && UUID.test(id)) {
    return renderDetail(pub, env, id, item => {
      renderEditor(mine, env);
      if (openCopy(item)) location.hash = '#/strategy';
    });
  }
  return renderBrowse(pub);
}
