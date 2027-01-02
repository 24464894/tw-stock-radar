// 把好幾個檔案包成一個 ZIP。圖片本來就壓縮過，所以只打包、不再壓縮。純函式。
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export const crc32 = bytes => { let c = 0xffffffff; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** files: [{ name, bytes: Uint8Array }]；date: 'YYYY-MM-DD'，寫成檔案日期。回傳 Uint8Array */
export function zip(files, date) {
  const [y, m, d] = date.split('-').map(Number), day = ((y - 1980) << 9) | (m << 5) | d, text = new TextEncoder(), parts = [], index = [];
  let at = 0;
  const pack = (sig, nums) => { const v = new DataView(new ArrayBuffer(4 + nums.reduce((s, [, n]) => s + n, 0))); v.setUint32(0, sig, true); let p = 4; for (const [x, n] of nums) { if (n === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += n; } return new Uint8Array(v.buffer); };
  for (const { name, bytes } of files) {
    const label = text.encode(name), size = bytes.length;
    // 0x800：檔名是 UTF-8，中文檔名才不會變亂碼
    const same = [[20, 2], [0x800, 2], [0, 2], [0, 2], [day, 2], [crc32(bytes), 4], [size, 4], [size, 4], [label.length, 2], [0, 2]];
    const head = pack(0x04034b50, same);
    index.push(pack(0x02014b50, [[20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), label);
    parts.push(head, label, bytes); at += head.length + label.length + size;
  }
  const len = index.reduce((s, b) => s + b.length, 0);
  const all = [...parts, ...index, pack(0x06054b50, [[0, 2], [0, 2], [files.length, 2], [files.length, 2], [len, 4], [at, 4], [0, 2]])];
  const out = new Uint8Array(all.reduce((s, b) => s + b.length, 0)); let p = 0;
  for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}
