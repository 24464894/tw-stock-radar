// 測試用的網頁伺服器：網站檔案來自 site/，data/ 換成 make_data.py 產生的假資料。
// 英文版 (site/en/) 要先用 python3 -m english.build 產生。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(process.env.SITE || path.join(here, '../../site')), DATA = process.env.DATA ? path.resolve(process.env.DATA) : path.join(here, '.data');
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

http.createServer(async (req, res) => {
  const p = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = p.startsWith('/data/') ? path.join(DATA, p.slice(6)) : path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
  if (p === '/version.json') { res.writeHead(404); res.end(); return; }      // 沒有這個檔案，離線的背景程式就不會啟動，其他測試才不會拿到存著的檔案。離線的測試自己開伺服器 (offline.spec.mjs)
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPE[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(Number(process.env.PORT || 4173), '127.0.0.1');
