// 會員設了警示的策略和指標，今天有哪些股票符合。
//
// 策略和指標是會員自己寫的程式，這裡一律當成惡意的：不在這台寄信的機器上直接跑，每一個都開一個新的 Docker 容器 (box.mjs)。
//   * 沒有網路 (--network none)，資料送不出去
//   * 看不到寄信密碼、資料庫金鑰：容器沒有任何環境變數，只掛了本來就公開的 site/ 資料夾，而且唯讀
//   * 不是管理員、拿掉所有特權，記憶體、程式數量、時間都有上限，跑完就刪掉
//   * 每個容器只有一個策略，看不到別的會員的策略
//   * 送出來的只收股票代號，不在清單裡的不要
// 容器開不起來就當作今天沒查到，下次再查，絕對不會改成直接跑。
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const IMAGE = 'node:22-slim';
export const EACH = 10;                      // 每人一晚最多查幾個不同的策略
const ONE = 60e3, MINE = 120e3;              // 一個策略、一個會員，最多跑多久
const MOST = 200e3;                          // 輸出最多幾個字：兩千多檔的代號不到 20 KB

/** 開容器的指令。name 用來在時間到的時候關掉它 */
export const command = name => ['docker', 'run', '--rm', '-i', '--pull=never', `--name=${name}`, '--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
  '--user=65534:65534', '--memory=2g', '--memory-swap=2g', '--cpus=1', '--pids-limit=64', '--ipc=none', '--log-driver=none',
  '-v', `${ROOT}site:/app/site:ro`, '-v', `${ROOT}mailer/box.mjs:/app/mailer/box.mjs:ro`, '-w', '/app', '--entrypoint=node', IMAGE, '--max-old-space-size=1600', '/app/mailer/box.mjs'];

/** 跑一個，回傳它說的東西；逾時、當掉、太長都是 null。make 測試時可以換掉，most 是最多收幾個字 */
export function runBox(job, { limit = ONE, make = command, most = MOST } = {}) {
  return new Promise(resolve => {
    const name = `alert-${randomBytes(8).toString('hex')}`, [cmd, ...args] = make(name);
    const env = { PATH: process.env.PATH, HOME: process.env.HOME };
    let out = '', over = false;
    const child = spawn(cmd, args, { env, stdio: ['pipe', 'pipe', 'ignore'] });
    const stop = () => {
      if (over) return; over = true;
      if (cmd === 'docker') spawn('docker', ['kill', name], { env, stdio: 'ignore' }).on('error', () => {});
      child.kill('SIGKILL');
    };
    const timer = setTimeout(stop, limit);
    child.stdout.on('data', b => { out += b; if (out.length > most) stop(); });
    child.stdin.on('error', () => {});
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', code => { clearTimeout(timer); if (over || code !== 0) { resolve(null); return; } try { resolve(JSON.parse(out)); } catch { resolve(null); } });
    child.stdin.end(JSON.stringify(job));
  });
}

/** 容器說的不能信：只收清單裡有的代號 */
export function clean(answer, known) {
  if (!Array.isArray(answer?.codes)) return null;
  return [...new Set(answer.codes.filter(c => typeof c === 'string' && known.has(c)))];
}

/** 警示用的是哪一個策略。跟網站一樣，編號找不到就用名字找 (strategy/alertScan.js) */
export const strategyOf = (a, list) => list.find(s => s.id === a.strategy) || list.find(s => s.name === a.name) || null;

/**
 * jobs：[{ who 會員, source, settings, scope, codes 自選 }]，回傳一樣長的 [代號] 或 null（今天沒查）。
 * 先輪每個人的第一個，再輪第二個，免得一個人的策略太慢，別人都輪不到。until：到這個時間就不再開新的。
 */
export async function scanAll(jobs, { date, known, until = Infinity, box = runBox, workers = 2 }) {
  const turn = new Map(), key = j => JSON.stringify([j.source, j.settings, j.scope, j.scope === 'all' ? null : j.codes]), done = new Map(), spent = new Map();
  const list = jobs.map((j, i) => { const n = turn.get(j.who) || 0; turn.set(j.who, n + 1); return { j, i, n, key: key(j) }; }).filter(x => x.n < EACH).sort((a, b) => a.n - b.n || a.i - b.i);
  const work = async () => {
    for (let x = list.shift(); x; x = list.shift()) {
      if (done.has(x.key) || Date.now() > until || (spent.get(x.j.who) || 0) > MINE) continue;
      const { source, settings, scope, codes } = x.j, from = Date.now();
      done.set(x.key, null);                 // 兩邊同時輪到一樣的，只跑一次
      done.set(x.key, clean(await box({ source, date, settings: { ...settings, universe: scope === 'all' ? 'all' : 'watchlist', codes: scope === 'all' ? undefined : codes } }), known));
      spent.set(x.j.who, (spent.get(x.j.who) || 0) + Date.now() - from);
    }
  };
  await Promise.all(Array.from({ length: workers }, work));
  return jobs.map(j => done.get(key(j)) ?? null);
}
