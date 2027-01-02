// 開背景執行緒跑策略，並限制時間。
import { getToken } from '../finmindToken.js';

const LOAD_LIMIT = 60000;   // 下載歷史資料最多等多久
const RUN_LIMIT = 20000;    // 真正計算最多跑多久

let worker = null, seq = 0, pending = null;

function stop(message) {
  worker?.terminate();
  worker = null;
  const p = pending; pending = null;
  if (p) { clearTimeout(p.timer); p.reject(new Error(message)); }
}

export function cancel() { if (pending) stop('已停止'); }

/** type = 'backtest'、'screen'，或試不同數字的 'tune'。同時間只跑一個，新的會取代舊的。onProgress(第幾組, 共幾組) 只有 tune 會叫，每跑完一組就重新計時 */
export function run(type, job, onProgress = () => {}) {
  cancel();
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onerror = () => stop('策略引擎載入失敗，請重新整理網頁再試');
    worker.onmessage = e => {
      const m = e.data;
      if (!pending || m.id !== pending.id) return;
      clearTimeout(pending.timer);
      if (m.phase === 'running') {
        pending.timer = setTimeout(() => stop('算太久了，已經停下來。請減少計算步驟或縮小股票範圍'), RUN_LIMIT);
        if (m.at) pending.onProgress(m.at, m.of);
        return;
      }
      const p = pending; pending = null;
      if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending = { id, resolve, reject, onProgress, timer: setTimeout(() => stop('歷史資料下載太久，請檢查網路再試一次'), LOAD_LIMIT) };
    worker.postMessage({ ...job, id, type, token: getToken() });      // 背景執行緒讀不到 localStorage
  });
}
