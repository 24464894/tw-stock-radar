// 沒有網路也能打開網站的那支背景程式 (service worker)。發佈時由 offline/build.py 填好下面的 BUILD，變成 site/sw.js 和 site/en/sw.js。
// 說明、怎麼全部關掉：docs/改UI指南.md 的「裝成 App、沒有網路也能看」。
//
// 最重要的三件事：
//   1. 有網路就一定是最新版。每次打開網站先問 version.json，存著的比較舊就完全不用它，直接從網路拿。
//   2. 同一版的檔案綁在一起。一版的檔案全部下載、內容一個一個對過，才算存好；網頁用存好的版本時，
//      程式的網址都帶著版本 (_v/版本/js/…)，所以開著舊版的分頁不會拿到新版的檔案。
//   3. 只碰名單上的檔案：這個網站自己的程式和資料檔。登入、會員伺服器、FinMind、帶著 ? 的網址一律不經過這裡，更不會存。
const BUILD = null;

const HOME = new URL(self.registration.scope), ROOT = new URL(BUILD.root, HOME), NAME = `tradeniu-${BUILD.lang}`;
const FILES = `${NAME}-files`, SEEN = `${NAME}-seen`;
const V = '_v/', KEEP_VERSIONS = 3, MAX_SEEN = 120, ASK_MS = 4000, DATA_MS = 8000, MOST_MS = 12000;      // 最後一個：不管哪裡卡住，這麼久就直接從網路開
/** 看過才存的資料：個股、美股、以前的盤後重點。其他的資料檔在名單 (BUILD.data) 裡，每次更新就存 */
const ONCE_SEEN = /^data\/(?:daily\/[0-9A-Z]{1,8}|us\/(?:daily|m30|fin\/[A-Z0-9.-]{1,10})|recap\/\d{4}-\d\d-\d\d)\.json$/;

/** 這些資料檔沒有網路時可能有存著的。新的資料檔要等新的背景程式才認得，那之前照常從網路拿 */
const DATA = new Set(BUILD.data.map(f => f[0])), isData = path => DATA.has(path) || ONCE_SEEN.test(path);
const SMALL = new Set(BUILD.shell.map(f => f[0]).filter(p => /^img\/|webmanifest$/.test(p)));       // 圖示
/** 打開存東西的地方。正在收掉 (quit) 的時候就不給，不然還在下載的會又存回去 */
let stopped = false;
const box = name => (stopped ? Promise.reject(new Error('stopped')) : caches.open(name));
const fileKey = sha => new URL(`_files/${sha}`, HOME).href, versionKey = v => new URL(`_versions/${v}`, HOME).href, BAD = new URL('_bad', HOME).href;
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
const sha = async buf => hex(await crypto.subtle.digest('SHA-256', buf));
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
// 一定要做新的 Response：直接存網路回來的，瀏覽器會把它當成原來的網址，帶著版本的網址就白費了
const reply = (body, path, more = {}) => new Response(body, { headers: { 'Content-Type': TYPE[path.split('.').pop()] || 'application/octet-stream', ...more } });
const late = (ms, p) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('timeout')), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });

// ---------- 存一版 ----------
async function fetchFile([path, want]) {
  for (const cache of ['no-cache', 'reload']) {
    const r = await fetch(new URL(path, ROOT), { cache, credentials: 'omit' });
    if (!r.ok) continue;
    const buf = await r.arrayBuffer();
    if (await sha(buf) === want) return buf;      // 剛發佈的幾秒鐘可能拿到別的版本：不收，下次打開網站再試
  }
  throw new Error(`not this version: ${path}`);
}
const names = async () => new Set((await (await box(FILES)).keys()).map(r => r.url));
const whole = (x, have) => [...x.shell, ...x.data].every(f => have.has(fileKey(f[1])));
/** 把一版的檔案全部存好。已經有的（內容一樣）不會再下載 */
async function fill(b = BUILD) {
  const c = await box(FILES), have = await names(), todo = [...new Map([...b.shell, ...b.data].map(f => [f[1], f])).values()].filter(f => !have.has(fileKey(f[1])));
  const one = async () => { for (let f; (f = todo.pop());) await c.put(fileKey(f[1]), reply(await fetchFile(f), f[0])); };
  await Promise.all(Array.from({ length: 6 }, one));
  await c.put(versionKey(b.v), reply(JSON.stringify(b), 'v.json'));      // 最後才寫，寫了才算存好
}
/** 存好的每一版，新的在前 */
async function versions() {
  const c = await box(FILES), out = [];
  for (const k of await names()) if (k.includes('/_versions/')) out.push(await (await c.match(k)).json());
  return out.sort((a, b) => b.at - a.at);
}
/**
 * 現在要用的那一版：存好的裡面最新的，不一定是這支程式自己的 BUILD。新的背景程式把新版存好之後，不會馬上接手（見下面的 install），
 * 這中間由舊的這一支拿新版的檔案給網頁。所以存的格式 (BUILD) 改了的話，要連 NAME 一起換，不然舊的這一支會看不懂。
 * 檔案不齊（瀏覽器空間不夠時會自己清掉）就是 null
 */
let now = null, files = new Map();
async function current() {
  const [x] = await versions();
  now = x && whole(x, await names()) ? x : null;
  files = new Map((now?.data || []).map(f => [f[0], f]));
  return now;
}
const ready = () => (now ? Promise.resolve(now) : current());
/** 存和清不能同時做：清到一半別人剛存好新的一版，會把人家的刪掉。所以一個一個排隊 */
const alone = job => (self.navigator.locks ? self.navigator.locks.request(FILES, job) : job());
/** 舊版的程式留幾版，給還開著的分頁用；舊的資料不留 */
async function tidy() {
  const c = await box(FILES), all = (await versions()).slice(0, KEEP_VERSIONS), stay = new Set([BAD]);
  all.forEach((x, i) => { stay.add(versionKey(x.v)); for (const f of i ? x.shell : [...x.shell, ...x.data]) stay.add(fileKey(f[1])); });
  await Promise.all([...await names()].filter(k => !stay.has(k)).map(k => c.delete(k)));
}

// ---------- 打開網站 ----------
/** 存好的首頁：把程式和樣式的網址換成帶版本的。最後加一小段：程式整個沒跑起來時 (index.html 開頭那一段會發現)，就不再用存著的這一版，改從網路拿 */
async function keptPage({ v, html: page, shell }) {
  const list = new Map(shell), r = await (await box(FILES)).match(fileKey(list.get(page)));
  const at = new URL(page, ROOT);
  const html = (await r.text()).replace(/(\s(?:href|src)=")([^"#:?]+\.(?:js|css))"/g, (all, head, url) => {
    const path = new URL(url, at).href.slice(ROOT.href.length);
    return list.has(path) ? `${head}${V}${v}/${path}"` : all;
  }).replace('</head>', `<script>window.bootFailed = () => caches.open(${JSON.stringify(FILES)}).then(c => c.put(${JSON.stringify(BAD)}, new Response(${JSON.stringify(v)})));</script>\n</head>`);
  return reply(html, 'index.html', { 'X-Kept': v });
}
/** 直接從網路開。不用瀏覽器十分鐘內的舊首頁 */
const fromNet = req => fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }));
async function openPage(req) {
  let site = null, down = false;
  try {
    const r = await late(ASK_MS, fetch(new URL('version.json', ROOT), { cache: 'no-cache', credentials: 'omit' }));
    if (r.ok) site = await r.json(); else down = r.status >= 500;
  } catch { down = true; }
  if (site?.on === false) { await quit(); return fromNet(req); }
  const mine = await current();
  if (!mine) return fromNet(req);
  if (down) return keptPage(mine);
  const bad = await (await (await box(FILES)).match(BAD))?.text();
  return site && (site.v === mine.v || mine.at >= site.at) && bad !== mine.v ? keptPage(mine) : fromNet(req);
}

// ---------- 網頁要的檔案 ----------
const lists = new Map();
async function stored(v) {
  if (!lists.has(v)) { const r = await (await box(FILES)).match(versionKey(v)); if (!r) return null; lists.set(v, new Map((await r.json()).shell)); }
  return lists.get(v);
}
/** 帶著版本的網址：只給那一版的。存著的不見了，就從網路拿、內容一樣才給，不然寧可失敗也不混著用 */
async function versioned(rest) {
  const cut = rest.indexOf('/'), v = rest.slice(0, cut), path = rest.slice(cut + 1), want = (await stored(v))?.get(path);
  if (!want) return new Response('', { status: 404 });
  const r = await (await box(FILES)).match(fileKey(want));
  return r || fetchFile([path, want]).then(b => reply(b, path), () => new Response('', { status: 504 }));
}
async function keptData(path) {
  await ready();
  const f = files.get(path), r = f ? await (await box(FILES)).match(fileKey(f[1])) : await caches.match(new URL(path, ROOT).href, { cacheName: SEEN });
  return r && reply(await r.arrayBuffer(), path, { 'X-Kept': '1' });
}
const isKept = async path => (await ready(), files.has(path)) || Boolean(await caches.match(new URL(path, ROOT).href, { cacheName: SEEN }));
const remember = async (path, body) => {
  const c = await box(SEEN), url = new URL(path, ROOT).href;
  await c.delete(url);                    // 刪掉再放，排到最後面：滿了先丟最久沒看的
  await c.put(url, reply(body, path, { 'X-Version': now?.v || BUILD.v, 'X-Size': String(body.byteLength) }));
  const keys = await c.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_SEEN)).map(k => c.delete(k)));
};
/** 資料檔：先問網路，不通才用存著的（回應會多一個 X-Kept，網頁看得出來） */
async function dataFile(event, path, req = event.request) {
  const none = () => new Response('', { status: 504, headers: { 'X-Kept': 'none' } });
  if (req.cache === 'only-if-cached') return await keptData(path) || none();
  const net = fetch(req);
  try {
    const r = await (await isKept(path) ? late(DATA_MS, net) : net);
    if (r.status >= 500) return await keptData(path) || r;
    if (r.ok && ONCE_SEEN.test(path)) { const copy = r.clone(); event.waitUntil(copy.arrayBuffer().then(b => remember(path, b)).catch(() => {})); }
    return r;
  } catch { return await keptData(path) || none(); }
}

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (stopped || req.method !== 'GET' || url.origin !== HOME.origin || !url.href.startsWith(ROOT.href)) return;
  if (req.mode === 'navigate') {
    // 這一行的 late(MOST_MS) 不要拿掉：萬一下面哪裡寫壞、一直不回答，12 秒後網站還是打得開，也才換得到修好的或關掉的那一版
    if (url.pathname === HOME.pathname || url.pathname === `${HOME.pathname}index.html`) event.respondWith(late(MOST_MS, openPage(req)).catch(() => fromNet(req)));
    return;
  }
  if (url.search || req.headers.has('range')) return;
  const inHome = url.pathname.startsWith(`${HOME.pathname}${V}`) && url.pathname.slice(HOME.pathname.length + V.length), path = url.pathname.slice(ROOT.pathname.length);
  const inside = inHome && inHome.slice(inHome.indexOf('/') + 1);      // 英文版的公司名稱是照程式的位置去找的，所以資料檔也可能帶著版本
  if (inside && isData(inside)) event.respondWith(dataFile(event, inside, new Request(new URL(inside, ROOT), { cache: 'no-cache', credentials: 'same-origin' })));
  else if (inHome) event.respondWith(versioned(inHome));
  else if (isData(path)) event.respondWith(dataFile(event, path));
  else if (/\.(?:js|css)$/.test(path)) event.respondWith(fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })));      // 直接從網路開的那一頁：不要用瀏覽器十分鐘內的舊檔案，才不會新舊混在一起
  else if (SMALL.has(path)) event.respondWith(fetch(req).catch(async () => { const sha = new Map((await ready())?.shell || []).get(path); return (sha && await (await box(FILES)).match(fileKey(sha))) || Response.error(); }));
});

// ---------- 換版本、跟網頁說話 ----------
// 存好就好，不要馬上接手 (skipWaiting)：接手的那一瞬間剛好有人在開網頁，Chrome 會有幾個檔案不經過背景程式，那一頁就打不開。
// 等所有分頁都關掉，瀏覽器自己會換。第一次來的時候沒有舊的，會直接開始工作
self.addEventListener('install', event => event.waitUntil(alone(() => fill())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
/** 全部收掉：刪掉存的東西、取消自己 */
async function quit() {
  stopped = true;
  await Promise.all((await caches.keys()).filter(k => k.startsWith(`${NAME}-`)).map(k => caches.delete(k)));
  await self.registration.unregister();
}
/** 先存好這幾檔個股（自選、持股、上次看的），這一版存過的不再下載 */
async function keep(codes) {
  const v = (await ready())?.v || BUILD.v, c = await box(SEEN), todo = codes.map(x => `data/daily/${x}.json`).filter(p => ONCE_SEEN.test(p)).slice(0, 60);
  for (const path of todo) {
    if (stopped) return;
    const old = await c.match(new URL(path, ROOT).href);
    if (old?.headers.get('X-Version') === v) continue;
    const r = await fetch(new URL(path, ROOT), { cache: 'no-cache', credentials: 'omit' });
    if (r.ok) await remember(path, await r.arrayBuffer());
  }
}
async function status() {
  const x = await current(), seen = await box(SEEN), keys = await seen.keys();
  let size = [...new Map([...x?.shell || [], ...x?.data || []].map(f => [f[1], f[2]])).values()].reduce((a, b) => a + b, 0), stocks = 0;
  for (const k of keys) { size += Number((await seen.match(k))?.headers.get('X-Size')) || 0; stocks += /\/daily\/[^/]+\.json$/.test(k.url); }
  return { v: x?.v, date: x?.date, size, stocks, ready: Boolean(x) };
}
self.addEventListener('message', event => {
  const { ask, codes } = event.data || {};
  if (ask === 'go') stopped = false;           // 關掉又馬上打開：瀏覽器可能還是叫同一支出來。只有使用者按「打開」才會說
  if (ask === 'quit') event.waitUntil(quit().then(() => event.ports[0]?.postMessage(true)));
  if (ask === 'status') event.waitUntil(status().then(s => event.ports[0]?.postMessage(s)));
  if (ask === 'keep' && Array.isArray(codes)) event.waitUntil(keep(codes.map(String)).catch(() => {}).then(() => event.ports[0]?.postMessage(true)));
  if (ask === 'repair') event.waitUntil(alone(async () => { if (!await current()) await fill((await versions())[0]); await tidy(); await current(); }).catch(() => {}).then(() => event.ports[0]?.postMessage(true)));
});
