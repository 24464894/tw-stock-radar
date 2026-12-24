// 數字怎麼寫成文字。純函式，計算和畫面都可以用。
export const has = v => v !== null && v !== undefined;
export const fmt = (v, nd = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toFixed(nd));
export const lots = v => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString());
export const signed = v => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${lots(v)}`);
export const pct = (v, nd = 2) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(nd)}%`);
/** 有千分位的數字和百分比（回測結果用） */
export const num = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const numPct = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${num(v, d)}%`);

const cell = v => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t]/.test(s) ? `'${s}` : s;   // 避免 Excel 把文字當公式執行
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** BOM 開頭，Excel 打開中文才不會亂碼 */
export const toCSV = rows => `\ufeff${rows.map(r => r.map(cell).join(',')).join('\r\n')}\r\n`;
