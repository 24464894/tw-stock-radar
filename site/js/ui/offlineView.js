// 沒有網路時最上面那一條、有新資料時的提醒，和資料頁的「裝成 App」。事情都在 offline.js 做。
import * as offline from '../offline.js';
import { isKept } from '../data.js';
import * as account from '../account.js';
import { esc } from './html.js';
import { toast } from './widgets.js';

const bar = () => document.getElementById('net-bar');      // 剛改版時瀏覽器可能還留著舊的 index.html，沒有就算了
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let prompt = null, card = null, day = '', old = null, back = false, fresh = false;

// Chrome、Edge、Android 可以安裝時會通知。先收起來，不讓它自己跳出來，等使用者到資料頁按
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; draw(); });
window.addEventListener('appinstalled', () => { prompt = null; draw(); });

function drawBar() {
  const el = bar(); if (!el) return;
  const kept = isKept(), member = kept && account.getState().user;
  const say = back ? '<b>網路回來了</b><span>重新整理就會換成最新的資料。</span>'
    : kept ? `<b>沒有網路</b><span>現在看到的是上次存的 <span data-hook="net-date">${esc(day)}</span> 盤後資料。</span>${old ? `<small data-hook="net-stock">${esc(old.name)}的線圖只存到 ${esc(old.date)}。</small>` : ''}${member ? '<small data-hook="net-member">帳號裡的自選和持股，要有網路才看得到。</small>' : ''}`
      : fresh ? '<b>網站有新的資料</b><span>重新整理就看得到，填到一半的東西先存好。</span>' : '';
  el.dataset.state = back ? 'back' : kept ? 'offline' : fresh ? 'fresh' : '';
  el.hidden = !say;
  el.innerHTML = say && `${say}<button type="button" class="btn sm" data-hook="net-reload">${kept && !back ? '再試一次' : '重新整理'}</button>`;
  if (say) el.querySelector('button').onclick = () => location.reload();
}
/** 個股檔是看過才存的，可能比其他資料舊，要說 */
export function noteStock(doc, date) {
  const last = doc.bars?.at(-1)?.[0], was = old;
  old = isKept() && last && last < date ? { name: doc.name, date: last } : null;
  if (old?.name !== was?.name) drawBar();
}

const STEPS = {
  ios: ['iPhone、iPad', () => ['用 Safari 打開這個網站。', '按「分享」（方框加一個往上的箭頭）。下面沒有看到的話，先按「⋯」。', '往下找，按「加入主畫面」，再按「加入」。'],
    '第一次從桌面打開時，要重新登入、重新接 token，沒有帳號的人，自選也要重加一次。iPhone 會把它跟 Safari 分開存。'],
  android: ['Android 手機', () => ['用 Chrome 打開這個網站。', '按右上角的「⋮」。', '按「安裝應用程式」或「加到主畫面」。'], ''],
  computer: ['電腦', () => ['Chrome、Edge：按網址列右邊的安裝圖示，或從「⋮」、「⋯」選單裡找「安裝」。', 'Mac 的 Safari：上面的「檔案」選單，按「加入 Dock」。', 'Firefox 不一定能安裝，可以把這一頁加到書籤。'], ''],
};
function steps(k, open) {
  const [name, list, note] = STEPS[k], tag = k === 'computer' ? 'ul' : 'ol';
  const body = `<${tag} class="app-steps">${list().map(t => `<li>${t}</li>`).join('')}</${tag}>${note ? `<p class="muted small">${note}</p>` : ''}`;
  return open ? `<div data-hook="app-steps" data-device="${k}"><b>${name}</b>${body}</div>` : `<details data-hook="app-other"><summary>${name}</summary>${body}</details>`;
}
/** 資料頁的那一塊。#/about/app 會直接捲到這裡 */
export function drawAppCard(root) {
  card = root.querySelector('[data-hook="about-app"]');
  draw();
  if (card && location.hash.startsWith('#/about/app')) card.scrollIntoView({ block: 'start' });
}
function draw() {
  if (!card?.isConnected) return;
  const me = offline.device(), rest = Object.keys(STEPS).filter(k => k !== me);
  const how = installed() ? '<p data-hook="app-installed">你現在用的就是裝好的版本。</p>'
    : prompt ? `<p><button type="button" class="btn primary" data-hook="app-install">裝到這台裝置</button></p>`
      : `${offline.inApp() ? '<div class="note" data-hook="app-in-app">你現在是在別的 App 裡打開網站，這裡不能安裝。先從它的選單選「用瀏覽器開啟」。</div>' : ''}${steps(me, true)}${rest.map(k => steps(k)).join('')}`;
  card.innerHTML = `<h3>裝成 App，沒有網路也能看</h3>
    <p class="muted">把尋牛放到手機或電腦的桌面，打開就是「我的今天」，沒有網址列。不用經過 App Store 或 Google Play，也不用錢。</p>
    ${how}
    <p class="muted">看過網站以後，瀏覽器會存一份最近的盤後資料。沒有網路時，最上面會寫明是哪一天的。總覽、選股、盤後重點、行事曆和你的自選都看得到，線圖有最近看過的和自選的。</p>
    <p class="muted">沒有網路時不能用的：登入、帳號裡的東西、公開策略、回測，還有用 FinMind token 查的多年歷史。這些不會存進來。太久沒打開，瀏覽器也可能自己把存的資料清掉。</p>
    <div class="kept" data-hook="app-kept"></div>`;
  const b = card.querySelector('[data-hook="app-install"]');
  if (b) b.onclick = async () => { const p = prompt; prompt = null; await p.prompt(); await p.userChoice.catch(() => null); draw(); };
  drawKept();
}
async function drawKept() {
  const at = card?.querySelector('[data-hook="app-kept"]'); if (!at) return;
  if (!offline.supported()) { at.innerHTML = '<span class="muted">這個瀏覽器不能存離線資料，可能是無痕模式。</span>'; return; }
  const off = offline.isOff(), s = off ? null : await offline.status();
  if (!at.isConnected) return;
  at.dataset.state = off ? 'off' : s?.ready ? 'ready' : 'none';
  at.innerHTML = off ? '<span>這台裝置沒有存離線資料。</span><button type="button" class="btn sm" data-hook="app-on">打開</button>'
    : s?.ready ? `<span>存好了：<b data-hook="app-date">${esc(s.date)}</b> 的盤後資料、${s.stocks} 檔個股，大約 ${Math.max(1, Math.round(s.size / 1e6))} MB。</span><button type="button" class="btn sm" data-hook="app-off">清掉，不要再存</button>`
      : '<span class="muted">還沒有存離線資料。</span>';
  const b = at.querySelector('button'); if (!b) return;
  b.onclick = async () => { b.disabled = true; if (off) { await offline.turnOn(); toast('好，接下來會在背景存一份'); again(); } else { await offline.turnOff(); toast('清掉了，這台裝置之後不會再存'); drawKept(); } };
}
/** 在背景存，存好了畫面跟著換 */
function again(n = 0) { if (n < 20) setTimeout(async () => { const s = await offline.status(); if (s?.ready) drawKept(); else again(n + 1); }, 1500); }

/** 網站打開以後叫一次。ctx: { date 資料是哪一天, codes() 要先存線圖的股票 } */
export async function setupOffline({ date, codes }) {
  day = date; drawBar();
  account.onAuthChange(() => { if (isKept()) drawBar(); });
  window.addEventListener('online', () => { if (isKept()) { back = true; drawBar(); } });
  window.addEventListener('offline', () => { if (back) { back = false; drawBar(); } });
  const look = async () => { if (!document.hidden && !isKept() && await offline.newer()) { fresh = true; drawBar(); } };
  document.addEventListener('visibilitychange', look);
  setInterval(look, 10 * 60e3);
  if (isKept()) return;
  // 等畫面好了、瀏覽器閒下來再存，不跟看盤搶網路
  await new Promise(ok => { (window.requestIdleCallback || setTimeout)(ok, { timeout: 5000 }); });
  const on = await offline.start();
  look();
  if (!on) return;
  await offline.repair(); await offline.keep(codes());
  drawKept();
}
