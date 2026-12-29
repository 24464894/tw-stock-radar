// 每家公司的官網只打開一次，記下可能是 logo 的圖。挑哪一張、做成小圖在 make.py。
//
//   node fetcher/logos/collect.mjs 名單.json 輸出資料夾 [第幾份] [分幾份]
//
// 禮貌：先看 robots.txt，不准就不看；被擋 (401、403、429、503) 就算了，不換方法再試；一次只開幾家，影片和字型不下載。
// 外面來的圖（尤其是 SVG）不能信任：在一個沒有網路的空白頁裡當成圖片畫一次，只存畫出來的點陣圖。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { NAME, mayFetch } from './robots.mjs';
const { chromium } = createRequire(new URL('../../tests/browser/', import.meta.url))('playwright');

const [listFile, out, part = '0', parts = '1'] = process.argv.slice(2);
const ABOUT = 'https://24464894.github.io/tw-stock-radar/', TABS = 4, MAX = 192, WAIT = Number(process.env.WAIT || 25_000);
const list = JSON.parse(await readFile(listFile, 'utf8')).filter((_, i) => i % Number(parts) === Number(part));
await mkdir(out, { recursive: true });

// 有些公司的官網只有 http，Chrome 新版預設會擋，要關掉那個提醒
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, args: ['--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2'] });
const ua = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version().split('.')[0]}.0.0.0 Safari/537.36 ${NAME}/1.0 (+${ABOUT})`;
const studio = await (await browser.newContext({ offline: true })).newPage();

const kind = b => {
  const s = b.subarray(0, 600).toString('latin1');
  if (s.startsWith('\x89PNG')) return 'image/png';
  if (s.startsWith('\xff\xd8')) return 'image/jpeg';
  if (s.startsWith('GIF8')) return 'image/gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  if (s.startsWith('\0\0\x01\0')) return 'image/x-icon';
  if (s.slice(4, 12) === 'ftypavif') return 'image/avif';
  return /<svg[\s>]/i.test(b.subarray(0, 4000).toString('utf8')) ? 'image/svg+xml' : null;
};
/** 畫成最長邊 192 的 webp。回傳 { data, w, h }，w、h 是原圖大小；看不懂就 null */
async function draw(buf) {
  const type = kind(buf); if (!type || buf.length > 3e6) return null;
  let b = buf;
  if (type === 'image/svg+xml') {      // 沒寫寬高的 SVG 要從 viewBox 補，不然比例會跑掉
    let s = buf.toString('utf8'); const tag = /<svg[^>]*>/i.exec(s)?.[0] || '', v = /viewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
    if (v) { s = s.replace(tag, tag.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/^<svg/i, `<svg width="${v[1]}" height="${v[2]}"`)); if (!/xmlns\s*=/.test(tag)) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'); }
    b = Buffer.from(s);
  }
  return Promise.race([new Promise(r => setTimeout(r, 8000, null)), studio.evaluate(async ({ src, max, vector }) => {
    const i = new Image(); i.src = src;
    try { await i.decode(); } catch { return null; }
    const w = i.naturalWidth, h = i.naturalHeight; if (!w || !h) return null;
    const k = Math.min(max / Math.max(w, h), vector ? 99 : 1), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/webp', 0.94).split(',')[1], w, h, vector };
  }, { src: `data:${type};base64,${b.toString('base64')}`, max: MAX, vector: type === 'image/svg+xml' }).catch(() => null)]);
}

// ---------- 在官網的頁面裡找 ----------
function look() {
  const abs = u => { try { const x = new URL(u, document.baseURI); return /^https?:|^data:image/.test(x.href) ? x.href : null; } catch { return null; } };
  const sig = el => `${el.id || ''} ${el.getAttribute?.('class') || ''} ${el.getAttribute?.('src')?.slice(0, 300) || ''} ${el.getAttribute?.('alt') || ''} ${el.getAttribute?.('title') || ''}`;
  const YES = /logo|標誌|商標|brand/i, NO = /partner|client|customer|vendor|facebook|youtube|linkedin|instagram|twitter|\bline\b|wechat|iso\d|award|cert|cookie|payment|loading|swiper|slider|carousel|banner|gtranslate|flag/i;
  const icons = [...document.querySelectorAll('link[rel]')].filter(l => /icon/i.test(l.rel) && !/mask/i.test(l.rel)).map(l => ({ url: abs(l.getAttribute('href') || ''), rel: l.rel.toLowerCase(), size: Math.max(0, ...(l.getAttribute('sizes') || '').split(/\s+/).map(s => parseInt(s, 10) || 0)) })).filter(x => x.url);
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(s => { try { return [JSON.parse(s.textContent)].flat().flatMap(x => x?.['@graph'] || x); } catch { return []; } }).map(x => x?.logo?.url || x?.logo).filter(x => typeof x === 'string').map(abs).filter(Boolean);
  const back = el => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage.includes('url(') && e !== el) return 'image'; const m = /rgba?\(([^)]+)\)/.exec(s.backgroundColor); const p = m ? m[1].split(/[ ,/]+/).map(Number) : []; if (p.length && (p.length < 4 || p[3] > 0.5)) return p.slice(0, 3); } return [255, 255, 255]; };
  const home = el => { const a = el.closest('a[href]'); if (!a) return false; try { const u = new URL(a.href, document.baseURI); return u.host === location.host && (u.pathname === '/' || u.pathname === location.pathname || /^\/(tw|zh|cht|ch|index|home|zh-tw|zh_tw|en)?[^/]*\/?(index\.\w+)?$/i.test(u.pathname)); } catch { return false; } };
  const svgOf = el => {
    const c = el.cloneNode(true), a = [el, ...el.querySelectorAll('*')], b = [c, ...c.querySelectorAll('*')];
    a.forEach((x, i) => { const s = getComputedStyle(x); for (const p of ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'fill-rule', 'display', 'visibility']) { const v = s.getPropertyValue(p); if (v) b[i].style.setProperty(p, v); } });
    for (const u of c.querySelectorAll('use')) { const id = (u.getAttribute('href') || u.getAttribute('xlink:href') || '').replace(/^.*#/, ''), d = id && document.getElementById(id); if (d && !c.querySelector(`#${CSS.escape(id)}`)) c.prepend(d.cloneNode(true)); u.setAttribute('href', `#${id}`); }
    const r = el.getBoundingClientRect(); if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); return c.outerHTML;
  };
  const found = [];
  for (const el of document.querySelectorAll('img, svg, a, h1, h2, div, span, i, input[type=image]')) {
    const tag = el.tagName.toLowerCase(), pic = tag === 'img' || tag === 'svg' || tag === 'input'; if (tag === 'svg' && el.parentElement?.closest('svg')) continue;
    const r = el.getBoundingClientRect(), y = r.top + scrollY; if (r.width < 14 || r.height < 10 || r.width > 900 || r.height > 420) continue;
    const st = getComputedStyle(el), bg = pic ? null : /url\(["']?([^"')]+)/.exec(st.backgroundImage)?.[1]; if (!pic && !bg) continue;
    if (st.visibility === 'hidden' || st.display === 'none') continue;
    let near = ''; for (let e = el.parentElement, i = 0; e && i < 3 && e !== document.body; e = e.parentElement, i++) near += ` ${sig(e)}`;
    const own = sig(el), text = `${own} ${tag === 'svg' ? el.textContent.slice(0, 80) : ''}`;
    let score = (YES.test(text) ? 5 : 0) + (YES.test(near) ? 3 : 0) + (home(el) ? 3 : 0) + (el.closest('header, #header, .header, nav') ? 2 : 0) + (y < 200 ? 2 : y < 500 ? 0 : -4) + (r.left < innerWidth / 2 ? 1 : 0) - (NO.test(text) ? 5 : 0) - (NO.test(near) ? 2 : 0) - (r.width < 30 && r.height < 30 ? 3 : 0) - (el.closest('footer, #footer, .footer') ? 2 : 0);
    if (score < 5) continue;
    found.push({ score, w: Math.round(r.width), h: Math.round(r.height), y: Math.round(y), back: back(el), ...(tag === 'svg' ? { svg: svgOf(el).slice(0, 600_000) } : { url: abs(bg || el.currentSrc || el.src) }) });
  }
  found.sort((a, b) => b.score - a.score || a.y - b.y);
  const seen = new Set(), top = found.filter(f => { const k = f.url || f.svg; if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
  const more = [...document.querySelectorAll('a[href]')].find(a => /^(繁體中文|繁中|中文版?|中文網站|進入網站|enter( site)?|台灣|taiwan|tw)$/i.test(a.textContent.trim()));
  return { title: document.title.slice(0, 160), icons, ld: [...new Set(ld)].slice(0, 1), top, next: more ? abs(more.getAttribute('href')) : null };
}

const STOP = [401, 403, 405, 406, 429, 503], CHECK = /just a moment|请稍候|請稍候|attention required|access denied|captcha|驗證您是人類|request rejected/i;

async function visit(t) {
  const rec = { id: t.id, name: t.name, url: t.url, got: [] }, ctx = await browser.newContext({ userAgent: ua, locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1366, height: 850 }, acceptDownloads: false, serviceWorkers: 'block' });
  const bodies = new Map(), robots = new Map();
  const allowed = async url => {
    const u = new URL(url); if (u.protocol === 'data:') return true;
    if (!robots.has(u.origin)) robots.set(u.origin, await ctx.request.get(`${u.origin}/robots.txt`, { timeout: 12_000, maxRedirects: 3 }).then(async r => (r.status() >= 500 ? 'User-agent: *\nDisallow: /' : r.ok() && !/<html/i.test(await r.text()) ? await r.text() : ''), () => ''));
    return mayFetch(robots.get(u.origin), u.pathname + u.search);
  };
  try {
    const page = await ctx.newPage();
    page.on('dialog', d => d.dismiss().catch(() => {}));
    await ctx.route('**/*', r => (['media', 'font', 'websocket'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
    page.on('response', r => { if (r.request().resourceType() === 'image' && r.ok() && bodies.size < 400) bodies.set(r.url(), r); });
    const open = async url => {
      if (!await allowed(url)) { rec.why = 'robots'; return null; }
      let res; try { res = await page.goto(url, { waitUntil: 'commit', timeout: WAIT }); } catch (e) { rec.why = String(e.message).split('\n')[0].replace(/^page\.goto: /, '').slice(0, 90); return null; }
      rec.status = res?.status();
      if (STOP.includes(rec.status)) { rec.why = 'refused'; return null; }
      if (rec.status >= 400) { rec.why = `http ${rec.status}`; return null; }
      await page.waitForLoadState('domcontentloaded', { timeout: WAIT }).catch(() => {}); await page.waitForLoadState('load', { timeout: 9000 }).catch(() => {}); await page.waitForTimeout(1500);
      let f = null; for (let i = 0; i < 2 && !f; i++) { f = await page.evaluate(look).catch(() => null); if (!f) await page.waitForTimeout(2000); }      // 正在轉址就再等一下
      if (f && CHECK.test(f.title)) { rec.why = 'check'; return null; }
      return f;
    };
    let f = await open(t.url);
    if (!f && t.url.startsWith('https:') && t.bare && !['robots', 'refused', 'check'].includes(rec.why)) f = await open(t.url.replace('https:', 'http:'));      // 官方資料沒寫 https 才試
    if (f) {
      delete rec.why;
      if (!f.top.length && f.next && new URL(f.next).host.split('.').slice(-3).join('.') === new URL(page.url()).host.split('.').slice(-3).join('.')) { const g = await open(f.next); if (g) f = { ...g, icons: [...g.icons, ...f.icons] }; else delete rec.why; }
      rec.page = page.url(); rec.title = f.title;
      const base = new URL(rec.page).origin, rank = i => (/apple/.test(i.rel) ? 180 : i.size) || (/\.svg/i.test(i.url) ? 200 : 32);
      const icons = [...new Map(f.icons.sort((a, b) => rank(b) - rank(a)).map(i => [i.url, i])).values()], pickIcons = icons.slice(0, 3);
      if (!icons.some(i => /apple/.test(i.rel))) pickIcons.push({ url: `${base}/apple-touch-icon.png`, guess: 1 });
      if (!icons.length) pickIcons.push({ url: `${base}/favicon.ico`, guess: 1 });
      const want = [...pickIcons.map(i => ({ type: 'icon', ...i })), ...f.ld.map(url => ({ type: 'ld', url })), ...f.top.map(x => ({ type: 'logo', ...x }))], seen = new Set();
      for (const c of want) {
        if (c.url && seen.has(c.url)) continue; seen.add(c.url);
        let buf = null;
        try {
          if (c.svg) buf = Buffer.from(c.svg);
          else if (c.url.startsWith('data:')) { const [head, body] = [c.url.slice(0, c.url.indexOf(',')), c.url.slice(c.url.indexOf(',') + 1)]; buf = /;base64/i.test(head) ? Buffer.from(body, 'base64') : Buffer.from(decodeURIComponent(body)); }
          else if (bodies.has(c.url)) buf = await bodies.get(c.url).body();
          else if (await allowed(c.url)) { const r = await ctx.request.get(c.url, { timeout: 12_000, headers: { referer: rec.page } }); if (r.ok()) buf = await r.body(); }
        } catch { /* 這張沒拿到就算了 */ }
        const d = buf && await draw(buf); if (!d) continue;
        const file = `${t.id}-${rec.got.length}.webp`; await writeFile(`${out}/${file}`, Buffer.from(d.data, 'base64'));
        rec.got.push({ file, type: c.type, url: c.url?.startsWith('data:') ? 'data:' : c.url || 'svg', w: d.w, h: d.h, vector: d.vector || undefined, score: c.score, shown: c.w && [c.w, c.h], back: c.back, rel: c.rel });
      }
    }
  } catch (e) { rec.why = String(e.message).slice(0, 90); }
  await ctx.close().catch(() => {});
  return rec;
}

const done = [], queue = [...list], began = Date.now();
await Promise.all(Array.from({ length: TABS }, async () => {
  for (let t; (t = queue.shift());) {
    const r = await Promise.race([visit(t), new Promise(ok => setTimeout(ok, 60_000 + 3 * WAIT, { id: t.id, name: t.name, url: t.url, got: [], why: 'too slow' }))]);
    done.push(r); if (done.length % 25 === 0) console.log(`${done.length}/${list.length} ${Math.round((Date.now() - began) / 1000)}s`);
  }
}));
await writeFile(`${out}/found-${part}.json`, JSON.stringify(done));
console.log(`${done.length} 家，${done.filter(r => r.got.length).length} 家有圖`);
process.exit(0);
