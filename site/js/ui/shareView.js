// 分享圖的畫面：把線圖或回測結果畫成一張帶尋牛標誌的圖，先給使用者看，再存檔、複製或分享。只做圖，不會自己貼到任何地方。
// 圖裡放什麼、哪些資料可以公開在 share.js。線圖那一塊由 workbenchView.js 用同一套畫圖程式重畫一次。
import { SIZES, sizeOf, credit } from '../share.js';
import { ROOT } from '../i18n.js';
import { paint, token } from './theme.js';
import { dialog, toast, download } from './widgets.js';
import { esc } from './html.js';
import { ticks } from './miniChart.js';

const PAD = 16, HEAD = 58, SMALL = 7.5;
let last = null;                    // 上次選的形狀，這次打開網頁期間記得

export const face = (size, weight = 500) => `${weight} ${size}px ${token('--font')}`;
export function write(c, text, x, y, { size = 12, weight = 500, color = '--text', align = 'left', max = Infinity } = {}) {
  c.font = face(size, weight); c.fillStyle = token(color); c.textAlign = align; c.textBaseline = 'middle';
  let t = String(text);
  if (c.measureText(t).width > max) { while (t && c.measureText(`${t}…`).width > max) t = t.slice(0, -1); t += '…'; }
  c.fillText(t, x, y);
  return c.measureText(t).width;
}
/** 一段文字照寬度斷行。中文每個字都能斷，英文單字和網址不拆開，句號、括號不放在一行的開頭 */
export function wrap(c, text, width) {
  const out = ['']; for (const part of text.match(/(?:[\x21-\x7e]+\s*|\s+|.)[，。、；：）」］]*/gu) || []) {
    if (out.at(-1) && c.measureText((out.at(-1) + part).trimEnd()).width > width) out.push(part.trimStart()); else out[out.length - 1] += part;
  }
  return out;
}
const pill = (c, text, x, y) => {
  c.font = face(10, 600); const w = c.measureText(text).width + 10;
  c.strokeStyle = token('--line-2'); c.lineWidth = 1; c.beginPath(); c.roundRect(x + 0.5, y - 7.5, w, 15, 4); c.stroke();
  write(c, text, x + 5, y + 0.5, { size: 10, weight: 600, color: '--text-2' });
  return w;
};

let icon = null;
export const mark = () => (icon ||= new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => { icon = null; rej(new Error('標誌讀不到，請再試一次')); }; i.src = `${ROOT}img/icon.svg`; }));
export const site = () => (document.querySelector('link[rel=canonical]')?.href || location.href).replace(/^https?:\/\/|[?#].*$|\/$/g, '');

/** 外框：上面的標題和標誌、下面的來源。回傳 { canvas, c, top, bottom }，中間那一塊給線圖或回測畫 */
async function frame(size, { head, sources, keys, year }) {
  const canvas = document.createElement('canvas'), { w, h, scale } = size, img = await mark();
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const c = canvas.getContext('2d'); c.scale(scale, scale);
  c.fillStyle = token('--surface'); c.fillRect(0, 0, w, h);
  c.drawImage(img, w - PAD - 95, 13, 30, 30);
  const local = '尋牛', latin = 'TradeNiu';            // 英文版兩個字一樣，只寫一次
  if (local === latin) write(c, latin, w - PAD, 28, { size: 13, weight: 800, align: 'right' });
  else { write(c, local, w - PAD - 56, 22, { size: 15, weight: 800 }); write(c, latin, w - PAD - 56, 37, { size: 10.5, weight: 600, color: '--muted' }); }
  head(c, w - PAD * 2 - 104);
  // 來源文字是授權條款要求的，放不下就多排一行，不能省略
  c.font = face(SMALL); const from = credit(sources, keys, year), lines = from.flatMap(t => wrap(c, t, w - PAD * 2)), foot = 25 + lines.length * 10.5, top = h - foot;
  canvas.dataset.credit = from.join('');
  c.fillStyle = token('--line'); c.fillRect(0, top, w, 1);
  write(c, site(), PAD, top + 13, { size: 10, weight: 600, color: '--accent' });
  write(c, '盤後資料，不是投資建議', w - PAD, top + 13, { size: 10, weight: 600, color: '--text-2', align: 'right' });
  lines.forEach((t, i) => write(c, t, PAD, top + 28 + i * 10.5, { size: SMALL, color: '--muted' }));
  return { canvas, c, top: HEAD, bottom: top };
}

// ---------------------------------------------------------------- 線圖
/** 線圖左上角的說明是網頁文字，不在 canvas 裡：照它排好的位置和顏色畫上去 */
function legends(c, layer, x0, y0) {
  const at = layer.getBoundingClientRect(), paper = token('--surface');
  for (const box of layer.children) {
    const clip = box.getBoundingClientRect(); if (!clip.width) continue;
    c.save(); c.beginPath(); c.rect(x0 + clip.left - at.left, y0 + clip.top - at.top - 2, clip.width, clip.height + 4); c.clip();
    for (const i of box.querySelectorAll('i')) { const r = i.getBoundingClientRect(); if (r.width) { c.fillStyle = getComputedStyle(i).backgroundColor; c.fillRect(x0 + r.left - at.left, y0 + r.top - at.top, r.width, r.height); } }
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.data.trim() || n.parentElement.closest('button, .lg-tools')) continue;
      const css = getComputedStyle(n.parentElement);
      c.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`; c.fillStyle = css.color; c.textAlign = 'left'; c.textBaseline = 'middle'; c.shadowColor = paper; c.shadowBlur = 6;
      // 換行的文字一個字一個字放
      range.selectNodeContents(n);
      const whole = range.getClientRects().length === 1, parts = whole ? [[0, n.length]] : Array.from(n.data, (_, i) => [i, i + 1]);
      for (const [a, b] of parts) {
        range.setStart(n, a); range.setEnd(n, b);
        const r = range.getBoundingClientRect(), text = n.data.slice(a, b).replace(/\s+/g, ' '); if (!r.width) continue;
        c.fillText(whole ? text.trim() : text, x0 + r.left - at.left, y0 + (r.top + r.bottom) / 2 - at.top);
      }
    }
    c.restore();
  }
}
/**
 * 線圖的分享圖。view：{ name, code, pills, close, change, sign, date, keys, sources, render(寬, 高, 放大幾倍) }
 * render 回傳 { chart: 畫好的 KChart, info: 圖裡有什麼（自動測試看的）, done() }
 */
export async function chartPicture(size, view) {
  const f = await frame(size, { ...view, year: view.date.slice(0, 4), head: (c, max) => {
    const w = write(c, view.name, PAD, 21, { size: 18, weight: 800, max: max - 110 });
    let x = PAD + w + 7; x += write(c, view.code, x, 22, { size: 12, weight: 600, color: '--muted' }) + 7;
    for (const p of view.pills) x += pill(c, p, x, 21) + 4;
    x = PAD + write(c, view.close, PAD, 43, { size: 15, weight: 700, color: view.sign }) + 7;
    if (view.change) x += write(c, view.change, x, 43.5, { size: 11.5, weight: 600, color: view.sign }) + 9;
    write(c, view.date, x, 43.5, { size: 11, color: '--muted' });
  } });
  const got = await view.render(size.w, f.bottom - f.top, size.scale);
  try {
    f.c.drawImage(got.chart.canvas, 0, f.top, size.w, f.bottom - f.top);
    legends(f.c, got.chart.legendLayer, 0, f.top);
    Object.assign(f.canvas.dataset, got.info);
  } finally { got.done(); }
  return f.canvas;
}

// ---------------------------------------------------------------- 回測
/** 回測的分享圖。card 是 share.js 的 testCard */
export async function testPicture(size, { card, sources, keys }) {
  const f = await frame(size, { sources, keys, year: card.dates.at(-1).slice(0, 4), head: (c, max) => {
    write(c, card.title, PAD, 21, { size: 18, weight: 800, max });
    write(c, card.sub, PAD, 43, { size: 12, weight: 600, color: '--text-2', max });
  } }), { c } = f, W = size.w, inner = W - PAD * 2;
  write(c, card.period, PAD, f.top + 7, { size: 11, color: '--muted', max: inner });
  // 四格數字：寬的一排，窄的兩排
  const cols = W >= 700 ? 4 : 2, gap = 8, tw = (inner - gap * (cols - 1)) / cols, th = 54; let y = f.top + 22;
  card.tiles.forEach((t, i) => {
    const x = PAD + (i % cols) * (tw + gap), top = y + Math.floor(i / cols) * (th + gap);
    c.fillStyle = token('--bg-2'); c.beginPath(); c.roundRect(x, top, tw, th, 7); c.fill();
    write(c, t.label, x + 11, top + 16, { size: 11, color: '--muted', max: tw - 22 });
    write(c, t.value, x + 11, top + 37, { size: 20, weight: 800, color: t.sign > 0 ? '--up' : t.sign < 0 ? '--down' : '--text', max: tw - 22 });
  });
  y += Math.ceil(card.tiles.length / cols) * (th + gap) + 10;
  // 圖例
  let x = PAD;
  for (const l of card.lines) { c.fillStyle = paint(l.color); c.fillRect(x, y - 1.5, 13, 3); x += 18 + write(c, l.name, x + 18, y, { size: 11, color: '--text-2', max: inner / 2 - 24 }) + 14; }
  write(c, '報酬 %', W - PAD, y, { size: 11, color: '--muted', align: 'right' });
  // 提醒放在圖和來源中間，字比來源大
  c.font = face(11, 600); const warn = wrap(c, card.warn.join(''), inner), wy = f.bottom - warn.length * 15 - 5;
  warn.forEach((t, i) => write(c, t, PAD, wy + 7 + i * 15, { size: 11, weight: 600, color: '--text-2' }));
  Object.assign(f.canvas.dataset, { from: card.dates[0], to: card.dates.at(-1), title: card.title, tiles: card.tiles.map(t => t.value).join(' ') });
  plot(c, card, { left: PAD, right: W - PAD - 40, top: y + 14, bottom: wy - 24 });
  return f.canvas;
}
function plot(c, { dates, lines }, { left, right, top, bottom }) {
  const all = lines.flatMap(l => l.values).filter(v => v !== null && Number.isFinite(v)), n = dates.length; all.push(0);
  let lo = Math.min(...all), hi = Math.max(...all); if (hi - lo < 1) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const X = i => left + (n === 1 ? 0.5 : i / (n - 1)) * (right - left), Y = v => top + (hi - v) / (hi - lo) * (bottom - top);
  c.lineWidth = 1;
  for (const v of ticks(lo, hi, Math.max(3, Math.round((bottom - top) / 50)))) {
    c.strokeStyle = token(v === 0 ? '--plot-zero' : '--plot-grid'); const yy = Math.round(Y(v)) + 0.5;
    c.beginPath(); c.moveTo(left, yy); c.lineTo(right, yy); c.stroke();
    write(c, `${v > 0 ? '+' : ''}${+v.toFixed(1)}%`, right + 6, yy, { size: 10, color: '--muted' });
  }
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((right - left) / 85))));
  for (let i = 0; i < n; i += step) if (i === 0 || n - 1 - i >= step * 0.5) write(c, dates[i].slice(2).replaceAll('-', '/'), X(i), bottom + 12, { size: 10, color: '--muted', align: i ? 'center' : 'left' });
  for (const l of [...lines].reverse()) {
    c.strokeStyle = paint(l.color); c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath(); let pen = false;
    l.values.forEach((v, i) => { if (v === null || !Number.isFinite(v)) return; if (pen) c.lineTo(X(i), Y(v)); else c.moveTo(X(i), Y(v)); pen = true; });
    c.stroke();
  }
}

// ---------------------------------------------------------------- 視窗
export const toBlob = canvas => new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('這個瀏覽器存不了圖片'))), 'image/png'));
/** 先看圖，再存檔、複製或分享。file 是檔名；note 是要先告訴使用者的話；picture(形狀) 回傳 canvas */
export async function shareDialog({ file, note = '', picture }) {
  let blob = null, turn = 0, url = null;
  const start = last || (innerWidth < 700 ? 'tall' : 'wide');
  await dialog({ title: '分享圖', ok: '存成圖片', cls: 'share-dlg',
    body: `<div class="seg" role="group" aria-label="圖的形狀">${SIZES.map(s => `<button type="button" data-size="${s.id}" data-hook="share-${s.id}" title="${s.use}">${s.name}</button>`).join('')}</div>
      <div class="share-view" data-hook="share-view"><p class="muted">正在畫…</p></div>
      ${note ? `<p class="muted small" data-hook="share-note">${esc(note)}</p>` : ''}
      <p class="muted small">尋牛只做圖，不會幫你貼出去。圖下面的來源文字是授權條款要求的，請不要裁掉。</p>`,
    extra: '<button type="button" class="btn" data-a="copy" data-hook="share-copy" hidden>複製圖片</button><button type="button" class="btn" data-a="send" data-hook="share-send" hidden>分享…</button>',
    collect: () => { if (!blob) throw new Error('圖還沒畫好，等一下再按'); download(file, blob); toast('圖片存好了'); return true; },
    onReady: d => {
      const $ = h => d.querySelector(`[data-hook="${h}"]`), view = $('share-view'), say = t => { d.querySelector('.dlg-msg').textContent = t; };
      const asFile = () => new File([blob], file, { type: 'image/png' });
      const show = async id => {
        const my = ++turn, size = sizeOf(id); last = id; blob = null; say(''); $('share-copy').textContent = '複製圖片'; view.dataset.state = 'busy';
        for (const b of [$('dialog-ok'), $('share-copy'), $('share-send')]) b.disabled = true;
        d.querySelectorAll('[data-size]').forEach(b => { b.classList.toggle('active', b.dataset.size === id); b.setAttribute('aria-pressed', b.dataset.size === id); });
        try {
          const canvas = await picture(size), got = await toBlob(canvas); if (my !== turn || !d.isConnected) return;
          blob = got; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(got);
          view.innerHTML = `<img src="${url}" alt="分享圖預覽" width="${canvas.width}" height="${canvas.height}" data-hook="share-image">`; Object.assign(view.dataset, canvas.dataset, { state: 'ready', size: id });
          for (const b of [$('dialog-ok'), $('share-copy'), $('share-send')]) b.disabled = false;
          $('share-copy').hidden = !(globalThis.ClipboardItem && navigator.clipboard?.write);
          $('share-send').hidden = !navigator.canShare?.({ files: [asFile()] });
        } catch (err) { if (my === turn) { view.dataset.state = 'failed'; view.innerHTML = ''; say(err.message); } }
      };
      d.querySelector('.seg').onclick = e => { const b = e.target.closest('[data-size]'); if (b) show(b.dataset.size); };
      $('share-copy').onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); $('share-copy').textContent = '已複製'; } catch { say('這個瀏覽器不讓網頁複製圖片，請改用「存成圖片」'); } };
      $('share-send').onclick = async () => { try { await navigator.share({ files: [asFile()] }); } catch (err) { if (err.name !== 'AbortError') say('分享沒有打開，請改用「存成圖片」'); } };
      show(start);
    } });
  if (url) URL.revokeObjectURL(url);
}
