// 定期定額試算：每個月固定一天、用同樣的錢買同一檔，算到現在變成多少。畫面在 ui/dcaView.js。
//
// 規則（畫面上的說明要跟這裡一致）：
//   * 每個月到了選的那一天就買；那天沒開盤，就買下一個有成交的日子。都照收盤價。
//   * 每次的錢裡先扣手續費 0.1425%（牌價，沒有算折扣和最低收費），剩下的全部買進，股數可以有小數。
//   * 含股利：除權息那天，把股利照交易所公布的參考價再買進同一檔。分割、減資照參考價換算。跟「還原股價」是同一種算法。
//   * 查不到參考價就從那一天之後才開始算，不拿不準的價格湊。
//   * 沒有扣股利的稅和補充保費，也沒有扣最後賣出的手續費和證交稅。
// 美股另外幾條：
//   * 每個月出的是台幣，照那天的匯率換成美元再買；現在值再用最新的匯率換回台幣。不是每天都有匯率，沒有就用前一個有的。
//   * 手續費先算 0.1%（複委託各家不同）。股利先扣美國 30% 的稅，剩下的在除息那天再買進。
// 另外一種不用股價：自己填一個年報酬率，假設每年都一樣，每個月初存、月底算。
import { events, FIRST } from './adjust.js';
import { annual } from './holdings.js';
import { FEE } from './paper.js';
import { usDividends, WITHHOLD } from './usDividends.js';

export const US_FEE = 0.001;

export const LIMITS = { amount: [100, 1_000_000], years: [1, 40], day: [1, 28], rate: [-50, 50] };
/** 使用者打的數字 → 可以算的數字；空白或不在範圍裡是 null */
export function take(name, text) {
  const v = String(text ?? '').trim() === '' ? NaN : Number(text), [lo, hi] = LIMITS[name];
  return Number.isFinite(v) && v >= lo && v <= hi && (name === 'rate' || Number.isInteger(v)) ? v : null;
}

/**
 * 日 K → 可以拿來比的價格 { days: [[日期, 含股利的價格, 不含股利的價格]], stop }，最新一天就是真正的收盤價。
 * stop：為什麼不是從頭開始。{ date, early: true } 是更早的漲跌資料不能用，early: false 是那天查不到除權息或減資的參考價
 */
export function prices(bars, sources) {
  const at = new Map(events(bars, sources).map(e => [e.i, e])), days = [];
  let all = 1, share = 1, stop = null;
  for (let i = bars.length - 1; i >= 0; i--) {
    const [d, , , , c] = bars[i];
    if (d < FIRST) { stop = days.length ? { date: days.at(-1)[0], early: true } : null; break; }
    days.push([d, c * all, c * share]);
    const e = at.get(i); if (!e) continue;
    if (e.ref === null) { stop = { date: d, early: false }; break; }
    all *= e.fd * e.fs; share *= e.fs;
  }
  return { days: days.reverse(), stop };
}

/**
 * 美股的日 K (longHistory.toUs) → 跟 prices() 一樣的格式，已經換成台幣。fx 是 fx.js 的 rates()。
 * noDiv：這檔的股利反推不出來，兩種價格一樣，都不含股利
 */
export function usPrices(bars, fx) {
  const div = usDividends(bars), at = new Map(div.list), days = [];
  let all = 1, stop = null;
  for (let i = bars.length - 1; i >= 0; i--) {
    const [d, , , , c] = bars[i], rate = fx.at(d);
    if (!rate) { stop = days.length ? { date: days.at(-1)[0], fx: true } : null; break; }
    days.push([d, c * all * rate, c * rate]);
    const cash = at.get(d); if (cash && i) all /= 1 + cash * (1 - WITHHOLD) / (bars[i - 1][4] - cash);
  }
  return { days: days.reverse(), stop, noDiv: !div.ok };
}

const pad = n => String(n).padStart(2, '0');
const yearsBefore = (day, n) => { const t = `${Number(day.slice(0, 4)) - n}${day.slice(4)}`; return t.endsWith('02-29') ? `${t.slice(0, 5)}02-28` : t; };
/** from（不含）到 to（含）之間，每個月的第 day 天 */
export function monthly(from, to, day) {
  const out = []; let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  for (;;) {
    const d = `${y}-${pad(m)}-${pad(day)}`;
    if (d > to) return out;
    if (d > from) out.push(d);
    if (++m > 12) { m = 1; y++; }
  }
}

/**
 * 用過去的股價試算。days 是 prices() 的結果；years 是要算最近幾年。
 * 沒有買到任何一次就回 null；不然是
 *   { from 第一次買, to 算到哪天, n 買了幾次, short 上市或查得到的時間不到 years 年,
 *     paid 投入, value 現在值, plain 不含股利值多少, profit, ret %, year 年化 %（不到一年是 null）,
 *     worst: { date, ret } 帳面最難看的一天, path: [[日期, 投入, 市值]], byYear: [{ year, paid, value, ret }] }
 */
export function backtest(days, { amount, years, day, fee = FEE }) {
  if (!days.length) return null;
  const to = days.at(-1)[0], since = yearsBefore(to, years), plan = monthly(since, to, day), want = plan.length;
  while (plan.length && plan[0] < days[0][0]) plan.shift();       // 還沒上市，或還沒有能用的股價
  const path = [], flows = [], byYear = [];
  let units = 0, plain = 0, paid = 0, n = 0, worst = null;
  for (const [d, all, raw] of days) {
    while (n < plan.length && plan[n] <= d) {
      const net = amount / (1 + fee);
      units += net / all; plain += net / raw; paid += amount; n++;
      flows.push([d, -amount]);
    }
    if (!n) continue;
    const value = units * all, ret = (value / paid - 1) * 100;
    path.push([d, paid, value]);
    if (!worst || ret < worst.ret) worst = { date: d, ret };
    const row = { year: Number(d.slice(0, 4)), paid, value, ret };
    if (byYear.at(-1)?.year === row.year) byYear[byYear.length - 1] = row; else byYear.push(row);
  }
  if (!n) return null;
  const end = days.at(-1), value = units * end[1];
  return { from: path[0][0], to, n, short: n < want, paid, value, plain: plain * end[2], profit: value - paid, ret: (value / paid - 1) * 100, year: annual(flows, value, to), worst, path, byYear: byYear.reverse() };
}

/** 假設每年的報酬率都是 rate %：從 start 那個月起，每個月初存 amount，存 years 年。path 是每個月月底 */
export function assume({ amount, years, rate, start }) {
  const g = (1 + rate / 100) ** (1 / 12), path = [], byYear = [];
  let value = 0, paid = 0, y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  for (let i = 1; i <= years * 12; i++) {
    value = (value + amount) * g; paid += amount;
    path.push([`${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`, paid, value]);
    if (i % 12 === 0) byYear.push({ year: i / 12, paid, value, ret: (value / paid - 1) * 100 });
    if (++m > 12) { m = 1; y++; }
  }
  return { paid, value, profit: value - paid, ret: (value / paid - 1) * 100, path, byYear: byYear.reverse() };
}
