// 首頁市場總覽的計算，全部由 snapshot.json 算出來。畫面在 ui/overviewView.js。
import { freshRows } from './screener.js';
import { marginNote } from './chips.js';
import { common as isStock } from './market.js';   // 普通股；0050 這種 4 碼 ETF 不算


export function breadth(rows) {
  let up = 0, down = 0, flat = 0, limitUp = 0, limitDown = 0;
  for (const r of rows) {
    if (r.chg_pct === null) continue;
    if (r.chg_pct > 0) up++; else if (r.chg_pct < 0) down++; else flat++;
    if (r.chg_pct >= 9.5 && r.chg_pct <= 10) limitUp++;      // 超過 10% 的是剛掛牌、沒有漲跌幅限制的
    if (r.chg_pct <= -9.5 && r.chg_pct >= -10) limitDown++;
  }
  return { up, down, flat, limitUp, limitDown, total: up + down + flat };
}

const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
const by = (k, dir) => (a, c) => ((a[k] ?? -Infinity) > (c[k] ?? -Infinity) ? dir : (a[k] ?? -Infinity) < (c[k] ?? -Infinity) ? -dir : 0);
const top = (rows, k, dir, n = 8) => [...rows].filter(r => r[k] !== null && r[k] !== undefined).sort(by(k, dir)).slice(0, n);

export function overview(snapshot) {
  const all = freshRows(snapshot.stocks), stocks = all.filter(isStock), tpex = all.filter(r => r.market === 'TPEx');
  const liquid = stocks.filter(r => r.volume >= 500 && r.chg_pct !== null);
  return {
    count: all.length, all: breadth(stocks), twse: breadth(stocks.filter(r => r.market === 'TWSE')), tpex: breadth(stocks.filter(r => r.market === 'TPEx')),
    volume: sum(all, 'volume'), margin: all.some(r => r.margin_chg !== null && r.margin_chg !== undefined) ? sum(all, 'margin_chg') : null, marginNote: marginNote(all, snapshot.date),
    tpexInsti: sum(tpex, 'insti_total'), busiest: top(stocks, 'volume', -1, 1)[0],
    ranks: { gainers: top(liquid, 'chg_pct', -1), losers: top(liquid, 'chg_pct', 1), volume: top(all, 'volume', -1), insti: top(tpex, 'insti_total', -1), marginUp: top(all, 'margin_chg', -1), marginDown: top(all, 'margin_chg', 1) },
  };
}
