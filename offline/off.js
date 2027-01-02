// 離線功能全部關掉時，sw.js 換成這一支：刪掉存過的東西、取消自己，再把開著的網頁重新打開一次。
// 怎麼關見 docs/改UI指南.md 的「裝成 App，沒有網路也能看」。
const BUILD = null;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const mine = (await caches.keys()).filter(k => k.startsWith(`tradeniu-${BUILD.lang}-`));
  await Promise.all(mine.map(k => caches.delete(k)));
  const open = mine.length ? await self.clients.matchAll({ type: 'window' }) : [];      // 有存過東西才重開，所以每個分頁最多一次
  await self.registration.unregister();
  await Promise.all(open.map(c => c.navigate(c.url).catch(() => {})));
})()));
