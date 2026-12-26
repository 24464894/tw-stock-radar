// SPDX-License-Identifier: AGPL-3.0-only
// 開一個跟網站完全隔開的地方跑 Pine Script，並限制時間和資料量。
//
//   * iframe 只有 sandbox="allow-scripts"：瀏覽器把它當成「沒有來源」的陌生網頁，
//     讀不到這個網站的畫面、登入狀態 (localStorage / cookie) 和其他分頁。
//   * CSP 是 default-src 'none'：裡面的程式不能連任何網址，資料送不出去。
//   * 真正的計算在 iframe 裡的 Worker，卡住了把 iframe 拿掉就會停。
//   * 內容用 srcdoc 直接產生，不放成一個網址，免得有人把它當成網站的頁面打開。
//   * 每次回測都開新的，前一個策略不會影響下一個。
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; base-uri 'none'; form-action 'none'";
const FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}"><script>
onmessage = e => {
  if (e.source !== parent || !e.data || !e.data.port) return;
  onmessage = null;
  const w = new Worker(URL.createObjectURL(new Blob([e.data.code], { type: 'text/javascript' })));
  w.onerror = () => parent.postMessage('pine-worker-error', '*');
  w.postMessage({ port: e.data.port }, [e.data.port]);
};
<\/script>`;

const LOAD_LIMIT = 45000;            // 載入 Pine 引擎最多等多久
const STALL_LIMIT = 12000;           // 多久沒有進度就當作卡住
const RUN_LIMIT = 120000;            // 一次最多跑多久
const MAX_MESSAGES = 6000, MAX_CHARS = 60e6;   // 正常的全市場回測大約 50 則、5 MB

let code = null;
function engineCode() {
  code ??= Promise.all(['../../../vendor/pinets/pinets.min.browser.js', './guest.js'].map(async p => {
    const r = await fetch(new URL(p, import.meta.url));
    if (!r.ok) throw new Error('Pine 引擎下載失敗，請檢查網路再試一次');
    return r.text();
  })).then(parts => parts.join('\n;\n')).catch(err => { code = null; throw err; });
  return code;
}

/** 開一個隔離區。run(job, onRows) 跑一件工作；stop(message) 立刻關掉。limit：多久沒進度就停、最多收幾則（一直開著的線圖指標要多一點） */
export function openSandbox({ limit = STALL_LIMIT, most = MAX_MESSAGES } = {}) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('allow', '');
  frame.referrerPolicy = 'no-referrer';
  frame.tabIndex = -1;
  frame.hidden = true;
  frame.srcdoc = FRAME;
  const { port1, port2 } = new MessageChannel();
  let dead = false, stuck = false, job = null, seq = 0, messages = 0, chars = 0, onReady, onFail;
  const ready = new Promise((resolve, reject) => { onReady = resolve; onFail = reject; });
  ready.catch(() => {});
  const loadTimer = setTimeout(() => stop('Pine 引擎載入太久，請重新整理網頁再試'), LOAD_LIMIT);

  function stop(message = '已停止') {
    if (dead) return;
    dead = true;
    clearTimeout(loadTimer);
    port1.onmessage = null; port1.close();
    window.removeEventListener('message', onError);
    frame.remove();                                  // Worker 會跟著 iframe 一起結束
    const err = new Error(message);
    onFail(err);
    const j = job; job = null;
    if (j) { clearTimeout(j.stall); clearTimeout(j.total); j.reject(err); }
  }
  function onError(e) { if (e.source === frame.contentWindow && e.data === 'pine-worker-error') stop('Pine 引擎在這個瀏覽器跑不起來，請更新瀏覽器再試'); }
  const stalled = () => { stuck = true; stop('算太久了，已經停下來。請減少迴圈或縮小股票範圍'); };

  port1.onmessage = e => {
    // 只收文字，自己用 JSON.parse 還原：拿到的一定是單純的數字和字串
    if (typeof e.data !== 'string' || ++messages > most || (chars += e.data.length) > MAX_CHARS) { stop('這個策略送出的資料不正常，已經停下來'); return; }
    let m;
    try { m = JSON.parse(e.data); } catch { stop('這個策略送出的資料不正常，已經停下來'); return; }
    if (m?.k === 'ready') { clearTimeout(loadTimer); onReady(); return; }
    if (!job || m?.id !== job.id) return;
    clearTimeout(job.stall);
    if (m.k === 'rows' || m.k === 'done') job.rows(Array.isArray(m.rows) ? m.rows : [], Number(m.at) || 0);
    if (m.k === 'rows') { job.stall = setTimeout(stalled, limit); return; }
    const j = job; job = null; clearTimeout(j.total);
    if (m.k === 'done') j.resolve(); else j.reject(Object.assign(new Error('pine'), { pine: m }));
  };
  window.addEventListener('message', onError);
  frame.onload = async () => {
    try {
      const text = await engineCode();
      if (!dead) frame.contentWindow.postMessage({ code: text, port: port2 }, '*', [port2]);
    } catch (err) { stop(err.message); }
  };
  document.body.append(frame);

  return {
    get dead() { return dead; },
    get stuck() { return stuck; },         // 是不是因為算太久才關掉的
    stop,
    async run(work, rows) {
      await ready;
      return new Promise((resolve, reject) => {
        const id = ++seq;
        if (job) { clearTimeout(job.stall); clearTimeout(job.total); job.reject(new Error('已停止')); }   // 新的取代舊的
        chars = 0;
        job = { id, rows, resolve, reject, stall: setTimeout(stalled, limit), total: setTimeout(stalled, RUN_LIMIT) };
        port1.postMessage({ ...work, id });
      });
    },
  };
}
