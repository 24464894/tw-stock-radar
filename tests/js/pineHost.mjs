// 測試用：在 node 的獨立環境 (vm) 裡跑跟網站一樣的 PineTS + guest.js。
// 這裡沒有瀏覽器的 iframe 和 CSP，隔離效果要在真的瀏覽器測。
import vm from 'node:vm';
import fs from 'node:fs';

const at = p => fs.readFileSync(new URL(`../../site/${p}`, import.meta.url), 'utf8');
const script = new vm.Script(`${at('vendor/pinets/pinets.min.browser.js')}\n;\n${at('js/strategy/pine/guest.js')}`);

export function openGuest(extra = {}) {
  const inbox = []; let wake = null;
  class MessagePort { postMessage(text) { inbox.push(text); wake?.(); } }
  const ctx = { MessagePort, console, setTimeout, clearTimeout, Intl, URL: { createObjectURL() {} }, fetch: () => 'net', WebSocket: class {}, Worker: class {}, postMessage() {}, navigator: {}, ...extra };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  script.runInContext(ctx);
  const port = new MessagePort();
  ctx.onmessage({ data: { port } });
  let id = 0;
  return {
    ctx,
    /** 回傳 { rows } 或 { fail } */
    async run(job) {
      const mine = ++id, rows = [];
      port.onmessage({ data: { override: {}, names: [], plots: false, ...job, id: mine } });
      for (;;) {
        while (inbox.length) {
          const text = inbox.shift();
          if (typeof text !== 'string') throw new Error('送出的不是文字');
          const m = JSON.parse(text);
          if (m.id !== mine) continue;
          if (m.rows) rows.push(...m.rows);
          if (m.k === 'done') return { rows };
          if (m.k === 'fail') return { fail: m };
        }
        await new Promise(r => { wake = r; });
      }
    },
  };
}
