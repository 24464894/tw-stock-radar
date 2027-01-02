// 「我的今天」的計算：自選和持股在最近一個交易日發生的事，全部由已經有的資料整理。畫面在 ui/todayView.js。
// 只整理事實，不說該買或該賣。持股的數字在瀏覽器裡算，這個檔案不會把持股送到任何地方。
import { has } from './format.js';
import { isUs } from './stockPages.js';
import { breadth, limitOf } from './overview.js';
import { freshRows } from './screener.js';
import { calendar, common } from './market.js';
import { ipo as listings, soon } from './agenda.js';
import * as longHistory from './longHistory.js';

export const SORTS = [['mine', '我的順序'], ['up', '漲多到少'], ['down', '跌多到少']];
export const whole = v => (has(v) ? Math.round(v) || 0 : null);      // 不要出現 -0

/** 這一檔當天的事實，畫成小標籤：[種類, 起訖日] */
function facts(x, limit, stop, day) {
  const out = [];
  if (limit) out.push([limit > 0 ? 'limitUp' : 'limitDown']);
  if (x.new_high60) out.push(['high']); else if (x.new_low60) out.push(['low']);
  if (stop) out.push(stop.from > day ? ['stopFrom', stop.from] : ['stopTo', stop.to]);
  return out;
}

/**
 * snapshot、byCode：盤後資料；watch：自選的台股代號；sum：持股的計算結果 (holdings.js summarize)，沒有記持股就是 null；
 * ev：events.json；ipo、macro：新股和總經公布日 (agenda.js)；news：公告；insti：向 FinMind 查到的上市股票法人 Map(代號 → [外資, 投信, 自營, 合計])；hits：警示的觸發紀錄；
 * usWatch：自選的美股代號；us：data.usQuotes() 的結果。
 */
export function build({ snapshot, byCode, watch, sum = null, ev, ipo = null, macro = null, news = [], insti = new Map(), hits = [], usWatch = [], us = null }) {
  const day = snapshot.date, held = new Map((sum?.held || []).map(s => [s.code, s])), codes = [...new Set([...[...held.keys()].filter(c => !isUs(c)), ...watch])], mine = new Set(codes);
  const cal = calendar(ev, day, codes);
  const rows = codes.map(code => {
    const x = byCode.get(code), h = held.get(code), fresh = Boolean(x) && x.date === day;
    const own = fresh && x.has_insti && has(x.insti_total) ? [x.foreign, x.trust, x.dealer, x.insti_total] : null, asked = insti.get(code);
    return { code, name: x?.name || h?.name || '', close: x?.close ?? null, chg: fresh ? x.chg_pct ?? null : null, stale: x && !fresh ? x.date : null, held: Boolean(h), pl: h ? whole(h.today) : null,
      insti: own || asked || null, from: own ? 'own' : asked ? 'finmind' : null, ask: fresh && !own && x.market === 'TWSE',
      facts: fresh ? facts(x, common(x) && has(x.chg_pct) ? limitOf(x) : 0, cal.disposal.find(e => e.code === code), day) : [] };
  });
  const n = f => rows.filter(f).length, moved = rows.filter(r => has(r.chg)), about = news.filter(x => mine.has(x.code));
  const coming = new Map((sum?.coming || []).map(c => [`${c.code} ${c.d}`, c]));
  // 除息日就是今天的，股利已經算進持股的紀錄裡
  const got = (code, d) => { const l = held.get(code)?.log.find(y => y.e?.kind === 'div' && y.d === d); return l ? { cash: l.cash, shares: l.shares } : null; };
  const dates = [...cal.exdiv.days.flatMap(g => g.list.map(e => { const c = coming.get(`${e.code} ${e.date}`) || got(e.code, e.date); return { d: e.date, kind: 'div', code: e.code, type: e.type, per: e.cash || null, rate: e.stock || null, cash: whole(c?.cash) || null, shares: whole(c?.shares) || null }; })),
    ...cal.agm.days.flatMap(g => g.list.map(e => ({ d: e.date, kind: 'agm', code: e.code, type: e.type }))),
    ...listings(ipo, day, byCode, codes).next.map(e => ({ d: e.list, kind: 'move', code: e.code, type: '' }))].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const usCodes = [...new Set([...[...held.keys()].filter(isUs), ...usWatch])];
  return {
    day, rows, up: n(r => r.chg > 0), down: n(r => r.chg < 0), flat: n(r => r.chg === 0), quiet: n(r => !has(r.chg)), market: breadth(freshRows(snapshot.stocks).filter(common)),
    top: [...moved].sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg))[0] || null, ask: rows.filter(r => r.ask).map(r => r.code),
    hold: held.size ? { n: held.size, today: whole(sum.today), pct: sum.todayPct, mv: whole(sum.mv), us: sum.held.some(s => s.usd), early: sum.gaps?.find(g => g.k === 'long')?.codes.length || 0 } : null,
    news: { today: about.filter(x => x.date >= day), before: about.filter(x => x.date < day) }, dates, soon: soon(macro, day), nextDiv: dates.find(d => d.kind === 'div') || null,
    hits: hits.filter(h => h.d === day || (us?.date && isUs(h.code) && h.d === us.date)),
    us: usCodes.length ? { date: us?.date || '', rows: usCodes.map(code => { const q = us?.by.get(code); return { code, name: q?.name || '', close: q?.close ?? null, chg: q?.chg_pct ?? null, held: held.has(code) }; }) } : null,
  };
}
/** 沒有漲跌的一律排最後 */
export function sorted(rows, by) {
  if (by === 'mine') return rows;
  const k = r => (has(r.chg) ? (by === 'up' ? -r.chg : r.chg) : Infinity);
  return [...rows].sort((a, b) => (k(a) === k(b) ? 0 : k(a) - k(b)));
}

// ---------- 上市股票的法人：用使用者自己的 FinMind token ----------
// 這一頁會一次查整份自選和持股，比看一檔更私密，所以就算接了 token，也要在這一頁同意過才查。同意只記在這台裝置，跟 token 一樣不跟帳號走。
const AGREED = 'tw-stock-radar.today-insti';
export const agreed = () => { try { return localStorage.getItem(AGREED) === '1'; } catch { return false; } };
export async function agree(on) {
  try { if (on) localStorage.setItem(AGREED, '1'); else localStorage.removeItem(AGREED); } catch { /* 無痕模式：下次再問 */ }
  if (!on) await longHistory.forgetDay();
}
export const mayAsk = async () => agreed() && await longHistory.isOn(true);
