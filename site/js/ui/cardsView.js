// 影片小卡的畫面：把一天的盤後重點畫成幾張 1080×1920 的圖，挑好以後一次存下來。只做圖，不會自己貼到任何地方。
// 每張放什麼、哪些資料可以公開在 cards.js。字、標誌和來源跟分享圖 (shareView.js) 用同一套。
import { SIZE, SAFE, cardsOf, closes, fileOf, oneFile, zipFile } from '../cards.js';
import { credit } from '../share.js';
import { zip } from '../zip.js';
import { md, weekday } from '../recap.js';
import { write, wrap, mark, site, face, toBlob } from './shareView.js';
import { token } from './theme.js';
import { dialog, toast, download } from './widgets.js';
import { esc } from './html.js';

const L = SAFE.left, R = SIZE.w - SAFE.right, W = R - L, SMALL = 7.5;
const tone = v => (v > 0 ? '--up' : v < 0 ? '--down' : '--text');
const box = (c, x, y, w, h, r, color) => { c.fillStyle = token(color); c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };

/** 標題可以斷行的地方：照詞斷，不會把「通信」拆成兩行。瀏覽器不會分詞就每個字都能斷。英文、數字和後面的標點不拆開 */
const words = globalThis.Intl?.Segmenter ? new Intl.Segmenter('zh-Hant', { granularity: 'word' }) : null;
const KEEP = /(近 \d+ 個交易日|第 \d+ [高低多]|佔個股成交值)/;      // 分詞不認得、拆開很難讀的
function pieces(text) {
  const out = [];
  const cut = t => (words ? Array.from(words.segment(t), x => x.segment) : Array.from(t));
  for (const s of text.split(KEEP).flatMap((t, i) => (i % 2 ? [t] : cut(t))).filter(Boolean)) {
    const last = out.at(-1);
    if (last && (/^\s+$|^[，。、；：）%]+$/.test(s) || (/^[\x21-\x7e]+$/.test(s) && /[\x21-\x7e]$/.test(last)))) out[out.length - 1] += s; else out.push(s);
  }
  return out;
}
const rows = (c, list, width) => { const out = ['']; for (const w of list) if (out.at(-1) && c.measureText((out.at(-1) + w).trimEnd()).width > width) out.push(w); else out[out.length - 1] += w; return out.map(t => t.trimEnd()); };
/** 大標：從 max 那麼大開始試，三行內放得下就用。有逗號就先在逗號換行，每一行再調成差不多長。
 *  逗號之間的一段放不進一行時，先縮小一兩級看看能不能不要拆 */
function fitTitle(c, text, max) {
  const parts = text.split(/(?<=，)|(?<=, )/).map(pieces);
  const fits = l => l.every(t => c.measureText(t).width <= W);
  const even = list => { const n = rows(c, list, W).length; let lo = W / n, hi = W; while (hi - lo > 4) { const mid = (lo + hi) / 2, l = rows(c, list, mid); if (l.length > n || !fits(l)) lo = mid; else hi = mid; } return rows(c, list, hi); };
  const at = size => { c.font = face(size, 800); const whole = rows(c, parts.flat(), W); return { size, lines: whole.length === 1 ? whole : parts.flatMap(even) }; };
  let got = at(max); while (got.size > 24 && !(got.lines.length <= 3 && fits(got.lines))) got = at(got.size - 4);
  for (const less of [4, 8]) { if (got.lines.length <= parts.length || got.size - less < 26) break; const next = at(got.size - less); if (next.lines.length < got.lines.length && fits(next.lines)) return next; }
  return got;
}

/** 放不下就先縮小一兩級，再不行才用「…」 */
const snug = (c, text, x, y, { size, max, ...more }) => { let n = size; for (; n > size - 5; n--) { c.font = face(n, more.weight || 500); if (c.measureText(text).width <= max) break; } return write(c, text, x, y, { size: n, max, ...more }); };

// 每一種內容：高度要多少 (h)，和怎麼畫 (draw)。y 是那一塊的上緣
const BLOCK = {
  big: { h: () => 104, draw(c, b, y) {
    write(c, b.label, L, y + 12, { size: 20, weight: 600, color: '--muted' });
    const w = write(c, b.value, L, y + 64, { size: b.sub ? 66 : 54, weight: 800, color: b.sign ? tone(b.sign) : '--text', max: W });
    if (b.sub) { c.font = face(26, 700); if (w + 14 + c.measureText(b.sub).width <= W) write(c, b.sub, L + w + 14, y + 74, { size: 26, weight: 700, color: tone(b.sign) }); else write(c, b.sub, R, y + 12, { size: 22, weight: 700, color: tone(b.sign), align: 'right' }); }
  } },
  breadth: { h: () => 84, draw(c, b, y) {
    const all = [[b.up, '--up'], [b.flat, '--flat'], [b.down, '--down']], total = b.up + b.flat + b.down || 1, gap = 3; let x = L;
    for (const [n, color] of all) { const w = n / total * (W - gap * 2); box(c, x, y, Math.max(w, 2), 26, 4, color); x += w + gap; }
    write(c, '上漲', L, y + 43, { size: 18, weight: 600, color: '--muted' }); write(c, `${b.up.toLocaleString()} 家`, L, y + 69, { size: 28, weight: 800, color: '--up' });
    write(c, '平盤', L + W / 2, y + 43, { size: 18, weight: 600, color: '--muted', align: 'center' }); write(c, `${b.flat.toLocaleString()} 家`, L + W / 2, y + 69, { size: 28, weight: 800, color: '--text-2', align: 'center' });
    write(c, '下跌', R, y + 43, { size: 18, weight: 600, color: '--muted', align: 'right' }); write(c, `${b.down.toLocaleString()} 家`, R, y + 69, { size: 28, weight: 800, color: '--down', align: 'right' });
  } },
  tiles: { h: (c, b) => Math.ceil(b.list.length / 2) * 74 - 8, draw(c, b, y) {
    const w = (W - 10) / 2;
    b.list.forEach((t, i) => { const x = L + (i % 2) * (w + 10), top = y + Math.floor(i / 2) * 74; box(c, x, top, w, 66, 9, '--bg-2'); write(c, t.label, x + 14, top + 18, { size: 16, weight: 600, color: '--muted', max: w - 28 }); write(c, t.value, x + 14, top + 44, { size: 26, weight: 800, color: tone(t.sign), max: w - 28 }); });
  } },
  bars: { h: (c, b) => b.list.length * 84 - 14, draw(c, b, y) {
    const most = Math.max(...b.list.map(x => x.value), 1e-9);
    b.list.forEach((x, i) => { const top = y + i * 84; write(c, x.label, L, top + 14, { size: 20, weight: 600, color: '--text-2' }); write(c, x.text, R, top + 13, { size: 28, weight: 800, align: 'right' }); box(c, L, top + 38, W, 24, 4, '--bg-2'); box(c, L, top + 38, Math.max(4, x.value / most * W), 24, 4, x.color); });
  } },
  line: { h: (c, b) => (b.data ? 218 : 0), draw(c, b, y) {
    const v = b.data.values, lo = Math.min(...v), hi = Math.max(...v), top = y + 40, bottom = y + 178, X = i => L + 6 + i / (v.length - 1) * (W - 12), Y = n => bottom - (hi === lo ? 0.5 : (n - lo) / (hi - lo)) * (bottom - top);
    write(c, `最近 ${v.length} 個交易日的收盤價`, L, y + 10, { size: 17, weight: 600, color: '--muted', max: W * 0.62 }); write(c, `${lo}～${hi} 元`, R, y + 10, { size: 17, weight: 600, color: '--muted', align: 'right', max: W * 0.37 });
    c.fillStyle = token('--line'); c.fillRect(L, bottom + 12, W, 1);
    c.strokeStyle = token('--text-2'); c.lineWidth = 3; c.lineJoin = c.lineCap = 'round'; c.beginPath(); v.forEach((n, i) => (i ? c.lineTo(X(i), Y(n)) : c.moveTo(X(i), Y(n)))); c.stroke();
    c.fillStyle = token('--surface'); c.beginPath(); c.arc(X(v.length - 1), Y(v.at(-1)), 9, 0, 7); c.fill();
    c.fillStyle = token(tone(b.sign)); c.beginPath(); c.arc(X(v.length - 1), Y(v.at(-1)), 6.5, 0, 7); c.fill();
    write(c, md(b.data.dates[0]), L, bottom + 28, { size: 16, color: '--muted' }); write(c, md(b.data.dates.at(-1)), R, bottom + 28, { size: 16, color: '--muted', align: 'right' });
  } },
  text: { h(c, b, size) { c.font = face(size, 500); b.lines = wrap(c, b.text, W); b.size = size; b.lead = size * 1.52; return b.lines.length * b.lead; }, draw(c, b, y) { b.lines.forEach((t, i) => write(c, t, L, y + b.lead * (i + 0.5), { size: b.size, color: '--text-2' })); } },
  sectors: { h: (c, b) => b.groups.reduce((s, g) => s + 34 + g.rows.length * 47, 0) + (b.groups.length - 1) * 14, draw(c, b, y) {
    const most = Math.max(...b.groups.flatMap(g => g.rows.map(r => Math.abs(r.chg))), 0.1);
    for (const g of b.groups) {
      write(c, g.name, L, y + 12, { size: 18, weight: 700, color: '--muted' }); y += 34;
      for (const r of g.rows) { c.font = face(21, 800); const now = c.measureText(r.now).width; write(c, r.now, R, y + 12, { size: 21, weight: 800, align: 'right' }); const was = write(c, `${r.was} →`, R - now - 8, y + 13, { size: 17, weight: 600, color: '--muted', align: 'right' });
        snug(c, r.name, L, y + 12, { size: 21, weight: 700, max: W - now - was - 24 }); box(c, L, y + 29, Math.max(4, Math.abs(r.chg) / most * W), 7, 3.5, r.chg > 0 ? '--accent' : '--flat'); y += 47; }
      y += 14;
    }
  } },
  movers: { h: (c, b) => b.groups.reduce((s, g) => s + 34 + g.rows.length * 39, 0) + (b.groups.length - 1) * 10, draw(c, b, y) {
    for (const g of b.groups) {
      write(c, g.name, L, y + 12, { size: 18, weight: 700, color: '--muted' }); y += 34;
      for (const r of g.rows) { c.fillStyle = token('--line'); c.fillRect(L, y - 3, W, 1); const n = write(c, r.text, R, y + 17, { size: 24, weight: 800, color: tone(r.sign), align: 'right' }); c.font = face(16, 600); const code = c.measureText(r.code).width; const w = write(c, r.name, L, y + 17, { size: 23, weight: 700, max: W - n - code - 28 }); write(c, r.code, L + w + 9, y + 18, { size: 16, weight: 600, color: '--muted' }); y += 39; }
      y += 10;
    }
  } },
  dates: { h: (c, b) => b.rows.length * 72, draw(c, b, y) {
    for (const r of b.rows) {
      c.fillStyle = token('--line'); c.fillRect(L, y, W, 1);
      write(c, r.day, L, y + 25, { size: 25, weight: 800, color: '--accent' }); write(c, r.week, L, y + 51, { size: 16, color: '--muted' });
      write(c, r.name, L + 84, y + 24, { size: 23, weight: 700, max: W - 84 }); snug(c, [r.kind, r.text].filter(Boolean).join('　'), L + 84, y + 51, { size: 18, color: '--text-2', max: W - 84 }); y += 72;
    }
  } },
};

/** 畫一張。loadStock 只有個股那張會用到：讀本站自己的每日股價，讀不到就不畫線 */
export async function cardPicture(card, { p, sources, loadStock }) {
  const blocks = card.blocks.map(b => ({ ...b })), { w, h, scale } = SIZE, img = await mark();
  for (const b of blocks) if (b.t === 'line') b.data = await loadStock(b.code).then(d => closes(d, p.date)).catch(() => null);
  const canvas = document.createElement('canvas'); canvas.width = w * scale; canvas.height = h * scale;
  const c = canvas.getContext('2d'); c.scale(scale, scale);
  c.fillStyle = token('--surface'); c.fillRect(0, 0, w, h);
  c.globalAlpha = 0.07; c.drawImage(img, w - 230, h - 236, 260, 260); c.globalAlpha = 1;          // 下面會被影片標題蓋住，只放淡淡的標誌
  // 最上面：標誌和日期
  let y = SAFE.top; c.drawImage(img, L - 3, y, 32, 32);
  const local = '尋牛', latin = 'TradeNiu', n = write(c, local, L + 36, y + 17, { size: 20, weight: 800 });
  if (local !== latin) write(c, latin, L + 36 + n + 7, y + 18, { size: 15, weight: 600, color: '--muted' });
  write(c, `${md(p.date)}（${weekday(p.date)}）盤後`, R, y + 17, { size: 19, weight: 700, color: '--text-2', align: 'right' });
  y += 56; c.fillStyle = token('--accent'); c.fillRect(L, y, 46, 4); y += 20;
  // 最下面：來源文字是授權條款要求的，放不下就多排一行，不能省略，也不能放在會被影片按鈕蓋住的地方
  c.font = face(SMALL); const from = credit(sources, card.keys, p.date.slice(0, 4)), lines = from.flatMap(t => wrap(c, t, W));
  c.font = face(13, 500); const notes = wrap(c, `${card.note}`, W).filter(Boolean), foot = 24 + lines.length * 10, end = h - SAFE.bottom, top = end - foot - notes.length * 19 - 8;
  notes.forEach((t, i) => write(c, t, L, top + 8 + i * 19, { size: 13, color: '--muted' }));
  const line = end - foot; c.fillStyle = token('--line'); c.fillRect(L, line - 4, W, 1);
  const own = write(c, site(), L, line + 9, { size: 11, weight: 600, color: '--accent' }); write(c, '盤後資料，不是投資建議', R, line + 9, { size: 11, weight: 600, color: '--text-2', align: 'right', max: W - own - 12 });
  lines.forEach((t, i) => write(c, t, L, line + 26 + i * 10, { size: SMALL, color: '--muted' }));
  // 中間：大標和每一塊。放不下就把大標和內文縮小一級再排，剩下的高度平均分到每一塊之間
  let title, step, shown, room;
  for (const [max, size] of [[46, 21], [42, 20], [38, 19], [34, 18], [30, 17], [26, 16]]) {
    title = fitTitle(c, card.title, max); step = title.size * 1.28;
    shown = blocks.map(b => ({ b, h: BLOCK[b.t].h(c, b, size) })).filter(x => x.h);
    room = top - y - step * title.lines.length - shown.reduce((s, x) => s + x.h, 0) - 12 * (shown.length + 1);
    if (room >= 0) break;
  }
  title.lines.forEach((t, i) => write(c, t, L, y + step * (i + 0.5), { size: title.size, weight: 800 })); y += step * title.lines.length;
  const gap = 12 + Math.max(0, Math.min(34, room / (shown.length + 1)));
  y += gap; for (const { b, h: tall } of shown) { BLOCK[b.t].draw(c, b, y); y += tall + gap; }
  Object.assign(canvas.dataset, { id: card.id, title: card.title, credit: from.join(''), size: title.size, lines: title.lines.join('|'), room: Math.round(room), blocks: shown.map(x => x.b.t).join(' ') });
  return canvas;
}

/** 看每一張、挑要的，一次存下來或傳出去 */
export async function cardsDialog(p, { sources, loadStock }) {
  const cards = cardsOf(p), blobs = new Map(), off = new Set(), urls = [];
  const chosen = () => cards.filter(x => !off.has(x.id) && blobs.has(x.id));
  const files = async list => Promise.all(list.map(async x => ({ name: fileOf(p, x, cards.indexOf(x)), blob: blobs.get(x.id) })));
  await dialog({ title: '影片小卡', ok: '存成圖片', cls: 'cards-dlg',
    body: `<p class="muted">${esc(md(p.date))} 的盤後重點，1080×1920，跟「短影片重點」同一個順序。上下和右邊留給 Shorts 的標題和按鈕。</p>
      <ol class="cards" data-hook="cards" data-state="busy" tabindex="0">${cards.map(x => `<li data-hook="card" data-id="${x.id}"><label class="check"><input type="checkbox" checked data-hook="card-pick" value="${x.id}"> ${esc(x.name)}</label><div class="card-pic"><span class="muted">正在畫…</span></div></li>`).join('')}</ol>
      <p class="muted small">選兩張以上會包成一個 ZIP。手機可以按「分享…」，一次傳到剪輯 App 或存起來。</p>
      <p class="muted small">尋牛只做圖，不會幫你貼出去。圖下面的來源文字是授權條款要求的，剪影片時請不要裁掉或蓋住。</p>`,
    extra: '<button type="button" class="btn" data-hook="cards-send" hidden>分享…</button>',
    collect: async () => {
      const list = chosen(); if (!list.length) throw new Error(blobs.size ? '先勾一張' : '圖還沒畫好，等一下再按');
      if (list.length === 1) download(oneFile(p, list[0]), blobs.get(list[0].id));
      else download(zipFile(p), new Blob([zip(await Promise.all((await files(list)).map(async f => ({ name: f.name, bytes: new Uint8Array(await f.blob.arrayBuffer()) }))), p.date)], { type: 'application/zip' }));
      toast('圖片存好了'); return true;
    },
    onReady: async d => {
      const $ = h => d.querySelector(`[data-hook="${h}"]`), strip = $('cards'), ok = $('dialog-ok'), send = $('cards-send'), say = t => { d.querySelector('.dlg-msg').textContent = t; };
      const fresh = () => { const n = chosen().length; ok.textContent = n ? `存 ${n} 張` : '存成圖片'; ok.disabled = send.disabled = !n || strip.dataset.state === 'busy'; };
      strip.onchange = e => { if (e.target.checked) off.delete(e.target.value); else off.add(e.target.value); e.target.closest('li').classList.toggle('off', !e.target.checked); say(''); fresh(); };
      // 分享要在按下去的當下就叫，所以檔案先準備好
      const asFiles = () => chosen().map(x => new File([blobs.get(x.id)], fileOf(p, x, cards.indexOf(x)), { type: 'image/png' }));
      send.onclick = async () => { try { await navigator.share({ files: asFiles() }); } catch (err) { if (err.name !== 'AbortError') say('分享沒有打開，請改用「存成圖片」'); } };
      fresh();
      for (const x of cards) {
        const li = strip.querySelector(`[data-id="${x.id}"]`), pic = li.querySelector('.card-pic');
        try {
          const canvas = await cardPicture(x, { p, sources, loadStock }), blob = await toBlob(canvas); if (!d.isConnected) return;
          const url = URL.createObjectURL(blob); urls.push(url); blobs.set(x.id, blob); Object.assign(li.dataset, canvas.dataset, { state: 'ready' });
          pic.innerHTML = `<img src="${url}" alt="${esc(x.name)}：${esc(x.title)}" width="${canvas.width}" height="${canvas.height}">`;
        } catch (err) { if (!d.isConnected) return; li.dataset.state = 'failed'; pic.innerHTML = '<span class="muted">這一張沒有畫出來</span>'; say(err.message); }
      }
      strip.dataset.state = blobs.size === cards.length ? 'ready' : 'failed';
      send.hidden = !blobs.size || !navigator.canShare?.({ files: asFiles() }); fresh();
    } });
  urls.forEach(u => URL.revokeObjectURL(u));
}
